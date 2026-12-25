import {
  AppState,
  MODE_A_PRESET,
  MODE_B_PRESET,
  STAGE2_DEFAULT_PRESET,
  STORAGE_KEY,
  ENGINE_IDS,
  applyEngine,
  applyMilkdropPreset,
  applyModeKeepingScene,
  applyQuickPreset,
  applyParticlePatch,
  engineForScene,
  loadStoredState,
  migrateSceneId,
  serializeStoredState,
  validatePreset,
} from "./AppState.js";
import { FeatureExtractor, autoGainEnabledFor } from "../audio/FeatureExtractor.js";
import {
  getAnalyser,
  getAudioContext,
  getChoreographer,
  getDiagnostics,
  getMicState,
  getPerceptualState,
  getStereoByteWaveforms,
  getTrackState,
  playPauseTrack,
  readSnapshot,
  resumeContext,
  setFftSize,
  setSpeakerMonitor,
  setSuppressLocalAudioPlayback,
  setVideoSink,
  startFileTrack,
  startMicCapture,
  startTabCapture,
  startTestBeat,
  startTestOscillator,
  stepPerceptualAudio,
  stopCapture,
} from "../audio/AudioEngine.js";
import { ShaderHost } from "../render/ShaderHost.js";
import { RenderHost } from "../render/RenderHost.js";
import { ButterchurnStage } from "../render/ButterchurnStage.js";
import { WaveformRibbonTunnel } from "../render/WaveformRibbonTunnel.js";
import { DiegeticKintsugiFluid, DIEGETIC_KINTSUGI_SCENE_ID } from "../render/DiegeticKintsugiFluid.js";
import { DemosceneKifsLaser, DEMOSCENE_KIFS_SCENE_ID } from "../render/DemosceneKifsLaser.js";
import { TransitionController } from "../render/TransitionController.js";
import { ControlHUD } from "../controls/ControlHUD.js";
import { ParticleSystem3D, loadParticleShaders } from "../render/ParticleSystem3D.js";
import { VJAutopilot, VJ_PHASES, autopilotPreset } from "./VJAutopilot.js";
import {
  BridgeCommandGuard,
  ShowDirector,
  applyLookToPreset,
  isAllowedBridgeOrigin,
  isDiagMode,
  isEmbedStageMode,
} from "../director/ShowDirector.js";
import {
  FLOW_MODES,
  KALEIDO_SEGMENTS,
  RUNTIME_PROFILES,
  SCENE_IDS,
  decodePresetParam,
  defaultParticleTierForProfile,
  detectRuntimeProfile,
  encodePresetParam,
  isMobileAgent,
  normalizeParticles,
  parseProfileHash,
  pinchZoom,
  wheelZoom,
} from "../render/particleMath.js";

// zur_state_v3_2: older keys (zur_state_v3 / v2, zur.preset.v2) migrate through loadStoredState.
const embedStage = isEmbedStageMode(location.search, location.hash);
const diagEnabled = isDiagMode(location.search, location.hash);
const captureEnabled = new URLSearchParams(location.search).get("capture") === "1";
let runtimeProfile = detectRuntimeProfile({
  width: window.innerWidth || 1280,
  height: window.innerHeight || 720,
  touch: (navigator.maxTouchPoints || 0) > 0,
  hasDisplayMedia: Boolean(navigator.mediaDevices?.getDisplayMedia),
  hash: location.hash,
  userAgent: navigator.userAgent,
});
if (embedStage && document.documentElement) {
  document.documentElement.dataset.embed = "stage";
}

const capturedConsoleErrors = [];
const origConsoleError = console.error.bind(console);
console.error = (...args) => {
  capturedConsoleErrors.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(" "));
  if (capturedConsoleErrors.length > 50) capturedConsoleErrors.shift();
  origConsoleError(...args);
};
window.addEventListener("error", (ev) => {
  capturedConsoleErrors.push(String(ev.message || "window error"));
  if (capturedConsoleErrors.length > 50) capturedConsoleErrors.shift();
});

function loadStoredPreset() {
  try {
    return loadStoredState(localStorage)?.preset || null;
  } catch {
    return null;
  }
}

