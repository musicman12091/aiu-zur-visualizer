/**
 * ZUR v9.0-B — Silence-Safe Butterchurn Stage (`src/render/ButterchurnStage.js`)
 *
 * Wraps the zero-CDN Rollup ESM bundle (`src/vendor/butterchurn.esm.js`) on bottom Canvas A
 * (`#zur-canvas-butterchurn`, `z-index: 1`, `pixelRatio: 1`, `<= 1M px` cap):
 *   - Configured strictly with `{ pixelRatio: 1, textureRatio: 1, meshWidth: 48, meshHeight: 48 }`.
 *   - Fed per frame via `render({ audioLevels: { timeByteArray, timeByteArrayL, timeByteArrayR } })`.
 *   - Triggers `launchSongTitleAnim("AI: UNDERGROUND")` on preset load and musical phrase boundaries.
 *   - Enforces True Silence Gate: because Butterchurn blits its internal WebGL2 `OffscreenCanvas` to
 *     `outputCanvas` via a 2D context (`outputGl`), whenever `silenceGain <= 0.001` we clear
 *     `outputCanvas` to `#000000` (`ctx2d.fillRect(0, 0, w, h)`) and skip `visualizer.render()`,
 *     then ramp blit opacity smoothly (`0 -> 1`) on audio onset.
 */

import Butterchurn from "../vendor/butterchurn.esm.js";
import { PERCEPTUAL_FFT_SIZE, alwaysLitIdleWeight } from "../audio/PerceptualAudioChoreographer.js";

export const BUTTERCHURN_SONG_TITLE = "AI: UNDERGROUND";
export const BUTTERCHURN_PIXEL_RATIO = 1;
export const BUTTERCHURN_TEXTURE_RATIO = 1;
export const BUTTERCHURN_MESH_WIDTH = 48;
export const BUTTERCHURN_MESH_HEIGHT = 48;
export const BUTTERCHURN_SILENCE_FLOOR = 0.001;
export const BUTTERCHURN_ONSET_TAU_SEC = 0.045;
export const BUTTERCHURN_PHRASE_COOLDOWN_SEC = 18.0;
export const BUTTERCHURN_PHRASE_NOVELTY_THRESHOLD = 0.11;
export const BUTTERCHURN_SILENCE_REENTRY_SEC = 1.8;
export const BUTTERCHURN_IDLE_WAVE_AMP = 14;

/**
 * ZUR v9.0.1: Populates pre-allocated 1024-byte stereo `Uint8Array` waveforms (`128 +- 14` multi-sine
 * spanning bass, mid, and treble FFT bins) for `Butterchurn.render({ elapsedTime, audioLevels })`
 * when `alwaysLit && rawSilent` (including suspended boot `AudioContext`).
 */
export function fillSyntheticIdleAudioLevels(
  timeSeconds,
  outWave,
  outWaveL = outWave,
  outWaveR = outWaveL,
  amplitude = BUTTERCHURN_IDLE_WAVE_AMP,
) {
  const t = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  const amp = Number.isFinite(amplitude) ? Math.max(0, Math.min(64, amplitude)) : BUTTERCHURN_IDLE_WAVE_AMP;
  const n = outWave.length;
  const tauOverN = (Math.PI * 2) / Math.max(1, n);
  const p1 = t * 2.1;
  const p2 = t * 3.4 + 0.7;
  const p3 = t * 5.3 + 1.9;
  const env = 0.90 + 0.10 * Math.sin(t * 0.65);
  const lo = Math.max(0, Math.round(128 - amp));
  const hi = Math.min(255, Math.round(128 + amp));
  for (let i = 0; i < n; i += 1) {
    const u = i * tauOverN;
    const sL = (
      0.52 * Math.sin(u * 3 + p1)
      + 0.31 * Math.sin(u * 13 - p2)
      + 0.17 * Math.sin(u * 53 + p3)
    ) * amp * env;
    const sR = (
      0.52 * Math.sin(u * 3 + p1 + 0.55)
      + 0.31 * Math.cos(u * 13 - p2 + 0.35)
      + 0.17 * Math.sin(u * 53 - p3 + 0.8)
    ) * amp * env;
    const bL = Math.max(lo, Math.min(hi, Math.round(128 + sL)));
    const bR = Math.max(lo, Math.min(hi, Math.round(128 + sR)));
    outWaveL[i] = bL;
    outWaveR[i] = bR;
    outWave[i] = (bL + bR) >> 1;
  }
  return outWave;
}

