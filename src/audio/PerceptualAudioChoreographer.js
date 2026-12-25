/**
 * ZUR v9.0-A — Perceptual Audio DSP Choreographer (`src/audio/PerceptualAudioChoreographer.js`)
 *
 * Replaces raw FFT bin jitter and non-monotonic `uTime * bass` scrubbing with:
 *   1. Low-latency `fftSize = 1024` (512 bins, ~21.3 ms @ 48 kHz), `smoothingTimeConstant = 0.0`,
 *      plus stereo `ChannelSplitterNode(2)` 1024-byte `waveBytes`, `waveBytesL`, `waveBytesR`
 *      (`Uint8Array(1024)` centered at `128`, directly feeding Butterchurn `audioLevels`).
 *   2. Zero-allocation `512x2 R8` GPU audio texture (`Uint8Array(1024)`: Row 0 = 512-bin FFT spectrum,
 *      Row 1 = rising-zero-crossing phase-stabilized 512-sample waveform; Row 0 = 0 & Row 1 = 128 in silence).
 *   3. Frame-rate-invariant MilkDrop self-normalization:
 *        adjustRateToFPS(rateAt30, dt) = Math.pow(Math.pow(rateAt30, 30.0), dt)
 *      with asymmetric short-term attack `0.20` (0.4472 @ 60 Hz) / release `0.80` (0.8944 @ 60 Hz)
 *      divided by 4.2s rolling `longAvg` (`0.992` -> 0.995992 @ 60 Hz) * smooth `silenceGain` (0.0 -> 1.0).
 *   4. Log-compressed half-wave rectified spectral flux:
 *        logM = Math.log(1.0 + 4.0 * mag)
 *        flux[b] = Math.max(0.0, meanPositiveDiff[b] - fluxMean_1_5s[b]) * silenceGain
 *   5. Strictly monotonic forward phase integrators (`dPhi/dt > 0` always; `uTime * bass` is banned):
 *        phases.tunnel  += dt * (0.65 + 2.40 * Math.pow(Math.max(0.0, bassAtt - 0.80), 1.3))
 *        phases.curl    += dt * (0.30 + 1.15 * Math.max(0.0, midAtt - 0.85))
 *        phases.palette += dt * (0.08 + 0.90 * fluxHigh)
 *   6. Unconditionally stable 2nd-order damped springs (`k2Stable = Math.max(k2, 0.5*t*t + 0.5*t*k1, t*k1)`)
 *      driving `camRoll`, `fovPunch`, and `kifsAngle`.
 */

import { combineStereoEnergy } from "./FeatureExtractor.js";
import { resampleBytes } from "../render/VelocityMedia.js";

export const PERCEPTUAL_FFT_SIZE = 1024;
export const PERCEPTUAL_BIN_COUNT = 512;
export const PERCEPTUAL_SMOOTHING = 0.0;
export const PERCEPTUAL_TEX_WIDTH = 512;
export const PERCEPTUAL_TEX_HEIGHT = 2;

export const MILKDROP_ATTACK_RATE = 0.20;
export const MILKDROP_RELEASE_RATE = 0.80;
export const MILKDROP_LONG_AVG_RATE = 0.992;
// MilkDrop warm-up: long_avg uses 0.9 for the first 50 frames at its 30 FPS reference, i.e. 50/30 s of wall time.
// Expressed in seconds (not frames) so the warm-up length is identical at 30, 60 or 144 Hz.
export const MILKDROP_LONG_AVG_WARMUP_RATE = 0.9;
export const MILKDROP_LONG_AVG_WARMUP_SECONDS = 50 / 30;
export const LONG_AVG_FLOOR = 0.02;
export const FLUX_MEAN_TAU_SECONDS = 1.5;

export const SILENCE_RMS_LO = 0.0005;
export const SILENCE_RMS_HI = 0.004;
export const SILENCE_ATTACK_TAU_SEC = 0.032; // ramps 0 -> ~0.92 over ~80 ms
export const SILENCE_RELEASE_TAU_SEC = 0.055;

export const ALWAYS_LIT_RMS_LO = 0.02;
export const ALWAYS_LIT_RMS_HI = 0.22;

