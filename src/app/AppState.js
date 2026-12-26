import { PALETTE_IDS } from "../controls/palettes.js";
import {
  BUTTERCHURN_SCENE_ID,
  CAMERA_ZOOM_RANGE,
  COLOR_PALETTES,
  COUNT_TIERS,
  KINETIC_MODES,
  L2_8K_FORMATIONS,
  L2_8K_TIER,
  LOGO_TEXT_PRESETS,
  MEGASTRUCTURE_SCENE_ID,
  PULSE_SCENE_ID,
  RIBBON_TUNNEL_SCENE_ID,
  DIEGETIC_KINTSUGI_SCENE_ID,
  DEMOSCENE_KIFS_SCENE_ID,
  HERO_STAGE_SCENE_IDS,
  NOISE_GATE_DEFAULT,
  NOISE_GATE_RANGE,
  RUNTIME_PROFILES,
  PARTICLE_STYLES,
  REACTIVITY_GAIN_RANGE,
  REACTIVITY_MODES,
  DEFAULT_PARTICLES,
  FLOW_MODES,
  FORMATION_TYPES,
  KALEIDO_SEGMENTS,
  OSCILLATION_AMOUNT_RANGE,
  OSCILLATION_SPEED_RANGE,
  OSCILLATION_TYPES,
  PARTICLE_SCENE_ID,
  PARTICLE_SHAPES,
  PARTICLE_SIZE_RANGE,
  PULSE_LAYOUTS,
  SCENE_IDS,
  TRAIL_LENGTH_RANGE,
  TRAIL_TYPES,
  isL2Formation,
  normalizeParticles,
} from "../render/particleMath.js";
import {
  DEFAULT_MILKDROP_PRESET_ID,
  MILKDROP_PRESETS,
  MILKDROP_PRESET_IDS,
  formatMilkdropAuthorCredit,
  getMilkdropPresetMeta,
} from "../render/milkdropCatalog.js";

export {
  SCENE_IDS,
  HERO_STAGE_SCENE_IDS,
  BUTTERCHURN_SCENE_ID,
  DIEGETIC_KINTSUGI_SCENE_ID,
  DEMOSCENE_KIFS_SCENE_ID,
  PARTICLE_SCENE_ID,
  FLOW_MODES,
  FORMATION_TYPES,
  L2_8K_FORMATIONS,
  L2_8K_TIER,
  MILKDROP_PRESETS,
  MILKDROP_PRESET_IDS,
  DEFAULT_MILKDROP_PRESET_ID,
  getMilkdropPresetMeta,
  formatMilkdropAuthorCredit,
};

export const SCHEMA_VERSION = 1;
export const INPUT_MODES = Object.freeze(["tab-capture", "microphone", "oscillator"]);
export const FFT_SIZES = Object.freeze([1024, 2048, 4096]);
const BAND_KEYS = ["sub", "bass", "lowMid", "highMid", "treble"];

/** Illustrative Preset Schema v1 object from the blueprint. */
export const BLUEPRINT_EXAMPLE_PRESET = {
  schemaVersion: 1,
  sceneId: RIBBON_TUNNEL_SCENE_ID,
  sceneVersion: 1,
  audio: {
    inputMode: "tab-capture",
    suppressLocalAudio: false,
    includeSystemAudio: false,
    preAmpGain: 1.0,
    masterGain: 1.0,
    bandGain: { sub: 1.0, bass: 1.2, lowMid: 0.8, highMid: 0.7, treble: 0.5 },
    attackMs: 15,
    releaseMs: 180,
  },
  visual: {
    paletteId: "neon-tunnel",
    hueShift: 0.0,
    cameraMode: "orbit-3d",
    vjAutopilot: false,
    alwaysLit: true,
    bloom: 0.12,
    trailHalfLifeMs: 220,
    cameraShake: 0.05,
    complexity: 0.5,
  },
  transition: {
    mode: "timer-then-onset",
    minimumDwellSeconds: 45,
    blendSeconds: 2,
  },
};

/** Mode A — PC static silent monitor. Tier 1, 1280×720 @ 30 fps, complexity 0.35. */
export const MODE_A_PRESET = {
  schemaVersion: 1,
  sceneId: RIBBON_TUNNEL_SCENE_ID,
  sceneVersion: 1,
  name: "Mode A — PC Silent Monitor",
  audio: {
    inputMode: "tab-capture",
    suppressLocalAudio: false,
    includeSystemAudio: false,
    preAmpGain: 1.0,
    masterGain: 1.0,
    bandGain: { sub: 1.0, bass: 1.2, lowMid: 0.8, highMid: 0.7, treble: 0.5 },
    attackMs: 25,
    releaseMs: 180,
    fftSize: 2048,
    noiseGateThreshold: NOISE_GATE_DEFAULT,
  },
  visual: {
    paletteId: "neon-tunnel",
    hueShift: 0.0,
    cameraMode: "orbit-3d",
    vjAutopilot: false,
    alwaysLit: true,
    bloom: 0.12,
    trailHalfLifeMs: 220,
    cameraShake: 0.05,
    complexity: 0.35,
    gain: 1.0,
    width: 1920,
    height: 1080,
    fps: 60,
    qualityTier: "auto",
  },
  transition: {
    mode: "timer-then-onset",
    minimumDwellSeconds: 45,
    blendSeconds: 2,
  },
};

/** Mode B — Galaxy A57 call-speaker. Tier 2, 1280×720 @ 60 fps, pre-amp 10×. */
export const MODE_B_PRESET = {
  schemaVersion: 1,
  sceneId: RIBBON_TUNNEL_SCENE_ID,
  sceneVersion: 1,
  name: "Mode B — A57 Call Speaker",
  audio: {
    inputMode: "microphone",
    suppressLocalAudio: false,
    includeSystemAudio: false,
    preAmpGain: 10.0,
    masterGain: 1.0,
    bandGain: { sub: 1.3, bass: 1.4, lowMid: 1.1, highMid: 1.0, treble: 0.9 },
    attackMs: 25,
    releaseMs: 180,
    fftSize: 2048,
    noiseGateThreshold: 0.015,
  },
  visual: {
    paletteId: "neon-tunnel",
    hueShift: 0.0,
    cameraMode: "orbit-3d",
    vjAutopilot: false,
    alwaysLit: true,
    bloom: 0.12,
    trailHalfLifeMs: 180,
    cameraShake: 0.04,
    complexity: 0.65,
    gain: 1.2,
    width: 1920,
    height: 1080,
    fps: 60,
    qualityTier: "auto",
  },
  transition: {
    mode: "timer-then-onset",
    minimumDwellSeconds: 45,
    blendSeconds: 2,
  },
};

