import { clamp01, cleanGate, frameCleanGate } from "../audio/FeatureExtractor.js";
import {
  PERCEPTUAL_TEX_HEIGHT,
  PERCEPTUAL_TEX_WIDTH,
  alwaysLitIdleWeight,
  blendAlwaysLitBand,
  computeIdleBreath,
  computeVisualSilenceGain,
  packAlwaysLitAudioTexture,
} from "../audio/PerceptualAudioChoreographer.js";
import { universalPalette } from "../controls/palettes.js";
import {
  BUTTERCHURN_SCENE_ID,
  COUNT_TIERS, HUD_DESKTOP_X_OFFSET, PARTICLE_SCENE_IDS, PULSE_SCENE_ID, maxDprForProfile, normalizeParticles,
  reactivityEmission, resolveFboSize, spectralCentroidFromBands,
} from "./particleMath.js";
import {
  DEFAULT_MILKDROP_PRESET_ID,
  MILKDROP_PRESET_IDS,
  formatMilkdropAuthorCredit,
  getMilkdropPresetMeta,
} from "./milkdropCatalog.js";
import { TrailTransitionGuard, transitionSignature } from "./PostProcessPass.js";

/** Four hardware tiers. Tier 1 matches Mode A; Tier 2 matches Mode B. */
export const QUALITY_TIERS = Object.freeze([
  Object.freeze({
    id: "auto",
    label: "Auto (Native 1:1 Hardware)",
    width: 1920,
    height: 1080,
    fps: 60,
    complexity: 0.65,
    maxRaymarchSteps: 48,
  }),
  Object.freeze({
    id: "safe",
    label: "Tier 1 Safe Baseline",
    width: 1280,
    height: 720,
    fps: 30,
    complexity: 0.35,
    maxRaymarchSteps: 32,
  }),
  Object.freeze({
    id: "motion",
    label: "Tier 2 Motion Target",
    width: 1280,
    height: 720,
    fps: 60,
    complexity: 0.65,
    maxRaymarchSteps: 48,
  }),
  Object.freeze({
    id: "enhanced",
    label: "Tier 3 Enhanced",
    width: 1600,
    height: 900,
    fps: 60,
    complexity: 0.85,
    maxRaymarchSteps: 64,
  }),
  Object.freeze({
    id: "high",
    label: "Tier 4 High",
    width: 1920,
    height: 1080,
    fps: 60,
    complexity: 1,
    maxRaymarchSteps: 80,
  }),
]);

export const GOVERNOR_SCALES = Object.freeze([1.0, 0.85, 0.75]);
export const GOVERNOR_MIN_FPS = 24;
export const GOVERNOR_P95_THRESHOLD_MS = 22;
export const GOVERNOR_WINDOW_MS = 2000;
export const GOVERNOR_MAX_DT_MS = 100;
export const GOVERNOR_COOLDOWN_MS = 5000;

export const STAGE_PIXEL_RATIO = 1;
export const MAX_STAGE_PIXELS = 1_000_000;
export const CROSS_ENGINE_FADE_SECONDS = 1.5;
export const ENGINE_BUTTERCHURN = "butterchurn";
export const ENGINE_CUSTOM = "custom";

/**
 * Enforces the ZUR v9.0-B <= 1,000,000 pixel budget (`pixelRatio = 1`, even integer dimensions)
 * uniformly across both stacked canvases (`#zur-canvas-butterchurn` and `#zur-canvas-custom`).
 */
export function capStageDimensions(width, height, maxPixels = MAX_STAGE_PIXELS) {
  const w = Math.max(2, Math.round(Number.isFinite(width) ? width : 2));
  const h = Math.max(2, Math.round(Number.isFinite(height) ? height : 2));
  if (!(maxPixels > 0) || w * h <= maxPixels) {
    return { width: w, height: h, capped: false };
  }
  const scale = Math.sqrt(maxPixels / (w * h));
  let cw = Math.max(2, Math.floor((w * scale) / 2) * 2);
  let ch = Math.max(2, Math.floor((h * scale) / 2) * 2);
  while (cw * ch > maxPixels && (cw > 2 || ch > 2)) {
    if (cw >= ch && cw > 2) cw -= 2;
    else if (ch > 2) ch -= 2;
    else break;
  }
  return { width: cw, height: ch, capped: true };
}

export function isButterchurnPreset(preset) {
  if (!preset || typeof preset !== "object") return false;
  if (preset.engine === ENGINE_BUTTERCHURN) return true;
  const sid = preset.sceneId;
  return sid === ENGINE_BUTTERCHURN
    || sid === BUTTERCHURN_SCENE_ID
    || (typeof sid === "string" && sid.startsWith("butterchurn:"));
}

/**
 * Adaptive FPS Governor (ZUR v7.0):
 * Tracks a rolling 2 s frame-time window (ignoring document.hidden frames, clamping dt <= 100 ms, 5 s cooldown after
 * manual tier changes). When measured p95 > 22 ms or avg FPS < 24 while active, steps down renderScale
 * (1.0 -> 0.85 -> 0.75) and particle tier down to "8k". Exposes injectFrameTime() for deterministic unit testing.
 */
export class AdaptiveFpsGovernor {
  constructor({ enabled = true, onStepDown = null } = {}) {
    this.enabled = Boolean(enabled);
    this.onStepDown = onStepDown;
    this.scaleIndex = 0;
    this.windowMs = 0;
    this.windowFrames = 0;
    this.windowSamples = [];
    this.cooldownUntil = 0;
    this.lastAvgFps = 60;
    this.lastP95Ms = 16.67;
    this.stepDownCount = 0;
  }