function smoothstep(lo, hi, x) {
  if (!(hi > lo)) return x >= hi ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** ZUR v9.0.1: Visual silence gain floor (`alwaysLit ? 1 : rawSilenceGain`) keeping raw DSP silence truthful. */
export function computeVisualSilenceGain(rawSilenceGain, alwaysLit = true) {
  const raw = Number.isFinite(rawSilenceGain) ? Math.min(1, Math.max(0, rawSilenceGain)) : 0;
  return alwaysLit ? 1 : raw;
}

/** ZUR v9.0.1: Smooth idle breath weight `1 - smoothstep(0.02, 0.22, liveRms)` (`0` when `alwaysLit === false`). */
export function alwaysLitIdleWeight(liveRms, alwaysLit = true) {
  if (!alwaysLit) return 0;
  const r = Number.isFinite(liveRms) ? Math.max(0, liveRms) : 0;
  return 1 - smoothstep(ALWAYS_LIT_RMS_LO, ALWAYS_LIT_RMS_HI, r);
}

/** ZUR v9.0.1: Monotonic idle breath band floor `Math.max(liveBand, idleBand * (1 - smoothstep(0.02, 0.22, liveRms)))`. */
export function blendAlwaysLitBand(liveBand, idleBand, liveRms, alwaysLit = true) {
  const live = Number.isFinite(liveBand) ? Math.max(0, liveBand) : 0;
  if (!alwaysLit) return live;
  const idle = Number.isFinite(idleBand) ? Math.max(0, idleBand) : 0;
  return Math.max(live, idle * alwaysLitIdleWeight(liveRms, true));
}

/**
 * ZUR v9.0.1: Smooth multi-sine idle breath profile (`onset === 0` and `phraseNovelty === 0` strictly on idle).
 * Writes in-place into `out` when provided so per-frame rAF evaluation allocates zero objects.
 */
export function computeIdleBreath(phaseSeconds = 0, out = null) {
  const t = Number.isFinite(phaseSeconds) ? phaseSeconds : 0;
  const target = out || {
    rms: 0,
    sub: 0,
    bass: 0,
    lowMid: 0,
    highMid: 0,
    treble: 0,
    onset: 0,
    bassAtt: 0,
    midAtt: 0,
    trebAtt: 0,
    fluxLow: 0,
    fluxMid: 0,
    fluxHigh: 0,
    phraseNovelty: 0,
  };
  target.rms = 0.18 + 0.04 * Math.sin(t * 0.70 + 0.3);
  target.sub = 0.26 + 0.06 * Math.sin(t * 0.62);
  target.bass = 0.34 + 0.07 * Math.sin(t * 0.78 + 0.6);
  target.lowMid = 0.24 + 0.06 * Math.sin(t * 0.94 + 1.5);
  target.highMid = 0.20 + 0.05 * Math.sin(t * 1.13 + 2.4);
  target.treble = 0.17 + 0.05 * Math.sin(t * 1.31 + 3.3);
  target.onset = 0;
  target.bassAtt = 0.94 + 0.14 * Math.sin(t * 0.74);
  target.midAtt = 0.88 + 0.12 * Math.sin(t * 0.91 + 1.3);
  target.trebAtt = 0.84 + 0.12 * Math.sin(t * 1.12 + 2.5);
  target.fluxLow = 0.03 + 0.018 * Math.sin(t * 0.85 + 0.4);
  target.fluxMid = 0.03 + 0.018 * Math.sin(t * 1.07 + 1.7);
  target.fluxHigh = 0.04 + 0.022 * Math.sin(t * 1.29 + 2.8);
  target.phraseNovelty = 0;
  return target;
}

/**
 * ZUR v9.0.1: Monotonic `512x2 R8` GPU audio texture floor (`Row 0` FFT + `Row 1` centered waveform).
 * Strictly preserves `Row 0 === 0` and `Row 1 === 128` when `alwaysLit === false` in silence.
 */
export function packAlwaysLitAudioTexture(
  rawTextureData,
  outTextureData = new Uint8Array(PERCEPTUAL_TEX_WIDTH * PERCEPTUAL_TEX_HEIGHT),
  { liveRms = 0, phaseSeconds = 0, alwaysLit = true } = {},
) {
  const hasRaw = rawTextureData && rawTextureData.length >= PERCEPTUAL_TEX_WIDTH * PERCEPTUAL_TEX_HEIGHT;
  if (!alwaysLit) {
    if (hasRaw) {
      outTextureData.set(rawTextureData.subarray(0, PERCEPTUAL_TEX_WIDTH * PERCEPTUAL_TEX_HEIGHT));
    } else {
      outTextureData.fill(0, 0, PERCEPTUAL_TEX_WIDTH);
      outTextureData.fill(128, PERCEPTUAL_TEX_WIDTH, PERCEPTUAL_TEX_WIDTH * 2);
    }
    return outTextureData;
  }
  const weight = alwaysLitIdleWeight(liveRms, true);
  if (weight <= 1e-4 && hasRaw) {
    outTextureData.set(rawTextureData.subarray(0, PERCEPTUAL_TEX_WIDTH * PERCEPTUAL_TEX_HEIGHT));
    return outTextureData;
  }
  const t = Number.isFinite(phaseSeconds) ? phaseSeconds : 0;
  const invLast = 1 / (PERCEPTUAL_TEX_WIDTH - 1);
  const tau = Math.PI * 2;
  const lowPulse = 0.86 + 0.14 * Math.sin(t * 0.78 + 0.6);
  const midPulse = 0.86 + 0.14 * Math.sin(t * 0.94 + 1.5);
  const highPulse = 0.86 + 0.14 * Math.sin(t * 1.29 + 2.6);
  for (let i = 0; i < PERCEPTUAL_TEX_WIDTH; i += 1) {
    const u = i * invLast;
    const lowEnv = Math.exp(-u * 9.5) * lowPulse;
    const midEnv = Math.exp(-((u - 0.30) * (u - 0.30)) * 30.0) * midPulse;
    const highEnv = Math.exp(-((u - 0.64) * (u - 0.64)) * 26.0) * highPulse;
    const idleFft = i === 0 ? 0 : Math.min(255, Math.round((lowEnv * 82 + midEnv * 60 + highEnv * 44) * weight));
    const liveFft = hasRaw ? rawTextureData[i] : 0;
    outTextureData[i] = Math.max(liveFft, idleFft);

    const idleWave = (
      0.52 * Math.sin(u * tau * 2.0 + t * 1.9)
      + 0.32 * Math.sin(u * tau * 5.0 - t * 2.8)
      + 0.16 * Math.sin(u * tau * 11.0 + t * 4.1)
    ) * 22 * weight;
    const liveWaveByte = hasRaw ? rawTextureData[PERCEPTUAL_TEX_WIDTH + i] : 128;
    const liveDev = liveWaveByte - 128;
    const chosenDev = Math.abs(liveDev) >= Math.abs(idleWave) ? liveDev : idleWave;
    outTextureData[PERCEPTUAL_TEX_WIDTH + i] = Math.max(1, Math.min(254, Math.round(128 + chosenDev)));
  }
  return outTextureData;
}

/**
 * Frame-rate-invariant MilkDrop exponential retention factor referenced to 30 FPS:
 *   adjustRateToFPS(rateAt30, dt) = Math.pow(Math.pow(rateAt30, 30.0), dt)
 * Exact semigroup property: two half-steps at 60 Hz equal one full step at 30 Hz.
 */
export function adjustRateToFPS(rateAt30, dt) {
  const r = Number.isFinite(rateAt30) ? Math.min(1, Math.max(0, rateAt30)) : MILKDROP_RELEASE_RATE;
  // No hidden dt clamp: the caller owns hitch limiting. dt <= 0 / non-finite means no elapsed time (retention 1).
  const t = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return Math.pow(Math.pow(r, 30.0), t);
}

/**
 * Pole-clamped `k2Stable` for t3ssel8r's 2nd-order semi-implicit Euler spring:
 *   k2Stable = Math.max(k2, 0.5*t*t + 0.5*t*k1, t*k1)
 * Guarantees eigenvalues stay strictly inside the unit circle for all dt > 0.
 */
export function computeK2Stable(k1, k2, dt) {
  const t = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return Math.max(k2, 0.5 * t * t + 0.5 * t * k1, t * k1);
}

/**
 * Unconditionally stable 2nd-order damped spring parameterized by:
 *   f: natural frequency (Hz)
 *   zeta: damping ratio (0 < zeta < 1 underdamped, 1 critical, >1 overdamped)
 *   r: initial velocity response (0 smooth, 1 immediate, >1 overshoot anticipation)
 */
export class SecondOrderSpring {
  constructor(f = 1.5, zeta = 0.65, r = 1.0, initialValue = 0) {
    this.configure(f, zeta, r);
    this.reset(initialValue);
  }

  configure(f = 1.5, zeta = 0.65, r = 1.0) {
    const freq = Math.max(0.05, Number.isFinite(f) ? f : 1.5);
    const z = Math.max(0.01, Number.isFinite(zeta) ? zeta : 0.65);
    const resp = Number.isFinite(r) ? r : 1.0;
    const w = 2.0 * Math.PI * freq;
    this.f = freq;
    this.zeta = z;
    this.r = resp;
    this.k1 = z / (Math.PI * freq);
    this.k2 = 1.0 / (w * w);
    this.k3 = (resp * z) / w;
  }

  reset(value = 0) {
    const v = Number.isFinite(value) ? value : 0;
    this.xp = v;
    this.y = v;
    this.yd = 0;
    this.lastK2Stable = this.k2;
    return v;
  }

  step(target, dt, targetVelocity = null) {
    const x = Number.isFinite(target) ? target : 0;
    const t = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.5) : 0;
    if (!(t > 0)) return this.y;
    const xd = targetVelocity !== null && Number.isFinite(targetVelocity)
      ? targetVelocity
      : (x - this.xp) / t;
    this.xp = x;
    const k2Stable = computeK2Stable(this.k1, this.k2, t);
    this.lastK2Stable = k2Stable;
    this.y = this.y + t * this.yd;
    this.yd = this.yd + (t * (x + this.k3 * xd - this.y - this.k1 * this.yd)) / k2Stable;
    if (!Number.isFinite(this.y) || !Number.isFinite(this.yd)) {
      return this.reset(0);
    }
    return this.y;
  }
}