/**
 * Stage 2 default: Mode A capture/visual settings with the 3D particle swarm
 * scene. Mode A / Mode B stay unchanged for Stage 1 contracts.
 */
const STAGE2_BASE_PRESET = {
  ...MODE_A_PRESET,
  sceneId: PARTICLE_SCENE_ID,
  name: "Stage 3 — Neon 3D Particle Swarm",
  visual: { ...MODE_A_PRESET.visual, paletteId: "neon-tunnel" },
  particles: { ...DEFAULT_PARTICLES },
};

// ---- ZUR-GH-013 (v6.0) unlocked deck: Quick Presets strip + Engine Selector -----------------------------------
// ZUR-GH-013 deleted the HUD tabs, TAB_RULES, enforceTabConstraints and the Blood & Swarm tab. Every control is always
// available and nothing snaps back: presets only validate and clamp ranges.

/** Engine Selector: the seven crisp active broadcast renderers, mapped to scene ids. */
export const ENGINES = Object.freeze([
  Object.freeze({ id: "particles", sceneId: PARTICLE_SCENE_ID, label: "3D Particle Engine" }),
  Object.freeze({ id: "megastructure", sceneId: MEGASTRUCTURE_SCENE_ID, label: "Megastructure" }),
  Object.freeze({ id: "pulse", sceneId: PULSE_SCENE_ID, label: "3D Pulse Field" }),
  Object.freeze({ id: "ribbon-tunnel", sceneId: RIBBON_TUNNEL_SCENE_ID, label: "Waveform Ribbon Tunnel" }),
  Object.freeze({ id: "butterchurn", sceneId: BUTTERCHURN_SCENE_ID, label: "Butterchurn MilkDrop" }),
  Object.freeze({ id: "kintsugi-fluid", sceneId: DIEGETIC_KINTSUGI_SCENE_ID, label: "Diegetic Kintsugi Fluid" }),
  Object.freeze({ id: "kifs-laser", sceneId: DEMOSCENE_KIFS_SCENE_ID, label: "Demoscene KIFS Laser" }),
]);
export const ENGINE_IDS = Object.freeze(ENGINES.map((engine) => engine.id));
export function engineForScene(sceneId) {
  return ENGINES.find((engine) => engine.sceneId === sceneId)?.id || "particles";
}
export function sceneForEngine(engineId) {
  return ENGINES.find((engine) => engine.id === engineId)?.sceneId || PARTICLE_SCENE_ID;
}

/**
 * Quick Presets strip: one-tap, NON-locking patches (scene + a few particle keys). They never touch particleStyle, and
 * every control stays editable afterwards.
 */
export const QUICK_PRESETS = Object.freeze([
  Object.freeze({ id: "wormhole", label: "Wormhole", sceneId: PARTICLE_SCENE_ID, particles: Object.freeze({ formationType: "wormhole", oscillationType: "off" }) }),
  Object.freeze({ id: "brain", label: "3D Brain", sceneId: PARTICLE_SCENE_ID, particles: Object.freeze({ formationType: "neural-brain", kineticMode: "synapse-cascade", oscillationType: "off" }) }),
  Object.freeze({ id: "gargantua", label: "Gargantua", sceneId: PARTICLE_SCENE_ID, particles: Object.freeze({ formationType: "supermassive-blackhole", oscillationType: "off" }) }),
  Object.freeze({ id: "ferrofluid", label: "Ferrofluid Rings", sceneId: PARTICLE_SCENE_ID, particles: Object.freeze({ formationType: "harmonic-ferrofluid", oscillationType: "off" }) }),
  Object.freeze({ id: "galaxy", label: "Spiral Galaxy", sceneId: PARTICLE_SCENE_ID, particles: Object.freeze({ formationType: "living-galaxy", oscillationType: "off" }) }),
  Object.freeze({ id: "logo", label: "Logo Text", sceneId: PARTICLE_SCENE_ID, particles: Object.freeze({ formationType: "logo-attractor", kineticMode: "off" }) }),
  Object.freeze({ id: "megastructure", label: "Megastructure", sceneId: MEGASTRUCTURE_SCENE_ID, particles: Object.freeze({ formationType: "fractal-core" }) }),
  Object.freeze({ id: "ribbon-tunnel", label: "Ribbon Tunnel", sceneId: RIBBON_TUNNEL_SCENE_ID, particles: Object.freeze({}) }),
  Object.freeze({ id: "butterchurn", label: "Butterchurn MilkDrop", sceneId: BUTTERCHURN_SCENE_ID, particles: Object.freeze({}) }),
  Object.freeze({ id: "kintsugi-fluid", label: "Diegetic Kintsugi Fluid", sceneId: DIEGETIC_KINTSUGI_SCENE_ID, particles: Object.freeze({}) }),
  Object.freeze({ id: "kifs-laser", label: "Demoscene KIFS Laser", sceneId: DEMOSCENE_KIFS_SCENE_ID, particles: Object.freeze({}) }),
]);
export const QUICK_PRESET_IDS = Object.freeze(QUICK_PRESETS.map((entry) => entry.id));

const CAMERA_MODES = Object.freeze(["static", "orbit-3d", "tunnel-fly", "beat-bank"]);
export const PARTICLE_SIZE_HUD_MAX = 2.5;
export const LOGO_OSCILLATION_HUD_MAX = 0.15;
export const LOGO_TRAIL_HUD_MAX = 0.35;
export const LOGO_HUD_TEXTS = Object.freeze(["MON DAAIN", "AI: UNDERGROUND", "TENTH GATE", "ZUR"]);
export { CAMERA_MODES };

/** ZUR-GH-014: every Quick Preset tap re-frames the shot (zoom 1.00, short 0.08 trail, physarum flow). */
export const QUICK_PRESET_RESETS = Object.freeze({ cameraZoom: 1.0, trailLength: 0.08, flowMode: "physarum" });

/** Pure: applies a Quick Preset patch to a copy of the preset (particleStyle, palette, and alwaysLit are never touched). */
export function applyQuickPreset(preset, quickPresetId) {
  const entry = QUICK_PRESETS.find((item) => item.id === quickPresetId);
  const next = JSON.parse(JSON.stringify(preset));
  if (!entry) return next;
  const keepAlwaysLit = preset?.visual?.alwaysLit !== false;
  next.sceneId = entry.sceneId;
  if (isObject(next.visual)) next.visual.alwaysLit = keepAlwaysLit;
  next.particles = normalizeParticles({
    ...DEFAULT_PARTICLES, ...(next.particles || {}), ...entry.particles, ...QUICK_PRESET_RESETS,
  });
  next.deck = {
    ...(isObject(next.deck) ? next.deck : {}),
    quickPreset: entry.id,
    ...(entry.sceneId === BUTTERCHURN_SCENE_ID && !MILKDROP_PRESET_IDS.includes(next.deck?.milkdropPresetId)
      ? { milkdropPresetId: DEFAULT_MILKDROP_PRESET_ID }
      : {}),
  };
  return next;
}