/** Stored preset, then `?preset=` URL state on top (scene + particle controls). */
function loadInitialPreset() {
  const stored = loadStoredPreset();
  const base = JSON.parse(JSON.stringify(stored || STAGE2_DEFAULT_PRESET));
  if (embedStage) {
    // Graft-Ready #embed=stage: boot in club mode @ 16k + Adaptive FPS Governor.
    base.particles = { ...(base.particles || {}), particleCountTier: "16k" };
    base.visual = { ...(base.visual || {}), fpsGovernor: true };
  } else if (!stored) {
    // Boot default tier per profile: 16k on Desktop/Safe, 32k on Mobile (never force 64k on boot).
    base.particles = { ...(base.particles || {}), particleCountTier: defaultParticleTierForProfile(runtimeProfile) };
  }
  base.particles = normalizeParticles(base.particles);
  const param = new URLSearchParams(location.search).get("preset");
  const decoded = decodePresetParam(param);
  // ZUR-GH-013: no HUD tabs. A ?preset= link applies its scene + particle keys on top of the stored state as-is.
  delete base.hud;
  if (decoded) {
    if (decoded.sceneId) base.sceneId = migrateSceneId(decoded.sceneId);
    base.particles = normalizeParticles({ ...base.particles, ...decoded.particles });
  }
  base.sceneId = migrateSceneId(base.sceneId);
  const result = validatePreset(base);
  return result.ok ? result.preset : JSON.parse(JSON.stringify(STAGE2_DEFAULT_PRESET));
}

const state = new AppState(loadInitialPreset());
const extractor = new FeatureExtractor({
  preAmpGain: state.preset.audio.preAmpGain,
  noiseGateThreshold: state.preset.audio.noiseGateThreshold,
  masterGain: state.preset.audio.masterGain,
  bandGain: state.preset.audio.bandGain,
});
extractor.setMediumEnvelope(state.preset.audio.attackMs, state.preset.audio.releaseMs);

const stageElement = document.getElementById("stage");
const butterchurnCanvas = document.getElementById("zur-canvas-butterchurn");
const customCanvas = document.getElementById("zur-canvas-custom") || stageElement;
const shaderHost = new ShaderHost(customCanvas);
const transition = new TransitionController({
  mode: state.preset.transition.mode,
  minimumDwellSeconds: state.preset.transition.minimumDwellSeconds,
  blendSeconds: state.preset.transition.blendSeconds,
  sceneId: state.preset.sceneId,
});
const hud = new ControlHUD(document.getElementById("hud-root"), state);
hud.setRuntimeProfile(runtimeProfile);
if (embedStage || captureEnabled) hud.setHidden(true);

const hasExplicitUrlPreset = new URLSearchParams(location.search).has("preset");
const initialDirectorMode = embedStage ? "club" : (state.preset.deck?.directorMode || "club");
let lastAutoVibe = initialDirectorMode === "manual" ? "club" : initialDirectorMode;
let applyingDirectorLook = false;
const showDirector = new ShowDirector({
  mode: initialDirectorMode,
  hold: false,
  onApplyLook: (look) => {
    applyingDirectorLook = true;
    try {
      const next = applyLookToPreset(state.preset, look);
      const res = state.replacePreset(next);
      if (res.ok) {
        host?.syncWithPreset(state.preset);
      }
    } finally {
      applyingDirectorLook = false;
    }
  },
  onStatusChange: (status) => {
    if (status.mode !== "manual") lastAutoVibe = status.mode;
    hud.setDirectorStatus(status);
  },
});
// ZUR v9.0.1: Unify ShowDirector activeLook and state.preset at boot before RenderHost initializes so
// Canvas B looks (e.g. club-ribbon-crimson) never boot stuck on activeEngine="butterchurn" with milkdropPresetId="".
if (initialDirectorMode !== "manual" && !hasExplicitUrlPreset) {
  applyingDirectorLook = true;
  try {
    state.replacePreset(applyLookToPreset(state.preset, showDirector.activeLook));
  } finally {
    applyingDirectorLook = false;
  }
} else {
  showDirector.syncFromPreset(state.preset);
}
hud.setDirectorStatus(showDirector.getStatus());
const vjAutopilot = new VJAutopilot();
setVideoSink(document.getElementById("capture-sink"));

let wakeLockSentinel = null;