/**
 * Finds the strongest rising zero-crossing around byte midpoint 128 inside the first
 * `(waveBytes.length - windowWidth)` samples so the 512-sample Row 1 GPU waveform stays phase-locked.
 */
export function findZeroCrossingOffset(waveBytes, windowWidth = PERCEPTUAL_TEX_WIDTH) {
  const len = waveBytes?.length ?? 0;
  const maxOffset = len - windowWidth;
  if (maxOffset <= 0) return 0;
  let bestOffset = 0;
  let bestSlope = -1;
  for (let i = 1; i <= maxOffset; i += 1) {
    const prev = waveBytes[i - 1];
    const curr = waveBytes[i];
    if (prev <= 128 && curr > 128) {
      const next = i + 1 < len ? waveBytes[i + 1] : curr;
      const prev2 = i >= 2 ? waveBytes[i - 2] : prev;
      const slope = (curr - prev) * 2 + (next - prev2);
      if (slope > bestSlope) {
        bestSlope = slope;
        bestOffset = i;
      }
    }
  }
  return bestOffset;
}

function byteWaveRms(waveBytes) {
  const len = waveBytes?.length ?? 0;
  if (len <= 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const centered = (waveBytes[i] - 128) * (1 / 128);
    sumSq += centered * centered;
  }
  return Math.sqrt(sumSq / len);
}

/** Computes [bass, mid, treb] bin index spans [start, stopExclusive] for fftSize = 1024. */
export function buildPerceptualBandRanges(sampleRate = 48000, fftSize = PERCEPTUAL_FFT_SIZE) {
  const sr = Number.isFinite(sampleRate) && sampleRate > 8000 ? sampleRate : 48000;
  const size = Number.isFinite(fftSize) && fftSize >= 64 ? fftSize : PERCEPTUAL_FFT_SIZE;
  const bins = size >> 1;
  const hzPerBin = sr / size;
  const clampBin = (idx, lo, hi) => Math.min(hi, Math.max(lo, idx));
  const bassStart = 1; // exclude DC bin 0
  const bassStop = clampBin(Math.round(320 / hzPerBin), bassStart + 1, bins - 2);
  const midStart = bassStop;
  const midStop = clampBin(Math.round(2800 / hzPerBin), midStart + 1, bins - 1);
  const trebStart = midStop;
  const trebStop = clampBin(Math.round(16000 / hzPerBin), trebStart + 1, bins);
  return Object.freeze([
    Object.freeze([bassStart, bassStop]),
    Object.freeze([midStart, midStop]),
    Object.freeze([trebStart, trebStop]),
  ]);
}