/**
 * ZUR-GH-014: the Quick Preset pill that really matches the live state (sceneId + formation), else null. Particle
 * presets need the 3D Particle Engine and their formation; Megastructure / Spectral Canyon match on the scene alone.
 * Nothing is remembered, so a pill can never stay stuck (e.g. on Gargantua) after the scene or formation moved on.
 */
export function quickPresetForState(preset) {
  const sceneId = preset?.sceneId;
  const formation = preset?.particles?.formationType;
  const entry = QUICK_PRESETS.find((item) => item.sceneId === sceneId
    && (item.sceneId !== PARTICLE_SCENE_ID || item.particles.formationType === formation));
  return entry ? entry.id : null;
}

/**
 * ZUR-GH-014: choosing ANY Formation lands on the 3D Particle Engine (sceneId = particle-swarm-3d) so Megastructure /
 * Canyon / Pulse / Aurora can never composite over Brain, Wormhole, Logo or Ferrofluid. Style / palette / flow and every
 * other parameter are kept exactly as they were.
 */
export function applyFormation(preset, formationType) {
  const next = JSON.parse(JSON.stringify(preset));
  if (!FORMATION_TYPES.includes(formationType)) return next;
  const prevFormation = next.particles?.formationType;
  const prevTier = next.particles?.particleCountTier;
  const prevDeck = isObject(next.deck) ? { ...next.deck } : {};
  next.sceneId = PARTICLE_SCENE_ID;
  // ZUR v9.1: an [8k] formation auto-selects the 8k tier (8,192 agents = 256 KB of sim state). The Count select is
  // not locked, so any later particleCountTier patch overrides it; leaving an [8k] formation while still on the
  // auto-selected 8k restores the tier that was active before it.
  let particleCountTier = prevTier;
  if (isL2Formation(formationType)) {
    if (COUNT_TIERS.includes(prevTier) && prevTier !== L2_8K_TIER) prevDeck.l2PrevTier = prevTier;
    particleCountTier = L2_8K_TIER;
  } else {
    if (isL2Formation(prevFormation) && prevTier === L2_8K_TIER && COUNT_TIERS.includes(prevDeck.l2PrevTier)) {
      particleCountTier = prevDeck.l2PrevTier;
    }
    delete prevDeck.l2PrevTier;
  }
  next.particles = normalizeParticles({
    ...(next.particles || {}),
    formationType,
    ...(particleCountTier != null ? { particleCountTier } : {}),
  });
  next.deck = { ...prevDeck, quickPreset: quickPresetForState(next) };
  return next;
}

/** Pure: a particle-parameter patch; a formationType in it routes through applyFormation (scene switch). */
export function applyParticlePatch(preset, partial) {
  const patch = isObject(partial) ? partial : {};
  let next = JSON.parse(JSON.stringify(preset));
  if (patch.formationType != null) next = applyFormation(next, patch.formationType);
  const { formationType, ...rest } = patch;
  next.particles = normalizeParticles({ ...(next.particles || {}), ...rest });
  return next;
}

/**
 * ZUR-GH-014 context HUD: only controls wired to the active engine are shown (values are never reset).
 * Formation / Particle Style / Flow / Kinetic need the 3D Particle Engine; Logo Text needs the logo-attractor formation
 * on it; Pulse Field Layout needs pulse-field-3d. Everything else stays visible on every engine.
 */
export const PARTICLE_ONLY_CONTROLS = Object.freeze(["formation", "style", "flow", "kinetic"]);
export function controlVisible(control, preset) {
  const sceneId = preset?.sceneId;
  const formation = preset?.particles?.formationType;
  if (PARTICLE_ONLY_CONTROLS.includes(control)) return sceneId === PARTICLE_SCENE_ID;
  if (control === "logoText") return sceneId === PARTICLE_SCENE_ID && formation === "logo-attractor";
  if (control === "pulseLayout") return sceneId === PULSE_SCENE_ID;
  if (control === "oscAmount" || control === "oscSpeed") {
    return (preset?.particles?.oscillationType || "off") !== "off";
  }
  return true;
}

/** Pure: Engine Selector switch. Only the scene changes; formation / style / palette / alwaysLit are left as they are. */
export function applyEngine(preset, engineId) {
  const next = JSON.parse(JSON.stringify(preset));
  if (!ENGINE_IDS.includes(engineId)) return next;
  if (isObject(next.visual)) next.visual.alwaysLit = preset?.visual?.alwaysLit !== false;
  next.sceneId = sceneForEngine(engineId);
  next.deck = {
    ...(isObject(next.deck) ? next.deck : {}),
    quickPreset: null,
    ...(next.sceneId === BUTTERCHURN_SCENE_ID && !MILKDROP_PRESET_IDS.includes(next.deck?.milkdropPresetId)
      ? { milkdropPresetId: DEFAULT_MILKDROP_PRESET_ID }
      : {}),
  };
  return next;
}

/** Pure: selects one of the 38 curated MilkDrop2 presets and activates the Butterchurn engine without mutating audio/style/alwaysLit. */
export function applyMilkdropPreset(preset, milkdropPresetId) {
  const next = JSON.parse(JSON.stringify(preset));
  const validId = MILKDROP_PRESET_IDS.includes(milkdropPresetId) ? milkdropPresetId : DEFAULT_MILKDROP_PRESET_ID;
  if (isObject(next.visual)) next.visual.alwaysLit = preset?.visual?.alwaysLit !== false;
  next.sceneId = BUTTERCHURN_SCENE_ID;
  next.deck = {
    ...(isObject(next.deck) ? next.deck : {}),
    quickPreset: "butterchurn",
    milkdropPresetId: validId,
  };
  return next;
}

/** Stage 3 default: wormhole + crisp-dot + true-gate on the 3D Particle Engine. */
export const STAGE2_DEFAULT_PRESET = Object.freeze(JSON.parse(JSON.stringify({
  ...STAGE2_BASE_PRESET,
  particles: normalizeParticles({ ...DEFAULT_PARTICLES }),
  deck: { quickPreset: "wormhole" },
})));