function isFlat128Wave(arr) {
  if (!arr || !arr.length) return true;
  for (let i = 0; i < arr.length; i += 4) {
    if (Math.abs(arr[i] - 128) > 1) return false;
  }
  return true;
}

function isExternalUrl(url) {
  return /^(?:https?:)?\/\//i.test(String(url || "").trim());
}

export class ButterchurnStage {
  constructor({
    canvas,
    audioContext,
    width = 1000,
    height = 1000,
    songTitle = BUTTERCHURN_SONG_TITLE,
    createVisualizer = null,
  } = {}) {
    this.canvas = canvas || null;
    this.audioContext = audioContext || null;
    this.songTitle = typeof songTitle === "string" && songTitle.trim()
      ? songTitle.trim()
      : BUTTERCHURN_SONG_TITLE;

    this.width = Math.max(2, Math.floor(Number.isFinite(width) ? width : 1000));
    this.height = Math.max(2, Math.floor(Number.isFinite(height) ? height : 1000));
    if (this.canvas) {
      this.canvas.width = this.width;
      this.canvas.height = this.height;
    }

    this.rendererOpts = Object.freeze({
      pixelRatio: BUTTERCHURN_PIXEL_RATIO,
      textureRatio: BUTTERCHURN_TEXTURE_RATIO,
      meshWidth: BUTTERCHURN_MESH_WIDTH,
      meshHeight: BUTTERCHURN_MESH_HEIGHT,
    });

    const factory = typeof createVisualizer === "function"
      ? createVisualizer
      : (ctx, outCanvas, opts) => Butterchurn.createVisualizer(ctx, outCanvas, opts);

    this.visualizer = null;
    this.ctx2d = null;
    this.error = "";
    this.ready = false;

    if (this.canvas && this.audioContext) {
      try {
        this.visualizer = factory(this.audioContext, this.canvas, {
          width: this.width,
          height: this.height,
          ...this.rendererOpts,
        });
        this.ctx2d = this.visualizer?.outputGl
          || this.canvas.getContext?.("2d", { willReadFrequently: false })
          || null;
        this.ready = Boolean(this.visualizer && this.ctx2d);
      } catch (err) {
        this.error = err?.message || String(err);
        this.ready = false;
      }
    } else if (this.canvas?.getContext) {
      this.ctx2d = this.canvas.getContext("2d", { willReadFrequently: false });
    }

    this.hasPreset = false;
    this.loadingPreset = false;
    this._loadToken = 0;
    this._defaultPresetPromise = null;
    this.activePresetId = "";
    this.activePresetTitle = "";
    this.activePresetAuthor = "";

    this.opacity = 0;
    this.isSilent = true;
    this.alwaysLit = false;
    this._idleTime = 0;
    this._silentDurationSec = 0;
    this._phraseCooldown = 0;

    this.titleLaunchCount = 0;
    this.renderCount = 0;
    this.skippedSilenceCount = 0;
    this.syntheticIdleFrameCount = 0;

    // Pre-allocated zero-GC fallback stereo 1024-byte silent + synthetic idle wave buffers and render carrier
    const flatWave = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    const flatWaveL = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    const flatWaveR = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    this._idleWave = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    this._idleWaveL = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    this._idleWaveR = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    this._blendWave = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    this._blendWaveL = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    this._blendWaveR = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    this._fallbackAudioLevels = {
      timeByteArray: flatWave,
      timeByteArrayL: flatWaveL,
      timeByteArrayR: flatWaveR,
    };
    this._audioLevelsCarrier = {
      timeByteArray: flatWave,
      timeByteArrayL: flatWaveL,
      timeByteArrayR: flatWaveR,
    };
    this._renderCallArgs = {
      audioLevels: this._audioLevelsCarrier,
      elapsedTime: 1 / 60,
    };

    this.clearToBlack();
  }