  get renderScale() {
    return GOVERNOR_SCALES[this.scaleIndex] ?? 1.0;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.scaleIndex = 0;
      this.resetWindow();
    }
  }

  resetWindow() {
    this.windowMs = 0;
    this.windowFrames = 0;
    this.windowSamples = [];
  }

  notifyManualTierChange(nowMs = 0) {
    this.cooldownUntil = (Number.isFinite(nowMs) ? nowMs : 0) + GOVERNOR_COOLDOWN_MS;
    this.resetWindow();
  }

  /** Next lower particle tier down to "8k" (null if already at "8k"). */
  static nextLowerTier(tier) {
    const idx = COUNT_TIERS.indexOf(tier);
    if (idx <= 0) return null;
    return COUNT_TIERS[idx - 1];
  }

  /** Deterministic frame-time ingestion hook (also used by live rAF loop). */
  injectFrameTime(dtMs, { hidden = false, nowMs = 0, particleTier = "16k" } = {}) {
    if (!this.enabled || hidden || !(dtMs > 0)) return { stepped: false, renderScale: this.renderScale, particleTier };
    const clamped = Math.min(GOVERNOR_MAX_DT_MS, dtMs);
    if (nowMs < this.cooldownUntil) return { stepped: false, renderScale: this.renderScale, particleTier };
    this.windowMs += clamped;
    this.windowFrames += 1;
    this.windowSamples.push(clamped);
    if (this.windowMs < GOVERNOR_WINDOW_MS) {
      return { stepped: false, renderScale: this.renderScale, particleTier };
    }
    const avgFps = (this.windowFrames * 1000) / Math.max(this.windowMs, 1);
    const sorted = [...this.windowSamples].sort((a, b) => a - b);
    const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? clamped;
    this.lastAvgFps = avgFps;
    this.lastP95Ms = p95Ms;
    this.resetWindow();
    if (avgFps >= GOVERNOR_MIN_FPS && p95Ms <= GOVERNOR_P95_THRESHOLD_MS) {
      return { stepped: false, avgFps, p95Ms, renderScale: this.renderScale, particleTier };
    }
    let stepped = false;
    let nextTier = particleTier;
    if (this.scaleIndex < GOVERNOR_SCALES.length - 1) {
      this.scaleIndex += 1;
      stepped = true;
    }
    const lower = AdaptiveFpsGovernor.nextLowerTier(particleTier);
    if (lower) {
      nextTier = lower;
      stepped = true;
    }
    if (stepped) {
      this.stepDownCount += 1;
      this.onStepDown?.({ renderScale: this.renderScale, particleTier: nextTier, avgFps, p95Ms });
    }
    return { stepped, avgFps, p95Ms, renderScale: this.renderScale, particleTier: nextTier };
  }
}

/**
 * Portrait canvases (clientHeight > clientWidth) get a W/H-swapped, aspect-matched Pass 1 target.
 * ZUR v9.0-B locks `pixelRatio = 1` (`effectiveDpr = 1.0`), caps total stage pixels `<= 1,000,000` (`MAX_STAGE_PIXELS`),
 * preserves conservative software WebGL 720p/540p ceilings, and applies Adaptive FPS Governor renderScale.
 */
export function resolveRenderSize(preset, canvas = null, { runtimeProfile = "desktop", renderScale = 1.0, devicePixelRatio = null, isSoftware = false, maxPixels = MAX_STAGE_PIXELS } = {}) {
  const visual = preset?.visual || {};
  const tier = QUALITY_TIERS.find((item) => item.id === visual.qualityTier) || QUALITY_TIERS[0];
  let targetW = tier.id === "auto" ? 1920 : (visual.width || tier.width);
  let targetH = tier.id === "auto" ? 1080 : (visual.height || tier.height);
  if (isSoftware) {
    if (runtimeProfile === "safe") {
      targetW = Math.min(targetW, 960);
      targetH = Math.min(targetH, 540);
    } else {
      targetW = Math.min(targetW, 1280);
      targetH = Math.min(targetH, 720);
    }
  } else {
    targetW = Math.min(targetW, 1920);
    targetH = Math.min(targetH, 1080);
  }
  void devicePixelRatio;
  const effectiveDpr = STAGE_PIXEL_RATIO;
  if (canvas?.clientWidth > 0 && canvas?.clientHeight > 0) {
    const cssLong = Math.max(canvas.clientWidth, canvas.clientHeight) * effectiveDpr;
    const cssShort = Math.min(canvas.clientWidth, canvas.clientHeight) * effectiveDpr;
    targetW = Math.min(targetW, Math.max(320, Math.round(cssLong)));
    targetH = Math.min(targetH, Math.max(180, Math.round(cssShort)));
    if (tier.id === "auto" && Math.abs(canvas.clientWidth - canvas.clientHeight) <= 2) {
      const sq = Math.min(targetW, targetH);
      targetW = sq;
      targetH = sq;
    }
  }
  const fbo = resolveFboSize(targetW, targetH, canvas?.clientWidth, canvas?.clientHeight);
  const scale = Number.isFinite(renderScale) ? Math.max(0.5, Math.min(1.0, renderScale)) : 1.0;
  const scaledW = Math.max(320, Math.round((fbo.width * scale) / 2) * 2);
  const scaledH = Math.max(180, Math.round((fbo.height * scale) / 2) * 2);
  const capped = capStageDimensions(scaledW, scaledH, maxPixels);
  return {
    width: capped.width,
    height: capped.height,
    portrait: fbo.portrait,
    fps: visual.fps || tier.fps,
    complexity: visual.complexity ?? tier.complexity,
    tier,
    renderScale: scale,
    pixelRatio: STAGE_PIXEL_RATIO,
    effectiveDpr,
    cappedAt1MPx: capped.capped,
    isSoftware: Boolean(isSoftware),
  };
}

/** NDC lift applied to the swarm while the portrait HUD drawer covers the lower screen. */
export const HUD_DRAWER_Y_OFFSET = 0.38;
/** Exponential approach rate (1/s) for the u_viewportXOffset / u_viewportYOffset glide. */
export const VIEWPORT_OFFSET_RATE = 7;

/** Target u_viewportYOffset: lifted only when the drawer is open on a mobile/portrait canvas. */
export function viewportYOffsetTarget(hudOpen, width, height, runtimeProfile = null) {
  if (!hudOpen) return 0;
  if (runtimeProfile === "mobile") return HUD_DRAWER_Y_OFFSET;
  return height > width ? HUD_DRAWER_Y_OFFSET : 0;
}

/** Target u_viewportXOffset: shifted right (+X) when the left-docked Desktop/Safe HUD is open. */
export function viewportXOffsetTarget(hudOpen, width, height, runtimeProfile = "desktop") {
  if (!hudOpen) return 0;
  if (runtimeProfile === "mobile") return 0;
  return width >= height ? HUD_DESKTOP_X_OFFSET : 0;
}