export class PerceptualAudioChoreographer {
  constructor({ sampleRate = 48000 } = {}) {
    this.fftSize = PERCEPTUAL_FFT_SIZE;
    this.binCount = PERCEPTUAL_BIN_COUNT;
    this.sampleRate = 0;
    this.bandRanges = null;

    // Pre-allocated zero-GC typed arrays (1024-byte stereo wave feeds + 512-bin FFT + 512x2 R8 texture)
    this.freqBytes = new Uint8Array(PERCEPTUAL_BIN_COUNT);
    this.waveBytes = new Uint8Array(PERCEPTUAL_FFT_SIZE);
    this.waveBytesL = new Uint8Array(PERCEPTUAL_FFT_SIZE);
    this.waveBytesR = new Uint8Array(PERCEPTUAL_FFT_SIZE);
    this.waveBytes.fill(128);
    this.waveBytesL.fill(128);
    this.waveBytesR.fill(128);

    this.audioTextureData = new Uint8Array(PERCEPTUAL_TEX_WIDTH * PERCEPTUAL_TEX_HEIGHT);
    this.audioTextureData.fill(0, 0, PERCEPTUAL_TEX_WIDTH);
    this.audioTextureData.fill(128, PERCEPTUAL_TEX_WIDTH, PERCEPTUAL_TEX_WIDTH * 2);

    this.visualAudioTextureData = new Uint8Array(PERCEPTUAL_TEX_WIDTH * PERCEPTUAL_TEX_HEIGHT);
    this.visualAudioTextureData.fill(0, 0, PERCEPTUAL_TEX_WIDTH);
    this.visualAudioTextureData.fill(128, PERCEPTUAL_TEX_WIDTH, PERCEPTUAL_TEX_WIDTH * 2);
    this._idleBreath = computeIdleBreath(0);

    this.prevLogMag = new Float32Array(PERCEPTUAL_BIN_COUNT);
    this.imm = new Float32Array(3);
    this.avg = new Float32Array(3);
    this.longAvg = new Float32Array([0.16, 0.12, 0.08]);
    this.fluxMean = new Float32Array(3);
    this.flux = new Float32Array(3);

    this.rms = 0;
    this.rmsL = 0;
    this.rmsR = 0;
    this.rmsFast = 0;
    this.silenceGain = 0;
    this.isSilent = true;

    this.bass = 0;
    this.mid = 0;
    this.treb = 0;
    this.bassAtt = 0;
    this.midAtt = 0;
    this.trebAtt = 0;

    this.fluxLow = 0;
    this.fluxMid = 0;
    this.fluxHigh = 0;
    this.fluxTotal = 0;
    this.phraseMean = 0;
    this.phraseNovelty = 0;

    // Strictly monotonic forward phase accumulators (dPhi/dt > 0 always)
    this.phases = {
      tunnel: 0,
      curl: 0,
      palette: 0,
    };

    // Unconditionally stable k2Stable 2nd-order damped springs
    this.springs = {
      camRoll: new SecondOrderSpring(1.35, 0.65, 1.2, 0),
      fovPunch: new SecondOrderSpring(2.60, 0.58, 1.5, 0),
      kifsAngle: new SecondOrderSpring(1.15, 0.78, 0.8, 0),
    };
    this.camRoll = 0;
    this.fovPunch = 0;
    this.kifsAngle = 0;
    this._rollSign = 1;
    this._rollFlipCooldown = 0;
    this._frameCount = 0;
    this._elapsed = 0;

    // Reusable Butterchurn-compatible audioLevels reference (zero per-frame object allocation)
    this.audioLevels = {
      timeByteArray: this.waveBytes,
      timeByteArrayL: this.waveBytesL,
      timeByteArrayR: this.waveBytesR,
    };

    this.state = {
      fftSize: this.fftSize,
      sampleRate,
      isSilent: true,
      silenceGain: 0,
      rms: 0,
      rmsL: 0,
      rmsR: 0,
      bass: 0,
      mid: 0,
      treb: 0,
      bassAtt: 0,
      midAtt: 0,
      trebAtt: 0,
      fluxLow: 0,
      fluxMid: 0,
      fluxHigh: 0,
      fluxTotal: 0,
      phraseNovelty: 0,
      phases: this.phases,
      camRoll: 0,
      fovPunch: 0,
      kifsAngle: 0,
      freqBytes: this.freqBytes,
      waveBytes: this.waveBytes,
      waveBytesL: this.waveBytesL,
      waveBytesR: this.waveBytesR,
      audioLevels: this.audioLevels,
      audioTextureData: this.audioTextureData,
      zeroCrossingOffset: 0,
    };

    this.visualState = {
      ...this.state,
      rawIsSilent: true,
      rawSilenceGain: 0,
      alwaysLit: true,
      phases: this.phases,
      audioLevels: this.audioLevels,
      audioTextureData: this.visualAudioTextureData,
    };

    this.configure({ sampleRate });
  }

  configure({ sampleRate = 48000 } = {}) {
    const nextRate = Number.isFinite(sampleRate) && sampleRate > 8000 ? sampleRate : 48000;
    if (nextRate === this.sampleRate && this.bandRanges) return;
    this.sampleRate = nextRate;
    this.bandRanges = buildPerceptualBandRanges(nextRate, this.fftSize);
    this.state.sampleRate = nextRate;
  }