  /** Clears outputCanvas directly via 2D context to opaque `#000000` (`maxRGB === 0`). */
  clearToBlack() {
    if (!this.ctx2d) return;
    this.ctx2d.globalAlpha = 1;
    this.ctx2d.fillStyle = "#000000";
    this.ctx2d.fillRect(0, 0, this.width, this.height);
  }

  /** Resizes outputCanvas and Butterchurn internal WebGL2 targets at `pixelRatio = 1, textureRatio = 1`. */
  resize(width, height) {
    const w = Math.max(2, Math.floor(Number.isFinite(width) ? width : this.width));
    const h = Math.max(2, Math.floor(Number.isFinite(height) ? height : this.height));
    const canvasChanged = Boolean(this.canvas && (this.canvas.width !== w || this.canvas.height !== h));
    if (w === this.width && h === this.height && !canvasChanged) return;
    this.width = w;
    this.height = h;
    if (this.canvas) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.visualizer?.setRendererSize?.(w, h, this.rendererOpts);
    if ((!this.alwaysLit && (this.isSilent || this.opacity <= BUTTERCHURN_SILENCE_FLOOR)) || !this.hasPreset) {
      this.clearToBlack();
    }
  }

  /** Launches Butterchurn's built-in MilkDrop song title animation (`"AI: UNDERGROUND"`). */
  launchSongTitleAnim(text = this.songTitle) {
    if (!this.visualizer || typeof this.visualizer.launchSongTitleAnim !== "function") return false;
    const label = typeof text === "string" && text.trim() ? text.trim() : this.songTitle;
    this.visualizer.launchSongTitleAnim(label);
    this.titleLaunchCount += 1;
    this._phraseCooldown = BUTTERCHURN_PHRASE_COOLDOWN_SEC;
    return true;
  }

  /**
   * Compiles and loads a MilkDrop2 JSON preset object into Butterchurn (WASM or JS equations).
   * Fires `launchSongTitleAnim("AI: UNDERGROUND")` on load unless `launchTitle === false`.
   */
  async loadPreset(presetMap, {
    blendTime = 0,
    id = "",
    title = "",
    author = "",
    launchTitle = true,
    songTitle = this.songTitle,
  } = {}) {
    if (!this.visualizer || !presetMap || typeof presetMap !== "object") return false;
    const token = ++this._loadToken;
    this.loadingPreset = true;
    try {
      await this.visualizer.loadPreset(presetMap, Number.isFinite(blendTime) ? Math.max(0, blendTime) : 0);
      if (token !== this._loadToken) return false;
      this.hasPreset = true;
      this.loadingPreset = false;
      if (id) this.activePresetId = String(id);
      if (title) this.activePresetTitle = String(title);
      if (author) this.activePresetAuthor = String(author);
      if (launchTitle) {
        this.launchSongTitleAnim(songTitle);
      }
      if (this.isSilent && !this.alwaysLit) {
        this.clearToBlack();
      }
      return true;
    } catch (err) {
      if (token === this._loadToken) {
        this.loadingPreset = false;
        this.error = err?.message || String(err);
      }
      throw err;
    }
  }