/** Unified X+Y viewport offset target: Desktop HUD -> (+X, 0); Mobile HUD -> (0, +0.38); Fullscreen -> (0, 0). */
export function viewportOffsetTarget(hudOpen, width, height, runtimeProfile = "desktop") {
  return {
    x: viewportXOffsetTarget(hudOpen, width, height, runtimeProfile),
    y: viewportYOffsetTarget(hudOpen, width, height, runtimeProfile),
  };
}

/** Frame-rate independent glide toward the target; snaps once within 1e-3 so it settles exactly. */
export function stepViewportYOffset(current, target, dt) {
  const next = current + (target - current) * (1 - Math.exp(-VIEWPORT_OFFSET_RATE * Math.max(0, dt)));
  return Math.abs(target - next) < 1e-3 ? target : next;
}

export function shouldRenderFrame(elapsedMs, fps) {
  if (!(fps > 0)) return true;
  return elapsedMs + 0.5 >= 1000 / fps;
}

/**
 * ZUR v7.3: Ensures any offscreen WebGLFramebuffer target carries a resized
 * gl.DEPTH_COMPONENT24 (or gl.DEPTH_COMPONENT16 fallback) renderbuffer on gl.DEPTH_ATTACHMENT.
 */
export function ensureTargetDepthAttachment(gl, target, width, height) {
  if (!gl || !target?.framebuffer || !(width > 0) || !(height > 0)) return target;
  if (target.depth && target.depthW === width && target.depthH === height) return target;
  if (!target.depth) target.depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && gl.DEPTH_COMPONENT16) {
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
  }
  target.depthW = width;
  target.depthH = height;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  return target;
}

export class RenderHost {
  constructor({
    canvas,
    customCanvas,
    butterchurnCanvas = null,
    butterchurnStage = null,
    shaderHost,
    extractor,
    getPreset,
    transition,
    onFrame,
    readAudio,
    stepPerceptual,
    isHudOpen,
    getRuntimeProfile,
    onGovernorStepDown,
    onResolvedMilkdropPreset = null,
    fadeDurationSeconds = CROSS_ENGINE_FADE_SECONDS,
  }) {
    this.customCanvas = customCanvas || canvas || null;
    this.canvas = this.customCanvas;
    this.butterchurnCanvas = butterchurnCanvas || butterchurnStage?.canvas || null;
    this.butterchurnStage = butterchurnStage || null;
    this.shaderHost = shaderHost;
    this.extractor = extractor;
    this.getPreset = getPreset;
    this.transition = transition;
    this.onFrame = onFrame;
    this.onInRafCapture = null;
    this.readAudio = readAudio;
    this.stepPerceptual = stepPerceptual || null;
    this.perceptual = null;
    this.getAnalyser = null;
    this.isHudOpen = isHudOpen;
    this.getRuntimeProfile = getRuntimeProfile || (() => "desktop");
    this.fpsGovernor = new AdaptiveFpsGovernor({ enabled: true, onStepDown: onGovernorStepDown });
    this.viewportXOffset = 0;
    this.viewportYOffset = 0;
    this.running = false;
    this.pausedForContextLoss = false;
    this.lastStamp = 0;
    this.sceneStartedAt = 0;
    this.framesThisSecond = 0;
    this.fpsWindowStart = 0;
    this.displayedFps = 0;
    this._frameTimesMs = [];
    this.p95FrameMs = 0;
    this._raf = 0;
    this.frameIndex = 0;
    this.particleSystem = null;
    this.waveformTunnel = null;
    this.scenePlugins = new Map();
    this.particleError = "";
    this.activeScene = "";

    // ZUR v9.0-B Dual-Canvas Zero-Dip Cross-Engine Fade state:
    // Canvas A (#zur-canvas-butterchurn, z:1) stays at opacity: 1 whenever active/fading.
    // Canvas B (#zur-canvas-custom, z:2) drives 1.5s cross-engine fades solely via opacity (0 <-> 1).
    this.fadeDurationSeconds = Number.isFinite(fadeDurationSeconds) && fadeDurationSeconds > 0
      ? fadeDurationSeconds
      : CROSS_ENGINE_FADE_SECONDS;
    this.onResolvedMilkdropPreset = onResolvedMilkdropPreset;
    this._engineOverride = null;
    this._requestedMilkdropId = "";
    this._idlePhase = 0;
    this._idleBreath = computeIdleBreath(0);
    this._visualBands = [0, 0, 0, 0, 0];
    this._visualAudioTexScratch = new Uint8Array(PERCEPTUAL_TEX_WIDTH * PERCEPTUAL_TEX_HEIGHT);
    this._visualPerceptualCarrier = {
      isSilent: false,
      rawIsSilent: true,
      silenceGain: 1,
      rawSilenceGain: 0,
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
      phases: { tunnel: 0, curl: 0, palette: 0 },
      camRoll: 0,
      fovPunch: 0,
      kifsAngle: 0,
      audioLevels: null,
      audioTextureData: this._visualAudioTexScratch,
    };
    const initialPreset = typeof this.getPreset === "function" ? this.getPreset() : null;
    this._lastPresetSceneId = initialPreset?.sceneId || "";
    const bootEngine = isButterchurnPreset(initialPreset) ? ENGINE_BUTTERCHURN : ENGINE_CUSTOM;
    this.targetEngine = bootEngine;
    this.activeEngine = bootEngine;
    this.customOpacity = bootEngine === ENGINE_CUSTOM ? 1.0 : 0.0;
    this.isCrossfading = false;
    this.lastRenderedEngines = {
      butterchurn: bootEngine === ENGINE_BUTTERCHURN,
      custom: bootEngine === ENGINE_CUSTOM,
    };
    this._onWindowResize = () => {
      this.applySize();
    };

    // ZUR-GH-008: sceneId / formationType / flowMode changes open a 250 ms trail decay window (keep <= 0.45).
    this.trailTransition = new TrailTransitionGuard();
    this._syncDualCanvasStyles();
    if (shaderHost) {
      shaderHost.onContextLost = () => {
        this.pausedForContextLoss = true;
      };
      shaderHost.onContextRestored = () => {
        this.pausedForContextLoss = false;
        if (this.particleSystem) {
          try {
            this.particleSystem.gl = this.shaderHost.gl;
            this.particleSystem.init();
          } catch (error) {
            this.particleError = error?.message || String(error);
          }
        }
        for (const plugin of this.scenePlugins.values()) {
          try {
            plugin.gl = this.shaderHost.gl;
            if ("brandSdfTexture" in plugin) {
              plugin.brandSdfTexture = this.shaderHost.brandSdfTexture;
            }
            plugin.init();
          } catch {
            plugin.ready = false;
          }
        }
        if (this.waveformTunnel && !this.scenePlugins.has("waveform-ribbon-tunnel")) {
          try {
            this.waveformTunnel.gl = this.shaderHost.gl;
            this.waveformTunnel.init();
          } catch {
            this.waveformTunnel.ready = false;
          }
        }
        this.applySize();
      };
    }
  }