  /**
   * Clears DSP envelopes and buffers. A soft reset (default, used on capture stop/switch) keeps the phase
   * integrators and springs so phases never rewind and spring outputs decay continuously instead of snapping.
   * `{ hard: true }` additionally zeroes phases and springs.
   */
  reset({ hard = false } = {}) {
    this.freqBytes.fill(0);
    this.waveBytes.fill(128);
    this.waveBytesL.fill(128);
    this.waveBytesR.fill(128);
    this.audioTextureData.fill(0, 0, PERCEPTUAL_TEX_WIDTH);
    this.audioTextureData.fill(128, PERCEPTUAL_TEX_WIDTH, PERCEPTUAL_TEX_WIDTH * 2);
    this.prevLogMag.fill(0);
    this.imm.fill(0);
    this.avg.fill(0);
    this.longAvg[0] = 0.16;
    this.longAvg[1] = 0.12;
    this.longAvg[2] = 0.08;
    this.fluxMean.fill(0);
    this.flux.fill(0);
    this.rms = 0;
    this.rmsL = 0;
    this.rmsR = 0;
    this.rmsFast = 0;
    this.silenceGain = 0;
    this.isSilent = true;
    this.bass = 0;
    this.mid = 0;
    this.treb = 0;
    this.bassAtt = 0;
    this.midAtt = 0;
    this.trebAtt = 0;
    this.fluxLow = 0;
    this.fluxMid = 0;
    this.fluxHigh = 0;
    this.fluxTotal = 0;
    this.phraseMean = 0;
    this.phraseNovelty = 0;
    if (hard) {
      this.phases.tunnel = 0;
      this.phases.curl = 0;
      this.phases.palette = 0;
      this.camRoll = this.springs.camRoll.reset(0);
      this.fovPunch = this.springs.fovPunch.reset(0);
      this.kifsAngle = this.springs.kifsAngle.reset(0);
      this._rollSign = 1;
    }
    this._rollFlipCooldown = 0;
    this._frameCount = 0;
    this._elapsed = 0;
    return this._syncState(0);
  }

  /**
   * Samples live Web Audio `AnalyserNode`s (`fftSize = 1024`, `smoothingTimeConstant = 0.0`)
   * and stereo `ChannelSplitterNode(2)` L/R analysers in-place without allocating.
   */
  sampleAnalysers({
    analyser = null,
    analyserL = null,
    analyserR = null,
    channelCount = 2,
    sampleRate = 48000,
    dt = 1 / 60,
    noiseGateThreshold = 0.015,
    forceSilent = false,
    fallbackFrequencyDb = null,
    fallbackWaveform = null,
    fallbackWaveformRight = null,
  } = {}) {
    this.configure({ sampleRate });
    if (!analyser || forceSilent) {
      this.freqBytes.fill(0);
      this.waveBytes.fill(128);
      this.waveBytesL.fill(128);
      this.waveBytesR.fill(128);
      return this._stepInternal(dt, noiseGateThreshold, true);
    }

    if (typeof analyser.getByteFrequencyData === "function" && typeof analyser.getByteTimeDomainData === "function") {
      analyser.getByteFrequencyData(this.freqBytes);
      analyser.getByteTimeDomainData(this.waveBytes);
      if (analyserL && typeof analyserL.getByteTimeDomainData === "function") {
        analyserL.getByteTimeDomainData(this.waveBytesL);
      } else {
        this.waveBytesL.set(this.waveBytes);
      }
      if (channelCount >= 2 && analyserR && typeof analyserR.getByteTimeDomainData === "function") {
        analyserR.getByteTimeDomainData(this.waveBytesR);
      } else {
        this.waveBytesR.set(this.waveBytesL);
      }
      return this._stepInternal(dt, noiseGateThreshold, false);
    }

    if (fallbackFrequencyDb && fallbackWaveform) {
      return this.updateFromFloatSnapshot({
        frequencyDb: fallbackFrequencyDb,
        waveform: fallbackWaveform,
        waveformRight: fallbackWaveformRight,
        dt,
        sampleRate,
        noiseGateThreshold,
        forceSilent,
      });
    }

    this.freqBytes.fill(0);
    this.waveBytes.fill(128);
    this.waveBytesL.fill(128);
    this.waveBytesR.fill(128);
    return this._stepInternal(dt, noiseGateThreshold, true);
  }