/** Flat particle-control keys exposed through AppState. */
export const STAGE3_DEFAULTS = Object.freeze({
  sceneId: PARTICLE_SCENE_ID,
  paletteId: "neon-tunnel",
  particleCountTier: DEFAULT_PARTICLES.particleCountTier,
  densityAutoScale: DEFAULT_PARTICLES.densityAutoScale,
  trailLength: DEFAULT_PARTICLES.trailLength,
  trailType: DEFAULT_PARTICLES.trailType,
  formationType: DEFAULT_PARTICLES.formationType,
  attractorText: DEFAULT_PARTICLES.attractorText,
  oscillationType: DEFAULT_PARTICLES.oscillationType,
  oscillationAmount: DEFAULT_PARTICLES.oscillationAmount,
  oscillationSpeed: DEFAULT_PARTICLES.oscillationSpeed,
  pulseLayout: DEFAULT_PARTICLES.pulseLayout,
  particleStyle: DEFAULT_PARTICLES.particleStyle,
  colorPalette: DEFAULT_PARTICLES.colorPalette,
  kineticMode: DEFAULT_PARTICLES.kineticMode,
  reactivityGain: DEFAULT_PARTICLES.reactivityGain,
  reactivityMode: DEFAULT_PARTICLES.reactivityMode,
  cameraZoom: DEFAULT_PARTICLES.cameraZoom,
});

/** Flat view of the Stage 3 keys for a preset (scene + palette + particles.*). */
export function stage3View(preset) {
  const particles = { ...DEFAULT_PARTICLES, ...(preset?.particles || {}) };
  const out = { sceneId: preset?.sceneId ?? STAGE3_DEFAULTS.sceneId, paletteId: preset?.visual?.paletteId ?? STAGE3_DEFAULTS.paletteId };
  for (const key of Object.keys(STAGE3_DEFAULTS)) {
    if (key !== "sceneId" && key !== "paletteId") out[key] = particles[key];
  }
  return out;
}

/** Mode B is the Galaxy A57 call-speaker preset: 3D Particle Engine, wormhole, 64k, size 1.0. */
export const MODE_B_DEEP_SPACE = Object.freeze({ formationType: "wormhole", particleCountTier: "64k", particleSize: 1.0 });

/**
 * Applies a capture/visual mode preset. Mode A keeps the current scene and particles; Mode B lands on the 3D Particle
 * Engine / wormhole / 64k / size 1.0 (particleStyle and palette are kept).
 */