  /** ZUR v9.0-B: attach the Silence-Safe ButterchurnStage wrapping Canvas A (#zur-canvas-butterchurn). */
  setButterchurnStage(butterchurnStage) {
    this.butterchurnStage = butterchurnStage || null;
    if (butterchurnStage?.canvas && !this.butterchurnCanvas) {
      this.butterchurnCanvas = butterchurnStage.canvas;
    }
    if (butterchurnStage && this.shaderHost?.width > 0 && this.shaderHost?.height > 0) {
      butterchurnStage.resize(this.shaderHost.width, this.shaderHost.height);
    }
    this._syncDualCanvasStyles();
  }

  resolveTargetEngine(preset = this.getPreset?.()) {
    if (this._engineOverride === ENGINE_BUTTERCHURN || this._engineOverride === ENGINE_CUSTOM) {
      return this._engineOverride;
    }
    return isButterchurnPreset(preset) ? ENGINE_BUTTERCHURN : ENGINE_CUSTOM;
  }

  syncButterchurnPreset(preset = this.getPreset?.(), { blendTime = null } = {}) {
    if (!this.butterchurnStage || !isButterchurnPreset(preset)) return null;
    const rawId = preset?.deck?.milkdropPresetId;
    const hasValidId = typeof rawId === "string" && MILKDROP_PRESET_IDS.includes(rawId);
    const meta = getMilkdropPresetMeta(hasValidId ? rawId : DEFAULT_MILKDROP_PRESET_ID);
    if (!hasValidId) {
      this.onResolvedMilkdropPreset?.(meta);
    }
    if (this._requestedMilkdropId === meta.id && (this.butterchurnStage.hasPreset || this.butterchurnStage.loadingPreset)) {
      return meta;
    }
    if (typeof this.butterchurnStage.loadPresetUrl !== "function") {
      if (!this.butterchurnStage.hasPreset && !this.butterchurnStage.loadingPreset) {
        void this.butterchurnStage.ensureDefaultPreset?.().catch(() => {});
      }
      return meta;
    }
    if (!meta?.file) return null;
    this._requestedMilkdropId = meta.id;
    const autoBlend = (this.activeEngine === ENGINE_BUTTERCHURN && this.butterchurnStage.hasPreset && !this.isCrossfading)
      ? 2.7
      : 0;
    const effectiveBlend = Number.isFinite(blendTime) ? Math.max(0, blendTime) : autoBlend;
    void this.butterchurnStage.loadPresetUrl(meta.file, {
      blendTime: effectiveBlend,
      id: meta.id,
      title: meta.title,
      author: formatMilkdropAuthorCredit(meta),
      launchTitle: true,
    }).catch(() => {
      if (this._requestedMilkdropId === meta.id) this._requestedMilkdropId = "";
    });
    return meta;
  }

  /**
   * Synchronizes dual-canvas target/active engine and MilkDrop preset immediately when `preset` changes
   * (clearing any stale `_engineOverride` when `preset.sceneId` moves between Butterchurn and Canvas B).
   */
  syncWithPreset(preset = this.getPreset?.(), { immediate = false } = {}) {
    if (!preset || typeof preset !== "object") return this.getDualCanvasState();
    if (preset.sceneId && preset.sceneId !== this._lastPresetSceneId) {
      this._lastPresetSceneId = preset.sceneId;
      this._engineOverride = null;
    }
    if (isButterchurnPreset(preset)) {
      this.syncButterchurnPreset(preset, { blendTime: immediate ? 0 : null });
    }
    const desired = this.resolveTargetEngine(preset);
    if (desired !== this.targetEngine || immediate) {
      return this._beginEngineTransition(desired, { immediate });
    }
    return this.getDualCanvasState();
  }

  _beginEngineTransition(nextEngine, { immediate = false } = {}) {
    const next = nextEngine === ENGINE_BUTTERCHURN ? ENGINE_BUTTERCHURN : ENGINE_CUSTOM;
    this.targetEngine = next;
    if (next === ENGINE_BUTTERCHURN && this.butterchurnStage) {
      const curPreset = this.getPreset?.();
      if (isButterchurnPreset(curPreset)) {
        this.syncButterchurnPreset(curPreset, { blendTime: 0 });
      } else if (!this.butterchurnStage.hasPreset && !this.butterchurnStage.loadingPreset) {
        void this.butterchurnStage.ensureDefaultPreset?.().catch(() => {});
      }
    }
    if (immediate) {
      this.customOpacity = next === ENGINE_CUSTOM ? 1.0 : 0.0;
      this.activeEngine = next;
      this.isCrossfading = false;
    } else {
      this.isCrossfading = (next === ENGINE_CUSTOM && this.customOpacity < 1.0)
        || (next === ENGINE_BUTTERCHURN && this.customOpacity > 0.0);
      if (!this.isCrossfading) {
        this.activeEngine = next;
      }
    }
    this._syncDualCanvasStyles();
    return this.getDualCanvasState();
  }

  /**
   * Switches active rendering engine (`"butterchurn"` on Canvas A or `"custom"` on Canvas B).
   * Default `{ immediate: false }` runs the 1.5s zero-dip fade via top Canvas B opacity (`0 <-> 1`).
   */
  setActiveEngine(engine, { immediate = false } = {}) {
    const next = engine === ENGINE_BUTTERCHURN ? ENGINE_BUTTERCHURN : ENGINE_CUSTOM;
    this._engineOverride = next;
    return this._beginEngineTransition(next, { immediate });
  }

  clearEngineOverride({ immediate = false } = {}) {
    this._engineOverride = null;
    return this._beginEngineTransition(this.resolveTargetEngine(this.getPreset?.()), { immediate });
  }

