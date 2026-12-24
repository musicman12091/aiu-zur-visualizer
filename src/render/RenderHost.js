import { clamp01, frameCleanGate } from "../audio/FeatureExtractor.js";
import { universalPalette } from "../controls/palettes.js";
import {
  COUNT_TIERS, HUD_DESKTOP_X_OFFSET, PARTICLE_SCENE_IDS, PULSE_SCENE_ID, maxDprForProfile, normalizeParticles,
  reactivityEmission, resolveFboSize, spectralCentroidFromBands,
} from "./particleMath.js";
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
 * Caps internal DPR <= 1.0 on Desktop/Safe (<= 1.25 on Mobile), enforces max 720p when Mode A/B is active,
 * and applies Adaptive FPS Governor renderScale.
 */
export function resolveRenderSize(preset, canvas = null, { runtimeProfile = "desktop", renderScale = 1.0, devicePixelRatio = null, isSoftware = false } = {}) {
  const visual = preset?.visual || {};
  const tier = QUALITY_TIERS.find((item) => item.id === visual.qualityTier) || QUALITY_TIERS[0];
  let targetW = tier.id === "auto" ? 1920 : (visual.width || tier.width);
  let targetH = tier.id === "auto" ? 1080 : (visual.height || tier.height);
  // ZUR v7.0: Hardware WebGL renders native CSS 1:1 (dpr = 1.0, up to 1920x1080); conservative 720p/540p cap is ONLY for software WebGL.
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
  const dprCap = isSoftware ? maxDprForProfile(runtimeProfile) : 1.0;
  const rawDpr = Number.isFinite(devicePixelRatio) ? devicePixelRatio : (globalThis.devicePixelRatio || 1);
  const effectiveDpr = isSoftware ? Math.min(Math.max(1, rawDpr), dprCap) : 1.0;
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
  return {
    width: scaledW,
    height: scaledH,
    portrait: fbo.portrait,
    fps: visual.fps || tier.fps,
    complexity: visual.complexity ?? tier.complexity,
    tier,
    renderScale: scale,
    effectiveDpr,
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
  constructor({ canvas, shaderHost, extractor, getPreset, transition, onFrame, readAudio, isHudOpen, getRuntimeProfile, onGovernorStepDown }) {
    this.canvas = canvas;
    this.shaderHost = shaderHost;
    this.extractor = extractor;
    this.getPreset = getPreset;
    this.transition = transition;
    this.onFrame = onFrame;
    this.readAudio = readAudio;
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
    this.particleSystem = null;
    this.waveformTunnel = null;
    this.scenePlugins = new Map();
    this.particleError = "";
    this.activeScene = "";
    // ZUR-GH-008: sceneId / formationType / flowMode changes open a 250 ms trail decay window (keep <= 0.45).
    this.trailTransition = new TrailTransitionGuard();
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
    const size = resolveRenderSize(this.getPreset(), this.canvas, {
      runtimeProfile: this.getRuntimeProfile(),
      renderScale: this.fpsGovernor.renderScale,
      isSoftware: Boolean(this.shaderHost?.softwareRenderer),
    });
    this.shaderHost.resize(size.width, size.height);
    this.particleSystem?.resize(size.width, size.height);
    for (const plugin of this.scenePlugins.values()) {
      plugin.resize?.(size.width, size.height);
    }
    if (this.waveformTunnel && !this.scenePlugins.has("waveform-ribbon-tunnel")) {
      this.waveformTunnel.resize?.(size.width, size.height);
    }
    return size;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastStamp = 0;
    this.sceneStartedAt = 0;
    this._raf = requestAnimationFrame(this._loop);
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _loop = (now) => {
    if (!this.running) return;
    this._raf = requestAnimationFrame(this._loop);
    if (this.pausedForContextLoss) return;
    const preset = this.getPreset();
    const runtimeProfile = this.getRuntimeProfile();
    const size = resolveRenderSize(preset, this.canvas, {
      runtimeProfile,
      renderScale: this.fpsGovernor.renderScale,
      isSoftware: Boolean(this.shaderHost?.softwareRenderer),
    });
    if (this.shaderHost.width !== size.width || this.shaderHost.height !== size.height) {
      this.shaderHost.resize(size.width, size.height);
      this.particleSystem?.resize(size.width, size.height);
      for (const plugin of this.scenePlugins.values()) {
        plugin.resize?.(size.width, size.height);
      }
      if (this.waveformTunnel && !this.scenePlugins.has("waveform-ribbon-tunnel")) {
        this.waveformTunnel.resize?.(size.width, size.height);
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
    const mid = clamp01((frame.lowMid + frame.highMid) * 0.5);
    // ZUR-GH-014 universal palette: particles.colorPalette + visual.hueShift drive aurora, canyon, megastructure, pulse
    // field and the particle engine (live hueCycleSpeed is evaluated inline inside each fragment shader).
    const palette = universalPalette(preset.particles?.colorPalette || "true-neon", visual.hueShift || 0);
    // ZUR-GH-013 true silence-to-peak gate shared by every engine (aurora / canyon / megastructure / particles).
    const reactivityMode = preset.particles?.reactivityMode || "true-gate";
    const gate = frameCleanGate(frame, preset.particles?.reactivityGain ?? 1);
    const emission = reactivityEmission(reactivityMode, gate);
    this.cleanGate = gate;
    this.emission = emission;
    this.shaderHost.setFrame({
      time: Math.max(0, (now - this.sceneStartedAt) / 1000),
      delta: deltaSeconds,
      rms: frame.rms,
      sub: frame.sub,
      bass: frame.bass,
      mid,
      high: frame.treble,
      onset: frame.onset,
      beat: frame.beat,
      gain: visual.gain ?? 1,
      complexity: size.complexity,
      trailHalfLifeMs: visual.trailHalfLifeMs,
      cameraShake: visual.cameraShake,
      bloom: visual.bloom,
      palette,
      isSilent: Boolean(frame.isSilent),
      cleanGate: gate,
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
      const analyser = this.getAnalyser?.() ?? null;
      this.shaderHost.updateAudioTexture({
        analyser,
        frequencyDb: snapshot?.frequencyDb || null,
        waveform: snapshot?.waveform || null,
        isSilent: Boolean(frame.isSilent) || gate <= 0.001,
      });
    }
    if (activePlugin) {
      activePlugin.render({
        audioData: this.shaderHost.audioPacker.data,
        audioTexture: this.shaderHost.audioTexture,
        noiseTexture: this.shaderHost.noiseTexture,
        frame: this.shaderHost.frame,
        bands: [frame.sub, frame.bass, frame.lowMid, frame.highMid, frame.treble],
        width: this.canvas.width,
        height: this.canvas.height,
        viewportXOffset: this.viewportXOffset,
        viewportYOffset: this.viewportYOffset,
        emission,
        cleanGate: gate,
        hueShift: visual.hueShift || 0,
        hueCycleSpeed: visual.hueCycleSpeed || 0,
        gain: visual.gain ?? 1,
        palette: preset.particles?.colorPalette || "true-neon",
        cameraMode: visual.cameraMode || "tunnel-fly",
        cameraZoom: preset.particles?.cameraZoom ?? 1.0,
      });
    } else if (PARTICLE_SCENE_IDS.includes(scene)) {
      {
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
            bands: [frame.sub, frame.bass, frame.lowMid, frame.highMid, frame.treble],
            viewportXOffset: this.viewportXOffset,
            viewportYOffset: this.viewportYOffset,
            spectralCentroid: spectralCentroidFromBands(frame.sub, frame.bass, frame.lowMid, frame.highMid, frame.treble),
            trailKeepCap: this.trailTransition.keepCap(now),
          },
        );
      }
    } else {
      this.shaderHost.render();
    }
    this.onFrame?.({ frame, deltaSeconds, fps: this.displayedFps, transition, size });
  };
}