export function applyModeKeepingScene(modePreset, current) {
  // ZUR v6.2: Mode A (720p30) and Mode B (720p60) restrict strictly to resolution + target FPS ceiling.
  // NEVER overwrite System audio, Pre-Amp Gain, Noise Gate, Visual Gain, Camera Mode, Chromatic Aberration,
  // God Rays, or bump particle tier upward.
  const base = isObject(current) ? JSON.parse(JSON.stringify(current)) : JSON.parse(JSON.stringify(modePreset));
  base.name = modePreset?.name || base.name;
  base.sceneId = SCENE_IDS.includes(base.sceneId) ? base.sceneId : PARTICLE_SCENE_ID;
  base.visual = {
    ...(isObject(base.visual) ? base.visual : {}),
    alwaysLit: isObject(current) ? (current.visual?.alwaysLit !== false) : (modePreset?.visual?.alwaysLit !== false),
    width: modePreset?.visual?.width ?? 1280,
    height: modePreset?.visual?.height ?? 720,
    fps: modePreset?.visual?.fps ?? 60,
    qualityTier: modePreset?.visual?.qualityTier || base.visual?.qualityTier || "auto",
  };
  base.particles = normalizeParticles({ ...DEFAULT_PARTICLES, ...(base.particles || {}) });
  return base;
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** v6.1 persisted state (ZUR-GH-014): `{ storageSchema, preset }` under this key. Older keys are migrated on load. */
export const STORAGE_KEY = "zur_state_v6_9";
export const STORAGE_SCHEMA = 6.9;
export const MINIMUM_DWELL_FLOOR_SECONDS = 45;
export const REMOVED_SCENE_IDS = Object.freeze([
  "aurora-ribbons",
  "spectral-canyon-3d",
  "polar-waveform-tunnel",
  "domain-warp-plasma",
  "sdf-oscilloscope-mandala",
]);

export const PURGED_V80_SHAPES = Object.freeze([
  "geodesic-sphere",
  "supernova-shell",
  "wormhole",
  "band-clouds",
]);

const LEGACY_QUICK_PRESET_MIGRATION = Object.freeze({
  "kintsugi-spire": "kintsugi-fluid",
  cybergarden: "butterchurn",
  "cyber-cathedral": "kifs-laser",
});

/**
 * ZUR v9.0-D N-1 -> N Scene & Legacy Shape Migration:
 * - "aiu-kintsugi-spire"  -> "diegetic-kintsugi-fluid"
 * - "cybergarden-canopy"  -> "butterchurn-milkdrop"
 * - "aiu-cyber-cathedral" -> "demoscene-kifs-laser"
 * - Purged shapes ("geodesic-sphere", "supernova-shell", "wormhole", "band-clouds") -> "butterchurn-milkdrop"
 * - Prior removed v6/v7 GLSL scenes -> "waveform-ribbon-tunnel"
 */
export function migrateSceneId(sceneId, context = null) {
  if (sceneId && typeof sceneId === "object") {
    return migrateSceneId(sceneId.sceneId, sceneId.particles || sceneId);
  }
  const raw = typeof sceneId === "string" ? sceneId.trim() : "";
  if (raw === "aiu-kintsugi-spire") return DIEGETIC_KINTSUGI_SCENE_ID;
  if (raw === "cybergarden-canopy") return BUTTERCHURN_SCENE_ID;
  if (raw === "aiu-cyber-cathedral") return DEMOSCENE_KIFS_SCENE_ID;
  if (PURGED_V80_SHAPES.includes(raw)) return BUTTERCHURN_SCENE_ID;
  if (REMOVED_SCENE_IDS.includes(raw)) return RIBBON_TUNNEL_SCENE_ID;
  if (context && typeof context === "object") {
    const form = context.formationType ?? context.particles?.formationType;
    const layout = context.pulseLayout ?? context.particles?.pulseLayout;
    const shape = context.shape ?? context.particles?.shape;
    if (
      (raw === PARTICLE_SCENE_ID && PURGED_V80_SHAPES.includes(form))
      || (raw === PULSE_SCENE_ID && PURGED_V80_SHAPES.includes(layout))
      || PURGED_V80_SHAPES.includes(shape)
    ) {
      return BUTTERCHURN_SCENE_ID;
    }
  }
  return raw;
}
/** v6.0 (ZUR-GH-013) schema: saves older than this get the crisp-dot / true-gate reset; v6.0 saves keep their style. */
export const V60_STORAGE_SCHEMA = 6.0;
/** ZUR-GH-014: saves older than v6.1 with a cameraZoom below this snap back to 1.00 (fixes the 20% thumbnails). */
export const V61_MIN_ZOOM = 0.75;
export const V4_NEON_FLAG = "zur_v4_neon_forced";
export const V901_ALWAYS_LIT_FLAG = "zur_v901_always_lit_on";

/** ZUR v9.0.1: Returns true when Always Lit is enabled on `preset` (defaults to ON / `true` unless explicitly `false`). */
export function isAlwaysLit(preset) {
  return preset?.visual?.alwaysLit !== false;
}
export const LEGACY_STORAGE_KEYS = Object.freeze([
  "zur_state_v6_8", "zur_state_v6_7", "zur_state_v6_6", "zur_state_v6_5", "zur_state_v6_4", "zur_state_v6_3", "zur_state_v6_2", "zur_state_v6_1", "zur_state_v6_0", "zur_state_v5_3", "zur_state_v5_2", "zur_state_v5_1", "zur_state_v5_0", "zur_state_v4_0", "zur_state_v3_2", "zur_state_v3",
  "zur_state_v2", "zur_state_v1", "zur.preset.v2", "zur.preset.v1",
]);
/** Forced on any cached state older than v3.2 or still on copper-teal (grey-prone, small, dim). */
export const V3_2_UPGRADE_DEFAULTS = Object.freeze({
  paletteId: "neon-tunnel",
  particleCountTier: "64k",
  particleSize: 1.35,
  trailLength: 0.28,
  trailType: "comet",
});

export function upgradeToV32(preset) {
  const next = JSON.parse(JSON.stringify(preset));
  next.visual = { ...next.visual, paletteId: V3_2_UPGRADE_DEFAULTS.paletteId };
  next.particles = normalizeParticles({
    ...(next.particles || {}),
    particleCountTier: V3_2_UPGRADE_DEFAULTS.particleCountTier,
    particleSize: V3_2_UPGRADE_DEFAULTS.particleSize,
    trailLength: V3_2_UPGRADE_DEFAULTS.trailLength,
    trailType: V3_2_UPGRADE_DEFAULTS.trailType,
  });
  return next;
}

export function upgradeToV40(preset) {
  const next = JSON.parse(JSON.stringify(preset));
  const wasCopper = next.visual?.paletteId === "copper-teal";
  next.visual = {
    ...next.visual,
    paletteId: wasCopper ? "neon-tunnel" : (next.visual?.paletteId || "neon-tunnel"),
    hueShift: wasCopper ? 0 : (next.visual?.hueShift ?? 0),
    cameraMode: next.visual?.cameraMode || "orbit-3d",
    vjAutopilot: next.visual?.vjAutopilot ?? false,
  };
  next.particles = normalizeParticles(next.particles);
  return { preset: next, forcedNeon: wasCopper };
}

/** ZUR-GH-009: drops removed tiers / the orb style (normalizeParticles) and resets the old 0.2-range noise gate. */
export function upgradeToV50(preset) {
  const next = JSON.parse(JSON.stringify(preset));
  next.particles = normalizeParticles(next.particles);
  if (next.audio && !(next.audio.noiseGateThreshold <= NOISE_GATE_RANGE[1])) {
    next.audio.noiseGateThreshold = NOISE_GATE_DEFAULT;
  }
  return next;
}

/** True when a (raw, pre-normalize) legacy save was on the deleted Blood & Swarm / blood-drip path. */
export function isLegacyBloodPreset(preset) {
  const particles = isObject(preset?.particles) ? preset.particles : {};
  const hud = isObject(preset?.hud) ? preset.hud : {};
  return particles.particleStyle === "blood-drop"
    || particles.kineticMode === "splatter-run"
    || hud.hudTab === "blood-drip"
    || (hud.hudTab === "blood-swarm" && (hud.swarmMode === "blood-drip" || hud.swarmMode == null));
}

/**
 * ZUR-GH-013: v6.0 upgrade. Drops the deleted HUD-tab state; every legacy save lands on crisp-dot + true-gate. Saves
 * that were on the deleted blood path also move to the 3D Particle Engine / wormhole / kinetic off.
 */
export function upgradeToV60(preset, { blood = isLegacyBloodPreset(preset) } = {}) {
  const next = JSON.parse(JSON.stringify(preset));
  delete next.hud;
  const particles = { ...DEFAULT_PARTICLES, ...(next.particles || {}), particleStyle: "crisp-dot", reactivityMode: "true-gate" };
  if (blood) {
    particles.formationType = "wormhole";
    particles.kineticMode = "off";
    next.sceneId = PARTICLE_SCENE_ID;
  }
  next.particles = normalizeParticles(particles);
  next.deck = { quickPreset: blood || next.particles.formationType === "wormhole" ? "wormhole" : null };
  return next;
}

/** ZUR-GH-014: v6.1 upgrade. Only a tiny saved zoom (< 0.75) is reset to 1.00; style / palette / flow are kept. */
export function upgradeToV61(preset) {
  const next = JSON.parse(JSON.stringify(preset));
  const particles = normalizeParticles(next.particles);
  if (!(particles.cameraZoom >= V61_MIN_ZOOM)) particles.cameraZoom = 1.0;
  next.particles = particles;
  return next;
}

/**
 * ZUR v7.1 shared sanitizer (runs on BOTH localStorage N-1 -> N migration AND JSON preset import):
 * - Permanently strips chromaticAberration and godRays.
 * - Remaps all removed scenes (aurora-ribbons, spectral-canyon-3d, polar-waveform-tunnel,
 *   domain-warp-plasma, sdf-oscilloscope-mandala) cleanly to waveform-ribbon-tunnel.
 * - Enforces hard floor transition.minimumDwellSeconds >= 45 (migrating saved/imported values < 45 up to 45).
 * - Upgrades locked qualityTier: "safe" / fps: 30 to "auto" / 60 while preserving user audio settings
 *   (inputMode, suppressLocalAudio, bandGain, preAmpGain, masterGain, noiseGateThreshold).
 */
export function sanitizePresetV71(preset, { upgradeLockedSafe = true } = {}) {
  if (!isObject(preset)) return { preset, changed: false };
  const next = JSON.parse(JSON.stringify(preset));
  let changed = false;
  const migratedScene = migrateSceneId(next.sceneId);
  if (migratedScene && migratedScene !== next.sceneId) {
    next.sceneId = migratedScene;
    changed = true;
  }
  if (next.sceneId === BUTTERCHURN_SCENE_ID) {
    if (!isObject(next.deck)) {
      next.deck = { milkdropPresetId: DEFAULT_MILKDROP_PRESET_ID };
      changed = true;
    } else if (!MILKDROP_PRESET_IDS.includes(next.deck.milkdropPresetId)) {
      next.deck.milkdropPresetId = DEFAULT_MILKDROP_PRESET_ID;
      changed = true;
    }
  }
  if (isObject(next.deck)) {
    if (typeof next.deck.quickPreset === "string") {
      const remappedQuick = LEGACY_QUICK_PRESET_MIGRATION[next.deck.quickPreset];
      if (remappedQuick) {
        next.deck.quickPreset = remappedQuick;
        changed = true;
      } else if (!QUICK_PRESET_IDS.includes(next.deck.quickPreset)) {
        next.deck.quickPreset = null;
        changed = true;
      }
    }
    if ("milkdropPresetId" in next.deck && !MILKDROP_PRESET_IDS.includes(next.deck.milkdropPresetId)) {
      next.deck.milkdropPresetId = DEFAULT_MILKDROP_PRESET_ID;
      changed = true;
    }
  }
  if (isObject(next.visual)) {
    if ("chromaticAberration" in next.visual) {
      delete next.visual.chromaticAberration;
      changed = true;
    }
    if ("godRays" in next.visual) {
      delete next.visual.godRays;
      changed = true;
    }
    if (upgradeLockedSafe) {
      if (next.visual.qualityTier === "safe") {
        next.visual.qualityTier = "auto";
        changed = true;
      }
      if (next.visual.fps === 30) {
        next.visual.fps = 60;
        changed = true;
      }
    }
  }
  if (isObject(next.transition)) {
    if (typeof next.transition.minimumDwellSeconds === "number"
      && Number.isFinite(next.transition.minimumDwellSeconds)
      && next.transition.minimumDwellSeconds < MINIMUM_DWELL_FLOOR_SECONDS) {
      next.transition.minimumDwellSeconds = MINIMUM_DWELL_FLOOR_SECONDS;
      changed = true;
    }
  }
  return { preset: next, changed };
}

export const sanitizePresetV70 = sanitizePresetV71;

export function serializeStoredState(preset) {
  return JSON.stringify({ storageSchema: STORAGE_SCHEMA, preset });
}

/** Parses one stored payload (versioned envelope or a legacy bare preset). Returns null when unusable. */
export function migrateStoredPayload(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(parsed)) return null;
  const enveloped = isObject(parsed.preset);
  const schema = enveloped && Number.isFinite(parsed.storageSchema) ? parsed.storageSchema : 0;
  const sourcePreset = enveloped ? parsed.preset : parsed;
  // Blood detection runs on the raw save, before normalizeParticles() maps blood-drop / splatter-run away.
  const blood = schema < V60_STORAGE_SCHEMA && isLegacyBloodPreset(sourcePreset);
  delete sourcePreset.hud;
  // ZUR v7.1 (N-1 -> N): pre-sanitize removed scenes & < 45s dwell floor before validatePreset().
  const preSanitized = sanitizePresetV71(sourcePreset, { upgradeLockedSafe: schema < 6.8 });
  const candidatePreset = preSanitized.preset;
  const remappedOrClamped = preSanitized.changed;
  if (isObject(candidatePreset.particles)) candidatePreset.particles = normalizeParticles(candidatePreset.particles);
  const checked = validatePreset(candidatePreset);
  if (!checked.ok) return null;
  let preset = checked.preset;
  let migrated = remappedOrClamped || schema < STORAGE_SCHEMA;
  let forcedNeon = false;
  const isCopper = checked.preset.visual.paletteId === "copper-teal";
  if (schema < 3.2 || (schema < STORAGE_SCHEMA && isCopper)) {
    preset = upgradeToV32(preset);
    if (isCopper) preset.visual.hueShift = 0;
    migrated = true;
  }
  if (schema < V60_STORAGE_SCHEMA) {
    // v5_3 and older: the v6.0 crisp-dot / true-gate reset (ZUR-GH-013), then the v6.1 zoom repair.
    const upgraded = upgradeToV40(preset);
    preset = upgradeToV61(upgradeToV60(upgradeToV50(upgraded.preset), { blood }));
    forcedNeon = upgraded.forcedNeon;
    migrated = true;
  } else if (schema < 6.1) {
    // v6.0 -> v6.2: particleStyle (and everything else) is kept; only a cameraZoom < 0.75 snaps back to 1.00.
    preset = upgradeToV61({
      ...preset,
      visual: { cameraMode: "orbit-3d", vjAutopilot: false, fpsGovernor: true, ...preset.visual },
    });
    migrated = true;
  } else if (schema < STORAGE_SCHEMA) {
    // v6.1 -> v6.2 (N-1 -> N): preserve user choices cleanly, adding fpsGovernor default.
    preset = {
      ...preset,
      visual: {
        cameraMode: "orbit-3d",
        vjAutopilot: false,
        fpsGovernor: true,
        ...preset.visual,
      },
      particles: normalizeParticles(preset.particles),
    };
    migrated = true;
  } else {
    preset = {
      ...preset,
      visual: {
        cameraMode: "orbit-3d",
        vjAutopilot: false,
        ...preset.visual,
      },
      particles: normalizeParticles(preset.particles),
    };
  }
  if (schema < 6.4) {
    // ZUR v6.4: reset suppressLocalAudio to false for pre-v6.4 cached PC sessions.
    preset = {
      ...preset,
      audio: { ...preset.audio, suppressLocalAudio: false },
    };
    migrated = true;
  }
  // ZUR v7.1 (N-1 -> N): run shared sanitizer (strip CA/godRays, remap removed scenes, enforce >= 45s dwell floor).
  const sanitized = sanitizePresetV71(preset, { upgradeLockedSafe: schema < 6.8 });
  preset = sanitized.preset;
  if (sanitized.changed) migrated = true;
  if (typeof preset.visual?.alwaysLit !== "boolean") {
    preset = {
      ...preset,
      visual: { ...preset.visual, alwaysLit: true },
    };
    migrated = true;
  }
  return { preset, migrated, forcedNeon, blood };
}