  /**
   * Advances the 1.5s cross-engine fade by `deltaSeconds`, driving top Canvas B opacity (`0 <-> 1`)
   * while keeping bottom Canvas A at `opacity: 1` and deferring `visibility: hidden` until fade completion.
   */
  stepCrossEngineFade(deltaSeconds) {
    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
    const step = this.fadeDurationSeconds > 0 ? dt / this.fadeDurationSeconds : 1;
    if (this.targetEngine === ENGINE_CUSTOM && this.customOpacity < 1.0) {
      this.customOpacity = Math.min(1.0, this.customOpacity + step);
      if (1.0 - this.customOpacity <= 1e-6) this.customOpacity = 1.0;
    } else if (this.targetEngine === ENGINE_BUTTERCHURN && this.customOpacity > 0.0) {
      this.customOpacity = Math.max(0.0, this.customOpacity - step);
      if (this.customOpacity <= 1e-6) this.customOpacity = 0.0;
    }
    this.isCrossfading = (this.targetEngine === ENGINE_CUSTOM && this.customOpacity < 1.0)
      || (this.targetEngine === ENGINE_BUTTERCHURN && this.customOpacity > 0.0);
    if (!this.isCrossfading) {
      this.activeEngine = this.targetEngine;
    }
    this._syncDualCanvasStyles();
    return this.getDualCanvasState();
  }

  _syncDualCanvasStyles() {
    const fading = this.isCrossfading;
    const customOp = Math.min(1, Math.max(0, this.customOpacity));
    const butterchurnActiveOrFading = fading || this.targetEngine === ENGINE_BUTTERCHURN || customOp < 1;
    const customActiveOrFading = fading || this.targetEngine === ENGINE_CUSTOM || customOp > 0;

    if (this.butterchurnCanvas?.style) {
      const stA = this.butterchurnCanvas.style;
      stA.zIndex = "1";
      stA.pointerEvents = "none";
      stA.opacity = "1";
      stA.visibility = butterchurnActiveOrFading ? "visible" : "hidden";
    }
    if (this.customCanvas?.style) {
      const stB = this.customCanvas.style;
      stB.zIndex = "2";
      stB.pointerEvents = "none";
      stB.opacity = customOp >= 1 ? "1" : customOp <= 0 ? "0" : customOp.toFixed(4);
      stB.visibility = customActiveOrFading ? "visible" : "hidden";
    }
  }

  /** Computes which engines must render on the current rAF tick (strictly active canvas, or both during 1.5s fade). */
  computeRenderGates() {
    const fading = this.isCrossfading;
    const customOp = Math.min(1, Math.max(0, this.customOpacity));
    return {
      renderButterchurn: Boolean(this.butterchurnStage) && (fading || this.targetEngine === ENGINE_BUTTERCHURN || customOp < 1),
      renderCustom: fading || this.targetEngine === ENGINE_CUSTOM || customOp > 0,
    };
  }

  getDualCanvasState() {
    const gates = this.computeRenderGates();
    return {
      activeEngine: this.activeEngine,
      targetEngine: this.targetEngine,
      isCrossfading: this.isCrossfading,
      fadeDurationSeconds: this.fadeDurationSeconds,
      customOpacity: Number(this.customOpacity.toFixed(4)),
      renderButterchurn: gates.renderButterchurn,
      renderCustom: gates.renderCustom,
      canvasA: this.butterchurnCanvas ? {
        id: this.butterchurnCanvas.id || "",
        width: this.butterchurnCanvas.width,
        height: this.butterchurnCanvas.height,
        opacity: this.butterchurnCanvas.style?.opacity ?? "1",
        visibility: this.butterchurnCanvas.style?.visibility ?? "visible",
        zIndex: this.butterchurnCanvas.style?.zIndex ?? "1",
        pointerEvents: this.butterchurnCanvas.style?.pointerEvents ?? "none",
      } : null,
      canvasB: this.customCanvas ? {
        id: this.customCanvas.id || "",
        width: this.customCanvas.width,
        height: this.customCanvas.height,
        opacity: this.customCanvas.style?.opacity ?? "1",
        visibility: this.customCanvas.style?.visibility ?? "visible",
        zIndex: this.customCanvas.style?.zIndex ?? "2",
        pointerEvents: this.customCanvas.style?.pointerEvents ?? "none",
      } : null,
    };
  }

  /** Stage 2: attach the transform-feedback particle scene (shares the ShaderHost context). */
  setParticleSystem(particleSystem) {
    this.particleSystem = particleSystem;
    if (particleSystem && this.shaderHost.width) {
      particleSystem.resize(this.shaderHost.width, this.shaderHost.height);
    }
  }

  registerScenePlugin(sceneId, scenePlugin) {
    if (!sceneId) return;
    if (!scenePlugin) {
      this.scenePlugins.delete(sceneId);
      return;
    }
    this.scenePlugins.set(sceneId, scenePlugin);
    if (sceneId === "waveform-ribbon-tunnel") this.waveformTunnel = scenePlugin;
    if (this.shaderHost.width) {
      scenePlugin.resize?.(this.shaderHost.width, this.shaderHost.height);
    }
  }

  setWaveformTunnel(scenePlugin) {
    this.waveformTunnel = scenePlugin;
    if (scenePlugin) {
      this.registerScenePlugin("waveform-ribbon-tunnel", scenePlugin);
    } else {
      this.scenePlugins.delete("waveform-ribbon-tunnel");
    }
  }

  setDiegeticKintsugiFluid(scenePlugin) {
    this.registerScenePlugin("diegetic-kintsugi-fluid", scenePlugin);
  }

  setDemosceneKifsLaser(scenePlugin) {
    this.registerScenePlugin("demoscene-kifs-laser", scenePlugin);
  }

  /** Scene actually drawn this frame: requested ready scene, falling back cleanly to waveform-ribbon-tunnel. */
  resolveScene(preset) {
    if (PARTICLE_SCENE_IDS.includes(preset?.sceneId) && this.particleSystem?.ready) return preset.sceneId;
    const plugin = this.scenePlugins.get(preset?.sceneId);
    if (plugin?.ready) return preset.sceneId;
    if (preset?.sceneId === "waveform-ribbon-tunnel" && this.waveformTunnel?.ready) return preset.sceneId;
    if (this.shaderHost?.scenePrograms?.has(preset?.sceneId)) return preset.sceneId;
    return "waveform-ribbon-tunnel";
  }