  /** Converts float dB / float time-domain snapshots (e.g. lightweight test mocks) into the 1024-byte pipeline. */
  updateFromFloatSnapshot({
    frequencyDb,
    waveform,
    waveformRight = null,
    dt = 1 / 60,
    sampleRate = 48000,
    noiseGateThreshold = 0.015,
    forceSilent = false,
    minDb = -100,
    maxDb = -10,
  } = {}) {
    this.configure({ sampleRate });
    if (forceSilent || !frequencyDb?.length || !waveform?.length) {
      this.freqBytes.fill(0);
      this.waveBytes.fill(128);
      this.waveBytesL.fill(128);
      this.waveBytesR.fill(128);
      return this._stepInternal(dt, noiseGateThreshold, true);
    }
    const fLen = frequencyDb.length;
    const invDb = 1 / Math.max(1, maxDb - minDb);
    const fScale = (fLen - 1) / (PERCEPTUAL_BIN_COUNT - 1);
    for (let i = 0; i < PERCEPTUAL_BIN_COUNT; i += 1) {
      const pos = i * fScale;
      const i0 = Math.floor(pos);
      const i1 = i0 + 1 < fLen ? i0 + 1 : i0;
      const db = frequencyDb[i0] + (frequencyDb[i1] - frequencyDb[i0]) * (pos - i0);
      const norm = Number.isFinite(db) ? Math.min(1, Math.max(0, (db - minDb) * invDb)) : 0;
      this.freqBytes[i] = Math.round(norm * 255);
    }
    const packWave = (src, dst) => {
      const wLen = src.length;
      const wScale = (wLen - 1) / (PERCEPTUAL_FFT_SIZE - 1);
      for (let i = 0; i < PERCEPTUAL_FFT_SIZE; i += 1) {
        const pos = i * wScale;
        const i0 = Math.floor(pos);
        const i1 = i0 + 1 < wLen ? i0 + 1 : i0;
        const s = src[i0] + (src[i1] - src[i0]) * (pos - i0);
        const clamped = Number.isFinite(s) ? Math.min(1, Math.max(-1, s)) : 0;
        dst[i] = Math.round(128 + clamped * 127);
      }
    };
    packWave(waveform, this.waveBytesL);
    if (waveformRight?.length) {
      packWave(waveformRight, this.waveBytesR);
      for (let i = 0; i < PERCEPTUAL_FFT_SIZE; i += 1) {
        this.waveBytes[i] = (this.waveBytesL[i] + this.waveBytesR[i]) >> 1;
      }
    } else {
      this.waveBytesR.set(this.waveBytesL);
      this.waveBytes.set(this.waveBytesL);
    }
    return this._stepInternal(dt, noiseGateThreshold, false);
  }

  /** Direct byte-buffer ingestion hook (zero-GC when passing internal buffers; resamples safely if sizes differ). */
  updateFromBytes({
    freqBytes,
    waveBytes,
    waveBytesL = null,
    waveBytesR = null,
    dt = 1 / 60,
    sampleRate = 48000,
    noiseGateThreshold = 0.015,
    forceSilent = false,
  } = {}) {
    this.configure({ sampleRate });
    if (forceSilent || !freqBytes?.length || !waveBytes?.length) {
      this.freqBytes.fill(0);
      this.waveBytes.fill(128);
      this.waveBytesL.fill(128);
      this.waveBytesR.fill(128);
      return this._stepInternal(dt, noiseGateThreshold, true);
    }
    if (freqBytes !== this.freqBytes) {
      resampleBytes(freqBytes, this.freqBytes, 0, PERCEPTUAL_BIN_COUNT);
    }
    if (waveBytes !== this.waveBytes) {
      resampleBytes(waveBytes, this.waveBytes, 0, PERCEPTUAL_FFT_SIZE);
    }
    const srcL = waveBytesL?.length ? waveBytesL : this.waveBytes;
    if (srcL !== this.waveBytesL) {
      resampleBytes(srcL, this.waveBytesL, 0, PERCEPTUAL_FFT_SIZE);
    }
    const srcR = waveBytesR?.length ? waveBytesR : this.waveBytesL;
    if (srcR !== this.waveBytesR) {
      resampleBytes(srcR, this.waveBytesR, 0, PERCEPTUAL_FFT_SIZE);
    }
    return this._stepInternal(dt, noiseGateThreshold, false);
  }

  _stepInternal(dt, noiseGateThreshold = 0.015, forceSilent = false) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 1 / 60;
    this._frameCount += 1;
    this._elapsed += safeDt;

    // 1. Stereo-safe RMS energy (opposite-polarity L/R channels never cancel to zero)
    this.rmsL = forceSilent ? 0 : byteWaveRms(this.waveBytesL);
    this.rmsR = forceSilent ? 0 : byteWaveRms(this.waveBytesR);
    this.rms = forceSilent ? 0 : combineStereoEnergy(this.rmsL, this.rmsR);

    let maxSpecByte = 0;
    if (!forceSilent) {
      for (let i = 1; i < PERCEPTUAL_BIN_COUNT; i += 1) {
        if (this.freqBytes[i] > maxSpecByte) maxSpecByte = this.freqBytes[i];
      }
    }

    // Exact digital silence snaps True Silence Gate shut immediately (0.000 troughs / stopped capture)
    const digitalSilence = forceSilent || (this.rms <= 1e-6 && maxSpecByte === 0);
    const gateFloor = Number.isFinite(noiseGateThreshold) ? Math.max(0, noiseGateThreshold) : 0.015;
    const gateLo = Math.max(SILENCE_RMS_LO, gateFloor * 0.25);
    const gateHi = Math.max(SILENCE_RMS_HI, gateLo + 0.0035, gateFloor * 0.95);

    if (digitalSilence) {
      this.rmsFast = 0;
      this.silenceGain = 0;
      this.isSilent = true;
      this.avg.fill(0);
      this.imm.fill(0);
      this.prevLogMag.fill(0);
      this.fluxMean.fill(0);
      this.flux.fill(0);
    } else {
      const fastAlpha = 1 - Math.exp(-safeDt / 0.015);
      this.rmsFast += fastAlpha * (this.rms - this.rmsFast);
      const specEnergyProxy = (maxSpecByte / 255) * 0.04;
      const effectiveSignal = Math.max(this.rms, this.rmsFast, specEnergyProxy);
      const targetGate = smoothstep(gateLo, gateHi, effectiveSignal);
      const gateTau = targetGate > this.silenceGain ? SILENCE_ATTACK_TAU_SEC : SILENCE_RELEASE_TAU_SEC;
      const gateAlpha = 1 - Math.exp(-safeDt / gateTau);
      this.silenceGain += gateAlpha * (targetGate - this.silenceGain);
      if (this.silenceGain < 1e-4) this.silenceGain = 0;
      else if (this.silenceGain > 0.9995) this.silenceGain = 1;
      this.isSilent = this.silenceGain <= 0.001;
    }

