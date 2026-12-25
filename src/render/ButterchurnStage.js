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
import { PERCEPTUAL_FFT_SIZE } from "../audio/PerceptualAudioChoreographer.js";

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
    this._silentDurationSec = 0;
    this._phraseCooldown = 0;

    this.titleLaunchCount = 0;
    this.renderCount = 0;
    this.skippedSilenceCount = 0;

    // Pre-allocated zero-GC fallback stereo 1024-byte silent wave buffers and render parameter carrier
    const flatWave = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    const flatWaveL = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
    const flatWaveR = new Uint8Array(PERCEPTUAL_FFT_SIZE).fill(128);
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
    if (this.isSilent || !this.hasPreset || this.opacity <= BUTTERCHURN_SILENCE_FLOOR) {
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
      if (this.isSilent) {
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
   * When `silenceGain <= 0.001`, clears `outputCanvas` to `#000000` and skips `visualizer.render()`.
   * On audio onset, ramps blit opacity smoothly (`0 -> 1`) and fires title anim on phrase boundaries.
   */
  render({
    audioLevels = null,
    timeByteArray = null,
    timeByteArrayL = null,
    timeByteArrayR = null,
    silenceGain = 0,
    deltaSeconds = 1 / 60,
    phraseNovelty = 0,
    isPhrase = false,
  } = {}) {
    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? Math.min(deltaSeconds, 0.25) : 1 / 60;
    const sg = Number.isFinite(silenceGain) ? Math.min(1, Math.max(0, silenceGain)) : 0;
    this._phraseCooldown = Math.max(0, this._phraseCooldown - dt);

    if (sg <= BUTTERCHURN_SILENCE_FLOOR) {
      this.isSilent = true;
      this._silentDurationSec += dt;
      this.opacity = 0;
      this.clearToBlack();
      this.skippedSilenceCount += 1;
      return { rendered: false, opacity: 0, isSilent: true };
    }

    const wasLongSilence = this._silentDurationSec >= BUTTERCHURN_SILENCE_REENTRY_SEC;
    this.isSilent = false;
    this._silentDurationSec = 0;

    // Smooth exponential onset ramp (0 -> sg -> 1) so emerging from black never pops or strobes
    const attackAlpha = 1 - Math.exp(-dt / BUTTERCHURN_ONSET_TAU_SEC);
    const ramped = this.opacity + attackAlpha * (sg - this.opacity);
    this.opacity = ramped >= 0.995 && sg >= 0.995 ? 1 : Math.min(sg, Math.max(0, ramped));

    if (!this.ready || !this.visualizer || !this.hasPreset) {
      this.clearToBlack();
      return { rendered: false, opacity: this.opacity, isSilent: false };
    }

    const novelty = Number.isFinite(phraseNovelty) ? phraseNovelty : 0;
    if (
      this._phraseCooldown <= 0 &&
      (isPhrase === true || wasLongSilence || novelty >= BUTTERCHURN_PHRASE_NOVELTY_THRESHOLD)
    ) {
      this.launchSongTitleAnim(this.songTitle);
    }

    const srcWave = audioLevels?.timeByteArray || timeByteArray || this._fallbackAudioLevels.timeByteArray;
    const srcWaveL = audioLevels?.timeByteArrayL || timeByteArrayL || srcWave;
    const srcWaveR = audioLevels?.timeByteArrayR || timeByteArrayR || srcWaveL;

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
    return { rendered: true, opacity: this.opacity, isSilent: false };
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