  applySize() {
    const sizeCanvas = this.customCanvas || this.butterchurnCanvas;
    const size = resolveRenderSize(this.getPreset(), sizeCanvas, {
      runtimeProfile: this.getRuntimeProfile(),
      renderScale: this.fpsGovernor.renderScale,
      isSoftware: Boolean(this.shaderHost?.softwareRenderer),
    });
    this.shaderHost?.resize(size.width, size.height);
    this.particleSystem?.resize(size.width, size.height);
    for (const plugin of this.scenePlugins.values()) {
      plugin.resize?.(size.width, size.height);
    }
    if (this.waveformTunnel && !this.scenePlugins.has("waveform-ribbon-tunnel")) {
      this.waveformTunnel.resize?.(size.width, size.height);
    }
    if (this.butterchurnStage) {
      this.butterchurnStage.resize(size.width, size.height);
    } else if (this.butterchurnCanvas) {
      this.butterchurnCanvas.width = size.width;
      this.butterchurnCanvas.height = size.height;
    }
    this._syncDualCanvasStyles();
    return size;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastStamp = 0;
    this.sceneStartedAt = 0;
    globalThis.addEventListener?.("resize", this._onWindowResize);
    this._raf = requestAnimationFrame(this._loop);
  }

  stop() {
    this.running = false;
    globalThis.removeEventListener?.("resize", this._onWindowResize);
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _loop = (now) => {
    if (!this.running) return;
    this._raf = requestAnimationFrame(this._loop);
    if (this.pausedForContextLoss) return;
    const preset = this.getPreset();
    const runtimeProfile = this.getRuntimeProfile();
    const sizeCanvas = this.customCanvas || this.butterchurnCanvas;
    const size = resolveRenderSize(preset, sizeCanvas, {
      runtimeProfile,
      renderScale: this.fpsGovernor.renderScale,
      isSoftware: Boolean(this.shaderHost?.softwareRenderer),
    });
    const customSizeMismatch = this.shaderHost && (this.shaderHost.width !== size.width || this.shaderHost.height !== size.height);
    const bcSizeMismatch = this.butterchurnStage
      ? (this.butterchurnStage.width !== size.width || this.butterchurnStage.height !== size.height)
      : Boolean(this.butterchurnCanvas && (this.butterchurnCanvas.width !== size.width || this.butterchurnCanvas.height !== size.height));
    if (customSizeMismatch || bcSizeMismatch) {
      if (customSizeMismatch) {
        this.shaderHost.resize(size.width, size.height);
        this.particleSystem?.resize(size.width, size.height);
        for (const plugin of this.scenePlugins.values()) {
          plugin.resize?.(size.width, size.height);
        }
        if (this.waveformTunnel && !this.scenePlugins.has("waveform-ribbon-tunnel")) {
          this.waveformTunnel.resize?.(size.width, size.height);
        }
      }
      if (this.butterchurnStage) {
        this.butterchurnStage.resize(size.width, size.height);
      } else if (this.butterchurnCanvas) {
        this.butterchurnCanvas.width = size.width;
        this.butterchurnCanvas.height = size.height;
      }
    }
    let deltaSeconds;
    if (this.lastStamp !== 0) {
      const elapsed = now - this.lastStamp;
      if (!shouldRenderFrame(elapsed, size.fps)) return;
      deltaSeconds = Math.min(0.1, elapsed / 1000);
    } else {
      deltaSeconds = 1 / size.fps;
      this.sceneStartedAt = now;
      this.fpsWindowStart = now;
    }
    this.lastStamp = now;
    this.framesThisSecond += 1;
    if (this.displayedFps === 0 && deltaSeconds > 0) {
      this.displayedFps = Math.max(1, Math.min(size.fps || 60, Math.round(1 / deltaSeconds)));
    }
    const frameMs = deltaSeconds * 1000;
    this._frameTimesMs.push(frameMs);
    if (this._frameTimesMs.length > 120) this._frameTimesMs.shift();
    if (this._frameTimesMs.length >= 5) {
      const sorted = [...this._frameTimesMs].sort((a, b) => a - b);
      this.p95FrameMs = Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2));
    }
    this.fpsGovernor.injectFrameTime(frameMs, {
      hidden: typeof document !== "undefined" && Boolean(document.hidden),
      nowMs: now,
      particleTier: preset.particles?.particleCountTier ?? "16k",
    });
    if (now - this.fpsWindowStart >= 1000) {
      this.displayedFps = Math.max(1, this.framesThisSecond);
      this.framesThisSecond = 0;
      this.fpsWindowStart = now;
      if (PARTICLE_SCENE_IDS.includes(this.activeScene)) {
        this.particleSystem?.reportFps(this.displayedFps, size.fps, preset.particles?.particleCountTier ?? "16k");
      }
    }

    const snapshot = this.readAudio?.() ?? null;
    if (snapshot && (snapshot.sampleRate !== this.extractor.sampleRate || snapshot.fftSize !== this.extractor.fftSize)) {
      this.extractor.configure({ sampleRate: snapshot.sampleRate, fftSize: snapshot.fftSize });
    }
    const frame = snapshot
      ? this.extractor.update({ ...snapshot, deltaSeconds })
      : this.extractor.update({
        timestampSeconds: now / 1000,
        deltaSeconds,
        frequencyDb: this.extractor.silentSpectrum(),
        waveform: this.extractor.silentWaveform(),
      });
    frame.frequencyDb = snapshot?.frequencyDb || null;
    const transition = this.transition?.update(deltaSeconds, frame.onset) ?? null;
    const visual = preset.visual;
    const alwaysLit = visual?.alwaysLit !== false;
    this._idlePhase += deltaSeconds;
    // ZUR-GH-014 universal palette: particles.colorPalette + visual.hueShift drive aurora, canyon, megastructure, pulse
    // field and the particle engine (live hueCycleSpeed is evaluated inline inside each fragment shader).
    const palette = universalPalette(preset.particles?.colorPalette || "true-neon", visual.hueShift || 0);
    // Keep raw audio frame & raw PerceptualAudioChoreographer truthful for diagnostics, meters, and ShowDirector timers.
    const reactivityMode = preset.particles?.reactivityMode || "true-gate";
    const rawSilent = Boolean(frame.isSilent);
    const rawGate = frameCleanGate(frame, preset.particles?.reactivityGain ?? 1);
    const perceptual = this.stepPerceptual?.(deltaSeconds, {
      noiseGateThreshold: preset.audio?.noiseGateThreshold ?? 0.015,
      forceSilent: rawSilent,
    }) ?? null;
    this.perceptual = perceptual;
    frame.perceptual = perceptual;

