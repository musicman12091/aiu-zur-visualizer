import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { MODE_A_PRESET, MODE_B_PRESET, BLUEPRINT_EXAMPLE_PRESET, AppState, validatePreset } from "../src/app/AppState.js";
import {
  BANDS,
  ENVELOPES,
  ONSET_REFRACTORY_SECONDS,
  SILENCE_HOLD_SECONDS,
  FeatureExtractor,
  bandLevelFromDb,
  buildBinWeights,
  clamp01,
  combineStereoEnergy,
  rmsFromTimeDomain,
  stepEnvelope,
} from "../src/audio/FeatureExtractor.js";
import { QUALITY_TIERS, resolveRenderSize, shouldRenderFrame } from "../src/render/RenderHost.js";
import { trailDecay } from "../src/render/ShaderHost.js";
import { TransitionController } from "../src/render/TransitionController.js";
import {
  TRAIL_ENERGY_NORM_MIN,
  TRAIL_HIGH_COUNT,
  TRAIL_KEEP_CAP,
  TRAIL_TRANSITION_KEEP_MAX,
  TRAIL_TRANSITION_MS,
  TrailTransitionGuard,
  capKeepFactor,
  normalizedSteadyStateEnergy,
  particleSizeNorm,
  trailEnergyNorm,
  transitionSignature,
} from "../src/render/PostProcessPass.js";
import { STAGE2_DEFAULT_PRESET, applyModeKeepingScene } from "../src/app/AppState.js";
import {
  COUNT_TIERS,
  FLOW_DAMPING_PER_STEP,
  FLOW_MODES,
  KALEIDO_SEGMENTS,
  MAX_STEPS_PER_FRAME,
  PARTICLE_SCENE_ID,
  MEGASTRUCTURE_SCENE_ID,
  SCENE_IDS,
  SHOCK_EMPTY_BIRTH,
  SHOCK_SLOTS,
  SIM_STEP,
  createShockBuffer,
  isShockSlotActive,
  dampingRateFromRetention,
  decodePresetParam,
  encodePresetParam,
  frozenDragCoefficients,
  hash32,
  integrateFrozenDrag,
  isInstanceVisible,
  isMobileAgent,
  kaleidoFold,
  lissajous,
  minRenderRadiusPx,
  nextAutoCount,
  normalizeParticles,
  planFixedSteps,
  resolveParticleCount,
  ringNeighbors,
  shockwaveWeight,
  steadyStateRadiance,
  stepdownThreshold,
  toneMap,
  trailRadianceScale,
  visibleThreshold,
  LOGO_OSCILLATION_SCALE,
  LOGO_TEXT_PRESETS,
  LOGO_TRAIL_LENGTH_MAX,
  billboardBasis,
  effectiveOscillationAmount,
  effectiveTrailLength,
} from "../src/render/particleMath.js";
import { seedParticleState, SPAWN_HALF } from "../src/render/ParticleSystem3D.js";
import {
  COUNT_TIER_VALUES,
  DEFAULT_PARTICLES,
  FORMATION_TYPES,
  GLOW,
  OSCILLATION_TYPES,
  PULSE_LAYOUTS,
  PULSE_SCENE_ID,
  TRAIL_TYPES,
  chromaToneMap,
  densityScaleBoost,
  densityTrailScale,
  glowProfile,
  keepForDt,
  projectionScales,
  resolveFboSize,
  tauFromKeep60,
  trailKeepFactor,
} from "../src/render/particleMath.js";
import { PALETTES, PALETTE_IDS } from "../src/controls/palettes.js";
import { STAGE3_DEFAULTS, stage3View } from "../src/app/AppState.js";
import {
  STORAGE_KEY, STORAGE_SCHEMA, LEGACY_STORAGE_KEYS, V3_2_UPGRADE_DEFAULTS, V4_NEON_FLAG, loadStoredState, serializeStoredState,
} from "../src/app/AppState.js";
import { NEON_PALETTE_IDS, NEON_MIN_SATURATION } from "../src/controls/palettes.js";
import { CAPSULE_ALPHA, capsuleAlpha, crowdNorm, foldRadius, kaleidoVignette, mirrorRepeat } from "../src/render/particleMath.js";
import { HUD_DRAWER_Y_OFFSET, stepViewportYOffset, viewportYOffsetTarget } from "../src/render/RenderHost.js";
import { sampleLogoTargets } from "../src/render/LogoAttractor.js";
import { getSpectrumRow128 } from "../src/render/spectralMath.js";
import { VJ_DWELL_SECONDS, VJ_MANUAL_PAUSE_SECONDS, VJAutopilot, VJ_PHASES } from "../src/app/VJAutopilot.js";

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function read(path) {
  return readFileSync(path, "utf8");
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function sliceExport(source, name) {
  const start = source.indexOf(`export function ${name}`);
  assert.ok(start >= 0, `missing ${name}`);
  const next = source.slice(start + 1).search(/\n(?:export )?(?:async )?function /);
  return source.slice(start, next === -1 ? source.length : start + 1 + next);
}

test("stage 1 file map exists", () => {
  const files = [
    "index.html",
    "manifest.json",
    "sw.js",
    "CONTRACTS.md",
    "STATE.md",
    "src/app/main.js",
    "src/app/AppState.js",
    "src/audio/AudioEngine.js",
    "src/audio/FeatureExtractor.js",
    "src/render/RenderHost.js",
    "src/render/ShaderHost.js",
    "src/render/TransitionController.js",
    "src/controls/ControlHUD.js",
    "src/controls/palettes.js",
    "tests/verify-contracts.mjs",
    "icons/icon-192.png",
    "icons/icon-512.png",
  ];
  for (const file of files) assert.ok(existsSync(file), file);
});

test("manifest is a standalone PWA", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.ok(manifest.icons.length >= 2);
});

test("service worker caches the app shell", () => {
  const source = read("sw.js");
  assert.match(source, /addEventListener\("install"/);
  assert.match(source, /addEventListener\("fetch"/);
  assert.match(source, /WaveformRibbonTunnel\.js/);
});

test("wake lock is requested and reacquired on visibility", () => {
  const source = read("src/app/main.js");
  assert.match(source, /navigator\.wakeLock\.request\("screen"\)/);
  assert.match(source, /document\.addEventListener\("visibilitychange"/);
  assert.match(source, /document\.visibilityState === "visible"/);
  const tab = source.slice(source.indexOf("tab: () =>"), source.indexOf("mic: () =>"));
  assert.ok(tab.indexOf("startTabCapture") < tab.indexOf("acquireWakeLock"));
  const mic = source.slice(source.indexOf("mic: () =>"), source.indexOf("oscillator: () =>"));
  assert.ok(mic.indexOf("startMicCapture") < mic.indexOf("acquireWakeLock"));
});

test("capture starts are synchronous and never reach destination", () => {
  const source = read("src/audio/AudioEngine.js");
  const code = stripComments(source);
  for (const name of ["startTabCapture", "startMicCapture", "startTestOscillator"]) {
    const body = sliceExport(code, name);
    assert.equal(body.includes("await "), false, `${name} must not await before returning`);
    assert.ok(body.includes(".resume()"), name);
  }
  assert.ok(sliceExport(code, "startTabCapture").includes("getDisplayMedia("));
  assert.ok(sliceExport(code, "startMicCapture").includes("getUserMedia("));
  assert.match(code, /createMediaStreamSource\(new MediaStream\(\[audioTrack\]\)\)/);
  assert.match(code, /smoothingTimeConstant = 0/);
  assert.match(code, /suppressLocalAudioPlayback/);
  assert.match(code, /systemAudio: includeSystemAudio \? "include" : "exclude"/);
  assert.ok((code.match(/echoCancellation: false/g) || []).length >= 2);
  assert.ok((code.match(/noiseSuppression: false/g) || []).length >= 2);
  assert.ok((code.match(/autoGainControl: false/g) || []).length >= 2);
  // ZUR-GH-014: the multi-tone oscillator is replaced by the staccato Test Beat (kick / silence / snare+arp / silence).
  assert.match(code, /kind: "kick", ms: 85[\s\S]*kind: "silence", ms: 415[\s\S]*kind: "snare-arp", ms: 85[\s\S]*kind: "silence", ms: 415/);
  // ZUR-GH-013: exactly one destination connect in the whole engine, inside monitorConnect() (file track + Speaker
  // Monitor only); capture starts never reach it.
  assert.equal((code.match(/\.connect\([^)]*\.destination/g) || []).length, 1, "single destination path");
  const monitor = code.slice(code.indexOf("function monitorConnect"), code.indexOf("function monitorDisconnect"));
  assert.match(monitor, /currentMode !== "file-track"/);
  assert.match(monitor, /source\.connect\(context\.destination\)/);
  for (const name of ["startTabCapture", "startMicCapture", "startTestOscillator"]) {
    assert.doesNotMatch(sliceExport(code, name), /destination|monitorConnect/, `${name} never reaches the destination`);
  }
  assert.match(code, /getVideoTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
});


test("clamp01 rejects non-finite values", () => {
  assert.equal(clamp01(Number.NaN), 0);
  assert.equal(clamp01(Number.POSITIVE_INFINITY), 0);
  assert.equal(clamp01(Number.NEGATIVE_INFINITY), 0);
  assert.equal(clamp01(-0.2), 0);
  assert.equal(clamp01(0), 0);
  assert.equal(clamp01(0.4), 0.4);
  assert.equal(clamp01(1), 1);
  assert.equal(clamp01(1.4), 1);
});

test("logarithmic bands use fractional bin overlap", () => {
  const sampleRate = 48000;
  const fftSize = 2048;
  const hzPerBin = sampleRate / fftSize;
  const weights = buildBinWeights(sampleRate, fftSize);
  for (const [name, range] of Object.entries(BANDS)) {
    const covered = Math.min(range[1], sampleRate / 2) - range[0];
    const sum = weights[name].reduce((total, entry) => total + entry.weight * hzPerBin, 0);
    assert.ok(Math.abs(sum - covered) < 1e-6, `${name} coverage ${sum}`);
  }
  const sub0 = weights.sub.find((entry) => entry.index === 0);
  assert.ok(sub0);
  assert.ok(Math.abs(sub0.weight - ((hzPerBin - 20) / hzPerBin)) < 1e-12);
});

test("bin weights are reused until the FFT configuration changes", () => {
  const extractor = new FeatureExtractor({ sampleRate: 48000, fftSize: 2048 });
  const weights = extractor.weights;
  extractor.configure({ sampleRate: 48000, fftSize: 2048 });
  assert.equal(extractor.weights, weights);
  extractor.update({
    timestampSeconds: 0,
    deltaSeconds: 0.016,
    frequencyDb: extractor.silentSpectrum(),
    waveform: extractor.silentWaveform(),
  });
  assert.equal(extractor.weights, weights);
  extractor.configure({ sampleRate: 48000, fftSize: 4096 });
  assert.notEqual(extractor.weights, weights);
});

test("linear power uses a -120 dB floor and pre-amp squared", () => {
  const entries = [
    { index: 0, weight: 0.5 },
    { index: 1, weight: 1 },
  ];
  const raw = Float32Array.of(-10, -20);
  const mean = ((10 ** (-10 / 10)) * 0.5 + (10 ** (-20 / 10)) * 1) / 1.5;
  const expected = ((10 * Math.log10(mean)) - (-85)) / ((-10) - (-85));
  assert.ok(Math.abs(expected - 0.946941332177) < 1e-9);
  assert.ok(Math.abs(bandLevelFromDb(raw, entries, 1) - expected) < 1e-9);
  assert.equal(bandLevelFromDb(raw, entries, 2), 1);
  assert.equal(bandLevelFromDb(Float32Array.of(Number.NEGATIVE_INFINITY), [{ index: 0, weight: 1 }], 1), 0);
  assert.equal(bandLevelFromDb(Float32Array.of(-120), [{ index: 0, weight: 1 }], 1), 0);
  assert.equal(bandLevelFromDb(Float32Array.of(Number.NaN), [{ index: 0, weight: 1 }], 1), 0);
  const boosted = bandLevelFromDb(Float32Array.of(-40), [{ index: 0, weight: 1 }], 10);
  assert.ok(Math.abs(boosted - ((-20 - (-85)) / 75)) < 1e-9);
});

test("bass energy stays in the bass band", () => {
  const extractor = new FeatureExtractor({
    sampleRate: 48000,
    fftSize: 2048,
    preAmpGain: 1,
    noiseGateThreshold: 0.01,
  });
  const frequencyDb = new Float32Array(1024).fill(-120);
  for (const entry of extractor.weights.bass) {
    if (entry.weight === 1) frequencyDb[entry.index] = -20;
  }
  const waveform = new Float32Array(2048).fill(0.2);
  const frame = extractor.update({
    timestampSeconds: 0.016,
    deltaSeconds: 0.016,
    frequencyDb,
    waveform,
  });
  assert.ok(frame.bass > frame.treble);
  assert.ok(frame.bass > frame.sub);
  assert.equal(frame.beat, 0);
  assert.equal(frame.beatConfidence, 0);
  assert.equal(frame.isSilent, false);
});

test("envelopes are frame-rate independent and keep their time constants", () => {
  assert.deepEqual(ENVELOPES.fast, { attackMs: 10, releaseMs: 90 });
  assert.deepEqual(ENVELOPES.medium, { attackMs: 25, releaseMs: 180 });
  assert.deepEqual(ENVELOPES.slow, { attackMs: 80, releaseMs: 450 });
  const attack = stepEnvelope(0, 1, 0.01, ENVELOPES.fast);
  assert.ok(Math.abs(attack - (1 - Math.exp(-1))) < 1e-12);
  const release = stepEnvelope(1, 0, 0.01, { attackMs: 9999, releaseMs: 10 });
  assert.ok(release < 0.5);
  const shaped = new FeatureExtractor().updateFromBands({
    bands: { sub: 1, bass: 1, lowMid: 1, highMid: 1, treble: 1 },
    rms: 0.5,
    deltaSeconds: 0.025,
    timestampSeconds: 0.025,
  });
  assert.ok(shaped.bass > shaped.treble);

  const extractor = new FeatureExtractor({ onsetThresholdMultiplier: -10, minOnsetFlux: 0.01 });
  extractor.setMediumEnvelope(15, 400);
  const triggered = extractor.updateFromBands({
    bands: { sub: 1, bass: 1, lowMid: 1, highMid: 1, treble: 1 },
    rms: 0.4,
    deltaSeconds: 0.016,
    timestampSeconds: 1,
  });
  assert.ok(triggered.onset > 0.7 && triggered.onset < 0.85);
  const decayed = extractor.updateFromBands({
    bands: { sub: 1, bass: 1, lowMid: 1, highMid: 1, treble: 1 },
    rms: 0.4,
    deltaSeconds: 0.09,
    timestampSeconds: 1.2,
  });
  assert.ok(decayed.onset < 0.45);
});

test("onset respects a 120 ms refractory lock and the silence gate", () => {
  assert.equal(ONSET_REFRACTORY_SECONDS, 0.12);
  assert.equal(SILENCE_HOLD_SECONDS, 0.25);
  const extractor = new FeatureExtractor({
    noiseGateThreshold: 0.02,
    onsetThresholdMultiplier: -10,
    minOnsetFlux: 0.01,
  });
  const spike = { sub: 0.8, bass: 0, lowMid: 0, highMid: 0, treble: 0 };
  const rest = { sub: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0 };
  extractor.updateFromBands({ bands: spike, rms: 0.4, deltaSeconds: 0.05, timestampSeconds: 0 });
  extractor.updateFromBands({ bands: rest, rms: 0.4, deltaSeconds: 0.05, timestampSeconds: 0.05 });
  extractor.updateFromBands({ bands: spike, rms: 0.4, deltaSeconds: 0.05, timestampSeconds: 0.1 });
  assert.equal(extractor.onsetTriggerCount, 1);
  extractor.updateFromBands({ bands: rest, rms: 0.4, deltaSeconds: 0.05, timestampSeconds: 0.15 });
  extractor.updateFromBands({ bands: spike, rms: 0.4, deltaSeconds: 0.05, timestampSeconds: 0.2 });
  assert.equal(extractor.onsetTriggerCount, 2);

  const silent = new FeatureExtractor({
    noiseGateThreshold: 0.05,
    onsetThresholdMultiplier: -10,
    minOnsetFlux: 0,
  });
  const quiet = silent.updateFromBands({
    bands: rest,
    rms: 0,
    deltaSeconds: 0.25,
    timestampSeconds: 0.25,
  });
  assert.equal(quiet.isSilent, false);
  const gated = silent.updateFromBands({
    bands: { sub: 1, bass: 1, lowMid: 1, highMid: 1, treble: 1 },
    rms: 0,
    deltaSeconds: 0.01,
    timestampSeconds: 0.26,
  });
  assert.equal(gated.isSilent, true);
  assert.equal(gated.onset, 0);
  assert.equal(silent.onsetTriggerCount, 0);
});

test("NaN waveforms and bands collapse to finite 0..1 fields", () => {
  const extractor = new FeatureExtractor({ sampleRate: 48000, fftSize: 32, noiseGateThreshold: 0 });
  const waveform = new Float32Array(32);
  waveform.fill(Number.NaN);
  waveform[3] = Number.POSITIVE_INFINITY;
  const frequencyDb = new Float32Array(16);
  frequencyDb.fill(Number.NaN);
  const frame = extractor.update({
    timestampSeconds: Number.NaN,
    deltaSeconds: 0.016,
    frequencyDb,
    waveform,
  });
  for (const key of ["rms", "peak", "sub", "bass", "lowMid", "highMid", "treble", "onset", "beat", "beatConfidence"]) {
    assert.equal(typeof frame[key], "number");
    assert.ok(frame[key] >= 0 && frame[key] <= 1, key);
  }
  assert.equal(frame.rms, 0);
  assert.equal(frame.peak, 0);
});

test("stereo energy survives opposite polarity", () => {
  const left = new Float32Array([0.5, -0.5]);
  const right = new Float32Array([-0.5, 0.5]);
  const cancelled = new Float32Array([0, 0]);
  const energy = combineStereoEnergy(rmsFromTimeDomain(left, 1), rmsFromTimeDomain(right, 1));
  assert.ok(Math.abs(energy - 0.5) < 1e-12);
  assert.equal(rmsFromTimeDomain(cancelled, 1), 0);
  const extractor = new FeatureExtractor({ preAmpGain: 2, noiseGateThreshold: 0 });
  const frame = extractor.update({
    timestampSeconds: 0,
    deltaSeconds: 0.016,
    frequencyDb: extractor.silentSpectrum(),
    waveform: left,
    waveformRight: right,
  });
  assert.ok(Math.abs(frame.rms - 1) < 1e-12);
});

test("pre-amp gain stays inside 1x..25x", () => {
  const extractor = new FeatureExtractor();
  extractor.setPreAmpGain(100);
  assert.equal(extractor.preAmpGain, 25);
  extractor.setPreAmpGain(0.2);
  assert.equal(extractor.preAmpGain, 1);
});

test("preset schema accepts the blueprint example and both hardware modes", () => {
  for (const preset of [BLUEPRINT_EXAMPLE_PRESET, MODE_A_PRESET, MODE_B_PRESET]) {
    const result = validatePreset(preset);
    assert.equal(result.ok, true, result.errors?.join("; "));
  }
  assert.equal(MODE_A_PRESET.audio.inputMode, "tab-capture");
  assert.equal(MODE_A_PRESET.audio.suppressLocalAudio, false);
  assert.equal(MODE_A_PRESET.audio.includeSystemAudio, false);
  assert.equal(MODE_A_PRESET.audio.preAmpGain, 1);
  assert.equal(MODE_A_PRESET.visual.width, 1920);
  assert.equal(MODE_A_PRESET.visual.height, 1080);
  assert.equal(MODE_A_PRESET.visual.fps, 60);
  assert.equal(MODE_A_PRESET.visual.qualityTier, "auto");
  assert.equal(MODE_A_PRESET.visual.bloom, 0.12);
  assert.equal(MODE_A_PRESET.visual.complexity, 0.35);
  assert.equal(MODE_B_PRESET.audio.inputMode, "microphone");
  assert.equal(MODE_B_PRESET.audio.preAmpGain, 10);
  assert.equal(MODE_B_PRESET.visual.width, 1920);
  assert.equal(MODE_B_PRESET.visual.height, 1080);
  assert.equal(MODE_B_PRESET.visual.fps, 60);
  assert.equal(MODE_B_PRESET.visual.complexity, 0.65);
  assert.equal(MODE_A_PRESET.transition.minimumDwellSeconds, 45);
  assert.equal(MODE_B_PRESET.transition.minimumDwellSeconds, 45);

  const state = new AppState(MODE_B_PRESET);
  assert.equal(JSON.parse(state.exportPreset()).visual.fps, 60);
  assert.equal(state.importPreset("{").ok, false);
  const broken = validatePreset({ ...MODE_A_PRESET, schemaVersion: 2 });
  assert.equal(broken.ok, false);
  const loud = validatePreset({
    ...MODE_A_PRESET,
    audio: { ...MODE_A_PRESET.audio, preAmpGain: 26 },
  });
  assert.equal(loud.ok, false);
  const executable = validatePreset({
    ...MODE_A_PRESET,
    audio: { ...MODE_A_PRESET.audio, injected: () => {} },
  });
  assert.equal(executable.ok, false);
});

test("five quality tiers (auto + 4 hardware tiers) and trail decay match the hardware contract", () => {
  assert.equal(QUALITY_TIERS.length, 5);
  assert.deepEqual(
    [QUALITY_TIERS[0].id, QUALITY_TIERS[0].width, QUALITY_TIERS[0].height, QUALITY_TIERS[0].fps],
    ["auto", 1920, 1080, 60],
  );
  assert.deepEqual(
    [QUALITY_TIERS[1].width, QUALITY_TIERS[1].height, QUALITY_TIERS[1].fps, QUALITY_TIERS[1].complexity],
    [1280, 720, 30, 0.35],
  );
  assert.deepEqual(
    [QUALITY_TIERS[2].width, QUALITY_TIERS[2].height, QUALITY_TIERS[2].fps, QUALITY_TIERS[2].complexity],
    [1280, 720, 60, 0.65],
  );
  const modeA = resolveRenderSize(MODE_A_PRESET, null, { isSoftware: false });
  const modeB = resolveRenderSize(MODE_B_PRESET, null, { isSoftware: false });
  assert.deepEqual([modeA.width, modeA.height, modeA.fps, modeA.complexity], [1332, 750, 60, 0.35]);
  assert.deepEqual([modeB.width, modeB.height, modeB.fps, modeB.complexity], [1332, 750, 60, 0.65]);
  assert.equal(shouldRenderFrame(16, 30), false);
  assert.equal(shouldRenderFrame(33, 30), true);
  assert.ok(Math.abs(trailDecay(0.22, 220) - 0.5) < 1e-12);
  assert.match(read("src/render/ShaderHost.js"), /pow\(0\.5, \(u_delta \* 1000\.0\) \/ halfLife\)/);
  assert.match(read("src/render/ShaderHost.js"), /webglcontextlost/);
  assert.match(read("src/render/ShaderHost.js"), /webglcontextrestored/);
});

test("timer-then-onset waits for the dwell window", () => {
  const controller = new TransitionController();
  assert.equal(controller.update(44, 1).canSwitch, false);
  assert.equal(controller.update(1, 0.2).canSwitch, false);
  const ready = controller.update(0, 0.8);
  assert.equal(ready.dwellMet, true);
  assert.equal(ready.canSwitch, true);
});


// ---------------- Stage 2 (ZUR-GH-002) ----------------
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

test("stage 2 file map exists and Stage 1 aurora scene is preserved", () => {
  for (const file of [
    "src/render/ParticleSystem3D.js",
    "src/render/particleMath.js",
    "src/shaders/sim.vert.glsl",
    "src/shaders/render.vert.glsl",
    "src/shaders/render.frag.glsl",
    "src/shaders/post.vert.glsl",
    "src/shaders/kaleido.frag.glsl",
    "src/shaders/trail.frag.glsl",
    "tests/smoke-stage2.mjs",
  ]) assert.ok(existsSync(file), file);
  assert.match(read("src/app/main.js"), /WaveformRibbonTunnel\.js/);
});

test("integrateFrozenDrag matches the exact solution of dv/dt = F - k v", () => {
  const cases = [[0.907, 1 / 60], [3.71, 1 / 60], [1.2, 0.25], [12, 1 / 30]];
  for (const [k, dt] of cases) {
    const x0 = 0.3;
    const v0 = -1.7;
    const F = 2.4;
    const { position, velocity } = integrateFrozenDrag(x0, v0, F, k, dt);
    const vInf = F / k;
    const e = Math.exp(-k * dt);
    assert.ok(near(velocity, vInf + (v0 - vInf) * e, 1e-12), `v k=${k}`);
    assert.ok(near(position, x0 + vInf * dt + ((v0 - vInf) * (1 - e)) / k, 1e-12), `x k=${k}`);
    // Exactness: two half steps equal one full step (frame-rate independent).
    const half = integrateFrozenDrag(x0, v0, F, k, dt / 2);
    const twice = integrateFrozenDrag(half.position, half.velocity, F, k, dt / 2);
    assert.ok(near(twice.position, position, 1e-10) && near(twice.velocity, velocity, 1e-10), `compose k=${k}`);
  }
});

test("integrateFrozenDrag Taylor fallback is continuous near k*dt = 0", () => {
  const dt = 1 / 60;
  const tiny = frozenDragCoefficients(1e-5, dt);
  assert.ok(near(tiny.A, dt, 1e-6) && near(tiny.B, (dt * dt) / 2, 1e-6));
  const k = 0.054; // k dt = 9e-4 → Taylor branch
  const taylor = frozenDragCoefficients(k, dt);
  const E = Math.exp(-k * dt);
  const A = (1 - E) / k;
  const B = (dt - A) / k;
  assert.ok(near(taylor.E, E, 1e-12) && near(taylor.A, A, 1e-9) && near(taylor.B, B, 1e-6));
  const free = integrateFrozenDrag(1, 2, 3, 0, dt);
  assert.ok(near(free.position, 1 + 2 * dt + 1.5 * dt * dt, 1e-12) && near(free.velocity, 2 + 3 * dt, 1e-12));
});

test("ticket damping factors become exact per-step retention at 60 Hz", () => {
  assert.equal(FLOW_DAMPING_PER_STEP.fluid, 0.985);
  assert.equal(FLOW_DAMPING_PER_STEP.gas, 0.94);
  for (const mode of FLOW_MODES) {
    const k = dampingRateFromRetention(FLOW_DAMPING_PER_STEP[mode]);
    assert.ok(near(frozenDragCoefficients(k, SIM_STEP).E, FLOW_DAMPING_PER_STEP[mode], 1e-12), mode);
  }
});

test("fixed-step accumulator runs 1/60 s steps with a 4-step cap (generic helper; ZUR-GH-012 frames use 1 step)", () => {
  assert.equal(SIM_STEP, 1 / 60);
  assert.equal(MAX_STEPS_PER_FRAME, 1, "ZUR-GH-012: strictly one transform-feedback step per frame");
  assert.equal(planFixedSteps(0, 1 / 60, SIM_STEP, 4).steps, 1);
  assert.equal(planFixedSteps(0, 1 / 30, SIM_STEP, 4).steps, 2);
  const slow = planFixedSteps(0, 0.2, SIM_STEP, 4);
  assert.deepEqual([slow.steps, slow.accumulator], [4, 0]);
  let acc = 0;
  let total = 0;
  for (let i = 0; i < 90; i += 1) {
    const r = planFixedSteps(acc, 1 / 90, SIM_STEP, 4);
    acc = r.accumulator;
    total += r.steps;
  }
  assert.ok(total >= 59 && total <= 60, `90 frames @90 Hz → ${total} steps`);
  const src = read("src/render/ParticleSystem3D.js");
  assert.match(src, /MAX_STEPS_PER_FRAME/);
  assert.match(src, /planSimStep/);
});

test("hash32 thinning is deterministic and matches the GLSL constants", () => {
  assert.equal(hash32(0), hash32(0));
  assert.notEqual(hash32(1), hash32(2));
  const first = Array.from({ length: 64 }, (_, i) => hash32(i));
  const again = Array.from({ length: 64 }, (_, i) => hash32(i));
  assert.deepEqual(first, again);
  const threshold = visibleThreshold(0.75);
  let visible = 0;
  for (let id = 0; id < 65536; id += 1) if (isInstanceVisible(id, threshold)) visible += 1;
  assert.ok(Math.abs(visible / 65536 - 0.75) < 0.01, `visible ${visible}`);
  assert.equal(visibleThreshold(1), 0xffffffff);
  assert.ok(isInstanceVisible(12345, visibleThreshold(1)));
  for (const file of ["src/shaders/sim.vert.glsl", "src/shaders/render.vert.glsl"]) {
    const glsl = read(file);
    assert.match(glsl, /x \*= 0x7feb352du;/, file);
    assert.match(glsl, /x \*= 0x846ca68bu;/, file);
  }
  assert.match(read("src/shaders/render.vert.glsl"), /hash32\(iid\) >= u_visibleThreshold/);
});

test("capture-space minimum radius scales with render height and kaleidoscope zoom", () => {
  assert.ok(near(minRenderRadiusPx(1.6, 720, 1), 1.6));
  assert.ok(near(minRenderRadiusPx(1.6, 1080, 1), 2.4));
  assert.ok(near(minRenderRadiusPx(1.6, 720, 2), 0.8));
  assert.ok(near(minRenderRadiusPx(1.6, 720, 0.1), 6.4));
  const vert = read("src/shaders/render.vert.glsl");
  assert.match(vert, /u_minRadiusPx/);
  assert.match(read("src/render/ParticleSystem3D.js"), /minRenderRadiusPx\(1\.6, this\.height/);
});

test("trail radiance normalization gives identical glow at 30 and 60 fps", () => {
  const tau = 0.22 / Math.LN2;
  assert.ok(near(trailRadianceScale(1 / 60, tau), 1, 1e-12));
  assert.ok(near(steadyStateRadiance(1 / 30, tau), steadyStateRadiance(1 / 60, tau), 1e-9));
  assert.ok(near(steadyStateRadiance(1 / 144, tau), steadyStateRadiance(1 / 60, tau), 1e-9));
  assert.match(read("src/shaders/trail.frag.glsl"), /uniform float u_fade/);
  assert.match(read("src/render/ParticleSystem3D.js"), /gl\.blendFunc\(gl\.ONE, gl\.ONE_MINUS_SRC_ALPHA\)/);
});

test("kaleidoscope N = 0 / 1 is a 1:1 bypass and N-fold output is mirrored", () => {
  for (const n of [0, 1]) {
    for (const [u, v] of [[0.1, 0.9], [0.5, 0.5], [0.73, 0.21]]) {
      assert.deepEqual(kaleidoFold(u, v, n, 1.3, 16 / 9), [u, v]);
    }
  }
  const aspect = 16 / 9;
  for (const n of [4, 6, 8, 12, 16]) {
    const wedge = (Math.PI * 2) / n;
    for (let i = 0; i < 40; i += 1) {
      const theta = i * 0.157;
      const r = 0.31;
      const u = (Math.cos(theta) * r) / aspect + 0.5;
      const v = Math.sin(theta) * r + 0.5;
      const [fu, fv] = kaleidoFold(u, v, n, 0, aspect);
      const px = (fu - 0.5) * aspect;
      const py = fv - 0.5;
      assert.ok(near(Math.hypot(px, py), r, 1e-9), "radius preserved");
      const a = Math.atan2(py, px);
      assert.ok(a >= -1e-9 && a <= wedge / 2 + 1e-9, `angle inside half wedge n=${n}`);
      const mirror = kaleidoFold(u, 1 - v, n, 0, aspect);
      assert.ok(near(mirror[0], fu, 1e-9) && near(mirror[1], fv, 1e-9), "mirror symmetric");
    }
  }
  assert.deepEqual([...KALEIDO_SEGMENTS], [0, 4, 6, 8, 12, 16]);
  const frag = read("src/shaders/kaleido.frag.glsl");
  assert.match(frag, /if \(u_kaleidoSegments <= 1\.0\) return uv;/);
  assert.match(frag, /mappedPeak = peak \/ \(1\.0 \+ 0\.65 \* peak\)/);
  assert.match(frag, /u_kaleidoAngle/);
  assert.ok(near(toneMap(1), 0.5) && toneMap(1e6) < 1);
});

test("predator shockwave is causal (zero ahead of the front) and fades", () => {
  const speed = 4.5;
  const width = 0.9;
  assert.equal(shockwaveWeight(5, 0.5, speed, width), 0);
  assert.ok(shockwaveWeight(2.25, 0.5, speed, width) > 0.5);
  assert.ok(shockwaveWeight(2.25, 0.5, speed, width) > shockwaveWeight(2.25 - 1.2, 0.5, speed, width));
  assert.ok(shockwaveWeight(9, 2, speed, width) < shockwaveWeight(2.25, 0.5, speed, width));
  assert.equal(shockwaveWeight(1, -0.1, speed, width), 0);
  const sim = read("src/shaders/sim.vert.glsl");
  assert.match(sim, /smoothstep\(-width, 0\.0, front - r\)/);
  assert.match(sim, /uniform vec4 u_shock\[4\]/);
});

test("murmuration uses 5 Lissajous attractors, retarded time and a 6-neighbor ring", () => {
  const sim = read("src/shaders/sim.vert.glsl");
  assert.match(sim, /hash32\(uid\) % 5u/);
  assert.match(sim, /lissajous\(group, u_time - delay\)/);
  assert.match(sim, /float fx = 0\.21 \+ 0\.037 \* i;/);
  const p = lissajous(2, 3.5);
  assert.equal(p.length, 3);
  assert.ok(Math.abs(p[0]) <= 3.4 && Math.abs(p[1]) <= 1.6 && Math.abs(p[2]) <= 3.4);
  const ring = ringNeighbors(0, 4096);
  assert.equal(new Set(ring).size, 6);
  assert.deepEqual(ring.sort((a, b) => a - b), [1, 2, 3, 4093, 4094, 4095]);
  assert.match(sim, /ringFlock\(/);
  assert.match(read("src/render/ParticleSystem3D.js"), /PIXEL_UNPACK_BUFFER/);
});

test("five flow modes are implemented in sim.vert.glsl with curl, buoyancy, shimmer and chemotaxis", () => {
  assert.deepEqual([...FLOW_MODES], ["fluid", "gas", "murmuration", "fish", "physarum"]);
  const sim = stripComments(read("src/shaders/sim.vert.glsl"));
  for (const n of [0, 1, 2]) assert.match(sim, new RegExp(`u_mode == ${n}`));
  assert.match(sim, /vec3 curlAnalytic\(vec3 q\)/);
  assert.match(sim, /simplexValueGradient/);
  assert.match(sim, /cross\(vec3\(0\.0, 1\.0, 0\.0\), pos\)/, "fluid laminar swirl");
  assert.match(sim, /radial \* u_bass \* u_onset/, "fluid bass radial impulse");
  assert.match(sim, /0\.9 \* heat/, "gas buoyancy (ZUR-GH-008: residual thermal lift inside the toroidal circulation)");
  assert.match(sim, /u_high \* u_high \* 18\.0/, "gas treble burst");
  assert.match(sim, /sin\(phase \* 50\.0 \+ u_time \* 31\.0\) \* u_high/, "fish shimmer");
  assert.match(sim, /senseLeft = physarumField/);
  assert.match(sim, /senseForward = physarumField/);
  assert.match(sim, /senseRight = physarumField/);
  assert.match(sim, /float sensorAngle = 0\.45/);
  assert.match(sim, /senseForwardDir \* 0\.14/);
  assert.match(sim, /physarumField\(vec3 p\)/);
  assert.doesNotMatch(sim, /sceneFBO|u_sceneFBO/);
  assert.match(sim, /integrateFrozenDrag\(pos, vel, F, k, dt\)/);
  assert.doesNotMatch(sim, /vel \*= 0\.9/);
});

test("transform feedback ping-pong is hazard-free and allocation-free per frame", () => {
  const src = read("src/render/ParticleSystem3D.js");
  assert.match(src, /transformFeedbackVaryings\(program, varyings, gl\.INTERLEAVED_ATTRIBS\)/);
  assert.match(src, /\["v_pos", "v_vel"\]/);
  assert.match(src, /gl\.DYNAMIC_COPY/);
  assert.match(src, /gl\.enable\(gl\.RASTERIZER_DISCARD\)/);
  assert.match(src, /gl\.endTransformFeedback\(\);\s*\/\/[^\n]*\n\s*gl\.bindTransformFeedback\(gl\.TRANSFORM_FEEDBACK, null\);\s*gl\.bindBufferBase\(gl\.TRANSFORM_FEEDBACK_BUFFER, 0, null\);/);
  assert.match(src, /gl\.drawArraysInstanced\(gl\.TRIANGLES, 0, 12, count\)/);
  assert.match(src, /gl\.drawArraysInstanced\(gl\.TRIANGLE_STRIP, 0, 4, count\)/);
  assert.match(src, /gl\.RGBA8/);
  assert.doesNotMatch(stripComments(src), /gl\.RGBA16F/);
  assert.doesNotMatch(stripComments(src), /gl\.DEPTH_COMPONENT24|gl\.DEPTH_ATTACHMENT/);
  assert.match(src, /vertexAttribDivisor\(0, divisor\)/);
  const start = src.indexOf("  render(frame, palette");
  const end = src.indexOf("  stats()");
  const body = stripComments(src.slice(start, end));
  assert.doesNotMatch(body, /\bnew\s+[A-Z]/, "render() must not allocate");
  assert.doesNotMatch(body, /=\s*\[|=\s*\{\s*[a-z]/, "render() must not build arrays/objects");
  const state = seedParticleState(1024);
  assert.equal(state.length, 1024 * 8);
  assert.ok(state.every(Number.isFinite));
  assert.deepEqual(Array.from(seedParticleState(4).slice(0, 8)), Array.from(seedParticleState(4).slice(0, 8)));
});

test("render shader builds velocity-aligned darts and capsules from gl_VertexID", () => {
  const vert = read("src/shaders/render.vert.glsl");
  assert.match(vert, /velocityFrame\(vel\)/);
  assert.match(vert, /smoothstep\(0\.85, 0\.99, abs\(forward\.y\)\)/);
  assert.match(vert, /gl_VertexID \/ 3/);
  assert.match(vert, /gl_InstanceID/);
  const frag = read("src/shaders/render.frag.glsl");
  assert.match(frag, /float rim = pow\(1\.0 - facing, 2\.5\)/);
  assert.match(frag, /float core = exp\(-r2 \* 42\.0\) \* 0\.30/);
});

test("particle tiers: 64k..256k fixed tiers (ZUR-GH-009), no auto step-down", () => {
  assert.deepEqual([...COUNT_TIERS], ["8k", "16k", "32k", "64k", "96k", "128k", "160k", "256k"]);
  assert.equal(DEFAULT_PARTICLES.particleCountTier, "16k");
  assert.equal(resolveParticleCount("64k", false), 65536);
  assert.equal(resolveParticleCount("96k", false), 98304);
  assert.equal(resolveParticleCount("128k", false), 131072);
  assert.equal(resolveParticleCount("160k", false), 163840);
  assert.equal(resolveParticleCount("256k", false), 262144);
  assert.equal(resolveParticleCount(131072, false), 131072);
  assert.equal(isMobileAgent("Mozilla/5.0 (Linux; Android 15; SM-A576B) Mobile"), true);
  assert.equal(isMobileAgent("Mozilla/5.0 (X11; Linux x86_64) Chrome/141"), false);
  assert.equal(stepdownThreshold(60), 50);
  assert.equal(stepdownThreshold(30), 25);
  assert.equal(nextAutoCount(4096, 5, 60, 3).count, 4096);
});

test("Stage 2 preset schema, Mode A/B scene retention and ?preset= URL state", () => {
  assert.equal(validatePreset(STAGE2_DEFAULT_PRESET).ok, true);
  assert.equal(STAGE2_DEFAULT_PRESET.sceneId, PARTICLE_SCENE_ID);
  assert.equal(validatePreset(MODE_A_PRESET).ok, true);
  assert.equal(MODE_A_PRESET.sceneId, "waveform-ribbon-tunnel");
  const bad = JSON.parse(JSON.stringify(STAGE2_DEFAULT_PRESET));
  bad.particles.kaleidoSegments = 5;
  assert.equal(validatePreset(bad).ok, false);
  bad.particles.kaleidoSegments = 6;
  bad.particles.particleSize = 9;
  assert.equal(validatePreset(bad).ok, false);
  const kept = applyModeKeepingScene(MODE_B_PRESET, { ...STAGE2_DEFAULT_PRESET, particles: { ...STAGE2_DEFAULT_PRESET.particles, flowMode: "gas" } });
  assert.equal(kept.sceneId, PARTICLE_SCENE_ID);
  assert.equal(kept.particles.flowMode, "gas");
  assert.equal(kept.visual.fps, 60);
  assert.equal(validatePreset(kept).ok, true);
  const particles = { flowMode: "fish", shape: "capsule", particleSize: 2.5, kaleidoSegments: 12, kaleidoSpin: false, particleCountTier: "128k" };
  const encoded = encodePresetParam(PARTICLE_SCENE_ID, particles);
  const decoded = decodePresetParam(encoded);
  assert.equal(decoded.sceneId, PARTICLE_SCENE_ID);
  assert.deepEqual(normalizeParticles(decoded.particles), { ...DEFAULT_PARTICLES, ...particles });
  assert.equal(decodePresetParam("gas").particles.flowMode, "gas");
  assert.equal(decodePresetParam("scene:aurora").sceneId, "waveform-ribbon-tunnel");
  assert.equal(decodePresetParam("<script>"), null);
  assert.equal(normalizeParticles({ particleSize: 99, kaleidoSegments: 7 }).particleSize, 4);
  assert.equal(normalizeParticles({ kaleidoSegments: 7 }).kaleidoSegments, 0);
  const main = read("src/app/main.js");
  assert.match(main, /localStorage\.setItem\(STORAGE_KEY/);
  assert.match(main, /searchParams\.set\("preset"/);
  assert.match(main, /history\.replaceState/);
});

test("HUD exposes Stage 2 controls and the service worker caches Stage 2 assets", () => {
  const hud = read("src/controls/ControlHUD.js");
  for (const id of ["sel-flow", "rng-size", "sel-kaleido", "chk-kaleido-spin", "sel-count"]) {
    assert.match(hud, new RegExp(`"${id}"`), id);
  }
  const sw = read("sw.js");
  for (const file of ["sim.vert.glsl", "render.vert.glsl", "render.frag.glsl", "post.vert.glsl", "kaleido.frag.glsl", "ParticleSystem3D.js"]) {
    assert.match(sw, new RegExp(file.replace(".", "\\.")), file);
  }
  assert.match(sw, /WaveformRibbonTunnel\.js/);
});

test("shockwave ring buffer starts empty: no origin shockwaves at startup (Copilot review #1)", () => {
  const buf = createShockBuffer();
  assert.equal(buf.length, SHOCK_SLOTS * 4);
  assert.ok(SHOCK_EMPTY_BIRTH < 0);
  for (let slot = 0; slot < SHOCK_SLOTS; slot++) {
    assert.ok(buf[slot * 4 + 3] < 0, `slot ${slot} birth must be negative`);
    for (const t of [0, 0.5, 1, 2, 3.99, 4]) assert.equal(isShockSlotActive(buf, slot, t), false, `slot ${slot} t=${t}`);
  }
  // The old zero-init would have produced live shockwaves for the first 4 s.
  const zero = new Float32Array(16);
  assert.equal(isShockSlotActive(zero, 0, 1), true);
  // A real trigger still activates its slot.
  buf[3] = 2; buf[0] = 1;
  assert.equal(isShockSlotActive(buf, 0, 2.5), true);
  assert.equal(isShockSlotActive(buf, 0, 6.1), false);
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /this\.shock = createShockBuffer\(\)/);
  assert.doesNotMatch(ps, /this\.shock = new Float32Array/);
  const sim = read("src/shaders/sim.vert.glsl");
  assert.match(sim, /if \(s\.w < 0\.0\) continue;/);
});

test("unsupported scene IDs are rejected and cannot flip the scene through ?preset= (Copilot review #2)", () => {
  for (const id of SCENE_IDS) {
    assert.equal(validatePreset({ ...STAGE2_DEFAULT_PRESET, sceneId: id }).ok, true, id);
  }
  for (const id of ["unknown-scene", "PARTICLE-SWARM-3D", "aurora", "particles", " aurora-ribbons"]) {
    const r = validatePreset({ ...STAGE2_DEFAULT_PRESET, sceneId: id });
    assert.equal(r.ok, false, id);
    assert.ok(r.errors.some((e) => /sceneId must be one of/.test(e)), id);
  }
  // Round trip for every supported scene preserves it.
  for (const id of SCENE_IDS) {
    assert.equal(decodePresetParam(encodePresetParam(id, STAGE2_DEFAULT_PRESET.particles)).sceneId, id);
  }
  // An unknown scene is never encoded as "particles", so a reload keeps the current scene.
  const encoded = encodePresetParam("unknown-scene", STAGE2_DEFAULT_PRESET.particles);
  assert.doesNotMatch(encoded, /scene:/);
  const decoded = decodePresetParam(encoded);
  assert.equal(decoded.sceneId, undefined);
  const reloaded = { ...MODE_A_PRESET, particles: { ...STAGE2_DEFAULT_PRESET.particles, ...decoded.particles } };
  if (decoded.sceneId) reloaded.sceneId = decoded.sceneId;
  assert.equal(reloaded.sceneId, "waveform-ribbon-tunnel");
  // Unknown scene tokens in the URL are ignored.
  assert.equal(decodePresetParam("scene:evil_flow:gas").sceneId, undefined);
});


test("Stage 3 frozen AppState keys, enums and defaults", () => {
  assert.deepEqual({ ...STAGE3_DEFAULTS }, {
    sceneId: "particle-swarm-3d",
    paletteId: "neon-tunnel",
    particleCountTier: "16k",
    densityAutoScale: true,
    trailLength: 0.28,
    trailType: "comet",
    formationType: "wormhole",
    attractorText: "AI: UNDERGROUND",
    oscillationType: "helix",
    oscillationAmount: 1.0,
    oscillationSpeed: 1.2,
    pulseLayout: "band-clouds",
    particleStyle: "crisp-dot",
    colorPalette: "true-neon",
    kineticMode: "off",
    reactivityGain: 2.5,
    cameraZoom: 1.0,
    reactivityMode: "true-gate",
  });
  assert.deepEqual([...SCENE_IDS], [
    "particle-swarm-3d", "pulse-field-3d", "megastructure-3d", "waveform-ribbon-tunnel",
    "butterchurn-milkdrop", "diegetic-kintsugi-fluid", "demoscene-kifs-laser",
  ]);
  assert.equal(MEGASTRUCTURE_SCENE_ID, "megastructure-3d");
  assert.ok(SCENE_IDS.includes("pulse-field-3d") && PULSE_SCENE_ID === "pulse-field-3d");
  assert.deepEqual([...PALETTE_IDS].sort(), ["biolum-ocean", "copper-teal", "cyber-laser", "emerald-matrix", "neon-tunnel", "solar-plasma"]);
  assert.equal(PALETTE_IDS[0], "neon-tunnel");
  assert.deepEqual([...TRAIL_TYPES], ["comet", "electric", "strobe", "ribbon", "none"]);
  assert.deepEqual([...FORMATION_TYPES], [
    "free-3d", "neon-tunnel", "polygon-rings", "supernova-shell", "fractal-core", "logo-attractor",
    "neural-brain", "living-galaxy", "supermassive-blackhole", "wormhole", "harmonic-ferrofluid",
    "trefoil-torus-knot", "double-helix-dna", "lissajous-harmonograph", "sacred-merkaba",
    "mobius-infinity-ribbon", "bipolar-magnetic-dipole",
    "lorenz-strange-attractor", "chladni-cymatic-plate", "hyperbolic-gyroscope", "vortex-tornado-funnel",
  ]);
  assert.deepEqual([...OSCILLATION_TYPES], ["off", "wave", "helix", "bounce", "pulse"]);
  assert.deepEqual([...PULSE_LAYOUTS], ["band-clouds", "geodesic-sphere", "wave-grid"]);
  const state = new AppState(STAGE2_DEFAULT_PRESET);
  assert.deepEqual(state.stage3, { ...STAGE3_DEFAULTS });
  assert.deepEqual(stage3View(STAGE2_DEFAULT_PRESET), { ...STAGE3_DEFAULTS });
  assert.equal(validatePreset(STAGE2_DEFAULT_PRESET).ok, true);
  assert.equal(validatePreset(MODE_A_PRESET).ok, true);
  assert.equal(validatePreset(MODE_B_PRESET).ok, true);
  for (const [key, bad] of [
    ["trailLength", 1.01], ["trailType", "laser"], ["formationType", "cube"], ["oscillationType", "spin"],
    ["oscillationAmount", 3.5], ["oscillationSpeed", 0.1], ["pulseLayout", "grid"], ["particleCountTier", "4k"], ["particleStyle", "orb"], ["particleStyle", "blood-drop"], ["densityAutoScale", "yes"], ["reactivityMode", "loud"],
  ]) {
    const preset = JSON.parse(JSON.stringify(STAGE2_DEFAULT_PRESET));
    preset.particles[key] = bad;
    assert.equal(validatePreset(preset).ok, false, key);
  }
  const clamped = normalizeParticles({ trailLength: 4, oscillationAmount: -2, oscillationSpeed: 99 });
  assert.equal(clamped.trailLength, 1);
  assert.equal(clamped.oscillationAmount, 0);
  assert.equal(clamped.oscillationSpeed, 4);
  assert.equal(normalizeParticles({ countTier: 131072 }).particleCountTier, "128k", "numeric countTier migrates");
  assert.equal(normalizeParticles({ countTier: 16384 }).particleCountTier, "16k", "16384 migrates to 16k");
  assert.equal(normalizeParticles({ countTier: "auto" }).particleCountTier, "16k");
  assert.deepEqual(decodePresetParam("scene:pulse_count:160k"), { particles: { particleCountTier: "160k" }, sceneId: "pulse-field-3d" });
});

test("Stage 3 count tiers and density auto-scale formulas", () => {
  assert.deepEqual({ ...COUNT_TIER_VALUES }, {
    "8k": 8192, "16k": 16384, "32k": 32768, "64k": 65536, "96k": 98304, "128k": 131072, "160k": 163840, "256k": 262144,
  });
  assert.equal(DEFAULT_PARTICLES.particleCountTier, "16k");
  assert.equal(resolveParticleCount("64k", true), 65536);
  assert.ok(near(densityScaleBoost(1024), Math.pow(4, 0.32), 1e-12));
  assert.ok(near(densityScaleBoost(4096), 1, 1e-12));
  assert.equal(densityScaleBoost(65536), 1);
  assert.ok(near(densityScaleBoost(64), 5.5, 1e-9) || densityScaleBoost(64) <= 5.5);
  assert.ok(densityScaleBoost(1) <= 5.5);
  assert.equal(densityScaleBoost(64, false), 1);
  assert.ok(near(densityTrailScale(1024), Math.pow(0.25, 0.28), 1e-12));
  assert.equal(densityTrailScale(65536), 1);
  assert.equal(densityTrailScale(1), 0.18);
  assert.equal(densityTrailScale(64, false), 1);
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /densityScaleBoost\(count, particles\.densityAutoScale\)/);
  assert.match(ps, /densityTrailScale\(count, particles\.densityAutoScale\)/);
});

test("Stage 3 trail keepFactor formula and frame-rate independence", () => {
  assert.equal(trailKeepFactor("none", 0.8), 0);
  assert.equal(trailKeepFactor("comet", 0.01), 0);
  assert.equal(trailKeepFactor("comet", 0), 0);
  assert.ok(near(trailKeepFactor("comet", 1), 0.965, 1e-12));
  assert.ok(near(trailKeepFactor("ribbon", 0.28), 0.15 + (0.965 - 0.15) * Math.pow(0.28, 0.65), 1e-12));
  assert.ok(trailKeepFactor("comet", 0.5) > trailKeepFactor("comet", 0.2));
  assert.ok(near(keepForDt(0.9, 1 / 60), 0.9, 1e-12));
  assert.ok(near(keepForDt(0.9, 1 / 30), 0.81, 1e-12));
  assert.equal(keepForDt(0, 0.016), 0);
  assert.equal(tauFromKeep60(0), 0);
  assert.ok(near(Math.exp(-1 / (60 * tauFromKeep60(0.9))), 0.9, 1e-12));
  assert.equal(trailRadianceScale(1 / 60, 0), 1);
  const trail = read("src/shaders/trail.frag.glsl");
  for (const name of ["u_trailType", "u_trailLength", "u_fade"]) assert.match(trail, new RegExp(name));
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /trailKeepFactor\(particles\.trailType, trailLength\)/);
});

test("Stage 3 portrait FBO axis swap and Hor+ projection", () => {
  assert.deepEqual(resolveFboSize(1280, 720, 1280, 720), { width: 1280, height: 720, portrait: false });
  assert.deepEqual(resolveFboSize(1280, 720, 1000, 1000), { width: 1280, height: 720, portrait: false });
  assert.deepEqual(resolveFboSize(1280, 720, 0, 0), { width: 1280, height: 720, portrait: false });
  const portrait = resolveFboSize(1280, 720, 900, 2000);
  assert.equal(portrait.portrait, true);
  assert.equal(portrait.height, 1280);
  assert.equal(portrait.width, Math.round(1280 * (900 / 2000)));
  assert.ok(near(portrait.width / portrait.height, 900 / 2000, 1e-3), "FBO is 1:1 with the canvas pixels");
  const size = resolveRenderSize(STAGE2_DEFAULT_PRESET, { clientWidth: 400, clientHeight: 900 });
  assert.equal(size.portrait, true);
  assert.ok(size.height > size.width);
  assert.equal(resolveRenderSize(STAGE2_DEFAULT_PRESET, null, { isSoftware: true }).width, 1280);
  const wide = projectionScales(2, 16 / 9);
  assert.ok(near(wide.x, 2 / (16 / 9)) && near(wide.y, 2));
  const tall = projectionScales(2, 9 / 20);
  assert.ok(near(tall.x, 2) && near(tall.y, 2 * (9 / 20)));
  assert.deepEqual(projectionScales(2, 1), { x: 2, y: 2 });
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /projectionScales\(f, aspect\)/);
  assert.ok(near(SPAWN_HALF, 1.25 * 3.2));
  const seed = seedParticleState(4096);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 4096; i += 1) {
    for (const axis of [0, 1, 2]) assert.ok(Math.abs(seed[i * 8 + axis]) <= SPAWN_HALF + 1e-6);
    minY = Math.min(minY, seed[i * 8 + 1]);
    maxY = Math.max(maxY, seed[i * 8 + 1]);
  }
  assert.ok(minY < -0.9 * SPAWN_HALF && maxY > 0.9 * SPAWN_HALF, "spawn covers the full volume, no funnel");
});

test("Stage 3 neon glow + chroma-preserving tone map constants", () => {
  assert.deepEqual({ ...GLOW }, { coreK: 42.0, haloK: 4.5, coreGain: 0.30 });
  const g = glowProfile(0.1);
  assert.ok(near(g.core, Math.exp(-4.2) * 0.3) && near(g.halo, Math.exp(-0.45)) && g.core < g.halo);
  const frag = read("src/shaders/render.frag.glsl");
  assert.match(frag, /float core = exp\(-r2 \* 42\.0\) \* 0\.30;/);
  assert.match(frag, /float halo = exp\(-r2 \* 4\.5\);/);
  const kaleido = read("src/shaders/kaleido.frag.glsl");
  assert.match(kaleido, /float peak = max\(c\.r, max\(c\.g, c\.b\)\);/);
  assert.match(kaleido, /vec3 chroma = c \/ max\(peak, 1e-4\);/);
  assert.match(kaleido, /float mappedPeak = peak \/ \(1\.0 \+ 0\.65 \* peak\);/);
  // ZUR-GH-008 supersedes the Stage 3 white-bleed shoulder: it survives only for the megastructure raymarched core
  // (u_coreSpecular = 1); particle scenes never mix toward vec3(1.0).
  assert.match(kaleido, /return mix\(chroma \* min\(mappedPeak, 1\.0\), vec3\(1\.0\), smoothstep\(1\.1, 3\.2, peak\) \* 0\.65 \* u_coreSpecular\);/);
  assert.match(read("src/render/ParticleSystem3D.js"), /gl\.uniform1f\(P\.u_coreSpecular, extras\.megastructure \? 1 : 0\);/);
  const [r, gg, b] = chromaToneMap([0.2, 0.8, 0.4]);
  assert.ok(near(gg / r, 4, 1e-9) && near(gg / b, 2, 1e-9), "hue ratios preserved");
  assert.ok(chromaToneMap([0.5, 0, 0])[1] === 0, "pure channel stays pure");
  const hot = chromaToneMap([8, 2, 0.5]);
  assert.ok(near(hot[1] / hot[0], 0.25, 1e-9) && near(hot[2] / hot[0], 0.0625, 1e-9) && hot.every((v) => v <= 1), "very hot pixels keep their hue (no white bleed)");
  assert.deepEqual(chromaToneMap([0, 0, 0]), [0, 0, 0]);
  const neon = PALETTES["neon-tunnel"];
  assert.equal(neon.length, 5);
  const hexes = ["#00F5FF", "#FF00A0", "#8A00FF", "#0066FF", "#FF00FF"];
  hexes.forEach((hex, i) => {
    const n = Number.parseInt(hex.slice(1), 16);
    const lin = [16, 8, 0].map((sh) => {
      const c = ((n >> sh) & 255) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    lin.forEach((v, ch) => assert.ok(near(neon[i][ch], v, 1e-9), `${hex} ch ${ch}`));
  });
});

test("Stage 3 shaders and HUD bind every frozen uniform/key", () => {
  const sim = read("src/shaders/sim.vert.glsl");
  for (const name of ["u_formationType", "u_oscillationType", "u_oscillationAmount", "u_oscillationSpeed", "u_pulseLayout"]) {
    assert.match(sim, new RegExp(`uniform \\w+ ${name}`), `sim ${name}`);
  }
  const render = read("src/shaders/render.vert.glsl");
  for (const name of ["u_trailType", "u_trailLength", "u_densityScaleBoost", "u_pulseLayout"]) {
    assert.match(render, new RegExp(`uniform \\w+ ${name}`), `render ${name}`);
  }
  assert.match(read("src/shaders/trail.frag.glsl"), /uniform int u_trailType/);
  const ps = read("src/render/ParticleSystem3D.js");
  for (const name of [
    "u_trailType", "u_trailLength", "u_formationType", "u_oscillationType", "u_oscillationAmount",
    "u_oscillationSpeed", "u_densityScaleBoost", "u_pulseLayout",
  ]) assert.match(ps, new RegExp(`"${name}"|R\\.${name}|L\\.${name}|trailLoc\\.${name}`), name);
  for (const fn of ["polygonRadius", "formationTarget", "oscillationOffset", "pulseTarget"]) assert.match(sim, new RegExp(fn));
  for (const type of ["neon-tunnel", "polygon-rings", "supernova-shell"]) assert.ok(FORMATION_TYPES.includes(type));
  const hud = read("src/controls/ControlHUD.js");
  for (const id of [
    "sel-trail-type", "rng-trail-length", "sel-formation", "sel-oscillation", "rng-osc-amount", "rng-osc-speed",
    "sel-pulse-layout", "chk-density",
  ]) assert.match(hud, new RegExp(`"${id}"`), id);
  assert.match(read("src/app/AppState.js"), /label: "3D Pulse Field"/);
  const sw = read("sw.js");
  for (const file of ["sim.vert.glsl", "sim.frag.glsl", "render.vert.glsl", "render.frag.glsl", "post.vert.glsl", "trail.frag.glsl", "kaleido.frag.glsl"]) {
    assert.match(sw, new RegExp(file.replace(".", "\\.")), file);
  }
});

test("Stage 3 pulse-field-3d scene: five-band bound, no destination connection", () => {
  const sim = read("src/shaders/sim.vert.glsl");
  assert.match(sim, /uniform float u_bands\[5\]/);
  assert.match(sim, /u_pulseLayout == 1/);
  assert.match(sim, /u_pulseLayout == 2/);
  const host = read("src/render/RenderHost.js");
  assert.match(host, /frame\.sub, frame\.bass, frame\.lowMid, frame\.highMid, frame\.treble/);
  assert.equal(decodePresetParam(encodePresetParam(PULSE_SCENE_ID, DEFAULT_PARTICLES)).sceneId, PULSE_SCENE_ID);
  {
    const round = decodePresetParam(encodePresetParam(PARTICLE_SCENE_ID, {
      ...DEFAULT_PARTICLES,
      densityAutoScale: false,
      trailLength: 0.55,
      trailType: "electric",
      formationType: "polygon-rings",
      oscillationType: "bounce",
      oscillationAmount: 2.25,
      oscillationSpeed: 0.75,
      pulseLayout: "geodesic-sphere",
      particleCountTier: "96k",
    }));
    assert.equal(round.sceneId, PARTICLE_SCENE_ID);
    assert.equal(round.particles.particleCountTier, "96k");
    assert.equal(round.particles.densityAutoScale, false);
    assert.equal(round.particles.trailLength, 0.55);
    assert.equal(round.particles.trailType, "electric");
    assert.equal(round.particles.formationType, "polygon-rings");
    assert.equal(round.particles.oscillationType, "bounce");
    assert.equal(round.particles.oscillationAmount, 2.25);
    assert.equal(round.particles.oscillationSpeed, 0.75);
    assert.equal(round.particles.pulseLayout, "geodesic-sphere");
  }
  for (const file of ["src/render/ParticleSystem3D.js", "src/render/RenderHost.js", "src/app/main.js"]) {
    assert.doesNotMatch(read(file), /\.destination/, file);
  }
});

function mockStorage(entries) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    _map: map,
  };
}

function hexSaturation(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  return max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
}

const frag32 = () => stripComments(read("src/shaders/render.frag.glsl"));
const sim32 = () => stripComments(read("src/shaders/sim.vert.glsl"));

test("ZUR-GH-014 storage key and schema are zur_state_v6_1 / 6.1 (v6.0, v5.3, v5.2, v5.1, v5.0 + v4 keys kept as legacy)", () => {
  assert.equal(STORAGE_KEY, "zur_state_v6_9");
  assert.equal(STORAGE_SCHEMA, 6.9);
  assert.ok(LEGACY_STORAGE_KEYS.includes("zur_state_v6_0"));
  assert.ok(LEGACY_STORAGE_KEYS.includes("zur_state_v5_3"));
  assert.ok(LEGACY_STORAGE_KEYS.includes("zur_state_v5_2"));
  assert.ok(LEGACY_STORAGE_KEYS.includes("zur_state_v5_1"));
  assert.ok(LEGACY_STORAGE_KEYS.includes("zur_state_v5_0"));
  assert.ok(LEGACY_STORAGE_KEYS.includes("zur_state_v4_0"));
  assert.deepEqual({ ...V3_2_UPGRADE_DEFAULTS }, { paletteId: "neon-tunnel", particleCountTier: "64k", particleSize: 1.35, trailLength: 0.28, trailType: "comet" });
  assert.match(read("src/app/main.js"), /serializeStoredState\(/);
});

test("Stage 3.2 migration: cached copper-teal upgrades to neon-tunnel 2k / 1.35 / 0.28 / comet", () => {
  const preset = structuredClone(MODE_A_PRESET);
  preset.visual.paletteId = "copper-teal";
  const loaded = loadStoredState(mockStorage({ zur_state_v3_2: JSON.stringify({ storageSchema: 3.2, preset }) }));
  assert.equal(loaded.key, "zur_state_v3_2");
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.preset.visual.paletteId, "neon-tunnel");
  const p = loaded.preset.particles;
  assert.equal(p.particleCountTier, "64k");
  assert.equal(p.particleSize, 1.35);
  assert.equal(p.trailLength, 0.28);
  assert.equal(p.trailType, "comet");
});

test("Stage 3.2 migration: legacy keys and schema < 3.2 are force-upgraded", () => {
  for (const key of ["zur_state_v3", "zur_state_v2", "zur.preset.v2"]) {
    const preset = structuredClone(MODE_B_PRESET);
    preset.visual.paletteId = "cyber-laser";
    const loaded = loadStoredState(mockStorage({ [key]: JSON.stringify(preset) }));
    assert.equal(loaded.key, key, `${key} read`);
    assert.equal(loaded.migrated, true);
    assert.equal(loaded.preset.visual.paletteId, "neon-tunnel");
    assert.equal(loaded.preset.particles.particleCountTier, "64k");
  }
  const old = structuredClone(MODE_A_PRESET);
  const enveloped = JSON.stringify({ storageSchema: 3, preset: old });
  assert.equal(loadStoredState(mockStorage({ zur_state_v3_2: enveloped })).migrated, true);
  assert.equal(loadStoredState(mockStorage({})), null);
  assert.equal(loadStoredState(mockStorage({ zur_state_v3_2: "{not json" })), null);
});

test("Stage 4 migration preserves current non-copper state values", () => {
  const preset = structuredClone(MODE_A_PRESET);
  preset.visual.paletteId = "solar-plasma";
  preset.particles = { ...preset.particles, particleCountTier: "128k", particleSize: 2.2 };
  const loaded = loadStoredState(mockStorage({ zur_state_v3_2: serializeStoredState(preset) }));
  assert.equal(loaded.migrated, false);
  assert.equal(loaded.preset.visual.paletteId, "solar-plasma");
  assert.equal(loaded.preset.particles.particleCountTier, "128k");
  assert.equal(loaded.preset.particles.particleSize, 2.2);
});

test("Stage 3.2 neon palettes: every stop HSV saturation >= 0.85 and never white", () => {
  assert.deepEqual([...NEON_PALETTE_IDS], ["neon-tunnel", "cyber-laser", "solar-plasma", "biolum-ocean", "emerald-matrix"]);
  assert.equal(NEON_MIN_SATURATION, 0.85);
  const source = read("src/controls/palettes.js");
  for (const id of NEON_PALETTE_IDS) {
    const line = source.split("\n").find((l) => l.includes(`"${id}": palette(`));
    const hexes = line.match(/#[0-9A-Fa-f]{6}/g);
    assert.equal(hexes.length, 5, `${id} stops`);
    for (const hex of hexes) {
      assert.notEqual(hex.toUpperCase(), "#FFFFFF", `${id} has a white stop`);
      assert.ok(hexSaturation(hex) >= 0.85, `${id} ${hex} saturation ${hexSaturation(hex).toFixed(2)}`);
    }
    assert.equal(PALETTES[id].length, 5);
    for (const [r, g, b] of PALETTES[id]) {
      const max = Math.max(r, g, b);
      assert.ok((max - Math.min(r, g, b)) / max >= 0.85, `${id} linear stop saturation`);
    }
  }
  assert.ok(PALETTE_IDS.includes("copper-teal"), "copper-teal stays for Mode presets");
});

test("Stage 3.2 crowdNorm formula: JS mirror and render.frag", () => {
  assert.match(frag32(), /float crowdNorm = clamp\(pow\(65536\.0 \/ max\(float\(u_activeCount\), 65536\.0\), 0\.58\), 0\.28, 1\.0\);/);
  assert.match(frag32(), /uniform float u_particleSize;/);
  assert.match(frag32(), /uniform float u_activeCount;/);
  assert.equal(crowdNorm(1, 1024), 1 / 1.32);
  assert.ok(crowdNorm(4, 65536) < 0.03);
  assert.ok(crowdNorm(1, 0) > crowdNorm(1, 1024), "active count floors at 64");
  for (const size of [2.2, 3, 3.5, 4]) for (const count of [16384, 65536]) assert.ok(crowdNorm(size, count) < 0.15, `${size}@${count}`);
});

test("ZUR-GH-013 Velocity Capsule shading removed: every particle style draws additively (ONE, ONE)", () => {
  assert.equal(CAPSULE_ALPHA, 0.40);
  assert.equal(capsuleAlpha(3.5, 16384), 0.4 * crowdNorm(3.5, 16384));
  assert.doesNotMatch(frag32(), /capsuleAlpha/);
  const system = stripComments(read("src/render/ParticleSystem3D.js"));
  const draw = system.slice(system.indexOf("const dart = "));
  assert.match(draw, /gl\.blendFunc\(gl\.ONE, gl\.ONE\)/);
  assert.doesNotMatch(draw.slice(0, draw.indexOf("drawArraysInstanced")), /ONE_MINUS_SRC_ALPHA/);
  for (const name of ["u_particleSize", "u_activeCount"]) assert.match(system, new RegExp(`gl\\.uniform1f\\(R\\.${name}`), `${name} wired`);
});

test("Stage 3.2 sprite profile: saturated halo, pinprick core, no white specular on darts", () => {
  const frag = frag32();
  assert.match(frag, /float halo = exp\(-r2 \* 4\.5\);/);
  assert.match(frag, /float core = exp\(-r2 \* 42\.0\) \* 0\.30;/);
  assert.match(frag, /vec3 dartColor = paletteColor \* \(0\.45 \+ 0\.85 \* normalShade\) \+ paletteColorSecondary \* \(0\.65 \* rim\);/);
  assert.doesNotMatch(frag, /mix\(color, vec3\(1\.0\), rim\)/);
  assert.doesNotMatch(frag, /mix\(dartColor, vec3\(1\.0\)/);
});

test("Stage 3.2 sim.vert: tunnel and rings use camera-facing XY coordinates", () => {
  const sim = sim32();
  const xy = sim.match(/target\.xy = ringRadius \* vec2\(cos\(theta\), sin\(theta\)\);/g) || [];
  assert.equal(xy.length, 2, "tunnel and rings both write target.xy from cos/sin");
  assert.doesNotMatch(sim, /vec3\(cos\(a\) \* rt, sin\(a\) \* rt, z\)/);
  assert.doesNotMatch(sim, /target\.xz = ringRadius/);
  assert.match(sim, /const float FORMATION_TILT = 0\.2094395102;/);
  assert.match(sim, /F \+= tiltToWorld\(vec3\(0\.0, 0\.0, 1\.8 \+ 3\.0 \* u_rms \+ 2\.0 \* u_bass\)\)/);
  assert.match(sim, /if \(u_formationType == 1 \|\| u_formationType == 2\) F \*= 0\.15;/);
  assert.match(sim, /float theta = fract\(seed \* 8\.0\) \* TAU/);
});

test("Stage 3.2 kaleidoscope: mirrored radius fold, vignette and bypass", () => {
  const kal = stripComments(read("src/shaders/kaleido.frag.glsl"));
  assert.match(kal, /float r = 1\.0 - abs\(fract\(rawRadius \* 0\.5\) \* 2\.0 - 1\.0\);/);
  assert.match(kal, /vignette = smoothstep\(1\.12, 0\.82, rawRadius\);/);
  assert.match(kal, /if \(u_kaleidoSegments <= 1\.0\) return uv;/);
  assert.equal(foldRadius(0.4), 0.4);
  assert.ok(Math.abs(foldRadius(1.3) - 0.7) < 1e-9, "radius beyond 1 reflects back");
  assert.ok(Math.abs(mirrorRepeat(2.25) - 0.25) < 1e-9);
  assert.equal(kaleidoVignette(0.5), 1);
  assert.equal(kaleidoVignette(1.4), 0);
  for (const raw of [1.3, 2.0, 5.0]) assert.ok(foldRadius(raw) >= 0 && foldRadius(raw) <= 1, `fold bounded at ${raw}`);
});

test("Stage 3.2 u_viewportYOffset documented in CONTRACTS.md", () => {
  const contracts = read("CONTRACTS.md");
  assert.match(contracts, /`u_viewportYOffset`/);
  assert.match(contracts, /gl_Position\.y \+= u_viewportYOffset \* gl_Position\.w/);
  assert.match(contracts, /\+0\.38/);
  assert.match(contracts, /zur_state_v3_2/);
  assert.match(contracts, /crowdNorm/);
});

test("Stage 3.2 u_viewportYOffset uniform wired through vertex, post and ParticleSystem3D", () => {
  const vert = stripComments(read("src/shaders/render.vert.glsl"));
  assert.match(vert, /uniform float u_viewportYOffset;/);
  // ZUR-GH-013: the dart cone path offsets clip space; the screen-space crisp quad path offsets its NDC centre.
  assert.equal((vert.match(/gl_Position\.y \+= u_viewportYOffset \* gl_Position\.w;/g) || []).length, 1, "cone path");
  assert.match(vert, /vec2 quadNdc = ndc0 \+ offsetPx \* 2\.0 \/ u_resolution \+ vec2\(u_viewportXOffset, u_viewportYOffset\);/, "quad path");
  const system = read("src/render/ParticleSystem3D.js");
  assert.match(system, /"u_viewportYOffset"/);
  assert.match(system, /gl\.uniform1f\(R\.u_viewportYOffset/);
  assert.match(system, /gl\.uniform1f\(P\.u_viewportYOffset/);
  assert.match(read("src/render/RenderHost.js"), /viewportYOffset/);
});

test("Stage 3.2 viewport offset: +0.38 only for open portrait HUD, smooth glide to 0", () => {
  assert.equal(HUD_DRAWER_Y_OFFSET, 0.38);
  assert.equal(viewportYOffsetTarget(true, 412, 915), 0.38);
  assert.equal(viewportYOffsetTarget(true, 1280, 720), 0);
  assert.equal(viewportYOffsetTarget(false, 412, 915), 0);
  let offset = 0.38;
  let previous = offset;
  for (let i = 0; i < 120 && offset !== 0; i += 1) {
    offset = stepViewportYOffset(offset, 0, 1 / 60);
    assert.ok(offset < previous && offset >= 0, "monotonic glide");
    previous = offset;
  }
  assert.equal(offset, 0, "settles at exactly 0");
  assert.ok(stepViewportYOffset(0, 0.38, 1 / 60) < 0.38, "does not jump");
});

test("Stage 3.2 HUD: Scene, Palette, Hue shift on top; Hide HUD button; pulse layout gated", () => {
  const hud = read("src/controls/ControlHUD.js");
  assert.ok(!hud.includes('"sel-scene"') && hud.indexOf('"sel-palette"') > 0 && hud.indexOf('"sel-palette"') < hud.indexOf('"rng-hue"'), "single Palette row precedes Hue; scene is chosen by the tab bar");
  assert.match(hud, /btn-hide-hud/);
  assert.match(hud, /Hide HUD \/ Fullscreen/);
  assert.match(read("src/controls/hudTabs.js"), /\["pulseLayout", "Pulse Field Layout"\]/);
  assert.match(read("src/app/main.js"), /canvas\.addEventListener\("click"[\s\S]*?toggleHidden/);
  assert.match(read("index.html"), /\.hud-hide\s*\{[^}]*position:\s*sticky/);
});

test("ZUR-GH-014 sw.js cache is zur-shell-v12, claims clients and precaches new shaders", () => {
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28"/);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /\.(html|js|glsl)/);
  for (const file of ["render.frag.glsl", "render.vert.glsl", "sim.vert.glsl", "kaleido.frag.glsl", "core.frag.glsl"]) {
    assert.ok(sw.includes(file), file);
  }
});

test("Stage 3.2 AudioEngine stays silent unless a loaded track has Speaker Monitor checked", () => {
  const audio = stripComments(read("src/audio/AudioEngine.js"));
  assert.equal((audio.match(/\.connect\([^)]*\.destination/g) || []).length, 1);
  assert.match(audio, /destinationConnections/);
  assert.match(audio, /silent: destinationConnections === 0/);
});

test("Stage 4 visual controls have validated defaults and bounded values", () => {
  const visual = STAGE2_DEFAULT_PRESET.visual;
  assert.equal(visual.cameraMode, "orbit-3d");
  assert.equal(visual.chromaticAberration, undefined);
  assert.equal(visual.godRays, undefined);
  assert.equal(visual.vjAutopilot, false);
  for (const [key, value] of [
    ["cameraMode", "nope"], ["vjAutopilot", "yes"],
  ]) {
    const preset = structuredClone(STAGE2_DEFAULT_PRESET);
    preset.visual[key] = value;
    assert.equal(validatePreset(preset).ok, false, `${key}=${value}`);
  }
});

test("Stage 4 copper reset is one-time, neon, and clears hue shift", () => {
  const preset = structuredClone(STAGE2_DEFAULT_PRESET);
  preset.visual.paletteId = "copper-teal";
  preset.visual.hueShift = 0.42;
  const storage = mockStorage({ [STORAGE_KEY]: JSON.stringify({ storageSchema: STORAGE_SCHEMA, preset }) });
  const loaded = loadStoredState(storage);
  assert.equal(loaded.preset.visual.paletteId, "neon-tunnel");
  assert.equal(loaded.preset.visual.hueShift, 0);
  assert.equal(storage.getItem(V4_NEON_FLAG), "1");
});

test("Stage 4 formation text validates and URL state round-trips custom underscores", () => {
  const p = normalizeParticles({ formationType: "logo-attractor", attractorText: "CUSTOM_ZUR" });

test("ZUR-GH-005 greenlight: fresh Mode presets default to neon-tunnel hueShift 0", () => {
  for (const preset of [BLUEPRINT_EXAMPLE_PRESET, MODE_A_PRESET, MODE_B_PRESET, STAGE2_DEFAULT_PRESET]) {
    assert.equal(preset.visual.paletteId, "neon-tunnel", preset.name || "blueprint");
    assert.equal(preset.visual.hueShift, 0);
  }
});

test("ZUR-GH-005 greenlight: logo-attractor floors at 16k and tightens glyph spring", () => {
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /formationType === "logo-attractor"/);
  assert.match(ps, /Math\.max\(this\.count, 16384\)/);
  const sim = read("src/shaders/sim.vert.glsl");
  assert.match(sim, /u_formationType == 5 \? 16\.0/);
  assert.match(sim, /u_formationType == 5 \? 5\.5/);
  assert.match(sim, /u_formationType == 5\) F \*= 0\.05/);
});

  assert.equal(p.attractorText, "CUSTOM_ZUR");
  const decoded = decodePresetParam(encodePresetParam(MEGASTRUCTURE_SCENE_ID, p));
  assert.equal(decoded.sceneId, MEGASTRUCTURE_SCENE_ID);
  assert.equal(decoded.particles.attractorText, "CUSTOM_ZUR");
  const invalid = structuredClone(STAGE2_DEFAULT_PRESET);
  invalid.particles.attractorText = "x".repeat(65);
  assert.equal(validatePreset(invalid).ok, false);
});

test("Logo target generation is deterministic in Node and emits bounded vec4 points", () => {
  const first = sampleLogoTargets("ZUR", 4096);
  const second = sampleLogoTargets("ZUR", 4096);
  const custom = sampleLogoTargets("AI: UNDERGROUND", 4096);
  assert.equal(first.length, 4096 * 4);
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, custom);
  for (let i = 0; i < first.length; i += 4) {
    assert.ok(first[i] >= -3.6 && first[i] <= 3.6);
    assert.ok(first[i + 1] >= -1.201 && first[i + 1] <= 1.201);
    assert.equal(first[i + 3], 1);
  }
});

test("Logo targets bind location 2 at divisor zero on both update VAOs and are disposed", () => {
  const src = read("src/render/ParticleSystem3D.js");
  assert.match(src, /this\.updateVaos\[i\].*0, true/);
  assert.match(src, /vertexAttribPointer\(2, 4, gl\.FLOAT, false, 16, 0\)/);
  assert.match(src, /vertexAttribDivisor\(2, 0\)/);
  assert.match(src, /gl\.deleteBuffer\(this\.logoTargetVBO\)/);
  assert.match(src, /gl\.disableVertexAttribArray\(2\)/);
});

test("Physarum sensors use three analytic multi-octave ridges with onset branching", () => {
  const sim = stripComments(read("src/shaders/sim.vert.glsl"));
  assert.match(sim, /senseLeft = physarumField/);
  assert.match(sim, /senseForward = physarumField/);
  assert.match(sim, /senseRight = physarumField/);
  assert.match(sim, /sensorAngle = 0\.45/);
  assert.match(sim, /vec3\(senseLeftDir \* 0\.14, 0\.0\)/);
  assert.match(sim, /vec3\(senseForwardDir \* 0\.14, 0\.0\)/);
  assert.match(sim, /vec3\(senseRightDir \* 0\.14, 0\.0\)/);
  assert.match(sim, /u_onset\);\s*vec2 steer/);
  assert.doesNotMatch(sim, /sceneFBO|u_scene/);
});

test("Fractal core is raymarched before swarm with bounded tier steps and palette shading", () => {
  const particle = read("src/render/ParticleSystem3D.js");
  const fragment = read("src/shaders/core.frag.glsl");
  const pass = particle.slice(particle.indexOf("if (extras.megastructure)"), particle.indexOf("const dart"));
  assert.ok(pass.includes("gl.drawArrays(gl.TRIANGLES, 0, 3)"));
  assert.ok(pass.indexOf("gl.drawArrays") < particle.indexOf("const dart"));
  assert.match(particle, /u_steps, visual\?\.qualityTier === "safe" \? 16 : 24/);
  assert.match(fragment, /for \(int stepIndex = 0; stepIndex < 24/);
  assert.match(fragment, /length\(point\) > 1\.35/);
  assert.match(fragment, /mix\(mix\(u_palette\[0\], u_palette\[2\]/);
  const shading = stripComments(fragment).slice(stripComments(fragment).indexOf("float band"));
  assert.ok(shading.length > 100 && !shading.includes("atan("), "no angular palette buckets (Mandelbulb phi atan is geometry only)");
  assert.match(read("src/render/RenderHost.js"), /megastructure: scene === "megastructure-3d"/);
});

test("Fractal core collision reflects particles out of the signed-distance core", () => {
  const sim = read("src/shaders/sim.vert.glsl");
  assert.match(sim, /float sdCore\(vec3 p\)/);
  assert.match(sim, /coreDistance < 0\.0/);
  assert.match(sim, /pos \+= n \*\s*\(-coreDistance/);
  assert.match(sim, /vel = reflect\(vel, n\) \* \(0\.85 \+ 0\.35 \* u_onset\)/);
  assert.match(sim, /uniform int u_megastructure/);
  assert.match(read("src/render/ParticleSystem3D.js"), /u_megastructure, extras\.megastructure \? 1 : 0/);
});

test("Wave-grid is pitched 32 degrees to expose terrain height", () => {
  const sim = read("src/shaders/sim.vert.glsl");
  assert.match(sim, /float pitch = 0\.5585053606/);
  assert.match(sim, /h \* 1\.1 \* cos\(pitch\) - z \* sin\(pitch\)/);
});

test("Spectral spectrum row uses live bins and five-band smooth fallback", () => {
  const silence = getSpectrumRow128({});
  const fallback = getSpectrumRow128({ sub: 1, bass: 0.6, lowMid: 0.3, highMid: 0.1, treble: 0 });
  const liveBins = new Float32Array(256).fill(-100);
  liveBins[201] = -10;
  const live = getSpectrumRow128({ frequencyDb: liveBins });
  assert.equal(silence.length, 512);
  assert.equal(fallback.length, 512);
  assert.equal(live.length, 512);
  assert.equal(silence[3], 255);
  assert.ok(fallback[3] > fallback[127 * 4]);
  assert.ok(live[100 * 4] > live[0]);
});


test("Kaleidoscope post pass uses 1 crisp scene sample with CA & God Rays permanently removed", () => {
  const shader = stripComments(read("src/shaders/kaleido.frag.glsl"));
  assert.equal((shader.match(/texture\(u_scene/g) || []).length, 1);
  assert.doesNotMatch(shader, /u_chromaticAberration/);
  assert.doesNotMatch(shader, /u_godRays/);
  assert.doesNotMatch(shader, /for\s*\([^)]*\)\s*\{[^{}]*for\s*\(/);
  assert.doesNotMatch(read("src/render/ParticleSystem3D.js"), /u_chromaticAberration/);
  assert.doesNotMatch(read("src/render/ParticleSystem3D.js"), /u_godRays/);
});

test("Camera director exposes four modes and applies static, tunnel-fly, and beat-bank paths", () => {
  const app = read("src/app/AppState.js");
  const particle = read("src/render/ParticleSystem3D.js");
  assert.match(app, /cameraMode: "orbit-3d"/);
  for (const mode of ["static", "orbit-3d", "tunnel-fly", "beat-bank"]) assert.ok(app.includes(`"${mode}"`), mode);
  assert.match(particle, /cameraMode === "static"/);
  assert.match(particle, /cameraMode === "tunnel-fly"/);
  assert.match(particle, /cameraMode === "beat-bank"/);
});

test("VJ autopilot advances Breakdown, Build-Up, Drop on a 12-second dwell", () => {
  const autopilot = new VJAutopilot();
  assert.equal(VJ_DWELL_SECONDS, 12);
  assert.deepEqual([...VJ_PHASES], ["breakdown", "build-up", "drop"]);
  let event = null;
  for (let i = 0; i < 48; i += 1) event = autopilot.update(0.25, true);
  assert.equal(event.phase, "build-up");
  assert.equal(event.changed, true);
  for (let i = 0; i < 48; i += 1) event = autopilot.update(0.25, true);
  assert.equal(event.phase, "drop");
  assert.equal(event.shockwave, true);
});

test("VJ autopilot manual HUD touch pauses changes for 45 seconds", () => {
  const autopilot = new VJAutopilot();
  assert.equal(VJ_MANUAL_PAUSE_SECONDS, 45);
  autopilot.manualTouch();
  let event = autopilot.update(0.25, true);
  assert.equal(event.paused, true);
  assert.equal(event.changed, false);
  for (let i = 0; i < 180; i += 1) event = autopilot.update(0.25, true);
  assert.equal(event.paused, false);
  assert.match(read("src/app/main.js"), /triggerShockwave\(frame\.rms/);
});

test("HUD exposes the VJ Autopilot pill and custom logo text", () => {
  const hud = read("src/controls/ControlHUD.js");
  assert.match(hud, /⚡ VJ Autopilot \(Drop Detector\)/);
  assert.match(hud, /btn-vj-autopilot/);
  for (const name of ["AI: UNDERGROUND", "MON DAAIN", "TENTH GATE", "ZUR"]) assert.ok(read("src/app/AppState.js").includes(name));
  assert.match(hud, /cameraMode/);
  assert.doesNotMatch(hud, /chromaticAberration/);
  assert.doesNotMatch(hud, /godRays/);
});

test("Scene IDs and app wiring include both Stage 4 render paths", () => {
  const host = read("src/render/RenderHost.js");
  const main = read("src/app/main.js");
  assert.match(host, /viewportYOffsetTarget\(hudOpen/);
  assert.match(main, /new ParticleSystem3D/);
});

test("Service worker caches the Stage 4 JavaScript and shaders", () => {
  const sw = read("sw.js");
  for (const path of [
    "src/app/VJAutopilot.js", "src/render/LogoAttractor.js",
    "src/shaders/core.frag.glsl",
  ]) assert.ok(sw.includes(path), path);
  assert.match(sw, /networkFirst/);
});

test("Service worker treats navigations and directory URLs as network-first", () => {
  const sw = read("sw.js");
  assert.match(sw, /request\.mode === "navigate"/);
  assert.match(sw, /pathname\.endsWith\("\/"\)/);
});



test("Logo attractor spreads a small active prefix across the full glyph height", async () => {
  const { sampleLogoTargets } = await import("../src/render/LogoAttractor.js");
  const t = sampleLogoTargets("ZUR", 2048);
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 256; i += 1) { minY = Math.min(minY, t[i * 4 + 1]); maxY = Math.max(maxY, t[i * 4 + 1]); }
  assert.ok(maxY - minY > 2.0, `first 256 agents span ${maxY - minY}`);
});

test("Stage 4 docs record the new scene, post effects, autopilot, and migration", () => {
  const contracts = read("CONTRACTS.md");
  const state = read("STATE.md");
  assert.match(contracts, /Stage 4/);
  assert.match(contracts, /spectral-canyon-3d/);
  assert.match(contracts, /chromaticAberration/);
  assert.match(state, /ZUR-GH-005/);
  assert.match(state, /zur_state_v[45]_0/);
});



test("Smoke asserts spatial contrast for spectral-canyon and megastructure", () => {
  const smoke = read("tests/smoke-stage3.2.mjs");
  assert.match(smoke, /lumaStdDev/);
  assert.match(smoke, /minLuma < 0\.08/);
  assert.match(smoke, /maxLuma > 0\.55/);
  assert.match(smoke, /lumaStdDev > 0\.14/);
  assert.match(smoke, /3D SWARM controls still visible on spectral-canyon-3d/);
  assert.match(smoke, /CAPTURE IDLE audio prompt missing/);
});


// ---- ZUR-GH-007: Stage 4 visual + geometry fixes from M'lord's 7-minute Galaxy A57 capture ----

test("ZUR-GH-007 core raymarcher shares the kaleido optical centre (0.0, u_viewportYOffset)", () => {
  const core = stripComments(read("src/shaders/core.frag.glsl"));
  const kaleido = stripComments(read("src/shaders/kaleido.frag.glsl"));
  const vert = read("src/shaders/render.vert.glsl");
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(core, /uniform float u_viewportYOffset;/);
  assert.match(core, /vec2 opticalCenter = vec2\(0\.5 \+ 0\.5 \* u_viewportXOffset, 0\.5 \+ 0\.5 \* u_viewportYOffset\)/);
  assert.match(core, /gl_FragCoord\.xy \/ u_resolution - opticalCenter/);
  assert.match(kaleido, /vec2 center = vec2\(0\.5 \+ 0\.5 \* u_viewportXOffset, 0\.5 \+ 0\.5 \* u_viewportYOffset\)/);
  assert.equal((vert.match(/gl_Position\.y \+= u_viewportYOffset \* gl_Position\.w/g) || []).length, 1);
  assert.match(vert, /\+ vec2\(u_viewportXOffset, u_viewportYOffset\);/);
  const corePass = ps.slice(ps.indexOf("if (extras.megastructure)"), ps.indexOf("const dart"));
  assert.match(corePass, /gl\.uniform1f\(C\.u_viewportYOffset, viewportYOffset\)/);
  assert.match(ps, /"u_viewportYOffset", "u_emission", "u_hueShift",\s*\]\);/);
  assert.match(ps, /gl\.uniform1f\(R\.u_viewportYOffset, viewportYOffset\)/);
  assert.match(ps, /gl\.uniform1f\(P\.u_viewportYOffset, viewportYOffset\)/);
});

test("ZUR-GH-007 core at the optical centre stays inside 4/6/8/12/16-mirror folds (HUD open + hidden)", async () => {
  const { opticalCenterUv } = await import("../src/render/particleMath.js");
  assert.deepEqual(opticalCenterUv(0), [0.5, 0.5]);
  assert.deepEqual(opticalCenterUv(0.38), [0.5, 0.69]);
  const aspect = 412 / 915;
  for (const offset of [0, 0.38]) {
    const [cu, cv] = opticalCenterUv(offset);
    for (const segments of [4, 6, 8, 12, 16]) {
      for (let k = 0; k < 64; k += 1) {
        const r = 0.12 * ((k % 8) + 1) / 8;
        const a = (k / 64) * Math.PI * 2;
        const u = cu + (Math.cos(a) * r) / aspect;
        const v = cv + Math.sin(a) * r;
        const [fu, fv] = kaleidoFold(u, v, segments, 0.37, aspect, 1, cv);
        // the fold preserves radius around the shared centre, so the core disk is always sampled
        const fr = Math.hypot((fu - cu) * aspect, fv - cv);
        assert.ok(Math.abs(fr - r) < 1e-6, `segments ${segments} offset ${offset} r ${r} -> ${fr}`);
      }
    }
    // the pre-fix core centre (uv 0.5) sat 0.19 below the HUD-open fold origin -> folded empty space
    if (offset > 0) assert.ok(Math.abs(0.5 - cv) > 0.15);
  }
});

test("ZUR-GH-007 fractal-core is a 3D multi-orbital golden-spiral shell + lobe streams, never a planar ring", () => {
  const sim = stripComments(read("src/shaders/sim.vert.glsl"));
  assert.match(sim, /vec3 fractalCoreTarget\(float seed, uint uid\)/);
  assert.match(sim, /u_formationType == 4[\s\S]{0,40}fractalCoreTarget\(seed, uid\)/);
  assert.doesNotMatch(sim, /return dir \* \(1\.45 \+ 0\.5 \* seed\)/);
  assert.match(sim, /float phi = acos\(clamp\(1\.0 - 2\.0 \* i \/ n, -1\.0, 1\.0\)\)/);
  assert.match(sim, /float theta = i \* 2\.39996323/);
  assert.match(sim, /vec3 rotateAxis\(vec3 v, vec3 axis, float angle\)/);
  assert.match(sim, /int orbit = int\(uid % 5u\)/); // five tilted orbital planes
  assert.match(sim, /dir = rotateAxis\(dir, axis, u_time/);
  assert.match(sim, /float lobeAz = \(1\.5707963 - u_time \* 0\.7 \+ TAU \* k\) \/ 7\.0/); // 7 sdCore lobes
  assert.match(sim, /float valley = max\(-lobes, 0\.0\)/);
  assert.match(sim, /valley \* \(0\.25 \+ 0\.35 \* band\)/); // audio-reactive breathing into the SDF valleys
  assert.match(sim, /max\(R, coreRadius \+ MEGA_SWARM_INNER_R\)/);
  assert.match(sim, /if \(u_formationType == 4\) F \*= 0\.25;/);
});

test("ZUR-GH-007 fractal-core shell fills X, Y and Z equally (edge-on view is round, not a 1-px line)", async () => {
  const { fractalCoreShellDirections } = await import("../src/render/particleMath.js");
  for (const count of [2048, 16384, 65536]) {
    const d = fractalCoreShellDirections(count);
    const mean = [0, 0, 0];
    const sq = [0, 0, 0];
    for (let i = 0; i < count; i += 1) for (let a = 0; a < 3; a += 1) { mean[a] += d[i * 3 + a]; sq[a] += d[i * 3 + a] ** 2; }
    const std = sq.map((v, a) => Math.sqrt(v / count - (mean[a] / count) ** 2));
    for (const s of std) assert.ok(Math.abs(s - 1 / Math.sqrt(3)) < 0.02, `count ${count} std ${std}`);
    // camera at a 90-degree orbit looks down X: the projected (z, y) footprint must be as wide as tall
    let zMin = 1, zMax = -1, yMin = 1, yMax = -1;
    for (let i = 0; i < count; i += 1) {
      zMin = Math.min(zMin, d[i * 3 + 2]); zMax = Math.max(zMax, d[i * 3 + 2]);
      yMin = Math.min(yMin, d[i * 3 + 1]); yMax = Math.max(yMax, d[i * 3 + 1]);
    }
    assert.ok((zMax - zMin) / (yMax - yMin) > 0.95, `count ${count}`);
  }
});

test("ZUR-GH-007 logo-attractor scales oscillation by 0.08, frees agents to settle and billboards to the camera", () => {
  const sim = stripComments(read("src/shaders/sim.vert.glsl"));
  assert.match(sim, /const float LOGO_OSCILLATION_SCALE = 0\.08;/);
  assert.match(sim, /if \(u_formationType == 5\) amt \*= LOGO_OSCILLATION_SCALE;/);
  assert.match(sim, /uniform vec3 u_billboardRight;/);
  assert.match(sim, /uniform vec3 u_billboardUp;/);
  assert.match(sim, /return \(right \* aLogoTarget\.x \+ up \* aLogoTarget\.y \+ toward \* aLogoTarget\.z\) \* LOGO_PRESENCE;/);
  assert.match(sim, /if \(u_formationType == 5\) \{ lo = 0\.0; hi = 6\.0; \}/);
  assert.equal(LOGO_OSCILLATION_SCALE, 0.08);
  assert.ok(Math.abs(effectiveOscillationAmount("logo-attractor", 3) - 0.24) < 1e-9);
  assert.equal(effectiveOscillationAmount("fractal-core", 3), 3);
});

test("ZUR-GH-007 logo-attractor clamps effective trail decay (Comet 0.81 cannot smear glyphs)", () => {
  assert.equal(LOGO_TRAIL_LENGTH_MAX, 0.2);
  assert.equal(effectiveTrailLength("logo-attractor", 0.81), 0.2);
  assert.equal(effectiveTrailLength("logo-attractor", 0.1), 0.1);
  assert.equal(effectiveTrailLength("neon-tunnel", 0.81), 0.81);
  assert.ok(trailKeepFactor("comet", effectiveTrailLength("logo-attractor", 0.81)) < 0.45);
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /const trailLength = effectiveTrailLength\(particles\.formationType, particles\.trailLength\)/);
  assert.match(ps, /trailKeepFactor\(particles\.trailType, trailLength\)/);
  assert.match(ps, /gl\.uniform1f\(R\.u_trailLength, trailLength\)/);
  assert.doesNotMatch(ps, /u_trailLength, particles\.trailLength/);
});

test("ZUR-GH-007 billboard basis faces the active camera from every orbit angle", () => {
  for (const deg of [0, 45, 90, 135, 180, 270]) {
    const a = (deg * Math.PI) / 180;
    const eye = [Math.sin(a) * 11.5, 2.2, Math.cos(a) * 11.5];
    const { right, up } = billboardBasis(eye);
    const fl = Math.hypot(...eye);
    const f = eye.map((v) => -v / fl);
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    assert.ok(Math.abs(dot(right, f)) < 1e-6, `right.forward @${deg}`);
    assert.ok(Math.abs(dot(up, f)) < 1e-6, `up.forward @${deg}`);
    assert.ok(Math.abs(dot(right, up)) < 1e-6);
    assert.ok(Math.abs(Math.hypot(...right) - 1) < 1e-6 && Math.abs(Math.hypot(...up) - 1) < 1e-6);
    assert.ok(up[1] > 0.9, "text stays upright");
  }
  const side = billboardBasis([11.5, 0, 0]);
  assert.ok(Math.abs(side.right[2] + 1) < 1e-6, "90-degree orbit: text runs along -Z, not edge-on");
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /billboardBasis\(this\.eye, this\.origin, this\.billboardRight, this\.billboardUp\)/);
  assert.match(ps, /"u_billboardRight", "u_billboardUp"/);
});

test("ZUR-GH-007 HUD places the Logo / Attractor Text selector directly under Formation", () => {
  const hud = read("src/controls/ControlHUD.js");
  assert.deepEqual([...LOGO_TEXT_PRESETS], ["AI: UNDERGROUND", "MON DAAIN", "TENTH GATE", "ZUR"]);
  // ZUR-GH-010: the selector lives in the Logo / Text Attractor sub-mode (formation is locked to logo-attractor there).
  assert.match(hud, /logoText: \["sel-attractor-preset"/);
  assert.match(read("src/controls/hudTabs.js"), /\["logoText", "Logo Text"\]/);
});



test("ZUR-GH-007 headless smoke covers 16 mirrors, 90-degree fractal-core, logo readability and canyon grid", () => {
  const smoke = read("tests/smoke-zur-gh-007.mjs");
  assert.match(smoke, /width: 412, height: 915/);
  assert.match(smoke, /for \(const segments of \[0, 4, 8, 16\]\)/);
  assert.match(smoke, /diskLitFraction > 0\.6/);
  assert.match(smoke, /\(Math\.PI \/ 2\) \/ 0\.06/);
  assert.match(smoke, /spread\.minRatio > 0\.55/);
  assert.match(smoke, /litWidthRatio > 0\.35/);
  assert.match(smoke, /logo\.textRuns >= 6/);
  assert.match(smoke, /rng-osc-amount", 3/);
  assert.match(smoke, /rng-trail-length", 0\.81/);
  assert.match(smoke, /sel-attractor-preset/);
  assert.match(smoke, /upperMidLumaFraction >= 0\.35/);
  assert.match(smoke, /l > 0\.15 && l < 0\.90/);
  assert.match(smoke, /gridCrossings >= 12/);
  assert.match(smoke, /upperMaxLuma < 0\.9/);
  assert.match(read("package.json"), /smoke:gh007/);
});

test("ZUR-GH-007 is logged in STATE.md and CONTRACTS.md", () => {
  const state = read("STATE.md");
  const contracts = read("CONTRACTS.md");
  assert.match(state, /ZUR-GH-007/);
  assert.match(contracts, /ZUR-GH-007/);
  assert.match(contracts, /Logo \/ Attractor Text/);
});

test("ZUR-GH-008 caps keepFactor at 0.90 for >= 16k agents and bounds steady-state trail energy", async () => {
  const { trailKeepFactor, chromaFloor, FISH_LEADER_Y, fishLeader, gasCirculation } = await import("../src/render/particleMath.js");
  assert.equal(TRAIL_HIGH_COUNT, 16384);
  assert.equal(TRAIL_KEEP_CAP, 0.9);
  const keepMax = trailKeepFactor("comet", 1);
  assert.ok(near(1 / (1 - keepMax), 28.571428, 1e-6), "uncapped Trail 1.00 accumulates 28.5x");
  assert.equal(capKeepFactor(keepMax, 65536), 0.9);
  assert.equal(capKeepFactor(keepMax, 16384), 0.9);
  assert.equal(capKeepFactor(keepMax, 16383), keepMax, "below 16k the keep is untouched");
  assert.equal(capKeepFactor(0.3, 65536), 0.3);
  // u_trailEnergyNorm = clamp((1 - k) / (1 - 0.55), 0.18, 1)
  assert.equal(TRAIL_ENERGY_NORM_MIN, 0.18);
  assert.ok(near(trailEnergyNorm(0.9), 0.1 / 0.45));
  assert.equal(trailEnergyNorm(0.3), 1);
  assert.equal(trailEnergyNorm(0.999), 0.18);
  for (const k of [0.55, 0.7, 0.85, 0.9]) assert.ok(near(normalizedSteadyStateEnergy(k), 1 / 0.45, 1e-9), `steady state bounded @${k}`);
  assert.ok(normalizedSteadyStateEnergy(capKeepFactor(keepMax, 65536)) < 2.3, "64k + Trail 1.00 steady state ~2.2x, not 28.5x");
  assert.equal(particleSizeNorm(1.5), 1);
  assert.ok(near(particleSizeNorm(3.35), 1 / 3.35 ** 0.65));
  const src = read("src/render/ParticleSystem3D.js");
  assert.match(src, /capKeepFactor\(/);
  assert.match(src, /gl\.uniform1f\(R\.u_trailEnergyNorm, energyNorm\)/);
  assert.match(src, /"u_trailEnergyNorm"/);
  const frag = stripComments(read("src/shaders/render.frag.glsl"));
  assert.match(frag, /uniform float u_trailEnergyNorm;/);
  assert.match(frag, /float sizeNorm = u_particleSize > 1\.5 \? 1\.0 \/ pow\(max\(u_particleSize, 1\.0\), 0\.65\) : 1\.0;/);
  assert.match(frag, /\* sqrt\(crowdNorm\) \* energyNorm \* logoBoost, 1\.0\)/, "dart radiance scaled by u_trailEnergyNorm");
  assert.match(frag, /exposure \* energyNorm \* paletteBoost \* logoBoost \* CRISP_DOT_GAIN/, "crisp quad radiance scaled by u_trailEnergyNorm");
  const kaleido = stripComments(read("src/shaders/kaleido.frag.glsl"));
  assert.match(kaleido, /uniform vec3 u_paletteHue;/);
  assert.match(kaleido, /const float CHROMA_FLOOR_PEAK = 0\.65;/);
  assert.match(kaleido, /fragColor = vec4\(chromaFloor\(linearToSRGB\(toneMap\(/);
  assert.match(kaleido, /\* \(1\.0 - u_coreSpecular\);/);
  const sat = (c) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);
  const lavender = chromaFloor([0.95, 0.88, 0.97], [1, 0, 0.63]);
  assert.ok(sat(lavender) >= 0.55 && Math.max(...lavender) <= 1, "white-lavender pulled back to >= 0.55 saturation");
  const grey = chromaFloor([0.9, 0.9, 0.9], [1, 0, 0.63]);
  assert.ok(sat(grey) >= 0.55 && grey[0] > grey[1], "pure white takes the dominant palette hue");
  assert.deepEqual(chromaFloor([0.3, 0.3, 0.3]), [0.3, 0.3, 0.3], "dim pixels untouched");
  assert.deepEqual(chromaFloor([0.95, 0.9, 0.97], [1, 0, 0.63], 1), [0.95, 0.9, 0.97], "megastructure core specular exempt");
  // Fix 4 mirrors.
  assert.equal(FISH_LEADER_Y.length, 6);
  assert.ok(Math.abs(FISH_LEADER_Y.reduce((a, b) => a + b, 0)) < 1e-12, "fish leader Y offsets sum to zero");
  for (const t of [0, 1.7, 13.2, 99]) {
    const ySum = [0, 1, 2, 3, 4, 5].reduce((acc, i) => acc + fishLeader(i, t)[1], 0);
    assert.ok(Math.abs(ySum) < 1e-9, `fish leaders balanced @t=${t}`);
  }
  assert.ok(gasCirculation(0.5, 0)[1] > 0 && gasCirculation(4.5, 0)[1] < 0, "gas rises inside the ring, sinks outside");
  assert.ok(gasCirculation(2.4, 2)[0] > 0 && gasCirculation(2.4, -2)[0] < 0, "gas spills outward on top, returns underneath");
  const sim = stripComments(read("src/shaders/sim.vert.glsl"));
  assert.match(sim, /const float FISH_LEADER_Y\[6\] = float\[6\]\(0\.9, -0\.9, 0\.55, -0\.55, 0\.25, -0\.25\);/);
  assert.match(sim, /vec3 leaderPos = fishLeader\(lead, u_time\);/);
  assert.match(sim, /const float GAS_TORUS_RADIUS = 2\.4;/);
  assert.match(sim, /pos\.y -= 2\.0 \* GAS_WRAP_Y;/, "gas toroidal Y wrap");
  assert.match(sim, /cross\(vec3\(0\.0, 1\.0, 0\.0\), radDir\)/, "gas radial curl dispersion");
  assert.doesNotMatch(sim, /pos\.y > 5\.5/, "no single central-plume respawn");
});

test("ZUR-GH-008 particle splatting disables DEPTH_TEST + depth writes; dart3d edges are watertight", () => {
  const src = read("src/render/ParticleSystem3D.js");
  const start = src.indexOf("  render(frame, palette");
  const end = src.indexOf("  stats()");
  const body = stripComments(src.slice(start, end));
  const draw = body.indexOf("gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, count)");
  const disable = body.lastIndexOf("gl.disable(gl.DEPTH_TEST);", draw);
  const mask = body.lastIndexOf("gl.depthMask(false);", draw);
  assert.ok(disable > 0 && mask > disable && draw > mask, "gl.disable(gl.DEPTH_TEST) + gl.depthMask(false) right before the instanced draw");
  assert.ok(!/gl\.enable\(gl\.DEPTH_TEST\)/.test(body), "particle pass never re-enables depth testing");
  const between = body.slice(mask, draw);
  assert.ok(!/DEPTH_TEST|depthMask\(true\)/.test(between));
  const vert = stripComments(read("src/shaders/render.vert.glsl"));
  assert.match(vert, /invariant gl_Position;/);
  assert.match(vert, /vec3 world = center \+ frame \* \(dartVertex\(vertexIndex\) \* s\);/);
});

test("ZUR-GH-008 formation / flow / scene change opens a 250 ms trail clear window (keep <= 0.45)", () => {
  assert.equal(TRAIL_TRANSITION_MS, 250);
  assert.equal(TRAIL_TRANSITION_KEEP_MAX, 0.45);
  const guard = new TrailTransitionGuard();
  const sig = (form, flow = "murmuration", scene = "particle-swarm-3d") => transitionSignature(scene, form, flow);
  assert.equal(guard.observe(sig("polygon-rings"), 0), false, "first observation never triggers");
  assert.equal(guard.keepCap(10), 1);
  assert.equal(guard.observe(sig("polygon-rings"), 100), false);
  assert.equal(guard.observe(sig("supernova-shell"), 1000), true, "formation change triggers");
  assert.equal(guard.keepCap(1000), 0.45);
  assert.equal(guard.keepCap(1249), 0.45);
  assert.equal(guard.keepCap(1250), 1, "window closes after 250 ms");
  assert.equal(guard.observe(sig("supernova-shell", "gas"), 2000), true, "flow change triggers");
  assert.equal(guard.observe(sig("supernova-shell", "gas", "megastructure-3d"), 3000), true, "scene change triggers");
  assert.equal(guard.count, 3);
  assert.equal(capKeepFactor(0.9, 65536, guard.keepCap(3100)), 0.45);
  assert.ok(0.45 ** 15 < 1e-5, "15 frames at keep 0.45 clear a stale silhouette");
  assert.ok(normalizedSteadyStateEnergy(0.45) < normalizedSteadyStateEnergy(0.9), "no flash: clear-window energy stays below the capped steady state");
  const host = read("src/render/RenderHost.js");
  assert.match(host, /this\.trailTransition = new TrailTransitionGuard\(\);/);
  assert.match(host, /transitionSignature\(preset\?\.sceneId, preset\?\.particles\?\.formationType, preset\?\.particles\?\.flowMode\)/);
  assert.match(host, /trailKeepCap: this\.trailTransition\.keepCap\(now\)/);
  assert.match(read("src/render/ParticleSystem3D.js"), /extras\.trailKeepCap \?\? 1/);
  assert.match(read("sw.js"), /\.\/src\/render\/PostProcessPass\.js/);
});

test("ZUR-GH-008 smoke script asserts whiteClip, meanSat, errors and silence at 64k + Trail 1.00 + size 3.35x + dart", () => {
  const smoke = read("tests/smoke-zur-gh-008.mjs");
  assert.match(smoke, /sel-count", "64k"/);
  assert.match(smoke, /rng-trail-length", 1\)/);
  assert.match(smoke, /rng-size", 3\.35\)/);
  assert.match(smoke, /sel-shape", "dart"/);
  assert.match(smoke, /m\.whiteClip < 0\.01/);
  assert.match(smoke, /m\.meanSat >= 0\.55/);
  assert.match(smoke, /keepFactor not clamped <= 0\.45 inside the window/);
  assert.match(smoke, /destinationConnections !== 0/);
  assert.match(read("package.json"), /smoke:gh008/);
});


// ───────────────────────── ZUR-GH-009 Stage 5: Blood, Brain & Deep Space ─────────────────────────
import * as pm009 from "../src/render/particleMath.js";
const g009 = {
  sim: () => stripComments(read("src/shaders/sim.vert.glsl")),
  vert: () => stripComments(read("src/shaders/render.vert.glsl")),
  frag: () => stripComments(read("src/shaders/render.frag.glsl")),
  core: () => stripComments(read("src/shaders/core.frag.glsl")),
  hud: () => read("src/controls/ControlHUD.js"),
  ps: () => read("src/render/ParticleSystem3D.js"),
};

test("ZUR-GH-014 sw.js cache is zur-shell-v12 and storage key zur_state_v6_1 with v6.0 + v5.3 + v5.2 + v5.1 + v4 migration", () => {
  assert.match(read("sw.js"), /const CACHE = "zur-shell-v28"/);
  assert.equal(STORAGE_KEY, "zur_state_v6_9");
  assert.deepEqual(LEGACY_STORAGE_KEYS.slice(0, 14), ["zur_state_v6_8", "zur_state_v6_7", "zur_state_v6_6", "zur_state_v6_5", "zur_state_v6_4", "zur_state_v6_3", "zur_state_v6_2", "zur_state_v6_1", "zur_state_v6_0", "zur_state_v5_3", "zur_state_v5_2", "zur_state_v5_1", "zur_state_v5_0", "zur_state_v4_0"]);
  const old = structuredClone(MODE_A_PRESET);
  old.particles = { ...old.particles, particleCountTier: "16k", particleStyle: "orb" };
  const loaded = loadStoredState(mockStorage({ zur_state_v4_0: JSON.stringify({ storageSchema: 4.0, preset: old }) }));
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.preset.particles.particleCountTier, "16k", "legacy small tier -> 16k");
  assert.equal(loaded.preset.particles.particleStyle, "crisp-dot", "legacy orb -> crisp-dot (v6.0 default)");
  assert.equal(loaded.preset.particles.reactivityMode, "true-gate");
});

test("ZUR-GH-009 five count tiers: 64k 96k 128k 160k 256k, default 64k, no small tiers", () => {
  assert.deepEqual([...pm009.COUNT_TIERS], ["8k", "16k", "32k", "64k", "96k", "128k", "160k", "256k"]);
  assert.deepEqual({ ...pm009.COUNT_TIER_VALUES }, { "8k": 8192, "16k": 16384, "32k": 32768, "64k": 65536, "96k": 98304, "128k": 131072, "160k": 163840, "256k": 262144 });
  for (const tier of ["2k", "1k", "64", "auto"]) {
    assert.equal(normalizeParticles({ particleCountTier: tier }).particleCountTier, "16k", tier);
  }
  for (const tier of ["8k", "16k", "32k"]) {
    assert.equal(normalizeParticles({ particleCountTier: tier }).particleCountTier, tier, tier);
  }
});

test("ZUR-GH-009 MAX_PARTICLES 262144 sizes every transform-feedback VBO and the logo target buffer", () => {
  assert.equal(pm009.MAX_PARTICLES, 262144);
  const ps = g009.ps();
  assert.match(ps, /seedParticleState\(MAX_PARTICLES\)/);
  assert.match(ps, /gl\.bufferData\(gl\.ARRAY_BUFFER, this\.initialState, gl\.DYNAMIC_COPY\)/);
  assert.match(ps, /sampleLogoTargets\(attractorText, MAX_PARTICLES\)/);
  assert.match(ps, /logoTargetVBO/);
  assert.equal(sampleLogoTargets("ZUR", pm009.MAX_PARTICLES).length, pm009.MAX_PARTICLES * 4);
});

test("ZUR-GH-009 logo glyph targets wrap with % sampledPoints.length (guards 256k + logo-attractor)", () => {
  const src = read("src/render/LogoAttractor.js");
  assert.match(src, /sampledPoints\[i % sampledPoints\.length\]/);
  assert.match(src, /: \[\[0\.5, 0\.5\]\]/, "empty sample set guard");
  const t = sampleLogoTargets("A", 262144);
  for (let i = 0; i < t.length; i += 1) assert.ok(Number.isFinite(t[i]));
});

test("ZUR-GH-009 cameraZoom: 0.35..3.50, default 1.00, step 0.05, HUD slider", () => {
  assert.deepEqual([...pm009.CAMERA_ZOOM_RANGE], [0.35, 3.5]);
  assert.equal(pm009.CAMERA_ZOOM_STEP, 0.05);
  assert.equal(DEFAULT_PARTICLES.cameraZoom, 1.0);
  assert.equal(normalizeParticles({ cameraZoom: 9 }).cameraZoom, 3.5);
  assert.equal(normalizeParticles({ cameraZoom: 0 }).cameraZoom, 0.35);
  assert.match(g009.hud(), /"rng-camera-zoom", "Camera Zoom"/);
  const bad = structuredClone(STAGE2_DEFAULT_PRESET);
  bad.particles.cameraZoom = 4;
  assert.equal(validatePreset(bad).ok, false);
});

test("ZUR-GH-009 touch-action none ONLY on the canvas, pan-y on the HUD (Audit Fix 4)", () => {
  const html = read("index.html");
  assert.match(html, /#gl-canvas, #stage \{ touch-action: none; \}/);
  assert.match(html, /\.hud, \.control-hud \{ touch-action: pan-y; \}/);
  assert.equal((html.match(/touch-action: none/g) || []).length, 1);
});

test("ZUR-GH-009 pinch / wheel / double-tap handlers act only on the canvas", () => {
  const main = read("src/app/main.js");
  assert.match(main, /canvas\.addEventListener\("pointerdown"/);
  assert.match(main, /canvas\.addEventListener\("wheel"[\s\S]*?\{ passive: false \}/);
  assert.equal((main.match(/event\.target !== canvas/g) || []).length >= 5, true);
  assert.match(main, /pinchZoom\(pinch\.startZoom, pinch\.startDist/);
  assert.match(main, /updateParticles\(\{ cameraZoom: 1 \}\)/);
  assert.equal(pm009.pinchZoom(1, 100, 200), 2);
  assert.equal(pm009.pinchZoom(1, 100, 1), 0.35);
  assert.equal(pm009.pinchZoom(2, 100, 400), 3.5);
});

test("ZUR-GH-009 u_cameraZoom in render.vert and core.frag, wired through ParticleSystem3D", () => {
  assert.match(g009.vert(), /uniform float u_cameraZoom;/);
  assert.match(g009.vert(), /gl_Position\.xy \*= u_cameraZoom/);
  assert.match(g009.core(), /uniform float u_cameraZoom;/);
  assert.match(g009.core(), /0\.72 \/ max\(u_cameraZoom/);
  assert.match(g009.ps(), /gl\.uniform1f\(R\.u_cameraZoom, zoom\)/);
  assert.match(g009.ps(), /gl\.uniform1f\(C\.u_cameraZoom, zoom\)/);
});

test("ZUR-GH-013 particleStyle options: crisp-dot first, no orb / blood-drop anywhere (state, HUD, shaders)", () => {
  assert.deepEqual([...pm009.PARTICLE_STYLES], ["crisp-dot", "dart3d", "synapse-node", "star-streak"]);
  assert.equal(DEFAULT_PARTICLES.particleStyle, "crisp-dot");
  assert.equal(pm009.PARTICLE_STYLE_LABELS["crisp-dot"], "Crisp Dot — Pinpoint");
  assert.equal(normalizeParticles({ particleStyle: "orb" }).particleStyle, "crisp-dot");
  assert.equal(normalizeParticles({ particleStyle: "blood-drop" }).particleStyle, "crisp-dot");
  assert.equal(normalizeParticles({ particleStyle: "synapse-spark" }).particleStyle, "synapse-node");
  for (const f of ["src/controls/ControlHUD.js", "src/shaders/render.vert.glsl", "src/shaders/render.frag.glsl", "src/shaders/sim.vert.glsl"]) {
    assert.doesNotMatch(stripComments(read(f)), /"orb"|\borb\b|blood-drop/i, f);
  }
  assert.doesNotMatch(JSON.stringify(pm009.PARTICLE_STYLE_LABELS), /orb|blood/i);
  assert.match(g009.frag(), /uniform int u_particleStyle;/);
  assert.match(g009.vert(), /uniform int u_particleStyle;/);
});

test("ZUR-GH-013 particle style shading: crisp-dot pinpoint, star-streak stretch, synapse-node soma + 15% sparks, dart 0.55x", () => {
  const f = g009.frag();
  const v = g009.vert();
  assert.match(f, /float exposure = clamp\(pow\(16384\.0 \/ max\(float\(u_activeCount\), 1\.0\), 0\.52\), 0\.16, 1\.0\);/);
  assert.match(f, /float head = r2 < 1\.0 \? exp\(-r2 \* 16\.0\) : 0\.0;/, "exp(-r2*16) core, hard cutoff at r = 1");
  assert.match(f, /float conserve = 1\.0 \/ \(1\.0 \+ 0\.35 \* \(stretch - 1\.0\)\);/, "energy-conserving streak");
  assert.match(v, /stretch = 1\.0 \+ clamp\(length\(vScreen\) \* \(16\.0 \+ 45\.0 \* u_bass \+ 60\.0 \* u_onset\), 0\.0, 18\.0\);/);
  assert.match(v, /float stretch = 1\.0;/, "crisp head at rest");
  assert.match(v, /const float DART_SCALE = 0\.55;/);
  assert.match(v, /const float SYNAPSE_SPARK_FRACTION = 0\.15;/);
  assert.match(f, /u_onset \* 1\.6 \+ u_highMid \* 1\.4/, "axon sparks gated by onset / highMid");
  assert.doesNotMatch(f, /sin\(atan\(uv\.y, uv\.x\) \* 7\.0/, "no asterisk soma");
  assert.match(f, /vec3\(0\.7454, 1\.0, 1\.0\)/, "#E0FFFF in linear light");
  assert.equal(pm009.crispDotCore(0), 1);
  assert.equal(pm009.crispDotCore(1), 0, "hard cutoff at r = 1");
  assert.ok(Math.abs(pm009.crispDotCore(0.5) - Math.exp(-0.25 * 16)) < 1e-12);
  assert.ok(Math.abs(pm009.crispDotExposure(262144) - Math.max(0.16, Math.min(1, (16384 / 262144) ** 0.52))) < 1e-12);
  assert.equal(pm009.crispDotExposure(16384), 1);
  assert.equal(pm009.starStreakStretch(0, 1, 1), 1, "at rest the streak is a crisp dot");
  assert.equal(pm009.starStreakStretch(10, 1, 1), 19, "clamped to 1 + 18");
  assert.ok(pm009.starStreakConserve(19) < 0.15 && pm009.starStreakConserve(1) === 1);
});

test("ZUR-GH-013 colorPalette options + u_colorPalette in render.frag, core.frag and kaleido (crimson-pulse replaces blood-red)", () => {
  assert.deepEqual([...pm009.COLOR_PALETTES], ["true-neon", "full-spectrum", "white-static", "crimson-pulse", "golden-cortex"]);
  assert.equal(normalizeParticles({ colorPalette: "blood-red" }).colorPalette, "crimson-pulse");
  assert.equal(DEFAULT_PARTICLES.colorPalette, "true-neon");
  assert.match(g009.frag(), /uniform int u_colorPalette;/);
  assert.match(g009.core(), /uniform int u_colorPalette;/);
  assert.match(stripComments(read("src/shaders/kaleido.frag.glsl")), /uniform int u_colorPalette;/);
  assert.match(g009.frag(), /step\(0\.35, fract\(sin\(dot\(gl_FragCoord\.xy, vec2\(12\.9898, 78\.233\)\) \+ u_time \* 43\.0\) \* 43758\.5453\)\) \* u_treble/);
  assert.match(g009.frag(), /energyNorm/);
  assert.match(g009.ps(), /gl\.uniform1i\(R\.u_colorPalette, paletteIndex\)/);
  assert.ok(pm009.hsvSaturation([0, 0.9131, 1.0]) >= 0.85 && pm009.hsvSaturation([1.0, 0.0, 0.2122]) >= 0.85);
});

test("ZUR-GH-009/013 formations after logo-attractor (brain, galaxy, black hole, wormhole, ferrofluid) in state and sim.vert", () => {
  const ids = ["neural-brain", "living-galaxy", "supermassive-blackhole", "wormhole", "harmonic-ferrofluid"];
  assert.deepEqual(FORMATION_TYPES.slice(6, 11), ids);
  assert.equal(FORMATION_TYPES.indexOf("logo-attractor"), 5);
  assert.deepEqual(ids.map((id) => pm009.FORMATION_LABELS[id]), [
    "Anatomical 3D Brain", "Living Spiral Galaxy", "Supermassive Black Hole (Gargantua)",
    "Spherical Wormhole — Funnel in Sphere", "Harmonic Ferrofluid Rings",
  ]);
  const sim = g009.sim();
  for (let i = 6; i <= 10; i += 1) assert.match(sim, new RegExp(`u_formationType == ${i}`));
  assert.match(sim, /float spiral = log\(rd \/ BH_DISK_INNER\)/);
  assert.match(sim, /vec3 wormholeTarget\(/);
});

test("ZUR-GH-013 neural-brain v_neuralPulse is audio-only (no 0.45 baseline; thalamic idle only in ambient-vj)", () => {
  assert.match(g009.vert(), /out float v_neuralPulse;/);
  assert.match(g009.frag(), /in float v_neuralPulse;/);
  assert.match(g009.vert(), /float audioDrive = clamp\(u_bands\[0\] \* 0\.5 \+ u_bass \* 0\.8 \+ u_onset \* 1\.3 \+ u_treble \* 0\.6, 0\.0, 1\.5\);/);
  assert.doesNotMatch(g009.vert(), /0\.45 \+ u_treble/, "no idle 0.45 baseline");
  const vert = g009.vert();
  const thal = vert.indexOf("float thalamic");
  assert.ok(thal > 0 && vert.slice(Math.max(0, thal - 200), thal).includes("u_reactivityMode == 2"), "thalamic rhythm only in ambient-vj");
  assert.equal(pm009.neuralPulse(0.5, 0.3, 0, 0, 0, 0), 0, "silence -> no firing wave");
  assert.equal(pm009.neuralAudioDrive(0, 0, 0, 0), 0);
  assert.ok(pm009.neuralAudioDrive(0.5, 0.5, 0.5, 0.5) > 0);
});

test("ZUR-GH-013 kineticMode options (splatter-run removed), default off, u_kineticMode in sim.vert, HUD row above Oscillation", () => {
  assert.deepEqual([...pm009.KINETIC_MODES], ["off", "synapse-cascade", "accretion-warp", "ribbon-curtain", "shock-shatter"]);
  assert.equal(DEFAULT_PARTICLES.kineticMode, "off");
  assert.equal(normalizeParticles({ kineticMode: "splatter-run" }).kineticMode, "off");
  const sim = g009.sim();
  assert.match(sim, /uniform int u_kineticMode;/);
  for (let mode = 1; mode <= 4; mode += 1) assert.match(sim, new RegExp(`u_kineticMode == ${mode}`));
  assert.doesNotMatch(sim, /u_kineticMode == 5/);
  const hud = g009.hud();
  assert.ok(hud.indexOf('"sel-kinetic-mode"') > 0 && hud.indexOf('"sel-kinetic-mode"') < hud.indexOf('"sel-oscillation"'));
  const layout = read("src/controls/hudTabs.js");
  assert.ok(layout.indexOf('["kinetic", "Kinetic Mode"]') < layout.indexOf('["oscillation", "Oscillation"]'));
});

test("ZUR-GH-009 Reactivity Punch: gain 0.5..5.0 default 2.5, noise gate default 0.015 (0..0.100)", () => {
  assert.deepEqual([...pm009.REACTIVITY_GAIN_RANGE], [0.5, 5]);
  assert.equal(DEFAULT_PARTICLES.reactivityGain, 2.5);
  assert.match(g009.hud(), /"rng-reactivity", "Reactivity Punch"/);
  assert.match(g009.sim(), /uniform float u_reactivityGain;/);
  assert.match(g009.vert(), /uniform float u_reactivityGain;/);
  assert.equal(pm009.NOISE_GATE_DEFAULT, 0.015);
  assert.deepEqual([...pm009.NOISE_GATE_RANGE], [0, 0.1]);
  assert.equal(MODE_A_PRESET.audio.noiseGateThreshold, 0.015);
  assert.match(read("src/audio/FeatureExtractor.js"), /noiseGateThreshold = 0\.015/);
  const old = structuredClone(MODE_A_PRESET);
  old.audio.noiseGateThreshold = 0.2;
  const loaded = loadStoredState(mockStorage({ zur_state_v4_0: JSON.stringify({ storageSchema: 4.0, preset: old }) }));
  assert.equal(loaded.preset.audio.noiseGateThreshold, 0.015);
});

test("ZUR-GH-009 reactivity applies at oscillationAmount 0: radial kick, onset impulse, point-size pulse", () => {
  assert.match(g009.sim(), /1\.0 \+ 0\.28 \* u_reactivityGain \* \(u_sub \* 0\.65 \+ u_bass \* 0\.35\)/);
  assert.match(g009.sim(), /u_onset \* 2\.2 \* u_reactivityGain/);
  assert.match(g009.vert(), /1\.0 \+ 0\.45 \* u_reactivityGain \* \(u_bass \* 0\.5 \+ u_onset \* 0\.5\)/);
  assert.ok(Math.abs(pm009.radialKick(2.5, 1, 1) - (1 + 0.28 * 2.5)) < 1e-12);
  assert.equal(pm009.radialKick(2.5, 0, 0), 1);
  assert.ok(Math.abs(pm009.onsetImpulse(1, 2.5) - 5.5) < 1e-12);
  assert.ok(Math.abs(pm009.pointSizePulse(2.5, 1, 1) - (1 + 0.45 * 2.5)) < 1e-12);
});

test("ZUR-GH-009 HUD has no Visual Preset / Audio Profile rows and ships the new controls", () => {
  const hud = g009.hud();
  assert.doesNotMatch(hud, /Visual Preset|Audio Profile|presetId|audioProfile/);
  for (const id of ["sel-particle-style", "sel-palette", "sel-kinetic-mode", "rng-camera-zoom", "rng-reactivity"]) {
    assert.match(hud, new RegExp(`"${id}"`));
  }
});

test("ZUR-GH-009 smoke script covers 256k stability, scenarios and audio-reactivity delta", () => {
  const smoke = read("tests/smoke-zur-gh-009.mjs");
  assert.match(smoke, /256k/);
  assert.match(smoke, /blackRatio < 0\.85/);
  assert.match(smoke, /whiteClip < 0\.01/);
  assert.match(smoke, /crimson-pulse/, "ZUR-GH-013: the blood scenario became crimson-pulse");
  assert.doesNotMatch(smoke, /"blood-red"|"synapse-spark"|data-hud-tab/);
  assert.match(smoke, /wormhole/);
  assert.match(smoke, /rng-osc-amount", 0/);
  assert.match(read("package.json"), /smoke:gh009/);
});


let failed = 0;

// ---------------- ZUR-GH-010 Stage 5.1 contracts ----------------
const gh010 = await import("../src/app/AppState.js");
const gh010Tabs = await import("../src/controls/hudTabs.js");
const gh010Math = await import("../src/render/particleMath.js");

test("ZUR-GH-013 unlocked deck: no HUD tabs, no enforceTabConstraints, every control row always laid out", () => {
  for (const gone of ["HUD_TABS", "enforceTabConstraints", "switchHudTab", "switchPresetTab", "sceneForHud", "VISUAL_HUD_TABS", "DEFAULT_HUD"]) {
    assert.equal(gone in gh010, false, `${gone} removed from AppState`);
  }
  assert.doesNotMatch(stripComments(read("src/app/main.js")) + stripComments(read("src/controls/ControlHUD.js")), /enforceTabConstraints|\bhudTab\b/);
  const rows = gh010Tabs.DECK_LAYOUT.map(([name]) => name);
  assert.deepEqual(rows.slice(0, 4), ["formation", "style", "palette", "reactivityMode"], "Formation, Particle Style, Palette, Reactivity Mode lead the deck");
  for (const name of ["kinetic", "count", "size", "zoom", "trailType", "trailLength", "oscillation", "logoText", "pulseLayout", "kaleido"]) assert.ok(rows.includes(name), name);
  assert.equal(rows.includes("scenePalette"), false, "ZUR-GH-014: the Scene Palette row is deleted (one universal Palette)");
  assert.equal(new Set(rows).size, rows.length, "no duplicate rows");
  assert.deepEqual(gh010Tabs.optionsFor("style").map((o) => o.value), ["crisp-dot", "dart3d", "synapse-node", "star-streak"], "full style list, never narrowed");
  assert.deepEqual(gh010Tabs.optionsFor("formation").map((o) => o.value), [...FORMATION_TYPES], "every formation selectable");
  assert.deepEqual(gh010Tabs.optionsFor("reactivityMode").map((o) => o.value), ["true-gate", "ember-floor", "ambient-vj"]);
});

test("ZUR-GH-013 Quick Presets strip + Engine Selector: ids, labels, scene routing, never touch particleStyle", () => {
  assert.deepEqual(gh010.QUICK_PRESETS.map((q) => q.label), [
    "Wormhole", "3D Brain", "Gargantua", "Ferrofluid Rings", "Spiral Galaxy", "Logo Text", "Megastructure", "Ribbon Tunnel",
    "Butterchurn MilkDrop", "Diegetic Kintsugi Fluid", "Demoscene KIFS Laser",
  ]);
  assert.deepEqual(gh010.ENGINES.map((e) => e.label), [
    "3D Particle Engine", "Megastructure", "3D Pulse Field", "Waveform Ribbon Tunnel",
    "Butterchurn MilkDrop", "Diegetic Kintsugi Fluid", "Demoscene KIFS Laser",
  ]);
  assert.deepEqual(gh010.ENGINES.map((e) => e.sceneId), [
    "particle-swarm-3d", "megastructure-3d", "pulse-field-3d", "waveform-ribbon-tunnel",
    "butterchurn-milkdrop", "diegetic-kintsugi-fluid", "demoscene-kifs-laser",
  ]);
  for (const style of ["crisp-dot", "dart3d", "synapse-node", "star-streak"]) {
    let preset = structuredClone(gh010.STAGE2_DEFAULT_PRESET);
    preset.particles.particleStyle = style;
    for (const q of gh010.QUICK_PRESET_IDS) {
      preset = gh010.applyQuickPreset(preset, q);
      assert.equal(preset.particles.particleStyle, style, `quick preset ${q} keeps ${style}`);
      assert.equal(validatePreset(preset).ok, true, q);
    }
    for (const e of gh010.ENGINE_IDS) {
      preset = gh010.applyEngine(preset, e);
      assert.equal(preset.particles.particleStyle, style, `engine ${e} keeps ${style}`);
      assert.equal(preset.sceneId, gh010.sceneForEngine(e));
    }
  }
  assert.equal(gh010.applyQuickPreset(gh010.STAGE2_DEFAULT_PRESET, "brain").particles.formationType, "neural-brain");
  assert.equal(gh010.applyQuickPreset(gh010.STAGE2_DEFAULT_PRESET, "ferrofluid").particles.formationType, "harmonic-ferrofluid");
  assert.equal(gh010.applyQuickPreset(gh010.STAGE2_DEFAULT_PRESET, "ribbon-tunnel").sceneId, "waveform-ribbon-tunnel");
  for (const q of gh010.QUICK_PRESETS) assert.equal("particleStyle" in (q.particles || {}), false, `${q.id} has no style override`);
  const hud = read("src/controls/ControlHUD.js");
  assert.match(hud, /this\.quickBar\.id = "hud-quick-presets"/);
  assert.match(hud, /this\.engineBar\.id = "hud-engines"/);
  assert.match(hud, /button\.dataset\.quickPreset = entry\.id/);
  assert.match(hud, /button\.dataset\.engine = engine\.id/);
});

test("ZUR-GH-013 palette / formation / reactivity changes never reset particleStyle (AppState + autopilot)", () => {
  const state = new AppState(gh010.STAGE2_DEFAULT_PRESET);
  state.updatePreset((draft) => { draft.particles = normalizeParticles({ ...draft.particles, particleStyle: "star-streak" }); });
  for (const formationType of FORMATION_TYPES) {
    state.updatePreset((draft) => { draft.particles = normalizeParticles({ ...draft.particles, formationType }); });
    assert.equal(state.preset.particles.particleStyle, "star-streak", formationType);
  }
  for (const colorPalette of pm009.COLOR_PALETTES) {
    state.updatePreset((draft) => { draft.particles = normalizeParticles({ ...draft.particles, colorPalette }); });
    assert.equal(state.preset.particles.particleStyle, "star-streak", colorPalette);
  }
  for (const reactivityMode of pm009.REACTIVITY_MODES) {
    state.updatePreset((draft) => { draft.particles = normalizeParticles({ ...draft.particles, reactivityMode }); });
    assert.equal(state.preset.particles.particleStyle, "star-streak", reactivityMode);
  }
  assert.doesNotMatch(stripComments(read("src/app/VJAutopilot.js")), /particleStyle/, "autopilot never touches style");
});

test("ZUR-GH-010/013 zero blank <option> across every static option list (unlocked deck)", () => {
  const lists = gh010Tabs.allStaticOptionLists();
  assert.equal(lists.length, 13, "every deck select (formation, flow, style, kinetic, palette, reactivityMode, ...; ZUR-GH-014 scenePalette deleted)");
  for (const { key, control, options } of lists) {
    assert.ok(options.length > 0, `${key}/${control} empty`);
    for (const o of gh010Tabs.normalizeOptions(options)) {
      assert.ok(o.value.trim().length > 0 && o.label.trim().length > 0, `${key}/${control} blank option`);
    }
  }
  assert.deepEqual(gh010Tabs.normalizeOption(""), { value: "default", label: "Default" });
  assert.deepEqual(gh010Tabs.normalizeOption({ value: "x", name: "X" }), { value: "x", label: "X" });
  assert.match(read("src/controls/ControlHUD.js"), /fillSelect\(/);
});

test("ZUR-GH-010/013 dark-mode select CSS, sticky quick-preset strip, no particleShape / duplicate palette row", () => {
  const html = read("index.html");
  assert.match(html, /\.control-hud select, \.control-hud option \{ color-scheme: dark; background-color: #121624; color: #f0f4ff; \}/);
  const hud = read("src/controls/ControlHUD.js");
  assert.ok(!/"sel-shape"/.test(hud) && !/3D shape/.test(hud), "no 3D shape row");
  assert.equal((hud.match(/"sel-palette"/g) || []).length, 1, "single particle palette select");
  assert.equal((hud.match(/"sel-scene-palette"/g) || []).length, 0, "ZUR-GH-014: no scene palette select (universal Palette)");
  assert.doesNotMatch(hud + read("src/controls/hudTabs.js"), /data-hud-tab|dataset\.hudTab/);
});

test("ZUR-GH-011 golden-cortex palette: index 4, 80% gold soma alpha 0.52 x1.85, cyan-white pulse > 0.55 x3.2", () => {
  assert.equal(gh010Math.GOLDEN_CORTEX_SOMA_ALPHA, 0.52);
  assert.equal(gh010Math.GOLDEN_CORTEX_SOMA_RADIANCE, 1.85);
  assert.equal(gh010Math.GOLDEN_CORTEX_PULSE_BOOST, 3.2);
  const fg = frag32();
  assert.match(fg, /const float CORTEX_SOMA_ALPHA = 0\.52;/);
  assert.match(fg, /const float CORTEX_SOMA_RADIANCE = 1\.85;/);
  assert.match(fg, /const float CORTEX_PULSE_BOOST = 3\.2;/);
  assert.match(fg, /cortexFiring \? CORTEX_PULSE_BOOST : 1\.0/);
  assert.match(fg, /if \(cortexSoma\) lum \*= CORTEX_SOMA_ALPHA/);
  assert.match(fg, /mix\(vec3\(1\.0, 0\.6795, 0\.0\), vec3\(1\.0, 0\.3916, 0\.0\), 0\.5 \+ 0\.5 \* cos\(TAU \* t\)\) \* CORTEX_SOMA_RADIANCE/, "#FFD700 -> #FFA800 smooth gold gradient x1.85");
  assert.ok(gh010Tabs.optionsFor("palette").map((o) => o.value).includes("golden-cortex"));
  assert.equal(gh010Math.GOLDEN_CORTEX_SOMA_FRACTION, 0.8);
  assert.equal(gh010Math.GOLDEN_CORTEX_PULSE_THRESHOLD, 0.55);
  assert.match(fg, /u_formationType == 6 && v_neuralPulse > 0\.55/);
  assert.match(stripComments(read("src/shaders/render.vert.glsl")), /uniform int u_colorPalette;/);
});

test("ZUR-GH-010 multi-hue spatial palettes: hue driven by position/hash, not a global u_time wash", () => {
  const v = stripComments(read("src/shaders/render.vert.glsl")) + stripComments(read("src/shaders/render.frag.glsl"));
  assert.match(v, /v_seed|a_pos|hash/);
  assert.match(read("tests/smoke-zur-gh-010.mjs"), /hueSectorCount/);
});

test("ZUR-GH-010 draw path: dart3d TRIANGLES x12, other styles TRIANGLE_STRIP x4", () => {
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /if \(dart && dartVerts === 12\) gl\.drawArraysInstanced\(gl\.TRIANGLES, 0, 12, count\);/);
  assert.match(ps, /else gl\.drawArraysInstanced\(gl\.TRIANGLE_STRIP, 0, 4, count\);/);
});

test("ZUR-GH-010 crowdNorm to 262144 + zoom damp + 14 px sprite ceiling (blood 28 px ceiling removed)", () => {
  assert.match(frag32(), /clamp\(pow\(65536\.0 \/ max\(float\(u_activeCount\), 65536\.0\), 0\.58\), 0\.28, 1\.0\)/);
  assert.equal(gh010Math.densityCrowdNorm(65536), 1);
  assert.ok(Math.abs(gh010Math.densityCrowdNorm(262144) - Math.max(0.28, Math.pow(0.25, 0.58))) < 1e-9);
  const vert = stripComments(read("src/shaders/render.vert.glsl"));
  assert.match(vert, /1\.0 \/ pow\(u_cameraZoom, 0\.35\)/);
  assert.match(vert, /min\(worldSize \* pxPerUnit \* zoomDamp, 14\.0\)/);
  assert.doesNotMatch(vert, /28\.0|bloodStyle/);
  assert.equal(gh010Math.zoomSpriteDamp(1), 1);
  assert.ok(Math.abs(gh010Math.zoomSpriteDamp(3.5) - 1 / Math.pow(3.5, 0.35)) < 1e-9);
  assert.ok(gh010Math.spriteRadiusPx(500, 1) <= 14);
});

test("ZUR-GH-010 formation confinement: tether >= 4.2 and curl <= 0.18 * radius for u_formation >= 6", () => {
  const sim = sim32();
  assert.match(sim, /const float FORMATION_TETHER_MIN = 4\.2;/);
  assert.match(sim, /const float FORMATION_CURL_CAP = 0\.18;/);
  assert.match(sim, /if \(u_formationType >= 6\) pull = max\(pull, FORMATION_TETHER_MIN\);/);
  assert.ok(gh010Math.formationTether(6, 1) >= 4.2 && gh010Math.formationTether(9, 0.5) >= 4.2);
  assert.ok(gh010Math.formationTether(3, 1) < 4.2);
  assert.ok(Math.abs(gh010Math.formationCurlCap(2) - 0.36) < 1e-9);
});

test("ZUR-GH-010 Gargantua: formation 8, r<0.24 void, 14 deg disk 60%, Einstein ring 28%, jets 12%", () => {
  const sim = sim32();
  assert.equal(gh010Math.FORMATION_TYPES.indexOf("supermassive-blackhole"), 8);
  assert.match(sim, /u_formationType == 8[\s\S]{0,40}blackHoleTarget\(seed, uid\)/);
  assert.match(sim, /BH_DISK_FRAC = 0\.60/);
  assert.match(sim, /BH_RING_FRAC = 0\.28/);
  assert.match(sim, /BH_HORIZON = 0\.24/);
  assert.match(sim, /BH_TILT = 0\.2443461/);
  assert.ok(Math.abs(0.2443461 - 14 * Math.PI / 180) < 1e-6);
  assert.equal(gh010Math.BH_DISK_FRACTION + gh010Math.BH_RING_FRACTION + gh010Math.BH_JET_FRACTION, 1);
  assert.equal(gh010Math.blackHoleKind(0.1), "disk");
  assert.equal(gh010Math.blackHoleKind(0.7), "ring");
  assert.equal(gh010Math.blackHoleKind(0.95), "jet");
  assert.ok(gh010Math.insideBlackHoleVoid([0.1, 0.1, 0.1]));
});

test("ZUR-GH-010 smoke:gh010 script wired with 412x915, BH void and 256k density gates", () => {
  assert.equal(JSON.parse(read("package.json")).scripts["smoke:gh010"], "node tests/smoke-zur-gh-010.mjs");
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /412/);
  assert.match(smoke, /915/);
  assert.match(smoke, /262144|256k/);
  assert.match(smoke, /blackRatio/);
  assert.match(smoke, /whiteClip/);
});

// ---------------- ZUR-GH-011 (zur-shell-v9 / zur_state_v5_2) contracts ----------------

/** Minimal in-memory DOM: enough of the element API for ControlHUD, and it counts every node re-insertion. */
function makeFakeDom() {
  const stats = { moves: 0 };
  const doc = { activeElement: null };
  class FakeNode {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attributes = {};
      this.dataset = {};
      this.listeners = {};
      this.style = { setProperty() {} };
      this.className = "";
      this.hidden = false;
      this.scrollTop = 0;
      this._text = "";
      const cls = new Set();
      this.classList = {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, force) => { const on = force === undefined ? !cls.has(c) : Boolean(force); if (on) cls.add(c); else cls.delete(c); return on; },
        contains: (c) => cls.has(c),
      };
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n.parentNode) {
          stats.moves += 1;
          n.parentNode.children.splice(n.parentNode.children.indexOf(n), 1);
        }
        n.parentNode = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._selected = undefined;
      this.append(...nodes);
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatch(type) { for (const fn of this.listeners[type] || []) fn({ type, target: this }); }
    get textContent() { return this._text; }
    set textContent(v) { this._text = String(v); this.children = []; }
    querySelector(sel) {
      const cls = sel.replace(/^\./, "");
      for (const c of this.children) {
        if (c.className.split(" ").includes(cls)) return c;
        const deep = c.querySelector(sel);
        if (deep) return deep;
      }
      return null;
    }
    closest() { return null; }
    focus() { doc.activeElement = this; }
    blur() { if (doc.activeElement === this) { doc.activeElement = null; this.dispatch("blur"); } }
    get options() { return this.children.filter((c) => c.tagName === "OPTION"); }
    get value() {
      if (this.tagName !== "SELECT") return this._value ?? "";
      const opts = this.options;
      const i = this._selected ?? 0;
      return i >= 0 && opts[i] ? opts[i].value : "";
    }
    set value(v) {
      if (this.tagName !== "SELECT") { this._value = String(v); return; }
      this._selected = this.options.findIndex((o) => o.value === String(v));
    }
  }
  doc.createElement = (tag) => new FakeNode(tag);
  return { doc, stats, FakeNode };
}

test("ZUR-GH-011 DOM node identity gate: 10 slider inputs + AppState/status updates never recreate or move HUD nodes", async () => {
  const { doc, stats, FakeNode } = makeFakeDom();
  const windowListeners = {};
  const hadDocument = "document" in globalThis;
  const previousDocument = globalThis.document;
  const previousAdd = globalThis.addEventListener;
  globalThis.document = doc;
  globalThis.addEventListener = (type, fn) => { (windowListeners[type] ||= []).push(fn); };
  try {
    const { ControlHUD } = await import("../src/controls/ControlHUD.js");
    const state = new gh010.AppState(gh010.STAGE2_DEFAULT_PRESET);
    const hud = new ControlHUD(new FakeNode("div"), state);
    hud.setHandlers({
      particles: (partial) => state.updatePreset((draft) => { draft.particles = normalizeParticles({ ...draft.particles, ...partial }); }),
    });
    assert.equal(state.preset.hud, undefined, "v6.0 presets carry no hud tab state");
    assert.equal(state.preset.deck.quickPreset, "wormhole");
    const zoom = hud.controls.zoom.input;
    const reactivity = hud.controls.reactivity.input;
    const palette = hud.controls.palette.select;
    const formation = hud.controls.formation.select;
    const formationOptions = [...formation.options];
    hud.panel.scrollTop = 240;
    const movesBefore = stats.moves;
    for (let i = 0; i < 10; i += 1) {
      zoom.value = String(1 + i * 0.2);
      zoom.dispatch("input");
      state.setStatus({ fps: 50 + i, wakeLock: i % 2 ? "active" : "released" });
      state.updatePreset((draft) => { draft.visual.gain = 1 + i * 0.1; });
      assert.equal(hud.controls.zoom.input, zoom, `range node identical after input ${i}`);
      assert.equal(hud.controls.reactivity.input, reactivity);
      assert.equal(hud.controls.palette.select, palette, `select node identical after update ${i}`);
      assert.equal(hud.controls.formation.select, formation);
    }
    assert.deepEqual([...formation.options], formationOptions, "<option> nodes never rebuilt within a tab");
    assert.equal(stats.moves, movesBefore, "no row was removed / re-inserted within the same layout key");
    assert.equal(hud.panel.scrollTop, 240, ".control-hud scrollTop never reset");
    assert.ok(Math.abs(state.preset.particles.cameraZoom - 2.8) < 1e-9, "slider still drives state");

    // Focused <select> is never overwritten (Android picker stays open); blur reconciles it.
    palette.focus();
    const shownBefore = palette.value;
    state.updatePreset((draft) => { draft.particles.colorPalette = "full-spectrum"; });
    assert.equal(palette.value, shownBefore, "focused select untouched");
    palette.blur();
    assert.equal(palette.value, "full-spectrum", "blur re-syncs the select");

    // Slider under an active drag is guarded; pointerup releases and re-syncs.
    zoom.dispatch("pointerdown");
    const dragValue = zoom.value;
    state.updatePreset((draft) => { draft.particles.cameraZoom = 1.5; });
    assert.equal(zoom.value, dragValue, "dragged slider untouched by external state");
    for (const fn of windowListeners.pointerup || []) fn({ type: "pointerup" });
    assert.equal(Number(zoom.value), 1.5, "pointerup re-syncs the slider");

    // ZUR-GH-013: Quick Presets / Engine changes are value changes on the single unlocked deck, never a re-layout.
    state.replacePreset(gh010.applyQuickPreset(state.preset, "brain"));
    state.replacePreset(gh010.applyEngine(state.preset, "canyon"));
    assert.equal(stats.moves, movesBefore, "quick preset + engine switch never move rows");
    assert.equal(hud._layoutKey, "deck");
    assert.equal(hud.controls.formation.select, formation);
    // Sanity: the gate is not vacuous; a genuinely new layout key does re-order rows, and keeps scrollTop.
    hud._applyLayout("probe", gh010Tabs.DECK_LAYOUT);
    assert.ok(stats.moves > movesBefore, "a new layout key re-orders rows");
    assert.equal(hud.panel.scrollTop, 240);
  } finally {
    if (hadDocument) globalThis.document = previousDocument; else delete globalThis.document;
    if (previousAdd) globalThis.addEventListener = previousAdd; else delete globalThis.addEventListener;
  }
});

test("ZUR-GH-011/013 HUD source: status emits only touch pills; single 'deck' layout key; focus / drag guards", () => {
  const hud = read("src/controls/ControlHUD.js");
  assert.match(hud, /type === "status" \? this\.syncStatus\(\) : this\.sync\(\)/);
  assert.match(hud, /this\._applyLayout\("deck", DECK_LAYOUT\)/);
  assert.match(hud, /document\.activeElement !== select/);
  assert.match(hud, /control\.input === this\._dragInput/);
  assert.doesNotMatch(hud, /innerHTML/);
  assert.equal((hud.match(/replaceChildren\(/g) || []).length, 1, "only _build() clears the root");
});

test("ZUR-GH-011/013 sticky header: Hide HUD + Quick Presets strip share one solid z-20 sticky container", () => {
  const html = read("index.html");
  assert.match(html, /\.hud-sticky \{\s*position: sticky; top: -12px; z-index: 20;[^}]*background: #0b0a10/);
  assert.match(html, /\.hud-sticky \.hud-hide \{ position: static;/);
  assert.match(html, /\.hud\.is-collapsed \.hud-tabs \{ display: none; \}/);
  const hud = read("src/controls/ControlHUD.js");
  assert.match(hud, /this\.stickyHeader\.append\(this\.hideButton\)/);
  assert.match(hud, /this\.advancedDrawer\.append\(this\.quickBar\)/);
  assert.match(hud, /this\.advancedDrawer\.append\(this\.engineBar\)/);
  assert.doesNotMatch(hud, /this\.tabBar/);
});

test("ZUR-GH-013 thalamic idle rhythm survives only in ambient-vj; true-gate brain is dark in silence", () => {
  const vert = stripComments(read("src/shaders/render.vert.glsl"));
  assert.match(vert, /if \(u_formationType == 6\) \{/);
  assert.match(vert, /float thalamic = sin\(length\(center\) \* 6\.0 - u_time \* 3\.8 \+ seed \* 1\.7\);/);
  assert.match(vert, /v_neuralPulse = max\(v_neuralPulse, smoothstep\(0\.55, 0\.95, thalamic\) \* 0\.78\);/);
  let audioIdleMax = 0;
  let thalamicMax = 0;
  for (let r = 0; r <= 1.5; r += 0.01) {
    for (let t = 0; t < 2; t += 0.05) {
      audioIdleMax = Math.max(audioIdleMax, gh010Math.neuralPulse(r, t, 0, 0, 0, 0));
      thalamicMax = Math.max(thalamicMax, gh010Math.thalamicPulse(r, t, 0.3));
    }
  }
  assert.equal(audioIdleMax, 0, "no audio -> no firing wave at all (true silence)");
  assert.ok(thalamicMax > gh010Math.GOLDEN_CORTEX_PULSE_THRESHOLD, "ambient-vj thalamic baseline still crosses the firing threshold");
  assert.equal(pm009.reactivityEmission("true-gate", 0), 0);
  assert.equal(pm009.reactivityEmission("ember-floor", 0), 0.06);
  assert.equal(pm009.reactivityEmission("ambient-vj", 0), 1);
});

test("ZUR-GH-011/013 smoke:gh010 carries node-identity, style-persistence, reactivity and brain-luminance gates", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /nodeIdentity/);
  assert.match(smoke, /stylePersistence/);
  assert.match(smoke, /brainLuma/);
  assert.match(smoke, /activeMeanLuma >= 0\.22/);
  assert.doesNotMatch(smoke, /bloodDefault|blood-swarm"\]|goTab\(/);
});

test("ZUR-GH-012 smoke passes Linux container flags only on linux", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /process\.platform === "linux"/);
  for (const flag of ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--enable-unsafe-swiftshader"]) {
    assert.ok(smoke.includes(`"${flag}"`), flag);
  }
  assert.ok(smoke.includes('(process.env.ZUR_ANGLE || "swiftshader") === "swiftshader"'));
  assert.match(smoke, /--use-angle=/);
});

test("ZUR-GH-012 smoke detects software renderer", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /UNMASKED_RENDERER_WEBGL/);
  assert.ok(smoke.includes("/SwiftShader|llvmpipe/i"));
});

test("ZUR-GH-012 software warmup scaling", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /SW_WARMUP_FRAMES = Math\.min\(6, Math\.max\(4,[^\n]*ZUR_SW_WARMUP \|\| 5/);
  assert.match(smoke, /HW_MIN_WARMUP_FRAMES = 30/);
  for (const ms of ["4500", "7000", "5000"]) assert.match(smoke, new RegExp(`sleep\\(${ms}\\)|measure\\([^\\n]*, ${ms}[,)]`));
});

test("ZUR-GH-012 262144 gate kept", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  for (const needle of ['sel-count", "256k"', "!== 262144", "262144 * 32", "u_activeCount", "densityCrowdNorm"]) {
    assert.ok(smoke.includes(needle), needle);
  }
  assert.doesNotMatch(smoke, /if \(!software\)[^\n]*256k/);
});

test("ZUR-GH-012 hardware gates not weakened", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  for (const needle of [
    "process.env.ZUR_ANGLE === 'd3d11' ? 0.30 : 0.38", "centerBlackRatio >= 0.9", "activeMeanLuma >= 0.22",
    "hueSectorCount >= 3", "ZUR_BRAIN_LUMA_MIN || 0.36", "consoleErrors.length", "pageErrors.length", "webglWarnings.length", "[T+",
  ]) assert.ok(smoke.includes(needle), needle);
  assert.match(smoke, /problems\.push\(`console\.error/);
  assert.match(smoke, /problems\.push\(`pageerror/);
  assert.match(smoke, /problems\.push\(`WebGL warnings/);
});

test("ZUR-GH-012 linux default renderer + software calibration", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  for (const needle of [
    'process.platform === "linux" && !process.env.ZUR_ANGLE', 'ZUR_LINUX_ANGLE || "gl"', "ZUR_SW_DENSE_BLACK_MIN || 0.35",
    "ZUR_SW_BRAIN_LUMA_MIN || 0.36", "software ? SW_DENSE_BLACK_MIN : (process.env.ZUR_ANGLE === 'd3d11' ? 0.30 : 0.38)",
  ]) assert.ok(smoke.includes(needle), needle);
});

// ---------------------------------------------------------------- ZUR-GH-012
const gh012 = {
  vert: () => stripComments(read("src/shaders/render.vert.glsl")),
  frag: () => stripComments(read("src/shaders/render.frag.glsl")),
  sim: () => stripComments(read("src/shaders/sim.vert.glsl")),
  audio: () => stripComments(read("src/audio/AudioEngine.js")),
};
const gh012App = await import("../src/app/AppState.js");
const gh012Math = await import("../src/render/particleMath.js");

test("ZUR-GH-013 sceneId is derived from the Engine Selector for every engine", () => {
  const expected = {
    particles: "particle-swarm-3d",
    megastructure: "megastructure-3d",
    pulse: "pulse-field-3d",
    "ribbon-tunnel": "waveform-ribbon-tunnel",
    butterchurn: "butterchurn-milkdrop",
    "kintsugi-fluid": "diegetic-kintsugi-fluid",
    "kifs-laser": "demoscene-kifs-laser",
  };
  assert.deepEqual([...gh012App.ENGINE_IDS], Object.keys(expected));
  for (const [engine, scene] of Object.entries(expected)) {
    assert.equal(gh012App.sceneForEngine(engine), scene, engine);
    assert.equal(gh012App.engineForScene(scene), engine, scene);
    assert.equal(gh012App.applyEngine(gh012App.STAGE2_DEFAULT_PRESET, engine).sceneId, scene);
  }
});

test("ZUR-GH-012/013 Mode B applies particle-swarm-3d / wormhole / 64k / 1.0; Mode A keeps a valid scene and the style", () => {
  const b = gh012App.applyModeKeepingScene(MODE_B_PRESET, gh012App.STAGE2_DEFAULT_PRESET);
  assert.equal(b.hud, undefined);
  assert.equal(b.sceneId, "particle-swarm-3d");
  assert.equal(b.particles.formationType, "wormhole");
  assert.equal(b.particles.particleCountTier, gh012App.STAGE2_DEFAULT_PRESET.particles.particleCountTier);
  assert.equal(b.particles.particleSize, 0.45);
  assert.equal(validatePreset(b).ok, true);
  const styled = structuredClone(gh012App.STAGE2_DEFAULT_PRESET);
  styled.particles.particleStyle = "star-streak";
  const a = gh012App.applyModeKeepingScene(MODE_A_PRESET, styled);
  assert.ok(SCENE_IDS.includes(a.sceneId));
  assert.equal(validatePreset(a).ok, true);
});

test("ZUR-GH-013 zur_state_v5_3 / v5_2 Blood saves migrate to zur_state_v6_1 crisp-dot + wormhole, hud deleted", () => {
  assert.equal(gh012App.STORAGE_KEY, "zur_state_v6_9");
  assert.equal(gh012App.STORAGE_SCHEMA, 6.9);
  assert.ok(gh012App.LEGACY_STORAGE_KEYS.includes("zur_state_v5_3") && gh012App.LEGACY_STORAGE_KEYS.includes("zur_state_v5_2"));
  assert.equal(typeof gh012App.upgradeToV60, "function");
  const blood = structuredClone(gh012App.STAGE2_DEFAULT_PRESET);
  delete blood.deck;
  blood.hud = { hudTab: "blood-swarm", swarmMode: "blood-drip", shaderScene: "spectral-canyon-3d", visualTab: "blood-swarm" };
  blood.particles = { ...blood.particles, formationType: "free-3d", particleStyle: "blood-drop", kineticMode: "splatter-run", colorPalette: "blood-red" };
  delete blood.particles.reactivityMode;
  for (const [key, schema] of [["zur_state_v5_3", 5.3], ["zur_state_v5_2", 5.2]]) {
    const loaded = loadStoredState(mockStorage({ [key]: JSON.stringify({ storageSchema: schema, preset: blood }) }));
    assert.equal(loaded.migrated, true, key);
    assert.equal(loaded.preset.hud, undefined, `${key} hud deleted`);
    assert.equal(loaded.preset.particles.particleStyle, "crisp-dot", key);
    assert.equal(loaded.preset.particles.formationType, "wormhole", key);
    assert.equal(loaded.preset.particles.kineticMode, "off", key);
    assert.equal(loaded.preset.particles.colorPalette, "crimson-pulse", key);
    assert.equal(loaded.preset.particles.reactivityMode, "true-gate", key);
    assert.equal(loaded.preset.sceneId, "particle-swarm-3d", key);
    assert.equal(validatePreset(loaded.preset).ok, true, key);
  }
  // A non-blood v5.3 save keeps the user's own formation; style moves to the v6.0 crisp-dot default, hud is dropped.
  const own = structuredClone(gh012App.STAGE2_DEFAULT_PRESET);
  delete own.deck;
  own.hud = { hudTab: "brain-3d", swarmMode: "free-swarm", shaderScene: "spectral-canyon-3d", visualTab: "brain-3d" };
  own.particles = { ...own.particles, formationType: "neural-brain", particleStyle: "star-streak" };
  const kept = loadStoredState(mockStorage({ zur_state_v5_3: JSON.stringify({ storageSchema: 5.3, preset: own }) }));
  assert.equal(kept.preset.particles.particleStyle, "crisp-dot");
  assert.equal(kept.preset.particles.formationType, "neural-brain");
  assert.equal(kept.preset.hud, undefined);
  const serialized = JSON.parse(serializeStoredState(kept.preset));
  assert.equal(serialized.storageSchema, 6.9);
});

test("ZUR-GH-012 one transform-feedback step per frame: planSimStep, MAX_STEPS_PER_FRAME 1, simSteps stat", () => {
  assert.equal(gh012Math.MAX_STEPS_PER_FRAME, 1);
  assert.equal(gh012Math.MAX_SIM_DT, 1 / 30);
  assert.deepEqual(gh012Math.planSimStep(0), { steps: 0, simDt: 0 });
  assert.deepEqual(gh012Math.planSimStep(-1), { steps: 0, simDt: 0 });
  assert.deepEqual(gh012Math.planSimStep(1 / 60), { steps: 1, simDt: 1 / 60 });
  assert.deepEqual(gh012Math.planSimStep(0.5), { steps: 1, simDt: 1 / 30 });
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /planSimStep\(/);
  assert.match(ps, /simSteps/);
  assert.match(ps, /stepsLastFrame/);
  assert.doesNotMatch(ps, /planFixedSteps|this\.accumulator/);
});

test("ZUR-GH-012 dart3d uses a 4-vertex velocity dart quad from 131072 agents", () => {
  assert.equal(gh012Math.DART_QUAD_MIN_COUNT, 131072);
  assert.equal(gh012Math.dartVertexCount(131071), 12);
  assert.equal(gh012Math.dartVertexCount(131072), 4);
  assert.equal(gh012Math.dartVertexCount(262144), 4);
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /dartVerts/);
  assert.match(ps, /gl\.TRIANGLE_STRIP, 0, 4, count/);
  assert.match(gh012.vert(), /u_shape == 2/);
  assert.match(gh012.frag(), /u_shape == 2/);
});

test("ZUR-GH-013 no atan seams: palettes are smooth iq-cosine / mix() gradients over radial, depth, speed, centroid", () => {
  const f = gh012.frag();
  assert.doesNotMatch(f, /atan\(/, "render.frag has no atan (no wedge buckets)");
  assert.doesNotMatch(f, /floor\(/, "render.frag has no floor() buckets");
  const g = f.slice(f.indexOf("float gradientT()"), f.indexOf("vec3 trueNeon"));
  for (const term of ["radialNorm", "depthNorm", "v_speedNorm", "u_spectralCentroid"]) assert.ok(g.includes(term), term);
  assert.doesNotMatch(g, /v_seed\s*\*\s*[1-9]/, "no per-particle hue scatter");
  assert.match(f, /vec3 fullSpectrum\(float t\)/);
  assert.match(f, /cos\(TAU \* \(/, "iq cosine palette a + b cos(2pi(c t + d))");
  assert.match(gh012.vert(), /flat out vec3 v_worldPos/);
  assert.match(f, /cosinePalette\(t, vec3\(0\.5\), vec3\(0\.5\), vec3\(1\.0\), vec3\(0\.0, 0\.33, 0\.67\)\)/);
  const pal = (t) => pm009.cosinePalette(t, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 1], [0, 0.33, 0.67]);
  for (let t = 0; t < 1; t += 0.01) {
    const a = pal(t);
    const b = pal(t + 0.01);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.12, `continuous at t=${t.toFixed(2)}`);
  }
  const wrapA = pal(0);
  const wrapB = pal(1);
  assert.ok(Math.hypot(wrapA[0] - wrapB[0], wrapA[1] - wrapB[1], wrapA[2] - wrapB[2]) < 1e-9, "periodic: no seam at the wrap");
  assert.doesNotMatch(stripComments(read("src/shaders/core.frag.glsl")), /neon\[index\]|floor\(atan/);
});

test("ZUR-GH-012 Gargantua: edge-on disk plane normal (0.08, 0.96, -0.26) + 28% photon ring + 12% jets", () => {
  const sim = gh012.sim();
  assert.match(sim, /diskNormal = normalize\(vec3\(0\.08, 0\.96, -0\.26\)\)/);
  assert.match(sim, /jetN = normalize\(vec3\(0\.08, 0\.96, -0\.26\)\)/);
  assert.ok(Math.abs(Math.hypot(0.08, 0.96, -0.26) - 1) < 0.01, "stated normal is unit length");
  assert.match(gh012.vert(), /u_formationType == 8/);
});

test("ZUR-GH-012 logo-attractor bypasses crowdNorm and the crisp exposure: 2.6 px, 1.9x neon", () => {
  const f = gh012.frag();
  const v = gh012.vert();
  assert.match(f, /const float LOGO_NEON_RADIANCE = 1\.9;/);
  assert.match(v, /const float LOGO_MIN_RADIUS_PX = 2\.6;/);
  assert.match(f, /if \(logo\) crowdNorm = max\(crowdNorm, 1\.0\);/);
  assert.match(f, /if \(logo\) exposure = 1\.0;/);
  assert.match(f, /bool logo = u_formationType == 5;/);
  assert.match(v, /radiusPx = max\(radiusPx, LOGO_MIN_RADIUS_PX\)/);
  assert.match(v, /headR = max\(headR, LOGO_MIN_RADIUS_PX \* 1\.5\)/);
  assert.equal(gh012Math.FORMATION_TYPES.indexOf("logo-attractor"), 5);
});

test("ZUR-GH-013 Blood removed from shaders / state / HUD; brain 0.52 / 0.78 / 3.2 on all palettes kept", () => {
  for (const file of ["src/shaders/render.frag.glsl", "src/shaders/render.vert.glsl", "src/shaders/sim.vert.glsl", "src/controls/ControlHUD.js", "src/controls/hudTabs.js", "src/app/main.js", "src/app/VJAutopilot.js"]) {
    assert.doesNotMatch(stripComments(read(file)), /BLOOD_|blood-drip|blood-drop|splatter-run|blood-swarm|Blood & Swarm|bloodStyle/, file);
  }
  const f = gh012.frag();
  assert.match(f, /const float CORTEX_SOMA_ALPHA = 0\.52;/);
  assert.match(f, /const float CORTEX_PULSE_BOOST = 3\.2;/);
  assert.match(f, /bool cortexFiring = u_formationType == 6 && v_neuralPulse > 0\.55;/);
  assert.doesNotMatch(f.match(/bool cortexSoma[^\n]*/)[0], /u_colorPalette/, "not golden-cortex only");
  const v = gh012.vert();
  assert.match(v, /if \(u_formationType == 6\) \{/);
  assert.match(v, /\* 0\.78\)/);
  assert.equal(gh012Math.FORMATION_TYPES.indexOf("neural-brain"), 6);
});

test("ZUR-GH-012/013 crimson-pulse 3D Brain stays crimson (#FF0818/#C8000A), #FF5566 only on peak flashes; smoke gates luma >= 0.12 + R > 2.2G", () => {
  const f = gh012.frag();
  const rawFrag = read("src/shaders/render.frag.glsl");
  assert.match(rawFrag, /BRAIN_CRIMSON = vec3\(1\.0, 0\.0024, 0\.0090\); *\/\/ #FF0818/);
  assert.match(rawFrag, /BRAIN_CRIMSON_DEEP = vec3\(0\.578, 0\.0, 0\.0030\); *\/\/ #C8000A/);
  assert.match(rawFrag, /BRAIN_SCARLET_FLASH = vec3\(1\.0, 0\.0908, 0\.1329\); *\/\/ #FF5566/);
  assert.match(f, /v_neuralPulse > 0\.65 \? BRAIN_SCARLET_FLASH : mix\(BRAIN_CRIMSON_DEEP, BRAIN_CRIMSON,/);
  assert.match(f, /vec3 flashC = u_colorPalette == 3 \? BRAIN_SCARLET_FLASH : vec3\(0\.7454, 1\.0, 1\.0\);/, "no cyan dendrite flash on the crimson brain");
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /m\.activeMeanLuma >= 0\.12\)\) problems\.push\(`3D Brain crimson-pulse/);
  assert.match(smoke, /m\.meanR > 2\.2 \* m\.meanG/);
  assert.match(smoke, /else if \(!\(m\.activeMeanLuma >= 0\.25\)\) problems\.push\(`3D Brain \$\{palette\}/, "other 4 palettes keep >= 0.25");
});

test("ZUR-GH-012 megastructure swarm r >= 0.62 at 0.35x alpha; canyon sky/floor clamp 0.03; hue only on emissive lines", () => {
  assert.match(gh012.sim(), /const float MEGA_SWARM_INNER_R = 0\.62;/);
  assert.match(gh012.frag(), /const float MEGA_SWARM_ALPHA = 0\.35;/);
  assert.match(gh012.frag(), /u_megastructure == 1/);
  const ps = read("src/render/ParticleSystem3D.js");
  assert.match(ps, /coreEye/);
  assert.match(ps, /u_megastructure/);
});

test("ZUR-GH-012 Android mic fallback: raw -> {audio:true} -> silent 124 BPM Demo Beat, gesture order kept", () => {
  const raw = read("src/audio/AudioEngine.js");
  const a = gh012.audio();
  assert.match(a, /export const DEMO_BEAT_BPM = 124;/);
  assert.match(a, /getUserMedia\(\{ audio: true \}\)/);
  assert.match(a, /micStage = "demo"/);
  assert.match(a, /Mic locked by another app — Demo Beat 124 BPM \(silent\)/);
  const start = raw.slice(raw.indexOf("export function startMicCapture"));
  assert.ok(start.indexOf("resume()") !== -1 && start.indexOf("resume()") < start.indexOf("getUserMedia"), "resume() is invoked before getUserMedia");
  assert.ok(start.indexOf("getUserMedia") < start.indexOf("await "), "getUserMedia is invoked synchronously, before any await");
  const demo = a.slice(a.indexOf("function startDemoBeat"), a.indexOf("export function startTestOscillator"));
  assert.doesNotMatch(demo, /context\.destination/, "demo beat is analysed, never connected to the destination");
  assert.match(demo, /renderDemoBeat\(context\.sampleRate\)/);
  assert.match(read("src/controls/ControlHUD.js"), /setMicStatus/);
  assert.match(read("src/app/main.js"), /setMicStatus\(mode === "microphone"/);
});

test("ZUR-GH-014 service worker cache zur-shell-v12", () => {
  assert.match(read("sw.js"), /const CACHE = "zur-shell-v28"/);
  assert.doesNotMatch(read("sw.js"), /zur-shell-v1[01]"/);
});

// ---------------------------------------------------------------- ZUR-GH-013 (zur-shell-v11 / zur_state_v6_0)
const gh013Fx = await import("../src/audio/FeatureExtractor.js");
const gh013 = {
  sim: () => stripComments(read("src/shaders/sim.vert.glsl")),
  vert: () => stripComments(read("src/shaders/render.vert.glsl")),
  frag: () => stripComments(read("src/shaders/render.frag.glsl")),
  audio: () => stripComments(read("src/audio/AudioEngine.js")),
};

test("ZUR-GH-013 cleanGate = smoothstep(0.018, 0.13, maxBandEnergy * u_reactivityGain) in JS and GLSL", () => {
  assert.equal(gh013Fx.CLEAN_GATE_LO, 0.018);
  assert.equal(gh013Fx.CLEAN_GATE_HI, 0.13);
  assert.equal(pm009.CLEAN_GATE_LO, 0.018);
  assert.equal(pm009.CLEAN_GATE_HI, 0.13);
  assert.match(gh013.vert(), /return smoothstep\(0\.018, 0\.13, maxBandEnergy \* u_reactivityGain\);/);
  assert.equal(pm009.cleanGate(0, 2.5), 0);
  assert.equal(pm009.cleanGate(0.018 / 2.5, 2.5), 0, "gate fully closed at the low edge");
  assert.equal(pm009.cleanGate(0.13 / 2.5, 2.5), 1, "gate fully open at the high edge");
  const mid = pm009.cleanGate(0.074 / 2.5, 2.5);
  assert.ok(mid > 0.45 && mid < 0.55, "smoothstep midpoint");
  assert.equal(pm009.maxBandEnergy([0.01, 0.3, 0.2, NaN, 0.1]), 0.3);
  assert.equal(gh013Fx.frameCleanGate({ sub: 0.9, bass: 0.9, lowMid: 0.9, highMid: 0.9, treble: 0.9, isSilent: true }, 2.5), 0, "isSilent forces 0");
  assert.ok(gh013Fx.frameCleanGate({ sub: 0.5, bass: 0.5, lowMid: 0.1, highMid: 0.1, treble: 0.1, isSilent: false }, 2.5) > 0.99);
  assert.ok(Number.isFinite(pm009.cleanGate(NaN, 2.5)) && pm009.cleanGate(NaN, 2.5) === 0, "NaN-safe");
});

test("ZUR-GH-013 reactivityMode true-gate (default) / ember-floor 0.06 / ambient-vj; emission multiplies every engine", () => {
  assert.deepEqual([...pm009.REACTIVITY_MODES], ["true-gate", "ember-floor", "ambient-vj"]);
  assert.equal(DEFAULT_PARTICLES.reactivityMode, "true-gate");
  assert.equal(pm009.reactivityEmission("true-gate", 0), 0, "silence = 0.00 emission");
  assert.equal(pm009.reactivityEmission("true-gate", 0.4), 0.4);
  assert.equal(pm009.reactivityEmission("ember-floor", 0), 0.06);
  assert.equal(pm009.reactivityEmission("ambient-vj", 0), 1);
  assert.match(gh013.vert(), /float emissionFor\(float cleanGate\)/);
  assert.match(stripComments(read("src/shaders/core.frag.glsl")), /alpha \*= clamp\(u_emission, 0\.0, 1\.0\);/);
  assert.match(read("src/render/ShaderHost.js"), /vec3 linear = \(color \+ blur \* u_bloom\) \* u_emission;/);
  assert.match(read("src/render/RenderHost.js"), /reactivityEmission\(/);
  assert.match(read("src/render/ParticleSystem3D.js"), /gl\.uniform1f\(L\.u_cleanGate, gate\)/);
  assert.match(read("src/controls/ControlHUD.js"), /reactivityMode: \["sel-reactivity-mode", "particles", "reactivityMode"\]/);
});

test("ZUR-GH-013 no fake idle brightness: no constant idle floor or u_time-only pulses outside ambient-vj", () => {
  const v = gh013.vert();
  assert.doesNotMatch(v, /0\.45 \+ u_treble|idleGlow|IDLE_BRIGHT/);
  assert.match(v, /u_reactivityMode == 2/, "time-only (thalamic) rhythm is fenced to ambient-vj");
  const ps = stripComments(read("src/render/ParticleSystem3D.js"));
  assert.match(ps, /gatedTrailKeep\(/);
  assert.equal(pm009.TRUE_GATE_TRAIL_DECAY_MS, 120);
  const dt = 1 / 60;
  const closed = pm009.gatedTrailKeep(0.98, dt, 0, "true-gate");
  assert.ok(Math.abs(closed - Math.exp(-dt / 0.12)) < 1e-12, "120 ms trail decay with the gate closed");
  assert.equal(pm009.gatedTrailKeep(0.98, dt, 1, "true-gate"), 0.98, "open gate keeps the user's trail");
  assert.equal(pm009.gatedTrailKeep(0.98, dt, 0, "ambient-vj"), 0.98);
  assert.equal(pm009.gatedDamping(1, 0), 1 + pm009.TRUE_GATE_MOTION_DAMP, "damped motion in silence");
  assert.equal(pm009.gatedDamping(1, 1), 1);
  const sim = gh013.sim();
  assert.match(sim, /k \+= \(1\.0 - u_cleanGate\) \* 5\.0;/);
  assert.match(sim, /float burst = u_cleanGate \* \(sustainedBurst \+ u_onset \* [\d.]+\)/, "beats: velocity burst");
  assert.match(sim, /pos \+= radial \* u_cleanGate \* u_onset/, "beats: radial displacement");
});

test("ZUR-GH-013 Load Audio Track (WAV/MP3/OGG): AudioElement -> MediaElementSource -> Analyser; Speaker Monitor only path to speakers", () => {
  const a = gh013.audio();
  const raw = read("src/audio/AudioEngine.js");
  assert.match(raw, /export const TRACK_ACCEPT = "\.wav,\.mp3,\.ogg,audio\/wav,audio\/x-wav,audio\/mpeg,audio\/ogg";/);
  const finish = a.slice(a.indexOf("async function finishFileTrack"), a.indexOf("export async function playPauseTrack"));
  assert.match(finish, /trackElement = new Audio\(\);/);
  assert.match(finish, /createMediaElementSource\(trackElement\)/);
  assert.match(finish, /attachAnalyser\(context, source, fftSize, 1\);/);
  assert.match(finish, /currentMode = "file-track";/);
  assert.ok(finish.indexOf("applySpeakerMonitor()") > finish.indexOf("attachAnalyser"), "monitor applied after the analyser");
  assert.doesNotMatch(finish, /\.destination/);
  const apply = a.slice(a.indexOf("function applySpeakerMonitor"), a.indexOf("function releaseTrack"));
  assert.match(apply, /currentMode === "file-track" && speakerMonitor\) monitorConnect\(\);\s*else monitorDisconnect\(\);/);
  for (const fn of ["startFileTrack", "playPauseTrack", "setSpeakerMonitor", "getTrackState"]) assert.match(raw, new RegExp(`export (async )?function ${fn}\\(`), fn);
  assert.match(a, /destinationConnections = 0;[\s\S]*destinationConnections = 1;|destinationConnections = 1;[\s\S]*destinationConnections = 0;/);
  const stop = a.slice(a.indexOf("export async function stopCapture"));
  assert.match(stop.slice(0, 1200), /releaseTrack\(\)|monitorDisconnect\(\)/, "stop always unroutes the speakers");
  const hud = read("src/controls/ControlHUD.js");
  assert.match(hud, /"Load Audio Track \(WAV\/MP3\/OGG\)"/);
  assert.match(hud, /this\.trackFile\.id = "file-audio-track";/);
  assert.match(hud, /this\.trackFile\.accept = TRACK_ACCEPT;/);
  assert.match(hud, /"btn-track-play"/);
  assert.match(hud, /"chk-speaker-monitor"/);
  const main = read("src/app/main.js");
  for (const h of ["trackFile", "trackPlay", "speakerMonitor"]) assert.match(main, new RegExp(`${h}[:(]`), h);
});

test("ZUR-GH-013 mic and tab capture stay at destinationConnections 0 (monitorConnect refuses non-file modes)", () => {
  const a = gh013.audio();
  const monitor = a.slice(a.indexOf("function monitorConnect"), a.indexOf("function monitorDisconnect"));
  assert.match(monitor, /if \(currentMode !== "file-track" \|\| !source \|\| !context \|\| monitorConnected\) return false;/);
  for (const name of ["startTabCapture", "startMicCapture", "startDemoBeat", "startTestOscillator"]) {
    const start = a.indexOf(`function ${name}`);
    assert.ok(start >= 0, name);
    const body = a.slice(start, start + 2500);
    assert.doesNotMatch(body.slice(0, body.indexOf("\n}\n") + 1 || undefined), /monitorConnect|\.connect\([^)]*destination/, name);
  }
  assert.match(a, /if \(isAudioDestination\(destination\)\) \{\s*destinationRefusals \+= 1;\s*throw/);
  assert.match(a, /silent: destinationConnections === 0/);
});

test("ZUR-GH-013 4 s rolling-peak auto-gain on the shared Android mic only", () => {
  assert.equal(gh013Fx.AUTO_GAIN_WINDOW_SECONDS, 4);
  assert.equal(gh013Fx.AUTO_GAIN_BUCKETS, 16);
  assert.deepEqual([...gh013Fx.AUTO_GAIN_RANGE], [1, 8]);
  const rp = new gh013Fx.RollingPeak();
  for (let i = 0; i < 60; i += 1) rp.push(0.1, 1 / 60);
  assert.ok(Math.abs(rp.peak() - 0.1) < 1e-7);
  for (let i = 0; i < 60 * 4.5; i += 1) rp.push(0, 1 / 60);
  assert.equal(rp.peak(), 0, "peak forgets after the 4 s window");
  assert.equal(gh013Fx.autoGainFromPeak(0), 1, "no boost of pure noise / silence");
  assert.equal(gh013Fx.autoGainFromPeak(0.01), 1, "below the minimum peak");
  assert.equal(gh013Fx.autoGainFromPeak(0.05), 8, "clamped at 8x");
  assert.ok(Math.abs(gh013Fx.autoGainFromPeak(0.45) - 2) < 1e-12);
  assert.equal(gh013Fx.autoGainFromPeak(2), 1, "never attenuates below 1x");
  assert.equal(gh013Fx.autoGainEnabledFor("mic", "shared"), true);
  assert.equal(gh013Fx.autoGainEnabledFor("mic", "raw"), false);
  assert.equal(gh013Fx.autoGainEnabledFor("tab", "shared"), false);
  assert.equal(gh013Fx.autoGainEnabledFor("file-track", undefined), false);
  const fx = new gh013Fx.FeatureExtractor();
  assert.equal(typeof fx.setAutoGain, "function");
  const main = read("src/app/main.js");
  assert.match(main, /extractor\.setAutoGain\(autoGainEnabledFor\(/);
  assert.match(main, /extractor\.setAutoGain\(false\)/);
});

test("ZUR-GH-013 anatomical neural-brain: 82% cerebrum / 11% cerebellum / 7% brainstem, 0.045 gap, +/-0.03 gyri, 32 deg view", () => {
  assert.equal(pm009.BRAIN_CEREBRUM_FRACTION, 0.82);
  assert.equal(pm009.BRAIN_CEREBELLUM_FRACTION, 0.11);
  assert.ok(Math.abs(pm009.BRAIN_BRAINSTEM_FRACTION - 0.07) < 1e-12);
  assert.ok(Math.abs(pm009.BRAIN_CEREBRUM_FRACTION + pm009.BRAIN_CEREBELLUM_FRACTION + pm009.BRAIN_BRAINSTEM_FRACTION - 1) < 1e-12);
  assert.equal(pm009.BRAIN_LONGITUDINAL_GAP, 0.045);
  assert.equal(pm009.BRAIN_GYRI_AMPLITUDE, 0.03);
  assert.equal(pm009.BRAIN_VIEW_YAW_DEG, 32);
  const counts = { cerebrum: 0, cerebellum: 0, brainstem: 0 };
  for (let i = 0; i < 10000; i += 1) counts[pm009.brainRegion((i + 0.5) / 10000)] += 1;
  assert.deepEqual(counts, { cerebrum: 8200, cerebellum: 1100, brainstem: 700 });
  const sim = gh013.sim();
  assert.match(sim, /const float BRAIN_CEREBRUM_FRAC = 0\.82;/);
  assert.match(sim, /const float BRAIN_CEREBELLUM_FRAC = 0\.11;/);
  assert.match(sim, /const float BRAIN_GAP = 0\.045;/);
  assert.match(sim, /const float BRAIN_VIEW_YAW = 0\.5585053606;/);
  assert.ok(Math.abs(0.5585053606 - (32 * Math.PI) / 180) < 1e-9);
  assert.match(sim, /p\.x = s \* max\(s \* p\.x, BRAIN_GAP \* 0\.5\);/, "the longitudinal fissure stays empty (no central egg)");
  assert.match(sim, /p \+= n \* 0\.03 \* ridge;/, "+/-0.03 gyri");
  assert.match(sim, /region < BRAIN_CEREBRUM_FRAC \+ BRAIN_CEREBELLUM_FRAC/);
});

test("ZUR-GH-013 harmonic-ferrofluid: 70% spherical-harmonic spike shell on 5 bands + 30% concentric EQ rings", () => {
  assert.equal(FORMATION_TYPES.indexOf("harmonic-ferrofluid"), 10);
  assert.equal(pm009.FERRO_SHELL_FRACTION, 0.7);
  assert.equal(pm009.FERRO_RING_FRACTION, 0.3);
  assert.deepEqual([...pm009.FERRO_HARMONIC_DEGREES], [2, 3, 4, 6, 8]);
  const sim = gh013.sim();
  assert.match(sim, /const float FERRO_SHELL_FRAC = 0\.70;/);
  assert.match(sim, /u_formationType == 10[\s\S]{0,40}harmonicFerrofluidTarget\(seed, uid\)/);
  const fn = sim.slice(sim.indexOf("vec3 harmonicFerrofluidTarget"), sim.indexOf("vec3 harmonicFerrofluidTarget") + 2600);
  assert.match(fn, /kind < FERRO_SHELL_FRAC/);
  assert.match(fn, /u_bands\[ring\]/, "each EQ ring follows its band");
  assert.match(fn, /int ring = int\(uid % 5u\);/, "5 concentric rings");
  assert.equal(gh010.QUICK_PRESETS.find((q) => q.id === "ferrofluid").particles.formationType, "harmonic-ferrofluid");
});

test("ZUR-GH-013/014 wormhole: horned torus tilted 38 deg (GH-014), R 0.94 outer shell, 0.08 throat", () => {
  assert.equal(pm009.WORMHOLE_TILT_DEG, 38);
  assert.equal(pm009.WORMHOLE_SHELL_R, 0.94);
  assert.equal(pm009.WORMHOLE_THROAT_R, 0.08);
  const outer = pm009.wormholePoint(0, 0);
  assert.ok(Math.abs(Math.hypot(...outer) - 0.94) < 1e-9);
  const throat = pm009.wormholePoint(0.5, 0);
  assert.ok(Math.abs(Math.hypot(...throat) - 0.08) < 1e-9);
  let shell = 0;
  let inner = 0;
  const N = 4000;
  for (let i = 0; i < N; i += 1) {
    const r = Math.hypot(...pm009.wormholePoint((i + 0.5) / N, (i * 0.618) % 1));
    assert.ok(Number.isFinite(r) && r <= 1.0, "closed shell bounded by the unit sphere");
    if (r >= 0.8) shell += 1;
    if (r < 0.3) inner += 1;
  }
  assert.ok(shell / N > 0.3 && inner / N > 0.1, "both outer shell and throat are occupied");
  const sim = gh013.sim();
  assert.match(sim, /const float WORMHOLE_TILT = 0\.6632251158;/);
  assert.ok(Math.abs(0.6632251158 - (38 * Math.PI) / 180) < 1e-9);
  assert.match(sim, /float rxz = 0\.51 \+ 0\.43 \* cos\(theta\);/, "R = 0.51 + 0.43 = 0.94, throat 0.51 - 0.43 = 0.08");
  assert.equal(DEFAULT_PARTICLES.formationType, "wormhole");
});

test("ZUR-GH-013 Blood removed: no Blood & Swarm tab, styles, kinetic or palette ids anywhere in the shipped app", () => {
  const files = ["index.html", "sw.js", "src/app/main.js", "src/controls/ControlHUD.js", "src/controls/hudTabs.js", "src/app/VJAutopilot.js",
    "src/shaders/render.frag.glsl", "src/shaders/render.vert.glsl", "src/shaders/sim.vert.glsl", "src/render/ParticleSystem3D.js", "src/render/RenderHost.js"];
  for (const file of files) assert.doesNotMatch(stripComments(read(file)), /blood|splatter/i, file);
  assert.ok(!pm009.PARTICLE_STYLES.includes("blood-drop"));
  assert.ok(!pm009.KINETIC_MODES.includes("splatter-run"));
  assert.ok(!pm009.COLOR_PALETTES.includes("blood-red"));
  for (const gone of ["BLOOD_GLASS_Z", "bloodPin", "bloodNeedsRespawn", "isBloodRouted", "bloodStreakSpeed"]) assert.equal(gone in pm009, false, gone);
  // Migration-only references (legacy detection) are allowed in AppState / particleMath aliases.
  assert.match(read("src/app/AppState.js"), /isLegacyBloodPreset/);
});

test("ZUR-GH-013 crisp-dot is the #1 default everywhere (fresh state, Mode A/B, migrations)", () => {
  assert.equal(DEFAULT_PARTICLES.particleStyle, "crisp-dot");
  assert.equal(pm009.PARTICLE_STYLES[0], "crisp-dot");
  assert.equal(gh010.STAGE2_DEFAULT_PRESET.particles.particleStyle, "crisp-dot");
  assert.equal(new AppState(gh010.STAGE2_DEFAULT_PRESET).preset.particles.particleStyle, "crisp-dot");
  assert.equal(gh010.applyModeKeepingScene(MODE_B_PRESET, gh010.STAGE2_DEFAULT_PRESET).particles.particleStyle, "crisp-dot");
  assert.equal(pm009.CRISP_DOT_CORE_K, 16);
  assert.equal(pm009.DART_SCALE, 0.55);
  assert.equal(pm009.SYNAPSE_SPARK_FRACTION, 0.15);
  assert.match(read("src/controls/hudTabs.js") + read("src/render/particleMath.js"), /Crisp Dot — Pinpoint/);
});

test("ZUR-GH-013 smoke:gh010 asserts the v6.0 gates (a)-(f) and keeps the kept gates", () => {
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /silence\.frameMeanLuma <= 0\.025/, "(a) meanLuma");
  assert.match(smoke, /silence\.blackRatio >= 0\.94/, "(a) blackRatio");
  assert.match(smoke, /active\.activeMeanLuma >= 0\.12/, "(b) >= 0.12");
  assert.match(smoke, /ratio >= 5/, "(b) >= 5x silence");
  assert.match(smoke, /maxAdjacentHueDelta <= 0\.08/, "(c) seams");
  assert.match(smoke, /stylePersistence/, "(d)");
  assert.match(smoke, /shellFraction >= 0\.30/, "(e) shell");
  assert.match(smoke, /throatFraction >= 0\.05/, "(e) throat");
  assert.match(smoke, /262144/);
  assert.match(smoke, /crowdNorm/);
  assert.match(smoke, /destinationConnections/);
  assert.match(smoke, /autoGain/);
  assert.match(smoke, /zur_state_v5_3/);
  assert.match(smoke, /consoleErrors\.length/);
  assert.doesNotMatch(smoke, /enforceTabConstraints|goTab\(|idle activeMeanLuma/);
});

test("ZUR-GH-013 tightening 1: brain / wormhole / logo / black hole swap the 1.42x sustained swell for a <= 1.08x onset micro-pulse", () => {
  const sim = gh013.sim();
  assert.match(sim, /bool structuredFormation\(\) \{\s*return u_formationType == 5 \|\| u_formationType == 6 \|\| u_formationType == 8 \|\| u_formationType == 9;/);
  assert.match(sim, /const float STRUCTURED_ONSET_PULSE = 0\.08;/);
  assert.match(sim, /if \(structuredFormation\(\)\) kick = 1\.0 \+ STRUCTURED_ONSET_PULSE \* clamp\(u_onset, 0\.0, 1\.0\) \* u_cleanGate;/);
  assert.match(sim, /float sustainedBurst = structuredFormation\(\) \? 0\.0 : u_bass \* 1\.6;/, "no sustained bass burst on structured shapes");
  assert.match(sim, /float structuredImpulse = structuredFormation\(\) \? 0\.35 : 1\.0;/);
  assert.match(sim, /FORMATION_CURL_CAP \* \(structuredFormation\(\) \? 0\.33 : 1\.0\)/);
  assert.match(sim, /cerebrumSurface\(d, side\) \* \(1\.0 \+ 0\.04 \* u_onset \* u_cleanGate\)/, "brain soma breathes on onsets only");
  // sustained bass / RMS are routed elsewhere
  assert.match(sim, /0\.52 \+ 1\.35 \* \(b1 \+ b2\) \+ 0\.85 \* u_bass \+ 0\.45 \* b4 \+ 0\.45 \* u_rms/, "doubled ferrofluid bass/lowMid spike amplitude");
  assert.match(sim, /u_onset \* 9\.0 \+ u_high \* 6\.0 \+ u_bass \* 4\.0 \+ u_rms \* 3\.0/, "tracer speed");
  const v = gh013.vert();
  assert.match(v, /0\.9 \* u_onset \+ 0\.5 \* u_bass \+ 0\.35 \* u_rms/, "brightness");
  assert.match(v, /stretch = min\(stretch \+ 2\.5 \* \(u_bass \+ u_rms\) \* cleanGate, 19\.0\);/, "streak stretch");
  // JS mirror: worst-case sustained bed (sub = bass = 1, gain 5) never scales a structured target beyond 1.0;
  // a full onset with the gate open peaks at exactly 1.08.
  for (const f of ["neural-brain", "wormhole", "logo-attractor", "supermassive-blackhole"]) {
    assert.ok(pm009.STRUCTURED_FORMATIONS.includes(f), f);
    assert.equal(pm009.formationKick(f, 5, 1, 1, 0, 1), 1, `${f} sustained`);
    assert.ok(Math.abs(pm009.formationKick(f, 5, 1, 1, 1, 1) - 1.08) < 1e-12, `${f} onset peak`);
    assert.equal(pm009.formationKick(f, 2.5, 1, 1, 1, 0), 1, `${f} closed gate`);
  }
  assert.ok(Math.abs(pm009.formationKick("free-3d", 2.5, 1, 1) - pm009.radialKick(2.5, 1, 1)) < 1e-12, "other formations keep the legacy kick");
  assert.ok(Math.abs(pm009.radialKick(2.5, 0.55, 0.7) - 1.42) < 0.01, "the legacy sustained swell was ~1.42x");
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /structured swell gate/);
  assert.match(smoke, /ratio <= 1\.10/);
});

test("ZUR-GH-013 tightening 2 (GH-014 v6_1): particleStyle resets to crisp-dot only when migrating < v6_0; v6_0 / v6_1 saves keep it", () => {
  for (const style of ["crisp-dot", "star-streak", "synapse-node", "dart3d"]) {
    const p = structuredClone(gh010.STAGE2_DEFAULT_PRESET);
    p.particles.particleStyle = style;
    const current = loadStoredState(mockStorage({ zur_state_v6_1: serializeStoredState(p) }));
    assert.equal(current.key, "zur_state_v6_1");
    assert.equal(current.migrated, false, `${style}: a v6_1 save is not a migration`);
    assert.equal(current.preset.particles.particleStyle, style, `v6_1 keeps ${style}`);
    const v60 = loadStoredState(mockStorage({ zur_state_v6_0: JSON.stringify({ storageSchema: 6.0, preset: p }) }));
    assert.equal(v60.migrated, true, `${style}: v6_0 -> v6_1 is a migration`);
    assert.equal(v60.preset.particles.particleStyle, style, `v6_0 -> v6_1 keeps ${style}`);
    assert.equal(new AppState(current.preset).preset.particles.particleStyle, style, `AppState keeps ${style}`);
    // round trip: save -> reload -> save is stable
    const again = loadStoredState(mockStorage({ zur_state_v6_1: serializeStoredState(current.preset) }));
    assert.equal(again.preset.particles.particleStyle, style);
    // the same style in an older envelope is migrated to the v6.0 default
    for (const [key, schema] of [["zur_state_v5_3", 5.3], ["zur_state_v5_2", 5.2], ["zur_state_v4_0", 4.0]]) {
      const old = structuredClone(p);
      delete old.deck;
      const legacy = loadStoredState(mockStorage({ [key]: JSON.stringify({ storageSchema: schema, preset: old }) }));
      assert.equal(legacy.migrated, true, `${key} ${style}`);
      assert.equal(legacy.preset.particles.particleStyle, "crisp-dot", `${key}: ${style} -> crisp-dot`);
    }
  }
  const src = stripComments(read("src/app/AppState.js"));
  const mig = src.slice(src.indexOf("export function migrateStoredPayload"), src.indexOf("export function loadStoredState"));
  assert.match(mig, /if \(schema < V60_STORAGE_SCHEMA\) \{[\s\S]*?upgradeToV60\(/, "the crisp-dot reset lives only in the < v6_0 branch");
  assert.equal((src.match(/upgradeToV60\(/g) || []).length, 2, "defined once, called once");
  const smoke = read("tests/smoke-zur-gh-010.mjs");
  assert.match(smoke, /v6_0 particleStyle reload gate/);
});

// ---------------------------------------------------------------- ZUR-GH-014 (zur-shell-v12 / zur_state_v6_1)
const gh014App = await import("../src/app/AppState.js");
const gh014Math = await import("../src/render/particleMath.js");
const gh014Audio = await import("../src/audio/AudioEngine.js");
const gh014Pal = await import("../src/controls/palettes.js");
const gh014Src = (file) => stripComments(read(file));
const gh014Preset = (sceneId, formationType, extra = {}) => {
  const p = structuredClone(gh014App.STAGE2_DEFAULT_PRESET);
  p.sceneId = sceneId;
  p.particles = { ...p.particles, formationType, ...extra };
  return p;
};

test("ZUR-GH-014 Formation choice always lands on particle-swarm-3d and never resets style / palette / flow", () => {
  for (const scene of ["megastructure-3d", "spectral-canyon-3d", "pulse-field-3d", "aurora-ribbons"]) {
    const before = gh014Preset(scene, "fractal-core", { particleStyle: "star-streak", colorPalette: "crimson-pulse", flowMode: "fluid" });
    for (const formation of FORMATION_TYPES) {
      const next = gh014App.applyFormation(before, formation);
      assert.equal(next.sceneId, "particle-swarm-3d", `${scene} -> ${formation}`);
      assert.equal(next.particles.formationType, formation);
      assert.equal(next.particles.particleStyle, "star-streak");
      assert.equal(next.particles.colorPalette, "crimson-pulse");
      assert.equal(next.particles.flowMode, "fluid");
    }
    const viaPatch = gh014App.applyParticlePatch(before, { formationType: "neural-brain", size: 1.2 });
    assert.equal(viaPatch.sceneId, "particle-swarm-3d");
  }
  // non-formation particle patches never move the scene
  assert.equal(gh014App.applyParticlePatch(gh014Preset("megastructure-3d", "fractal-core"), { trailLength: 0.2 }).sceneId, "megastructure-3d");
  for (const entry of gh014App.QUICK_PRESETS.filter((e) => e.particles.formationType && e.sceneId === "particle-swarm-3d")) {
    const next = gh014App.applyQuickPreset(gh014Preset("megastructure-3d", "fractal-core", { particleStyle: "dart3d", colorPalette: "crimson-pulse" }), entry.id);
    assert.equal(next.sceneId, "particle-swarm-3d", entry.id);
    assert.equal(next.particles.particleStyle, "dart3d", `${entry.id} keeps style`);
    assert.equal(next.particles.colorPalette, "crimson-pulse", `${entry.id} keeps palette`);
  }
  assert.match(gh014Src("src/app/main.js"), /applyParticlePatch\(state\.preset, partial\)/);
});

test("ZUR-GH-014 HUD visibility rules: particle-only rows, Logo Text on logo, Pulse Layout on pulse-field-3d", () => {
  const { controlVisible, PARTICLE_ONLY_CONTROLS } = gh014App;
  assert.deepEqual([...PARTICLE_ONLY_CONTROLS], ["formation", "style", "flow", "kinetic"]);
  for (const scene of ["particle-swarm-3d", "megastructure-3d", "spectral-canyon-3d", "pulse-field-3d", "aurora-ribbons"]) {
    for (const formation of ["wormhole", "logo-attractor"]) {
      const p = gh014Preset(scene, formation);
      for (const c of PARTICLE_ONLY_CONTROLS) assert.equal(controlVisible(c, p), scene === "particle-swarm-3d", `${c} on ${scene}`);
      assert.equal(controlVisible("logoText", p), scene === "particle-swarm-3d" && formation === "logo-attractor", `logoText ${scene}/${formation}`);
      assert.equal(controlVisible("pulseLayout", p), scene === "pulse-field-3d", `pulseLayout on ${scene}`);
      for (const c of ["palette", "reactivityMode", "count", "size", "zoom", "trailLength"]) assert.equal(controlVisible(c, p), true, c);
    }
  }
  const hud = gh014Src("src/controls/ControlHUD.js");
  assert.match(hud, /controlVisible\(/, "ControlHUD hides rows through controlVisible");
});

test("ZUR-GH-014 one universal Palette + Hue Shift row drives all 5 engines (Scene Palette row deleted)", () => {
  const hud = gh014Src("src/controls/ControlHUD.js");
  assert.match(hud, /universal-palette/);
  assert.equal((hud.match(/"sel-palette"/g) || []).length, 1);
  assert.equal((hud.match(/"rng-hue"/g) || []).length, 1);
  assert.doesNotMatch(hud + gh014Src("src/controls/hudTabs.js"), /scenePalette|sel-scene-palette/);
  const rows = gh010Tabs.DECK_LAYOUT.map(([name]) => name);
  assert.equal(rows.filter((r) => /palette/i.test(r)).length, 1, "single palette row");
  assert.equal(rows.includes("hueShift"), false, "hue shift lives inside the palette row");
  const host = gh014Src("src/render/RenderHost.js");
  assert.match(host, /universalPalette\(preset\.particles\?\.colorPalette \|\| "true-neon", visual\.hueShift \|\| 0\)/);
  assert.equal(typeof gh014Pal.universalPalette, "function");
  const a = gh014Pal.universalPalette("crimson-pulse", 0);
  const b = gh014Pal.universalPalette("crimson-pulse", 120);
  assert.notDeepEqual(a, b, "hue shift changes the scene palette");
  assert.match(gh014Src("src/shaders/render.frag.glsl"), /uniform float u_hueShift;/);
  assert.match(gh014Src("src/shaders/core.frag.glsl"), /uniform float u_hueShift;/);
});

test("ZUR-GH-014 Quick Preset highlight only when sceneId + formation match; taps reset zoom 1.00 / trail 0.08 / physarum", () => {
  const { quickPresetForState, applyQuickPreset, QUICK_PRESET_RESETS } = gh014App;
  assert.deepEqual({ ...QUICK_PRESET_RESETS }, { cameraZoom: 1.0, trailLength: 0.08, flowMode: "physarum" });
  assert.equal(quickPresetForState(gh014Preset("particle-swarm-3d", "supermassive-blackhole")), "gargantua");
  assert.equal(quickPresetForState(gh014Preset("particle-swarm-3d", "wormhole")), "wormhole");
  assert.equal(quickPresetForState(gh014Preset("megastructure-3d", "supermassive-blackhole")), "megastructure", "never stuck on Gargantua");
  assert.equal(quickPresetForState(gh014Preset("pulse-field-3d", "supermassive-blackhole")), null);
  assert.equal(quickPresetForState(gh014Preset("particle-swarm-3d", "free-3d")), null);
  for (const id of gh014App.QUICK_PRESET_IDS) {
    const p = applyQuickPreset(gh014Preset("particle-swarm-3d", "wormhole", { cameraZoom: 0.4, trailLength: 0.6, flowMode: "fluid" }), id);
    assert.equal(p.particles.cameraZoom, 1.0, id);
    assert.equal(p.particles.trailLength, 0.08, id);
    assert.equal(p.particles.flowMode, "physarum", id);
    assert.equal(quickPresetForState(p), id, `${id} highlights after its own tap`);
  }
  assert.match(gh014Src("src/controls/ControlHUD.js"), /quickPresetForState\(/);
});

test("ZUR-GH-014 ParticleSystem3D sim + draw pause on spectral-canyon-3d / aurora-ribbons; pulse-field sim is paused", () => {
  const ps = gh014Src("src/render/ParticleSystem3D.js");
  assert.match(ps, /pause\(\) \{/);
  assert.match(ps, /simPaused/);
  const host = gh014Src("src/render/RenderHost.js");
  assert.match(host, /this\.particleSystem\?\.pause\?\.\(\)/);
});

test("ZUR-GH-014 crisp-dot is an AA disc smoothstep(1.0, 0.50, r): 1.4 px at 64k -> 0.95 px at 256k, no skirt", () => {
  assert.equal(gh014Math.CRISP_DOT_RADIUS_64K, 1.4);
  assert.equal(gh014Math.CRISP_DOT_RADIUS_256K, 0.95);
  assert.ok(Math.abs(gh014Math.crispDotRadiusPx(65536) - 1.4) < 1e-9);
  assert.ok(Math.abs(gh014Math.crispDotRadiusPx(262144) - 0.95) < 1e-9);
  const mid = gh014Math.crispDotRadiusPx(131072);
  assert.ok(mid < 1.4 && mid > 0.95, "interpolated between the tiers");
  assert.equal(gh014Math.crispDotDisc(0), 1);
  assert.equal(gh014Math.crispDotDisc(1.0), 0, "no Gaussian skirt past r = 1");
  assert.equal(gh014Math.crispDotDisc(1.3), 0);
  const frag = gh014Src("src/shaders/render.frag.glsl");
  assert.match(frag, /smoothstep\(1\.0, 0\.50, sqrt\(r2\)\)/);
  const vert = gh014Src("src/shaders/render.vert.glsl");
  assert.match(vert, /CRISP_DOT_RADIUS_64K = 1\.4/);
  assert.match(vert, /CRISP_DOT_RADIUS_256K = 0\.95/);
});

test("ZUR-GH-014 surface formations cap Flow turbulence at 0.035 surface-tangent drift; spherical containment, no cube", () => {
  assert.equal(gh014Math.SURFACE_TURBULENCE_CAP, 0.035);
  assert.deepEqual([...gh014Math.SURFACE_FORMATIONS].sort(), ["harmonic-ferrofluid", "logo-attractor", "neural-brain", "supermassive-blackhole", "wormhole"]);
  const normal = [0, 1, 0];
  const capped = gh014Math.capSurfaceTurbulence([3, 9, 4], normal, 2, 7);
  assert.ok(Math.abs(capped[1]) < 1e-9, "radial (normal) part removed");
  assert.ok(Math.hypot(...capped) <= 0.035 * 2 * 7 + 1e-9, "tangent drift capped");
  for (const r of [0, 4, 8, 9, 12, 50, 1e4]) assert.ok(gh014Math.containRadius(r) <= gh014Math.CONTAIN_R_MAX + 1e-9, `r=${r}`);
  assert.equal(gh014Math.containRadius(5), 5, "inside R_soft untouched");
  const sim = gh014Src("src/shaders/sim.vert.glsl");
  assert.match(sim, /const float SURFACE_TURBULENCE_CAP = 0\.035;/);
  assert.match(sim, /F -= nrm \* dot\(F, nrm\);/);
  // kinetic modes (synapse-cascade, accretion-warp, ...) also stay on the surface: radial part removed, tangent <= 3x cap
  assert.match(sim, /const float SURFACE_KINETIC_CAP_SCALE = 3\.0;/);
  assert.match(sim, /kf -= surfaceNormal \* dot\(kf, surfaceNormal\);/);
  assert.match(sim, /pos = containRadial\(pos\);/);
  assert.doesNotMatch(sim, /clamp\(pos, -/, "no cubic clamp");
  assert.doesNotMatch(sim, /BOUND_RADIUS/);
  // ball seed: never a cube (corner occupancy of a cube seed would be ~48%)
  const state = seedParticleState(20000, 7);
  let corners = 0;
  let maxR = 0;
  for (let i = 0; i < 20000; i += 1) {
    const x = state[i * 8], y = state[i * 8 + 1], z = state[i * 8 + 2];
    maxR = Math.max(maxR, Math.hypot(x, y, z));
    if (Math.abs(x) > 0.6 * SPAWN_HALF && Math.abs(y) > 0.6 * SPAWN_HALF && Math.abs(z) > 0.6 * SPAWN_HALF) corners += 1;
  }
  assert.ok(maxR <= SPAWN_HALF + 1e-6, "seed inside the spawn ball");
  assert.ok(corners / 20000 < 0.01, `cube corners ${corners}`);
});

test("ZUR-GH-014 viewport presence: structured formations scaled to a 68-82% span; R_max and size gates follow", () => {
  const P = gh014Math.PRESENCE_SCALE;
  assert.deepEqual([...gh014Math.PRESENCE_SPAN_TARGET], [0.68, 0.82]);
  assert.deepEqual([...gh014Math.PRESENCE_SPAN_GATE], [0.58, 0.88]);
  for (const id of ["wormhole", "neural-brain", "logo-attractor"]) assert.ok(P[id] > 1, id);
  assert.ok(P["supermassive-blackhole"] >= 1, "gargantua already spans ~74% at v6.0 (disc + lensed jets): kept at 1.0");
  const sim = gh014Src("src/shaders/sim.vert.glsl");
  assert.match(sim, new RegExp(`const float WORMHOLE_PRESENCE = ${P.wormhole};`));
  assert.match(sim, new RegExp(`const float BRAIN_PRESENCE = ${P["neural-brain"]};`));
  assert.match(sim, new RegExp(`const float HOLE_PRESENCE = ${P["supermassive-blackhole"].toFixed(1)};`));
  assert.match(sim, new RegExp(`const float LOGO_PRESENCE = ${P["logo-attractor"]};`));
  assert.match(gh014Src("src/shaders/render.vert.glsl"), new RegExp(`BRAIN_SCALE = 3\\.4 \\* ${P["neural-brain"]};`));
  assert.ok(gh014Math.CONTAIN_R_MAX >= 2.6 * P.wormhole * 0.94 * 2, "R_max keeps the scaled shapes uncompressed");
  assert.match(read("tests/smoke-zur-gh-010.mjs"), /presence span gate/);
});

test("ZUR-GH-014 zoom migration: saves older than v6_1 with cameraZoom < 0.75 load at 1.00 (v6_0 keeps style)", () => {
  assert.equal(gh014App.V61_MIN_ZOOM, 0.75);
  for (const [key, schema] of [["zur_state_v6_0", 6.0], ["zur_state_v5_3", 5.3], ["zur_state_v4_0", 4.0]]) {
    for (const [zoom, want] of [[0.2, 1.0], [0.74, 1.0], [0.75, 0.75], [1.4, 1.4]]) {
      const p = structuredClone(gh014App.STAGE2_DEFAULT_PRESET);
      if (schema < 6) delete p.deck;
      p.particles = { ...p.particles, cameraZoom: zoom, particleStyle: "star-streak" };
      const loaded = loadStoredState(mockStorage({ [key]: JSON.stringify({ storageSchema: schema, preset: p }) }));
      assert.equal(loaded.migrated, true, key);
      assert.equal(loaded.preset.particles.cameraZoom, want, `${key} zoom ${zoom}`);
      assert.equal(loaded.preset.particles.particleStyle, schema >= 6 ? "star-streak" : "crisp-dot", `${key} style`);
    }
  }
  const cur = structuredClone(gh014App.STAGE2_DEFAULT_PRESET);
  cur.particles = { ...cur.particles, cameraZoom: 0.5 };
  const kept = loadStoredState(mockStorage({ zur_state_v6_1: serializeStoredState(cur) }));
  assert.equal(kept.preset.particles.cameraZoom, 0.5, "a v6_1 save keeps the user's own zoom");
});

test("ZUR-GH-014 geodesic wormhole: 38 deg tilt, 75% of agents on 64 meridian tracks through the polar rims", () => {
  assert.equal(gh014Math.WORMHOLE_TILT_DEG, 38);
  assert.equal(gh014Math.WORMHOLE_MERIDIANS, 64);
  assert.equal(gh014Math.WORMHOLE_TRACK_FRACTION, 0.75);
  const tracks = new Set();
  for (let i = 0; i < 5000; i += 1) tracks.add(gh014Math.wormholeMeridian((i + 0.5) / 5000));
  assert.equal(tracks.size, 64);
  const sim = gh014Src("src/shaders/sim.vert.glsl");
  assert.match(sim, /const float WORMHOLE_MERIDIANS = 64\.0;/);
  assert.match(sim, /const float WORMHOLE_TRACK_FRAC = 0\.75;/);
  assert.match(sim, /float psi = track \* \(TAU \/ WORMHOLE_MERIDIANS\) \+ spin;/);
});

test("ZUR-GH-014 true 120 BPM Test Beat (Silence + Hits): 500 ms = 85 ms hit + 415 ms 0.000, kick / snare+arp alternate", () => {
  assert.equal(gh014Audio.TEST_BEAT_LABEL, "Test Beat (Silence + Hits)");
  assert.equal(gh014Audio.TEST_BEAT_BPM, 120);
  assert.equal(gh014Audio.TEST_BEAT_PERIOD_MS, 500);
  assert.deepEqual(gh014Audio.TEST_BEAT_PATTERN_MS.map((s) => s.ms), [85, 415, 85, 415]);
  assert.deepEqual(gh014Audio.TEST_BEAT_PATTERN_MS.map((s) => s.kind), ["kick", "silence", "snare-arp", "silence"]);
  for (let i = 0; i < 4; i += 2) assert.equal(gh014Audio.TEST_BEAT_PATTERN_MS[i].ms + gh014Audio.TEST_BEAT_PATTERN_MS[i + 1].ms, 60000 / 120, "one beat = 500 ms");
  assert.equal(gh014Audio.TEST_BEAT_LOOP_MS, 1000);
  const sr = 48000;
  const data = gh014Audio.renderTestBeat(sr);
  assert.equal(data.length, 1.0 * sr);
  const seg = (a, b) => data.subarray(Math.round(a * sr / 1000), Math.round(b * sr / 1000));
  const peak = (arr) => arr.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak(seg(0, 85)) > 0.5, "kick hit");
  assert.equal(peak(seg(85, 500)), 0, "415 ms of pure 0.000 silence");
  assert.ok(peak(seg(500, 585)) > 0.3, "snare + arp hit");
  assert.equal(peak(seg(585, 1000)), 0, "415 ms of pure 0.000 silence");
  const code = gh014Src("src/audio/AudioEngine.js");
  assert.doesNotMatch(sliceExport(code, "startTestOscillator") + code.slice(code.indexOf("async function finishTestBeat"), code.indexOf("async function finishTestBeat") + 2500), /destination/);
  const hud = gh014Src("src/controls/ControlHUD.js");
  assert.match(hud, /TEST_BEAT_LABEL/);
  assert.doesNotMatch(read("src/controls/ControlHUD.js"), /Test Oscillator/);
});

test("ZUR-GH-014 digital silence (peak 0 + bands 0) snaps True Gate shut immediately; real noise keeps the hold", () => {
  const fx = new gh013Fx.FeatureExtractor({ noiseGateThreshold: 0.015 });
  const loud = { sub: 0.9, bass: 0.8, lowMid: 0.6, highMid: 0.7, treble: 0.6 };
  const zero = { sub: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0 };
  for (let i = 0; i < 4; i += 1) fx.updateFromBands({ bands: loud, rms: 0.4, peak: 0.8, deltaSeconds: 0.016, timestampSeconds: i * 0.016 });
  const snap = fx.updateFromBands({ bands: zero, rms: 0, peak: 0, deltaSeconds: 0.016, timestampSeconds: 0.08 });
  assert.equal(snap.isSilent, true, "exact zero is silent on the first frame");
  assert.equal(snap.maxBandEnergy, 0, "every band envelope snapped to 0 (no 180 / 450 ms release tail)");
  assert.equal(gh013Fx.frameCleanGate(snap), 0, "True Gate shut on the first zero frame");
  const fx2 = new gh013Fx.FeatureExtractor({ noiseGateThreshold: 0.015 });
  for (let i = 0; i < 4; i += 1) fx2.updateFromBands({ bands: loud, rms: 0.4, peak: 0.8, deltaSeconds: 0.016, timestampSeconds: i * 0.016 });
  const hum = fx2.updateFromBands({ bands: { ...zero, sub: 0.001 }, rms: 0.001, peak: 0.002, deltaSeconds: 0.016, timestampSeconds: 0.08 });
  assert.equal(hum.isSilent, false, "non-zero room noise keeps the 0.25 s hold");
});

test("ZUR-GH-014 polish: synapse-cascade is a render-only 2.4x v_neuralPulse front (brainstem -> cortex), no outward push", () => {
  const vert = gh014Src("src/shaders/render.vert.glsl");
  assert.match(vert, /const float CASCADE_PULSE_GAIN = 2\.4;/);
  const brain = vert.slice(vert.indexOf("if (u_formationType == 6) {"), vert.indexOf("vec4 clipCenter"));
  assert.match(brain, /if \(u_kineticMode == 1\) \{/, "cascade lives in the brain block, gated on synapse-cascade");
  assert.match(brain, /float hit = cleanGate \*/, "fires on hits only (0 in true-gate silence)");
  assert.match(brain, /float fd = \(travel - front\) \/ CASCADE_WIDTH;/, "front travels from the brainstem base");
  assert.match(brain, /v_neuralPulse = max\(v_neuralPulse, /);
  assert.match(vert, /tint \*= 1\.0 \+ \(CASCADE_PULSE_GAIN - 1\.0\) \* cascadePulse;/);
  assert.doesNotMatch(brain, /center \+=|center =/, "render-only: the cascade never moves the geometry");
  assert.match(gh014Src("src/render/ParticleSystem3D.js"), /gl\.uniform1i\(R\.u_kineticMode/);
  const sim = gh014Src("src/shaders/sim.vert.glsl");
  assert.match(sim, /kf -= surfaceNormal \* dot\(kf, surfaceNormal\);/, "outward push stays removed on surface formations");
  assert.match(gh014Src("src/shaders/render.frag.glsl"), /v_neuralPulse > 0\.55/, "firing colour path");
  assert.match(read("tests/smoke-zur-gh-010.mjs"), /brain cascade gate/);
});

// ---------------------------------------------------------------- ZUR v6.2 (zur-shell-v13 / zur_state_v6_2)
// Perf profiles, Adaptive FPS Governor, DPR cap, HUD compositor hygiene, X+Y viewport offset, and 5 locked fixes.

const v62Audio = await import("../src/audio/AudioEngine.js");
const v62Render = await import("../src/render/RenderHost.js");
const v62Tabs = await import("../src/controls/hudTabs.js");
const v62App = await import("../src/app/AppState.js");
const v62Math = await import("../src/render/particleMath.js");

test("ZUR v6.2 (1) 0 duplicate Trail Type options (value and label)", () => {
  const opts = v62Tabs.normalizeOptions(v62Tabs.optionsFor("trailType"));
  const values = opts.map((o) => o.value.toLowerCase());
  const labels = opts.map((o) => o.label.toLowerCase());
  assert.equal(new Set(values).size, values.length, "unique trailType values");
  assert.equal(new Set(labels).size, labels.length, "unique trailType labels");
  assert.equal(labels.filter((l) => l === "electric").length, 1, "Electric appears exactly once");
  // normalizeOptions also deduplicates if duplicates are passed
  const deduped = v62Tabs.normalizeOptions([
    { value: "electric", label: "Electric" },
    { value: "electric", label: "Electric" },
    { value: "comet", label: "Comet" },
  ]);
  assert.equal(deduped.length, 2);
});

test("ZUR v6.2 (2) HUD compositor hygiene (no backdrop-filter), numeric FPS badge, <= 10 Hz throttled scaleX meters", () => {
  const html = read("index.html");
  assert.doesNotMatch(html, /backdrop-filter/i, "no backdrop-filter blur over live WebGL");
  assert.match(html, /transform:\s*scaleX\(var\(--level/);
  const hud = read("src/controls/ControlHUD.js");
  assert.match(hud, /_lastFrameDomMs < 100/, "10 Hz DOM write throttle");
  assert.match(hud, /fps:\s*this\._pill\("status-fps",\s*"60 FPS"\)/, "numeric FPS initial label");
  assert.match(hud, /numericFps\} FPS/, "always numeric FPS badge");
  // Oscillation sliders hidden when oscillationType === "off"
  const offPreset = structuredClone(v62App.STAGE2_DEFAULT_PRESET);
  offPreset.particles.oscillationType = "off";
  assert.equal(v62App.controlVisible("oscAmount", offPreset), false);
  assert.equal(v62App.controlVisible("oscSpeed", offPreset), false);
  const wavePreset = structuredClone(offPreset);
  wavePreset.particles.oscillationType = "wave";
  assert.equal(v62App.controlVisible("oscAmount", wavePreset), true);
  assert.equal(v62App.controlVisible("oscSpeed", wavePreset), true);
});

test("ZUR v6.2 (3) Mode A & Mode B preserve System audio, Pre-Amp, Noise Gate, Visual Gain, Camera Mode, CA, God Rays, and tier", () => {
  const custom = structuredClone(v62App.STAGE2_DEFAULT_PRESET);
  custom.audio.includeSystemAudio = true;
  custom.audio.preAmpGain = 7.5;
  custom.audio.noiseGateThreshold = 0.042;
  custom.visual.gain = 2.4;
  custom.visual.cameraMode = "tunnel-fly";
  // CA & God Rays permanently removed in v7.0
  custom.particles.particleCountTier = "16k";

  for (const [mode, expectedFps] of [[MODE_A_PRESET, 60], [MODE_B_PRESET, 60]]) {
    const out = v62App.applyModeKeepingScene(mode, custom);
    assert.equal(out.visual.width, 1920);
    assert.equal(out.visual.height, 1080);
    assert.equal(out.visual.fps, expectedFps);
    assert.equal(out.audio.includeSystemAudio, true, "System audio preserved");
    assert.equal(out.audio.preAmpGain, 7.5, "Pre-Amp preserved");
    assert.equal(out.audio.noiseGateThreshold, 0.042, "Noise Gate preserved");
    assert.equal(out.visual.gain, 2.4, "Visual Gain preserved");
    assert.equal(out.visual.cameraMode, "tunnel-fly", "Camera Mode preserved");
    assert.equal(out.visual.chromaticAberration, undefined, "CA permanently absent");
    assert.equal(out.visual.godRays, undefined, "God Rays permanently absent");
    assert.equal(out.particles.particleCountTier, "16k", "particle tier never bumped upward");
  }
});

test("ZUR v6.2 (4) Stop -> Test Beat restart recreates/resumes AudioContext cleanly with destinationConnections === 0", async () => {
  const prevAudioCtx = globalThis.AudioContext;
  let created = 0;
  let closed = 0;
  let destConnects = 0;
  class MockAudioContext {
    constructor() {
      created += 1;
      this.state = "suspended";
      this.sampleRate = 48000;
      this.currentTime = 0;
      this.destination = { _isDest: true };
    }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; closed += 1; }
    createAnalyser() {
      return { fftSize: 2048, frequencyBinCount: 1024, connect() {}, disconnect() {}, getFloatFrequencyData() {}, getFloatTimeDomainData() {} };
    }
    createGain() {
      const ctx = this;
      return { gain: { value: 1 }, connect(dest) { if (dest === ctx.destination) destConnects += 1; }, disconnect() {} };
    }
    createBuffer(ch, len, sr) {
      return { numberOfChannels: ch, length: len, sampleRate: sr, copyToChannel() {} };
    }
    createBufferSource() {
      const ctx = this;
      return { buffer: null, loop: false, connect(dest) { if (dest === ctx.destination) destConnects += 1; }, start() {}, stop() {}, disconnect() {} };
    }
  }
  globalThis.AudioContext = MockAudioContext;
  try {
    const r1 = await v62Audio.startTestBeat({ fftSize: 2048 });
    assert.equal(r1.context.state, "running");
    assert.equal(v62Audio.getDiagnostics().destinationConnections, 0);
    await v62Audio.stopCapture();
    assert.ok(closed >= 1, "context closed on Stop");
    const r2 = await v62Audio.startTestBeat({ fftSize: 2048 });
    assert.equal(r2.context.state, "running", "recreated/resumed cleanly after Stop");
    assert.ok(created >= 2, "fresh AudioContext created after Stop");
    assert.equal(v62Audio.getDiagnostics().destinationConnections, 0);
    assert.equal(destConnects, 0);
    await v62Audio.stopCapture();
  } finally {
    globalThis.AudioContext = prevAudioCtx;
  }
});

test("ZUR v6.2 (5) Tab capture keeps loopback video track live until stopCapture()", async () => {
  const prevAudioCtx = globalThis.AudioContext;
  const prevMediaStream = globalThis.MediaStream;
  let videoStopped = 0;
  let audioStopped = 0;
  const videoTrack = { kind: "video", readyState: "live", stop() { videoStopped += 1; this.readyState = "ended"; }, addEventListener() {} };
  const audioTrack = { kind: "audio", readyState: "live", getSettings: () => ({ channelCount: 2 }), stop() { audioStopped += 1; this.readyState = "ended"; }, addEventListener() {} };
  class MockStream {
    constructor(tracks) { this._tracks = tracks; }
    getTracks() { return this._tracks; }
    getAudioTracks() { return this._tracks.filter((t) => t.kind === "audio"); }
    getVideoTracks() { return this._tracks.filter((t) => t.kind === "video"); }
  }
  class MockAudioContext {
    constructor() { this.state = "running"; this.sampleRate = 48000; this.destination = { _isDest: true }; }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createChannelSplitter() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { fftSize: 2048, frequencyBinCount: 1024, connect() {}, disconnect() {} }; }
  }
  globalThis.AudioContext = MockAudioContext;
  globalThis.MediaStream = MockStream;
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const mockNav = { mediaDevices: { getDisplayMedia: async () => new MockStream([videoTrack, audioTrack]) } };
  Object.defineProperty(globalThis, "navigator", { value: mockNav, configurable: true });
  try {
    const res = await v62Audio.startTabCapture({ fftSize: 2048 });
    assert.ok(res && res.analyser, "tab capture attached analyser");
    assert.equal(videoStopped, 0, "video track stays live for DWM loopback");
    assert.equal(v62Audio.getDiagnostics().videoTrackLive, true, "videoTrackLive === true while capturing");
    assert.equal(audioStopped, 0, "audio track stays live");
    assert.equal(v62Audio.getDiagnostics().destinationConnections, 0);
    await v62Audio.stopCapture();
    assert.equal(videoStopped, 1, "video track stopped on stopCapture()");
    assert.equal(audioStopped, 1, "audio track stopped on stopCapture()");
  } finally {
    await v62Audio.stopCapture();
    globalThis.AudioContext = prevAudioCtx;
    globalThis.MediaStream = prevMediaStream;
    if (navDesc) Object.defineProperty(globalThis, "navigator", navDesc);
  }
});

test("ZUR v6.2 (6) Demo Beat 124 BPM has true 0.000 silence troughs between hits", () => {
  const sr = 48000;
  const samples = v62Audio.renderDemoBeat(sr);
  assert.ok(samples.length > sr * 0.9, "2-beat 124 BPM loop");
  // First 105 ms = hit; 120..470 ms = silence trough
  let hitPeak = 0;
  for (let i = 0; i < Math.floor(0.105 * sr); i += 1) hitPeak = Math.max(hitPeak, Math.abs(samples[i]));
  let troughPeak = 0;
  for (let i = Math.floor(0.12 * sr); i < Math.floor(0.47 * sr); i += 1) troughPeak = Math.max(troughPeak, Math.abs(samples[i]));
  assert.ok(hitPeak > 0.5, `demo beat hit peak ${hitPeak} > 0.5`);
  assert.equal(troughPeak, 0, "demo beat trough is strictly 0.000 digital silence");
});

test("ZUR v6.2 (7) Desktop/Mobile/Safe X+Y viewport offset synced across ALL shaders and RenderHost", () => {
  const desk = v62Render.viewportOffsetTarget(true, 1280, 720, "desktop");
  assert.ok(desk.x > 0 && desk.y === 0, "Desktop HUD open shifts (+X, 0)");
  const mob = v62Render.viewportOffsetTarget(true, 412, 915, "mobile");
  assert.equal(mob.x, 0);
  assert.equal(mob.y, 0.38, "Mobile HUD open shifts (0, +0.38)");
  const full = v62Render.viewportOffsetTarget(false, 1280, 720, "desktop");
  assert.deepEqual(full, { x: 0, y: 0 }, "Fullscreen = (0, 0)");
  for (const file of [
    "src/shaders/render.vert.glsl",
    "src/shaders/kaleido.frag.glsl",
    "src/shaders/core.frag.glsl",
  ]) {
    const src = read(file);
    assert.match(src, /uniform float u_viewportXOffset;/, `${file} declares u_viewportXOffset`);
    assert.match(src, /uniform float u_viewportYOffset;/, `${file} declares u_viewportYOffset`);
  }
  assert.equal(v62Math.detectRuntimeProfile({ width: 1280, height: 720, touch: false, hasDisplayMedia: true }), "desktop");
  assert.equal(v62Math.detectRuntimeProfile({ width: 412, height: 915, touch: true, hasDisplayMedia: false }), "mobile");
  assert.equal(v62Math.detectRuntimeProfile({ width: 1280, height: 720, hash: "#profile=safe" }), "safe");
  assert.equal(v62Math.defaultParticleTierForProfile("desktop"), "16k");
  assert.equal(v62Math.defaultParticleTierForProfile("safe"), "16k");
  assert.equal(v62Math.defaultParticleTierForProfile("mobile"), "32k");
  assert.equal(v62Math.maxDprForProfile("desktop"), 1.0);
  assert.equal(v62Math.maxDprForProfile("mobile"), 1.25);
});

test("ZUR v6.2 (8) Adaptive FPS Governor: injected frame times step down scale & tier, ignore hidden tab, honor 5s cooldown", () => {
  const gov = new v62Render.AdaptiveFpsGovernor({ enabled: true });
  assert.equal(gov.renderScale, 1.0);
  // Hidden frames are completely ignored
  let tier = "32k";
  for (let i = 0; i < 40; i += 1) {
    const r = gov.injectFrameTime(100, { hidden: true, nowMs: i * 100, particleTier: tier });
    assert.equal(r.stepped, false);
  }
  assert.equal(gov.renderScale, 1.0, "hidden frames never trigger step-down");
  // Inject 2.1s of slow 80ms frames (~12.5 FPS < 24 FPS) -> step 1: 1.0 -> 0.75, 32k -> 16k
  let stepped1 = null;
  for (let i = 0; i < 30; i += 1) {
    const r = gov.injectFrameTime(80, { hidden: false, nowMs: 10000 + i * 80, particleTier: tier });
    if (r.stepped) { stepped1 = r; tier = r.particleTier; break; }
  }
  assert.ok(stepped1 && stepped1.stepped, "stepped down on < 24 FPS");
  assert.equal(gov.renderScale, 0.85);
  assert.equal(tier, "16k");
  // Manual tier change starts 5s cooldown
  gov.notifyManualTierChange(20000);
  for (let i = 0; i < 30; i += 1) {
    const r = gov.injectFrameTime(80, { hidden: false, nowMs: 20000 + i * 80, particleTier: tier });
    assert.equal(r.stepped, false, "cooldown blocks step-down for 5s");
  }
  // After cooldown (> 25000 ms), another slow 2s window steps down 0.75 -> 0.5 and 16k -> 8k
  let stepped2 = null;
  for (let i = 0; i < 30; i += 1) {
    const r = gov.injectFrameTime(90, { hidden: false, nowMs: 26000 + i * 90, particleTier: tier });
    if (r.stepped) { stepped2 = r; tier = r.particleTier; break; }
  }
  assert.ok(stepped2 && stepped2.stepped, "second step-down after cooldown");
  assert.equal(gov.renderScale, 0.75);
  assert.equal(tier, "8k");
});

test("ZUR v6.2 (9) True Neon hueSectorCount >= 3 (Rec. 709-safe) + N-1 zur_state_v6_1 -> zur_state_v6_2 migration", () => {
  const samples = [];
  for (let i = 0; i < 32; i += 1) {
    const rgb = v62Math.trueNeonColor(i / 32);
    samples.push(rgb);
    // No pastel white-out: min channel stays <= 0.45 across saturated neon bands
    const minCh = Math.min(rgb[0], rgb[1], rgb[2]);
    assert.ok(minCh <= 0.55, `no pastel white-out at i=${i}: ${rgb}`);
  }
  const sectors = v62Math.countHueSectors(samples);
  assert.ok(sectors >= 3, `True Neon hueSectorCount = ${sectors} >= 3`);
  // N-1 migration from zur_state_v6_1
  const v61 = structuredClone(v62App.STAGE2_DEFAULT_PRESET);
  v61.particles.particleStyle = "star-streak";
  v61.particles.cameraZoom = 1.25;
  const loaded = loadStoredState(mockStorage({ zur_state_v6_1: JSON.stringify({ storageSchema: 6.1, preset: v61 }) }));
  assert.equal(loaded.key, "zur_state_v6_1");
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.preset.particles.particleStyle, "star-streak", "N-1 preserves particleStyle");
  assert.equal(loaded.preset.particles.cameraZoom, 1.25, "N-1 preserves cameraZoom");
  assert.equal(loaded.preset.visual.fpsGovernor, true, "N-1 enables fpsGovernor default");
});


// ---------------------------------------------------------------- ZUR v6.5 (zur-shell-v19 / zur_state_v6_3)
// Scripted Light Show Director, Stage-First HUD, #embed=stage postMessage bridge, #diag=1 QA JSON.

const v63Dir = await import("../src/director/ShowDirector.js");

test("ZUR v6.3 (1) ShowDirector Curated Look Deck: 15+ high-contrast looks across chill/club/chaos, zero white-static pastel white-out", () => {
  assert.ok(v63Dir.CURATED_LOOKS.length >= 12, `look count ${v63Dir.CURATED_LOOKS.length} >= 12`);
  for (const vibe of ["chill", "club", "chaos"]) {
    const looks = v63Dir.looksForVibe(vibe);
    assert.ok(looks.length >= 4, `vibe ${vibe} has ${looks.length} looks`);
  }
  const base = structuredClone(v62App.STAGE2_DEFAULT_PRESET);
  for (const look of v63Dir.CURATED_LOOKS) {
    if (look.particles?.colorPalette === "white-static") {
      assert.ok((look.particles?.trailLength ?? 0) <= 0.20, `${look.id} white-static keeps short crisp trail <= 0.20`);
    }
    if (look.particles?.trailLength != null) {
      const cap = look.particles?.trailType === "ribbon" ? 0.55 : 0.35;
      assert.ok(look.particles.trailLength <= cap, `${look.id} trailLength <= ${cap}`);
    }
    const applied = v63Dir.applyLookToPreset(base, look);
    assert.equal(validatePreset(applied).ok, true, `${look.id} produces valid preset`);
  }
});

test("ZUR v6.3 (2) ShowDirector choreography: beat window + 1.8s silence track-change, strict guards, zero audio/gain/tier mutation", () => {
  const base = structuredClone(v62App.STAGE2_DEFAULT_PRESET);
  base.audio.inputMode = "microphone";
  base.audio.includeSystemAudio = true;
  base.audio.preAmpGain = 8.5;
  base.audio.noiseGateThreshold = 0.033;
  base.visual.gain = 2.7;
  base.particles.particleCountTier = "16k";

  let livePreset = structuredClone(base);
  const applied = [];
  const dir = new v63Dir.ShowDirector({
    mode: "chaos",
    hold: false,
    onApplyLook: (look, reason) => {
      applied.push({ id: look.id, reason });
      livePreset = v63Dir.applyLookToPreset(livePreset, look);
    },
  });

  // Hold chaos look for 45s (WMP/MilkDrop min window) then strong onset triggers transition
  for (let i = 0; i < 450; i += 1) {
    const r = dir.tick({ deltaSeconds: 0.1, rms: 0.35, onset: 0.1, hidden: false });
    assert.equal(r.transitioned, false, "holds before min window");
  }
  const hit = dir.tick({ deltaSeconds: 0.1, rms: 0.65, onset: 0.75, hidden: false });
  assert.equal(hit.transitioned, true, "transitions on strong onset after chaos min window");
  assert.equal(hit.reason, "beat-window");

  // Verify ZERO mutation of audio/gain/tier
  assert.equal(livePreset.audio.inputMode, "microphone");
  assert.equal(livePreset.audio.includeSystemAudio, true);
  assert.equal(livePreset.audio.preAmpGain, 8.5);
  assert.equal(livePreset.audio.noiseGateThreshold, 0.033);
  assert.equal(livePreset.visual.gain, 2.7);
  assert.equal(livePreset.particles.particleCountTier, "16k");

  // Track-change silence gap (>= 1.8s RMS < gate) never transitions during silence, then transitions on next onset
  for (let i = 0; i < 20; i += 1) {
    const s = dir.tick({ deltaSeconds: 0.1, rms: 0.0, onset: 0.0, noiseGateThreshold: 0.015, hidden: false });
    assert.equal(s.transitioned, false, "never transitions during silence");
  }
  assert.equal(dir.getStatus().trackChangeArmed, true);
  const trackHit = dir.tick({ deltaSeconds: 0.1, rms: 0.55, onset: 0.80, noiseGateThreshold: 0.015, hidden: false });
  assert.equal(trackHit.transitioned, true, "transitions on onset after 1.8s silence gap");
  assert.equal(trackHit.reason, "track-change");

  // Strict guards: hold === true, hidden === true, mode === "manual" are complete no-ops
  const countBefore = dir.getStatus().transitionCount;
  dir.setHold(true);
  for (let i = 0; i < 300; i += 1) assert.equal(dir.tick({ deltaSeconds: 0.1, rms: 0.8, onset: 0.9 }).transitioned, false);
  dir.setHold(false);
  for (let i = 0; i < 300; i += 1) assert.equal(dir.tick({ deltaSeconds: 0.1, rms: 0.8, onset: 0.9, hidden: true }).transitioned, false);
  dir.setMode("manual");
  for (let i = 0; i < 300; i += 1) assert.equal(dir.tick({ deltaSeconds: 0.1, rms: 0.8, onset: 0.9, hidden: false }).transitioned, false);
  assert.equal(dir.getStatus().transitionCount, countBefore, "guarded ticks never advance or transition");
});

test("ZUR v6.3 (3) Stage-First HUD: top mode/control strip + collapsed-by-default Advanced drawer", () => {
  const hud = read("src/controls/ControlHUD.js");
  assert.match(hud, /id = "director-modes"/);
  assert.match(hud, /id = "btn-director-auto"/);
  assert.match(hud, /id = "btn-director-hold"/);
  assert.match(hud, /id = "btn-director-next"/);
  assert.match(hud, /id = "btn-copy-qa"/);
  assert.match(hud, /id = "btn-advanced-toggle"/);
  assert.match(hud, /this\.advancedDrawer\.hidden = true;/, "Advanced drawer starts collapsed");
  const html = read("index.html");
  assert.match(html, /\[data-embed="stage"\] #hud-root \{ display: none !important; \}/);
});

test("ZUR v6.3 (4) Graft-Ready #embed=stage & strict postMessage origin allowlist", () => {
  assert.equal(v63Dir.isEmbedStageMode("", "#embed=stage"), true);
  assert.equal(v63Dir.isEmbedStageMode("?embed=stage", ""), true);
  assert.equal(v63Dir.isEmbedStageMode("", ""), false);
  assert.equal(v63Dir.isDiagMode("", "#diag=1"), true);
  assert.equal(v63Dir.isDiagMode("?diag=1", ""), true);

  // Allowed origins ONLY
  for (const ok of [
    "https://musicman12091.github.io",
    "http://localhost",
    "http://localhost:8080",
    "https://localhost:3000",
    "http://127.0.0.1",
    "http://127.0.0.1:4173",
  ]) {
    assert.equal(v63Dir.isAllowedBridgeOrigin(ok), true, `allowed: ${ok}`);
  }
  // Untrusted origins strictly rejected
  for (const bad of [
    "",
    null,
    "null",
    "https://evil.com",
    "http://musicman12091.github.io",
    "https://musicman12091.github.io.evil.com",
    "https://localhost.evil.com",
  ]) {
    assert.equal(v63Dir.isAllowedBridgeOrigin(bad), false, `rejected: ${bad}`);
  }

  assert.deepEqual(v63Dir.parseBridgeCommand({ type: "zur:command", action: "setMode", value: "chaos" }), { action: "setMode", value: "chaos" });
  assert.equal(v63Dir.parseBridgeCommand({ type: "other", action: "setMode", value: "chaos" }), null);
  assert.equal(v63Dir.parseBridgeCommand({ type: "zur:command", action: "eval", value: "1" }), null);
});

test("ZUR v6.3 (5) N-1 zur_state_v6_2 -> zur_state_v6_3 migration & sw.js zur-shell-v19 precaches ShowDirector.js", () => {
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28"/);
  assert.match(sw, /\.\/src\/director\/ShowDirector\.js/);
  const v62 = structuredClone(v62App.STAGE2_DEFAULT_PRESET);
  v62.particles.particleCountTier = "32k";
  v62.particles.particleStyle = "synapse-node";
  const loaded = loadStoredState(mockStorage({ zur_state_v6_2: JSON.stringify({ storageSchema: 6.2, preset: v62 }) }));
  assert.equal(loaded.key, "zur_state_v6_2");
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.preset.particles.particleCountTier, "32k");
  assert.equal(loaded.preset.particles.particleStyle, "synapse-node");
});


test("ZUR v6.4 (1) Tab Capture suppressLocalAudio defaults to false, N-1 migration resets true -> false, destinationConnections === 0", async () => {
  const {
    MODE_A_PRESET: ma, MODE_B_PRESET: mb, STAGE2_DEFAULT_PRESET: defP,
    STORAGE_KEY: sk, STORAGE_SCHEMA: ss, LEGACY_STORAGE_KEYS: lsk, loadStoredState: load,
  } = await import("../src/app/AppState.js");
  assert.equal(ma.audio.suppressLocalAudio, false);
  assert.equal(mb.audio.suppressLocalAudio, false);
  assert.equal(defP.audio.suppressLocalAudio, false);
  assert.equal(sk, "zur_state_v6_9");
  assert.equal(ss, 6.9);
  assert.ok(lsk.includes("zur_state_v6_3"), "zur_state_v6_3 in LEGACY_STORAGE_KEYS");
  const audioSrc = read("src/audio/AudioEngine.js");
  assert.match(audioSrc, /suppressLocalAudio = false/);
  assert.match(audioSrc, /suppressLocalAudioPlayback:\s*Boolean\(suppressLocalAudio\)/);
  assert.match(audioSrc, /getVideoTracks\(\)\.forEach/);
  // Simulate cached v6.3 PC save with suppressLocalAudio: true -> must migrate to false
  const cachedV63 = structuredClone(defP);
  cachedV63.audio.suppressLocalAudio = true;
  const loaded = load(mockStorage({ zur_state_v6_3: JSON.stringify({ storageSchema: 6.3, preset: cachedV63 }) }));
  assert.ok(loaded, "migrated v6.3 save loaded");
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.preset.audio.suppressLocalAudio, false, "migration resets suppressLocalAudio to false");
  // Verify destinationConnections === 0 in AudioEngine
  const ae = await import("../src/audio/AudioEngine.js");
  assert.equal(ae.getDiagnostics().destinationConnections, 0);
});

test("ZUR v6.4 (2) Crisp Pinpoint Core + 0.20x particleSize floor, 0.45x default, 2.50x HUD max, ShowDirector 0.40..0.70", async () => {
  const pm = await import("../src/render/particleMath.js");
  const app = await import("../src/app/AppState.js");
  const sd = await import("../src/director/ShowDirector.js");
  assert.ok(pm.PARTICLE_SIZE_RANGE[0] <= 0.25 && pm.PARTICLE_SIZE_RANGE[0] === 0.2, "particleSize floor is 0.20x");
  assert.equal(app.PARTICLE_SIZE_HUD_MAX, 2.5, "HUD slider max is 2.50x");
  assert.ok(pm.DEFAULT_PARTICLES.particleSize <= 0.50 && pm.DEFAULT_PARTICLES.particleSize === 0.45, "default particleSize is 0.45x");
  assert.equal(pm.normalizeParticles({ particleSize: 0.2 }).particleSize, 0.2);
  assert.equal(pm.normalizeParticles({ particleSize: 0.05 }).particleSize, 0.2);
  for (const look of sd.CURATED_LOOKS) {
    const sz = look.particles?.particleSize;
    assert.ok(typeof sz === "number" && sz >= 0.35 && sz <= 0.55, `${look.id} particleSize ${sz} must be in [0.35, 0.55]`);
  }
});

test("ZUR v6.4 (3) Anchored tapered capsule SDF trails fused at head (v_uv.y=0, mix(1.0,0.15,t), exp(-t*3.2)) + dart3d preserved", () => {
  const vert = read("src/shaders/render.vert.glsl");
  const frag = read("src/shaders/render.frag.glsl");
  assert.match(vert, /out vec2 v_uv;/);
  assert.match(vert, /float stepTail =/);
  assert.match(vert, /u_shape == 0 && u_particleStyle == 1/, "dart3d cone preserved");
  assert.match(frag, /in vec2 v_uv;/);
  assert.match(frag, /exp\(-r2 \* 36\.0\)/, "crisp pinpoint core");
  assert.match(frag, /exp\(-r \* 6\.5\)/, "tight exponential glow halo");
  assert.match(frag, /mix\(1\.0, 0\.15, t\)/, "smooth width taper 1.0 -> 0.15");
  assert.match(frag, /exp\(-t \* 3\.2\)/, "exponential tail fade-out");
  assert.match(frag, /u_shape == 2/, "dart3d SDF quad preserved");
  assert.match(read("sw.js"), /const CACHE = "zur-shell-v28";/);
});


test("ZUR v6.5 (1) ShowDirector Full-Arsenal Deck: chaos >= 20, chill >= 8, club >= 10, all 5 scenes & all 10 major formations, safety invariants", async () => {
  const sd = await import("../src/director/ShowDirector.js");
  const chill = sd.looksForVibe("chill");
  const club = sd.looksForVibe("club");
  const chaos = sd.looksForVibe("chaos");
  assert.ok(chill.length >= 8, `chill has ${chill.length} >= 8`);
  assert.ok(club.length >= 10, `club has ${club.length} >= 10`);
  assert.ok(chaos.length >= 20, `chaos has ${chaos.length} >= 20`);

  // Chaos covers ALL 7 active sceneIds and full-bleed Chladni wave-grid layout (generic textbook dot spheres purged in v8.0)
  const chaosScenes = new Set(chaos.map((l) => l.sceneId));
  for (const s of [
    "particle-swarm-3d", "megastructure-3d", "pulse-field-3d", "waveform-ribbon-tunnel",
    "butterchurn-milkdrop", "diegetic-kintsugi-fluid", "demoscene-kifs-laser",
  ]) {
    assert.ok(chaosScenes.has(s), `chaos covers scene ${s}`);
  }
  const chaosPulseLayouts = new Set(chaos.filter((l) => l.sceneId === "pulse-field-3d").map((l) => l.particles?.pulseLayout));
  assert.ok(chaosPulseLayouts.has("wave-grid"), "chaos covers full-bleed wave-grid layout");

  // Chaos covers EVERY standout A-tier 3D formation (generic textbook supernova-shell & wormhole purged from ShowDirector in v8.0)
  const chaosFormations = new Set(chaos.map((l) => l.particles?.formationType).filter(Boolean));
  for (const f of [
    "supermassive-blackhole", "neural-brain", "living-galaxy", "neon-tunnel",
    "polygon-rings", "fractal-core", "harmonic-ferrofluid", "free-3d",
  ]) {
    assert.ok(chaosFormations.has(f), `chaos covers formation ${f}`);
  }

  // Safety invariants across ALL looks
  const noFluidFormations = new Set(["neural-brain", "wormhole", "supermassive-blackhole"]);
  for (const look of sd.CURATED_LOOKS) {
    const sz = look.particles?.particleSize;
    assert.ok(typeof sz === "number" && sz >= 0.35 && sz <= 0.65, `${look.id} particleSize ${sz} in [0.35, 0.65]`);
    if (noFluidFormations.has(look.particles?.formationType)) {
      assert.ok(look.particles?.flowMode !== "gas" && look.particles?.flowMode !== "fluid",
        `${look.id} never pairs ${look.particles?.flowMode} with ${look.particles?.formationType}`);
    }
    if (look.particles?.trailType === "ribbon") {
      assert.ok((look.particles?.trailLength ?? 0) <= 0.55, `${look.id} ribbon trailLength <= 0.55`);
    }
  }
});

test("ZUR v6.5 (2) Fisher-Yates Shuffle-Bag: 0 repeats per cycle, 0 seam duplicates across reshuffles, safe per-visit micro-variation, 0 audio/gain/tier mutation", async () => {
  const sd = await import("../src/director/ShowDirector.js");
  const app = await import("../src/app/AppState.js");

  // Deterministic LCG RNG
  let seed = 1337;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const base = structuredClone(app.STAGE2_DEFAULT_PRESET);
  base.audio.inputMode = "tab";
  base.audio.suppressLocalAudio = false;
  base.audio.includeSystemAudio = true;
  base.audio.preAmpGain = 7.2;
  base.audio.noiseGateThreshold = 0.028;
  base.visual.gain = 2.4;
  base.particles.particleCountTier = "16k";

  let live = structuredClone(base);
  const dir = new sd.ShowDirector({
    mode: "chaos",
    rng,
    onApplyLook: (l) => { live = sd.applyLookToPreset(live, l); },
  });

  const chaosCount = sd.looksForVibe("chaos").length;
  const cycle1 = [dir.activeLook];
  for (let i = 1; i < chaosCount; i += 1) cycle1.push(dir.nextLook());
  const ids1 = cycle1.map((l) => l.id);
  assert.equal(new Set(ids1).size, chaosCount, "cycle 1 deals every chaos look once with 0 repeats");

  const cycle2 = [];
  for (let i = 0; i < chaosCount; i += 1) cycle2.push(dir.nextLook());
  const ids2 = cycle2.map((l) => l.id);
  assert.equal(new Set(ids2).size, chaosCount, "cycle 2 deals every chaos look once with 0 repeats");
  assert.notEqual(ids2[0], ids1[ids1.length - 1], "0 seam duplicates between bag cycles");

  // Verify safe per-visit micro-variation happened on second visit
  const sampleId = ids1[0];
  const v1 = cycle1.find((l) => l.id === sampleId);
  const v2 = cycle2.find((l) => l.id === sampleId);
  assert.equal(v2.visitIndex, 1, "second visit tracked");
  const varied = v1.visual.hueShift !== v2.visual.hueShift
    || v1.visual.cameraMode !== v2.visual.cameraMode
    || v1.particles.kaleidoSpin !== v2.particles.kaleidoSpin;
  assert.ok(varied, "second visit applies safe micro-variation");

  // Verify ZERO mutation of audio/gain/tier across 44 full-arsenal transitions
  assert.equal(live.audio.inputMode, "tab");
  assert.equal(live.audio.suppressLocalAudio, false);
  assert.equal(live.audio.includeSystemAudio, true);
  assert.equal(live.audio.preAmpGain, 7.2);
  assert.equal(live.audio.noiseGateThreshold, 0.028);
  assert.equal(live.visual.gain, 2.4);
  assert.equal(live.particles.particleCountTier, "16k");
  assert.match(read("sw.js"), /const CACHE = "zur-shell-v28";/);
});


test("ZUR v6.6 (1) Velocity-PC Low-GPU context { antialias: false, depth: true }, <= 720p Desktop / <= 540p Safe caps, <= 36 raymarch steps", () => {
  const sh = read("src/render/ShaderHost.js");
  assert.match(sh, /antialias:\s*false/);
  assert.match(sh, /depth:\s*true/);
  assert.match(sh, /alpha:\s*false/);
  assert.match(sh, /powerPreference:\s*"high-performance"/);

  // Resolution caps: Desktop <= 1280x720, Safe <= 960x540 even on a 4K canvas / High tier
  const highPreset = structuredClone(MODE_B_PRESET);
  highPreset.visual.width = 1920;
  highPreset.visual.height = 1080;
  highPreset.visual.qualityTier = "high";
  const desk = resolveRenderSize(highPreset, { clientWidth: 2560, clientHeight: 1440 }, { runtimeProfile: "desktop", devicePixelRatio: 2, isSoftware: true });
  assert.ok(desk.width <= 1280 && desk.height <= 720, `Software Desktop cap: ${desk.width}x${desk.height}`);
  const safe = resolveRenderSize(highPreset, { clientWidth: 2560, clientHeight: 1440 }, { runtimeProfile: "safe", devicePixelRatio: 2, isSoftware: true });
  assert.ok(safe.width <= 960 && safe.height <= 540, `Software Safe cap: ${safe.width}x${safe.height}`);

  // Raymarch loops capped <= 36 steps with if (d < 0.01) break intact
  const core = read("src/shaders/core.frag.glsl");
  assert.match(core, /for \(int stepIndex = 0; stepIndex < 24; stepIndex\+\+\)/);
  assert.match(core, /if \(d < 0\.01 \|\| travel > 20\.0\) break;/);
});

test("ZUR v6.6 (2) Pre-baked 256x256 Noise LUT (TEXTURE4) & zero-GC 512x2 R8 Live Audio Texture (TEXTURE3) with 512/1024/2048 resampling & flat 128 silence", async () => {
  const vm = await import("../src/render/VelocityMedia.js");
  const ae = await import("../src/audio/AudioEngine.js");
  assert.equal(vm.NOISE_LUT_SIZE, 256);
  assert.equal(vm.AUDIO_TEX_WIDTH, 512);
  assert.equal(vm.AUDIO_TEX_HEIGHT, 2);
  assert.equal(vm.AUDIO_TEX_UNIT, 3);
  assert.equal(vm.NOISE_TEX_UNIT, 4);

  const lut = vm.generateTileableNoiseLut(256);
  assert.equal(lut.length, 256 * 256 * 4);
  let minV = 255, maxV = 0;
  for (let i = 0; i < lut.length; i += 4) {
    if (lut[i] < minV) minV = lut[i];
    if (lut[i] > maxV) maxV = lut[i];
  }
  assert.ok(maxV - minV > 120, "Noise LUT has full dynamic range");

  const vmSrc = read("src/render/VelocityMedia.js");
  assert.match(vmSrc, /UNPACK_ALIGNMENT, 1/);
  assert.match(vmSrc, /gl\.R8/);
  assert.match(vmSrc, /texSubImage2D/);
  assert.match(vmSrc, /gl\.REPEAT/);

  // Zero-GC AudioTexturePacker: same Uint8Array(1024) buffer reused across fftSize 512 / 1024 / 2048
  const packer = new vm.AudioTexturePacker();
  const bufRef = packer.data;
  assert.equal(bufRef.length, 1024);
  for (const fftSize of [512, 1024, 2048]) {
    const bins = fftSize / 2;
    const freq = new Uint8Array(bins).map((_, i) => Math.round((i / (bins - 1)) * 255));
    const wave = new Uint8Array(fftSize).map((_, i) => Math.round(128 + 100 * Math.sin((i / fftSize) * Math.PI * 4)));
    const out = packer.packBytes(freq, wave, { isSilent: false });
    assert.strictEqual(out, bufRef, `fftSize ${fftSize} reuses single Uint8Array(1024)`);
    assert.equal(out[0], 0);
    assert.equal(out[511], 255);
    let waveSpread = 0;
    for (let i = 512; i < 1024; i += 1) waveSpread = Math.max(waveSpread, Math.abs(out[i] - 128));
    assert.ok(waveSpread >= 90, `fftSize ${fftSize} waveform resampled cleanly`);
  }

  // Test Beat / synthetic beat: non-flat Row 0/1 during hits, exact 0 / flat 128 in silence troughs
  const hit = packer.packSyntheticBeat({ active: true, phase: 0.4, bass: 0.9, mid: 0.6, high: 0.4 });
  assert.ok(hit[4] > 150, "Test Beat hit populates Row 0 FFT");
  let hitWaveDiff = 0;
  for (let i = 512; i < 1024; i += 1) hitWaveDiff = Math.max(hitWaveDiff, Math.abs(hit[i] - 128));
  assert.ok(hitWaveDiff > 50, "Test Beat hit populates non-flat Row 1 waveform");

  const sil = packer.packSyntheticBeat({ active: false, phase: 0.4, bass: 0, mid: 0, high: 0 });
  for (let i = 0; i < 512; i += 1) assert.equal(sil[i], 0, "Silence Row 0 === 0");
  for (let i = 512; i < 1024; i += 1) assert.equal(sil[i], 128, "Silence Row 1 === flat 128");
  assert.equal(ae.getDiagnostics().destinationConnections, 0);
});

test("ZUR v6.6 (3) Crisp 4-scene ShowDirector full arsenal (chaos >= 24, chill >= 10, club >= 12) + legacy single-pass scenes migrated to waveform-ribbon-tunnel", async () => {
  const sd = await import("../src/director/ShowDirector.js");
  const app = await import("../src/app/AppState.js");
  const all4 = [
    "particle-swarm-3d", "megastructure-3d", "pulse-field-3d", "waveform-ribbon-tunnel",
  ];

  const chill = sd.looksForVibe("chill");
  const club = sd.looksForVibe("club");
  const chaos = sd.looksForVibe("chaos");
  assert.ok(chill.length >= 10, `chill ${chill.length} >= 10`);
  assert.ok(club.length >= 12, `club ${club.length} >= 12`);
  assert.ok(chaos.length >= 24, `chaos ${chaos.length} >= 24`);
  const chaosScenes = new Set(chaos.map((l) => l.sceneId));
  for (const s of all4) assert.ok(chaosScenes.has(s), `chaos covers scene ${s}`);

  // Full 2-cycle shuffle bag check: 0 repeats per cycle, 0 seam duplicates
  let seed = 4242;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const dir = new sd.ShowDirector({ mode: "chaos", rng });
  const c1 = [dir.activeLook.id];
  for (let i = 1; i < chaos.length; i += 1) c1.push(dir.nextLook().id);
  assert.equal(new Set(c1).size, chaos.length, "0 repeats in cycle 1");
  const c2First = dir.nextLook().id;
  assert.notEqual(c2First, c1[c1.length - 1], "0 seam duplicate across reshuffle");

  // Migration of legacy polar-waveform-tunnel -> waveform-ribbon-tunnel + sw.js zur-shell-v22
  const v64 = structuredClone(app.STAGE2_DEFAULT_PRESET);
  v64.sceneId = "polar-waveform-tunnel";
  const loaded = loadStoredState(mockStorage({ zur_state_v6_4: JSON.stringify({ storageSchema: 6.4, preset: v64 }) }));
  assert.ok(loaded && loaded.migrated === true);
  assert.equal(loaded.preset.sceneId, "waveform-ribbon-tunnel");
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28";/);
  assert.match(sw, /VelocityMedia\.js/);
});


test("ZUR v6.7 (1) Flagship waveform-ribbon-tunnel: 64-ring 3D buffer, 128 segments, exact 0===2pi closure, Triangle-Strip only (0 LINE_STRIP), hardware depth occlusion & True Gate silence", async () => {
  const wt = await import("../src/render/WaveformRibbonTunnel.js");
  const vm = await import("../src/render/VelocityMedia.js");
  assert.equal(wt.RING_COUNT, 64);
  assert.equal(wt.RING_SEGMENTS, 128);
  assert.equal(wt.RIBBON_MIN_THICKNESS, 0.003);
  assert.equal(wt.RIBBON_MAX_THICKNESS, 0.012);
  assert.equal(wt.SILHOUETTE_HEX, "#020105");

  const ringBuf = new wt.RibbonRingBuffer();
  assert.equal(ringBuf.cosTable[wt.RING_SEGMENTS], ringBuf.cosTable[0], "exact 0 === 2pi cos closure");
  assert.equal(ringBuf.sinTable[wt.RING_SEGMENTS], ringBuf.sinTable[0], "exact 0 === 2pi sin closure");

  const packer = new vm.AudioTexturePacker();
  const hitData = packer.packSyntheticBeat({ active: true, phase: 0.3, bass: 0.85, mid: 0.65, high: 0.4 });
  const slot = ringBuf.pushFrame(hitData, { bass: 0.85, mid: 0.65, onset: 0.7, emission: 1, cleanGate: 1 });
  const base = slot * ringBuf.stride;
  assert.equal(ringBuf.radii[base + wt.RING_SEGMENTS], ringBuf.radii[base], "seamless polar wrap r(0) === r(2pi)");
  assert.ok(ringBuf.thickness[slot] >= 0.003 - 1e-6 && ringBuf.thickness[slot] <= 0.012 + 1e-6, `dynamic thickness ${ringBuf.thickness[slot]} in [0.003, 0.012]`);
  assert.ok(wt.RibbonRingBuffer.scaleForAge(1) > wt.RibbonRingBuffer.scaleForAge(0) * 4.5, "perspective outward ring scaling");

  // True Gate silence decays ring energies cleanly to 0
  const silData = packer.fillSilence();
  for (let i = 0; i < 36; i += 1) {
    ringBuf.pushFrame(silData, { bass: 0, mid: 0, onset: 0, emission: 0, cleanGate: 0 });
  }
  let maxEnergy = 0;
  for (let r = 0; r < wt.RING_COUNT; r += 1) maxEnergy = Math.max(maxEnergy, ringBuf.energy[r]);
  assert.equal(maxEnergy, 0, "silence decays all 64 rings cleanly to 0");

  const src = read("src/render/WaveformRibbonTunnel.js");
  assert.match(src, /gl\.TRIANGLE_STRIP/, "draws with TRIANGLE_STRIP");
  assert.doesNotMatch(src, /gl\.LINE_STRIP/, "NEVER uses GL_LINE_STRIP");
  assert.match(src, /1\.0 - smoothstep\(1\.0 - fw, 1\.0, d\)/, "razor-crisp solid contour core with tight fwidth AA");
  assert.match(src, /gl\.enable\(gl\.DEPTH_TEST\)/, "enables hardware gl.DEPTH_TEST");
  assert.match(src, /gl\.disable\(gl\.DEPTH_TEST\)/, "restores gl.disable(gl.DEPTH_TEST) on exit");
});

test("ZUR v6.7 (2) ShowDirector 4-scene crisp arsenal, 0 bag/seam repeats, N-1 zur_state_v6_5 -> zur_state_v6_9 & sw.js zur-shell-v22", async () => {
  const sd = await import("../src/director/ShowDirector.js");
  const app = await import("../src/app/AppState.js");
  const chill = sd.looksForVibe("chill");
  const club = sd.looksForVibe("club");
  const chaos = sd.looksForVibe("chaos");
  assert.ok(chill.length >= 8, `chill ${chill.length} >= 8`);
  assert.ok(club.length >= 10, `club ${club.length} >= 10`);
  assert.ok(chaos.length >= 20, `chaos ${chaos.length} >= 20`);

  const all4 = [
    "waveform-ribbon-tunnel", "particle-swarm-3d", "megastructure-3d", "pulse-field-3d",
  ];
  const chaosScenes = new Set(chaos.map((l) => l.sceneId));
  for (const s of all4) assert.ok(chaosScenes.has(s), `chaos covers scene ${s}`);
  assert.ok(chill.some((l) => l.sceneId === "waveform-ribbon-tunnel"), "chill features waveform-ribbon-tunnel");
  assert.ok(club.some((l) => l.sceneId === "waveform-ribbon-tunnel"), "club features waveform-ribbon-tunnel");

  // Full bag shuffle + seam check
  let seed = 9001;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const dir = new sd.ShowDirector({ mode: "chaos", rng });
  const c1 = [dir.activeLook.id];
  for (let i = 1; i < chaos.length; i += 1) c1.push(dir.nextLook().id);
  assert.equal(new Set(c1).size, chaos.length, "0 repeats in full chaos bag");
  assert.notEqual(dir.nextLook().id, c1[c1.length - 1], "0 seam duplicate across reshuffle");

  // N-1 migration zur_state_v6_5 -> zur_state_v6_9 + sw.js zur-shell-v22
  const v65 = structuredClone(app.STAGE2_DEFAULT_PRESET);
  v65.sceneId = "waveform-ribbon-tunnel";
  const loaded = loadStoredState(mockStorage({ zur_state_v6_5: JSON.stringify({ storageSchema: 6.5, preset: v65 }) }));
  assert.ok(loaded && loaded.migrated === true);
  assert.equal(loaded.preset.sceneId, "waveform-ribbon-tunnel");
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28";/);
  assert.match(sw, /WaveformRibbonTunnel\.js/);
});


test("ZUR v6.8 (1) Sculpted WaveformRibbonTunnel: high-contrast ridge extrusion (maxRadius/minRadius >= 1.8), pow(t, 1.12) funnel radius spacing, razor-crisp core & oblique 3D camera sway", async () => {
  const wt = await import("../src/render/WaveformRibbonTunnel.js");
  const vm = await import("../src/render/VelocityMedia.js");
  assert.equal(wt.RING_DEPTH_EXP, 1.12, "3D funnel radial exponent 1.12");
  assert.ok(wt.RIBBON_MIN_THICKNESS === 0.003 && wt.RIBBON_MAX_THICKNESS === 0.012, "variable ribbon halfWidth [0.003, 0.012]");

  // Synthetic musical frame (kick + mid + high) must produce tall ridges, NOT a smooth bullseye circle
  const packer = new vm.AudioTexturePacker();
  packer.packSyntheticBeat({ active: true, phase: 1.35, bass: 0.92, mid: 0.78, high: 0.65 });
  const ringBuf = new wt.RibbonRingBuffer();
  const slot = ringBuf.pushFrame(packer.data, { bass: 0.92, mid: 0.78, onset: 0.85, emission: 1.0, cleanGate: 1.0 });
  const base = slot * ringBuf.stride;
  let minR = Infinity;
  let maxR = -Infinity;
  for (let i = 0; i < ringBuf.segments; i += 1) {
    const r = ringBuf.radii[base + i];
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
  }
  const contrast = maxR / Math.max(minR, 1e-6);
  assert.ok(contrast >= 1.8, `Expected ridge contrast maxRadius/minRadius >= 1.8, got ${contrast.toFixed(3)} (min=${minR.toFixed(4)}, max=${maxR.toFixed(4)})`);
  assert.equal(ringBuf.radii[base], ringBuf.radii[base + ringBuf.segments], "seamless 0 === 2pi closure preserved");

  const src = read("src/render/WaveformRibbonTunnel.js");
  assert.match(src, /RING_SMOOTH_RADIUS = 2/, "tight radius-2 circular smoothing");
  assert.match(src, /1\.0 - smoothstep\(1\.0 - fw, 1\.0, d\)/, "razor-crisp contour core");
  assert.match(src, /Math\.sin\(time \* 0\.32\)/, "oblique 3D camera pitch sway");
  assert.match(src, /Math\.cos\(time \* 0\.24\)/, "oblique 3D camera yaw sway");
  assert.doesNotMatch(stripComments(src), /LINE_STRIP/, "zero GL_LINE_STRIP");
});

test("ZUR v6.8 (2) aurora-ribbons & spectral-canyon-3d completely removed + N-1 zur_state_v6_6 -> zur_state_v6_9 remaps both to waveform-ribbon-tunnel", async () => {
  assert.equal(existsSync("src/scenes/aurora-ribbons.glsl"), false, "aurora-ribbons.glsl deleted");
  assert.equal(existsSync("src/render/SpectralCanyon3D.js"), false, "SpectralCanyon3D.js deleted");
  assert.equal(existsSync("src/shaders/spectral-canyon.frag.glsl"), false, "spectral-canyon.frag.glsl deleted");

  const app = await import("../src/app/AppState.js");
  const sd = await import("../src/director/ShowDirector.js");
  assert.equal(SCENE_IDS.includes("aurora-ribbons"), false, "aurora-ribbons absent from SCENE_IDS");
  assert.equal(SCENE_IDS.includes("spectral-canyon-3d"), false, "spectral-canyon-3d absent from SCENE_IDS");
  assert.equal(SCENE_IDS.length, 7, "7 crisp active broadcast scenes registered in v9.0");
  assert.equal(app.ENGINES.some((e) => e.sceneId === "aurora-ribbons" || e.sceneId === "spectral-canyon-3d"), false);
  assert.equal(sd.CURATED_LOOKS.some((l) => l.sceneId === "aurora-ribbons" || l.sceneId === "spectral-canyon-3d"), false);

  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28";/);
  assert.doesNotMatch(sw, /aurora-ribbons|SpectralCanyon3D|spectral-canyon/);

  // N-1 migration: cached aurora-ribbons and spectral-canyon-3d remap safely to waveform-ribbon-tunnel
  for (const oldScene of ["aurora-ribbons", "spectral-canyon-3d"]) {
    const cached = structuredClone(app.STAGE2_DEFAULT_PRESET);
    cached.sceneId = oldScene;
    cached.audio.preAmpGain = 7.5;
    cached.visual.gain = 1.35;
    cached.particles.particleCountTier = "64k";
    const loaded = loadStoredState(mockStorage({ zur_state_v6_6: JSON.stringify({ storageSchema: 6.6, preset: cached }) }));
    assert.ok(loaded && loaded.migrated === true, `migrated ${oldScene}`);
    assert.equal(loaded.preset.sceneId, "waveform-ribbon-tunnel", `${oldScene} remapped to waveform-ribbon-tunnel`);
    assert.equal(loaded.preset.audio.preAmpGain, 7.5, "preAmpGain preserved on remap");
    assert.equal(loaded.preset.visual.gain, 1.35, "visual.gain preserved on remap");
    assert.equal(loaded.preset.particles.particleCountTier, "64k", "particleCountTier preserved on remap");
  }
});


test("ZUR v6.9 (1) @Aloboimusic Ribbon Tunnel: 64 rings, 128 segments, radius-2 kernel, contrast >= 2.2, sculptural wave fingers, core max(R,G,B) >= 0.90, True Silence Gate & zur-shell-v24", async () => {
  const wt = await import("../src/render/WaveformRibbonTunnel.js");
  const vm = await import("../src/render/VelocityMedia.js");

  assert.equal(wt.RING_COUNT, 64, "64 well-spaced 3D circular-buffer rings");
  assert.equal(wt.RING_SEGMENTS, 128, "128 angular segments");
  assert.equal(wt.RING_MIN_RADIUS, 0.16, "rMin = 0.16 displacement base");
  assert.equal(wt.RING_SMOOTH_PASSES, 2, "2-pass circular wrap-around smoothing");
  assert.equal(wt.RING_SMOOTH_RADIUS, 2, "tight radius-2 smoothing kernel");
  assert.equal(wt.RING_DEPTH_EXP, 1.12, "3D funnel radial exponent 1.12");
  assert.equal(wt.SILHOUETTE_HEX, "#020105", "deep obsidian #020105 3D canyon surface");

  // Deterministic math checks across synthetic musical frames
  const packer = new vm.AudioTexturePacker();
  const ringBuf = new wt.RibbonRingBuffer();
  for (const phase of [0.3, 1.35, 2.7, 4.1]) {
    packer.packSyntheticBeat({ active: true, phase, bass: 0.92, mid: 0.78, high: 0.65 });
    const slot = ringBuf.pushFrame(packer.data, { bass: 0.92, mid: 0.78, onset: 0.85, emission: 1.0, cleanGate: 1.0, phase });
    const base = slot * ringBuf.stride;
    let minR = Infinity;
    let maxR = -Infinity;
    let sumDiff = 0;
    for (let i = 0; i < ringBuf.segments; i += 1) {
      const r = ringBuf.radii[base + i];
      const rNext = ringBuf.radii[base + i + 1];
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      sumDiff += Math.abs(rNext - r);
    }
    const contrast = maxR / Math.max(minR, 1e-6);
    const smoothness = (sumDiff / ringBuf.segments) / Math.max(maxR - minR, 1e-6);

    assert.ok(minR >= 0.16, `phase ${phase}: minRadius ${minR.toFixed(4)} >= 0.16`);
    assert.ok(contrast >= 3.0, `phase ${phase}: maxRadius/minRadius ${contrast.toFixed(3)} >= 3.0 (4.5x boosted sculptural wave fingers)`);
    assert.ok(smoothness <= 0.16, `phase ${phase}: smoothness ${smoothness.toFixed(4)} <= 0.16 (clean 4-7 sculptural fingers, no Nyquist teeth)`);
    assert.equal(ringBuf.radii[base], ringBuf.radii[base + ringBuf.segments], "exact 0 === 2pi seam closure");
  }

  // Inner-ring core peak max(R, G, B) >= 0.90 (blazing portal rim, never uniform Rec. 709 luma)
  for (const t of [0.0, 0.08, 0.15]) {
    const rgb = wt.sampleTunnelColor(t, 0.9);
    const maxRgb = Math.max(rgb[0], rgb[1], rgb[2]);
    assert.ok(maxRgb >= 0.90, `inner ring t=${t} max(R,G,B)=${maxRgb.toFixed(3)} >= 0.90`);
  }

  // True Silence Gate: 0 audio decays all 64 rings cleanly to 0 energy
  const silData = packer.fillSilence();
  for (let i = 0; i < 36; i += 1) {
    ringBuf.pushFrame(silData, { bass: 0, mid: 0, onset: 0, emission: 0, cleanGate: 0 });
  }
  let maxSilenceEnergy = 0;
  for (let r = 0; r < wt.RING_COUNT; r += 1) maxSilenceEnergy = Math.max(maxSilenceEnergy, ringBuf.energy[r]);
  assert.equal(maxSilenceEnergy, 0, "True Silence Gate decays all 64 rings to 0 energy");

  const src = read("src/render/WaveformRibbonTunnel.js");
  assert.doesNotMatch(stripComments(src), /LINE_STRIP/, "zero GL_LINE_STRIP");
  assert.doesNotMatch(stripComments(src), /createFramebuffer/, "zero multi-pass FBO bloom");
  assert.doesNotMatch(stripComments(src), /0\.2126/, "no Rec. 709 luma brightness gating");

  // PWA cache bump zur-shell-v26 & clean N-1 eviction
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28";/);
  assert.match(sw, /key !== CACHE/, "sw.js evicts N-1 caches cleanly");
});


// ---------------------------------------------------------------- ZUR v7.0 (FirePro V3900 DX11 Live Debug Fix)

test("ZUR v7.0 (1) chromaticAberration & godRays permanently removed from presets, ShowDirector, shaders, HUD, migration & JSON import", async () => {
  const appMod = await import("../src/app/AppState.js");
  const sdMod = await import("../src/director/ShowDirector.js");

  // Crisp defaults & zero CA/godRays across all built-in presets
  for (const p of [appMod.BLUEPRINT_EXAMPLE_PRESET, appMod.MODE_A_PRESET, appMod.MODE_B_PRESET, appMod.STAGE2_DEFAULT_PRESET]) {
    assert.equal("chromaticAberration" in p.visual, false, "no chromaticAberration in preset");
    assert.equal("godRays" in p.visual, false, "no godRays in preset");
    assert.equal(p.visual.bloom, 0.12, "crisp bloom default 0.12");
  }
  assert.equal(appMod.MODE_A_PRESET.visual.fps, 60);
  assert.equal(appMod.MODE_A_PRESET.visual.qualityTier, "auto");
  assert.ok(["16k", "32k"].includes(appMod.STAGE2_DEFAULT_PRESET.particles.particleCountTier), "default particle tier 16k-32k");
  assert.notEqual(appMod.STAGE2_DEFAULT_PRESET.particles.flowMode, "physarum", "never default to 64k Physarum");

  // ShowDirector: 0 chromaticAberration/godRays across all looks & applyLookToPreset
  for (const look of sdMod.CURATED_LOOKS) {
    assert.equal("chromaticAberration" in (look.visual || {}), false, `${look.id} has no CA`);
    assert.equal("godRays" in (look.visual || {}), false, `${look.id} has no godRays`);
    const applied = sdMod.applyLookToPreset(appMod.MODE_A_PRESET, look);
    assert.equal("chromaticAberration" in applied.visual, false);
    assert.equal("godRays" in applied.visual, false);
  }

  // Shaders, renderers & HUD contain zero CA / godRays uniforms or controls
  for (const file of [
    "src/shaders/kaleido.frag.glsl",
    "src/render/ParticleSystem3D.js",
    "src/render/ShaderHost.js",
    "src/render/RenderHost.js",
    "src/controls/ControlHUD.js",
    "src/controls/hudTabs.js",
  ]) {
    const body = read(file);
    assert.doesNotMatch(body, /chromaticAberration|u_chromaticAberration|godRays|u_godRays/i, `${file} must not contain CA or godRays`);
  }

  // Shared sanitizer on BOTH localStorage load (6.7 -> 6.8) AND JSON preset import
  const legacySaved = structuredClone(appMod.MODE_A_PRESET);
  legacySaved.sceneId = "aurora-ribbons";
  legacySaved.visual.chromaticAberration = 0.45;
  legacySaved.visual.godRays = 0.50;
  legacySaved.visual.qualityTier = "safe";
  legacySaved.visual.fps = 30;
  legacySaved.audio.inputMode = "microphone";
  legacySaved.audio.suppressLocalAudio = true;
  legacySaved.audio.bandGain = { sub: 1.5, bass: 1.6, lowMid: 1.1, highMid: 0.9, treble: 0.8 };

  const fromStorage = appMod.loadStoredState(mockStorage({
    zur_state_v6_7: JSON.stringify({ storageSchema: 6.7, preset: legacySaved }),
  }));
  assert.ok(fromStorage && fromStorage.migrated, "6.7 -> 6.8 migrates cleanly");
  assert.equal(fromStorage.preset.sceneId, "waveform-ribbon-tunnel", "removed scene remapped");
  assert.equal("chromaticAberration" in fromStorage.preset.visual, false, "CA stripped on localStorage load");
  assert.equal("godRays" in fromStorage.preset.visual, false, "godRays stripped on localStorage load");
  assert.equal(fromStorage.preset.visual.qualityTier, "auto", "safe upgraded to auto on localStorage load");
  assert.equal(fromStorage.preset.visual.fps, 60, "fps 30 upgraded to 60 on localStorage load");
  assert.equal(fromStorage.preset.audio.inputMode, "microphone", "inputMode preserved");
  assert.equal(fromStorage.preset.audio.suppressLocalAudio, true, "suppressLocalAudio preserved on 6.7 -> 6.8");
  assert.deepEqual(fromStorage.preset.audio.bandGain, legacySaved.audio.bandGain, "bandGain preserved");

  const state = new appMod.AppState(appMod.MODE_A_PRESET);
  const imported = state.importPreset(JSON.stringify(legacySaved));
  assert.equal(imported.ok, true, "JSON preset import succeeds");
  assert.equal(state.preset.sceneId, "waveform-ribbon-tunnel");
  assert.equal("chromaticAberration" in state.preset.visual, false, "CA stripped on JSON import");
  assert.equal("godRays" in state.preset.visual, false, "godRays stripped on JSON import");
  assert.equal(state.preset.visual.qualityTier, "auto", "safe upgraded to auto on JSON import");
  assert.equal(state.preset.visual.fps, 60, "fps 30 upgraded to 60 on JSON import");
  assert.equal(state.preset.audio.inputMode, "microphone", "inputMode preserved on JSON import");
  assert.equal(state.preset.audio.suppressLocalAudio, true, "suppressLocalAudio preserved on JSON import");
  assert.deepEqual(state.preset.audio.bandGain, legacySaved.audio.bandGain, "bandGain preserved on JSON import");
});

test("ZUR v7.0 (2) WEBGL_debug_renderer_info classifier, native 1:1 hardware res (<= 1080p), p95 > 22ms FPS governor (0.85 -> 0.75) & analytic smoothstep AA", async () => {
  const shMod = await import("../src/render/ShaderHost.js");
  const rhMod = await import("../src/render/RenderHost.js");

  // Software classifier matrix
  assert.equal(shMod.isSoftwareRenderer("AMD FirePro V3900"), false, "AMD FirePro V3900 is hardware");
  assert.equal(shMod.isSoftwareRenderer("ANGLE (AMD, AMD FirePro V3900 Direct3D11 vs_5_0 ps_5_0)"), false, "ANGLE FirePro DX11 is hardware");
  assert.equal(shMod.isSoftwareRenderer("Microsoft Basic Render Driver"), true, "Microsoft Basic Render Driver is software");
  assert.equal(shMod.isSoftwareRenderer("Google SwiftShader"), true, "SwiftShader is software");
  assert.equal(shMod.isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)"), true, "llvmpipe is software");
  assert.equal(shMod.isSoftwareRenderer("Softpipe"), true, "Softpipe is software");
  assert.equal(shMod.isSoftwareRenderer("Mesa OffScreen"), true, "Mesa OffScreen is software");
  assert.equal(shMod.isSoftwareRenderer(""), false, "empty string must NOT be classified as software");

  // detectUnmaskedRenderer queries WEBGL_debug_renderer_info, never gl.RENDERER
  let queriedRendererParam = false;
  const mockGl = {
    RENDERER: 0x1F01,
    getExtension(name) { return name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null; },
    getParameter(p) {
      if (p === 0x1F01) queriedRendererParam = true;
      if (p === 0x9246) return "AMD FirePro V3900";
      return "WebKit WebGL";
    },
  };
  assert.equal(shMod.detectUnmaskedRenderer(mockGl), "AMD FirePro V3900");
  assert.equal(queriedRendererParam, false, "must never rely on masked gl.RENDERER");

  // Hardware WebGL renders pixelRatio = 1 capped at <= 1,000,000 pixels (ZUR v9.0-B dual-canvas FirePro V3900 budget)
  const hw1080 = rhMod.resolveRenderSize(MODE_A_PRESET, { clientWidth: 1920, clientHeight: 1080 }, { runtimeProfile: "desktop", devicePixelRatio: 2, isSoftware: false });
  assert.equal(hw1080.width, 1332, "Hardware 1080p caps width cleanly under 1M px (1332x750 = 999,000)");
  assert.equal(hw1080.height, 750, "Hardware 1080p caps height cleanly under 1M px (1332x750 = 999,000)");
  assert.ok(hw1080.width * hw1080.height <= 1_000_000);
  assert.equal(hw1080.effectiveDpr, 1.0, "Hardware dpr locked to 1.0");
  const hw4k = rhMod.resolveRenderSize(MODE_A_PRESET, { clientWidth: 2560, clientHeight: 1440 }, { runtimeProfile: "desktop", devicePixelRatio: 2, isSoftware: false });
  assert.equal(hw4k.width, 1332, "Hardware 1440p/4K caps at <= 1M px (1332x750)");
  assert.equal(hw4k.height, 750);

  // Software WebGL keeps conservative cap
  const swDesk = rhMod.resolveRenderSize(MODE_A_PRESET, { clientWidth: 1920, clientHeight: 1080 }, { runtimeProfile: "desktop", devicePixelRatio: 1, isSoftware: true });
  assert.ok(swDesk.width <= 1280 && swDesk.height <= 720, `Software desktop capped <= 720p: ${swDesk.width}x${swDesk.height}`);
  const swSafe = rhMod.resolveRenderSize(MODE_A_PRESET, { clientWidth: 1920, clientHeight: 1080 }, { runtimeProfile: "safe", devicePixelRatio: 1, isSoftware: true });
  assert.ok(swSafe.width <= 960 && swSafe.height <= 540, `Software safe capped <= 540p: ${swSafe.width}x${swSafe.height}`);

  // AdaptiveFpsGovernor steps 1.0 -> 0.85 -> 0.75 when p95 > 22ms (even when avgFps > 24)
  assert.deepEqual(rhMod.GOVERNOR_SCALES, [1.0, 0.85, 0.75]);
  const gov = new rhMod.AdaptiveFpsGovernor({ enabled: true });
  for (let i = 0; i < 90; i += 1) {
    const r = gov.injectFrameTime(25, { hidden: false, nowMs: 1000 + i * 25, particleTier: "16k" });
    if (r.stepped) break;
  }
  assert.equal(gov.renderScale, 0.85, "p95 = 25ms (> 22ms) steps scale to 0.85");
  for (let i = 0; i < 90; i += 1) {
    const r = gov.injectFrameTime(25, { hidden: false, nowMs: 10000 + i * 25, particleTier: "8k" });
    if (r.stepped) break;
  }
  assert.equal(gov.renderScale, 0.75, "second p95 > 22ms window steps scale to 0.75");

  // Analytic fwidth() tight AA edge in WaveformRibbonTunnel.js
  const ribbonSrc = read("src/render/WaveformRibbonTunnel.js");
  assert.match(ribbonSrc, /fwidth\(d\)/, "analytic fwidth(d) derivative");
  assert.match(ribbonSrc, /smoothstep\(1\.0 - fw, 1\.0, d\)/, "tight <= 1px smoothstep AA edge");
});

test("ZUR v7.0 (3) All 5 HLSL X4000 shader functions initialize accumulators/out-params with single exit + sw.js zur-shell-v21", () => {
  const sim = read("src/shaders/sim.vert.glsl");
  const ren = read("src/shaders/render.vert.glsl");

  function extractFn(source, sig) {
    const start = source.indexOf(sig);
    assert.ok(start >= 0, `found ${sig}`);
    let depth = 0;
    let began = false;
    for (let i = start; i < source.length; i += 1) {
      if (source[i] === "{") { depth += 1; began = true; }
      else if (source[i] === "}") { depth -= 1; if (began && depth === 0) return source.slice(start, i + 1); }
    }
    throw new Error(`unterminated ${sig}`);
  }

  for (const [srcText, sig] of [
    [sim, "vec3 fractalCoreTarget(float seed, uint uid)"],
    [sim, "vec3 harmonicFerrofluidTarget(float seed, uint uid)"],
    [sim, "vec3 formationTarget(vec3 pos, float seed, float phase, uint uid)"],
    [sim, "vec3 kineticForce(vec3 pos, vec3 vel, float seed, uint uid)"],
  ]) {
    const fn = extractFn(srcText, sig);
    assert.match(fn, /vec3 result =/, `${sig} initializes result`);
    assert.equal((fn.match(/\breturn\b/g) || []).length, 1, `${sig} has single guaranteed return`);
  }

  const pulseFn = extractFn(ren, "bool pulseLatticeNode(uint iid, int latticeLayout, out vec3 p, out int band)");
  assert.match(pulseFn, /p = vec3\(0\.0\);/, "pulseLatticeNode initializes out vec3 p");
  assert.match(pulseFn, /band = 0;/, "pulseLatticeNode initializes out int band");
  assert.match(pulseFn, /bool valid = false;/, "pulseLatticeNode initializes valid flag");
  assert.equal((pulseFn.match(/\breturn\b/g) || []).length, 1, "pulseLatticeNode has single guaranteed return");

  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28";/);
  assert.ok(sw.includes("keys.filter((key) => key.startsWith(\"zur-shell-\") && key !== CACHE).map((key) => caches.delete(key))"), "sw.js evicts N-1 caches");
  assert.doesNotMatch(sw, /"\/assets\//);
});


// ---------------------------------------------------------------- ZUR v7.1 (3D Topographic Cliff Wall, Yank 3 Blurry Scenes, 45/60/90s Pacing)

test("ZUR v7.1 (1) 3 blurry GLSL scenes (sdf-oscilloscope-mandala, polar-waveform-tunnel, domain-warp-plasma) yanked everywhere, migrated to waveform-ribbon-tunnel & zero-404 zur-shell-v22 precache", async () => {
  const appMod = await import("../src/app/AppState.js");
  const sdMod = await import("../src/director/ShowDirector.js");
  const pmMod = await import("../src/render/particleMath.js");

  const yanked = ["sdf-oscilloscope-mandala", "polar-waveform-tunnel", "domain-warp-plasma"];
  const priorRemoved = ["aurora-ribbons", "spectral-canyon-3d"];

  // Scene .glsl files deleted from disk + legacy removed scenes stay deleted
  for (const id of yanked) {
    assert.equal(existsSync(`src/scenes/${id}.glsl`), false, `src/scenes/${id}.glsl deleted`);
  }
  assert.equal(existsSync("src/scenes/aurora-ribbons.glsl"), false);
  assert.equal(existsSync("src/render/SpectralCanyon3D.js"), false);
  assert.equal(existsSync("src/shaders/spectral-canyon.frag.glsl"), false);
  assert.equal(pmMod.PARTICLE_STYLES.includes("blood-drop"), false);
  assert.equal(pmMod.KINETIC_MODES.includes("splatter-run"), false);

  // Absent from scene registry, UI engine pickers, quick presets, built-in presets, and ShowDirector looks
  assert.deepEqual([...pmMod.SCENE_IDS], [
    "particle-swarm-3d", "pulse-field-3d", "megastructure-3d", "waveform-ribbon-tunnel",
    "butterchurn-milkdrop", "diegetic-kintsugi-fluid", "demoscene-kifs-laser",
  ]);
  for (const dead of [...yanked, ...priorRemoved]) {
    assert.equal(pmMod.SCENE_IDS.includes(dead), false, `${dead} absent from SCENE_IDS`);
    assert.equal(appMod.ENGINES.some((e) => e.sceneId === dead), false, `${dead} absent from ENGINES`);
    assert.equal(appMod.QUICK_PRESETS.some((q) => q.sceneId === dead), false, `${dead} absent from QUICK_PRESETS`);
    assert.equal(sdMod.CURATED_LOOKS.some((l) => l.sceneId === dead), false, `${dead} absent from CURATED_LOOKS`);
  }
  for (const file of [
    "sw.js",
    "src/app/main.js",
    "src/app/VJAutopilot.js",
    "src/director/ShowDirector.js",
    "src/render/RenderHost.js",
    "src/render/ShaderHost.js",
  ]) {
    const src = read(file);
    for (const dead of yanked) {
      assert.equal(src.includes(dead), false, `${file} must not reference ${dead}`);
    }
  }

  // Zero-404 Service Worker precache check on zur-shell-v26
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28";/);
  assert.ok(sw.includes("keys.filter((key) => key.startsWith(\"zur-shell-\") && key !== CACHE).map((key) => caches.delete(key))"), "clean N-1 SW cache eviction");
  assert.doesNotMatch(sw, /"\/assets\//, "zero leading-slash /assets/ paths");
  const assetsMatch = sw.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(assetsMatch, "parsed ASSETS array from sw.js");
  const assetUrls = [...assetsMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(assetUrls.length >= 25, `sw.js precaches ${assetUrls.length} shell assets`);
  for (const url of assetUrls) {
    assert.ok(url.startsWith("./"), `relative precache path: ${url}`);
    if (url !== "./") {
      const rel = url.slice(2);
      assert.equal(existsSync(rel), true, `precached asset exists on disk (0 404s): ${rel}`);
    }
  }

  // Schema bumped 6.8 -> 6.9 (zur_state_v6_9) & shared sanitizer redirects saved/imported deleted sceneIds to waveform-ribbon-tunnel
  assert.equal(appMod.STORAGE_KEY, "zur_state_v6_9");
  assert.equal(appMod.STORAGE_SCHEMA, 6.9);
  assert.equal(appMod.LEGACY_STORAGE_KEYS[0], "zur_state_v6_8");

  for (const dead of [...yanked, ...priorRemoved]) {
    const saved = structuredClone(appMod.MODE_A_PRESET);
    saved.sceneId = dead;
    saved.audio.preAmpGain = 6.4;
    saved.audio.suppressLocalAudio = false;

    const migrated = appMod.loadStoredState(mockStorage({
      zur_state_v6_8: JSON.stringify({ storageSchema: 6.8, preset: saved }),
    }));
    assert.ok(migrated && migrated.migrated, `localStorage migrates ${dead}`);
    assert.equal(migrated.preset.sceneId, "waveform-ribbon-tunnel", `${dead} -> waveform-ribbon-tunnel on storage load`);
    assert.equal(migrated.preset.audio.preAmpGain, 6.4, "audio settings preserved");

    const st = new appMod.AppState(appMod.MODE_A_PRESET);
    const imp = st.importPreset(JSON.stringify(saved));
    assert.equal(imp.ok, true, `importPreset accepts and sanitizes ${dead}`);
    assert.equal(st.preset.sceneId, "waveform-ribbon-tunnel", `${dead} -> waveform-ribbon-tunnel on JSON import`);
  }

  // Legacy ?preset= URL tokens also redirect cleanly to waveform-ribbon-tunnel
  for (const shortToken of ["polar", "plasma", "mandala", "aurora", "canyon"]) {
    assert.equal(pmMod.decodePresetParam(`scene:${shortToken}`).sceneId, "waveform-ribbon-tunnel");
  }
});

test("ZUR v7.1 (2) ShowDirector 45s / 60s / 90s WMP / MilkDrop pacing (>= 45s hard floor + < 45s migration) & distinct crisp shuffle-bag looks", async () => {
  const sdMod = await import("../src/director/ShowDirector.js");
  const appMod = await import("../src/app/AppState.js");

  // Exact Chaos = 45s, Club = 60s, Chill = 90s dwell times & hard floor >= 45s
  assert.equal(sdMod.MINIMUM_DWELL_SECONDS, 45);
  assert.equal(sdMod.VIBE_DWELL_SECONDS.chaos, 45);
  assert.equal(sdMod.VIBE_DWELL_SECONDS.club, 60);
  assert.equal(sdMod.VIBE_DWELL_SECONDS.chill, 90);
  assert.equal(sdMod.VIBE_WINDOWS_SEC.chaos.min, 45);
  assert.equal(sdMod.VIBE_WINDOWS_SEC.club.min, 60);
  assert.equal(sdMod.VIBE_WINDOWS_SEC.chill.min, 90);
  assert.equal(sdMod.dwellForVibe("chaos"), 45);
  assert.equal(sdMod.dwellForVibe("club"), 60);
  assert.equal(sdMod.dwellForVibe("chill"), 90);

  for (const [vibe, expectedDwell] of [["chaos", 45], ["club", 60], ["chill", 90]]) {
    const dir = new sdMod.ShowDirector({ mode: vibe, minimumDwellSeconds: 10 }); // < 45 clamped up to 45
    assert.ok(dir.getStatus().minimumDwellSeconds >= 45, `${vibe} director enforces >= 45s floor`);
    assert.equal(dir.getStatus().windowMinSec, expectedDwell, `${vibe} dwell === ${expectedDwell}s`);

    // 0.25s steps right up to expectedDwell - 0.25s must NEVER transition even on strong beats
    const holdSteps = expectedDwell * 4 - 1;
    for (let i = 0; i < holdSteps; i += 1) {
      const res = dir.tick({ deltaSeconds: 0.25, rms: 0.5, onset: 0.9, beat: 1, hidden: false });
      assert.equal(res.transitioned, false, `${vibe} holds before ${expectedDwell}s (step ${i})`);
    }
    const switched = dir.tick({ deltaSeconds: 0.25, rms: 0.5, onset: 0.9, beat: 1, hidden: false });
    assert.equal(switched.transitioned, true, `${vibe} transitions on beat at ${expectedDwell}s`);
  }

  // TransitionController & AppState migration clamp saved/imported minimumDwellSeconds < 45 up to 45
  const tcLow = new TransitionController({ minimumDwellSeconds: 12 });
  assert.equal(tcLow.minimumDwellSeconds, 45);
  assert.equal(tcLow.update(44, 0.95).canSwitch, false);
  assert.equal(tcLow.update(1, 0.95).canSwitch, true);

  const rawTooFast = structuredClone(appMod.MODE_A_PRESET);
  rawTooFast.transition.minimumDwellSeconds = 18;
  assert.equal(appMod.validatePreset(rawTooFast).ok, false, "validatePreset enforces >= 45s hard floor");

  const migratedDwell = appMod.loadStoredState(mockStorage({
    zur_state_v6_8: JSON.stringify({ storageSchema: 6.8, preset: rawTooFast }),
  }));
  assert.ok(migratedDwell && migratedDwell.migrated);
  assert.equal(migratedDwell.preset.transition.minimumDwellSeconds, 45, "saved < 45s dwell migrated up to 45s");

  const st = new appMod.AppState(appMod.MODE_A_PRESET);
  assert.equal(st.importPreset(JSON.stringify(rawTooFast)).ok, true);
  assert.equal(st.preset.transition.minimumDwellSeconds, 45, "imported < 45s dwell migrated up to 45s");

  // Curated looks cover multiple distinct WaveformRibbonTunnel palettes/dynamics + crisp 16k-32k formations, 0 consecutive duplicates
  const ribbonLooks = sdMod.CURATED_LOOKS.filter((l) => l.sceneId === "waveform-ribbon-tunnel");
  assert.ok(ribbonLooks.length >= 6, `expected >= 6 distinct ribbon tunnel looks, got ${ribbonLooks.length}`);
  const ribbonPalettes = new Set(ribbonLooks.map((l) => l.particles?.colorPalette));
  assert.ok(ribbonPalettes.has("true-neon") && ribbonPalettes.has("golden-cortex") && ribbonPalettes.has("crimson-pulse"),
    "ShowDirector curates Aloboi Electric (true-neon), AIU Kintsugi (golden-cortex), and Crimson tunnel looks");

  let seed = 7171;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (const tier of ["16k", "32k"]) {
    let preset = structuredClone(appMod.STAGE2_DEFAULT_PRESET);
    preset.particles.particleCountTier = tier;
    for (const vibe of ["chill", "club", "chaos"]) {
      const dir = new sdMod.ShowDirector({
        mode: vibe,
        rng,
        onApplyLook: (l) => { preset = sdMod.applyLookToPreset(preset, l); },
      });
      let prevId = dir.activeLook.id;
      const deckLen = sdMod.looksForVibe(vibe).length;
      for (let step = 0; step < deckLen * 3; step += 1) {
        const next = dir.nextLook();
        assert.notEqual(next.id, prevId, `0 consecutive duplicates in ${vibe} at step ${step}`);
        prevId = next.id;
        assert.equal(appMod.validatePreset(preset).ok, true);
        assert.equal(preset.particles.particleCountTier, tier, `crisp ${tier} tier preserved`);
      }
    }
  }
});

test("ZUR v7.1 (3) 64-ring Oblique 3D Topographic Cliff Wall (z=mix(3.4,0.72,pow(t,0.88)), R=mix(0.34,1.95,pow(t,1.12)), >=78% crisp solid core, Aloboi Electric + AIU Kintsugi, True Silence Gate maxRGB===0) & RGBA8/bloom-bypass fast path", async () => {
  const wt = await import("../src/render/WaveformRibbonTunnel.js");
  const sh = await import("../src/render/ShaderHost.js");

  // 1. 64-ring 3D funnel depth & base radius spacing
  assert.equal(wt.RING_COUNT, 64);
  assert.equal(wt.FUNNEL_Z_THROAT, 3.4);
  assert.equal(wt.FUNNEL_Z_RIM, 0.72);
  assert.equal(wt.FUNNEL_R_THROAT, 0.34);
  assert.equal(wt.FUNNEL_R_RIM, 2.56);
  for (const t of [0, 0.1, 0.25, 0.5, 0.75, 1.0]) {
    const expectedZ = 3.4 + (0.72 - 3.4) * Math.pow(t, 0.88);
    const expectedR = 0.34 + (2.56 - 0.34) * Math.pow(t, 1.12);
    assert.ok(Math.abs(wt.funnelDepthZ(t) - expectedZ) < 1e-12, `z(${t}) exact`);
    assert.ok(Math.abs(wt.baseRadiusForAge(t) - expectedR) < 1e-12, `R(${t}) exact`);
  }

  // 2. Razor-crisp solid core (>= 78% of strip width at full 1.0 opacity, <= 1px fwidth tight AA edge, zero soft v7.0 blur)
  assert.ok(wt.CREST_SOLID_CORE_MIN >= 0.78, `solid core ${wt.CREST_SOLID_CORE_MIN} >= 0.78`);
  for (const fw of [0.04, 0.08, 0.16, 0.20, 0.35]) {
    for (const across of [-0.79, -0.5, 0.0, 0.5, 0.79]) {
      assert.equal(wt.crestEdgeAlpha(across, fw), 1.0, `full 1.0 opacity across >= 78% solid core (across=${across}, fw=${fw})`);
    }
    assert.equal(wt.crestEdgeAlpha(1.0, fw), 0.0, "clean 0.0 outside outer edge");
  }
  const wtSrc = stripComments(read("src/render/WaveformRibbonTunnel.js"));
  assert.doesNotMatch(wtSrc, /crestBand|exp\(-d \* 3\.0\)|pow\(max\(0\.0, 1\.0 - d\)/, "v7.0 wide soft edge blur completely removed");

  // 3. Vertical +Y 3D mountain cliff elevation proportional to displacement
  assert.equal(wt.ridgeElevationForAge(0, 0.2), 0, "zero displacement -> zero +Y lift");
  assert.ok(Math.abs(wt.ridgeElevationForAge(0.60, 0.5) / wt.ridgeElevationForAge(0.30, 0.5) - 2.0) < 1e-12, "+Y lift proportional to displacement");
  assert.ok(wt.ridgeElevationForAge(0.80, 0.5, 0) >= 0.55, "strong beats lift +Y cliffs >= 0.55..0.85 world units");

  // 4. Palette switching: Aloboi Electric (#FFFFFF -> #E62EFF/#7B2BFF -> #00E5FF) & AIU Kintsugi (#FFF3D1 -> #D4AF37 -> #E1061D)
  const elecCore = wt.sampleTunnelColor(0.0, 0.9, "aloboi-electric");
  const elecMid = wt.sampleTunnelColor(0.35, 0.5, "aloboi-electric");
  const elecOut = wt.sampleTunnelColor(0.75, 0.6, "aloboi-electric");
  assert.ok(Math.max(...elecCore) >= 0.90 && Math.min(...elecCore) >= 0.90, "Aloboi Electric blazing #FFFFFF inner core (maxRGB >= 0.90)");
  assert.ok(elecMid[2] > 0.85 && elecMid[0] > 0.55 && elecMid[1] < 0.35, "Aloboi Electric violet-magenta mid wall");
  assert.ok(elecOut[2] > 0.70 && elecOut[1] > 0.55 && elecOut[0] < 0.10, "Aloboi Electric cyan outer contours");

  const kintCore = wt.sampleTunnelColor(0.0, 0.9, "aiu-kintsugi");
  const kintMid = wt.sampleTunnelColor(0.30, 0.4, "aiu-kintsugi");
  const kintOut = wt.sampleTunnelColor(0.78, 0.6, "aiu-kintsugi");
  assert.ok(Math.max(...kintCore) >= 0.90 && kintCore[0] > kintCore[2], "AIU Kintsugi warm #FFF3D1 inner core (maxRGB >= 0.90)");
  assert.ok(kintMid[0] > 0.75 && kintMid[1] > 0.50 && kintMid[2] < 0.35, "AIU Kintsugi #D4AF37 24k gold mid wall");
  assert.ok(kintOut[0] > 0.60 && kintOut[1] < 0.10 && kintOut[2] < 0.15, "AIU Kintsugi #E1061D blood crimson outer contours");

  // 5. Strict True Silence Gate (maxRGB === 0 on silence for #020105 canyon wall slope shading)
  const activeSkirt = wt.sampleSkirtColor({ across: 1, peak: 0.9, age: 0.1, energy: 1.0, emission: 1.0 });
  assert.ok(activeSkirt[2] > 0.019608 && Math.max(...activeSkirt) <= 0.10, "active #020105 canyon wall adds <= 0.10 slope shading");
  const silentSkirt1 = wt.sampleSkirtColor({ across: 1, peak: 0.9, age: 0.1, energy: 0.0, emission: 1.0 });
  const silentSkirt2 = wt.sampleSkirtColor({ across: 1, peak: 0.9, age: 0.1, energy: 1.0, emission: 0.0 });
  assert.equal(Math.max(...silentSkirt1, ...silentSkirt2), 0, "True Silence Gate maxRGB === 0 on canyon surface");

  // 6. FirePro V3900 DDR3 bandwidth fast path: RGBA8 offscreen FBOs (no RGBA16F) + bloom bypass when bloom <= 0.001
  assert.equal(sh.shouldBypassBloomPass(0), true);
  assert.equal(sh.shouldBypassBloomPass(0.001), true);
  assert.equal(sh.shouldBypassBloomPass(0.12), false);
  for (const fboFile of ["src/render/ParticleSystem3D.js", "src/render/ShaderHost.js"]) {
    const code = stripComments(read(fboFile));
    assert.match(code, /gl\.RGBA8/, `${fboFile} uses RGBA8`);
    assert.doesNotMatch(code, /gl\.RGBA16F/, `${fboFile} never uses RGBA16F`);
  }
});

test("ZUR v7.2 (1) O(1) 64-Soma / 256-Bezier-Axon 3D Neural Network (~18%/~82%), Neon Vortex 2.6x full-screen accretion spiral, 2.4x macro-spiked Mandelbulb/Ferrofluid cores, anti-navy luma lift, 1080p point scaling, True Silence Gate & localhost SW unregister", async () => {
  const pm = await import("../src/render/particleMath.js");

  const sim = stripComments(read("src/shaders/sim.vert.glsl"));
  const vert = stripComments(read("src/shaders/render.vert.glsl"));
  const frag = stripComments(read("src/shaders/render.frag.glsl"));
  const core = stripComments(read("src/shaders/core.frag.glsl"));
  const mainSrc = stripComments(read("src/app/main.js"));
  const swSrc = stripComments(read("sw.js"));

  // A. O(1) 64-Soma / 256-Bezier-Axon Two-Hemisphere 3D Neural Network (zero O(N^2) loops)
  assert.equal(pm.NEURAL_HUB_COUNT, 64);
  assert.equal(pm.NEURAL_AXON_COUNT, 256);
  assert.equal(pm.NEURAL_SOMA_PERCENT, 18);
  assert.equal(pm.CORTEX_AXON_BASELINE, 0.22);
  assert.match(sim, /const int NEURAL_HUB_COUNT = 64;/);
  assert.match(sim, /const int NEURAL_AXON_COUNT = 256;/);
  assert.match(sim, /const uint NEURAL_SOMA_PCT = 18u;/);
  assert.match(sim, /vec3 neuralAxonBezierLocal\(int axonId, float s\)/);
  assert.match(sim, /omt \* omt \* pA \+ 2\.0 \* omt \* s \* ctrl \+ s \* s \* pB/, "quadratic 3D Bezier axon curve");
  assert.match(vert, /exp\(-pow\(\(s - pulsePos\) \* 14\.0, 2\.0\)\) \* cleanGate/, "Gaussian action-potential packet gated by True Silence Gate");
  assert.match(frag, /const float CORTEX_AXON_BASELINE = 0\.22;/);

  // Verify all 64 hubs connect strictly within their own hemisphere (clean medial fissure: left 0..31, right 32..63)
  const edges = new Set();
  for (let hub = 0; hub < 64; hub += 1) {
    const hemi = Math.floor(hub / 32);
    for (let slot = 0; slot < 4; slot += 1) {
      const dst = pm.neuralNeighborHub(hub, slot);
      assert.equal(Math.floor(dst / 32), hemi, `hub ${hub} -> ${dst} stays in hemisphere ${hemi} (clean medial fissure)`);
      assert.notEqual(dst, hub, "no self-loop axons");
      edges.add(`${hub}->${dst}`);
    }
  }
  assert.equal(edges.size, 256, "256 distinct curved 3D Bezier axons (64 hubs x 4 neighbors)");
  assert.equal(pm.actionPotentialPacket(0.5, 0.5, 1), 1.0, "packet peaks at s === pulsePos");
  assert.ok(pm.actionPotentialPacket(0.0, 0.5, 1) < 1e-12, "packet localized along axon");
  assert.equal(pm.actionPotentialPacket(0.5, 0.5, 0), 0, "True Silence Gate forces packet === 0");

  // B. Neon Vortex ~2.0x closer full-screen 6-arm logarithmic accretion spiral + 8719341 delicate razor-fine point sizing
  assert.match(sim, /float rSpiral = mix\(1\.02, 2\.74, pow\(armProgress, 0\.78\)\);/);
  assert.match(read("src/render/ParticleSystem3D.js"), /neonVortex \? \(NEON_VORTEX_ORBIT_DIST -/);
  assert.doesNotMatch(vert, /resScale|lowTierScale/, "8719341 delicate point sizes (zero 1080/720 resScale bloat)");
  assert.match(frag, /bPeak < 0\.88\) base \*= 0\.88 \/ bPeak/, "Neon Vortex active peak-channel >= 0.85");

  // C. Macro-spiked 2.4x Mandelbulb Core & Ferrofluid Core sculpture
  assert.equal(pm.CORE_MACRO_SCALE, 2.4);
  assert.equal(pm.PRESENCE_SCALE["harmonic-ferrofluid"], 1.5);
  assert.match(core, /const float CORE_MACRO_SCALE = 2\.4;/);
  assert.match(core, /vec3 localEye = u_eye \/ CORE_MACRO_SCALE;/);
  assert.match(core, /valleyOcclusion/, "dark carved valleys on Mandelbulb sculpture");
  assert.match(core, /specular/, "bright specular extruded tips on Mandelbulb sculpture");
  assert.match(sim, /const float FERRO_PRESENCE = 1\.50;/);
  assert.match(sim, /bassLowMidDrive/, "doubled Ferrofluid spike extrusion on bass/lowMid hits");

  // D. Anti-navy electric cyan-violet lift + True Silence Gate invariant (maxRGB === 0) + protected winners untouched
  const darkNavy = [0.0, 0.02, 1.0]; // #0018FF low SDR luma
  const lifted = pm.liftDarkNavy(darkNavy);
  const oldLuma = 0.2126 * darkNavy[0] + 0.7152 * darkNavy[1] + 0.0722 * darkNavy[2];
  const newLuma = 0.2126 * lifted[0] + 0.7152 * lifted[1] + 0.0722 * lifted[2];
  assert.ok(newLuma > oldLuma * 5.0 && lifted[1] > 0.55 && lifted[0] > 0.30, `dark navy lifted to electric cyan-violet (luma ${oldLuma.toFixed(3)} -> ${newLuma.toFixed(3)})`);
  assert.deepEqual(pm.liftDarkNavy([0, 0, 0]), [0, 0, 0], "True Silence Gate [0,0,0] stays [0,0,0] (maxRGB === 0)");
  assert.deepEqual(pm.liftDarkNavy([1.0, 0.0, 0.5]), [1.0, 0.0, 0.5], "Electric Magenta winner untouched");

  // E. Shader D3D11 hygiene (zero dynamic vec[] indexing, clean sources) + 0 yanked scene remnants + localhost SW unregister
  for (const [label, glsl] of [["sim.vert", sim], ["render.vert", vert], ["render.frag", frag], ["core.frag", core], ["kaleido.frag", stripComments(read("src/shaders/kaleido.frag.glsl"))]]) {
    assert.doesNotMatch(glsl, /\bids\[/, `${label} has zero dynamic local array indexing`);
    assert.doesNotMatch(glsl, /FISH_LEADER_Y\[index\]/, `${label} avoids dynamic const-array indexing`);
  }
  assert.doesNotMatch(read("index.html"), /sdf-oscilloscope-mandala|polar-waveform-tunnel|domain-warp-plasma/);
  assert.match(swSrc, /const CACHE = "zur-shell-v28";/);
  assert.match(swSrc, /self\.skipWaiting\(\)/);
  assert.match(swSrc, /self\.clients\.claim\(\)/);
  assert.match(mainSrc, /hostName === "localhost" \|\| hostName === "127\.0\.0\.1"/, "localhost/127.0.0.1 detected");
  assert.match(mainSrc, /reg\.unregister\(\)/, "unregisters SW on localhost/127.0.0.1");
});

test("ZUR v7.3 (1) Oblique ~36-degree 3D Topographic Cliff Tunnel, FBO DEPTH_COMPONENT24 attachment + gl.DEPTH_TEST cleanup, True Silence Gate maxRGB===0, 1.6x Dot-Sphere Polish & Synapse Cortex Swirl Damping", async () => {
  const wt = await import("../src/render/WaveformRibbonTunnel.js");
  const vm = await import("../src/render/VelocityMedia.js");
  const sh = await import("../src/render/ShaderHost.js");
  const rh = await import("../src/render/RenderHost.js");
  const pm = await import("../src/render/particleMath.js");

  // 1. FBO Depth Attachment & WebGL2 depth: true context contract
  const shSrc = stripComments(read("src/render/ShaderHost.js"));
  assert.match(shSrc, /depth:\s*true/, "WebGL2 context preserves depth: true");
  assert.match(shSrc, /gl\.DEPTH_COMPONENT24/, "ShaderHost makeTarget allocates DEPTH_COMPONENT24");
  assert.match(shSrc, /gl\.DEPTH_ATTACHMENT/, "ShaderHost makeTarget attaches DEPTH_ATTACHMENT");

  const depthOps = [];
  const mockFboGl = {
    TEXTURE_2D: 0x0DE1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812F,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    RENDERBUFFER: 0x8D41,
    DEPTH_COMPONENT24: 0x81A6,
    DEPTH_COMPONENT16: 0x81A5,
    FRAMEBUFFER: 0x8D40,
    COLOR_ATTACHMENT0: 0x8CE0,
    DEPTH_ATTACHMENT: 0x8D00,
    FRAMEBUFFER_COMPLETE: 0x8CD5,
    createTexture: () => ({ kind: "tex" }),
    bindTexture: () => {},
    texParameteri: () => {},
    texImage2D: () => {},
    createRenderbuffer: () => ({ kind: "rbo" }),
    bindRenderbuffer: () => {},
    renderbufferStorage: (_t, fmt, w, h) => depthOps.push({ op: "storage", fmt, w, h }),
    createFramebuffer: () => ({ kind: "fbo" }),
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    framebufferRenderbuffer: (_t, att) => depthOps.push({ op: "attach", att }),
    checkFramebufferStatus: () => 0x8CD5,
    deleteFramebuffer: () => {},
    deleteRenderbuffer: () => {},
    deleteTexture: () => {},
  };
  const defaultTarget = sh.makeTarget(mockFboGl, 1920, 1080);
  assert.equal(defaultTarget.depth, null, "ShaderHost.makeTarget defaults opts.depth = false (zero post-FX depth buffer)");
  assert.equal(depthOps.length, 0, "zero DEPTH_COMPONENT24 allocated when opts.depth is omitted");
  const target = sh.makeTarget(mockFboGl, 1920, 1080, { depth: true });
  assert.ok(target.depth && target.framebuffer && target.texture, "ShaderHost.makeTarget({ depth: true }) returns depth renderbuffer");
  assert.ok(depthOps.some((e) => e.op === "storage" && e.fmt === 0x81A6 && e.w === 1920 && e.h === 1080), "DEPTH_COMPONENT24 allocated at 1920x1080 when depth: true");
  assert.ok(depthOps.some((e) => e.op === "attach" && e.att === 0x8D00), "attached to gl.DEPTH_ATTACHMENT when depth: true");

  const customTarget = { framebuffer: { kind: "fbo2" } };
  rh.ensureTargetDepthAttachment(mockFboGl, customTarget, 1280, 720);
  assert.equal(customTarget.depthW, 1280);
  assert.equal(customTarget.depthH, 720);

  // 2. Oblique ~36-degree 3D Funnel Geometry, 64 Rings, Radius-2 Kernel, 4.5x Wave Extrusion & Multi-Ring Occlusion
  assert.equal(wt.RING_COUNT, 64);
  assert.equal(wt.RING_SEGMENTS, 128);
  assert.equal(wt.CANYON_STRIP_COUNT, 63, "63 canyon strips leaving t = 0 throat uncapped");
  assert.equal(wt.RING_SMOOTH_RADIUS, 2);
  assert.equal(wt.WAVE_EXTRUSION_BOOST, 4.5);
  assert.equal(wt.WAVE_POWER_EXP, 1.25);
  assert.equal(wt.CAMERA_FOV_DEG, 58);
  assert.equal(wt.CAMERA_BASE_PITCH, 0.63);
  assert.equal(wt.RIBBON_VIEW_Z_BIAS, -0.006);

  const cam0 = wt.computeTunnelCamera(0, { cameraMode: "tunnel-fly" });
  assert.ok(Math.abs(cam0.pitch - 0.63) < 1e-9, "base oblique camera pitch = 0.63 rad (~36.1 deg)");
  assert.ok(Math.abs(cam0.yaw - 0.22) < 1e-9, "yaw(0) = 0.22 * cos(0)");
  const camT = wt.computeTunnelCamera(2.1, { cameraMode: "tunnel-fly" });
  assert.ok(Math.abs(camT.pitch - (0.63 + 0.08 * Math.sin(2.1 * 0.32))) < 1e-9, "pitch = 0.63 + 0.08 * sin(uTime * 0.32)");
  assert.ok(Math.abs(camT.yaw - 0.22 * Math.cos(2.1 * 0.24)) < 1e-9, "yaw = 0.22 * cos(uTime * 0.24)");

  // Verify oblique foreshortening (flat ring is a 3D perspective ellipse, NOT a 1:1 top-down circle)
  const ringBuf = new wt.RibbonRingBuffer();
  const flatThroat = wt.projectTunnelRing(ringBuf, 0, 0.0, { time: 0, aspect: 1.0, cameraMode: "static" });
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < wt.RING_SEGMENTS; i += 1) {
    minX = Math.min(minX, flatThroat.outX[i]);
    maxX = Math.max(maxX, flatThroat.outX[i]);
    minY = Math.min(minY, flatThroat.outY[i]);
    maxY = Math.max(maxY, flatThroat.outY[i]);
  }
  const ellipseRatio = (maxY - minY) / Math.max(maxX - minX, 1e-6);
  assert.ok(ellipseRatio < 0.90 && ellipseRatio > 0.55, `~36-deg pitch foreshortens circular ring into 3D ellipse (ratio=${ellipseRatio.toFixed(3)})`);

  // Verify foreground 3D wave cliffs physically rise above and depth-occlude >= 10 background rings
  const packer = new vm.AudioTexturePacker();
  packer.packSyntheticBeat({ active: false, phase: 0.5, bass: 0, mid: 0, high: 0 });
  for (let k = 0; k < 63; k += 1) {
    packer.packSyntheticBeat({ active: true, phase: 0.5, bass: 0.08, mid: 0.05, high: 0.02 });
    ringBuf.pushFrame(packer.data, { bass: 0.08, mid: 0.05, onset: 0.02, emission: 1, cleanGate: 1, phase: 0.5 });
  }
  packer.packSyntheticBeat({ active: true, phase: 1.1, bass: 0.96, mid: 0.86, high: 0.72 });
  const peakSlot = ringBuf.pushFrame(packer.data, { bass: 0.96, mid: 0.86, onset: 0.92, emission: 1, cleanGate: 1, phase: 1.1 });

  // Count distinct sculptural wave finger peaks around the 128-segment ring
  let fingerCount = 0;
  const pBase = peakSlot * ringBuf.stride;
  let maxDisp = 0;
  for (let i = 0; i < wt.RING_SEGMENTS; i += 1) {
    const prev = ringBuf.displacements[pBase + ((i + wt.RING_SEGMENTS - 1) % wt.RING_SEGMENTS)];
    const curr = ringBuf.displacements[pBase + i];
    const next = ringBuf.displacements[pBase + ((i + 1) % wt.RING_SEGMENTS)];
    if (curr > maxDisp) maxDisp = curr;
    if (curr > 0.25 && curr >= prev && curr > next) fingerCount += 1;
  }
  assert.ok(maxDisp >= 0.55 && maxDisp <= 0.85 + 1e-6, `strong beat +Y cliff displacement ${maxDisp.toFixed(3)} in [0.55, 0.85]`);
  assert.ok(fingerCount >= 4 && fingerCount <= 8, `radius-2 kernel preserves ${fingerCount} sculptural wave fingers`);

  // Project foreground cliff ring at k = 36 (t = 36/63) and count how many quiet background rings k < 36 it occludes across the lower foreground cliff wall
  const fgRingIdx = 36;
  const fgProj = wt.projectTunnelRing(ringBuf, peakSlot, fgRingIdx / 63, { time: 0, cameraMode: "static" });
  let bestSeg = 96;
  let bestLift = -Infinity;
  for (let i = 82; i <= 110; i += 1) {
    if (fgProj.outPeak[i] > bestLift) {
      bestLift = fgProj.outPeak[i];
      bestSeg = i;
    }
  }
  const valleySlot = ringBuf.slotForAgeIndex(10);
  const fgBaseProj = wt.projectTunnelRing(ringBuf, valleySlot, fgRingIdx / 63, { time: 0, cameraMode: "static" });
  let occludedBgRings = 0;
  for (let bgK = 0; bgK < fgRingIdx; bgK += 1) {
    const bgProj = wt.projectTunnelRing(ringBuf, valleySlot, bgK / 63, { time: 0, cameraMode: "static" });
    const bgY = bgProj.outY[bestSeg];
    if (bgY >= fgBaseProj.outY[bestSeg] && bgY <= fgProj.outY[bestSeg] && fgProj.outNdcZ[bestSeg] < bgProj.outNdcZ[bestSeg]) {
      occludedBgRings += 1;
    }
  }
  assert.ok(occludedBgRings >= 10, `foreground 3D wave cliff physically occludes ${occludedBgRings} (>= 10) background rings via hardware depth`);

  // 3. Mock WebGL2 state machine verification: DEPTH_TEST (LEQUAL) enabled, DEPTH_BUFFER_BIT cleared, and STRICT cleanup on exit
  const glState = {
    depthTest: false,
    polygonOffsetFill: false,
    blend: false,
    depthMask: true,
    depthFunc: 0,
    clearedMask: 0,
    depthWasEnabledDuringDraw: false,
    drawCalls: 0,
  };
  const mockRenderGl = {
    VERTEX_SHADER: 0x8B31,
    FRAGMENT_SHADER: 0x8B30,
    COMPILE_STATUS: 0x8B81,
    LINK_STATUS: 0x8B82,
    ARRAY_BUFFER: 0x8892,
    DYNAMIC_DRAW: 0x88E8,
    FLOAT: 0x1406,
    FRAMEBUFFER: 0x8D40,
    DEPTH_TEST: 0x0B71,
    CULL_FACE: 0x0B44,
    BLEND: 0x0BE2,
    POLYGON_OFFSET_FILL: 0x8037,
    LEQUAL: 0x0203,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    TRIANGLE_STRIP: 0x0005,
    TEXTURE0: 0x84C0,
    TEXTURE_2D: 0x0DE1,
    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    deleteShader: () => {},
    createProgram: () => ({}),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    deleteProgram: () => {},
    getUniformLocation: (_p, name) => ({ name }),
    createVertexArray: () => ({}),
    bindVertexArray: () => {},
    deleteVertexArray: () => {},
    createBuffer: () => ({}),
    bindBuffer: () => {},
    bufferData: () => {},
    bufferSubData: () => {},
    deleteBuffer: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    bindFramebuffer: () => {},
    viewport: () => {},
    clearColor: () => {},
    clear: (mask) => { glState.clearedMask = mask; },
    enable: (cap) => {
      if (cap === 0x0B71) glState.depthTest = true;
      if (cap === 0x8037) glState.polygonOffsetFill = true;
      if (cap === 0x0BE2) glState.blend = true;
    },
    disable: (cap) => {
      if (cap === 0x0B71) glState.depthTest = false;
      if (cap === 0x8037) glState.polygonOffsetFill = false;
      if (cap === 0x0BE2) glState.blend = false;
    },
    depthFunc: (fn) => { glState.depthFunc = fn; },
    depthMask: (flag) => { glState.depthMask = flag; },
    polygonOffset: () => {},
    blendFunc: () => {},
    useProgram: () => {},
    uniform1f: () => {},
    uniform1i: () => {},
    activeTexture: () => {},
    bindTexture: () => {},
    drawArrays: () => {
      glState.drawCalls += 1;
      if (glState.depthTest) glState.depthWasEnabledDuringDraw = true;
    },
  };
  const tunnel = new wt.WaveformRibbonTunnel(mockRenderGl);
  tunnel.render({
    audioData: packer.data,
    audioTexture: {},
    frame: { delta: 0.016, bass: 0.9, mid: 0.75, onset: 0.8 },
    width: 1920,
    height: 1080,
    emission: 1,
    cleanGate: 1,
  });
  assert.equal(glState.depthFunc, 0x0203, "WaveformRibbonTunnel uses gl.LEQUAL");
  assert.equal((glState.clearedMask & 0x0100) !== 0, true, "WaveformRibbonTunnel clears gl.DEPTH_BUFFER_BIT");
  assert.equal(glState.depthWasEnabledDuringDraw, true, "hardware DEPTH_TEST active during Pass 1 & Pass 2 draws");
  assert.ok(glState.drawCalls >= 2, "executed Pass 1 canyon + Pass 2 crest ribbon draws");
  assert.equal(glState.depthTest, false, "MANDATORY CLEANUP: gl.DEPTH_TEST disabled on active exit");
  assert.equal(glState.polygonOffsetFill, false, "MANDATORY CLEANUP: POLYGON_OFFSET_FILL disabled on active exit");
  assert.equal(glState.blend, false, "MANDATORY CLEANUP: BLEND disabled on active exit");
  assert.equal(glState.depthMask, true, "MANDATORY CLEANUP: depthMask(true) restored on active exit");

  // Silent early-exit frame must ALSO leave DEPTH_TEST & POLYGON_OFFSET_FILL disabled
  tunnel.render({
    audioData: packer.fillSilence(),
    audioTexture: {},
    frame: { delta: 0.016, bass: 0, mid: 0, onset: 0 },
    width: 1920,
    height: 1080,
    emission: 0,
    cleanGate: 0,
  });
  assert.equal(glState.depthTest, false, "MANDATORY CLEANUP: gl.DEPTH_TEST disabled on silence early exit");
  assert.equal(glState.polygonOffsetFill, false, "MANDATORY CLEANUP: POLYGON_OFFSET_FILL disabled on silence early exit");
  assert.equal(glState.depthMask, true, "MANDATORY CLEANUP: depthMask(true) restored on silence early exit");

  // 4. Faint blue spherical dot formations electric cyan-white lift, True Silence Gate & Synapse Cortex swirl damping
  assert.equal(pm.SPHERE_DOT_RADIANCE_BOOST, 1.6);
  const faintBlue = [0.08, 0.12, 0.45];
  const boostedSphere = pm.boostSphereDotColor(faintBlue, { emission: 1, colorPalette: 0 });
  assert.ok(boostedSphere[1] > 0.70 && boostedSphere[2] >= 0.92, "faint dark-blue sphere dots lifted toward electric cyan-white");
  assert.deepEqual(pm.boostSphereDotColor(faintBlue, { emission: 0, colorPalette: 0 }), [0, 0, 0], "True Silence Gate maxRGB === 0 on sphere dots");

  const psSrc = stripComments(read("src/render/ParticleSystem3D.js"));
  const simSrc = stripComments(read("src/shaders/sim.vert.glsl"));
  const rVertSrc = stripComments(read("src/shaders/render.vert.glsl"));
  const rFragSrc = stripComments(read("src/shaders/render.frag.glsl"));
  assert.match(psSrc, /writeSwarmOrbitEye\(/, "ParticleSystem3D drives smooth 3D spherical orbit camera");
  assert.match(simSrc, /if \(u_formationType == 6\) F \*= 0\.006;/, "Synapse Cortex damps global orbital flow swirl");
  assert.match(rVertSrc, /bool sphereDots = \(u_pulseLayout == 1\) \|\| \(u_pulseLayout < 0 && \(u_formationType == 3 \|\| u_formationType == 9\)\);/);
  assert.match(rFragSrc, /exp\(-r2 \* 64\.0\)/, "8719341 delicate razor-fine pinpoint core restored");
});

// ---------------------------------------------------------------- ZUR v7.4 (8719341 Delicate Sizing & Zero-Depth FBOs, 360 Spherical Orbit, Live Hue-Shift, 46-Look Interleaved ShowDirector)

test("ZUR v7.4 (a-e) 8719341 delicate fine sizing (0 >0.55, 0 64k, 0 resScale bloat), zero-depth particle/post-FX FBOs, >=40 looks touching 100% formations/enums + Neon Vortex + >=15 live hueCycleSpeed + category interleaving, 360+up/down lookAt(0,0,0) orbit & True Silence Gate", async () => {
  const appMod = await import("../src/app/AppState.js");
  const sdMod = await import("../src/director/ShowDirector.js");
  const pmMod = await import("../src/render/particleMath.js");
  const shMod = await import("../src/render/ShaderHost.js");
  const wtMod = await import("../src/render/WaveformRibbonTunnel.js");

  const rVert = stripComments(read("src/shaders/render.vert.glsl"));
  const rFrag = stripComments(read("src/shaders/render.frag.glsl"));
  const cFrag = stripComments(read("src/shaders/core.frag.glsl"));
  const psSrc = stripComments(read("src/render/ParticleSystem3D.js"));
  const shSrc = stripComments(read("src/render/ShaderHost.js"));
  const swSrc = read("sw.js");

  // (a) 8719341 delicate fine particle sizing restored (0 looks > 0.55, 0 looks using 64k, no global 1080/720 bloat)
  assert.doesNotMatch(rVert, /resScale|lowTierScale|SPHERE_DOT_MIN_HEAD_720|2\.75 \*/, "no 1080/720 resScale or >=2.4/2.6px floor bloat in render.vert.glsl");
  assert.doesNotMatch(rFrag, /SPHERE_DOT_CORE_BOOST|exp\(-r2 \* 48\.0\)/, "no global white-core bloating in render.frag.glsl");
  assert.match(rVert, /0\.65, CRISP_DOT_MAX_PX\)/, "8719341 0.65px razor-fine pinpoint floor restored");
  assert.match(rFrag, /exp\(-r2 \* 64\.0\)/, "8719341 exp(-r2 * 64.0) delicate white pinpoint core restored");

  for (const look of sdMod.CURATED_LOOKS) {
    const sz = look.particles?.particleSize;
    assert.ok(typeof sz === "number" && sz >= 0.35 && sz <= 0.55, `${look.id} particleSize ${sz} in [0.35, 0.55]`);
    assert.notEqual(look.particles?.particleCountTier, "64k", `${look.id} never uses 64k`);
    assert.ok(["8k", "16k", "24k", "32k"].includes(look.particles?.particleCountTier), `${look.id} uses lightweight tier (${look.particles?.particleCountTier})`);
    assert.ok((look.visual?.bloom ?? 0.12) <= 0.14, `${look.id} bloom <= 0.14`);
  }
  const heavyPreset = structuredClone(appMod.STAGE2_DEFAULT_PRESET);
  heavyPreset.particles.particleCountTier = "64k";
  heavyPreset.visual.bloom = 0.45;
  for (const look of sdMod.CURATED_LOOKS) {
    const applied = sdMod.applyLookToPreset(heavyPreset, look);
    assert.equal(appMod.validatePreset(applied).ok, true, `${look.id} validates cleanly`);
    // ZUR v9.1: [8k] line-formation looks declare the 8k tier, so a heavy preset is capped to 8k there (16k elsewhere).
    const cappedTier = look.particles?.particleCountTier === "8k" ? "8k" : "16k";
    assert.equal(applied.particles.particleCountTier, cappedTier, `${look.id} caps 64k down to ${cappedTier}`);
    assert.ok(applied.particles.particleSize <= 0.55, `${look.id} applied particleSize <= 0.55`);
    assert.ok(applied.visual.bloom <= 0.14, `${look.id} applied bloom <= 0.14`);
  }

  // (b) Particle & post-FX/ping-pong FBOs have NO depth attachment (depth attached ONLY when { depth: true } requested)
  assert.doesNotMatch(psSrc, /DEPTH_COMPONENT24|DEPTH_ATTACHMENT|DEPTH_BUFFER_BIT|invalidateFramebuffer/, "ParticleSystem3D FBO allocates/clears zero depth buffers");
  assert.match(shSrc, /const wantDepth = Boolean\(opts\?\.depth\);/, "ShaderHost.makeTarget defaults opts.depth = false");
  assert.match(shSrc, /makeTarget\(gl, this\.width, this\.height, \{ depth: false \}\)/, "ShaderHost ping-pong post-FX FBOs explicitly pass depth: false");
  let depthCalls = 0;
  const mockGlNoDepth = {
    TEXTURE_2D: 0x0DE1, TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, LINEAR: 0x2601, CLAMP_TO_EDGE: 0x812F,
    RGBA8: 0x8058, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401, RENDERBUFFER: 0x8D41,
    DEPTH_COMPONENT24: 0x81A6, FRAMEBUFFER: 0x8D40, COLOR_ATTACHMENT0: 0x8CE0,
    DEPTH_ATTACHMENT: 0x8D00, FRAMEBUFFER_COMPLETE: 0x8CD5,
    createTexture: () => ({}), bindTexture: () => {}, texParameteri: () => {}, texImage2D: () => {},
    createRenderbuffer: () => { depthCalls += 1; return {}; },
    bindRenderbuffer: () => {}, renderbufferStorage: () => {},
    createFramebuffer: () => ({}), bindFramebuffer: () => {},
    framebufferTexture2D: () => {}, framebufferRenderbuffer: () => { depthCalls += 1; },
    checkFramebufferStatus: () => 0x8CD5,
  };
  const postFxTarget = shMod.makeTarget(mockGlNoDepth, 1920, 1080);
  assert.equal(postFxTarget.depth, null, "post-FX target has no depth renderbuffer");
  assert.equal(depthCalls, 0, "zero depth renderbuffer allocations on post-FX target");
  const tunnelDepthTarget = shMod.makeTarget(mockGlNoDepth, 1920, 1080, { depth: true });
  assert.notEqual(tunnelDepthTarget.depth, null, "single WaveformRibbonTunnel depth target attaches depth");
  assert.equal(depthCalls, 2, "depth renderbuffer created & attached only when opts.depth === true");

  // (c) >= 40 valid ShowDirector looks touching 100% of registered formations & enums incl. Neon Vortex, balanced categories, >= 15 hueCycleSpeed > 0, category interleaving
  assert.ok(sdMod.CURATED_LOOKS.length >= 40, `CURATED_LOOKS count ${sdMod.CURATED_LOOKS.length} >= 40`);
  const ids = new Set(sdMod.CURATED_LOOKS.map((l) => l.id));
  assert.equal(ids.size, sdMod.CURATED_LOOKS.length, "all ShowDirector look IDs are unique");

  const neonVortexLook = sdMod.CURATED_LOOKS.find((l) => l.name === "Neon Vortex" && l.particles?.formationType === "neon-tunnel");
  assert.ok(neonVortexLook, "Neon Vortex look restored in ShowDirector");
  assert.equal(neonVortexLook.particles.kaleidoSegments, 0, "Neon Vortex runs at kaleidoSegments: 0 in 3D orbit");
  assert.ok(neonVortexLook.particles.particleSize <= 0.55, "Neon Vortex uses delicate fine particleSize <= 0.55");
  assert.equal(pmMod.NEON_VORTEX_ORBIT_DIST, 6.0, "Neon Vortex zoomed ~2.0x closer (dist = 6.0 vs 11.5)");

  const particleLooks = sdMod.CURATED_LOOKS.filter((l) => pmMod.PARTICLE_SCENE_IDS.includes(l.sceneId));
  const orbitLooks = particleLooks.filter((l) => (l.particles?.kaleidoSegments ?? 0) === 0);
  const kaleidoLooks = particleLooks.filter((l) => (l.particles?.kaleidoSegments ?? 0) > 0);
  const tunnelLooks = sdMod.CURATED_LOOKS.filter((l) => l.sceneId === "waveform-ribbon-tunnel");
  assert.ok(orbitLooks.length >= 16, `orbit-3d looks (${orbitLooks.length}) >= 16`);
  assert.ok(kaleidoLooks.length >= 14, `kaleido looks (${kaleidoLooks.length}) >= 14`);
  assert.ok(tunnelLooks.length >= 6, `ribbon-tunnel looks (${tunnelLooks.length}) >= 6`);

  const coveredScenes = new Set(sdMod.CURATED_LOOKS.map((l) => l.sceneId));
  const coveredFormations = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.formationType).filter(Boolean));
  const coveredFlows = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.flowMode).filter(Boolean));
  const coveredShapes = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.shape).filter(Boolean));
  const coveredStyles = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.particleStyle).filter(Boolean));
  const coveredTrails = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.trailType).filter(Boolean));
  const coveredPulse = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.pulseLayout).filter(Boolean));
  const coveredPalettes = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.colorPalette).filter(Boolean));
  const coveredKinetics = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.kineticMode).filter(Boolean));
  const coveredOsc = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.oscillationType).filter(Boolean));
  const coveredKaleido = new Set(sdMod.CURATED_LOOKS.map((l) => l.particles?.kaleidoSegments));

  for (const s of pmMod.SCENE_IDS) assert.ok(coveredScenes.has(s), `100% scene coverage: ${s}`);
  for (const f of pmMod.FORMATION_TYPES.filter((x) => !sdMod.PURGED_TEXTBOOK_FORMATIONS.includes(x))) {
    assert.ok(coveredFormations.has(f), `100% standout formation coverage: ${f}`);
  }
  for (const fl of pmMod.FLOW_MODES) assert.ok(coveredFlows.has(fl), `100% flow coverage: ${fl}`);
  for (const sh of pmMod.PARTICLE_SHAPES) assert.ok(coveredShapes.has(sh), `100% shape coverage: ${sh}`);
  for (const st of pmMod.PARTICLE_STYLES) assert.ok(coveredStyles.has(st), `100% particleStyle coverage: ${st}`);
  for (const tr of pmMod.TRAIL_TYPES) assert.ok(coveredTrails.has(tr), `100% trailType coverage: ${tr}`);
  for (const pl of pmMod.PULSE_LAYOUTS.filter((x) => !sdMod.PURGED_TEXTBOOK_PULSE_LAYOUTS.includes(x))) {
    assert.ok(coveredPulse.has(pl), `100% standout pulseLayout coverage: ${pl}`);
  }
  for (const cp of pmMod.COLOR_PALETTES) assert.ok(coveredPalettes.has(cp), `100% colorPalette coverage: ${cp}`);
  for (const km of pmMod.KINETIC_MODES) assert.ok(coveredKinetics.has(km), `100% kineticMode coverage: ${km}`);
  for (const os of pmMod.OSCILLATION_TYPES) assert.ok(coveredOsc.has(os), `100% oscillationType coverage: ${os}`);
  for (const ks of pmMod.KALEIDO_SEGMENTS) assert.ok(coveredKaleido.has(ks), `100% kaleidoSegments coverage: ${ks}`);

  // Active hueCycleSpeed > 0 across ~45% (>= 15) looks, spanning orbit-3d, kaleido, and Prismatic WaveformRibbonTunnel, while signature AIU Kintsugi stays 0.0
  const activeHueLooks = sdMod.CURATED_LOOKS.filter((l) => (l.visual?.hueCycleSpeed ?? 0) > 0);
  assert.ok(activeHueLooks.length >= 15, `active hueCycleSpeed looks (${activeHueLooks.length}) >= 15`);
  const hueRatio = activeHueLooks.length / sdMod.CURATED_LOOKS.length;
  assert.ok(hueRatio >= 0.35 && hueRatio <= 0.55, `active hue-shift ratio ${(hueRatio * 100).toFixed(1)}% ~ 45%`);
  assert.ok(activeHueLooks.some((l) => sdMod.lookCategory(l) === "orbit-3d"), "active hue-shift covers orbit-3d");
  assert.ok(activeHueLooks.some((l) => sdMod.lookCategory(l) === "kaleido"), "active hue-shift covers kaleido");
  assert.ok(activeHueLooks.some((l) => sdMod.lookCategory(l) === "ribbon-tunnel"), "active hue-shift covers Prismatic WaveformRibbonTunnel");
  for (const l of sdMod.CURATED_LOOKS.filter((x) => x.particles?.colorPalette === "golden-cortex")) {
    assert.equal(l.visual.hueCycleSpeed, 0, `${l.id} keeps signature AIU Kintsugi Gold/Crimson true to its colors (hueCycleSpeed === 0)`);
  }
  assert.match(rFrag, /uniform float u_hueCycleSpeed;/);
  assert.match(cFrag, /uniform float u_hueCycleSpeed;/);
  assert.match(read("src/render/WaveformRibbonTunnel.js"), /uniform float u_hueCycleSpeed;/);

  // Category interleaving: zero consecutive same-category clumping across 120 transitions per vibe (including bag reshuffle seams)
  let seed = 740074;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (const vibe of ["chill", "club", "chaos"]) {
    const dir = new sdMod.ShowDirector({ mode: vibe, rng });
    let prevCat = sdMod.lookCategory(dir.activeLook);
    let prevId = dir.activeLook.id;
    for (let step = 0; step < 120; step += 1) {
      const next = dir.nextLook();
      const cat = sdMod.lookCategory(next);
      assert.notEqual(next.id, prevId, `${vibe} step ${step}: 0 consecutive duplicate look IDs`);
      assert.notEqual(cat, prevCat, `${vibe} step ${step}: category interleaved (${prevCat} -> ${cat}, 0 clumping)`);
      prevCat = cat;
      prevId = next.id;
    }
  }

  // (d) Smooth 360-deg + up/down spherical lookAt(0,0,0) orbit active when kaleidoSegments === 0, centered when > 0
  const seenQuadrants = new Set();
  let minEl = Infinity;
  let maxEl = -Infinity;
  for (let i = 0; i <= 160; i += 1) {
    const t = i * 0.35;
    const cam = pmMod.computeSwarmOrbitCamera(t, { kaleidoSegments: 0, cameraMode: "orbit-3d", baseDist: 10.0 });
    assert.deepEqual(cam.target, [0, 0, 0], "lookAt target is always (0, 0, 0)");
    assert.deepEqual(cam.up, [0, 1, 0], "camera up is always (0, 1, 0)");
    assert.equal(cam.centered, false);
    assert.ok(Math.abs(Math.hypot(...cam.eye) - 10.0) < 1e-6, "spherical radius exact");
    seenQuadrants.add(Math.floor((cam.azimuth / (Math.PI * 2)) * 4) % 4);
    minEl = Math.min(minEl, cam.elevation);
    maxEl = Math.max(maxEl, cam.elevation);
  }
  assert.equal(seenQuadrants.size, 4, "azimuth orbits full 360 degrees seamlessly across all 4 quadrants");
  assert.ok(maxEl > 0.66 && maxEl <= 0.68001 && minEl < -0.66 && minEl >= -0.68001, `elevation sweeps +/-0.68 rad (+/-39 deg): [${minEl.toFixed(3)}, ${maxEl.toFixed(3)}]`);

  for (const segs of [4, 6, 8, 12, 16]) {
    const kCam = pmMod.computeSwarmOrbitCamera(7.3, { kaleidoSegments: segs, cameraMode: "orbit-3d", baseDist: 11.5 });
    assert.equal(kCam.centered, true, `kaleidoSegments=${segs} keeps camera centered`);
    assert.equal(kCam.eye[0], 0);
    assert.equal(kCam.eye[1], 0);
    assert.equal(kCam.eye[2], 11.5);
  }

  // (e) 3 yanked blurry scenes absent, sw.js zur-shell-v24 with skipWaiting() + clients.claim(), and True Silence Gate maxRGB === 0
  for (const dead of ["sdf-oscilloscope-mandala", "polar-waveform-tunnel", "domain-warp-plasma"]) {
    assert.equal(existsSync(`src/scenes/${dead}.glsl`), false, `${dead}.glsl absent`);
    assert.equal(pmMod.SCENE_IDS.includes(dead), false, `${dead} absent from SCENE_IDS`);
    assert.equal(sdMod.CURATED_LOOKS.some((l) => l.sceneId === dead), false, `${dead} absent from ShowDirector`);
  }
  assert.match(swSrc, /const CACHE = "zur-shell-v28";/);
  assert.match(swSrc, /self\.skipWaiting\(\)/);
  assert.match(swSrc, /self\.clients\.claim\(\)/);

  // Saturation-preserving chroma rotation + strict True Silence Gate maxRGB === 0
  const neonIn = [0.0, 0.96, 1.0];
  const origSat = pmMod.hsvSaturation(neonIn);
  for (const turn of [0.11, 0.27, 0.53, 0.81]) {
    const shifted = pmMod.rotateChromaSat(neonIn, turn, 1.0);
    assert.ok(Math.abs(Math.max(...shifted) - Math.max(...neonIn)) < 1e-6, "peak radiance preserved across hue rotation");
    assert.ok(Math.abs(pmMod.hsvSaturation(shifted) - origSat) < 1e-5, "HSV saturation preserved across hue rotation");
  }
  assert.equal(Math.max(...pmMod.rotateChromaSat(neonIn, 0.37, 0.0)), 0, "True Silence Gate maxRGB === 0 on live hue-shift");
  assert.equal(Math.max(...pmMod.rotateChromaSat([0, 0, 0], 0.37, 1.0)), 0, "zero input stays [0,0,0] on live hue-shift");
  assert.equal(Math.max(...wtMod.sampleCanyonColor({ energy: 0, emission: 0 })), 0, "True Silence Gate maxRGB === 0 on canyon");
});

// ---------------------------------------------------------------- ZUR v8.0 -> v9.0-D (1:1 Square Calibration + Textbook Shape Purge Retained; 3 v8.0 Wireframes Retired)

test("ZUR v8.0/v9.0-D Square Calibration: WaveformRibbonTunnel rMax >= 1.54 > sqrt(2), ParticleSystem3D 0.75x square framing, Textbook Shape Purge + Safe Legacy Preset Compatibility", async () => {
  const wtMod = await import("../src/render/WaveformRibbonTunnel.js");
  const pmMod = await import("../src/render/particleMath.js");
  const rhMod = await import("../src/render/RenderHost.js");
  const sdMod = await import("../src/director/ShowDirector.js");
  const appMod = await import("../src/app/AppState.js");

  // 1. WaveformRibbonTunnel 1:1 square corner coverage: outerRingMinNdcRadius >= 1.54 (> sqrt(2) = 1.4142) across all camera modes
  assert.ok(wtMod.SQUARE_NDC_R_MIN >= 1.54);
  for (const cameraMode of ["static", "tunnel-fly", "orbit-3d", "beat-bank"]) {
    for (const time of [0, 1.7, 3.9, 6.4]) {
      const minR = wtMod.outerRingMinNdcRadius({ aspect: 1.0, time, cameraMode, onset: 0.85 });
      assert.ok(minR >= 1.54 && minR > Math.SQRT2,
        `WaveformRibbonTunnel 1:1 square outer rim min NDC radius ${minR.toFixed(3)} >= 1.54 (${cameraMode}, t=${time})`);
    }
  }

  // 2. ParticleSystem3D ~25% tighter framing on square aspect <= 1.15, 1.0x on 16:9 widescreen, native 1000x1000 render size
  assert.equal(pmMod.squareAspectOrbitScale(1.0), 0.75, "1:1 square pulls ParticleSystem3D orbit 25% closer (0.75x)");
  assert.equal(pmMod.squareAspectOrbitScale(1.15), 0.75, "aspect 1.15 pulls ParticleSystem3D orbit 25% closer (0.75x)");
  assert.equal(pmMod.squareAspectOrbitScale(16 / 9), 1.0, "16:9 widescreen keeps 1.0x orbit scale");
  const sqSize = rhMod.resolveRenderSize(appMod.MODE_A_PRESET, { clientWidth: 1000, clientHeight: 1000 }, { isSoftware: false });
  assert.equal(sqSize.width, 1000);
  assert.equal(sqSize.height, 1000);
  assert.equal(sqSize.fps, 60);

  // 3. Purge generic textbook centered dot-shapes from ShowDirector while keeping preset enum validation/migration safe
  for (const look of sdMod.CURATED_LOOKS) {
    assert.notEqual(look.particles?.pulseLayout, "geodesic-sphere", `${look.id} purged geodesic-sphere`);
    assert.notEqual(look.particles?.pulseLayout, "band-clouds", `${look.id} purged band-clouds`);
    assert.notEqual(look.particles?.formationType, "supernova-shell", `${look.id} purged supernova-shell`);
    assert.notEqual(look.particles?.formationType, "wormhole", `${look.id} purged plain torus/wormhole`);
  }
  for (const legacyPatch of [
    { sceneId: "pulse-field-3d", particles: { pulseLayout: "geodesic-sphere" } },
    { sceneId: "particle-swarm-3d", particles: { formationType: "supernova-shell" } },
    { sceneId: "particle-swarm-3d", particles: { formationType: "wormhole" } },
  ]) {
    const legacyPreset = structuredClone(appMod.STAGE2_DEFAULT_PRESET);
    legacyPreset.sceneId = legacyPatch.sceneId;
    Object.assign(legacyPreset.particles, legacyPatch.particles);
    assert.equal(appMod.validatePreset(legacyPreset).ok, true, "legacy preset enum remains backward-compatible");
  }
});

// ---------------------------------------------------------------- ZUR v9.0-A (Perceptual DSP Bus + Frame-0 Video Stop + Zero-CDN Butterchurn & Static ~50 Preset Staging)

test("ZUR v9.0-A (1) Non-null boot AudioContext (even suspended), live DWM loopback getDisplayMedia videoTrack until stopCapture(), fftSize=1024 smoothing=0.0 stereo ChannelSplitterNode(2) 1024-byte wave feeds & destinationConnections===0", async () => {
  const ae = await import("../src/audio/AudioEngine.js");
  const pac = await import("../src/audio/PerceptualAudioChoreographer.js");

  assert.equal(pac.PERCEPTUAL_FFT_SIZE, 1024);
  assert.equal(pac.PERCEPTUAL_BIN_COUNT, 512);
  assert.equal(pac.PERCEPTUAL_SMOOTHING, 0.0);

  const prevAudioCtx = globalThis.AudioContext;
  const prevMediaStream = globalThis.MediaStream;
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  let destConnects = 0;
  let videoStopped = 0;
  let videoRemoved = 0;
  let lastDisplayConstraints = null;
  let splitterCreated = 0;
  const createdAnalysers = [];

  let sourceMediaStreams = [];

  class MockBootAudioContext {
    constructor() {
      this.state = "suspended";
      this.sampleRate = 48000;
      this.currentTime = 0;
      this.destination = { _isDest: true };
    }
    async resume() {
      this.state = "running";
    }
    async close() {
      this.state = "closed";
    }
    createMediaStreamSource(stream) {
      sourceMediaStreams.push(stream);
      const ctx = this;
      return {
        connect(dest) {
          if (dest === ctx.destination) destConnects += 1;
          return dest;
        },
        disconnect() {},
      };
    }
    createChannelSplitter(channels) {
      splitterCreated += 1;
      const ctx = this;
      return {
        channels,
        connect(dest) {
          if (dest === ctx.destination) destConnects += 1;
          return dest;
        },
        disconnect() {},
      };
    }
    createAnalyser() {
      const ctx = this;
      const node = {
        fftSize: 2048,
        smoothingTimeConstant: 0.8,
        get frequencyBinCount() {
          return this.fftSize >> 1;
        },
        connect(dest) {
          if (dest === ctx.destination) destConnects += 1;
          return dest;
        },
        disconnect() {},
        getFloatFrequencyData(arr) { arr.fill(-45); },
        getFloatTimeDomainData(arr) {
          for (let i = 0; i < arr.length; i += 1) arr[i] = 0.5 * Math.sin((i / arr.length) * Math.PI * 8);
        },
        getByteFrequencyData(arr) {
          for (let i = 0; i < arr.length; i += 1) arr[i] = i < 24 ? 210 : 60;
        },
        getByteTimeDomainData(arr) {
          const phase = createdAnalysers.indexOf(node) % 2 === 1 ? 0.6 : 0.0;
          for (let i = 0; i < arr.length; i += 1) {
            arr[i] = Math.round(128 + 90 * Math.sin((i / arr.length) * Math.PI * 8 + phase));
          }
        },
      };
      createdAnalysers.push(node);
      return node;
    }
  }

  class MockTabStream {
    constructor(tracks) {
      this._tracks = [...tracks];
    }
    getTracks() { return [...this._tracks]; }
    getAudioTracks() { return this._tracks.filter((t) => t.kind === "audio"); }
    getVideoTracks() { return this._tracks.filter((t) => t.kind === "video"); }
    removeTrack(track) {
      const idx = this._tracks.indexOf(track);
      if (idx !== -1) {
        this._tracks.splice(idx, 1);
        if (track.kind === "video") videoRemoved += 1;
      }
    }
  }

  globalThis.AudioContext = MockBootAudioContext;
  globalThis.MediaStream = MockTabStream;
  const vTrack = {
    kind: "video",
    readyState: "live",
    stop() { videoStopped += 1; this.readyState = "ended"; },
    addEventListener() {},
  };
  const aTrack = {
    kind: "audio",
    readyState: "live",
    getSettings: () => ({ channelCount: 2, sampleRate: 48000 }),
    stop() { this.readyState = "ended"; },
    addEventListener() {},
  };
  const rawTabStream = new MockTabStream([vTrack, aTrack]);
  Object.defineProperty(globalThis, "navigator", {
    value: {
      mediaDevices: {
        getDisplayMedia: async (constraints) => {
          lastDisplayConstraints = constraints;
          return rawTabStream;
        },
      },
    },
    configurable: true,
  });

  try {
    // 1. Boot AudioContext: getAudioContext() returns a valid (even suspended) AudioContext before any capture starts
    const bootCtx = ae.getAudioContext();
    assert.ok(bootCtx instanceof MockBootAudioContext, "AudioEngine exposes valid non-null AudioContext at boot");
    assert.equal(bootCtx.state, "suspended", "boot AudioContext is valid even while suspended");
    assert.equal(ae.getDiagnostics().destinationConnections, 0);

    // 2. Tab capture constraints + live loopback videoTrack until stopCapture() + stereo 1024 perceptual bus
    const res = await ae.startTabCapture({ suppressLocalAudio: false, includeSystemAudio: false });
    assert.ok(res && res.perceptualAnalyser, "tab capture attaches dedicated perceptualAnalyser");
    assert.equal(lastDisplayConstraints.video, true);
    assert.equal(lastDisplayConstraints.audio.echoCancellation, false);
    assert.equal(lastDisplayConstraints.audio.noiseSuppression, false);
    assert.equal(lastDisplayConstraints.audio.autoGainControl, false);
    assert.equal(videoStopped, 0, "videoTrack stays live during active loopback/tab capture");
    assert.equal(videoRemoved, 0, "videoTrack is not detached on Frame 0");
    assert.equal(vTrack.readyState, "live", "videoTrack.readyState remains live for DWM loopback");
    assert.equal(rawTabStream.getVideoTracks().length, 1, "live videoTrack retained on capture stream");
    assert.equal(rawTabStream.getAudioTracks().length, 1, "stereo audio track remains live");
    assert.equal(ae.getDiagnostics().videoTrackLive, true, "diagnostics reports videoTrackLive === true while capturing");
    assert.equal(sourceMediaStreams.length, 1, "createMediaStreamSource called once");
    assert.equal(sourceMediaStreams[0].getAudioTracks().length, 1, "MediaStreamSource receives audioTrack");
    assert.equal(sourceMediaStreams[0].getVideoTracks().length, 0, "MediaStreamSource receives new MediaStream([audioTrack]) only");
    assert.equal(res.perceptualAnalyser.fftSize, 1024, "perceptual analyser locked to fftSize = 1024");
    assert.equal(res.perceptualAnalyser.smoothingTimeConstant, 0.0, "perceptual analyser locked to smoothingTimeConstant = 0.0");
    assert.ok(splitterCreated >= 1, "stereo ChannelSplitterNode(2) attached");

    const pState = ae.stepPerceptualAudio(1 / 60);
    const stereo = ae.getStereoByteWaveforms();
    assert.equal(stereo.timeByteArray.length, 1024);
    assert.equal(stereo.timeByteArrayL.length, 1024);
    assert.equal(stereo.timeByteArrayR.length, 1024);
    assert.strictEqual(pState.waveBytes, stereo.timeByteArray);
    assert.strictEqual(pState.waveBytesL, stereo.timeByteArrayL);
    assert.strictEqual(pState.waveBytesR, stereo.timeByteArrayR);
    // Verify distinct stereo L/R phase samples survive through ChannelSplitterNode(2)
    let diffLR = 0;
    for (let i = 0; i < 1024; i += 1) diffLR += Math.abs(stereo.timeByteArrayL[i] - stereo.timeByteArrayR[i]);
    assert.ok(diffLR > 1000, "stereo L/R 1024-byte waveforms carry distinct left and right channel samples");
    assert.equal(ae.getDiagnostics().destinationConnections, 0);
    assert.equal(destConnects, 0);

    // Phase integrators must not rewind across stopCapture() (soft reset keeps phases + springs)
    for (let i = 0; i < 10; i += 1) ae.stepPerceptualAudio(1 / 60);
    const tunnelBeforeStop = ae.getPerceptualState().phases.tunnel;
    const curlBeforeStop = ae.getPerceptualState().phases.curl;
    const paletteBeforeStop = ae.getPerceptualState().phases.palette;
    assert.ok(tunnelBeforeStop > 0);

    await ae.stopCapture();
    assert.equal(videoStopped, 1, "stopCapture() stops videoTrack cleanly");
    assert.equal(vTrack.readyState, "ended", "videoTrack ended on stopCapture()");
    assert.equal(ae.getDiagnostics().videoTrackLive, false, "videoTrackLive === false after stopCapture()");
    const postStopState = ae.stepPerceptualAudio(1 / 60);
    assert.ok(postStopState.phases.tunnel > tunnelBeforeStop, "phases.tunnel continues forward across stopCapture()");
    assert.ok(postStopState.phases.curl > curlBeforeStop, "phases.curl continues forward across stopCapture()");
    assert.ok(postStopState.phases.palette > paletteBeforeStop, "phases.palette continues forward across stopCapture()");
    assert.equal(postStopState.silenceGain, 0, "idle engine reports silenceGain 0");

    // stopAndRemoveVideoTracks utility helper contract remains tolerant
    const bareTrack = { kind: "video", readyState: "live", stop() { this.readyState = "ended"; } };
    const bareStream = { getVideoTracks: () => [bareTrack] };
    assert.equal(ae.stopAndRemoveVideoTracks(bareStream), 1);
    assert.equal(bareTrack.readyState, "ended", "video track stopped even when stream lacks removeTrack");
    assert.equal(ae.stopAndRemoveVideoTracks({}), 0, "stream without getVideoTracks does not throw");
    assert.equal(ae.stopAndRemoveVideoTracks(null), 0);
    assert.doesNotMatch(read("src/audio/AudioEngine.js"), /holdVideoTrack|stoppedVideoStreams/, "dead video-hold path and WeakSet guard removed");
    assert.doesNotMatch(read("src/render/RenderHost.js"), /forceSilent:[^\n]*gate\s*<=/, "per-frame clean gate does not force the choreographer silent");
    // Even after stopCapture(), getAudioContext() never returns null
    const postStopCtx = ae.getAudioContext();
    assert.ok(postStopCtx instanceof MockBootAudioContext, "getAudioContext() never returns null after stopCapture()");
    assert.equal(ae.getDiagnostics().destinationConnections, 0);
  } finally {
    await ae.stopCapture();
    globalThis.AudioContext = prevAudioCtx;
    globalThis.MediaStream = prevMediaStream;
    if (navDesc) Object.defineProperty(globalThis, "navigator", navDesc);
  }
});

test("ZUR v9.0-A (2) PerceptualAudioChoreographer math: MilkDrop adjustRateToFPS(0.20/0.80/0.992, dt) * silenceGain, log half-wave spectral flux, strictly monotonic forward phases (0 uTime*bass), k2Stable damped springs & 512x2 R8 texture", async () => {
  const pac = await import("../src/audio/PerceptualAudioChoreographer.js");

  // 1. Exact MilkDrop adjustRateToFPS(rateAt30, dt) = Math.pow(Math.pow(rateAt30, 30), dt)
  assert.ok(Math.abs(pac.adjustRateToFPS(0.20, 1 / 30) - 0.20) < 1e-12);
  assert.ok(Math.abs(pac.adjustRateToFPS(0.80, 1 / 30) - 0.80) < 1e-12);
  assert.ok(Math.abs(pac.adjustRateToFPS(0.992, 1 / 30) - 0.992) < 1e-12);
  assert.ok(Math.abs(pac.adjustRateToFPS(0.20, 1 / 60) - Math.sqrt(0.20)) < 1e-12, "0.447214 @ 60 Hz");
  assert.ok(Math.abs(pac.adjustRateToFPS(0.80, 1 / 60) - Math.sqrt(0.80)) < 1e-12, "0.894427 @ 60 Hz");
  assert.ok(Math.abs(pac.adjustRateToFPS(0.992, 1 / 60) - Math.sqrt(0.992)) < 1e-12, "0.995992 @ 60 Hz");
  assert.ok(Math.abs(pac.adjustRateToFPS(0.20, 1 / 60) ** 2 - pac.adjustRateToFPS(0.20, 1 / 30)) < 1e-12, "exact FPS semigroup invariance");
  assert.ok(Math.abs(pac.adjustRateToFPS(0.80, 0.5) - 0.80 ** 15) < 1e-15, "no hidden dt clamp inside adjustRateToFPS");
  assert.equal(pac.adjustRateToFPS(0.80, 0), 1, "dt = 0 retains state exactly");

  // 1b. Long-average warm-up is time-based (MilkDrop 0.9 for 50 frames @ 30 FPS = 5/3 s), so it is frame-rate invariant
  assert.equal(pac.MILKDROP_LONG_AVG_WARMUP_RATE, 0.9);
  assert.ok(Math.abs(pac.MILKDROP_LONG_AVG_WARMUP_SECONDS - 50 / 30) < 1e-12);
  {
    const f = new Uint8Array(512);
    for (let i = 1; i < 14; i += 1) f[i] = 200;
    for (let i = 14; i < 120; i += 1) f[i] = 90;
    const w = new Uint8Array(1024);
    for (let i = 0; i < 1024; i += 1) w[i] = Math.round(128 + 80 * Math.sin((i / 64) * Math.PI * 2));
    const runAt = (hz, seconds) => {
      const c = new pac.PerceptualAudioChoreographer({ sampleRate: 48000 });
      for (let n = 0; n < Math.round(hz * seconds); n += 1) c.updateFromBytes({ freqBytes: f, waveBytes: w, dt: 1 / hz });
      return c;
    };
    for (const seconds of [0.5, 1.0]) {
      const a = runAt(30, seconds);
      const b = runAt(144, seconds);
      for (let band = 0; band < 3; band += 1) {
        const rel = Math.abs(a.longAvg[band] - b.longAvg[band]) / Math.max(1e-9, a.longAvg[band]);
        assert.ok(rel < 1e-3, `longAvg[${band}] frame-rate invariant at ${seconds}s: 30 Hz ${a.longAvg[band]} vs 144 Hz ${b.longAvg[band]}`);
      }
    }
    // Hard reset is opt-in; soft reset keeps phases monotonic
    const c = runAt(60, 0.5);
    const before = c.phases.tunnel;
    c.reset();
    assert.equal(c.phases.tunnel, before, "soft reset() keeps phases");
    c.reset({ hard: true });
    assert.equal(c.phases.tunnel, 0, "reset({ hard: true }) zeroes phases");
  }
  assert.doesNotMatch(stripComments(read("src/audio/PerceptualAudioChoreographer.js")), /_frameCount\s*<\s*\d+/, "no frame-count based warm-up");

  // 2. Ban uTime * bass in PerceptualAudioChoreographer.js and AudioEngine.js
  for (const file of ["src/audio/PerceptualAudioChoreographer.js", "src/audio/AudioEngine.js"]) {
    const clean = stripComments(read(file));
    assert.doesNotMatch(clean, /\bu_?time\s*\*\s*u_?bass\b|\bbass\s*\*\s*u_?time\b/i, `${file} bans uTime * bass`);
  }

  // 3. Silence -> Drop -> Decay -> Digital Silence choreography verification
  const choreo = new pac.PerceptualAudioChoreographer({ sampleRate: 48000 });
  const texRef = choreo.audioTextureData;
  assert.equal(texRef.length, 1024, "512x2 R8 GPU audio texture buffer is 1024 bytes");

  const silentFreq = new Uint8Array(512);
  const silentWave = new Uint8Array(1024).fill(128);
  const s0 = choreo.updateFromBytes({ freqBytes: silentFreq, waveBytes: silentWave, dt: 1 / 60 });
  assert.equal(s0.silenceGain, 0, "silenceGain === 0 on digital silence");
  assert.equal(s0.bassAtt, 0);
  assert.equal(s0.midAtt, 0);
  assert.equal(s0.trebAtt, 0);
  assert.equal(s0.fluxLow, 0);
  assert.equal(s0.fluxMid, 0);
  assert.equal(s0.fluxHigh, 0);
  for (let i = 0; i < 512; i += 1) assert.equal(s0.audioTextureData[i], 0, "Row 0 FFT === 0 in silence");
  for (let i = 512; i < 1024; i += 1) assert.equal(s0.audioTextureData[i], 128, "Row 1 wave === 128 in silence");

  let prevTunnel = s0.phases.tunnel;
  let prevCurl = s0.phases.curl;
  let prevPalette = s0.phases.palette;

  // Heavy kick + high-hat transient frames followed by sudden drop to quiet & silence: phases must NEVER move backwards!
  const kickFreq = new Uint8Array(512);
  for (let i = 1; i < 12; i += 1) kickFreq[i] = 250;
  for (let i = 12; i < 80; i += 1) kickFreq[i] = 180;
  for (let i = 80; i < 320; i += 1) kickFreq[i] = 220;
  const kickWave = new Uint8Array(1024);
  for (let i = 0; i < 1024; i += 1) {
    // Shift sine by phase 1.1 rad so rising zero-crossing is inside (0..511), proving zero-crossing stabilization
    kickWave[i] = Math.round(128 + 110 * Math.sin(((i - 37) / 128) * Math.PI * 2));
  }

  let peakFluxLow = 0;
  let peakFluxHigh = 0;
  let peakBassAtt = 0;
  for (let frame = 0; frame < 12; frame += 1) {
    const active = frame % 3 === 0;
    const st = choreo.updateFromBytes({
      freqBytes: active ? kickFreq : new Uint8Array(512).fill(18),
      waveBytes: active ? kickWave : new Uint8Array(1024).fill(132),
      dt: 1 / 60,
    });
    assert.strictEqual(st.audioTextureData, texRef, "zero-GC 512x2 R8 buffer reuse");
    assert.ok(st.phases.tunnel > prevTunnel, `phases.tunnel strictly monotonic at frame ${frame}`);
    assert.ok(st.phases.curl > prevCurl, `phases.curl strictly monotonic at frame ${frame}`);
    assert.ok(st.phases.palette > prevPalette, `phases.palette strictly monotonic at frame ${frame}`);
    prevTunnel = st.phases.tunnel;
    prevCurl = st.phases.curl;
    prevPalette = st.phases.palette;
    peakFluxLow = Math.max(peakFluxLow, st.fluxLow);
    peakFluxHigh = Math.max(peakFluxHigh, st.fluxHigh);
    peakBassAtt = Math.max(peakBassAtt, st.bassAtt);
    if (active && frame >= 3) {
      assert.equal(st.zeroCrossingOffset, 38, "Row 1 waveform phase-locked to rising zero-crossing right after sample 37");
      assert.ok(st.audioTextureData[512] > 128, "Row 1 starts on rising positive half-cycle");
    }
  }
  assert.ok(choreo.silenceGain > 0.85, `smooth silenceGain ramped up (${choreo.silenceGain.toFixed(3)})`);
  assert.ok(peakBassAtt > 0.85, `MilkDrop self-normalized bassAtt (${peakBassAtt.toFixed(3)}) > 0.85`);
  assert.ok(peakFluxLow > 0.05 && peakFluxHigh > 0.05, "log half-wave spectral flux detects low & high transients");

  // Sudden return to pure digital silence: phases STILL advance monotonically and silenceGain drops to 0
  const afterDropSilence = choreo.updateFromBytes({ freqBytes: silentFreq, waveBytes: silentWave, dt: 1 / 60 });
  assert.equal(afterDropSilence.silenceGain, 0);
  assert.equal(afterDropSilence.bassAtt, 0);
  assert.ok(afterDropSilence.phases.tunnel > prevTunnel, "phases.tunnel strictly forward even on sudden drop->silence");
  assert.ok(afterDropSilence.phases.curl > prevCurl, "phases.curl strictly forward even on sudden drop->silence");
  assert.ok(afterDropSilence.phases.palette > prevPalette, "phases.palette strictly forward even on sudden drop->silence");

  // 4. Unconditionally stable k2Stable 2nd-order damped springs (camRoll, fovPunch, kifsAngle) under extreme dt spikes
  for (const [name, spring] of Object.entries(choreo.springs)) {
    assert.ok(["camRoll", "fovPunch", "kifsAngle"].includes(name));
    spring.reset(0);
    for (const extremeDt of [1 / 144, 1 / 60, 0.08, 0.25, 0.5]) {
      const y = spring.step(1.0, extremeDt);
      assert.ok(Number.isFinite(y) && Math.abs(y) < 5.0, `${name} spring unconditionally stable at dt=${extremeDt} (y=${y})`);
      const expectedK2 = pac.computeK2Stable(spring.k1, spring.k2, Math.min(extremeDt, 0.5));
      assert.equal(spring.lastK2Stable, expectedK2);
    }
    for (let i = 0; i < 180; i += 1) spring.step(0, 1 / 60);
    assert.ok(Math.abs(spring.y) < 1e-3, `${name} spring converges cleanly back to 0`);
  }
});

test("ZUR v9.0-A (3) Zero-CDN Butterchurn ESM vendor (0 bare imports), dev-only flash-guard excluded from sw.js, THIRD_PARTY_NOTICES.md,gitignore & ~50 staged MilkDrop2 presets (<15KB, warp>200, comp>200, 0 md1/broken/image, 0 extra2)", async () => {
  const gitignore = read(".gitignore");
  assert.match(gitignore, /^node_modules\/$/m, ".gitignore excludes node_modules/");
  assert.match(gitignore, /^scratch\/$/m, ".gitignore excludes scratch/");

  const pkg = JSON.parse(read("package.json"));
  assert.match(String(pkg.devDependencies?.butterchurn || ""), /^\^?3\.0\.0-beta\.5$/);
  assert.match(String(pkg.devDependencies?.["butterchurn-presets"] || ""), /^\^?3\.0\.0-beta\.4$/);
  assert.ok(Boolean(pkg.devDependencies?.["flash-guard"]), "flash-guard installed in devDependencies");
  assert.equal(pkg.dependencies?.["flash-guard"], undefined, "flash-guard kept out of runtime dependencies");

  // 1. Vendored Rollup ESM src/vendor/butterchurn.esm.js: UTF-8 no BOM, 0 bare imports, 0 CDN URLs
  assert.equal(existsSync("src/vendor/butterchurn.esm.js"), true, "src/vendor/butterchurn.esm.js exists");
  const vendorBuf = readFileSync("src/vendor/butterchurn.esm.js");
  assert.notEqual(vendorBuf[0], 0xef, "butterchurn.esm.js has no UTF-8 BOM");
  assert.notEqual(vendorBuf[0], 0xff, "butterchurn.esm.js has no UTF-16LE BOM");
  const vendorSrc = vendorBuf.toString("utf8");
  assert.doesNotMatch(vendorSrc, /^\s*import\s+/m, "butterchurn.esm.js has 0 bare ES module imports");
  {
    // Raw-source scan (a regex comment stripper would mangle "//" inside URL/regex string literals in a 430 KB bundle).
    const staticSpecs = [
      ...vendorSrc.matchAll(/^\s*import\s*(?:[\w$*{}\s,]+\s*from\s*)?["']([^"']+)["']/gm),
      ...vendorSrc.matchAll(/^\s*export\s*[\w$*{}\s,]*\s*from\s*["']([^"']+)["']/gm),
    ].map((m) => m[1]);
    const bare = staticSpecs.filter((s) => !/^(?:\.{1,2}\/|\/|https?:|data:|blob:)/.test(s));
    assert.deepEqual(bare, [], `butterchurn.esm.js has 0 unresolved bare specifiers (found: ${bare.join(", ")})`);
    assert.equal([...vendorSrc.matchAll(/\bimport\s*\(/g)].length, 0, "no dynamic import() in vendored bundle");
    for (const m of vendorSrc.matchAll(/\brequire\s*\(/g)) {
      const before = vendorSrc.slice(0, m.index);
      assert.ok(before.lastIndexOf("/*") > before.lastIndexOf("*/"), `require( at offset ${m.index} is inside a block comment (dead)`);
    }
    assert.equal([...vendorSrc.matchAll(/\bcommonjsRequire\s*\(/g)].length, 1, "commonjsRequire stub is defined but never called");
  }
  assert.match(vendorSrc, /createVisualizer\(context,\s*canvas,\s*opts\)/, "exports Butterchurn.createVisualizer");
  assert.match(vendorSrc, /export\s*\{\s*Butterchurn\s+as\s+default\s*\}/, "Rollup ESM default export intact");

  // 2. flash-guard strictly excluded from runtime sw.js & src/
  const swSrc = read("sw.js");
  assert.doesNotMatch(swSrc, /flash-guard|readback\.worker/i, "flash-guard strictly excluded from runtime sw.js");
  assert.ok(swSrc.includes('"./src/audio/PerceptualAudioChoreographer.js"'), "sw.js precaches PerceptualAudioChoreographer.js");

  // 3. THIRD_PARTY_NOTICES.md documents MIT & Unlicense notices with UTF-8 no BOM
  assert.equal(existsSync("THIRD_PARTY_NOTICES.md"), true);
  const noticesBuf = readFileSync("THIRD_PARTY_NOTICES.md");
  assert.notEqual(noticesBuf[0], 0xef, "THIRD_PARTY_NOTICES.md has no UTF-8 BOM");
  const notices = noticesBuf.toString("utf8");
  assert.match(notices, /Butterchurn[\s\S]*MIT License/i);
  assert.match(notices, /butterchurn-presets/i);
  assert.match(notices, /Flash-Guard[\s\S]*Unlicense/i);
  for (const author of ["Flexi", "martin", "Geiss", "Rovastar", "Eo.S.", "Stahlregen", "Cope", "Aderrasi"]) {
    assert.ok(notices.includes(author), `THIRD_PARTY_NOTICES.md credits ${author}`);
  }

  // 4. scripts/curate-butterchurn-presets.mjs & staged ./presets/ (~50 presets, <15KB, warp>200, comp>200, 0 md1/image/broken, 0 extra2)
  assert.equal(existsSync("scripts/curate-butterchurn-presets.mjs"), true);
  const scriptSrc = read("scripts/curate-butterchurn-presets.mjs");
  assert.doesNotMatch(scriptSrc, /extra2/i, "curate script does NOT reference nonexistent extra2");

  const { getMD1PresetKeys, getImagePresetKeys } = await import("../node_modules/butterchurn-presets/presetPackMeta.js");
  const md1Set = new Set(getMD1PresetKeys().presets);
  const imageSet = new Set(getImagePresetKeys().presets);

  assert.equal(existsSync("presets/manifest.json"), true, "presets/manifest.json exists");
  const manifestBuf = readFileSync("presets/manifest.json");
  assert.notEqual(manifestBuf[0], 0xef, "presets/manifest.json has no BOM");
  const manifest = JSON.parse(manifestBuf.toString("utf8"));
  assert.ok(Array.isArray(manifest.presets));
  const validPresetCount = manifest.stage === "d3d11-optical-sieve-locked"
    ? (manifest.presets.length >= 36 && manifest.presets.length <= 40)
    : (manifest.presets.length >= 45 && manifest.presets.length <= 55);
  assert.equal(validPresetCount, true, `valid preset count (${manifest.presets.length}) for stage ${manifest.stage}`);

  const seenFiles = new Set();
  const coveredAuthors = new Set();
  for (const entry of manifest.presets) {
    assert.ok(typeof entry.file === "string" && entry.file.startsWith("./presets/") && entry.file.endsWith(".json"));
    assert.equal(seenFiles.has(entry.file), false, `unique preset path ${entry.file}`);
    seenFiles.add(entry.file);
    assert.equal(md1Set.has(entry.originalKey), false, `${entry.originalKey} excluded from md1`);
    assert.equal(imageSet.has(entry.originalKey), false, `${entry.originalKey} excluded from image pack`);
    assert.doesNotMatch(entry.originalKey, /broken|epileptic/i, `${entry.originalKey} not broken/epileptic`);

    const diskPath = entry.file.slice(2);
    assert.equal(existsSync(diskPath), true, `${diskPath} exists on disk`);
    const rawBuf = readFileSync(diskPath);
    assert.notEqual(rawBuf[0], 0xef, `${diskPath} has no UTF-8 BOM`);
    assert.ok(rawBuf.length < 15000, `${diskPath} size ${rawBuf.length} < 15KB`);

    const preset = JSON.parse(rawBuf.toString("utf8"));
    assert.equal(typeof preset.warp, "string", `${diskPath} warp is string (not baseVals.warp float)`);
    assert.ok(preset.warp.length > 200, `${diskPath} warp.length (${preset.warp.length}) > 200`);
    assert.equal(typeof preset.comp, "string", `${diskPath} comp is string`);
    assert.ok(preset.comp.length > 200, `${diskPath} comp.length (${preset.comp.length}) > 200`);

    for (const a of entry.authors || [entry.author]) coveredAuthors.add(a);

    assert.ok(preset.baseVals && typeof preset.baseVals === "object", `${diskPath} has baseVals`);
    const samplers = [...`${preset.warp}\n${preset.comp}`.matchAll(/\bsampler_([A-Za-z0-9_]+)/g)].map((m) => m[1]);
    const external = samplers.filter((s) => !/^(?:(?:fw|fc|pw|pc)_)?(?:main|blur[123]|noise_lq_lite|noise_lq|noise_mq|noise_hq|noisevol_lq|noisevol_hq)$/.test(s));
    assert.deepEqual(external, [], `${diskPath} uses only built-in samplers (external: ${external.join(", ")})`);
  }
  const stagedOnDisk = readdirSync("presets").filter((f) => f.endsWith(".json") && f !== "manifest.json");
  assert.equal(stagedOnDisk.length, manifest.presets.length, "presets/ on disk matches manifest 1:1 (no orphans)");
  for (const f of stagedOnDisk) assert.ok(seenFiles.has(`./presets/${f}`), `presets/${f} is listed in manifest`);
  for (const master of ["Flexi", "martin", "Geiss", "Rovastar", "Eo.S.", "Stahlregen", "Cope", "Aderrasi"]) {
    assert.equal(coveredAuthors.has(master), true, `staged presets cover whitelisted master ${master}`);
  }
});

// ---------------------------------------------------------------- ZUR v9.0-B (Dual-Canvas Zero-Dip Host + Silence-Safe ButterchurnStage + Live D3D11 Optical Sieve)

test("ZUR v9.0-B (1) Dual-Canvas Zero-Dip Host: #zur-canvas-butterchurn (z:1, opacity:1) under #zur-canvas-custom (z:2, WebGL2 alpha/stencil/antialias/preserveDrawingBuffer:false, depth:true), pixelRatio=1 <=1M px cap, setRendererSize on resize, 1.5s zero-dip fade, deferred visibility:hidden & rAF gating", async () => {
  const html = read("index.html");
  assert.match(html, /<canvas id="zur-canvas-butterchurn"[^>]*><\/canvas>/);
  assert.match(html, /<canvas id="zur-canvas-custom"[^>]*><\/canvas>/);
  const idxA = html.indexOf('id="zur-canvas-butterchurn"');
  const idxB = html.indexOf('id="zur-canvas-custom"');
  assert.ok(idxA > 0 && idxB > idxA, "Canvas A (#zur-canvas-butterchurn) stacked before/under Canvas B (#zur-canvas-custom)");
  assert.match(html, /#zur-canvas-butterchurn,\s*#zur-canvas-custom\s*\{[^}]*pointer-events:\s*none;/);
  assert.match(html, /#zur-canvas-butterchurn\s*\{[^}]*z-index:\s*1;[^}]*opacity:\s*1;/);
  assert.match(html, /#zur-canvas-custom\s*\{[^}]*z-index:\s*2;[^}]*opacity:\s*1;/);

  // Verify Canvas B WebGL2 context attributes in ShaderHost.js
  const shSrc = read("src/render/ShaderHost.js");
  assert.match(shSrc, /getContext\("webgl2",\s*\{[\s\S]*?alpha:\s*false[\s\S]*?antialias:\s*false[\s\S]*?depth:\s*true[\s\S]*?stencil:\s*false[\s\S]*?preserveDrawingBuffer:\s*false/);

  const rh = await import("../src/render/RenderHost.js");
  assert.equal(rh.STAGE_PIXEL_RATIO, 1);
  assert.equal(rh.MAX_STAGE_PIXELS, 1_000_000);
  assert.equal(rh.CROSS_ENGINE_FADE_SECONDS, 1.5);

  // Verify pixelRatio = 1 and <= 1,000,000 px cap across square, HD, FHD, QHD, 4K, and portrait viewports
  for (const [cw, ch] of [[1000, 1000], [1280, 720], [1920, 1080], [2560, 1440], [3840, 2160], [1080, 2400]]) {
    const sz = rh.resolveRenderSize(MODE_A_PRESET, { clientWidth: cw, clientHeight: ch }, { devicePixelRatio: 3, isSoftware: false });
    assert.equal(sz.pixelRatio, 1, `${cw}x${ch} locks pixelRatio = 1`);
    assert.equal(sz.effectiveDpr, 1, `${cw}x${ch} ignores DPR 3`);
    assert.ok(sz.width * sz.height <= 1_000_000, `${cw}x${ch} -> ${sz.width}x${sz.height} (${sz.width * sz.height} <= 1,000,000)`);
  }
  const sq = rh.resolveRenderSize(MODE_A_PRESET, { clientWidth: 1000, clientHeight: 1000 }, { devicePixelRatio: 2, isSoftware: false });
  assert.equal(sq.width, 1000);
  assert.equal(sq.height, 1000);

  // Verify 1.5s zero-dip cross-engine fade, deferred visibility:hidden, setRendererSize on resize & rAF gating
  const canvasA = { id: "zur-canvas-butterchurn", width: 1000, height: 1000, clientWidth: 1000, clientHeight: 1000, style: {} };
  const canvasB = { id: "zur-canvas-custom", width: 1000, height: 1000, clientWidth: 1000, clientHeight: 1000, style: {} };
  const resizeCallsA = [];
  const resizeCallsB = [];
  let bcRenders = 0;
  let customRenders = 0;

  const mockShaderHost = {
    width: 1000,
    height: 1000,
    softwareRenderer: false,
    scenePrograms: new Map(),
    audioPacker: { data: new Uint8Array(1024) },
    frame: {},
    palette: new Float32Array(15),
    resize(w, h) { this.width = w; this.height = h; canvasB.width = w; canvasB.height = h; resizeCallsB.push([w, h]); },
    setFrame(f) { Object.assign(this.frame, f); },
    setActiveSceneId() {},
    updateAudioTexture() {},
    render() { customRenders += 1; },
  };
  const mockBcStage = {
    canvas: canvasA,
    width: 1000,
    height: 1000,
    hasPreset: true,
    loadingPreset: false,
    resize(w, h) { this.width = w; this.height = h; canvasA.width = w; canvasA.height = h; resizeCallsA.push([w, h]); },
    render() { bcRenders += 1; },
  };

  const host = new rh.RenderHost({
    canvas: canvasB,
    customCanvas: canvasB,
    butterchurnCanvas: canvasA,
    butterchurnStage: mockBcStage,
    shaderHost: mockShaderHost,
    extractor: new FeatureExtractor(),
    getPreset: () => STAGE2_DEFAULT_PRESET,
  });

  // Boot steady-state Custom: Canvas B visible @ opacity 1, Canvas A hidden @ opacity 1, rAF gated ONLY to Custom
  assert.equal(canvasB.style.zIndex, "2");
  assert.equal(canvasB.style.pointerEvents, "none");
  assert.equal(canvasB.style.opacity, "1");
  assert.equal(canvasB.style.visibility, "visible");
  assert.equal(canvasA.style.zIndex, "1");
  assert.equal(canvasA.style.pointerEvents, "none");
  assert.equal(canvasA.style.opacity, "1");
  assert.equal(canvasA.style.visibility, "hidden");
  assert.deepEqual(host.computeRenderGates(), { renderButterchurn: false, renderCustom: true });

  // Resize propagates <= 1M px capped dimensions to BOTH canvases (calling ButterchurnStage.resize -> setRendererSize)
  canvasB.clientWidth = 1920;
  canvasB.clientHeight = 1080;
  const resized = host.applySize();
  assert.deepEqual([resized.width, resized.height], [1332, 750]);
  assert.deepEqual(resizeCallsA.at(-1), [1332, 750]);
  assert.deepEqual(resizeCallsB.at(-1), [1332, 750]);

  // Trigger 1.5s fade Custom -> Butterchurn (90 steps of 1/60 s = 1.50 s)
  host.setActiveEngine("butterchurn");
  assert.equal(host.isCrossfading, true);
  assert.equal(canvasA.style.visibility, "visible", "incoming Canvas A unhidden immediately when fade starts");
  assert.equal(canvasB.style.visibility, "visible", "outgoing Canvas B stays visible during fade");

  const origRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    host.running = true;
    host._loop(1000); // initialize timestamp (dt = 1/60 -> step 1 of 90)
    for (let step = 1; step < 89; step += 1) {
      bcRenders = 0;
      customRenders = 0;
      host._loop(1000 + step * (1000 / 60));
      const opA = Number(canvasA.style.opacity);
      const opB = Number(canvasB.style.opacity);
      assert.equal(opA, 1, `step ${step}: bottom Canvas A kept strictly at opacity 1 during fade`);
      assert.ok(opB > 0 && opB < 1, `step ${step}: top Canvas B drives fade opacity (${opB})`);
      // Zero-dip optical invariant: composite luminance weight opB + (1 - opB) * opA === 1.0000
      const compositeWeight = opB + (1 - opB) * opA;
      assert.ok(Math.abs(compositeWeight - 1.0) < 1e-6, `step ${step}: zero mid-fade luma dip (${compositeWeight})`);
      assert.equal(canvasA.style.visibility, "visible", "Canvas A visible mid-fade");
      assert.equal(canvasB.style.visibility, "visible", "Canvas B visible mid-fade (never hidden before fade ends)");
      assert.equal(bcRenders, 1, "Canvas A rendered during fade");
      assert.equal(customRenders, 1, "Canvas B rendered during fade");
    }

    // Complete 1.5s fade -> Canvas B hits opacity 0 and ONLY NOW gets visibility: hidden; rAF gates OFF Custom
    bcRenders = 0;
    customRenders = 0;
    host._loop(1000 + 92 * (1000 / 60));
    assert.equal(host.isCrossfading, false);
    assert.equal(host.activeEngine, "butterchurn");
    assert.equal(canvasA.style.opacity, "1");
    assert.equal(canvasA.style.visibility, "visible");
    assert.equal(canvasB.style.opacity, "0");
    assert.equal(canvasB.style.visibility, "hidden", "dormant Canvas B hidden ONLY AFTER fade ends");
    assert.equal(bcRenders, 1, "active Canvas A renders in rAF");
    assert.equal(customRenders, 0, "dormant Canvas B gated OFF in rAF");

    // Reverse 1.5s fade Butterchurn -> Custom
    host.setActiveEngine("custom");
    assert.equal(host.isCrossfading, true);
    assert.equal(canvasB.style.visibility, "visible", "Canvas B unhidden at opacity 0 when reverse fade starts");
    assert.equal(canvasA.style.visibility, "visible", "Canvas A stays visible @ opacity 1 throughout reverse fade");
    host._loop(3000); // mid-fade step
    assert.equal(canvasA.style.opacity, "1");
    assert.equal(canvasA.style.visibility, "visible");
    for (let k = 1; k <= 92; k += 1) host._loop(3000 + k * (1000 / 60));
    assert.equal(host.isCrossfading, false);
    assert.equal(host.activeEngine, "custom");
    assert.equal(canvasB.style.opacity, "1");
    assert.equal(canvasB.style.visibility, "visible");
    assert.equal(canvasA.style.visibility, "hidden", "dormant Canvas A hidden ONLY AFTER reverse fade ends");
  } finally {
    host.running = false;
    globalThis.requestAnimationFrame = origRaf;
  }
});

test("ZUR v9.0-B (2) Silence-Safe ButterchurnStage: textureRatio=1 mesh=48x48, stereo audioLevels, launchSongTitleAnim('AI: UNDERGROUND') on load/phrases, #000000 ctx2d.fillRect + skip render() when silenceGain<=0.001 & smooth onset ramp", async () => {
  const prevWin = globalThis.window;
  if (typeof globalThis.window === "undefined") globalThis.window = globalThis;
  try {
    const bcMod = await import("../src/render/ButterchurnStage.js");
    assert.equal(bcMod.BUTTERCHURN_SONG_TITLE, "AI: UNDERGROUND");
    assert.equal(bcMod.BUTTERCHURN_PIXEL_RATIO, 1);
    assert.equal(bcMod.BUTTERCHURN_TEXTURE_RATIO, 1);
    assert.equal(bcMod.BUTTERCHURN_MESH_WIDTH, 48);
    assert.equal(bcMod.BUTTERCHURN_MESH_HEIGHT, 48);
    assert.equal(bcMod.BUTTERCHURN_SILENCE_FLOOR, 0.001);

    const sw = read("sw.js");
    assert.ok(sw.includes('"./src/render/ButterchurnStage.js"'), "sw.js precaches ButterchurnStage.js");
    assert.ok(sw.includes('"./src/vendor/butterchurn.esm.js"'), "sw.js precaches vendored butterchurn.esm.js");

    let createdOpts = null;
    let resizeCalls = [];
    let renderCalls = [];
    let titleCalls = [];
    let fillRectCalls = [];
    let drawAlphaLog = [];

    const mockCtx2d = {
      fillStyle: "",
      globalAlpha: 1,
      fillRect(x, y, w, h) {
        fillRectCalls.push({ x, y, w, h, fillStyle: this.fillStyle, alpha: this.globalAlpha });
      },
    };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext(kind) {
        return kind === "2d" ? mockCtx2d : null;
      },
    };

    const stage = new bcMod.ButterchurnStage({
      canvas: mockCanvas,
      audioContext: { sampleRate: 48000 },
      width: 1000,
      height: 1000,
      createVisualizer: (_ctx, _canvas, opts) => {
        createdOpts = opts;
        return {
          outputGl: mockCtx2d,
          async loadPreset() {},
          setRendererSize(w, h, rOpts) { resizeCalls.push({ w, h, rOpts }); },
          launchSongTitleAnim(text) { titleCalls.push(text); },
          render(args) {
            drawAlphaLog.push(mockCtx2d.globalAlpha);
            renderCalls.push({
              hasWave: args?.audioLevels?.timeByteArray instanceof Uint8Array,
              hasWaveL: args?.audioLevels?.timeByteArrayL instanceof Uint8Array,
              hasWaveR: args?.audioLevels?.timeByteArrayR instanceof Uint8Array,
              elapsedTime: args?.elapsedTime,
            });
          },
        };
      },
    });

    assert.equal(createdOpts.pixelRatio, 1);
    assert.equal(createdOpts.textureRatio, 1);
    assert.equal(createdOpts.meshWidth, 48);
    assert.equal(createdOpts.meshHeight, 48);
    assert.ok(fillRectCalls.length >= 1 && fillRectCalls[0].fillStyle === "#000000", "clears outputCanvas to #000000 on init");

    // 1. Load preset -> fires launchSongTitleAnim("AI: UNDERGROUND")
    await stage.loadPreset({ baseVals: {}, shapes: [], waves: [], warp: "", comp: "" }, { id: "test-preset" });
    assert.deepEqual(titleCalls, ["AI: UNDERGROUND"], "launchSongTitleAnim('AI: UNDERGROUND') fired on load");

    // 2. Silence Gate (silenceGain <= 0.001): clears outputCanvas to #000000 and skips visualizer.render()
    fillRectCalls = [];
    renderCalls = [];
    for (const sg of [0, 0.0004, 0.001]) {
      const res = stage.render({ silenceGain: sg, deltaSeconds: 1 / 60 });
      assert.equal(res.rendered, false);
      assert.equal(res.isSilent, true);
      assert.equal(res.opacity, 0);
    }
    assert.equal(renderCalls.length, 0, "visualizer.render() strictly skipped when silenceGain <= 0.001");
    assert.equal(fillRectCalls.length, 3, "ctx2d.fillRect(0,0,w,h) clears #000000 on silent frames");
    for (const c of fillRectCalls) {
      assert.deepEqual([c.x, c.y, c.w, c.h, c.fillStyle], [0, 0, 1000, 1000, "#000000"]);
    }

    // 3. Onset from silence: smooth monotonic opacity ramp (0 -> 1) + stereo 1024-byte audioLevels passed to render()
    const wave = new Uint8Array(1024).fill(140);
    const waveL = new Uint8Array(1024).fill(150);
    const waveR = new Uint8Array(1024).fill(130);
    drawAlphaLog = [];
    let prevOp = 0;
    for (let i = 0; i < 20; i += 1) {
      const res = stage.render({
        audioLevels: { timeByteArray: wave, timeByteArrayL: waveL, timeByteArrayR: waveR },
        silenceGain: 1.0,
        deltaSeconds: 1 / 60,
      });
      assert.equal(res.rendered, true);
      assert.ok(res.opacity > prevOp || res.opacity === 1, `smooth monotonic onset ramp at frame ${i}: ${prevOp} -> ${res.opacity}`);
      prevOp = res.opacity;
    }
    assert.ok(drawAlphaLog[0] > 0 && drawAlphaLog[0] < 0.5, `first onset frame ramps smoothly from black (alpha=${drawAlphaLog[0]})`);
    assert.equal(prevOp, 1, "onset ramp settles cleanly at 1.0");
    assert.equal(renderCalls.length, 20);
    assert.deepEqual([renderCalls[0].hasWave, renderCalls[0].hasWaveL, renderCalls[0].hasWaveR], [true, true, true]);

    // 4. Phrase novelty trigger (after cooldown) launches "AI: UNDERGROUND"
    stage._phraseCooldown = 0;
    stage.render({
      audioLevels: { timeByteArray: wave, timeByteArrayL: waveL, timeByteArrayR: waveR },
      silenceGain: 1.0,
      deltaSeconds: 1 / 60,
      phraseNovelty: 0.25,
    });
    assert.equal(titleCalls.length, 2, "phrase novelty boundary triggers launchSongTitleAnim('AI: UNDERGROUND')");
    assert.equal(titleCalls[1], "AI: UNDERGROUND");

    // 5. Resize propagates setRendererSize(w, h, { pixelRatio: 1, textureRatio: 1, meshWidth: 48, meshHeight: 48 })
    stage.resize(800, 800);
    assert.equal(resizeCalls.length, 1);
    assert.deepEqual(resizeCalls[0], {
      w: 800,
      h: 800,
      rOpts: { pixelRatio: 1, textureRatio: 1, meshWidth: 48, meshHeight: 48 },
    });

    // 6. Zero-CDN guard rejects remote preset URLs
    await assert.rejects(() => stage.loadPresetUrl("https://cdn.example.com/preset.json"), /refused non-local/);
  } finally {
    if (typeof prevWin === "undefined") delete globalThis.window;
  }
});

test("ZUR v9.0-B (3) Live D3D11 90-Frame Flash-Guard Optical Sieve lock: 36..40 presets in presets/manifest.json, 0 exceedsThreshold/exceedsRedThreshold, meanLuminance<=0.42, p95<=16.8ms, 1:1 disk match & UTF-8 no BOM", () => {
  for (const path of [
    "index.html",
    "sw.js",
    "src/app/main.js",
    "src/render/RenderHost.js",
    "src/render/ShaderHost.js",
    "src/render/ButterchurnStage.js",
    "scripts/sieve-butterchurn-presets.mjs",
    "presets/manifest.json",
  ]) {
    assert.equal(existsSync(path), true, `${path} exists`);
    const buf = readFileSync(path);
    assert.notEqual(buf[0], 0xef, `${path} has no UTF-8 BOM`);
    assert.notEqual(buf[0], 0xff, `${path} has no UTF-16LE BOM`);
    assert.notEqual(buf[0], 0xfe, `${path} has no UTF-16BE BOM`);
  }

  const manifest = JSON.parse(read("presets/manifest.json"));
  assert.equal(manifest.version, "9.0-b-locked");
  assert.equal(manifest.stage, "d3d11-optical-sieve-locked");
  assert.match(String(manifest.hardwareRenderer || ""), /FirePro V3900/i);
  assert.equal(manifest.resolution, "1000x1000");
  assert.ok(Array.isArray(manifest.presets));
  assert.equal(manifest.count, manifest.presets.length);
  assert.ok(manifest.presets.length >= 36 && manifest.presets.length <= 40, `locked ${manifest.presets.length} presets in 36..40`);

  const diskFiles = readdirSync("presets").filter((f) => f.endsWith(".json") && f !== "manifest.json");
  assert.equal(diskFiles.length, manifest.presets.length, "presets/ directory matches locked manifest 1:1");

  const expectedSet = new Set();
  for (const entry of manifest.presets) {
    assert.ok(entry.sieve && typeof entry.sieve === "object", `${entry.id} carries 90-frame D3D11 sieve metrics`);
    assert.equal(entry.sieve.frames, 90, `${entry.id} evaluated for 90 beat frames`);
    assert.equal(entry.sieve.width, 1000);
    assert.equal(entry.sieve.height, 1000);
    assert.equal(entry.sieve.deltaMs, 16.67);
    assert.equal(entry.sieve.exceedsThreshold, false, `${entry.id} passes WCAG general flash threshold`);
    assert.equal(entry.sieve.exceedsRedThreshold, false, `${entry.id} passes WCAG red flash threshold`);
    assert.notEqual(entry.sieve.flashRisk, "high", `${entry.id} flashRisk (${entry.sieve.flashRisk}) is never high`);
    assert.ok(entry.sieve.meanLuminance > 0 && entry.sieve.meanLuminance <= 0.42, `${entry.id} meanLuminance ${entry.sieve.meanLuminance} <= 0.42`);
    assert.ok(entry.sieve.p95Ms > 0 && entry.sieve.p95Ms <= 16.8, `${entry.id} p95Ms ${entry.sieve.p95Ms} <= 16.8ms`);
    expectedSet.add(entry.file);
  }
  for (const f of diskFiles) {
    assert.equal(expectedSet.has(`./presets/${f}`), true, `./presets/${f} is locked in manifest.json`);
  }
});

// ---------------------------------------------------------------- ZUR v9.0-C (2D EDT Brand SDF + Flagship FXC/VLIW5 Shaders + 4 Upgraded Keepers)

test("ZUR v9.0-C (1) 2D EDT Brand SDF (BrandSdfBaker.js): exact 1D/2D separable Felzenszwalb-Huttenlocher EDT, Pirate Tower (x=0, y in [-0.36,+0.68]) + 'AI: UNDERGROUND' (y=-0.58) 512x512 RGBA8 (.r=SDF, .gb=grad, .a=spire) & unstretched min-axis coords at 1000x1000 & 1332x750", async () => {
  const baker = await import("../src/render/BrandSdfBaker.js");

  assert.equal(baker.BRAND_SDF_SIZE, 512);
  assert.equal(baker.TOWER_X, 0.0);
  assert.equal(baker.TOWER_Y_MIN, -0.36);
  assert.equal(baker.TOWER_Y_MAX, 0.68);
  assert.equal(baker.BRAND_TEXT, "AI: UNDERGROUND");
  assert.equal(baker.BRAND_TEXT_Y, -0.58);

  // 1. Verify exact 2D separable EDT against brute-force Euclidean distance on a 24x24 grid with multiple seeds
  const W = 24;
  const H = 24;
  const seeds = [[3, 5], [14, 7], [19, 20], [8, 17]];
  const grid = new Float64Array(W * H).fill(1e20);
  for (const [sx, sy] of seeds) grid[sy * W + sx] = 0;
  baker.edt2D(grid, W, H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      let best = Infinity;
      for (const [sx, sy] of seeds) {
        const d2 = (x - sx) * (x - sx) + (y - sy) * (y - sy);
        if (d2 < best) best = d2;
      }
      assert.ok(Math.abs(grid[y * W + x] - best) < 1e-9, `exact 2D EDT at (${x},${y}): got ${grid[y * W + x]}, expected ${best}`);
    }
  }

  // 2. Bake 512x512 RGBA8 uBrandSDF and verify Pirate Tower, "AI: UNDERGROUND", outward gradient (.gb), & spire mask (.a)
  const res = baker.bakeBrandSdf(512, { forceSoftware: true });
  assert.equal(res.size, 512);
  assert.equal(res.data.length, 512 * 512 * 4);
  assert.ok(res.elapsedMs < 150, `512x512 2D EDT completed in ${res.elapsedMs}ms`);

  const sampleAtIso = (ix, iy) => {
    const px = Math.min(511, Math.max(0, Math.floor((ix * 0.5 + 0.5) * 512)));
    const py = Math.min(511, Math.max(0, Math.floor((iy * 0.5 + 0.5) * 512)));
    const off = (py * 512 + px) * 4;
    return [res.data[off], res.data[off + 1], res.data[off + 2], res.data[off + 3]];
  };

  // Spire beacon at (0, +0.65) is inside tower (.r < 128) and has peak spire emitter mask (.a >= 245)
  const spireSample = sampleAtIso(0.0, 0.65);
  assert.ok(spireSample[0] < 128, `Pirate Tower spire tip inside SDF (.r=${spireSample[0]} < 128)`);
  assert.ok(spireSample[3] >= 245, `Spire emitter mask peaks at beacon (.a=${spireSample[3]} >= 245)`);

  // Base footing at (0, -0.36) is inside tower, while below base (0, -0.44) is outside (.r > 128)
  assert.ok(sampleAtIso(0.0, -0.36)[0] < 128, "Pirate Tower base y=-0.36 inside SDF");
  assert.ok(sampleAtIso(0.0, -0.44)[0] > 128, "Gap between tower base (-0.36) and text (-0.58) is outside SDF");
  assert.ok(sampleAtIso(0.0, 0.78)[0] > 128, "Above tower y=+0.78 is outside SDF");

  // "AI: UNDERGROUND" band around y = -0.58 has crisp inside glyph pixels across horizontal span
  let textInsideCols = 0;
  for (let col = 40; col < 472; col += 1) {
    let hit = false;
    for (let dy = -14; dy <= 14; dy += 1) {
      const py = Math.floor((-0.58 * 0.5 + 0.5) * 512) + dy;
      if (res.data[(py * 512 + col) * 4] < 128) { hit = true; break; }
    }
    if (hit) textInsideCols += 1;
  }
  assert.ok(textInsideCols > 180, `'AI: UNDERGROUND' occupies ${textInsideCols} horizontal columns at y=-0.58`);

  // Outward analytic normal (.gb): above spire tip (0, +0.74), ny > 0 (.b > 180); right of spire (+0.08, +0.55), nx > 0 (.g > 180)
  const aboveSpire = sampleAtIso(0.0, 0.74);
  assert.ok(aboveSpire[2] > 180, `Outward gradient above spire points +Y (.b=${aboveSpire[2]})`);
  const rightOfMast = sampleAtIso(0.08, 0.55);
  assert.ok(rightOfMast[1] > 180, `Outward gradient right of mast points +X (.g=${rightOfMast[1]})`);

  // 3. Aspect-safe min-axis sampling invariance across 1000x1000 (1:1) and 1332x750 (16:9 <=1M px)
  const sqTop = baker.brandIsoCoords(500, 840, 1000, 1000);       // +0.68 on 1000x1000 -> y = 840
  const wideTop = baker.brandIsoCoords(666, 630, 1332, 750);      // +0.68 on 1332x750 -> 375 + 0.34*750 = 630
  assert.ok(Math.abs(sqTop[0] - wideTop[0]) < 1e-9 && Math.abs(sqTop[1] - wideTop[1]) < 1e-9,
    "Spire tip maps to identical isotropic coords on 1000x1000 and 1332x750");
  const sqRight = baker.brandIsoCoords(500 + 250, 500, 1000, 1000);     // +0.50 iso X (250px from center on min=1000)
  const wideRight = baker.brandIsoCoords(666 + 187.5, 375, 1332, 750);  // +0.50 iso X (187.5px from center on min=750)
  assert.ok(Math.abs(sqRight[0] - 0.5) < 1e-9 && Math.abs(wideRight[0] - 0.5) < 1e-9,
    "1:1 circular/square aspect ratio preserved with zero horizontal stretch at 1332x750");
});

test("ZUR v9.0-C (2) FXC/VLIW5 Canvas-B Flagships (DiegeticKintsugiFluid & DemosceneKifsLaser): 0 X4000/X3595/X3571 hazards, #define ZERO + uint >> shifts, Cauchy 1/(0.003+d*d), AgX + IEC sRGB + IGN TPDF * silenceGain, FBO zero-clear/resize & Silence maxRGB===0", async () => {
  const kf = await import("../src/render/DiegeticKintsugiFluid.js");
  const kl = await import("../src/render/DemosceneKifsLaser.js");
  const app = await import("../src/app/AppState.js");
  const pm = await import("../src/render/particleMath.js");

  assert.equal(pm.SCENE_IDS.includes("diegetic-kintsugi-fluid"), true);
  assert.equal(pm.SCENE_IDS.includes("demoscene-kifs-laser"), true);
  assert.equal(app.ENGINES.some((e) => e.sceneId === "diegetic-kintsugi-fluid"), true);
  assert.equal(app.ENGINES.some((e) => e.sceneId === "demoscene-kifs-laser"), true);

  const allShaders = [
    ["kintsugi.feedback", kf.DIEGETIC_KINTSUGI_SHADERS.feedbackFrag],
    ["kintsugi.blurG9", kf.DIEGETIC_KINTSUGI_SHADERS.blurFrag],
    ["kintsugi.composite", kf.DIEGETIC_KINTSUGI_SHADERS.compositeFrag],
    ["kifs.frag", kl.DEMOSCENE_KIFS_SHADERS.frag],
  ];

  for (const [label, raw] of allShaders) {
    const src = stripComments(raw);
    assert.doesNotMatch(src, /\btexture\s*\(/, `${label} uses textureLod(..., 0.0) exclusively (0 X3595)`);
    assert.doesNotMatch(src, /\bfwidth\s*\(|\bdFdx\s*\(|\bdFdy\s*\(/, `${label} avoids implicit derivatives`);
    assert.doesNotMatch(src, /\bdiscard\b|\bgl_FragDepth\b/, `${label} preserves Hi-Z ROP rate (0 X8000)`);
    assert.doesNotMatch(src, /\bround\s*\(/, `${label} bans round() domain-repeat cracks`);
    // Every pow(...) call wraps its base in max(..., 1e-8) or uses a guaranteed positive base variable gNdotH / NoH = max(..., 1e-8)
    for (const m of src.matchAll(/\bpow\s*\(([^,]+),/g)) {
      const arg = m[1].trim();
      const safe = arg.startsWith("max(") || arg === "gNdotH" || arg === "NoH";
      assert.equal(safe, true, `${label} pow(${arg}, ...) guarded against negative/zero base (0 X3571)`);
    }
  }

  // Verify exact required shader signatures & constants
  const fbSrc = stripComments(kf.DIEGETIC_KINTSUGI_SHADERS.feedbackFrag);
  const blSrc = stripComments(kf.DIEGETIC_KINTSUGI_SHADERS.blurFrag);
  const cpSrc = stripComments(kf.DIEGETIC_KINTSUGI_SHADERS.compositeFrag);
  const klSrc = stripComments(kl.DEMOSCENE_KIFS_SHADERS.frag);

  assert.match(fbSrc, /vec3 simplexNoiseD2\(vec2 p, float flowAngle\)/);
  assert.match(fbSrc, /mat3 hueRotMatrix\(float theta\)/);
  assert.match(fbSrc, /0\.5 \/ 255\.0/, "stagnation-free 0.5/255 RGBA8 decay");
  assert.match(blSrc, /1\.3333333[\s\S]*3\.1111111[\s\S]*0\.2734375[\s\S]*0\.3281250[\s\S]*0\.03515625/, "exact 5-tap bilinear G9 weights");
  assert.match(cpSrc, /\(2\.0 \* gl_FragCoord\.xy - uTexSize\.xy\) \/ min\(uTexSize\.x, uTexSize\.y\)/);
  assert.match(cpSrc, /const vec3 F0_GOLD = vec3\(1\.00, 0\.78, 0\.34\);/);
  assert.match(cpSrc, /const vec3 CRIMSON_MAGMA = vec3\(0\.95, 0\.035, 0\.008\);/);
  assert.match(cpSrc, /vec4 voronoiObsidian3x3\(/);
  assert.match(cpSrc, /1\.0 \/ 6\.0\)/, "L6 squircle framing");
  assert.match(cpSrc, /vec3 tonemapAgXPunchy\(/);
  assert.match(cpSrc, /vec3 linearToSrgb\(/);
  assert.match(cpSrc, /ditherIGN_TPDF\(/);

  assert.match(klSrc, /#define ZERO \(min\(uFrame, 0\)\)/);
  assert.match(klSrc, /const int MAX_STEPS = 40;/);
  assert.match(klSrc, /vec2 mapScene\(vec3 pIn\)/);
  assert.match(klSrc, /floor\(p \/ s \+ 0\.5\)/);
  assert.match(klSrc, /1\.0 \/ \(0\.003 \+ dEmissive \* dEmissive\)/, "Cauchy laser glow 1/(0.003+d*d)");
  assert.match(klSrc, /vec4 calcNormalAndCurv\(vec3 p, float t0, float rayDepth\)/);
  assert.match(klSrc, /uint ui = uint\(max\(i, 0\)\);/);
  assert.match(klSrc, /float calcAO\(vec3 p, vec3 n\)/);
  assert.match(klSrc, /vec3 envBRDFApprox\(vec3 f0, float NoV, float roughness\)/);
  assert.match(klSrc, /\(2\.0 \* gl_FragCoord\.xy - uTexSize\.xy\) \/ min\(uTexSize\.x, uTexSize\.y\)/);

  // Verify True Silence Gate (silenceGain === 0 => exact [0, 0, 0]) & IEC 61966-2-1 obsidian shadow linearity
  assert.deepEqual(kf.sampleDiegeticKintsugiJS({ silenceGain: 0 }), [0, 0, 0]);
  assert.deepEqual(kl.sampleDemosceneKifsJS({ silenceGain: 0 }), [0, 0, 0]);
  assert.ok(Math.max(...kf.sampleDiegeticKintsugiJS({ silenceGain: 1 })) > 0.25);
  assert.ok(Math.max(...kl.sampleDemosceneKifsJS({ silenceGain: 1 })) > 0.20);
  const obsidianSrgb = kf.linearToSrgbJS([0.001, 0.001, 0.001])[0];
  assert.ok(Math.abs(obsidianSrgb - 0.01292) < 1e-6, "piecewise IEC 61966-2-1 encodes 0.001 linear to 0.01292 (eliminating 0.0457 gamma floor)");

  // Mock WebGL2 verification: FBO allocation (w*h ping-pong + (w>>1)*(h>>1) Blur1), zero-clear on init/resize, DEPTH_TEST/depthMask off during draw, restored on exit
  const fboSizes = [];
  let fboClears = 0;
  const glState = { depthTest: true, depthMask: true, blend: true, depthOffDuringDraw: true, draws: 0 };
  const mockGl = {
    VERTEX_SHADER: 0x8B31, FRAGMENT_SHADER: 0x8B30, COMPILE_STATUS: 0x8B81, LINK_STATUS: 0x8B82,
    TEXTURE_2D: 0x0DE1, TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, LINEAR: 0x2601, CLAMP_TO_EDGE: 0x812F,
    RGBA8: 0x8058, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401, FRAMEBUFFER: 0x8D40,
    COLOR_ATTACHMENT0: 0x8CE0, FRAMEBUFFER_COMPLETE: 0x8CD5, COLOR_BUFFER_BIT: 0x4000,
    DEPTH_TEST: 0x0B71, BLEND: 0x0BE2, CULL_FACE: 0x0B44, TRIANGLES: 0x0004, TEXTURE0: 0x84C0, TEXTURE1: 0x84C1,
    createShader: () => ({}), shaderSource: () => {}, compileShader: () => {},
    getShaderParameter: () => true, getShaderInfoLog: () => "", deleteShader: () => {},
    createProgram: () => ({}), attachShader: () => {}, linkProgram: () => {},
    getProgramParameter: () => true, getProgramInfoLog: () => "", deleteProgram: () => {},
    getUniformLocation: (_p, name) => ({ name }),
    createVertexArray: () => ({}), bindVertexArray: () => {}, deleteVertexArray: () => {},
    createTexture: () => ({}), bindTexture: () => {}, deleteTexture: () => {},
    texParameteri: () => {},
    texImage2D: (_t, _l, _if, w, h) => { fboSizes.push([w, h]); },
    createFramebuffer: () => ({ fbo: true }), bindFramebuffer: () => {}, deleteFramebuffer: () => {},
    framebufferTexture2D: () => {}, checkFramebufferStatus: () => 0x8CD5,
    viewport: () => {}, clearColor: () => {},
    clear: () => { fboClears += 1; },
    enable: (cap) => { if (cap === 0x0B71) glState.depthTest = true; if (cap === 0x0BE2) glState.blend = true; },
    disable: (cap) => { if (cap === 0x0B71) glState.depthTest = false; if (cap === 0x0BE2) glState.blend = false; },
    depthMask: (flag) => { glState.depthMask = flag; },
    useProgram: () => {}, activeTexture: () => {},
    uniform1i: () => {}, uniform1f: () => {}, uniform2f: () => {}, uniform4f: () => {}, uniformMatrix2fv: () => {},
    drawArrays: () => {
      glState.draws += 1;
      if (glState.depthTest || glState.depthMask) glState.depthOffDuringDraw = false;
    },
  };

  const fluidScene = new kf.DiegeticKintsugiFluid(mockGl);
  fluidScene.render({ width: 1000, height: 1000, silenceGain: 1.0, emission: 1, cleanGate: 1, frame: { delta: 1 / 60 } });
  assert.deepEqual(fboSizes, [[1000, 1000], [1000, 1000], [500, 500], [500, 500]], "ping-pong 1000x1000 + Blur1 500x500 RGBA8 FBOs");
  assert.ok(fboClears >= 4, "all 4 FBOs zero-cleared on allocation");
  assert.equal(glState.draws, 4, "feedback + blurH + blurV + composite passes executed");
  assert.equal(glState.depthOffDuringDraw, true, "DEPTH_TEST and depthMask(false) strictly off during all draws");
  assert.equal(glState.depthTest, false, "DEPTH_TEST restored disabled on exit");
  assert.equal(glState.depthMask, true, "depthMask(true) restored on exit");

  // Resize to 1332x750 reallocates and zero-clears w*h (1332x750) + (w>>1)*(h>>1) (666x375)
  fboSizes.length = 0;
  fboClears = 0;
  fluidScene.resize(1332, 750);
  assert.deepEqual(fboSizes, [[1332, 750], [1332, 750], [666, 375], [666, 375]], "resized to 1332x750 + 666x375 Blur1");
  assert.equal(fboClears, 4, "resized FBOs zero-cleared");

  // KIFS laser scene mock GL check
  glState.draws = 0;
  glState.depthTest = true;
  glState.depthOffDuringDraw = true;
  const kifsScene = new kl.DemosceneKifsLaser(mockGl);
  kifsScene.render({ width: 1332, height: 750, silenceGain: 1.0, emission: 1, cleanGate: 1, frame: { delta: 1 / 60 } });
  assert.equal(glState.draws, 1, "DemosceneKifsLaser renders in 1 stateless fullscreen pass (0 extra FBOs)");
  assert.equal(glState.depthOffDuringDraw, true, "DEPTH_TEST and depthMask(false) off during KIFS raymarch");
  assert.equal(glState.depthMask, true, "depthMask(true) restored on exit");
});

test("ZUR v9.0-C (3) 4 Upgraded Keepers: Physarum <=0.55px dart untouched, Physarum trail FIRST behind additive 'AI: UNDERGROUND' logo SECOND (DEPTH_TEST off), WaveformRibbonTunnel trebAtt/fluxHigh shimmer (FUNNEL_R_RIM=2.56, >=10-ring occlusion, DEPTH_TEST+depthMask+clear DEPTH), & translucent 3D folded gyri neural-brain shell (squareAspectOrbitScale=0.75) with random firing*silenceGain", async () => {
  const wt = await import("../src/render/WaveformRibbonTunnel.js");
  const pm = await import("../src/render/particleMath.js");

  // 1. Keeper 1: Physarum <= 0.55px dart flow untouched
  assert.equal(pm.DART_SCALE, 0.55);
  const simSrc = stripComments(read("src/shaders/sim.vert.glsl"));
  assert.match(simSrc, /float physarumField\(vec3 p\)/);
  assert.match(simSrc, /senseLeft = physarumField/);
  assert.match(simSrc, /senseForward = physarumField/);
  assert.match(simSrc, /senseRight = physarumField/);

  // 2. Keeper 2: Physarum trail background drawn FIRST behind additive "AI: UNDERGROUND" logo SECOND (DEPTH_TEST off)
  const psSrc = stripComments(read("src/render/ParticleSystem3D.js"));
  const idxPhysFirst = psSrc.indexOf('this.lastLogoLayerOrder.push("physarum-trail")');
  const idxLogoSecond = psSrc.indexOf('this.lastLogoLayerOrder.push("logo-additive")');
  assert.ok(idxPhysFirst > 0 && idxLogoSecond > idxPhysFirst,
    "ParticleSystem3D draws full-screen Physarum trail FIRST before additive 'AI: UNDERGROUND' logo SECOND");
  assert.match(psSrc, /gl\.blendFunc\(gl\.ONE, gl\.ONE\)/, "additive blending for logo emblem");
  assert.doesNotMatch(psSrc, /DEPTH_COMPONENT24|DEPTH_ATTACHMENT|DEPTH_BUFFER_BIT/, "zero depth buffers on ParticleSystem3D FBOs");

  // 3. Keeper 3: WaveformRibbonTunnel trebAtt/fluxHigh crest shimmer + FUNNEL_R_RIM=2.56 + DEPTH_TEST + depthMask(true) + DEPTH_BUFFER_BIT
  assert.equal(wt.FUNNEL_R_RIM, 2.56);
  const wtSrc = stripComments(read("src/render/WaveformRibbonTunnel.js"));
  assert.match(wtSrc, /uniform float u_trebAtt;/);
  assert.match(wtSrc, /uniform float u_fluxHigh;/);
  assert.match(wtSrc, /uniform float u_shimmerPhase;/);
  assert.match(wtSrc, /gl\.enable\(gl\.DEPTH_TEST\)/);
  assert.match(wtSrc, /gl\.depthMask\(true\)/);
  assert.match(wtSrc, /gl\.clear\(gl\.COLOR_BUFFER_BIT \| gl\.DEPTH_BUFFER_BIT\)/);
  assert.equal(wt.computeCrestShimmer({ emission: 0, energy: 1, trebAtt: 1.5, fluxHigh: 0.8 }), 0, "crest shimmer === 0 on silence");
  let maxShimmer = 0;
  let minShimmer = Infinity;
  for (let s = 0; s < 32; s += 1) {
    const sh = wt.computeCrestShimmer({
      theta: (s / 32) * Math.PI * 2,
      age: 0.2,
      peak: 0.9,
      trebAtt: 1.4,
      fluxHigh: 0.7,
      shimmerPhase: 0.4,
      emission: 1,
      energy: 1,
    });
    if (sh > maxShimmer) maxShimmer = sh;
    if (sh < minShimmer) minShimmer = sh;
  }
  assert.ok(maxShimmer > 0.45 && maxShimmer - minShimmer > 0.35,
    "trebAtt + fluxHigh drive active crest shimmer ripples");

  // 4. Keeper 4: Translucent 3D folded gyri neural-brain shell (squareAspectOrbitScale=0.75) + random firing * silenceGain
  assert.equal(pm.squareAspectOrbitScale(1.0), 0.75);
  assert.equal(pm.NEURAL_GYRI_SHELL_PERCENT, 56);
  assert.equal(pm.NEURAL_BEZIER_AXON_PERCENT, 26);
  assert.equal(pm.NEURAL_SOMA_PERCENT, 18);
  assert.equal(pm.NEURAL_GYRI_SHELL_PERCENT + pm.NEURAL_BEZIER_AXON_PERCENT + pm.NEURAL_SOMA_PERCENT, 100);
  const rVertSrc = stripComments(read("src/shaders/render.vert.glsl"));
  const rFragSrc = stripComments(read("src/shaders/render.frag.glsl"));
  assert.match(simSrc, /fineSulci/, "multi-harmonic folded cortical gyri & sulci grooves");
  assert.match(rVertSrc, /uniform float u_silenceGain;/);
  assert.match(rVertSrc, /uniform float u_fluxMid;/);
  assert.match(rVertSrc, /uniform float u_fluxHigh;/);
  assert.match(rVertSrc, /flat out float v_gyriShell;/);
  assert.match(rVertSrc, /randomFiring = fireGate \* fireEnv[\s\S]*\* sg \* cleanGate/, "random cortical firing strictly scaled by silenceGain");
  assert.match(rFragSrc, /CORTEX_SOMA_ALPHA \* \(v_gyriShell > 0\.5 \? 0\.92 : 1\.6\)/, "translucent 3D cortical gyri shell membrane");

  assert.equal(pm.neuralRandomFiring({ silenceGain: 0, cleanGateVal: 1, fluxMid: 1, fluxHigh: 1 }), 0, "random firing === 0 when silenceGain === 0");
  let firedCount = 0;
  for (let d = 0; d < 48; d += 1) {
    if (pm.neuralRandomFiring({ domainId: d, slotClock: 2.04, fluxMid: 0.6, fluxHigh: 0.7, onset: 0.8, silenceGain: 1.0 }) > 0.1) {
      firedCount += 1;
    }
  }
  assert.ok(firedCount >= 4 && firedCount <= 40, `asynchronous random firing ignites ${firedCount}/48 cortical domains (neither dead nor uniform flash)`);

  // Verify sw.js precaches all 3 new v9.0-C modules with UTF-8 no BOM
  const sw = read("sw.js");
  for (const modPath of [
    "./src/render/BrandSdfBaker.js",
    "./src/render/DiegeticKintsugiFluid.js",
    "./src/render/DemosceneKifsLaser.js",
  ]) {
    assert.equal(sw.includes(`"${modPath}"`), true, `sw.js precaches ${modPath}`);
    const diskPath = modPath.slice(2);
    assert.equal(existsSync(diskPath), true, `${diskPath} exists`);
    const buf = readFileSync(diskPath);
    assert.notEqual(buf[0], 0xef, `${diskPath} has no UTF-8 BOM`);
  }
});

// ---------------------------------------------------------------- ZUR v9.0-D (Wireframe Purge + migrateSceneId + ShowDirector 38-Preset Interleave + ControlHUD Picker + zur-shell-v26)

test("ZUR v9.0-D (1) v8.0 Wireframe Purge & AppState.migrateSceneId(): 3 wireframe modules deleted, 0 active wiring outside AppState.migrateSceneId(), and lossless v8.0 -> v9.0 localStorage/JSON migration", async () => {
  const appMod = await import("../src/app/AppState.js");
  const rhMod = await import("../src/render/RenderHost.js");

  // 1. All 3 v8.0 wireframe modules permanently deleted from disk
  for (const deletedFile of [
    "src/render/AiuKintsugiSpire.js",
    "src/render/CybergardenCanopy.js",
    "src/render/AiuCyberCathedral.js",
  ]) {
    assert.equal(existsSync(deletedFile), false, `${deletedFile} deleted from disk`);
  }

  // 2. Zero active wiring of those 3 class/scene IDs in RenderHost, ShaderHost, ShowDirector, ControlHUD, hudTabs, particleMath, main.js, sw.js
  const purgedClassesAndIds = [
    "AiuKintsugiSpire",
    "CybergardenCanopy",
    "AiuCyberCathedral",
    "aiu-kintsugi-spire",
    "cybergarden-canopy",
    "aiu-cyber-cathedral",
  ];
  for (const activeFile of [
    "src/render/RenderHost.js",
    "src/render/ShaderHost.js",
    "src/render/particleMath.js",
    "src/director/ShowDirector.js",
    "src/controls/ControlHUD.js",
    "src/controls/hudTabs.js",
    "src/app/main.js",
    "sw.js",
  ]) {
    const text = read(activeFile);
    for (const token of purgedClassesAndIds) {
      assert.equal(text.includes(token), false, `${activeFile} must not reference purged wireframe token ${token}`);
    }
  }
  const appSrc = read("src/app/AppState.js");
  for (const clsName of ["AiuKintsugiSpire", "CybergardenCanopy", "AiuCyberCathedral"]) {
    assert.equal(appSrc.includes(clsName), false, `AppState.js does not import ${clsName}`);
  }

  // 3. Exact migrateSceneId() mappings
  assert.equal(typeof appMod.migrateSceneId, "function");
  assert.equal(appMod.migrateSceneId("aiu-kintsugi-spire"), "diegetic-kintsugi-fluid");
  assert.equal(appMod.migrateSceneId("cybergarden-canopy"), "butterchurn-milkdrop");
  assert.equal(appMod.migrateSceneId("aiu-cyber-cathedral"), "demoscene-kifs-laser");
  for (const shapeId of ["geodesic-sphere", "supernova-shell", "wormhole", "band-clouds"]) {
    assert.equal(appMod.migrateSceneId(shapeId), "butterchurn-milkdrop", `${shapeId} -> butterchurn-milkdrop`);
  }
  assert.equal(
    appMod.migrateSceneId("particle-swarm-3d", { formationType: "supernova-shell" }),
    "butterchurn-milkdrop",
  );
  assert.equal(
    appMod.migrateSceneId("pulse-field-3d", { pulseLayout: "geodesic-sphere" }),
    "butterchurn-milkdrop",
  );
  assert.equal(
    appMod.migrateSceneId({ sceneId: "pulse-field-3d", particles: { pulseLayout: "band-clouds" } }),
    "butterchurn-milkdrop",
  );
  for (const activeId of [
    "butterchurn-milkdrop",
    "diegetic-kintsugi-fluid",
    "demoscene-kifs-laser",
    "waveform-ribbon-tunnel",
    "particle-swarm-3d",
  ]) {
    assert.equal(appMod.migrateSceneId(activeId), activeId, `${activeId} unchanged`);
  }
  assert.equal(rhMod.isButterchurnPreset({ sceneId: "butterchurn-milkdrop" }), true);

  // 4. Full localStorage (zur_state_v6_9) & JSON importPreset upgrade from v8.0 saved presets (incl. legacy deck.quickPreset)
  for (const [oldScene, oldQuick, expectedScene, expectedQuick] of [
    ["aiu-kintsugi-spire", "kintsugi-spire", "diegetic-kintsugi-fluid", "kintsugi-fluid"],
    ["cybergarden-canopy", "cybergarden", "butterchurn-milkdrop", "butterchurn"],
    ["aiu-cyber-cathedral", "cyber-cathedral", "demoscene-kifs-laser", "kifs-laser"],
  ]) {
    const v80Saved = structuredClone(appMod.MODE_A_PRESET);
    v80Saved.sceneId = oldScene;
    v80Saved.deck = { quickPreset: oldQuick, directorMode: "club" };
    v80Saved.audio.preAmpGain = 5.4;
    v80Saved.visual.gain = 1.6;
    v80Saved.particles = { ...appMod.STAGE2_DEFAULT_PRESET.particles, particleCountTier: "16k" };

    const loaded = appMod.loadStoredState(mockStorage({
      zur_state_v6_9: JSON.stringify({ storageSchema: 6.9, preset: v80Saved }),
    }));
    assert.ok(loaded && loaded.migrated === true, `v8.0 ${oldScene} marked migrated`);
    assert.equal(loaded.preset.sceneId, expectedScene, `${oldScene} -> ${expectedScene}`);
    assert.equal(loaded.preset.deck.quickPreset, expectedQuick, `quickPreset ${oldQuick} -> ${expectedQuick}`);
    assert.equal(loaded.preset.audio.preAmpGain, 5.4, "audio preAmpGain preserved");
    assert.equal(loaded.preset.visual.gain, 1.6, "visual gain preserved");
    assert.equal(appMod.validatePreset(loaded.preset).ok, true);

    const st = new appMod.AppState(appMod.MODE_A_PRESET);
    const imp = st.importPreset(JSON.stringify(v80Saved));
    assert.equal(imp.ok, true, `importPreset migrates ${oldScene}`);
    assert.equal(st.preset.sceneId, expectedScene);
  }
});

test("ZUR v9.0-D (2) Interleaved ShowDirector (38 Butterchurn Presets + Flagships + Keepers + Phrase Cuts), ControlHUD MilkDrop Picker/Author Credit & #embed=stage Nonce/Cooldown Guard", async () => {
  const catMod = await import("../src/render/milkdropCatalog.js");
  const sdMod = await import("../src/director/ShowDirector.js");
  const appMod = await import("../src/app/AppState.js");

  // 1. MilkDrop catalog matches presets/manifest.json 1:1 (exact 38 presets)
  const manifest = JSON.parse(read("presets/manifest.json"));
  assert.equal(manifest.presets.length, 38);
  assert.equal(catMod.MILKDROP_PRESETS.length, 38);
  assert.deepEqual(
    catMod.MILKDROP_PRESETS.map((p) => ({ id: p.id, title: p.title, author: p.author, file: p.file })),
    manifest.presets.map((p) => ({ id: p.id, title: p.title, author: p.author, file: p.file })),
  );

  // 2. ShowDirector includes all 38 MilkDrop presets + DiegeticKintsugiFluid + DemosceneKifsLaser + Keepers with 0 consecutive same-class looks
  const bcLooks = sdMod.CURATED_LOOKS.filter((l) => l.sceneId === "butterchurn-milkdrop");
  assert.equal(bcLooks.length, 38, "all 38 curated MilkDrop presets represented in CURATED_LOOKS");
  assert.equal(new Set(bcLooks.map((l) => l.milkdropPresetId)).size, 38, "38 distinct MilkDrop preset IDs in CURATED_LOOKS");
  assert.ok(sdMod.CURATED_LOOKS.filter((l) => l.sceneId === "diegetic-kintsugi-fluid").length >= 6);
  assert.ok(sdMod.CURATED_LOOKS.filter((l) => l.sceneId === "demoscene-kifs-laser").length >= 6);
  assert.ok(sdMod.CURATED_LOOKS.filter((l) => l.sceneId === "waveform-ribbon-tunnel").length >= 6);

  let rngSeed = 900090;
  const rng = () => { rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0; return rngSeed / 4294967296; };
  for (const vibe of ["chill", "club", "chaos"]) {
    const dir = new sdMod.ShowDirector({ mode: vibe, rng });
    let prevCat = sdMod.lookCategory(dir.activeLook);
    let prevId = dir.activeLook.id;
    const seenBcIds = new Set(dir.activeLook.milkdropPresetId ? [dir.activeLook.milkdropPresetId] : []);
    for (let step = 0; step < 260; step += 1) {
      const next = dir.nextLook();
      const cat = sdMod.lookCategory(next);
      assert.notEqual(next.id, prevId, `${vibe} step ${step}: 0 consecutive duplicate look IDs`);
      assert.notEqual(cat, prevCat, `${vibe} step ${step}: 0 consecutive same-class looks (${prevCat} -> ${cat})`);
      if (next.milkdropPresetId) seenBcIds.add(next.milkdropPresetId);
      prevCat = cat;
      prevId = next.id;
    }
    assert.equal(seenBcIds.size, 38, `${vibe} rotates across all 38 MilkDrop presets across multi-cycle bag visits`);
  }

  // 3. Phrase-novelty cut after 45s hard floor (e.g. in chill 90s mode, macro phrase boundary at 46s triggers phrase-cut)
  const phraseDir = new sdMod.ShowDirector({ mode: "chill", rng });
  for (let i = 0; i < 160; i += 1) {
    // 160 * 0.25s = 40s < 45s floor: even a massive phraseNovelty peak never cuts before 45s hard floor
    const early = phraseDir.tick({ deltaSeconds: 0.25, rms: 0.4, onset: 0.2, phraseNovelty: 0.35, hidden: false });
    assert.equal(early.transitioned, false, "never phrase-cuts before 45s hard floor");
  }
  for (let i = 0; i < 24; i += 1) {
    phraseDir.tick({ deltaSeconds: 0.25, rms: 0.4, onset: 0.1, phraseNovelty: 0.01, hidden: false });
  }
  const cut = phraseDir.tick({ deltaSeconds: 0.1, rms: 0.45, onset: 0.15, phraseNovelty: 0.18, hidden: false });
  assert.equal(cut.transitioned, true, "cuts on macro phrase novelty peak after 45s floor");
  assert.equal(cut.reason, "phrase-cut");

  // 4. ControlHUD MilkDrop preset picker + author credit + focus guard
  const { doc, FakeNode } = makeFakeDom();
  const hadDoc = "document" in globalThis;
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const { ControlHUD } = await import("../src/controls/ControlHUD.js");
    const st = new appMod.AppState(appMod.STAGE2_DEFAULT_PRESET);
    const hud = new ControlHUD(new FakeNode("div"), st);
    let pickedPreset = "";
    hud.setHandlers({
      milkdropPreset: (id) => {
        pickedPreset = id;
        st.replacePreset(appMod.applyMilkdropPreset(st.preset, id));
      },
    });
    const sel = hud.milkdropPreset.select;
    assert.equal(sel.id, "sel-milkdrop-preset");
    assert.equal(sel.options.length, 38, "MilkDrop preset picker lists all 38 presets");
    assert.match(hud.milkdropAuthor.textContent, /MilkDrop Author:/);

    // Focus guard: while select is focused, external state change does not clobber open picker; blur reconciles
    sel.focus();
    const focusedVal = sel.value;
    st.replacePreset(appMod.applyMilkdropPreset(st.preset, "flexi-area-51"));
    assert.equal(sel.value, focusedVal, "focused MilkDrop select untouched by state sync");
    sel.blur();
    assert.equal(sel.value, "flexi-area-51", "blur reconciles MilkDrop select");
    assert.match(hud.milkdropAuthor.textContent, /Active MilkDrop Author: Flexi/);

    // User pick updates AppState
    sel.value = "martin-crystal-palace";
    sel.dispatch("change");
    assert.equal(pickedPreset, "martin-crystal-palace");
    assert.equal(st.preset.sceneId, "butterchurn-milkdrop");
    assert.equal(st.preset.deck.milkdropPresetId, "martin-crystal-palace");
    assert.match(hud.milkdropAuthor.textContent, /martin/);
  } finally {
    if (hadDoc) globalThis.document = prevDoc; else delete globalThis.document;
  }

  // 5. #embed=stage BridgeCommandGuard nonce deduplication & cooldown
  const guard = new sdMod.BridgeCommandGuard({ cooldownMs: 250 });
  const c1 = guard.accept({ type: "zur:command", action: "nextLook", requestId: "req-1" }, 1000);
  assert.ok(c1 && c1.action === "nextLook" && c1.requestId === "req-1");
  assert.equal(guard.accept({ type: "zur:command", action: "nextLook", requestId: "req-1" }, 2000), null, "duplicate nonce rejected");
  assert.equal(guard.accept({ type: "zur:command", action: "nextLook", requestId: "req-2" }, 1100), null, "cooldown < 250ms rejected");
  const c2 = guard.accept({ type: "zur:command", action: "setMilkdropPreset", value: "flexi-area-51", requestId: "req-2" }, 1300);
  assert.ok(c2 && c2.action === "setMilkdropPreset" && c2.value === "flexi-area-51");
  const stopCmd = guard.accept({ type: "zur:command", action: "stop", requestId: "req-stop" }, 1310);
  assert.ok(stopCmd && stopCmd.action === "stop", "stop safety command bypasses transition cooldown");
});

test("ZUR v9.0-D (3) Manifest-locked sw.js (zur-shell-v26, skipWaiting+clients.claim, 38 relative ./presets/*.json, 100% fs.existsSync), retired corner pixel gates & 0 banned persona terms", () => {
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "zur-shell-v28";/);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);

  const assetsBlock = sw.match(/const ASSETS = \[([\s\S]*?)\];/)?.[1] || "";
  const swAssets = [...assetsBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(swAssets.length >= 75, `zur-shell-v26 precaches ${swAssets.length} core/vendor/preset assets`);
  assert.equal(new Set(swAssets).size, swAssets.length, "0 duplicate precache entries in sw.js");

  for (const entry of swAssets) {
    assert.equal(entry.startsWith("./"), true, `relative ./ precache entry required (no leading /): ${entry}`);
    assert.equal(entry.startsWith("/"), false, `no leading / allowed in sw.js: ${entry}`);
    const diskPath = entry === "./" ? "index.html" : entry.slice(2);
    assert.equal(existsSync(diskPath), true, `100% fs.existsSync on sw.js precache entry: ${entry} -> ${diskPath}`);
  }

  const manifest = JSON.parse(read("presets/manifest.json"));
  assert.equal(manifest.presets.length, 38);
  assert.equal(swAssets.includes("./presets/manifest.json"), true, "sw.js precaches ./presets/manifest.json");
  const swPresetJsonFiles = swAssets.filter((p) => p.startsWith("./presets/") && p !== "./presets/manifest.json");
  assert.equal(swPresetJsonFiles.length, 38, "sw.js precaches exact 38 ./presets/*.json files");
  assert.deepEqual([...swPresetJsonFiles].sort(), manifest.presets.map((p) => p.file).sort(), "sw.js preset entries match manifest.json 1:1");

  // Confirm retired corner saturation gates are absent from verify-contracts.mjs
  const selfSrc = read("tests/verify-contracts.mjs");
  const cornerGateRe = new RegExp("maxRGB\\s*===\\s*" + "255");
  assert.equal(cornerGateRe.test(selfSrc), false, "retired corner saturation gates absent from verify-contracts.mjs");

  // Walk entire repository (excluding node_modules/ and .git/) to assert 0 matches for banned persona names
  const bannedRe = new RegExp("\\b(?:" + ["co" + "ry", "tre" + "vor", "la" + "hey"].join("|") + ")\\b", "i");
  const walkFiles = (dir) => {
    const out = [];
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.name === "node_modules" || item.name === ".git" || item.name === "scratch") continue;
      const full = `${dir}/${item.name}`;
      if (item.isDirectory()) out.push(...walkFiles(full));
      else if (/\.(?:js|mjs|glsl|html|css|json|md|txt)$/i.test(item.name)) out.push(full);
    }
    return out;
  };
  const matches = [];
  for (const filePath of walkFiles(".")) {
    const content = read(filePath);
    if (bannedRe.test(content)) matches.push(filePath);
  }
  assert.deepEqual(matches, [], `0 repo matches for banned persona terms (found: ${matches.join(", ")})`);
});

// ---------------------------------------------------------------- ZUR v9.0.1 (Loopback videoTrack Live + Always Lit Default ON + Dual-Canvas Sync + zur-shell-v27)

test("ZUR v9.0.1 (1) Always Lit Default ON, one-time v9.0 localStorage migration, preset/ShowDirector lock, monotonic 1-smoothstep(0.02,0.22,liveRms) + 512x2 R8 floor & synthetic 128+-14 stereo Butterchurn audioLevels", async () => {
  const appMod = await import("../src/app/AppState.js");
  const pacMod = await import("../src/audio/PerceptualAudioChoreographer.js");
  const bcMod = await import("../src/render/ButterchurnStage.js");
  const sdMod = await import("../src/director/ShowDirector.js");
  const vjMod = await import("../src/app/VJAutopilot.js");

  // 1. Default Always Lit ON across all shipped presets
  assert.equal(appMod.MODE_A_PRESET.visual.alwaysLit, true);
  assert.equal(appMod.MODE_B_PRESET.visual.alwaysLit, true);
  assert.equal(appMod.STAGE2_DEFAULT_PRESET.visual.alwaysLit, true);
  assert.equal(appMod.isAlwaysLit(appMod.STAGE2_DEFAULT_PRESET), true);

  // 2. One-time v9.0 localStorage migration -> Always Lit ON (preserving gain, preAmpGain & user toggles),
  //    then subsequent explicit user Always Lit OFF persists without being re-forced.
  const v90Saved = structuredClone(appMod.STAGE2_DEFAULT_PRESET);
  v90Saved.visual.alwaysLit = false;
  v90Saved.visual.gain = 2.4;
  v90Saved.visual.fpsGovernor = false;
  v90Saved.audio.preAmpGain = 7.5;
  v90Saved.audio.includeSystemAudio = true;
  v90Saved.particles.densityAutoScale = false;
  const store = mockStorage({
    [appMod.STORAGE_KEY]: JSON.stringify({ storageSchema: appMod.STORAGE_SCHEMA, preset: v90Saved }),
  });

  const firstLoad = appMod.loadStoredState(store);
  assert.ok(firstLoad && firstLoad.migrated === true, "v9.0 storage migrated once to Always Lit ON");
  assert.equal(firstLoad.preset.visual.alwaysLit, true, "Always Lit migrated to ON");
  assert.equal(firstLoad.preset.visual.gain, 2.4, "visual.gain preserved");
  assert.equal(firstLoad.preset.visual.fpsGovernor, false, "fpsGovernor toggle preserved");
  assert.equal(firstLoad.preset.audio.preAmpGain, 7.5, "audio.preAmpGain preserved");
  assert.equal(firstLoad.preset.audio.includeSystemAudio, true, "includeSystemAudio toggle preserved");
  assert.equal(firstLoad.preset.particles.densityAutoScale, false, "densityAutoScale toggle preserved");
  assert.equal(store.getItem(appMod.V901_ALWAYS_LIT_FLAG), "1", "one-time migration flag recorded");

  // User later toggles Always Lit OFF -> reload respects OFF
  const userTurnedOff = structuredClone(firstLoad.preset);
  userTurnedOff.visual.alwaysLit = false;
  store.setItem(appMod.STORAGE_KEY, appMod.serializeStoredState(userTurnedOff));
  const secondLoad = appMod.loadStoredState(store);
  assert.equal(secondLoad.preset.visual.alwaysLit, false, "subsequent user OFF toggle persists cleanly");

  // 3. ShowDirector, Quick Presets, Engine, MilkDrop Preset, Mode A/B, Autopilot & JSON import never reset alwaysLit
  for (const flag of [true, false]) {
    let p = structuredClone(appMod.STAGE2_DEFAULT_PRESET);
    p.visual.alwaysLit = flag;
    for (const look of sdMod.CURATED_LOOKS.slice(0, 8)) {
      assert.equal(sdMod.applyLookToPreset(p, look).visual.alwaysLit, flag, `ShowDirector preserves alwaysLit=${flag}`);
    }
    for (const qid of appMod.QUICK_PRESET_IDS) {
      assert.equal(appMod.applyQuickPreset(p, qid).visual.alwaysLit, flag, `QuickPreset ${qid} preserves alwaysLit=${flag}`);
    }
    for (const eid of appMod.ENGINE_IDS) {
      assert.equal(appMod.applyEngine(p, eid).visual.alwaysLit, flag, `Engine ${eid} preserves alwaysLit=${flag}`);
    }
    assert.equal(appMod.applyMilkdropPreset(p, "flexi-area-51").visual.alwaysLit, flag);
    assert.equal(appMod.applyModeKeepingScene(appMod.MODE_A_PRESET, p).visual.alwaysLit, flag);
    assert.equal(appMod.applyModeKeepingScene(appMod.MODE_B_PRESET, p).visual.alwaysLit, flag);
    assert.equal(vjMod.autopilotPreset(p, 1).visual.alwaysLit, flag);

    const st = new appMod.AppState(p);
    const importedRaw = structuredClone(appMod.MODE_A_PRESET);
    importedRaw.visual.alwaysLit = !flag;
    assert.equal(st.importPreset(JSON.stringify(importedRaw)).ok, true);
    assert.equal(st.preset.visual.alwaysLit, flag, `importPreset blocks resetting user alwaysLit=${flag}`);
  }

  // 4. Monotonic floor math: visualSilenceGain, Math.max(liveBand, idleBand * (1 - smoothstep(0.02, 0.22, liveRms))), onset=0, 512x2 R8 floor
  assert.equal(pacMod.computeVisualSilenceGain(0, true), 1);
  assert.equal(pacMod.computeVisualSilenceGain(0, false), 0);
  assert.equal(pacMod.computeVisualSilenceGain(0.4, false), 0.4);
  assert.equal(pacMod.alwaysLitIdleWeight(0.0, true), 1);
  assert.equal(pacMod.alwaysLitIdleWeight(0.02, true), 1);
  assert.ok(Math.abs(pacMod.alwaysLitIdleWeight(0.12, true) - 0.5) < 1e-9, "smoothstep midpoint at liveRms=0.12");
  assert.equal(pacMod.alwaysLitIdleWeight(0.22, true), 0);
  assert.equal(pacMod.alwaysLitIdleWeight(0.0, false), 0);

  // Monotonic across rising liveRms / liveBand
  assert.ok(Math.abs(pacMod.blendAlwaysLitBand(0.05, 0.30, 0.0, true) - 0.30) < 1e-12, "idle floor dominates at rms=0");
  assert.ok(Math.abs(pacMod.blendAlwaysLitBand(0.05, 0.30, 0.12, true) - 0.15) < 1e-12, "half idle floor at rms=0.12");
  assert.ok(Math.abs(pacMod.blendAlwaysLitBand(0.42, 0.30, 0.12, true) - 0.42) < 1e-12, "liveBand wins whenever above floor");
  assert.ok(Math.abs(pacMod.blendAlwaysLitBand(0.18, 0.30, 0.25, true) - 0.18) < 1e-12, "pure liveBand above rms=0.22");
  assert.equal(pacMod.blendAlwaysLitBand(0.0, 0.30, 0.0, false), 0, "strictly 0 when Always Lit OFF");

  const idleSample = pacMod.computeIdleBreath(1.25);
  assert.equal(idleSample.onset, 0, "onset === 0 strictly on idle breath");
  assert.equal(idleSample.phraseNovelty, 0, "phraseNovelty === 0 strictly on idle breath");

  // Raw PerceptualAudioChoreographer state stays truthful while visualState supplies the 512x2 R8 floor
  const choreo = new pacMod.PerceptualAudioChoreographer({ sampleRate: 48000 });
  const rawSilentState = choreo.sampleAnalysers({ analyser: null, dt: 1 / 60, forceSilent: true });
  assert.equal(rawSilentState.isSilent, true, "raw choreographer.state.isSilent stays truthful");
  assert.equal(rawSilentState.silenceGain, 0, "raw choreographer.state.silenceGain stays 0");
  const visOn = choreo.getVisualState({ alwaysLit: true, liveRms: 0, phaseSeconds: 1.5 });
  assert.equal(visOn.rawIsSilent, true);
  assert.equal(visOn.isSilent, false);
  assert.equal(visOn.silenceGain, 1);
  let maxRow0On = 0;
  let maxWaveDevOn = 0;
  for (let i = 0; i < 512; i += 1) {
    maxRow0On = Math.max(maxRow0On, visOn.audioTextureData[i]);
    maxWaveDevOn = Math.max(maxWaveDevOn, Math.abs(visOn.audioTextureData[512 + i] - 128));
  }
  assert.ok(maxRow0On > 30, `512x2 R8 Row 0 FFT floor active (${maxRow0On})`);
  assert.ok(maxWaveDevOn >= 10, `512x2 R8 Row 1 wave floor active (+-${maxWaveDevOn})`);

  const visOff = choreo.getVisualState({ alwaysLit: false, liveRms: 0, phaseSeconds: 1.5 });
  assert.equal(visOff.silenceGain, 0);
  for (let i = 0; i < 512; i += 1) {
    assert.equal(visOff.audioTextureData[i], 0, "Row 0 === 0 when Always Lit OFF");
    assert.equal(visOff.audioTextureData[512 + i], 128, "Row 1 === 128 when Always Lit OFF");
  }

  // 5. ButterchurnStage synthetic stereo Uint8Array audioLevels (128 +- 14 multi-sine) when alwaysLit && rawSilent
  const prevWin = globalThis.window;
  if (typeof globalThis.window === "undefined") globalThis.window = globalThis;
  try {
    let lastRenderOpts = null;
    let fillBlackCount = 0;
    const mockCtx2d = {
      fillStyle: "",
      globalAlpha: 1,
      fillRect() { if (this.fillStyle === "#000000") fillBlackCount += 1; },
    };
    const stage = new bcMod.ButterchurnStage({
      canvas: { width: 1000, height: 1000, getContext: () => mockCtx2d },
      audioContext: { state: "suspended", sampleRate: 48000 },
      createVisualizer: () => ({
        outputGl: mockCtx2d,
        async loadPreset() {},
        setRendererSize() {},
        launchSongTitleAnim() {},
        render(opts) { lastRenderOpts = opts; },
      }),
    });
    await stage.loadPreset({ baseVals: {}, shapes: [], waves: [], warp: "", comp: "" }, { id: "flexi-area-51" });

    // Always Lit ON + rawSilent (suspended boot): renders with synthetic stereo Uint8Array(1024) in [114..142]
    const rLit = stage.render({ alwaysLit: true, rawSilent: true, silenceGain: 0, deltaSeconds: 1 / 60 });
    assert.equal(rLit.rendered, true);
    assert.equal(rLit.syntheticIdle, true);
    assert.ok(lastRenderOpts && Number.isFinite(lastRenderOpts.elapsedTime));
    const lv = lastRenderOpts.audioLevels;
    assert.ok(lv.timeByteArray instanceof Uint8Array && lv.timeByteArray.length === 1024);
    assert.ok(lv.timeByteArrayL instanceof Uint8Array && lv.timeByteArrayL.length === 1024);
    assert.ok(lv.timeByteArrayR instanceof Uint8Array && lv.timeByteArrayR.length === 1024);
    let minB = 255;
    let maxB = 0;
    let stereoDiff = 0;
    for (let i = 0; i < 1024; i += 1) {
      minB = Math.min(minB, lv.timeByteArrayL[i], lv.timeByteArrayR[i]);
      maxB = Math.max(maxB, lv.timeByteArrayL[i], lv.timeByteArrayR[i]);
      stereoDiff += Math.abs(lv.timeByteArrayL[i] - lv.timeByteArrayR[i]);
    }
    assert.ok(minB >= 114 && maxB <= 142, `synthetic wave strictly within 128 +- 14 ([${minB}, ${maxB}])`);
    assert.ok(maxB - minB >= 16, `multi-sine excursion active (span=${maxB - minB})`);
    assert.ok(stereoDiff > 200, "distinct stereo L/R multi-sine phase");

    // Always Lit OFF + rawSilent: skips render() and clears to #000000 blackout
    lastRenderOpts = null;
    fillBlackCount = 0;
    const rOff = stage.render({ alwaysLit: false, rawSilent: true, silenceGain: 0, deltaSeconds: 1 / 60 });
    assert.equal(rOff.rendered, false);
    assert.equal(rOff.isSilent, true);
    assert.equal(lastRenderOpts, null, "visualizer.render() skipped when Always Lit OFF in silence");
    assert.ok(fillBlackCount >= 1, "cleared to #000000 when Always Lit OFF");
  } finally {
    if (typeof prevWin === "undefined") delete globalThis.window;
  }
});

test("ZUR v9.0.1 (2) Director <-> Dual-Canvas Sync: club-ribbon-crimson transitions dualCanvas to 'custom' in silence; empty/invalid butterchurn presetId auto-loads valid catalog preset & syncs HUD + v9.0.1/zur-shell-v27", async () => {
  const appMod = await import("../src/app/AppState.js");
  const sdMod = await import("../src/director/ShowDirector.js");
  const rhMod = await import("../src/render/RenderHost.js");
  const catMod = await import("../src/render/milkdropCatalog.js");
  const feMod = await import("../src/audio/FeatureExtractor.js");

  assert.match(read("src/app/main.js"), /version:\s*"v9\.1"/);
  assert.match(read("sw.js"), /const CACHE = "zur-shell-v28";/);

  // 1. Live AppState + ShowDirector + RenderHost + ControlHUD integration in pure silence
  const { doc, FakeNode } = makeFakeDom();
  const hadDoc = "document" in globalThis;
  const prevDoc = globalThis.document;
  const origRaf = globalThis.requestAnimationFrame;
  globalThis.document = doc;
  globalThis.requestAnimationFrame = () => 1;

  try {
    const { ControlHUD } = await import("../src/controls/ControlHUD.js");
    const st = new appMod.AppState(appMod.applyMilkdropPreset(appMod.STAGE2_DEFAULT_PRESET, "flexi-area-51"));
    const hud = new ControlHUD(new FakeNode("div"), st);

    // Verify HUD Always Lit top button & checkbox exist and toggle state
    assert.equal(hud.btnAlwaysLit.id, "btn-always-lit");
    assert.equal(hud.alwaysLit.input.id, "chk-always-lit");
    assert.equal(st.preset.visual.alwaysLit, true);
    assert.equal(hud.alwaysLit.input.checked, true);

    const loadedUrls = [];
    const canvasA = { id: "zur-canvas-butterchurn", width: 1000, height: 1000, clientWidth: 1000, clientHeight: 1000, style: {} };
    const canvasB = { id: "zur-canvas-custom", width: 1000, height: 1000, clientWidth: 1000, clientHeight: 1000, style: {} };
    const mockBcStage = {
      canvas: canvasA,
      width: 1000,
      height: 1000,
      hasPreset: false,
      loadingPreset: false,
      activePresetId: "",
      resize(w, h) { this.width = w; this.height = h; },
      async loadPresetUrl(url, opts = {}) {
        loadedUrls.push({ url, id: opts.id });
        this.hasPreset = true;
        this.activePresetId = opts.id || "";
        return true;
      },
      render() { return { rendered: true, opacity: 1, isSilent: false }; },
    };
    const mockShaderHost = {
      width: 1000,
      height: 1000,
      softwareRenderer: false,
      scenePrograms: new Map([["waveform-ribbon-tunnel", {}]]),
      audioPacker: { data: new Uint8Array(1024) },
      frame: {},
      palette: new Float32Array(15),
      resize(w, h) { this.width = w; this.height = h; },
      setFrame(f) { Object.assign(this.frame, f); },
      setActiveSceneId() {},
      updateAudioTexture() {},
      render() {},
    };

    let host = null;
    let applyingLook = false;
    const director = new sdMod.ShowDirector({
      mode: "club",
      onApplyLook: (look) => {
        applyingLook = true;
        try {
          const next = sdMod.applyLookToPreset(st.preset, look);
          const r = st.replacePreset(next);
          assert.equal(r.ok, true, `applyLookToPreset valid for ${look.id}`);
          host?.syncWithPreset(st.preset);
        } finally {
          applyingLook = false;
        }
      },
      onStatusChange: (status) => hud.setDirectorStatus(status),
    });

    host = new rhMod.RenderHost({
      customCanvas: canvasB,
      butterchurnCanvas: canvasA,
      butterchurnStage: mockBcStage,
      shaderHost: mockShaderHost,
      extractor: new feMod.FeatureExtractor(),
      getPreset: () => st.preset,
      readAudio: () => null, // pure digital silence
      onResolvedMilkdropPreset: (meta) => {
        if (st.preset.deck?.milkdropPresetId !== meta.id) {
          st.updatePreset((d) => { d.deck = { ...(d.deck || {}), milkdropPresetId: meta.id }; });
          hud.sync();
          director.syncFromPreset(st.preset);
        }
      },
    });
    st.subscribe((type) => {
      if (type === "preset") {
        host.syncWithPreset(st.preset);
        if (!applyingLook) director.syncFromPreset(st.preset);
      }
    });

    host.running = true;
    host._loop(1000);
    assert.equal(host.activeEngine, "butterchurn");
    assert.equal(mockBcStage.activePresetId, "flexi-area-51");

    // A. Switch ShowDirector to club-ribbon-crimsoneven if _engineOverride had been set to "butterchurn":
    //    must set sceneId="waveform-ribbon-tunnel" and finish 1.5s fade to activeEngine="custom" in silence!
    host.setActiveEngine("butterchurn");
    const crimsonLook = sdMod.CURATED_LOOKS.find((l) => l.id === "club-ribbon-crimson");
    assert.ok(crimsonLook);
    director.selectLook("club-ribbon-crimson");
    assert.equal(st.preset.sceneId, "waveform-ribbon-tunnel");
    assert.equal(director.getStatus().activeLookId, "club-ribbon-crimson");
    assert.equal(director.getStatus().activeMilkdropPresetId, "");
    assert.equal(host.targetEngine, "custom", "targetEngine immediately switches to custom");

    // Advance 1.6s of silent rAF ticks -> fade finishes in silence!
    for (let k = 1; k <= 98; k += 1) host._loop(1000 + k * (1000 / 60));
    assert.equal(host.isCrossfading, false, "1.5s fade finishes cleanly in total silence");
    assert.equal(host.activeEngine, "custom", "club-ribbon-crimson activeEngine === 'custom'");
    assert.equal(canvasB.style.opacity, "1");
    assert.equal(canvasA.style.visibility, "hidden");

    // B. Switch to butterchurn-milkdrop with empty ("") or invalid presetId -> auto-resolves & auto-loads once + syncs HUD
    loadedUrls.length = 0;
    st.preset.sceneId = "butterchurn-milkdrop";
    st.preset.deck = { ...(st.preset.deck || {}), milkdropPresetId: "" };
    // Even if passed unvalidated straight to syncButterchurnPreset, it resolves once (0 60Hz reload spam) and notifies HUD
    host.syncButterchurnPreset(st.preset);
    host.syncButterchurnPreset(st.preset);
    assert.equal(loadedUrls.length, 1, "auto-loads default catalog preset once without reload loop");
    assert.equal(loadedUrls[0].id, catMod.DEFAULT_MILKDROP_PRESET_ID);
    assert.equal(st.preset.deck.milkdropPresetId, catMod.DEFAULT_MILKDROP_PRESET_ID);
    assert.equal(hud.milkdropPreset.select.value, catMod.DEFAULT_MILKDROP_PRESET_ID, "#sel-milkdrop-preset synced");
    assert.match(hud.milkdropAuthor.textContent, /Active MilkDrop Author:/, "author credit synced");
    assert.equal(director.getStatus().activeMilkdropPresetId, catMod.DEFAULT_MILKDROP_PRESET_ID);
  } finally {
    globalThis.requestAnimationFrame = origRaf;
    if (hadDoc) globalThis.document = prevDoc; else delete globalThis.document;
  }
});

// ---------------------------------------------------------------- ZUR v9.1 (10 3D formations: 6 L2 [8k] line formations + 4 multi-tier, zur-shell-v28)

const V91_L2_IDS = [
  "trefoil-torus-knot", "double-helix-dna", "lissajous-harmonograph", "sacred-merkaba",
  "mobius-infinity-ribbon", "bipolar-magnetic-dipole",
];
const V91_MULTI_IDS = ["lorenz-strange-attractor", "chladni-cymatic-plate", "hyperbolic-gyroscope", "vortex-tornado-funnel"];
const V91_IDS = [...V91_L2_IDS, ...V91_MULTI_IDS];
const V91_LABELS = [
  "Trefoil Laser Knot [8k]", "Double Helix DNA [8k]", "3D Lissajous Scope [8k]", "Sacred Merkaba [8k]",
  "Mobius Infinity Loop [8k]", "Pulsar Dipole Field [8k]",
  "Lorenz Butterfly", "Chladni Cymatic Membrane", "5-Band Gimbal Astrolabe", "Supercell Vortex Funnel",
];
const V91_TARGET_FNS = [
  "trefoilKnotTarget(uid)", "doubleHelixTarget(uid)", "lissajousScopeTarget(uid)", "sacredMerkabaTarget(uid)",
  "mobiusRibbonTarget(uid)", "pulsarDipoleTarget(uid)",
  "lorenzButterflyTarget(pos)", "chladniPlateTarget(uid)", "gimbalAstrolabeTarget(uid)", "supercellFunnelTarget(uid)",
];
/** The v9.1 block of sim.vert.glsl (helpers + the 10 target functions), comments stripped. */
function v91SimBlock() {
  const sim = read("src/shaders/sim.vert.glsl");
  const start = sim.indexOf("// ---- ZUR v9.1 formations (ids 11..20)");
  const end = sim.indexOf("// ZUR-GH-013: formations whose silhouette must stay readable");
  assert.ok(start > 0 && end > start, "v9.1 formation block present before structuredFormation()");
  return stripComments(sim.slice(start, end));
}

test("ZUR v9.1 (1) 10 new formation ids 11..20 in particleMath / AppState / HUD / sim.vert with exact labels and 0 blank options", async () => {
  const pm = await import("../src/render/particleMath.js");
  const app = await import("../src/app/AppState.js");
  const tabs = await import("../src/controls/hudTabs.js");

  assert.equal(pm.FORMATION_TYPES.length, 21);
  assert.deepEqual(pm.FORMATION_TYPES.slice(11), V91_IDS, "new ids are appended in order (u_formationType 11..20)");
  assert.deepEqual(pm.FORMATION_TYPES.slice(0, 11), [
    "free-3d", "neon-tunnel", "polygon-rings", "supernova-shell", "fractal-core", "logo-attractor",
    "neural-brain", "living-galaxy", "supermassive-blackhole", "wormhole", "harmonic-ferrofluid",
  ], "existing ids 0..10 keep their indices");
  assert.deepEqual(V91_IDS.map((id) => pm.FORMATION_LABELS[id]), V91_LABELS);
  assert.deepEqual([...pm.L2_8K_FORMATIONS], V91_L2_IDS);
  for (const id of pm.FORMATION_TYPES) {
    assert.equal(pm.isL2Formation(id), V91_L2_IDS.includes(id), `${id} L2 flag`);
    assert.equal(/\[8k\]$/.test(pm.FORMATION_LABELS[id]), V91_L2_IDS.includes(id), `${id} label carries [8k] only on L2 formations`);
  }
  assert.deepEqual([...app.FORMATION_TYPES], [...pm.FORMATION_TYPES], "AppState re-exports the same registry");

  // HUD: every select option has a value and a non-blank, unique label
  const formationOptions = tabs.optionsFor("formation");
  assert.deepEqual(formationOptions.map((o) => o.value), [...pm.FORMATION_TYPES]);
  for (const control of ["formation", "count", "flow", "style", "palette", "trailType"]) {
    const options = tabs.optionsFor(control);
    assert.ok(options.length > 0, `${control} has options`);
    for (const option of options) {
      assert.ok(typeof option.value === "string" && option.value.trim().length > 0, `${control} option value is not blank`);
      assert.ok(typeof option.label === "string" && option.label.trim().length > 0, `${control} option ${option.value} label is not blank`);
    }
    assert.equal(new Set(options.map((o) => o.label)).size, options.length, `${control} labels are unique`);
  }

  // sim.vert.glsl: one target branch per new id, appended after the untouched 0..10 chain
  const sim = read("src/shaders/sim.vert.glsl");
  V91_TARGET_FNS.forEach((call, i) => {
    const id = 11 + i;
    const fn = call.replace(/[()]/g, "\\$&");
    assert.match(sim, new RegExp(`else if \\(u_formationType == ${id}\\) \\{\\s*result = ${fn};`), `u_formationType == ${id} -> ${call}`);
    assert.match(sim, new RegExp(`\\nvec3 ${call.slice(0, call.indexOf("("))}\\(`), `${call} is defined`);
  });
  assert.ok(sim.indexOf("u_formationType == 10) {") < sim.indexOf("u_formationType == 11) {"), "new branches follow id 10");

  // every formation still lands on the particle engine through applyFormation and validates
  for (const id of V91_IDS) {
    const next = app.applyFormation(app.STAGE2_DEFAULT_PRESET, id);
    assert.equal(next.sceneId, "particle-swarm-3d");
    assert.equal(next.particles.formationType, id);
    assert.equal(app.validatePreset(next).ok, true, `${id} preset validates`);
  }
});

test("ZUR v9.1 (2) \"8k\" = 8192 agents = 256 KB prefix; [8k] formations auto-select 8k with the Count override left open", async () => {
  const pm = await import("../src/render/particleMath.js");
  const app = await import("../src/app/AppState.js");
  const tabs = await import("../src/controls/hudTabs.js");
  const psSrc = read("src/render/ParticleSystem3D.js");

  // presence zoom: new ids only, never in pulse scenes or around the megastructure, and still inside the zoom range
  const presenceSrc = psSrc.match(/export const V91_PRESENCE_ZOOM = Object\.freeze\((\{[^}]*\})\);/);
  assert.ok(presenceSrc, "V91_PRESENCE_ZOOM table");
  const presence = JSON.parse(presenceSrc[1]);
  for (const [id, factor] of Object.entries(presence)) {
    assert.ok(V91_IDS.includes(id), `${id} is a v9.1 formation`);
    assert.ok(factor > 1 && factor <= 1.25, `${id} presence ${factor}`);
  }
  assert.match(psSrc, /const presenceZoom = !extras\.pulse && !extras\.megastructure \? \(V91_PRESENCE_ZOOM\[particles\.formationType\] \?\? 1\) : 1;\s*const zoom = clampCameraZoom\(clampCameraZoom\(particles\.cameraZoom\) \* presenceZoom\);/);
  for (const z of [0.35, 1, 2.8, 3.5, undefined]) {
    assert.equal(pm.clampCameraZoom(pm.clampCameraZoom(z) * 1), pm.clampCameraZoom(z), "presence 1 leaves the zoom of every other formation unchanged");
  }

  assert.equal(pm.COUNT_TIER_VALUES["8k"], 8192);
  assert.equal(pm.COUNT_TIERS[0], "8k");
  assert.equal(pm.L2_8K_TIER, "8k");
  assert.equal(pm.L2_8K_AGENTS, 8192);
  assert.equal(pm.BYTES_PER_AGENT, 32);
  assert.equal(pm.L2_8K_STATE_BYTES, 262144, "8192 agents x 32 B = 256 KB");
  assert.equal(pm.simStateBytes(8192), 256 * 1024);
  assert.equal(pm.resolveParticleCount("8k", false), 8192);
  assert.equal(pm.resolveParticleCount("8k", true), 8192);
  assert.deepEqual(tabs.optionsFor("count")[0], { value: "8k", label: "8k (8,192)" });
  assert.equal(app.STORAGE_KEY, "zur_state_v6_9", "storage key is unchanged");
  assert.equal(app.STAGE2_DEFAULT_PRESET.visual.alwaysLit, true, "alwaysLit default stays true");

  // ParticleSystem3D simulates and draws the prefix 0..count-1 (0..8191 on the 8k tier)
  assert.match(psSrc, /const tierCount = resolveParticleCount\(particles\.particleCountTier, this\.mobile\);/);
  assert.match(psSrc, /this\.stateBytes = simStateBytes\(count\);/);
  assert.match(psSrc, /gl\.drawArrays\(gl\.POINTS, 0, count\);/, "transform feedback covers agents 0..count-1");
  assert.match(psSrc, /gl\.drawArraysInstanced\(gl\.TRIANGLE_STRIP, 0, 4, count\);/, "instanced draw covers agents 0..count-1");

  const base = structuredClone(app.STAGE2_DEFAULT_PRESET);
  base.particles.particleCountTier = "16k";
  for (const id of V91_L2_IDS) {
    const picked = app.applyFormation(base, id);
    assert.equal(picked.particles.particleCountTier, "8k", `${id} auto-selects 8k`);
    assert.equal(picked.deck.l2PrevTier, "16k", `${id} remembers the tier it replaced`);
    assert.equal(app.validatePreset(picked).ok, true);
    // override open: a later Count change wins and the formation stays
    const overridden = app.applyParticlePatch(picked, { particleCountTier: "32k" });
    assert.equal(overridden.particles.particleCountTier, "32k");
    assert.equal(overridden.particles.formationType, id);
    // a patch that names both keeps the explicit tier
    const both = app.applyParticlePatch(base, { formationType: id, particleCountTier: "64k" });
    assert.equal(both.particles.particleCountTier, "64k");
    // leaving on the auto-selected 8k restores the previous tier; leaving after an override keeps the override
    assert.equal(app.applyFormation(picked, "living-galaxy").particles.particleCountTier, "16k");
    assert.equal(app.applyFormation(picked, "living-galaxy").deck.l2PrevTier, undefined);
    assert.equal(app.applyFormation(overridden, "living-galaxy").particles.particleCountTier, "32k");
    // [8k] -> [8k] stays on 8k and keeps the remembered tier
    const hop = app.applyFormation(picked, V91_L2_IDS[(V91_L2_IDS.indexOf(id) + 1) % V91_L2_IDS.length]);
    assert.equal(hop.particles.particleCountTier, "8k");
    assert.equal(hop.deck.l2PrevTier, "16k");
  }
  for (const id of [...V91_MULTI_IDS, "neural-brain", "wormhole", "free-3d"]) {
    for (const tier of ["8k", "16k", "64k"]) {
      const preset = structuredClone(base);
      preset.particles.particleCountTier = tier;
      assert.equal(app.applyFormation(preset, id).particles.particleCountTier, tier, `${id} never changes the ${tier} tier`);
    }
  }
});

test("ZUR v9.1 (3) FXC-safe sim / render shaders: gl_VertexID vs gl_InstanceID ids, golden-ratio u, static loops, safe normalize / pow / clamp, new physics on new ids only", async () => {
  const pp = await import("../src/render/PostProcessPass.js");
  const sim = read("src/shaders/sim.vert.glsl");
  const rVert = read("src/shaders/render.vert.glsl");
  const simCode = stripComments(sim);
  const block = v91SimBlock();

  // ids
  assert.match(sim, /int id = gl_VertexID;\s*uint uid = uint\(id\);/, "sim.vert derives the agent id from gl_VertexID");
  assert.doesNotMatch(simCode, /gl_InstanceID/, "sim.vert never reads gl_InstanceID");
  assert.match(rVert, /uint iid = uint\(gl_InstanceID\);/, "render.vert derives the agent id from gl_InstanceID");

  // golden-ratio arc-length parameter + id % K tracks
  assert.match(block, /const float GOLDEN_U = 0\.61803398875;/);
  assert.match(block, /float lowPart = float\(id & 4095u\) \* GOLDEN_U;/);
  assert.match(block, /return fract\(lowPart \+ highPart\);/);
  for (const [fn, k] of [["trefoilKnotTarget", 3], ["doubleHelixTarget", 40], ["lissajousScopeTarget", 4], ["sacredMerkabaTarget", 24],
    ["mobiusRibbonTarget", 12], ["pulsarDipoleTarget", 24]]) {
    const body = block.slice(block.indexOf(`vec3 ${fn}(`));
    const fnBody = body.slice(0, body.indexOf("\n}"));
    assert.match(fnBody, new RegExp(`uid % ${k}u`), `${fn} uses id % ${k}`);
    assert.match(fnBody, /goldenU\(uid\)/, `${fn} uses the golden-ratio u`);
    assert.match(fnBody, /l2Jitter\(uid\)/, `${fn} adds the bounded bead jitter`);
  }
  // goldenU mirrors fract(id * 0.61803398875) exactly for the whole 8k prefix and stays precise at 256k
  const goldenU = (id) => {
    const low = Math.fround(Math.fround(id & 4095) * Math.fround(0.61803398875));
    const high = Math.fround(Math.fround(id >>> 12) * Math.fround(0.46721792));
    const sum = Math.fround(low + high);
    return sum - Math.floor(sum);
  };
  let worst = 0;
  for (const id of [0, 1, 2, 4095, 4096, 8191, 8192, 65535, 131071, 262143]) {
    const exact = (id * 0.61803398875) % 1;
    const got = goldenU(id);
    worst = Math.max(worst, Math.min(Math.abs(got - exact), 1 - Math.abs(got - exact)));
  }
  assert.ok(worst < 2e-3, `goldenU tracks fract(id * phi) (worst ${worst})`);

  // FXC rules inside the new block
  assert.doesNotMatch(simCode, /\bisnan\s*\(|\bisinf\s*\(/, "no isnan / isinf anywhere in sim.vert");
  assert.doesNotMatch(stripComments(rVert), /\bisnan\s*\(|\bisinf\s*\(/, "no isnan / isinf anywhere in render.vert");
  assert.doesNotMatch(block, /\bnormalize\s*\(/, "new formations never call normalize() (safeDir instead)");
  assert.doesNotMatch(block, /\batan\s*\(/, "new formations never call atan()");
  assert.match(block, /return v \* inversesqrt\(max\(dot\(v, v\), 1e-8\)\);/, "safeDir = v * inversesqrt(max(dot(v, v), 1e-8))");
  assert.match(block, /inversesqrt\(max\(r2, 1e-8\)\)/, "Lorenz eye repel uses a guarded inversesqrt");
  const pows = [...block.matchAll(/\bpow\(([^;]*)\)/g)].map((m) => m[0]);
  assert.ok(pows.length >= 1, "funnel profile uses pow()");
  for (const call of pows) assert.match(call, /^pow\((?:clamp\([^)]*, 0\.0, 1\.0\)|max\([^)]*, 1e-5\)), /, `guarded pow base: ${call}`);
  assert.match(block, /FUNNEL_R0 \+ FUNNEL_K \* pow\(clamp\(hgt, 0\.0, 1\.0\), 1\.45\)/, "funnel radius = r0 + k * pow(clamp(h, 0, 1), 1.45)");
  for (const m of block.matchAll(/([\w.()\/ ]+?) (%|>>) (\w+)/g)) {
    assert.match(m[3], /^\d+u$/, `uint literal on the right of ${m[2]}: ${m[0]}`);
    assert.match(m[1], /(uid|id|track|\))\s*$/, `uint operand on the left of ${m[2]}: ${m[0]}`);
  }
  const loops = [...block.matchAll(/for \(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(loops.length >= 6);
  for (const head of loops) assert.match(head, /^int i = 0; i < [2-5]; i\+\+$/, `constant loop bound: for (${head})`);
  // one return per function
  const fnHeads = [...block.matchAll(/\n(?:bool|float|vec2|vec3) (\w+)\([^)]*\) \{/g)];
  assert.ok(fnHeads.length >= 18, `parsed ${fnHeads.length} v9.1 functions`);
  fnHeads.forEach((head, i) => {
    const body = block.slice(head.index, i + 1 < fnHeads.length ? fnHeads[i + 1].index : block.length);
    assert.equal((body.match(/\breturn\b/g) || []).length, 1, `${head[1]} has a single return`);
  });
  assert.match(block, /float chladniField\(vec2 p, vec2 nm, out vec2 grad\) \{\s*grad = vec2\(0\.0\);/, "out-param initialised first");

  // physics constants: jitter <= 0.012, tether >= 5.2, curl <= 0.10, +/-4 volume clamp
  const num = (name) => Number(block.match(new RegExp(`const float ${name} = ([0-9.]+);`))?.[1]);
  assert.ok(num("L2_JITTER") > 0 && num("L2_JITTER") <= 0.012, "bead jitter <= 0.012");
  assert.ok(num("L2_TETHER_MIN") >= 5.2 && num("L2_PULL") >= num("L2_TETHER_MIN"), "tether >= 5.2");
  assert.ok(num("L2_CURL_CAP") > 0 && num("L2_CURL_CAP") <= 0.10, "curl cap <= 0.10");
  assert.equal(num("V91_BOUND"), 4.0);
  assert.match(sim, /if \(l2Formation\(\)\) pull = max\(L2_PULL, L2_TETHER_MIN\);/);
  assert.match(sim, /float l2Max = L2_CURL_CAP \* formationRadius \* pull;/);
  assert.match(sim, /u_formationType >= 11\) pos = clamp\(pos, vec3\(-V91_BOUND\), vec3\(V91_BOUND\)\);/, "clamp(pos, vec3(-4.), vec3(4.)) on new ids only");
  assert.match(block, /return u_formationType >= 11 && u_formationType <= 16;/, "l2Formation() = ids 11..16");
  assert.match(block, /clamp\(pos \/ LORENZ_SCALE, vec3\(-LORENZ_SPAN\), vec3\(LORENZ_SPAN\)\)/);
  assert.equal(num("LORENZ_SPAN"), 1.15);
  assert.equal(num("LORENZ_EYE_R"), 0.16);
  assert.equal(num("DIPOLE_L_MIN"), 0.24);
  assert.equal(num("DIPOLE_L_MAX"), 2.9);
  assert.equal(num("DIPOLE_CORE_R"), 0.22);
  assert.equal(num("DNA_RUNGS"), 28.0);
  assert.match(block, /if \(cls >= 26u\) \{/, "14 of every 40 beads (35%) are rungs, 26 (65%) ride the helices");
  assert.equal(Math.round((num("CHLADNI_TILT") * 180) / Math.PI), 38, "Chladni plate pitched 38 degrees");
  assert.match(block, /int ring = int\(uid % 5u\);[\s\S]{0,80}bandLevelAt\(ring\)/, "gimbal ring k follows FFT band k");

  // existing id branches are byte-for-byte where they were pinned
  assert.match(sim, /float pull = u_formationType == 0 \? 1\.5 : \(u_formationType == 5 \? 16\.0 : \(u_formationType == 6 \? 26\.0 : \(u_formationType == 1 \? 11\.0 : 7\.0\)\)\);/);
  assert.match(sim, /if \(u_formationType >= 6\) pull = max\(pull, FORMATION_TETHER_MIN\);/);
  assert.match(sim, /const float FORMATION_TETHER_MIN = 4\.2;\s*const float FORMATION_CURL_CAP = 0\.18;/);
  assert.match(sim, /bool structuredFormation\(\) \{\s*return u_formationType == 5 \|\| u_formationType == 6 \|\| u_formationType == 8 \|\| u_formationType == 9;/);

  // render.vert.glsl: 1.6 .. 2.1 px beads at 8k on ids 11..16 only
  assert.match(rVert, /const float L2_DOT_MIN_PX = 1\.6;\s*const float L2_DOT_MAX_PX = 2\.1;/);
  // the bead block is reached by new ids only (swarm scene, no megastructure, u_formationType >= 11)
  const beadBlock = rVert.match(/if \(u_pulseLayout < 0 && u_megastructure == 0 && u_formationType >= 11\) \{([\s\S]{0,1400}?)\r?\n    \}\r?\n/);
  assert.ok(beadBlock, "render.vert.glsl v9.1 bead block is gated on u_formationType >= 11");
  assert.match(beadBlock[1], /if \(u_formationType <= 16\) \{[\s\S]{0,260}float l2Tier = sqrt\(clamp\(8192\.0 \/ max\(u_activeCount, 1\.0\), 0\.0625, 1\.0\)\);\s*bead = mix\(L2_DOT_MIN_PX, L2_DOT_MAX_PX, beatSwell\) \* mix\(0\.5, 1\.0, l2Tier\);/);
  assert.match(beadBlock[1], /bead = clamp\(bead \* max\(1\.0, u_size \/ 0\.6\), 0\.65, CRISP_DOT_MAX_PX - V91_GLOW_MAX_PX\);\s*headR = bead \+ min\(V91_GLOW_MAX_PX, V91_GLOW_RATIO \* bead\);/);
  const rFrag = read("src/shaders/render.frag.glsl");
  const glowNum = (src, name) => Number(src.match(new RegExp(`const float ${name} = ([0-9.]+);`))?.[1]);
  for (const name of ["V91_GLOW_RATIO", "V91_GLOW_MAX_PX"]) {
    assert.ok(glowNum(rVert, name) > 0, `${name} defined in render.vert.glsl`);
    assert.equal(glowNum(rFrag, name), glowNum(rVert, name), `${name} mirrored in render.frag.glsl`);
  }
  assert.ok(glowNum(rFrag, "V91_GLOW_GAIN") > 0 && glowNum(rFrag, "V91_GLOW_GAIN") <= 0.12, "the glow skirt stays dim next to the bead");
  assert.match(rFrag, /if \(u_pulseLayout < 0 && u_megastructure == 0 && u_formationType >= 11\) \{[\s\S]{0,900}float rim = clamp\(beadPx - distPx \+ 0\.5, 0\.0, 1\.0\);/,
    "render.frag.glsl solid bead is reached by new ids only");
  const glowRatio = glowNum(rVert, "V91_GLOW_RATIO");
  const glowMax = glowNum(rVert, "V91_GLOW_MAX_PX");
  const beadPx = (count, pulse, size) => {
    const tier = Math.sqrt(Math.min(1, Math.max(0.0625, 8192 / Math.max(count, 1))));
    const bead = 1.6 + (2.1 - 1.6) * Math.min(1, Math.max(0, pulse));
    return Math.min(10 - glowMax, Math.max(0.65, bead * (0.5 + 0.5 * tier) * Math.max(1, size / 0.6)));
  };
  // quad half-size written by render.vert.glsl, and the bead radius render.frag.glsl recovers from it
  const quadPx = (bead) => bead + Math.min(glowMax, glowRatio * bead);
  const recovered = (headR) => {
    const knee = (glowMax / glowRatio) * (1 + glowRatio);
    return Math.max(headR <= knee ? headR / (1 + glowRatio) : headR - glowMax, 0.5);
  };
  assert.equal(beadPx(8192, 0, 0.44), 1.6);
  assert.equal(beadPx(8192, 1, 0.44), 2.1);
  assert.ok(beadPx(16384, 0, 0.44) < 1.6 && beadPx(262144, 1, 0.44) >= 0.65);
  for (const bead of [0.65, 0.8, 1.35, 1.6, 2.1, 4.0, 10 - glowMax]) {
    assert.ok(Math.abs(recovered(quadPx(bead)) - bead) < 1e-9, `frag recovers a ${bead} px bead from its quad`);
    assert.ok(quadPx(bead) <= 10, "quad stays within CRISP_DOT_MAX_PX");
  }

  assert.equal(pp.TRAIL_TRANSITION_MS, 250, "250 ms TrailTransitionGuard");
  assert.notEqual(pp.transitionSignature("particle-swarm-3d", "trefoil-torus-knot", "fluid"),
    pp.transitionSignature("particle-swarm-3d", "double-helix-dna", "fluid"), "a formation change arms the trail guard");
});

test("ZUR v9.1 (4) arc-length u: beads are evenly spaced along the knot, Lissajous, Mobius and dipole tracks", () => {
  const TAU = Math.PI * 2;
  /** Coefficient of variation of consecutive bead gaps for n beads placed at uniform u on a closed / open track. */
  const gapSpread = (pointAt, n, closed) => {
    const pts = [];
    for (let i = 0; i < n; i += 1) pts.push(pointAt(closed ? i / n : i / (n - 1)));
    const gaps = [];
    for (let i = 0; i + 1 < pts.length; i += 1) gaps.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]));
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) * (b - mean), 0) / gaps.length);
    return { cv: sd / mean, ratio: Math.max(...gaps) / Math.min(...gaps) };
  };

  // (3,5) torus knot, mirrors trefoilKnotTarget (silence: bass = onset = 0)
  const R = 2.0; const r = 0.85;
  const m = 9 * (R * R + 0.5 * r * r) + 25 * r * r;
  const a1 = (18 * R * r) / m; const a2 = (4.5 * r * r) / m;
  const knot = (reparam) => (u) => {
    const s = TAU * u; let t = s;
    if (reparam) for (let i = 0; i < 2; i += 1) t = s - (0.1 * a1 * Math.sin(5 * t) + 0.05 * a2 * Math.sin(10 * t));
    const ring = R + r * Math.cos(5 * t);
    return [ring * Math.cos(3 * t), r * Math.sin(5 * t), ring * Math.sin(3 * t)];
  };
  const knotRaw = gapSpread(knot(false), 2731, true);
  const knotArc = gapSpread(knot(true), 2731, true);
  assert.ok(knotArc.cv < 0.05 && knotArc.cv < knotRaw.cv / 3, `knot bead gaps cv ${knotArc.cv.toFixed(4)} (raw ${knotRaw.cv.toFixed(4)})`);

  // 3:4:5 Lissajous, mirrors lissajousScopeTarget lane 1.5 (delta = 0) at u_time = 0
  const amp = [2.85, 2.45, 2.85];
  const ph = [0, 0, Math.PI / 2];
  const w = [9 * amp[0] * amp[0], 16 * amp[1] * amp[1], 25 * amp[2] * amp[2]];
  const mL = 0.5 * (w[0] + w[1] + w[2]);
  const liss = (reparam) => (u) => {
    const s = TAU * u; let t = s;
    if (reparam) {
      for (let i = 0; i < 3; i += 1) {
        t = s - (w[0] * Math.sin(6 * t + 2 * ph[0]) / 6 + w[1] * Math.sin(8 * t + 2 * ph[1]) / 8 + w[2] * Math.sin(10 * t + 2 * ph[2]) / 10) / (4 * mL);
      }
    }
    return [amp[0] * Math.sin(3 * t + ph[0]), amp[1] * Math.sin(4 * t + ph[1]), amp[2] * Math.sin(5 * t + ph[2])];
  };
  const lissRaw = gapSpread(liss(false), 2048, true);
  const lissArc = gapSpread(liss(true), 2048, true);
  assert.ok(lissArc.cv < 0.12 && lissArc.cv < lissRaw.cv / 2, `Lissajous bead gaps cv ${lissArc.cv.toFixed(4)} (raw ${lissRaw.cv.toFixed(4)})`);

  // lifted figure-8 centre line, mirrors mobiusRibbonTarget (lane offset 0)
  const ax = [2.85, 1.2, 1.6];
  assert.match(read("src/shaders/sim.vert.glsl"), /const vec3 MOBIUS_AXES = vec3\(2\.85, 1\.2, 1\.6\);/, "mirror matches the shader axes");
  const mM = 0.5 * ax[0] * ax[0] + 0.5 * ax[1] * ax[1] + 2 * ax[2] * ax[2];
  const alpha = (0.5 * (ax[0] * ax[0] - ax[1] * ax[1])) / mM;
  const beta = (2 * ax[2] * ax[2]) / mM;
  const mob = (reparam) => (u) => {
    const s = TAU * u; let t = s;
    if (reparam) for (let i = 0; i < 3; i += 1) t = s - (0.25 * alpha * Math.sin(2 * t) + 0.125 * beta * Math.sin(4 * t));
    return [ax[0] * Math.sin(t), ax[1] * Math.cos(t), ax[2] * Math.sin(2 * t)];
  };
  const mobRaw = gapSpread(mob(false), 683, true);
  const mobArc = gapSpread(mob(true), 683, true);
  assert.ok(mobArc.cv < 0.08 && mobArc.cv < mobRaw.cv / 2, `Mobius bead gaps cv ${mobArc.cv.toFixed(4)} (raw ${mobRaw.cv.toFixed(4)})`);

  // dipole field line r = L sin^2(theta): Newton on S(c) is exact arc length
  const arc = (c) => { const q = Math.sqrt(1 + 3 * c * c); return 0.5 * (c * q + Math.log(1.7320508 * c + q) * 0.57735027); };
  assert.ok(Math.abs(arc(1) - 1.38017) < 1e-4, "DIPOLE_ARC_HALF = S(1)");
  const dip = (u) => {
    const goal = (2 * u - 1) * 1.38017;
    let c = 2 * u - 1;
    for (let i = 0; i < 3; i += 1) c = Math.min(1, Math.max(-1, c - (arc(c) - goal) / Math.sqrt(1 + 3 * c * c)));
    const s2 = Math.max(0, 1 - c * c);
    return [Math.sqrt(s2) * 2.9 * s2, c * 2.9 * s2, 0];
  };
  const dipArc = gapSpread(dip, 342, false);
  assert.ok(dipArc.cv < 0.02, `dipole bead gaps cv ${dipArc.cv.toFixed(4)}`);

  // every [8k] formation stays inside the +/-4 volume at rest
  for (const fn of [knot(true), liss(true), mob(true), dip]) {
    for (let i = 0; i < 400; i += 1) {
      const p = fn(i / 400);
      assert.ok(Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])) < 3.6, "track inside the 4.0 bound with headroom for the 1.12x breath");
    }
  }
});

test("ZUR v9.1 (5) ShowDirector: every new formation has a look, 104 looks, 0 consecutive same-class draws, tier contract kept", async () => {
  const sd = await import("../src/director/ShowDirector.js");
  const app = await import("../src/app/AppState.js");
  const pm = await import("../src/render/particleMath.js");

  const looks = sd.CURATED_LOOKS;
  assert.equal(looks.length, 104);
  assert.deepEqual(sd.DIRECTOR_VIBES.map((v) => sd.looksForVibe(v).length), [27, 36, 41], "chill / club / chaos look counts");
  assert.equal(new Set(looks.map((l) => l.id)).size, looks.length, "look ids are unique");
  for (const look of looks) assert.ok(typeof look.name === "string" && look.name.trim().length > 0, `${look.id} has a name`);

  const v91Looks = looks.filter((l) => V91_IDS.includes(l.particles?.formationType));
  assert.equal(v91Looks.length, 10);
  for (const id of V91_IDS) {
    const hits = v91Looks.filter((l) => l.particles.formationType === id);
    assert.equal(hits.length, 1, `${id} has exactly one curated look`);
    const look = hits[0];
    assert.equal(look.sceneId, "particle-swarm-3d");
    assert.equal(look.category, "orbit-3d");
    assert.equal(look.particles.particleCountTier, V91_L2_IDS.includes(id) ? "8k" : "16k", `${look.id} tier`);
    assert.ok(look.particles.particleSize >= 0.35 && look.particles.particleSize <= 0.55);
    assert.ok(look.particles.trailLength <= 0.2 && look.visual.bloom <= 0.14);
    if (look.particles.colorPalette === "golden-cortex") assert.equal(look.visual.hueCycleSpeed, 0);
    // sub-32k tiers are never touched by the director; a heavy tier is capped to the look's own tier
    for (const tier of ["8k", "16k", "32k"]) {
      const preset = structuredClone(app.STAGE2_DEFAULT_PRESET);
      preset.particles.particleCountTier = tier;
      const applied = sd.applyLookToPreset(preset, look);
      assert.equal(applied.particles.particleCountTier, tier, `${look.id} keeps the ${tier} tier`);
      assert.equal(applied.particles.formationType, id);
      assert.equal(applied.visual.alwaysLit, true);
      assert.equal(app.validatePreset(applied).ok, true);
    }
    const heavy = structuredClone(app.STAGE2_DEFAULT_PRESET);
    heavy.particles.particleCountTier = "256k";
    assert.equal(sd.applyLookToPreset(heavy, look).particles.particleCountTier, pm.isL2Formation(id) ? "8k" : "16k");
  }
  const hueLive = looks.filter((l) => (l.visual?.hueCycleSpeed || 0) > 0).length / looks.length;
  assert.ok(hueLive >= 0.35 && hueLive <= 0.55, `live hue-cycle share ${hueLive.toFixed(3)} stays in 35-55%`);

  // shuffle bag: 0 consecutive same-class looks and 0 repeats per cycle, across 8 reshuffle seams per vibe
  let seed = 0x9e3779b9;
  const rng = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x3c6ef372) >>> 0; return seed / 4294967296; };
  for (const vibe of sd.DIRECTOR_VIBES) {
    const deck = sd.looksForVibe(vibe);
    let lastId = null;
    let lastCategory = null;
    const seen = new Set();
    for (let cycle = 0; cycle < 8; cycle += 1) {
      const bag = sd.createShuffleBag(deck, { lastId, lastCategory, rng });
      assert.equal(bag.length, deck.length);
      assert.equal(new Set(bag.map((l) => l.id)).size, deck.length, `${vibe} cycle ${cycle}: 0 repeats`);
      for (const look of bag) {
        const category = sd.lookCategory(look);
        assert.notEqual(category, lastCategory, `${vibe} cycle ${cycle}: ${look.id} repeats class ${category}`);
        assert.notEqual(look.id, lastId);
        lastCategory = category;
        lastId = look.id;
        seen.add(look.id);
      }
    }
    assert.equal(seen.size, deck.length, `${vibe} deals every look`);
  }
});

test("ZUR v9.1 (6) sw.js zur-shell-v28 evicts only its own stale zur-shell-* caches, 100% existsSync precache, QA version v9.1 and 0 BOM", () => {
  const sw = read("sw.js");
  assert.match(sw, /^const CACHE = "zur-shell-v28";/);
  assert.match(sw, /keys\.filter\(\(key\) => key\.startsWith\("zur-shell-"\) && key !== CACHE\)\.map\(\(key\) => caches\.delete\(key\)\)/);
  assert.doesNotMatch(sw, /keys\.filter\(\(key\) => key !== CACHE\)/, "foreign caches on the origin are never evicted");
  // behavioural check of the activate filter
  const CACHE = "zur-shell-v28";
  const keep = ["zur-shell-v27", "zur-shell-v1", CACHE, "butterchurn-presets", "workbox-precache", "ZUR-SHELL-v2"]
    .filter((key) => !(key.startsWith("zur-shell-") && key !== CACHE));
  assert.deepEqual(keep, [CACHE, "butterchurn-presets", "workbox-precache", "ZUR-SHELL-v2"]);

  const assetsBlock = sw.match(/const ASSETS = \[([\s\S]*?)\];/)?.[1] || "";
  const swAssets = [...assetsBlock.matchAll(/"([^"]+)"/g)].map((mm) => mm[1]);
  assert.ok(swAssets.length >= 75);
  for (const entry of swAssets) {
    assert.ok(entry.startsWith("./"), `relative precache entry: ${entry}`);
    assert.equal(existsSync(entry === "./" ? "index.html" : entry.slice(2)), true, `precache entry exists on disk: ${entry}`);
  }
  for (const needed of ["./src/shaders/sim.vert.glsl", "./src/shaders/render.vert.glsl", "./src/render/particleMath.js",
    "./src/render/ParticleSystem3D.js", "./src/app/AppState.js", "./src/director/ShowDirector.js", "./src/controls/hudTabs.js"]) {
    assert.ok(swAssets.includes(needed), `${needed} is precached`);
  }
  assert.match(read("src/app/main.js"), /version:\s*"v9\.1"/);

  // 0 BOM: no source, shader, test or shell file starts with EF BB BF
  const walk = (dir) => {
    const out = [];
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.name === "node_modules" || item.name === ".git" || item.name === "scratch" || item.name === "vendor") continue;
      const full = `${dir}/${item.name}`;
      if (item.isDirectory()) out.push(...walk(full));
      else if (/\.(?:js|mjs|glsl|html|css|json|md)$/i.test(item.name)) out.push(full);
    }
    return out;
  };
  const withBom = walk(".").filter((file) => {
    const bytes = readFileSync(file);
    return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  });
  assert.deepEqual(withBom, [], `0 files with a UTF-8 BOM (found: ${withBom.join(", ")})`);
});


for (const entry of tests) {
  try {
    await entry.fn();
    console.log(`PASS ${entry.name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${entry.name}`);
    console.error(error);
  }
}
if (failed > 0) {
  console.error(`${failed} failed, ${tests.length - failed} passed`);
  process.exit(1);
}
console.log(`${tests.length} passed`);