/** Reads the current storage key, falling back to the newest legacy key. Returns null when none is usable. */
export function loadStoredState(storage) {
  for (const key of [STORAGE_KEY, ...LEGACY_STORAGE_KEYS]) {
    let raw = null;
    try {
      raw = storage.getItem(key);
    } catch {
      return null;
    }
    if (!raw) continue;
    const result = migrateStoredPayload(raw);
    if (result) {
      let preset = result.preset;
      let migrated = result.migrated;
      try {
        if (storage.getItem(V4_NEON_FLAG) !== "1") {
          if (preset.visual.paletteId === "copper-teal") {
            preset = {
              ...preset,
              visual: { ...preset.visual, paletteId: "neon-tunnel", hueShift: 0 },
            };
            migrated = true;
          }
          storage.setItem(V4_NEON_FLAG, "1");
        }
      } catch {
        // Storage can be read-only; the current session can still use the migrated preset.
      }
      // ZUR v9.0.1: One-time migration from v9.0 localStorage to Always Lit ON (preserving gain/preAmp + all user toggles).
      try {
        if (storage.getItem(V901_ALWAYS_LIT_FLAG) !== "1") {
          if (preset.visual?.alwaysLit !== true) {
            preset = {
              ...preset,
              visual: { ...preset.visual, alwaysLit: true },
            };
            migrated = true;
          }
          storage.setItem(V901_ALWAYS_LIT_FLAG, "1");
        }
      } catch {
        // Read-only storage fallback: keep session preset usable.
      }
      return { ...result, preset, migrated, key };
    }
  }
  return null;
}