    // ZUR v9.0.1 Always Lit monotonic floor: visualSilenceGain = alwaysLit ? 1 : rawSilenceGain,
    // blendAlwaysLitBand = Math.max(liveBand, idleBand * (1 - smoothstep(0.02, 0.22, liveRms))), onset = 0 on idle, 512x2 R8 floor.
    const liveRms = Number.isFinite(frame.rms) ? Math.max(0, frame.rms) : 0;
    const rawSilenceGain = rawSilent ? 0 : (perceptual ? perceptual.silenceGain : rawGate);
    const visualSilenceGain = computeVisualSilenceGain(rawSilenceGain, alwaysLit);
    const idle = computeIdleBreath(this._idlePhase, this._idleBreath);
    const idleWeight = alwaysLitIdleWeight(liveRms, alwaysLit);
    const rawBands = [frame.sub, frame.bass, frame.lowMid, frame.highMid, frame.treble];
    const vSub = blendAlwaysLitBand(rawBands[0], idle.sub, liveRms, alwaysLit);
    const vBass = blendAlwaysLitBand(rawBands[1], idle.bass, liveRms, alwaysLit);
    const vLowMid = blendAlwaysLitBand(rawBands[2], idle.lowMid, liveRms, alwaysLit);
    const vHighMid = blendAlwaysLitBand(rawBands[3], idle.highMid, liveRms, alwaysLit);
    const vTreble = blendAlwaysLitBand(rawBands[4], idle.treble, liveRms, alwaysLit);
    const vRms = blendAlwaysLitBand(liveRms, idle.rms, liveRms, alwaysLit);
    const vMid = clamp01((vLowMid + vHighMid) * 0.5);
    const vOnset = rawSilent ? 0 : frame.onset;
    const vBands = this._visualBands;
    vBands[0] = vSub;
    vBands[1] = vBass;
    vBands[2] = vLowMid;
    vBands[3] = vHighMid;
    vBands[4] = vTreble;

    const visualIsSilent = alwaysLit ? false : rawSilent;
    const maxVisualBand = Math.max(vSub, vBass, vLowMid, vHighMid, vTreble);
    const gate = visualIsSilent ? 0 : cleanGate(maxVisualBand, preset.particles?.reactivityGain ?? 1);
    const emission = reactivityEmission(reactivityMode, gate);
    this.cleanGate = gate;
    this.emission = emission;
    this.visualSilenceGain = visualSilenceGain;

    packAlwaysLitAudioTexture(perceptual?.audioTextureData || null, this._visualAudioTexScratch, {
      liveRms,
      phaseSeconds: this._idlePhase,
      alwaysLit,
    });
    let visualPerceptual = perceptual;
    if (perceptual || alwaysLit) {
      const vp = this._visualPerceptualCarrier;
      if (perceptual?.phases) {
        vp.phases = perceptual.phases;
      } else {
        vp.phases.tunnel += deltaSeconds * 0.65;
        vp.phases.curl += deltaSeconds * 0.30;
        vp.phases.palette += deltaSeconds * 0.08;
      }
      vp.rawIsSilent = rawSilent || Boolean(perceptual?.isSilent);
      vp.rawSilenceGain = rawSilenceGain;
      vp.isSilent = visualIsSilent;
      vp.silenceGain = visualSilenceGain;
      vp.rms = vRms;
      vp.rmsL = perceptual?.rmsL ?? 0;
      vp.rmsR = perceptual?.rmsR ?? 0;
      vp.bass = blendAlwaysLitBand(perceptual?.bass ?? 0, idle.bassAtt, liveRms, alwaysLit);
      vp.mid = blendAlwaysLitBand(perceptual?.mid ?? 0, idle.midAtt, liveRms, alwaysLit);
      vp.treb = blendAlwaysLitBand(perceptual?.treb ?? 0, idle.trebAtt, liveRms, alwaysLit);
      vp.bassAtt = blendAlwaysLitBand(perceptual?.bassAtt ?? 0, idle.bassAtt, liveRms, alwaysLit);
      vp.midAtt = blendAlwaysLitBand(perceptual?.midAtt ?? 0, idle.midAtt, liveRms, alwaysLit);
      vp.trebAtt = blendAlwaysLitBand(perceptual?.trebAtt ?? 0, idle.trebAtt, liveRms, alwaysLit);
      vp.fluxLow = blendAlwaysLitBand(perceptual?.fluxLow ?? 0, idle.fluxLow, liveRms, alwaysLit);
      vp.fluxMid = blendAlwaysLitBand(perceptual?.fluxMid ?? 0, idle.fluxMid, liveRms, alwaysLit);
      vp.fluxHigh = blendAlwaysLitBand(perceptual?.fluxHigh ?? 0, idle.fluxHigh, liveRms, alwaysLit);
      vp.fluxTotal = 0.50 * vp.fluxLow + 0.30 * vp.fluxMid + 0.20 * vp.fluxHigh;
      vp.phraseNovelty = rawSilent ? 0 : (perceptual?.phraseNovelty || 0);
      const liveRoll = perceptual?.camRoll ?? 0;
      const idleRoll = alwaysLit ? idleWeight * 0.045 * Math.sin(this._idlePhase * 0.38) : 0;
      vp.camRoll = Math.abs(liveRoll) >= Math.abs(idleRoll) ? liveRoll : idleRoll;
      vp.fovPunch = rawSilent ? 0 : (perceptual?.fovPunch ?? 0);
      vp.kifsAngle = Math.max(perceptual?.kifsAngle ?? 0, alwaysLit ? idleWeight * (0.14 + 0.05 * Math.sin(this._idlePhase * 0.31)) : 0);
      vp.audioLevels = perceptual?.audioLevels || null;
      vp.audioTextureData = this._visualAudioTexScratch;
      visualPerceptual = vp;
    }

    if (preset?.sceneId && preset.sceneId !== this._lastPresetSceneId) {
      this._lastPresetSceneId = preset.sceneId;
      this._engineOverride = null;
    }
    const desiredEngine = this.resolveTargetEngine(preset);
    if (desiredEngine !== this.targetEngine) {
      this._beginEngineTransition(desiredEngine, { immediate: false });
    }
    this.stepCrossEngineFade(deltaSeconds);
    const { renderButterchurn, renderCustom } = this.computeRenderGates();
    this.lastRenderedEngines.butterchurn = renderButterchurn;
    this.lastRenderedEngines.custom = renderCustom;