    // 2. MilkDrop adjustRateToFPS(0.20 attack, 0.80 release, 0.992 longAvg, dt) + Log Half-Wave Spectral Flux
    const rAttack = adjustRateToFPS(MILKDROP_ATTACK_RATE, safeDt);
    const rRelease = adjustRateToFPS(MILKDROP_RELEASE_RATE, safeDt);
    const rLong = adjustRateToFPS(
      this._elapsed <= MILKDROP_LONG_AVG_WARMUP_SECONDS ? MILKDROP_LONG_AVG_WARMUP_RATE : MILKDROP_LONG_AVG_RATE,
      safeDt,
    );
    const fluxMeanAlpha = 1 - Math.exp(-safeDt / FLUX_MEAN_TAU_SECONDS);

    if (!digitalSilence) {
      for (let b = 0; b < 3; b += 1) {
        const [start, stop] = this.bandRanges[b];
        const span = Math.max(1, stop - start);
        let magSum = 0;
        let posLogDiffSum = 0;

        for (let k = start; k < stop; k += 1) {
          const mag = this.freqBytes[k] * (1 / 255);
          magSum += mag;
          const logM = Math.log(1.0 + 4.0 * mag);
          const diff = logM - this.prevLogMag[k];
          if (diff > 0) posLogDiffSum += diff;
          this.prevLogMag[k] = logM;
        }

        const imm = magSum / span;
        this.imm[b] = imm;

        const rShort = imm > this.avg[b] ? rAttack : rRelease;
        this.avg[b] = this.avg[b] * rShort + imm * (1.0 - rShort);

        if (!this.isSilent && imm > 1e-4) {
          this.longAvg[b] = this.longAvg[b] * rLong + imm * (1.0 - rLong);
        }

        const meanPositiveDiff = posLogDiffSum / span;
        const centeredFlux = Math.max(0.0, meanPositiveDiff - this.fluxMean[b]);
        this.fluxMean[b] += fluxMeanAlpha * (meanPositiveDiff - this.fluxMean[b]);
        this.flux[b] = centeredFlux * this.silenceGain;
      }
    }

    const sg = this.silenceGain;
    const d0 = Math.max(this.longAvg[0], LONG_AVG_FLOOR);
    const d1 = Math.max(this.longAvg[1], LONG_AVG_FLOOR);
    const d2 = Math.max(this.longAvg[2], LONG_AVG_FLOOR);

    this.bass = digitalSilence ? 0 : Math.min(4.0, this.imm[0] / d0) * sg;
    this.mid = digitalSilence ? 0 : Math.min(4.0, this.imm[1] / d1) * sg;
    this.treb = digitalSilence ? 0 : Math.min(4.0, this.imm[2] / d2) * sg;

    this.bassAtt = digitalSilence ? 0 : Math.min(4.0, this.avg[0] / d0) * sg;
    this.midAtt = digitalSilence ? 0 : Math.min(4.0, this.avg[1] / d1) * sg;
    this.trebAtt = digitalSilence ? 0 : Math.min(4.0, this.avg[2] / d2) * sg;

    this.fluxLow = digitalSilence ? 0 : this.flux[0];
    this.fluxMid = digitalSilence ? 0 : this.flux[1];
    this.fluxHigh = digitalSilence ? 0 : this.flux[2];
    this.fluxTotal = 0.50 * this.fluxLow + 0.30 * this.fluxMid + 0.20 * this.fluxHigh;

    const phraseAlpha = 1 - Math.exp(-safeDt / 6.0);
    this.phraseMean += phraseAlpha * (this.fluxTotal - this.phraseMean);
    this.phraseNovelty = digitalSilence ? 0 : Math.max(0, this.fluxTotal - this.phraseMean * 1.65) * sg;

    // 3. Strictly monotonic forward phase integrators (dPhi/dt > 0 ALWAYS; zero backwards scrubbing)
    this.phases.tunnel += safeDt * (0.65 + 2.40 * Math.pow(Math.max(0.0, this.bassAtt - 0.80), 1.3));
    this.phases.curl += safeDt * (0.30 + 1.15 * Math.max(0.0, this.midAtt - 0.85));
    this.phases.palette += safeDt * (0.08 + 0.90 * this.fluxHigh);

    // 4. Unconditionally stable k2Stable 2nd-order damped springs (camRoll, fovPunch, kifsAngle)
    this._rollFlipCooldown = Math.max(0, this._rollFlipCooldown - safeDt);
    if (!this.isSilent && this.fluxLow > 0.08 && this._rollFlipCooldown <= 0) {
      this._rollSign = -this._rollSign;
      this._rollFlipCooldown = 0.16;
    }
    const stereoTilt = Math.max(-0.5, Math.min(0.5, this.rmsR - this.rmsL));
    const camRollTarget = sg * (this._rollSign * Math.min(0.35, this.fluxLow * 1.10) + stereoTilt * 0.25);
    const fovPunchTarget = sg * Math.min(0.45, this.fluxLow * 1.35 + Math.max(0.0, this.bassAtt - 1.0) * 0.22);
    const kifsAngleTarget = sg * Math.min(0.85, 0.28 * Math.max(0.0, this.midAtt - 0.75) + 0.95 * this.fluxMid + 0.45 * this.fluxHigh);

    this.camRoll = this.springs.camRoll.step(camRollTarget, safeDt);
    this.fovPunch = this.springs.fovPunch.step(fovPunchTarget, safeDt);
    this.kifsAngle = this.springs.kifsAngle.step(kifsAngleTarget, safeDt);