function rejectExecutable(value, path, errors) {
  if (typeof value === "function" || typeof value === "symbol") {
    errors.push(`${path} must be JSON data`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => rejectExecutable(entry, `${path}[${index}]`, errors));
    return;
  }
  if (isObject(value)) {
    for (const [key, entry] of Object.entries(value)) {
      rejectExecutable(entry, `${path}.${key}`, errors);
    }
  }
}

function numberIn(value, min, max, path, errors) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    errors.push(`${path} must be a finite number from ${min} to ${max}`);
  }
}

export function validatePreset(input) {
  const errors = [];
  rejectExecutable(input, "preset", errors);
  if (!isObject(input)) {
    return { ok: false, errors: ["preset must be a JSON object"] };
  }
  if (input.schemaVersion !== SCHEMA_VERSION) errors.push("schemaVersion must be 1");
  if (typeof input.sceneId !== "string" || input.sceneId.length === 0) errors.push("sceneId is required");
  else if (!SCENE_IDS.includes(input.sceneId)) errors.push(`sceneId must be one of ${SCENE_IDS.join(", ")}`);
  if (typeof input.sceneVersion !== "number" || !Number.isFinite(input.sceneVersion)) {
    errors.push("sceneVersion must be a finite number");
  }
  if (input.name != null && typeof input.name !== "string") errors.push("name must be a string");

  const audio = input.audio;
  if (!isObject(audio)) {
    errors.push("audio is required");
  } else {
    if (!INPUT_MODES.includes(audio.inputMode)) errors.push(`audio.inputMode must be one of ${INPUT_MODES.join(", ")}`);
    if (typeof audio.suppressLocalAudio !== "boolean") errors.push("audio.suppressLocalAudio must be boolean");
    if (typeof audio.includeSystemAudio !== "boolean") errors.push("audio.includeSystemAudio must be boolean");
    numberIn(audio.preAmpGain, 1, 25, "audio.preAmpGain", errors);
    numberIn(audio.masterGain, 0.01, 8, "audio.masterGain", errors);
    if (!isObject(audio.bandGain)) {
      errors.push("audio.bandGain is required");
    } else {
      for (const key of BAND_KEYS) {
        numberIn(audio.bandGain[key], 0, 8, `audio.bandGain.${key}`, errors);
      }
    }
    numberIn(audio.attackMs, 1, 500, "audio.attackMs", errors);
    numberIn(audio.releaseMs, 1, 2000, "audio.releaseMs", errors);
    if (audio.fftSize != null && !FFT_SIZES.includes(audio.fftSize)) {
      errors.push("audio.fftSize must be 1024, 2048, or 4096");
    }
    if (audio.noiseGateThreshold != null) numberIn(audio.noiseGateThreshold, 0, 1, "audio.noiseGateThreshold", errors);
  }

  const visual = input.visual;
  if (!isObject(visual)) {
    errors.push("visual is required");
  } else {
    if (typeof visual.paletteId !== "string" || !PALETTE_IDS.includes(visual.paletteId)) {
      errors.push(`visual.paletteId must be one of ${PALETTE_IDS.join(", ")}`);
    }
    numberIn(visual.hueShift, -1, 1, "visual.hueShift", errors);
    if (visual.hueCycleSpeed != null) numberIn(visual.hueCycleSpeed, 0, 1, "visual.hueCycleSpeed", errors);
    numberIn(visual.bloom, 0, 1, "visual.bloom", errors);
    numberIn(visual.trailHalfLifeMs, 1, 5000, "visual.trailHalfLifeMs", errors);
    numberIn(visual.cameraShake, 0, 1, "visual.cameraShake", errors);
    numberIn(visual.complexity, 0.25, 1, "visual.complexity", errors);
    if (visual.gain != null) numberIn(visual.gain, 0.1, 5, "visual.gain", errors);
    if (visual.width != null) numberIn(visual.width, 320, 3840, "visual.width", errors);
    if (visual.height != null) numberIn(visual.height, 180, 2160, "visual.height", errors);
    if (visual.fps != null) numberIn(visual.fps, 1, 120, "visual.fps", errors);
    if (visual.qualityTier != null && typeof visual.qualityTier !== "string") {
      errors.push("visual.qualityTier must be a string");
    }
    if (visual.cameraMode != null && !["static", "orbit-3d", "tunnel-fly", "beat-bank"].includes(visual.cameraMode)) {
      errors.push('visual.cameraMode must be "static", "orbit-3d", "tunnel-fly", or "beat-bank"');
    }
    if (visual.vjAutopilot != null && typeof visual.vjAutopilot !== "boolean") {
      errors.push("visual.vjAutopilot must be boolean");
    }
    if (visual.fpsGovernor != null && typeof visual.fpsGovernor !== "boolean") {
      errors.push("visual.fpsGovernor must be boolean");
    }
    if (visual.alwaysLit != null && typeof visual.alwaysLit !== "boolean") {
      errors.push("visual.alwaysLit must be boolean");
    }
  }

  if (input.particles != null) {
    const particles = input.particles;
    if (!isObject(particles)) {
      errors.push("particles must be an object");
    } else {
      if (!FLOW_MODES.includes(particles.flowMode)) errors.push(`particles.flowMode must be one of ${FLOW_MODES.join(", ")}`);
      if (!PARTICLE_SHAPES.includes(particles.shape)) errors.push(`particles.shape must be one of ${PARTICLE_SHAPES.join(", ")}`);
      numberIn(particles.particleSize, PARTICLE_SIZE_RANGE[0], PARTICLE_SIZE_RANGE[1], "particles.particleSize", errors);
      if (!KALEIDO_SEGMENTS.includes(particles.kaleidoSegments)) {
        errors.push(`particles.kaleidoSegments must be one of ${KALEIDO_SEGMENTS.join(", ")}`);
      }
      if (typeof particles.kaleidoSpin !== "boolean") errors.push("particles.kaleidoSpin must be boolean");
      if (!COUNT_TIERS.includes(particles.particleCountTier)) {
        errors.push(`particles.particleCountTier must be one of ${COUNT_TIERS.join(", ")}`);
      }
      if (typeof particles.densityAutoScale !== "boolean") errors.push("particles.densityAutoScale must be boolean");
      numberIn(particles.trailLength, TRAIL_LENGTH_RANGE[0], TRAIL_LENGTH_RANGE[1], "particles.trailLength", errors);
      if (!TRAIL_TYPES.includes(particles.trailType)) errors.push(`particles.trailType must be one of ${TRAIL_TYPES.join(", ")}`);
      if (!FORMATION_TYPES.includes(particles.formationType)) {
        errors.push(`particles.formationType must be one of ${FORMATION_TYPES.join(", ")}`);
      }
      if (!OSCILLATION_TYPES.includes(particles.oscillationType)) {
        errors.push(`particles.oscillationType must be one of ${OSCILLATION_TYPES.join(", ")}`);
      }
      numberIn(particles.oscillationAmount, OSCILLATION_AMOUNT_RANGE[0], OSCILLATION_AMOUNT_RANGE[1], "particles.oscillationAmount", errors);
      numberIn(particles.oscillationSpeed, OSCILLATION_SPEED_RANGE[0], OSCILLATION_SPEED_RANGE[1], "particles.oscillationSpeed", errors);
      if (!PULSE_LAYOUTS.includes(particles.pulseLayout)) errors.push(`particles.pulseLayout must be one of ${PULSE_LAYOUTS.join(", ")}`);
      if (!PARTICLE_STYLES.includes(particles.particleStyle)) {
        errors.push(`particles.particleStyle must be one of ${PARTICLE_STYLES.join(", ")}`);
      }
      if (!COLOR_PALETTES.includes(particles.colorPalette)) {
        errors.push(`particles.colorPalette must be one of ${COLOR_PALETTES.join(", ")}`);
      }
      if (!KINETIC_MODES.includes(particles.kineticMode)) {
        errors.push(`particles.kineticMode must be one of ${KINETIC_MODES.join(", ")}`);
      }
      numberIn(particles.reactivityGain, REACTIVITY_GAIN_RANGE[0], REACTIVITY_GAIN_RANGE[1], "particles.reactivityGain", errors);
      if (particles.reactivityMode != null && !REACTIVITY_MODES.includes(particles.reactivityMode)) {
        errors.push(`particles.reactivityMode must be one of ${REACTIVITY_MODES.join(", ")}`);
      }
      numberIn(particles.cameraZoom, CAMERA_ZOOM_RANGE[0], CAMERA_ZOOM_RANGE[1], "particles.cameraZoom", errors);
      if (particles.attractorText != null && (typeof particles.attractorText !== "string" || particles.attractorText.length > 64)) {
        errors.push("particles.attractorText must be a string of at most 64 characters");
      }
    }
  }

  if (input.deck != null) {
    const deck = input.deck;
    if (!isObject(deck)) errors.push("deck must be an object");
    else {
      if (deck.quickPreset != null && !QUICK_PRESET_IDS.includes(deck.quickPreset)) {
        errors.push(`deck.quickPreset must be one of ${QUICK_PRESET_IDS.join(", ")}`);
      }
      if (deck.runtimeProfile != null && !RUNTIME_PROFILES.includes(deck.runtimeProfile)) {
        errors.push(`deck.runtimeProfile must be one of ${RUNTIME_PROFILES.join(", ")}`);
      }
      if (deck.directorMode != null && !["chill", "club", "chaos", "manual"].includes(deck.directorMode)) {
        errors.push('deck.directorMode must be "chill", "club", "chaos", or "manual"');
      }
      if (deck.milkdropPresetId != null && typeof deck.milkdropPresetId !== "string") {
        errors.push("deck.milkdropPresetId must be a string");
      }
    }
  }

  const transition = input.transition;
  if (!isObject(transition)) {
    errors.push("transition is required");
  } else {
    if (transition.mode !== "timer-then-onset") errors.push('transition.mode must be "timer-then-onset"');
    numberIn(transition.minimumDwellSeconds, 45, 600, "transition.minimumDwellSeconds", errors);
    numberIn(transition.blendSeconds, 0, 30, "transition.blendSeconds", errors);
  }

  if (errors.length > 0) return { ok: false, errors };
  const clean = JSON.parse(JSON.stringify(input));
  if (isObject(clean.visual)) {
    delete clean.visual.chromaticAberration;
    delete clean.visual.godRays;
  }
  if (clean.sceneId === BUTTERCHURN_SCENE_ID) {
    clean.deck = {
      ...(isObject(clean.deck) ? clean.deck : {}),
      milkdropPresetId: MILKDROP_PRESET_IDS.includes(clean.deck?.milkdropPresetId)
        ? clean.deck.milkdropPresetId
        : DEFAULT_MILKDROP_PRESET_ID,
    };
  } else if (isObject(clean.deck) && "milkdropPresetId" in clean.deck && !MILKDROP_PRESET_IDS.includes(clean.deck.milkdropPresetId)) {
    clean.deck.milkdropPresetId = DEFAULT_MILKDROP_PRESET_ID;
  }
  return { ok: true, errors: [], preset: clean };
}