    if (renderButterchurn && this.butterchurnStage) {
      this.syncButterchurnPreset(preset);
      const bcRawSilent = rawSilent || Boolean(perceptual?.isSilent);
      this.butterchurnStage.render({
        audioLevels: perceptual?.audioLevels || null,
        silenceGain: visualSilenceGain,
        alwaysLit,
        rawSilent: bcRawSilent,
        liveRms,
        deltaSeconds,
        phraseNovelty: bcRawSilent ? 0 : (perceptual?.phraseNovelty || 0),
      });
    }

    if (renderCustom && this.shaderHost) {
      const customSilenceGain = (visualIsSilent || emission <= 0.001)
        ? 0
        : visualSilenceGain;
      const curFrameIndex = this.frameIndex;
      this.frameIndex = (this.frameIndex + 1) & 0x3fffffff;
      this.shaderHost.setFrame({
        time: Math.max(0, (now - this.sceneStartedAt) / 1000),
        delta: deltaSeconds,
        rms: vRms,
        sub: vSub,
        bass: vBass,
        mid: vMid,
        high: vTreble,
        onset: vOnset,
        beat: rawSilent ? 0 : frame.beat,
        gain: visual.gain ?? 1,
        complexity: size.complexity,
        trailHalfLifeMs: visual.trailHalfLifeMs,
        cameraShake: visual.cameraShake,
        bloom: visual.bloom,
        palette,
        isSilent: visualIsSilent,
        alwaysLit,
        cleanGate: gate,
        silenceGain: customSilenceGain,
        perceptual: visualPerceptual,
        emission,
        kaleidoSegments: preset.particles?.kaleidoSegments ?? 0,
      });
      const hudOpen = Boolean(this.isHudOpen?.());
      const targetOffset = viewportOffsetTarget(hudOpen, this.canvas.clientWidth, this.canvas.clientHeight, runtimeProfile);
      this.viewportXOffset = stepViewportYOffset(this.viewportXOffset, targetOffset.x, deltaSeconds);
      this.viewportYOffset = stepViewportYOffset(this.viewportYOffset, targetOffset.y, deltaSeconds);
      this.shaderHost.frame.viewportXOffset = this.viewportXOffset;
      this.shaderHost.frame.viewportYOffset = this.viewportYOffset;

      const scene = this.resolveScene(preset);
      this.trailTransition.observe(
        transitionSignature(preset?.sceneId, preset?.particles?.formationType, preset?.particles?.flowMode),
        now,
      );
      if (scene !== this.activeScene) {
        if (PARTICLE_SCENE_IDS.includes(scene) && this.particleSystem) this.particleSystem.resetAuto();
        this.activeScene = scene;
      }
      if (!PARTICLE_SCENE_IDS.includes(scene)) this.particleSystem?.pause?.();
      const activePlugin = this.scenePlugins.get(scene)
        || (scene === "waveform-ribbon-tunnel" ? this.waveformTunnel : null);
      if (activePlugin || this.shaderHost?.scenePrograms?.has(scene)) {
        this.shaderHost.setActiveSceneId(scene);
        const analyser = (!alwaysLit || !rawSilent) ? (this.getAnalyser?.() ?? null) : null;
        this.shaderHost.updateAudioTexture({
          analyser,
          frequencyDb: snapshot?.frequencyDb || null,
          waveform: snapshot?.waveform || null,
          perceptualBytes: alwaysLit ? this._visualAudioTexScratch : (perceptual?.audioTextureData || null),
          isSilent: visualIsSilent || gate <= 0.001,
        });
      }
      if (activePlugin) {
        activePlugin.render({
          audioData: this.shaderHost.audioPacker.data,
          audioTexture: this.shaderHost.audioTexture,
          noiseTexture: this.shaderHost.noiseTexture,
          brandSdfTexture: this.shaderHost.brandSdfTexture,
          frame: this.shaderHost.frame,
          perceptual: visualPerceptual,
          frameIndex: curFrameIndex,
          bands: vBands,
          width: this.canvas.width,
          height: this.canvas.height,
          viewportXOffset: this.viewportXOffset,
          viewportYOffset: this.viewportYOffset,
          emission,
          cleanGate: gate,
          silenceGain: customSilenceGain,
          hueShift: visual.hueShift || 0,
          hueCycleSpeed: visual.hueCycleSpeed || 0,
          gain: visual.gain ?? 1,
          palette: preset.particles?.colorPalette || "true-neon",
          cameraMode: visual.cameraMode || "tunnel-fly",
          cameraZoom: preset.particles?.cameraZoom ?? 1.0,
        });
      } else if (PARTICLE_SCENE_IDS.includes(scene)) {
        const particles = preset.particles || this._defaultParticles || (this._defaultParticles = normalizeParticles(null));
        this.particleSystem.render(
          this.shaderHost.frame,
          this.shaderHost.palette,
          particles,
          visual,
          this.canvas.width,
          this.canvas.height,
          {
            pulse: scene === PULSE_SCENE_ID,
            megastructure: scene === "megastructure-3d",
            bands: vBands,
            viewportXOffset: this.viewportXOffset,
            viewportYOffset: this.viewportYOffset,
            spectralCentroid: spectralCentroidFromBands(vSub, vBass, vLowMid, vHighMid, vTreble),
            trailKeepCap: this.trailTransition.keepCap(now),
            brandSdfTexture: this.shaderHost.brandSdfTexture,
            perceptual: visualPerceptual,
            silenceGain: customSilenceGain,
            alwaysLit,
            frameIndex: curFrameIndex,
          },
        );
      } else {
        this.shaderHost.render();
      }
    } else {
      this.particleSystem?.pause?.();
    }
    this.onInRafCapture?.({
      now,
      deltaSeconds,
      frame,
      perceptual,
      renderButterchurn,
      renderCustom,
      customOpacity: this.customOpacity,
      isCrossfading: this.isCrossfading,
      activeEngine: this.activeEngine,
      targetEngine: this.targetEngine,
    });
    this.onFrame?.({ frame, deltaSeconds, fps: this.displayedFps, transition, size });
  };
}