    // 5. Pack 512x2 R8 GPU audio texture (Row 0 = 512-bin FFT, Row 1 = phase-stabilized 512-sample waveform)
    let zcOffset = 0;
    if (this.isSilent) {
      this.audioTextureData.fill(0, 0, PERCEPTUAL_TEX_WIDTH);
      this.audioTextureData.fill(128, PERCEPTUAL_TEX_WIDTH, PERCEPTUAL_TEX_WIDTH * 2);
    } else {
      this.audioTextureData.set(this.freqBytes, 0);
      zcOffset = findZeroCrossingOffset(this.waveBytes, PERCEPTUAL_TEX_WIDTH);
      for (let i = 0; i < PERCEPTUAL_TEX_WIDTH; i += 1) {
        this.audioTextureData[PERCEPTUAL_TEX_WIDTH + i] = this.waveBytes[zcOffset + i];
      }
    }

    return this._syncState(zcOffset);
  }

  _syncState(zcOffset = 0) {
    const s = this.state;
    s.isSilent = this.isSilent;
    s.silenceGain = this.silenceGain;
    s.rms = this.rms;
    s.rmsL = this.rmsL;
    s.rmsR = this.rmsR;
    s.bass = this.bass;
    s.mid = this.mid;
    s.treb = this.treb;
    s.bassAtt = this.bassAtt;
    s.midAtt = this.midAtt;
    s.trebAtt = this.trebAtt;
    s.fluxLow = this.fluxLow;
    s.fluxMid = this.fluxMid;
    s.fluxHigh = this.fluxHigh;
    s.fluxTotal = this.fluxTotal;
    s.phraseNovelty = this.phraseNovelty;
    s.camRoll = this.camRoll;
    s.fovPunch = this.fovPunch;
    s.kifsAngle = this.kifsAngle;
    s.zeroCrossingOffset = zcOffset;
    return s;
  }

  /**
   * ZUR v9.0.1: Builds the zero-GC visual perceptual carrier applying `visualSilenceGain = alwaysLit ? 1 : rawSilenceGain`,
   * monotonic idle breath band blending (`1 - smoothstep(0.02, 0.22, liveRms)`), `phraseNovelty = 0` on raw silence,
   * and the `512x2 R8` GPU audio texture floor while keeping `this.state` 100% raw & truthful.
   */
  getVisualState({ alwaysLit = true, liveRms = this.rms, phaseSeconds = this._elapsed } = {}) {
    const lit = Boolean(alwaysLit);
    const rmsVal = Number.isFinite(liveRms) ? Math.max(0, liveRms) : this.rms;
    const idle = computeIdleBreath(phaseSeconds, this._idleBreath);
    const weight = alwaysLitIdleWeight(rmsVal, lit);
    const visualSg = computeVisualSilenceGain(this.silenceGain, lit);
    packAlwaysLitAudioTexture(this.audioTextureData, this.visualAudioTextureData, {
      liveRms: rmsVal,
      phaseSeconds,
      alwaysLit: lit,
    });

    const vs = this.visualState;
    vs.fftSize = this.fftSize;
    vs.sampleRate = this.sampleRate;
    vs.alwaysLit = lit;
    vs.rawIsSilent = this.isSilent;
    vs.rawSilenceGain = this.silenceGain;
    vs.isSilent = lit ? false : this.isSilent;
    vs.silenceGain = visualSg;
    vs.rms = blendAlwaysLitBand(rmsVal, idle.rms, rmsVal, lit);
    vs.rmsL = this.rmsL;
    vs.rmsR = this.rmsR;
    vs.bass = blendAlwaysLitBand(this.bass, idle.bassAtt, rmsVal, lit);
    vs.mid = blendAlwaysLitBand(this.mid, idle.midAtt, rmsVal, lit);
    vs.treb = blendAlwaysLitBand(this.treb, idle.trebAtt, rmsVal, lit);
    vs.bassAtt = blendAlwaysLitBand(this.bassAtt, idle.bassAtt, rmsVal, lit);
    vs.midAtt = blendAlwaysLitBand(this.midAtt, idle.midAtt, rmsVal, lit);
    vs.trebAtt = blendAlwaysLitBand(this.trebAtt, idle.trebAtt, rmsVal, lit);
    vs.fluxLow = blendAlwaysLitBand(this.fluxLow, idle.fluxLow, rmsVal, lit);
    vs.fluxMid = blendAlwaysLitBand(this.fluxMid, idle.fluxMid, rmsVal, lit);
    vs.fluxHigh = blendAlwaysLitBand(this.fluxHigh, idle.fluxHigh, rmsVal, lit);
    vs.fluxTotal = 0.50 * vs.fluxLow + 0.30 * vs.fluxMid + 0.20 * vs.fluxHigh;
    vs.phraseNovelty = this.isSilent ? 0 : this.phraseNovelty;
    const idleCamRoll = lit ? weight * 0.045 * Math.sin(phaseSeconds * 0.38) : 0;
    const idleKifsAngle = lit ? weight * (0.14 + 0.05 * Math.sin(phaseSeconds * 0.31)) : 0;
    vs.camRoll = Math.abs(this.camRoll) >= Math.abs(idleCamRoll) ? this.camRoll : idleCamRoll;
    vs.fovPunch = this.fovPunch;
    vs.kifsAngle = Math.max(this.kifsAngle, idleKifsAngle);
    vs.zeroCrossingOffset = this.state.zeroCrossingOffset;
    return vs;
  }
}