function applyExtractor(preset) {
  extractor.setPreAmpGain(preset.audio.preAmpGain);
  extractor.setMix({
    masterGain: preset.audio.masterGain,
    bandGain: preset.audio.bandGain,
    noiseGateThreshold: preset.audio.noiseGateThreshold ?? 0.015,
  });
  extractor.setMediumEnvelope(preset.audio.attackMs, preset.audio.releaseMs);
  setFftSize(preset.audio.fftSize || 2048);
  transition.mode = preset.transition.mode;
  transition.minimumDwellSeconds = Math.max(45, preset.transition.minimumDwellSeconds || 45);
  transition.blendSeconds = preset.transition.blendSeconds;
}

async function acquireWakeLock() {
  if (!("wakeLock" in navigator)) {
    state.setStatus({ wakeLock: "unsupported" });
    return;
  }
  if (wakeLockSentinel && !wakeLockSentinel.released) {
    state.setStatus({ wakeLock: "active" });
    return;
  }
  try {
    wakeLockSentinel = await navigator.wakeLock.request("screen");
    wakeLockSentinel.addEventListener("release", () => {
      const visible = document.visibilityState === "visible";
      state.setStatus({ wakeLock: visible ? "released" : "hidden" });
    });
    state.setStatus({ wakeLock: "active" });
  } catch (error) {
    state.setStatus({ wakeLock: error?.name === "NotAllowedError" ? "needs-gesture" : "denied" });
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    void acquireWakeLock();
    void resumeContext();
  }
});

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, serializeStoredState(state.preset));
  } catch {
    // Private mode can reject storage; the session still runs.
  }
  try {
    const url = new URL(location.href);
    url.searchParams.set("preset", encodePresetParam(state.preset.sceneId, state.preset.particles));
    history.replaceState(history.state, "", url);
  } catch {
    // URL state is best-effort (file:// or sandboxed frames).
  }
}

function updateParticles(partial) {
  if (partial && "particleCountTier" in partial) {
    host?.fpsGovernor?.notifyManualTierChange(performance.now());
  }
  // ZUR-GH-014: a formationType in the patch also lands on the 3D Particle Engine (no Megastructure photobombing).
  const result = state.replacePreset(applyParticlePatch(state.preset, partial));
  if (!result.ok) hud.setError(result.errors[0]);
  return result;
}

function publishDiagnostics() {
  hud.setDiagnostics(getDiagnostics());
}

function watchCapture(pending, mode) {
  pending.then((result) => {
    if (!result) return;
    // ZUR-GH-012: a locked Android mic falls back to the silent Demo Beat; say so instead of sitting at 0.0.
    const demo = result.micStage === "demo";
    // ZUR-GH-013: 4 s rolling-peak auto-gain only on the shared Android mic stage.
    extractor.setAutoGain(autoGainEnabledFor(mode === "microphone" ? "mic" : mode, result.micStage));
    state.setStatus({ capture: demo ? "demo-beat" : mode });
    // ZUR-GH-014: the Test Beat shows its label ("Test Beat (Silence + Hits)") in the HUD status line.
    hud.setMicStatus(mode === "microphone" ? getMicState().label : mode === "oscillator" ? (result.label || "") : "");
    hud.setError("");
    publishDiagnostics();
    if (mode === "microphone") void refreshDevices();
  }).catch((error) => {
    extractor.setAutoGain(false);
    const cancelled = error?.name === "NotAllowedError" || error?.name === "AbortError";
    state.setStatus({ capture: cancelled ? "idle" : "error" });
    hud.setMicStatus("");
    hud.setError(cancelled ? "Capture cancelled" : (error?.message || "Capture failed"));
    publishDiagnostics();
  });
}

async function refreshDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const devices = await navigator.mediaDevices.enumerateDevices();
  hud.setDevices(devices);
}

let host;
let lastDiagWriteMs = 0;

function getGpuRenderer() {
  const gl = shaderHost.gl;
  if (!gl) return "unavailable";
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (ext) return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "unknown");
    return String(gl.getParameter(gl.RENDERER) || "unknown");
  } catch {
    return "unknown";
  }
}

function buildQaJson() {
  return {
    timestamp: new Date().toISOString(),
    version: "v9.0.1",
    alwaysLit: state.preset.visual?.alwaysLit !== false,
    gpuRenderer: getGpuRenderer(),
    dpr: window.devicePixelRatio || 1,
    canvas: { width: customCanvas.width, height: customCanvas.height },
    dualCanvas: host?.getDualCanvasState?.() || null,
    fps: host?.displayedFps || 0,
    p95FrameMs: host?.p95FrameMs || 0,
    runtimeProfile,
    embedStage,
    particleTier: state.preset.particles?.particleCountTier || "16k",
    renderScale: host?.fpsGovernor?.renderScale ?? 1.0,
    director: showDirector.getStatus(),
    audio: getDiagnostics(),
    consoleErrors: [...capturedConsoleErrors],
  };
}