  /** Fetches a local `./presets/*.json` file (strictly rejecting external CDN URLs) and loads it. */
  async loadPresetUrl(url, opts = {}) {
    if (typeof url !== "string" || !url.trim() || isExternalUrl(url)) {
      throw new Error(`ButterchurnStage refused non-local preset URL: ${url}`);
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load local preset ${url} (HTTP ${res.status})`);
    const presetMap = await res.json();
    return this.loadPreset(presetMap, opts);
  }

  /** Lazily loads the first preset from local `./presets/manifest.json` if none is loaded yet. */
  async ensureDefaultPreset(manifestUrl = "./presets/manifest.json") {
    if (this.hasPreset || this.loadingPreset) return true;
    if (this._defaultPresetPromise) return this._defaultPresetPromise;
    if (isExternalUrl(manifestUrl)) {
      throw new Error(`ButterchurnStage refused non-local manifest URL: ${manifestUrl}`);
    }
    this._defaultPresetPromise = (async () => {
      try {
        const res = await fetch(manifestUrl);
        if (!res.ok) return false;
        const manifest = await res.json();
        const first = Array.isArray(manifest?.presets) ? manifest.presets[0] : null;
        if (!first?.file) return false;
        return await this.loadPresetUrl(first.file, {
          blendTime: 0,
          id: first.id || "",
          title: first.title || "",
          author: Array.isArray(first.authors) && first.authors.length ? first.authors.join(" + ") : (first.author || ""),
          launchTitle: true,
        });
      } finally {
        this._defaultPresetPromise = null;
      }
    })();
    return this._defaultPresetPromise;
  }

  /**
   * Renders one audio-reactive MilkDrop2 frame onto `outputCanvas`.
   * - When `!alwaysLit` and `silenceGain <= 0.001`: clears `outputCanvas` to `#000000` (`maxRGB === 0`) and skips `visualizer.render()`.
   * - When `alwaysLit && rawSilent` (incl. suspended boot): generates synthetic stereo `Uint8Array(1024)` `audioLevels`
   *   (`128 +- 14` multi-sine) and passes `{ elapsedTime, audioLevels }` to `visualizer.render(...)`.
   */
  render({
    audioLevels = null,
    timeByteArray = null,
    timeByteArrayL = null,
    timeByteArrayR = null,
    silenceGain = 0,
    alwaysLit = false,
    rawSilent = false,
    liveRms = 0,
    deltaSeconds = 1 / 60,
    phraseNovelty = 0,
    isPhrase = false,
  } = {}) {
    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? Math.min(deltaSeconds, 0.25) : 1 / 60;
    const rawSg = Number.isFinite(silenceGain) ? Math.min(1, Math.max(0, silenceGain)) : 0;
    const lit = Boolean(alwaysLit);
    this.alwaysLit = lit;
    const sg = lit ? 1 : rawSg;
    this._phraseCooldown = Math.max(0, this._phraseCooldown - dt);
    this._idleTime += dt;

    if (sg <= BUTTERCHURN_SILENCE_FLOOR) {
      this.isSilent = true;
      this._silentDurationSec += dt;
      this.opacity = 0;
      this.clearToBlack();
      this.skippedSilenceCount += 1;
      return { rendered: false, opacity: 0, isSilent: true, syntheticIdle: false };
    }

    const wasLongSilence = !lit && this._silentDurationSec >= BUTTERCHURN_SILENCE_REENTRY_SEC;
    this.isSilent = false;
    this._silentDurationSec = 0;

    // Smooth exponential onset ramp (0 -> sg -> 1) so emerging from black never pops or strobes
    const attackAlpha = 1 - Math.exp(-dt / BUTTERCHURN_ONSET_TAU_SEC);
    const ramped = this.opacity + attackAlpha * (sg - this.opacity);
    this.opacity = ramped >= 0.995 && sg >= 0.995 ? 1 : Math.min(sg, Math.max(0, ramped));

    if (!this.ready || !this.visualizer || !this.hasPreset) {
      this.clearToBlack();
      return { rendered: false, opacity: this.opacity, isSilent: false, syntheticIdle: false };
    }

    const novelty = rawSilent ? 0 : (Number.isFinite(phraseNovelty) ? phraseNovelty : 0);
    if (
      this._phraseCooldown <= 0 &&
      (isPhrase === true || wasLongSilence || novelty >= BUTTERCHURN_PHRASE_NOVELTY_THRESHOLD)
    ) {
      this.launchSongTitleAnim(this.songTitle);
    }

    const inWave = audioLevels?.timeByteArray || timeByteArray || null;
    const inWaveL = audioLevels?.timeByteArrayL || timeByteArrayL || inWave;
    const inWaveR = audioLevels?.timeByteArrayR || timeByteArrayR || inWaveL;

    let srcWave;
    let srcWaveL;
    let srcWaveR;
    let syntheticIdle = false;

    const usePureSyntheticIdle = lit && (Boolean(rawSilent) || !inWave || isFlat128Wave(inWave));
    if (usePureSyntheticIdle) {
      fillSyntheticIdleAudioLevels(this._idleTime, this._idleWave, this._idleWaveL, this._idleWaveR, BUTTERCHURN_IDLE_WAVE_AMP);
      srcWave = this._idleWave;
      srcWaveL = this._idleWaveL;
      srcWaveR = this._idleWaveR;
      syntheticIdle = true;
      this.syntheticIdleFrameCount += 1;
    } else if (lit && Number.isFinite(liveRms) && liveRms < 0.22 && inWave) {
      const idleW = alwaysLitIdleWeight(liveRms, true);
      if (idleW > 1e-3) {
        fillSyntheticIdleAudioLevels(
          this._idleTime,
          this._idleWave,
          this._idleWaveL,
          this._idleWaveR,
          BUTTERCHURN_IDLE_WAVE_AMP * idleW,
        );
        const len = Math.min(PERCEPTUAL_FFT_SIZE, inWave.length);
        for (let i = 0; i < len; i += 1) {
          const dL = inWaveL[i] - 128;
          const iL = this._idleWaveL[i] - 128;
          const dR = inWaveR[i] - 128;
          const iR = this._idleWaveR[i] - 128;
          const bL = 128 + (Math.abs(dL) >= Math.abs(iL) ? dL : iL);
          const bR = 128 + (Math.abs(dR) >= Math.abs(iR) ? dR : iR);
          this._blendWaveL[i] = bL;
          this._blendWaveR[i] = bR;
          this._blendWave[i] = (bL + bR) >> 1;
        }
        srcWave = this._blendWave;
        srcWaveL = this._blendWaveL;
        srcWaveR = this._blendWaveR;
      } else {
        srcWave = inWave;
        srcWaveL = inWaveL;
        srcWaveR = inWaveR;
      }
    } else {
      srcWave = inWave || this._fallbackAudioLevels.timeByteArray;
      srcWaveL = inWaveL || srcWave;
      srcWaveR = inWaveR || srcWaveL;
    }

    this._audioLevelsCarrier.timeByteArray = srcWave;
    this._audioLevelsCarrier.timeByteArrayL = srcWaveL;
    this._audioLevelsCarrier.timeByteArrayR = srcWaveR;
    this._renderCallArgs.elapsedTime = dt;

    if (this.ctx2d && this.opacity < 0.999) {
      this.ctx2d.globalAlpha = 1;
      this.ctx2d.fillStyle = "#000000";
      this.ctx2d.fillRect(0, 0, this.width, this.height);
      this.ctx2d.globalAlpha = this.opacity;
      this.visualizer.render(this._renderCallArgs);
      this.ctx2d.globalAlpha = 1;
    } else {
      if (this.ctx2d) this.ctx2d.globalAlpha = 1;
      this.visualizer.render(this._renderCallArgs);
    }

    this.renderCount += 1;
    return { rendered: true, opacity: this.opacity, isSilent: false, syntheticIdle };
  }

  dispose() {
    this.clearToBlack();
    try {
      this.visualizer?.loseGLContext?.();
    } catch {
      // Ignore if context is already lost.
    }
    this.visualizer = null;
    this.ready = false;
  }
}