export class AppState {
  constructor(preset = MODE_A_PRESET) {
    const initial = validatePreset(preset);
    if (!initial.ok) {
      throw new Error(initial.errors.join("; "));
    }
    this.preset = initial.preset;
    delete this.preset.hud;
    this.status = {
      wakeLock: "off",
      capture: "idle",
      webgl: "pending",
      fps: 0,
    };
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(type) {
    for (const listener of this.listeners) listener(type, this);
  }

  setStatus(partial) {
    this.status = { ...this.status, ...partial };
    this.emit("status");
  }

  replacePreset(preset) {
    const result = validatePreset(preset);
    if (!result.ok) return result;
    // ZUR-GH-013: no tab constraints. The value the user picked is the value that is kept (legacy hud state is dropped).
    delete result.preset.hud;
    this.preset = result.preset;
    this.emit("preset");
    return result;
  }

  updatePreset(mutate) {
    const draft = JSON.parse(JSON.stringify(this.preset));
    mutate(draft);
    return this.replacePreset(draft);
  }

  get stage3() {
    return stage3View(this.preset);
  }

  exportPreset() {
    return JSON.stringify(this.preset, null, 2);
  }

  importPreset(json) {
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, errors: ["preset JSON could not be parsed"] };
    }
    // Stage 2 presets lack the Stage 3 keys (and use `countTier`); fill them from defaults.
    if (isObject(parsed) && isObject(parsed.particles)) parsed.particles = normalizeParticles(parsed.particles);
    // ZUR v7.1: run the same shared sanitizer as localStorage migration on JSON preset import.
    const sanitized = sanitizePresetV71(parsed, { upgradeLockedSafe: true }).preset;
    // ZUR v9.0.1: block imported presets from resetting the user's live Always Lit toggle.
    if (isObject(sanitized) && isObject(sanitized.visual)) {
      sanitized.visual.alwaysLit = this.preset?.visual?.alwaysLit !== false;
    }
    return this.replacePreset(sanitized);
  }
}