function renderDiagOverlay() {
  const overlay = document.getElementById("diag-overlay");
  const pre = document.getElementById("diag-json");
  if (!overlay || !pre) return;
  overlay.hidden = !diagEnabled;
  if (diagEnabled) pre.textContent = JSON.stringify(buildQaJson(), null, 2);
}
if (diagEnabled) renderDiagOverlay();
function setRuntimeProfile(nextProfile) {
  const valid = RUNTIME_PROFILES.includes(nextProfile) ? nextProfile : "desktop";
  runtimeProfile = valid;
  hud.setRuntimeProfile(valid);
  if (valid === "safe") {
    host?.fpsGovernor?.setEnabled(true);
    updateParticles({ particleCountTier: "16k" });
  }
  host?.applySize();
}

const bridgeGuard = new BridgeCommandGuard();
window.addEventListener("message", (event) => {
  if (!embedStage) return;
  if (!isAllowedBridgeOrigin(event.origin)) return;
  const cmd = bridgeGuard.accept(event.data, performance.now());
  if (!cmd) return;
  if (cmd.action === "setMode") {
    showDirector.setMode(cmd.value, { applyImmediately: cmd.value !== "manual" });
  } else if (cmd.action === "nextLook") {
    showDirector.nextLook({ reason: "bridge" });
  } else if (cmd.action === "hold") {
    showDirector.setHold(Boolean(cmd.value));
  } else if (cmd.action === "stop") {
    hud.handlers.stop?.();
  } else if (cmd.action === "setMilkdropPreset") {
    hud.handlers.milkdropPreset?.(cmd.value);
  }
});

window.addEventListener("hashchange", () => {
  const override = parseProfileHash(location.hash);
  if (override && override !== runtimeProfile) setRuntimeProfile(override);
});

host = new RenderHost({
  canvas: customCanvas,
  customCanvas,
  butterchurnCanvas,
  shaderHost,
  extractor,
  transition,
  getPreset: () => state.preset,
  readAudio: readSnapshot,
  stepPerceptual: stepPerceptualAudio,
  isHudOpen: () => hud.isOpen(),
  getRuntimeProfile: () => runtimeProfile,
  onGovernorStepDown: ({ particleTier }) => {
    if (particleTier && state.preset.particles?.particleCountTier !== particleTier) {
      state.replacePreset(applyParticlePatch(state.preset, { particleCountTier: particleTier }));
    }
    host?.applySize();
  },
  onResolvedMilkdropPreset: (meta) => {
    if (!meta?.id || state.preset.deck?.milkdropPresetId === meta.id) return;
    state.updatePreset((draft) => {
      draft.deck = { ...(draft.deck || {}), milkdropPresetId: meta.id };
    });
    hud.sync();
    showDirector.syncFromPreset(state.preset);
  },
  onFrame: ({ frame, fps, deltaSeconds }) => {
    const nowMs = performance.now();
    hud.setFrame(frame, fps, nowMs);
    if (fps && state.status.fps !== fps) state.setStatus({ fps });
    showDirector.tick({
      deltaSeconds,
      rms: frame.rms || 0,
      onset: frame.onset || 0,
      beat: frame.beat || 0,
      phraseNovelty: frame.perceptual?.phraseNovelty || 0,
      noiseGateThreshold: state.preset.audio?.noiseGateThreshold ?? 0.015,
      hidden: document.hidden === true,
    });
    if (diagEnabled && nowMs - lastDiagWriteMs >= 250) {
      lastDiagWriteMs = nowMs;
      renderDiagOverlay();
    }
    const result = vjAutopilot.update(deltaSeconds, state.preset.visual.vjAutopilot);
    if (result.changed) {
      const phaseIndex = VJ_PHASES.indexOf(result.phase);
      // ZUR-GH-013: kaleido + palette only; the scene, formation and particleStyle are never changed.
      state.replacePreset(autopilotPreset(state.preset, phaseIndex));
      if (result.shockwave) host.particleSystem?.triggerShockwave(frame.rms || 0);
    }
  },
});

