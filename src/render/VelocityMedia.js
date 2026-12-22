/**
 * ZUR v6.6 (Velocity-PC Low-GPU Media Pipeline):
 * 1. Pre-baked 256x256 tileable RGBA8 value/gradient Noise LUT in RAM (uploaded once to gl.TEXTURE4, REPEAT + LINEAR).
 * 2. Zero-allocation 512x2 R8 live FFT + Waveform texture (uploaded per-frame via texSubImage2D on gl.TEXTURE3,
 *    UNPACK_ALIGNMENT = 1, LINEAR, CLAMP_TO_EDGE).
 *    - Row 0 (0..511): resampled FFT spectrum [0..255] from ANY frequencyBinCount (256..2048).
 *    - Row 1 (512..1023): resampled time-domain waveform [0..255], flat 128 in silence.
 */

export const NOISE_LUT_SIZE = 256;
export const AUDIO_TEX_WIDTH = 512;
export const AUDIO_TEX_HEIGHT = 2;
export const AUDIO_TEX_UNIT = 3; // gl.TEXTURE3 -> u_audioTex = 3
export const NOISE_TEX_UNIT = 4; // gl.TEXTURE4 -> u_noiseTex = 4

function hash2Periodic(ix, iy, period, seed) {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(u, v, period, seed) {
  const gx = u * period;
  const gy = v * period;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2Periodic(x0, y0, period, seed);
  const n10 = hash2Periodic(x0 + 1, y0, period, seed);
  const n01 = hash2Periodic(x0, y0 + 1, period, seed);
  const n11 = hash2Periodic(x0 + 1, y0 + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Generates ONE tileable 256x256 RGBA8 noise LUT in RAM at boot:
 * - R: smooth low-frequency tileable noise (period 16)
 * - G: medium-frequency tileable noise (period 32)
 * - B: orthogonal phase-shifted smooth noise (period 16, seed 3) for 1-tap domain warp
 * - A: high-frequency detail noise (period 64)
 */
export function generateTileableNoiseLut(size = NOISE_LUT_SIZE) {
  const data = new Uint8Array(size * size * 4);
  const inv = 1 / size;
  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    const v = y * inv;
    for (let x = 0; x < size; x += 1) {
      const u = x * inv;
      data[offset] = Math.round(tileableValueNoise(u, v, 16, 1) * 255);
      data[offset + 1] = Math.round(tileableValueNoise(u, v, 32, 2) * 255);
      data[offset + 2] = Math.round(tileableValueNoise(u, v, 16, 3) * 255);
      data[offset + 3] = Math.round(tileableValueNoise(u, v, 64, 4) * 255);
      offset += 4;
    }
  }
  return data;
}

/** Linearly resamples a byte source array of ANY length (e.g. 256..2048) into dst[dstOffset..dstOffset+dstLen-1]. */
export function resampleBytes(src, dst, dstOffset, dstLen) {
  const srcLen = src?.length ?? 0;
  if (srcLen <= 0) return;
  if (srcLen === dstLen) {
    for (let i = 0; i < dstLen; i += 1) dst[dstOffset + i] = src[i];
    return;
  }
  const scale = (srcLen - 1) / Math.max(dstLen - 1, 1);
  for (let i = 0; i < dstLen; i += 1) {
    const pos = i * scale;
    const i0 = Math.floor(pos);
    const i1 = i0 + 1 < srcLen ? i0 + 1 : i0;
    const frac = pos - i0;
    dst[dstOffset + i] = Math.round(src[i0] + (src[i1] - src[i0]) * frac);
  }
}

/**
 * Reusable zero-allocation 512x2 R8 audio texture packer.
 * Allocates ONE Uint8Array(1024) up front and reuses it every frame (zero per-frame GC).
 */
export class AudioTexturePacker {
  constructor() {
    this.width = AUDIO_TEX_WIDTH;
    this.height = AUDIO_TEX_HEIGHT;
    this.data = new Uint8Array(AUDIO_TEX_WIDTH * AUDIO_TEX_HEIGHT);
    this.freqScratch = new Uint8Array(1024);
    this.waveScratch = new Uint8Array(2048);
    this.fillSilence();
  }

  /** Resets Row 0 to 0 (silent FFT) and Row 1 to flat 128 (centered zero waveform). */
  fillSilence() {
    this.data.fill(0, 0, AUDIO_TEX_WIDTH);
    this.data.fill(128, AUDIO_TEX_WIDTH, AUDIO_TEX_WIDTH * 2);
    return this.data;
  }

  /** Packs byte FFT (any bin count 256..2048) into Row 0 and byte waveform (any fftSize) into Row 1. */
  packBytes(freqBytes, waveBytes, { isSilent = false } = {}) {
    if (isSilent || !freqBytes?.length || !waveBytes?.length) {
      return this.fillSilence();
    }
    resampleBytes(freqBytes, this.data, 0, AUDIO_TEX_WIDTH);
    resampleBytes(waveBytes, this.data, AUDIO_TEX_WIDTH, AUDIO_TEX_WIDTH);
    return this.data;
  }

  /** Packs Float32 dB spectrum (-100..0 dB) and Float32 waveform (-1..+1) from AudioEngine.readSnapshot(). */
  packFloatSnapshot(frequencyDb, waveform, { isSilent = false, minDb = -96, maxDb = -10 } = {}) {
    if (isSilent || !frequencyDb?.length || !waveform?.length) {
      return this.fillSilence();
    }
    const fLen = frequencyDb.length;
    const invRange = 1 / Math.max(maxDb - minDb, 1);
    const fScale = (fLen - 1) / (AUDIO_TEX_WIDTH - 1);
    for (let i = 0; i < AUDIO_TEX_WIDTH; i += 1) {
      const pos = i * fScale;
      const i0 = Math.floor(pos);
      const i1 = i0 + 1 < fLen ? i0 + 1 : i0;
      const db = frequencyDb[i0] + (frequencyDb[i1] - frequencyDb[i0]) * (pos - i0);
      const norm = Math.max(0, Math.min(1, (db - minDb) * invRange));
      this.data[i] = Math.round(norm * 255);
    }
    const wLen = waveform.length;
    const wScale = (wLen - 1) / (AUDIO_TEX_WIDTH - 1);
    for (let i = 0; i < AUDIO_TEX_WIDTH; i += 1) {
      const pos = i * wScale;
      const i0 = Math.floor(pos);
      const i1 = i0 + 1 < wLen ? i0 + 1 : i0;
      const sample = waveform[i0] + (waveform[i1] - waveform[i0]) * (pos - i0);
      const clamped = Math.max(-1, Math.min(1, sample));
      this.data[AUDIO_TEX_WIDTH + i] = Math.round(128 + clamped * 127);
    }
    return this.data;
  }

  /**
   * Populates synthetic Row 0 FFT + Row 1 waveform pulses for Test Beat / Demo Beat
   * (strictly flat 128 on Row 1 and 0 on Row 0 during silence troughs).
   */
  packSyntheticBeat({ active = false, phase = 0, bass = 0, mid = 0, high = 0 } = {}) {
    if (!active || (bass <= 0.001 && mid <= 0.001 && high <= 0.001)) {
      return this.fillSilence();
    }
    for (let i = 0; i < AUDIO_TEX_WIDTH; i += 1) {
      const u = i / (AUDIO_TEX_WIDTH - 1);
      const lowEnv = Math.exp(-u * 10.0) * bass;
      const midEnv = Math.exp(-((u - 0.32) ** 2) * 32.0) * mid;
      const highEnv = Math.exp(-((u - 0.72) ** 2) * 28.0) * high;
      const spec = Math.max(0, Math.min(1, lowEnv + midEnv + highEnv));
      this.data[i] = Math.round(spec * 255);

      const wave = Math.sin(u * Math.PI * 8.0 + phase * 6.0) * bass * 0.65
        + Math.sin(u * Math.PI * 24.0 + phase * 12.0) * mid * 0.35
        + Math.sin(u * Math.PI * 48.0 - phase * 18.0) * high * 0.2;
      const clamped = Math.max(-1, Math.min(1, wave));
      this.data[AUDIO_TEX_WIDTH + i] = Math.round(128 + clamped * 127);
    }
    return this.data;
  }

  /** Ensures reusable scratch buffers match an AnalyserNode without per-frame GC. */
  packFromAnalyser(analyser, { isSilent = false } = {}) {
    if (isSilent || !analyser) return this.fillSilence();
    const bins = analyser.frequencyBinCount || 1024;
    const fftSize = analyser.fftSize || bins * 2;
    if (this.freqScratch.length !== bins) this.freqScratch = new Uint8Array(bins);
    if (this.waveScratch.length !== fftSize) this.waveScratch = new Uint8Array(fftSize);
    analyser.getByteFrequencyData(this.freqScratch);
    analyser.getByteTimeDomainData(this.waveScratch);
    return this.packBytes(this.freqScratch, this.waveScratch, { isSilent: false });
  }
}

/** Uploads the pre-baked 256x256 RGBA8 Noise LUT once to gl.TEXTURE4 (REPEAT + LINEAR). */
export function createNoiseLutTexture(gl, lutData = null) {
  const data = lutData || generateTileableNoiseLut(NOISE_LUT_SIZE);
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + NOISE_TEX_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, NOISE_LUT_SIZE, NOISE_LUT_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

/** Creates the 512x2 R8 live audio texture once on gl.TEXTURE3 (LINEAR, CLAMP_TO_EDGE, UNPACK_ALIGNMENT = 1). */
export function createAudioR8Texture(gl, initialData) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, AUDIO_TEX_WIDTH, AUDIO_TEX_HEIGHT, 0, gl.RED, gl.UNSIGNED_BYTE, initialData);
  return tex;
}

/** Zero-allocation per-frame texSubImage2D upload on gl.TEXTURE3 (gl.RED, UNSIGNED_BYTE, UNPACK_ALIGNMENT = 1). */
export function uploadAudioR8Texture(gl, texture, data) {
  gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AUDIO_TEX_WIDTH, AUDIO_TEX_HEIGHT, gl.RED, gl.UNSIGNED_BYTE, data);
}