hud.setHandlers({
  modeA: () => {
    state.replacePreset(applyModeKeepingScene(MODE_A_PRESET, state.preset));
    hud.fillJson();
  },
  modeB: () => {
    state.replacePreset(applyModeKeepingScene(MODE_B_PRESET, state.preset));
    hud.fillJson();
  },
  scene: (sceneId) => {
    const result = state.updatePreset((draft) => {
      draft.sceneId = sceneId;
      draft.particles = normalizeParticles(draft.particles);
    });
    if (!result.ok) hud.setError(result.errors[0]);
  },
  particles: (partial) => updateParticles(partial),
  quickPreset: (id) => {
    const result = state.replacePreset(applyQuickPreset(state.preset, id));
    if (!result.ok) hud.setError(result.errors[0]);
  },
  engine: (id) => {
    const result = state.replacePreset(applyEngine(state.preset, id));
    if (!result.ok) hud.setError(result.errors[0]);
  },
  milkdropPreset: (presetId) => {
    const result = state.replacePreset(applyMilkdropPreset(state.preset, presetId));
    if (!result.ok) hud.setError(result.errors[0]);
  },
  trackFile: (file, speakerMonitor) => {
    if (!file) return;
    const pending = startFileTrack({ file, fftSize: state.preset.audio.fftSize || 2048, speakerMonitor });
    void acquireWakeLock();
    pending.then(() => hud.setTrackState(getTrackState())).catch(() => {});
    watchCapture(pending, "file-track");
  },
  trackPlay: () => {
    void playPauseTrack().then((track) => {
      hud.setTrackState(track);
      publishDiagnostics();
    });
  },
  speakerMonitor: (enabled) => {
    hud.setTrackState(setSpeakerMonitor(enabled));
    publishDiagnostics();
  },
  autopilot: (enabled) => {
    state.updatePreset((draft) => {
      draft.visual.vjAutopilot = Boolean(enabled);
    });
  },
  manualTouch: () => vjAutopilot.manualTouch(),
  tab: () => {
    const audio = state.preset.audio;
    const pending = startTabCapture({
      suppressLocalAudio: audio.suppressLocalAudio,
      includeSystemAudio: audio.includeSystemAudio,
      fftSize: audio.fftSize || 2048,
    });
    void acquireWakeLock();
    watchCapture(pending, "tab-capture");
  },
  mic: () => {
    const pending = startMicCapture({
      deviceId: hud.selectedDeviceId(),
      fftSize: state.preset.audio.fftSize || 2048,
    });
    void acquireWakeLock();
    watchCapture(pending, "microphone");
  },
  directorMode: (mode) => {
    showDirector.setMode(mode, { applyImmediately: mode !== "manual" });
    state.updatePreset((draft) => {
      draft.deck = { ...(draft.deck || {}), directorMode: mode };
    });
  },
  directorToggleAuto: () => {
    const cur = showDirector.getStatus().mode;
    const next = cur === "manual" ? lastAutoVibe : "manual";
    showDirector.setMode(next, { applyImmediately: next !== "manual" });
  },
  directorHold: () => {
    showDirector.setHold(!showDirector.getStatus().hold);
  },
  directorNext: () => {
    showDirector.nextLook({ reason: "button" });
  },
  copyQaJson: () => {
    const text = JSON.stringify(buildQaJson(), null, 2);
    const btn = document.getElementById("btn-copy-qa");
    const flash = () => {
      if (!btn) return;
      btn.textContent = "QA Copied";
      setTimeout(() => { btn.textContent = "Copy QA JSON"; }, 1200);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(flash).catch(flash);
    } else {
      flash();
    }
    return text;
  },
  cycleProfile: () => {
    const idx = RUNTIME_PROFILES.indexOf(runtimeProfile);
    setRuntimeProfile(RUNTIME_PROFILES[(idx + 1) % RUNTIME_PROFILES.length]);
  },
  fpsGovernor: (enabled) => {
    host.fpsGovernor.setEnabled(Boolean(enabled));
    state.updatePreset((draft) => {
      draft.visual.fpsGovernor = Boolean(enabled);
    });
    host.applySize();
  },
  oscillator: () => {
    const pending = startTestBeat({ fftSize: state.preset.audio.fftSize || 2048 });
    void acquireWakeLock();
    watchCapture(pending, "oscillator");
  },
  stop: () => {
    void stopCapture().then(() => {
      extractor.setAutoGain(false);
      hud.setTrackState(getTrackState());
      state.setStatus({ capture: "idle" });
      hud.setMicStatus("");
      hud.setError("");
      publishDiagnostics();
    });
  },
  suppressLocalAudio: (enabled) => {
    void setSuppressLocalAudioPlayback(enabled).then(() => publishDiagnostics());
  },
  exportPreset: () => {
    const json = state.exportPreset();
    hud.fillJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${state.preset.sceneId}-preset.json`;
    link.click();
    URL.revokeObjectURL(url);
  },
  importPreset: (json) => {
    const result = state.importPreset(json);
    if (!result.ok) hud.setError(result.errors[0]);
    else {
      hud.setError("");
      hud.fillJson();
    }
  },
});

state.subscribe((type) => {
  if (type === "preset") {
    applyExtractor(state.preset);
    host?.syncWithPreset(state.preset);
    if (!applyingDirectorLook) {
      showDirector.syncFromPreset(state.preset);
    }
    persist();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) {
    return;
  }
  if (event.key === "h" || event.key === "H") hud.toggle();
  if (event.key === "1") hud.handlers.modeA?.();
  if (event.key === "2") hud.handlers.modeB?.();
  if (event.key === "t" || event.key === "T") hud.handlers.oscillator?.();
  if (event.key === "n" || event.key === "N") showDirector.nextLook({ reason: "key" });
  if (event.key === "Escape") hud.toggle(true);
  if (event.key === "p" || event.key === "P") {
    const current = ENGINE_IDS.indexOf(engineForScene(state.preset.sceneId));
    hud.handlers.engine?.(ENGINE_IDS[(current + 1) % ENGINE_IDS.length]);
  }
  if (event.key === "f" || event.key === "F") {
    const current = FLOW_MODES.indexOf(state.preset.particles?.flowMode);
    updateParticles({ flowMode: FLOW_MODES[(current + 1) % FLOW_MODES.length] });
  }
  if (event.key === "k" || event.key === "K") {
    const current = KALEIDO_SEGMENTS.indexOf(state.preset.particles?.kaleidoSegments ?? 0);
    updateParticles({ kaleidoSegments: KALEIDO_SEGMENTS[(current + 1) % KALEIDO_SEGMENTS.length] });
  }
});

async function boot() {
  window.__ZUR_BOOT__ = "pending";
  applyExtractor(state.preset);
  hud.fillJson();
  state.setStatus({
    webgl: shaderHost.gl ? "webgl2" : "unavailable",
    capture: "idle",
  });
  host.getAnalyser = getAnalyser;
  let butterchurnStage = null;
  if (butterchurnCanvas) {
    const initialSize = host.applySize();
    butterchurnStage = new ButterchurnStage({
      canvas: butterchurnCanvas,
      audioContext: getAudioContext(),
      width: initialSize.width,
      height: initialSize.height,
    });
    host.setButterchurnStage(butterchurnStage);
    host.syncWithPreset(state.preset, { immediate: true });
  }
  let particleSystem = null;
  let diegeticKintsugiFluid = null;
  let demosceneKifsLaser = null;
  if (shaderHost.gl) {
    let sources = null;
    try {
      sources = await loadParticleShaders(import.meta.url);
      particleSystem = new ParticleSystem3D(shaderHost.gl, sources, {
        mobile: isMobileAgent(navigator.userAgent, navigator.maxTouchPoints || 0, window.innerWidth || 1920),
      });
      host.setParticleSystem(particleSystem);
    } catch (error) {
      // Aurora stays available; surface the shader log instead of a blank screen.
      hud.setError(`3D particles unavailable: ${error?.message || error}`);
      console.warn(error);
    }
    try {
      host.setWaveformTunnel(new WaveformRibbonTunnel(shaderHost.gl));
    } catch (error) {
      hud.setError(`Waveform ribbon tunnel unavailable: ${error?.message || error}`);
    }
    try {
      diegeticKintsugiFluid = new DiegeticKintsugiFluid(shaderHost.gl, {
        brandSdfTexture: shaderHost.brandSdfTexture,
      });
      host.registerScenePlugin(DIEGETIC_KINTSUGI_SCENE_ID, diegeticKintsugiFluid);
    } catch (error) {
      hud.setError(`Diegetic Kintsugi Fluid unavailable: ${error?.message || error}`);
    }
    try {
      demosceneKifsLaser = new DemosceneKifsLaser(shaderHost.gl, {
        brandSdfTexture: shaderHost.brandSdfTexture,
      });
      host.registerScenePlugin(DEMOSCENE_KIFS_SCENE_ID, demosceneKifsLaser);
    } catch (error) {
      hud.setError(`Demoscene KIFS Laser unavailable: ${error?.message || error}`);
    }
  }
  hud.setParticleStatus?.(particleSystem);
  host.applySize();
  persist();
  host.start();
  void acquireWakeLock();
  void refreshDevices();
  if ("serviceWorker" in navigator) {
    const hostName = typeof location !== "undefined" ? location.hostname : "";
    const isLocalDev = hostName === "localhost" || hostName === "127.0.0.1" || hostName === "[::1]";
    if (isLocalDev) {
      navigator.serviceWorker.getRegistrations?.()
        .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
        .catch(() => {});
    } else {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }
  publishDiagnostics();
  const debug = new URLSearchParams(location.search).has("debug") || captureEnabled;
  if (debug) {
    window.__ZUR_DEBUG__ = {
      state,
      extractor,
      shaderHost,
      renderHost: host,
      butterchurnStage,
      butterchurnCanvas,
      customCanvas,
      stageElement,
      fpsGovernor: host.fpsGovernor,
      showDirector,
      bridgeGuard,
      buildQaJson,
      embedStage,
      captureEnabled,
      particleSystem,
      diegeticKintsugiFluid,
      demosceneKifsLaser,
      brandSdf: shaderHost.brandSdfBaked,
      hud,
      getRuntimeProfile: () => runtimeProfile,
      setRuntimeProfile,
      getDiagnostics,
      getMicState,
      getTrackState,
      readSnapshot,
      getAudioContext,
      getChoreographer,
      getPerceptualState,
      getStereoByteWaveforms,
      stepPerceptualAudio,
    };
  }
  window.__ZUR_BOOT__ = "ok";
}

function bindStageGestures(canvas) {
  if (!canvas) return;
  // Tap the stage to hide / restore the whole HUD drawer (fullscreen swarm).
  // A double-tap toggles twice (net no-op) and resets zoom; clicks that end a pinch are swallowed.
  let suppressClickUntil = 0;
  canvas.addEventListener("click", (event) => {
    if (embedStage || event.target !== canvas || performance.now() < suppressClickUntil) return;
    hud.toggleHidden();
  });

  // ZUR-GH-009 camera zoom: 2-finger pinch, desktop wheel, double-tap reset. Everything acts on the stage only,
  // so the HUD drawer keeps its one-finger pan-y scrolling while stacked canvases keep pointer-events: none.
  const pointers = new Map();
  let pinch = null;
  let lastTapAt = 0;
  const currentZoom = () => state.preset.particles?.cameraZoom ?? 1;
  const pointerDistance = () => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  canvas.addEventListener("pointerdown", (event) => {
    if (event.target !== canvas) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      pinch = { startZoom: currentZoom(), startDist: pointerDistance() };
      suppressClickUntil = performance.now() + 450;
    } else if (pointers.size === 1 && event.pointerType !== "mouse") {
      const now = performance.now();
      if (now - lastTapAt < 320) {
        updateParticles({ cameraZoom: 1 });
        lastTapAt = 0;
      } else {
        lastTapAt = now;
      }
    }
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.target !== canvas || !pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && pointers.size === 2) {
      updateParticles({ cameraZoom: pinchZoom(pinch.startZoom, pinch.startDist, pointerDistance()) });
      suppressClickUntil = performance.now() + 450;
    }
  });
  const endPointer = (event) => {
    if (event.target !== canvas) return;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("dblclick", (event) => {
    if (event.target === canvas) updateParticles({ cameraZoom: 1 });
  });
  canvas.addEventListener("wheel", (event) => {
    if (event.target !== canvas) return;
    event.preventDefault();
    updateParticles({ cameraZoom: wheelZoom(currentZoom(), event.deltaY) });
  }, { passive: false });
}

bindStageGestures(stageElement || customCanvas);

document.addEventListener("pointerdown", () => {
  void acquireWakeLock();
  void resumeContext();
}, { passive: true });

void boot().catch((error) => {
  window.__ZUR_BOOT__ = "error";
  state.setStatus({ webgl: shaderHost.gl ? state.status.webgl : "unavailable" });
  hud.setError(error?.message || "Startup failed");
  console.error(error);
});
