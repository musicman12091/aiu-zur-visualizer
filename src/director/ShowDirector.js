/**
 * ZUR v9.0-D — Dual-Engine Broadcast Stage Show Director
 * (104 Standout Spectacle Looks + 6-Class Interleaving Shuffle-Bag + Phrase-Novelty Cuts; ZUR v9.1 adds 10 orbit-3d
 * formation looks: 6 [8k] line formations + 4 multi-tier ones).
 *
 * Interleaves across ZUR v9.0's active broadcast roster:
 *   - `butterchurn-milkdrop` (all 38 D3D11-sieved MilkDrop2 presets on Canvas A)
 *   - `diegetic-kintsugi-fluid` (Canvas B 2D EDT Brand SDF vortex fluid + 24k gold meniscus Voronoi)
 *   - `demoscene-kifs-laser` (Canvas B 40-step Dual-Distance KIFS obsidian reactor + Cauchy lasers)
 *   - `waveform-ribbon-tunnel` (Canvas B oblique 36-deg 3D cliffs + trebAtt/fluxHigh crest shimmer)
 *   - `orbit-3d` keepers (`particle-swarm-3d`, `megastructure-3d`, `pulse-field-3d` with `kaleidoSegments: 0`,
 *     covering <=0.55px Physarum darts, Physarum+AIU additive emblem, translucent 3D folded gyri Synapse Cortex,
 *     Neon Vortex, Gargantua, Mandelbulb, Ferrofluid, Living Galaxy, and 3D Chladni Wave Grid)
 *   - `kaleido` keepers (`kaleidoSegments` across 4, 6, 8, 12, 16)
 *
 * Guarantees NO TWO CONSECUTIVE LOOKS share a scene class (`butterchurn`, `kintsugi-fluid`, `kifs-laser`,
 * `ribbon-tunnel`, `kaleido`, `orbit-3d`), with zero repeats per cycle, zero seam duplicates, and
 * macro musical phrase-novelty cuts after the 45s hard dwell floor.
 */
import { COUNT_TIER_VALUES, normalizeParticles } from "../render/particleMath.js";
import {
  BUTTERCHURN_SCENE_ID,
  DEFAULT_MILKDROP_PRESET_ID,
  MILKDROP_PRESETS,
  MILKDROP_PRESET_IDS,
  formatMilkdropAuthorCredit,
  getMilkdropPresetMeta,
} from "../render/milkdropCatalog.js";

export const DIRECTOR_MODES = Object.freeze(["chill", "club", "chaos", "manual"]);
export const DIRECTOR_VIBES = Object.freeze(["chill", "club", "chaos"]);
export const LOOK_CATEGORIES = Object.freeze([
  "butterchurn",
  "kintsugi-fluid",
  "kifs-laser",
  "ribbon-tunnel",
  "kaleido",
  "orbit-3d",
]);
export const PURGED_TEXTBOOK_FORMATIONS = Object.freeze(["supernova-shell", "wormhole"]);
export const PURGED_TEXTBOOK_PULSE_LAYOUTS = Object.freeze(["geodesic-sphere", "band-clouds"]);
export const DIRECTOR_MAX_PARTICLE_SIZE = 0.55;
export const DIRECTOR_MAX_BLOOM = 0.14;
export const DIRECTOR_SAFE_TIERS = Object.freeze(["8k", "16k", "32k"]);

export const MINIMUM_DWELL_SECONDS = 45;
export const PHRASE_CUT_NOVELTY_THRESHOLD = 0.11;

export const VIBE_DWELL_SECONDS = Object.freeze({
  chaos: 45,
  club: 60,
  chill: 90,
});

export const VIBE_WINDOWS_SEC = Object.freeze({
  chaos: Object.freeze({ min: 45, max: 58 }),
  club: Object.freeze({ min: 60, max: 75 }),
  chill: Object.freeze({ min: 90, max: 112 }),
});

export function dwellForVibe(vibe) {
  const raw = VIBE_DWELL_SECONDS[vibe] ?? VIBE_DWELL_SECONDS.club;
  return Math.max(MINIMUM_DWELL_SECONDS, raw);
}

export const TRACK_CHANGE_SILENCE_SEC = 1.8;
export const STRONG_ONSET_THRESHOLD = 0.45;

export const STRUCTURED_NO_FLUID_FORMATIONS = Object.freeze([
  "neural-brain",
  "wormhole",
  "supermassive-blackhole",
]);

export const SAFE_CAMERA_VARIATIONS = Object.freeze(["orbit-3d", "tunnel-fly", "beat-bank"]);
const HUE_VARIATION_STEPS = Object.freeze([0.0, 0.11, -0.11, 0.22, -0.18, 0.31]);
const SIGNATURE_HUE_STEPS = Object.freeze([0.0, 0.02, -0.02, 0.03, -0.03]);

/** Classifies a look into one of the 6 interleaved broadcast stage scene classes. */
export function lookCategory(entry) {
  if (!entry) return "ribbon-tunnel";
  if (entry.sceneId === BUTTERCHURN_SCENE_ID) return "butterchurn";
  if (entry.sceneId === "diegetic-kintsugi-fluid") return "kintsugi-fluid";
  if (entry.sceneId === "demoscene-kifs-laser") return "kifs-laser";
  if (entry.sceneId === "waveform-ribbon-tunnel") return "ribbon-tunnel";
  return (entry.particles?.kaleidoSegments ?? 0) > 0 ? "kaleido" : "orbit-3d";
}

function look(id, vibe, name, sceneId, visual, particles, extra = {}) {
  const normVisual = {
    hueShift: 0.0,
    hueCycleSpeed: 0.0,
    bloom: 0.12,
    ...visual,
  };
  const normParticles = {
    particleCountTier: "16k",
    shape: "capsule",
    ...particles,
  };
  const built = {
    id,
    vibe,
    name,
    sceneId,
    visual: Object.freeze(normVisual),
    particles: Object.freeze(normParticles),
    ...(extra.milkdropPresetId ? {
      milkdropPresetId: extra.milkdropPresetId,
      milkdropTitle: extra.milkdropTitle || name,
      milkdropAuthor: extra.milkdropAuthor || "MilkDrop",
    } : {}),
  };
  built.category = lookCategory(built);
  return Object.freeze(built);
}

function milkdropLook(vibe, indexInVibe, presetEntry, hueCycleSpeed = 0.0) {
  const credit = formatMilkdropAuthorCredit(presetEntry);
  const idxTag = String(indexInVibe + 1).padStart(2, "0");
  return look(
    `${vibe}-milkdrop-${idxTag}-${presetEntry.id.slice(0, 24)}`,
    vibe,
    `MilkDrop · ${presetEntry.title}`,
    BUTTERCHURN_SCENE_ID,
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed, bloom: 0.11 },
    {
      colorPalette: hueCycleSpeed > 0 ? "full-spectrum" : "true-neon",
      kaleidoSegments: 0,
      particleSize: 0.42,
    },
    {
      milkdropPresetId: presetEntry.id,
      milkdropTitle: presetEntry.title,
      milkdropAuthor: credit,
    },
  );
}

const CHILL_MILKDROP_LOOKS = MILKDROP_PRESETS.slice(0, 10).map((entry, idx) =>
  milkdropLook("chill", idx, entry, idx % 3 === 1 ? 0.06 : 0.0),
);
const CLUB_MILKDROP_LOOKS = MILKDROP_PRESETS.slice(10, 23).map((entry, idx) =>
  milkdropLook("club", idx, entry, idx % 2 === 1 ? 0.08 : 0.0),
);
const CHAOS_MILKDROP_LOOKS = MILKDROP_PRESETS.slice(23, 38).map((entry, idx) =>
  milkdropLook("chaos", idx, entry, idx % 2 === 1 ? 0.11 : 0.0),
);

export const CURATED_LOOKS = Object.freeze([
  // ==================== CHILL (27 looks: 90s dwell | 10 butterchurn, 2 kintsugi-fluid, 2 kifs-laser, 2 ribbon, 7 orbit-3d, 4 kaleido) ====================
  ...CHILL_MILKDROP_LOOKS,
  look("chill-kintsugi-fluid-gold", "chill", "Diegetic 24k Kintsugi Magma", "diegetic-kintsugi-fluid",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-kintsugi-fluid-neon", "chill", "Bioluminescent Kintsugi Plume", "diegetic-kintsugi-fluid",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.05, bloom: 0.10 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-kifs-laser-cyan", "chill", "Obsidian KIFS Laser Sanctuary", "demoscene-kifs-laser",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.05, bloom: 0.10 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-kifs-laser-gold", "chill", "AIU Subterranean Gold KIFS Vault", "demoscene-kifs-laser",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-ribbon-aloboi", "chill", "Aloboi Electric Cliff Tunnel", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "true-neon", shape: "capsule", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-ribbon-kintsugi", "chill", "AIU Kintsugi Gold Cliffs", "waveform-ribbon-tunnel",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "golden-cortex", shape: "capsule", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-galaxy-orbit", "chill", "Living Spiral Galaxy", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { formationType: "living-galaxy", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "golden-cortex",
      kineticMode: "off", trailType: "comet", trailLength: 0.15, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.45, oscillationSpeed: 0.85, particleSize: 0.42, cameraZoom: 1.05 }),
  look("chill-brain-lucid", "chill", "Lucid Neural Connectome", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { formationType: "neural-brain", flowMode: "physarum", shape: "capsule", particleStyle: "synapse-node", colorPalette: "golden-cortex",
      kineticMode: "synapse-cascade", trailType: "none", trailLength: 0.0, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.35, oscillationSpeed: 0.8, particleSize: 0.38, cameraZoom: 1.0 }),
  look("chill-gargantua-orbit", "chill", "Event Horizon Drift", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { formationType: "supermassive-blackhole", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "golden-cortex",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 0.85, particleSize: 0.40, cameraZoom: 1.0 }),
  look("chill-vortex-velvet", "chill", "Velvet Neon Vortex Drift", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.05, bloom: 0.10 },
    { formationType: "neon-tunnel", flowMode: "murmuration", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "wave", oscillationAmount: 0.4, oscillationSpeed: 0.85, particleSize: 0.40, cameraZoom: 1.05 }),
  // ZUR v9.1 formations (orbit-3d). [8k] looks declare the 8k tier (8,192 agents = 256 KB of sim state).
  look("chill-dna-helix", "chill", "Double Helix DNA Drift", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.05, bloom: 0.10 },
    { formationType: "double-helix-dna", particleCountTier: "8k", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "true-neon", kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.3, oscillationSpeed: 0.85, particleSize: 0.42, cameraZoom: 1.0 }),
  look("chill-mobius-loop", "chill", "Mobius Infinity Loop", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { formationType: "mobius-infinity-ribbon", particleCountTier: "8k", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "golden-cortex", kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.3, oscillationSpeed: 0.85, particleSize: 0.42, cameraZoom: 1.0 }),
  look("chill-chladni-membrane", "chill", "Chladni Cymatic Membrane", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { formationType: "chladni-cymatic-plate", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "true-neon", kineticMode: "off", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.3, oscillationSpeed: 0.85, particleSize: 0.42, cameraZoom: 1.0 }),
  look("chill-ferro-kaleido4", "chill", "4x Ferrofluid Lotus", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.06, bloom: 0.11 },
    { formationType: "harmonic-ferrofluid", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "full-spectrum",
      kineticMode: "off", trailType: "ribbon", trailLength: 0.22, kaleidoSegments: 4, kaleidoSpin: false,
      oscillationType: "wave", oscillationAmount: 0.4, oscillationSpeed: 0.8, particleSize: 0.42, cameraZoom: 1.0 }),
  look("chill-rings-kaleido6", "chill", "6x Velvet Polygon Mandala", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.04, hueCycleSpeed: 0.05, bloom: 0.10 },
    { formationType: "polygon-rings", flowMode: "murmuration", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "wave", oscillationAmount: 0.45, oscillationSpeed: 0.85, particleSize: 0.40, cameraZoom: 1.0 }),
  look("chill-physarum-kaleido8", "chill", "8x Physarum Neural Tapestry", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.04, hueCycleSpeed: 0.05, bloom: 0.10 },
    { formationType: "free-3d", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.16, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "wave", oscillationAmount: 0.45, oscillationSpeed: 0.85, particleSize: 0.40, cameraZoom: 1.0 }),
  look("chill-mega-kaleido12", "chill", "12x Obsidian Fractal Mirror", "megastructure-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { formationType: "fractal-core", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "golden-cortex",
      kineticMode: "off", trailType: "comet", trailLength: 0.12, kaleidoSegments: 12, kaleidoSpin: false,
      oscillationType: "off", particleSize: 0.38, cameraZoom: 1.0 }),

  // ==================== CLUB (36 looks: 60s dwell | 13 butterchurn, 3 kintsugi-fluid, 3 kifs-laser, 3 ribbon, 10 orbit-3d, 4 kaleido) ====================
  ...CLUB_MILKDROP_LOOKS,
  look("club-kintsugi-fluid-monolith", "club", "AIU Diegetic Kintsugi Fluid", "diegetic-kintsugi-fluid",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-kintsugi-fluid-neon", "club", "Cyan-Violet Vortex Monolith", "diegetic-kintsugi-fluid",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-kintsugi-fluid-hueshift", "club", "Prismatic Kintsugi Fault Plume", "diegetic-kintsugi-fluid",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.08, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-kifs-laser-reactor", "club", "Demoscene KIFS Laser Reactor", "demoscene-kifs-laser",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-kifs-laser-gold", "club", "AIU Brutalist 24k KIFS Nave", "demoscene-kifs-laser",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-kifs-laser-hueshift", "club", "Prismatic Cauchy Laser Cathedral", "demoscene-kifs-laser",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.08, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-ribbon-prismatic", "club", "Prismatic Hue-Shift Cliff Tunnel", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.08, bloom: 0.12 },
    { colorPalette: "full-spectrum", shape: "capsule", trailType: "electric", trailLength: 0.15, kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-ribbon-crimson", "club", "Crimson Kintsugi Cliff Drive", "waveform-ribbon-tunnel",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "crimson-pulse", shape: "capsule", trailType: "electric", trailLength: 0.15, kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-ribbon-silver", "club", "Silver Scope Cliff Wall", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "white-static", shape: "capsule", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, particleSize: 0.40 }),
  look("club-neon-vortex", "club", "Neon Vortex", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.07, bloom: 0.12 },
    { formationType: "neon-tunnel", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.1, particleSize: 0.42, cameraZoom: 1.05 }),
  look("club-physarum-slime", "club", "Physarum Neural Dart Swarm", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.07, bloom: 0.11 },
    { formationType: "free-3d", flowMode: "physarum", shape: "dart", particleStyle: "dart3d", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.24, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "wave", oscillationAmount: 0.45, oscillationSpeed: 1.0, particleSize: 0.44, cameraZoom: 1.0 }),
  look("club-brain-orbit", "club", "Synapse Cortex Orbit", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { formationType: "neural-brain", flowMode: "physarum", shape: "capsule", particleStyle: "synapse-node", colorPalette: "golden-cortex",
      kineticMode: "synapse-cascade", trailType: "comet", trailLength: 0.10, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 1.0, particleSize: 0.40, cameraZoom: 1.0 }),
  look("club-mega-orbit", "club", "Mandelbulb Core Orbit", "megastructure-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.08, bloom: 0.12 },
    { formationType: "fractal-core", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 1.0, particleSize: 0.40, cameraZoom: 1.0 }),
  look("club-logo-underground", "club", "AI: UNDERGROUND Neon Beacon", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { formationType: "logo-attractor", attractorText: "AI: UNDERGROUND", flowMode: "physarum", shape: "capsule",
      particleStyle: "crisp-dot", colorPalette: "golden-cortex", kineticMode: "off", trailType: "comet", trailLength: 0.10,
      kaleidoSegments: 0, kaleidoSpin: false, oscillationType: "off", oscillationAmount: 0.2, oscillationSpeed: 1.0,
      particleSize: 0.40, cameraZoom: 1.0 }),
  look("club-gargantua-crimson", "club", "Gargantua Accretion Orbit", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "supermassive-blackhole", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "crimson-pulse",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.15, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.0, particleSize: 0.42, cameraZoom: 1.0 }),
  // ZUR v9.1 formations (orbit-3d).
  look("club-trefoil-knot", "club", "Trefoil Laser Knot", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.07, bloom: 0.12 },
    { formationType: "trefoil-torus-knot", particleCountTier: "8k", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "true-neon", kineticMode: "off", trailType: "electric", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 1.0, particleSize: 0.44, cameraZoom: 1.0 }),
  look("club-lissajous-scope", "club", "3D Lissajous Scope", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.08, bloom: 0.12 },
    { formationType: "lissajous-harmonograph", particleCountTier: "8k", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "full-spectrum", kineticMode: "off", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 1.0, particleSize: 0.44, cameraZoom: 1.0 }),
  look("club-merkaba-star", "club", "Sacred Merkaba", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { formationType: "sacred-merkaba", particleCountTier: "8k", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "true-neon", kineticMode: "off", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 1.0, particleSize: 0.44, cameraZoom: 1.0 }),
  look("club-gimbal-astrolabe", "club", "5-Band Gimbal Astrolabe", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { formationType: "hyperbolic-gyroscope", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "golden-cortex", kineticMode: "off", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 1.0, particleSize: 0.42, cameraZoom: 1.0 }),
  look("club-galaxy-kaleido12", "club", "12x Golden Spiral Mandala", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "living-galaxy", flowMode: "murmuration", shape: "capsule", particleStyle: "star-streak", colorPalette: "golden-cortex",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.16, kaleidoSegments: 12, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.55, oscillationSpeed: 1.2, particleSize: 0.44, cameraZoom: 1.0 }),
  look("club-ferro-kaleido6", "club", "6x Ferrofluid Kaleidoscope", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.09, bloom: 0.12 },
    { formationType: "harmonic-ferrofluid", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "electric", trailLength: 0.15, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.6, oscillationSpeed: 1.2, particleSize: 0.44, cameraZoom: 1.0 }),
  look("club-polygon-kaleido8", "club", "8x Dart Polygon Prism", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.10, bloom: 0.12 },
    { formationType: "polygon-rings", flowMode: "murmuration", shape: "dart", particleStyle: "dart3d", colorPalette: "full-spectrum",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.26, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.6, oscillationSpeed: 1.2, particleSize: 0.46, cameraZoom: 1.0 }),
  look("club-grid-kaleido4", "club", "4x Chladni Laser Wave Grid", "pulse-field-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.08, bloom: 0.12 },
    { pulseLayout: "wave-grid", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      trailType: "electric", trailLength: 0.14, kaleidoSegments: 4, kaleidoSpin: true, oscillationType: "pulse",
      particleSize: 0.44, cameraZoom: 1.0 }),

  // ==================== CHAOS (41 looks: 45s dwell | 15 butterchurn, 3 kintsugi-fluid, 3 kifs-laser, 3 ribbon, 11 orbit-3d, 6 kaleido) ====================
  ...CHAOS_MILKDROP_LOOKS,
  look("chaos-kintsugi-fluid-crimson", "chaos", "Crimson Magma Kintsugi Vortex", "diegetic-kintsugi-fluid",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { colorPalette: "crimson-pulse", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-kintsugi-fluid-platinum", "chaos", "Platinum Monolith Fault Storm", "diegetic-kintsugi-fluid",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "white-static", kaleidoSegments: 0, particleSize: 0.42 }),
  look("chaos-kintsugi-fluid-hyper", "chaos", "Hyper-Spectrum Kintsugi Spire Surge", "diegetic-kintsugi-fluid",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.13, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-kifs-laser-crimson", "chaos", "Crimson Laser Reactor Nave", "demoscene-kifs-laser",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { colorPalette: "crimson-pulse", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-kifs-laser-platinum", "chaos", "Platinum KIFS Obsidian Megastructure", "demoscene-kifs-laser",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "white-static", kaleidoSegments: 0, particleSize: 0.42 }),
  look("chaos-kifs-laser-overdrive", "chaos", "Hyper-Spectrum KIFS Laser Cathedral", "demoscene-kifs-laser",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.12, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-ribbon-aloboi", "chaos", "Aloboi Electric Topographic Cliffs", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { colorPalette: "true-neon", shape: "capsule", trailType: "electric", trailLength: 0.16, kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-ribbon-kintsugi", "chaos", "AIU Kintsugi Crimson Cliffs", "waveform-ribbon-tunnel",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { colorPalette: "golden-cortex", shape: "capsule", trailType: "electric", trailLength: 0.16, kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-ribbon-hyper-prism", "chaos", "Prismatic Spectrum Cliff Storm", "waveform-ribbon-tunnel",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.13, bloom: 0.12 },
    { colorPalette: "full-spectrum", shape: "capsule", trailType: "strobe", trailLength: 0.16, kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-neon-vortex-orbit", "chaos", "Hyper Neon Vortex Orbit", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.12, bloom: 0.13 },
    { formationType: "neon-tunnel", flowMode: "physarum", shape: "capsule", particleStyle: "star-streak", colorPalette: "true-neon",
      kineticMode: "accretion-warp", trailType: "electric", trailLength: 0.18, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "wave", oscillationAmount: 0.7, oscillationSpeed: 1.45, particleSize: 0.44, cameraZoom: 1.05 }),
  look("chaos-blackhole-singularity", "chaos", "Singularity Accretion Orbit", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "supermassive-blackhole", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "crimson-pulse",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.18, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "pulse", oscillationAmount: 0.65, oscillationSpeed: 1.4, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-brain-overclock", "chaos", "Golden Cortex Overclock", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "neural-brain", flowMode: "physarum", shape: "capsule", particleStyle: "synapse-node", colorPalette: "golden-cortex",
      kineticMode: "synapse-cascade", trailType: "electric", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.3, particleSize: 0.42, cameraZoom: 1.0 }),
  look("chaos-ferro-reactor", "chaos", "Macro Ferrofluid Spike Orbit", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.11, bloom: 0.13 },
    { formationType: "harmonic-ferrofluid", flowMode: "gas", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "shock-shatter", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "pulse", oscillationAmount: 0.85, oscillationSpeed: 1.6, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-physarum-fullbleed", "chaos", "Full-Bleed Physarum Neural Weave", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.10, bloom: 0.12 },
    { formationType: "free-3d", flowMode: "fish", shape: "dart", particleStyle: "dart3d", colorPalette: "true-neon",
      kineticMode: "shock-shatter", trailType: "strobe", trailLength: 0.18, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "bounce", oscillationAmount: 0.9, oscillationSpeed: 1.65, particleSize: 0.46, cameraZoom: 1.0 }),
  look("chaos-pulse-grid-orbit", "chaos", "3D Chladni Wave Grid Horizon", "pulse-field-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.09, bloom: 0.12 },
    { pulseLayout: "wave-grid", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      trailType: "electric", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false, oscillationType: "pulse",
      particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-mega-silver-orbit", "chaos", "Silver Mandelbulb Reactor", "megastructure-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { formationType: "fractal-core", flowMode: "physarum", shape: "dart", particleStyle: "dart3d", colorPalette: "white-static",
      kineticMode: "shock-shatter", trailType: "none", trailLength: 0.0, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", particleSize: 0.40, cameraZoom: 1.0 }),
  look("chaos-logo-zur", "chaos", "ZUR Monolith Attractor", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.10, bloom: 0.12 },
    { formationType: "logo-attractor", attractorText: "ZUR", flowMode: "murmuration", shape: "capsule",
      particleStyle: "synapse-node", colorPalette: "true-neon", kineticMode: "off", trailType: "comet", trailLength: 0.12,
      kaleidoSegments: 0, kaleidoSpin: false, oscillationType: "wave", oscillationAmount: 0.35, oscillationSpeed: 1.2,
      particleSize: 0.40, cameraZoom: 1.0 }),
  // ZUR v9.1 formations (orbit-3d).
  look("chaos-pulsar-dipole", "chaos", "Pulsar Dipole Field", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "bipolar-magnetic-dipole", particleCountTier: "8k", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "crimson-pulse", kineticMode: "off", trailType: "comet", trailLength: 0.2, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.3, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-lorenz-butterfly", "chaos", "Lorenz Butterfly", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.11, bloom: 0.12 },
    { formationType: "lorenz-strange-attractor", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "full-spectrum", kineticMode: "off", trailType: "comet", trailLength: 0.18, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.3, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-supercell-funnel", "chaos", "Supercell Vortex Funnel", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "vortex-tornado-funnel", flowMode: "fluid", shape: "capsule", particleStyle: "crisp-dot",
      colorPalette: "white-static", kineticMode: "off", trailType: "electric", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.3, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-galaxy-kaleido4", "chaos", "4x Spiral Galaxy Ribbon Weave", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.10, bloom: 0.12 },
    { formationType: "living-galaxy", flowMode: "fluid", shape: "capsule", particleStyle: "star-streak", colorPalette: "full-spectrum",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.34, kaleidoSegments: 4, kaleidoSpin: true,
      oscillationType: "wave", oscillationAmount: 0.75, oscillationSpeed: 1.45, particleSize: 0.46, cameraZoom: 1.05 }),
  look("chaos-brain-kaleido6", "chaos", "6x Crimson Synapse Mandala", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "neural-brain", flowMode: "physarum", shape: "capsule", particleStyle: "synapse-node", colorPalette: "crimson-pulse",
      kineticMode: "synapse-cascade", trailType: "strobe", trailLength: 0.16, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.35, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-fractal-kaleido8", "chaos", "8x Fractal Core Dart Storm", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.12, bloom: 0.12 },
    { formationType: "fractal-core", flowMode: "physarum", shape: "dart", particleStyle: "dart3d", colorPalette: "true-neon",
      kineticMode: "shock-shatter", trailType: "electric", trailLength: 0.18, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "bounce", oscillationAmount: 0.8, oscillationSpeed: 1.55, particleSize: 0.48, cameraZoom: 1.0 }),
  look("chaos-rings-kaleido12", "chaos", "12x Dart Prism Rings", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.14, bloom: 0.13 },
    { formationType: "polygon-rings", flowMode: "murmuration", shape: "dart", particleStyle: "dart3d", colorPalette: "full-spectrum",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.36, kaleidoSegments: 12, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.8, oscillationSpeed: 1.5, particleSize: 0.48, cameraZoom: 1.0 }),
  look("chaos-ferro-kaleido16", "chaos", "16x Ferrofluid Crown", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.13, bloom: 0.13 },
    { formationType: "harmonic-ferrofluid", flowMode: "physarum", shape: "capsule", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "ribbon-curtain", trailType: "comet", trailLength: 0.18, kaleidoSegments: 16, kaleidoSpin: true,
      oscillationType: "pulse", oscillationAmount: 0.85, oscillationSpeed: 1.65, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chaos-mega-kaleido6", "chaos", "6x Crimson Megastructure", "megastructure-3d",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { formationType: "fractal-core", flowMode: "physarum", shape: "dart", particleStyle: "dart3d", colorPalette: "crimson-pulse",
      kineticMode: "accretion-warp", trailType: "strobe", trailLength: 0.16, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "off", particleSize: 0.44, cameraZoom: 1.0 }),
]);

export function looksForVibe(vibe) {
  const v = DIRECTOR_VIBES.includes(vibe) ? vibe : "club";
  return CURATED_LOOKS.filter((entry) => entry.vibe === v);
}

/** Standard Fisher-Yates shuffle returning a fresh array. */
export function fisherYatesShuffle(items, rng = Math.random) {
  const arr = Array.from(items);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Builds a no-repeat, 6-category-interleaving Fisher-Yates shuffle bag for a deck:
 * - Every look in `items` is dealt exactly once per cycle (0 repeats).
 * - Guarantees NO TWO CONSECUTIVE LOOKS share a scene class (`butterchurn`, `kintsugi-fluid`,
 *   `kifs-laser`, `ribbon-tunnel`, `kaleido`, `orbit-3d`), both inside the cycle and across
 *   bag reshuffle seams.
 * - Explicitly prevents `bag[0].id === lastId` across bag boundaries.
 */
export function createShuffleBag(items, { lastId = null, lastCategory = null, rng = Math.random } = {}) {
  const list = Array.from(items);
  if (list.length <= 1) return list;

  const queues = new Map();
  for (const entry of fisherYatesShuffle(list, rng)) {
    const cat = lookCategory(entry);
    if (!queues.has(cat)) queues.set(cat, []);
    queues.get(cat).push(entry);
  }

  if (queues.size <= 1) {
    const bag = Array.from(queues.values())[0] || [];
    if (lastId != null && bag.length > 1 && bag[0]?.id === lastId) {
      const swapIdx = 1 + Math.floor(rng() * (bag.length - 1));
      const tmp = bag[0];
      bag[0] = bag[swapIdx];
      bag[swapIdx] = tmp;
    }
    return bag;
  }

  const initialCounts = new Map();
  const stepsSince = new Map();
  for (const [cat, q] of queues.entries()) {
    initialCounts.set(cat, q.length);
    stepsSince.set(cat, cat === lastCategory ? 0 : 2);
  }

  const total = list.length;
  const bag = [];
  let prevCat = lastCategory;

  for (let step = 0; step < total; step += 1) {
    const remainingTotal = total - step;
    const nonEmpty = [...queues.keys()].filter((cat) => queues.get(cat).length > 0);
    let candidates = nonEmpty.filter((cat) => cat !== prevCat);
    if (candidates.length === 0) candidates = nonEmpty;

    if (step === 0 && lastId != null) {
      for (const cat of candidates) {
        const q = queues.get(cat);
        if (q.length > 1 && q[0]?.id === lastId) {
          const swapIdx = 1 + Math.floor(rng() * (q.length - 1));
          const tmp = q[0];
          q[0] = q[swapIdx];
          q[swapIdx] = tmp;
        }
      }
      const nonDup = candidates.filter((cat) => queues.get(cat)[0]?.id !== lastId);
      if (nonDup.length > 0) candidates = nonDup;
    }

    // Anti-tail-clumping urgency guard: if any candidate holds >= half of remaining slots, schedule it now.
    const urgent = candidates.filter((cat) => queues.get(cat).length * 2 >= remainingTotal);
    const pool = urgent.length > 0 ? urgent : candidates;

    let bestCat = pool[0];
    let bestScore = -Infinity;
    for (const cat of pool) {
      const rem = queues.get(cat).length;
      const init = Math.max(1, initialCounts.get(cat) || 1);
      const since = Math.min(stepsSince.get(cat) || 0, 5);
      const score = urgent.length > 0
        ? rem * 10 + since + rng() * 0.25
        : (rem / init) + 0.36 * since + rng() * 0.12;
      if (score > bestScore) {
        bestScore = score;
        bestCat = cat;
      }
    }

    const picked = queues.get(bestCat).shift();
    bag.push(picked);
    prevCat = bestCat;
    for (const cat of queues.keys()) {
      stepsSince.set(cat, cat === bestCat ? 0 : (stepsSince.get(cat) || 0) + 1);
    }
  }

  return bag;
}

/**
 * Applies subtle safe per-visit micro-variation (hueShift offset, alternate cameraMode,
 * or kaleidoSpin toggle from safe allowlists) without mutating the base look or violating
 * safety invariants (particleSize, trailLength, signature palette fidelity, audio/gain/tier).
 */
export function applyVisitVariation(baseLook, visitIndex = 0, rng = Math.random, overrideMilkdropMeta = null) {
  if (!baseLook) return baseLook;
  if (visitIndex <= 0 && !overrideMilkdropMeta) return baseLook;

  const pal = baseLook.particles?.colorPalette;
  const isSignaturePalette = pal === "golden-cortex" || pal === "crimson-pulse" || pal === "white-static";
  const steps = isSignaturePalette ? SIGNATURE_HUE_STEPS : HUE_VARIATION_STEPS;
  const hueOffset = visitIndex > 0 ? steps[(visitIndex + Math.floor(rng() * steps.length)) % steps.length] : 0;
  const baseHue = Number(baseLook.visual?.hueShift ?? 0);
  const nextHue = Number(Math.max(-0.5, Math.min(0.5, baseHue + hueOffset)).toFixed(2));

  const nextVisual = { ...(baseLook.visual || {}), hueShift: nextHue };
  if (visitIndex > 0) {
    const curCamIdx = SAFE_CAMERA_VARIATIONS.indexOf(nextVisual.cameraMode || "orbit-3d");
    const camOffset = 1 + (visitIndex % (SAFE_CAMERA_VARIATIONS.length - 1));
    nextVisual.cameraMode = SAFE_CAMERA_VARIATIONS[(Math.max(0, curCamIdx) + camOffset) % SAFE_CAMERA_VARIATIONS.length];
  }

  const nextParticles = { ...(baseLook.particles || {}) };
  if (visitIndex > 0 && (nextParticles.kaleidoSegments ?? 0) > 0 && visitIndex % 2 === 1) {
    nextParticles.kaleidoSpin = !Boolean(nextParticles.kaleidoSpin);
  }

  const milkdropPatch = overrideMilkdropMeta ? {
    name: `MilkDrop · ${overrideMilkdropMeta.title}`,
    milkdropPresetId: overrideMilkdropMeta.id,
    milkdropTitle: overrideMilkdropMeta.title,
    milkdropAuthor: formatMilkdropAuthorCredit(overrideMilkdropMeta),
  } : {};

  return Object.freeze({
    ...baseLook,
    ...milkdropPatch,
    visual: Object.freeze(nextVisual),
    particles: Object.freeze(nextParticles),
    visitIndex,
  });
}

/**
 * Pure: applies a curated look onto a copy of preset.
 * NEVER mutates audio.*, visual.gain, resolution/FPS/qualityTier, or sub-32k particleCountTier
 * (while capping 64k+ tiers down to 16k and bloom <= 0.14 so FirePro V3900 runs 60 FPS chop-free).
 */
export function applyLookToPreset(preset, nextLook) {
  if (!preset || !nextLook) return preset;
  const preservedAlwaysLit = preset.visual?.alwaysLit !== false;
  const next = JSON.parse(JSON.stringify(preset));
  delete next.engine;
  next.sceneId = nextLook.sceneId || next.sceneId;
  next.name = "Show · " + nextLook.name;
  const lv = nextLook.visual || {};
  const curBloom = Number.isFinite(next.visual?.bloom) ? next.visual.bloom : 0.12;
  const nextBloom = Math.min(DIRECTOR_MAX_BLOOM, Number.isFinite(lv.bloom) ? lv.bloom : curBloom);
  next.visual = {
    ...next.visual,
    ...(lv.cameraMode != null ? { cameraMode: lv.cameraMode } : {}),
    ...(lv.hueShift != null ? { hueShift: lv.hueShift } : {}),
    hueCycleSpeed: Number.isFinite(lv.hueCycleSpeed) ? Math.max(0, Math.min(1, lv.hueCycleSpeed)) : 0,
    bloom: nextBloom,
    alwaysLit: preservedAlwaysLit,
  };
  delete next.visual.chromaticAberration;
  delete next.visual.godRays;

  const prevDeck = next.deck && typeof next.deck === "object" && !Array.isArray(next.deck)
    ? { ...next.deck }
    : {};
  if (next.sceneId === BUTTERCHURN_SCENE_ID) {
    const validId = MILKDROP_PRESET_IDS.includes(nextLook.milkdropPresetId)
      ? nextLook.milkdropPresetId
      : (MILKDROP_PRESET_IDS.includes(prevDeck.milkdropPresetId) ? prevDeck.milkdropPresetId : DEFAULT_MILKDROP_PRESET_ID);
    next.deck = {
      ...prevDeck,
      quickPreset: "butterchurn",
      milkdropPresetId: validId,
    };
  } else {
    if (prevDeck.quickPreset === "butterchurn") {
      prevDeck.quickPreset = null;
    }
    if ("milkdropPresetId" in prevDeck && !MILKDROP_PRESET_IDS.includes(prevDeck.milkdropPresetId)) {
      prevDeck.milkdropPresetId = DEFAULT_MILKDROP_PRESET_ID;
    }
    next.deck = prevDeck;
  }

  const lp = nextLook.particles || {};
  const {
    particleCountTier: lookTier,
    densityAutoScale: _ignoredAuto,
    reactivityMode: _ignoredReactivityMode,
    reactivityGain: _ignoredReactivityGain,
    ...safeParticlePatch
  } = lp;
  const existingTier = next.particles?.particleCountTier;
  const existingCount = COUNT_TIER_VALUES[existingTier] || 0;
  const preservedTier = existingTier && existingCount > 0 && existingCount <= 32768
    ? existingTier
    : (DIRECTOR_SAFE_TIERS.includes(lookTier) ? lookTier : "16k");

  next.particles = normalizeParticles({
    ...(next.particles || {}),
    ...safeParticlePatch,
    particleSize: Number.isFinite(safeParticlePatch.particleSize)
      ? Math.min(DIRECTOR_MAX_PARTICLE_SIZE, safeParticlePatch.particleSize)
      : Math.min(DIRECTOR_MAX_PARTICLE_SIZE, next.particles?.particleSize ?? 0.44),
    particleCountTier: preservedTier,
  });
  return next;
}

export class ShowDirector {
  constructor({
    mode = "club",
    hold = false,
    minimumDwellSeconds = MINIMUM_DWELL_SECONDS,
    onApplyLook = null,
    onStatusChange = null,
    rng = Math.random,
  } = {}) {
    this.mode = DIRECTOR_MODES.includes(mode) ? mode : "club";
    this.vibe = DIRECTOR_VIBES.includes(this.mode) ? this.mode : "club";
    this.hold = Boolean(hold);
    this.minimumDwellSeconds = Math.max(
      MINIMUM_DWELL_SECONDS,
      Number.isFinite(minimumDwellSeconds) ? minimumDwellSeconds : MINIMUM_DWELL_SECONDS,
    );
    this.onApplyLook = onApplyLook;
    this.onStatusChange = onStatusChange;
    this.rng = typeof rng === "function" ? rng : Math.random;
    this.bags = { chill: [], club: [], chaos: [] };
    this.lastIdByVibe = { chill: null, club: null, chaos: null };
    this.lastCategoryByVibe = { chill: null, club: null, chaos: null };
    this.milkdropBag = [];
    this.lastMilkdropPresetId = null;
    this.visitCounts = new Map();
    this.activeLook = this._drawFromBag(this.vibe);
    this.elapsedSec = 0;
    this.silenceSec = 0;
    this.trackChangeArmed = false;
    this.transitionCount = 0;
  }

  _drawNextMilkdropMeta() {
    if (this.milkdropBag.length === 0) {
      const shuffled = fisherYatesShuffle(MILKDROP_PRESETS, this.rng);
      if (this.lastMilkdropPresetId && shuffled.length > 1 && shuffled[0]?.id === this.lastMilkdropPresetId) {
        const swapIdx = 1 + Math.floor(this.rng() * (shuffled.length - 1));
        const tmp = shuffled[0];
        shuffled[0] = shuffled[swapIdx];
        shuffled[swapIdx] = tmp;
      }
      this.milkdropBag = shuffled;
    }
    const picked = this.milkdropBag.shift() || MILKDROP_PRESETS[0];
    this.lastMilkdropPresetId = picked.id;
    return picked;
  }

  _drawFromBag(vibe) {
    const v = DIRECTOR_VIBES.includes(vibe) ? vibe : "club";
    if (!this.bags[v] || this.bags[v].length === 0) {
      this.bags[v] = createShuffleBag(looksForVibe(v), {
        lastId: this.lastIdByVibe[v],
        lastCategory: this.lastCategoryByVibe[v],
        rng: this.rng,
      });
    }
    const base = this.bags[v].shift();
    const visits = this.visitCounts.get(base.id) || 0;
    this.visitCounts.set(base.id, visits + 1);
    this.lastIdByVibe[v] = base.id;
    this.lastCategoryByVibe[v] = lookCategory(base);

    let overrideMilkdropMeta = null;
    if (base.sceneId === BUTTERCHURN_SCENE_ID) {
      if (visits === 0 && base.milkdropPresetId) {
        this.lastMilkdropPresetId = base.milkdropPresetId;
      } else {
        overrideMilkdropMeta = this._drawNextMilkdropMeta();
      }
    }
    return applyVisitVariation(base, visits, this.rng, overrideMilkdropMeta);
  }

  _windowForVibe(vibe = this.vibe) {
    const win = VIBE_WINDOWS_SEC[vibe] || VIBE_WINDOWS_SEC.club;
    const min = Math.max(MINIMUM_DWELL_SECONDS, this.minimumDwellSeconds, win.min);
    const max = Math.max(min + 10, win.max);
    return { min, max };
  }

  setMode(mode, { applyImmediately = true } = {}) {
    if (!DIRECTOR_MODES.includes(mode)) return this.getStatus();
    this.mode = mode;
    if (DIRECTOR_VIBES.includes(mode)) {
      this.vibe = mode;
      this.activeLook = this._drawFromBag(mode);
      this.elapsedSec = 0;
      this.silenceSec = 0;
      this.trackChangeArmed = false;
      if (applyImmediately) {
        this.transitionCount += 1;
        this.onApplyLook?.(this.activeLook, "mode");
      }
    }
    this.onStatusChange?.(this.getStatus());
    return this.getStatus();
  }

  setHold(hold) {
    this.hold = Boolean(hold);
    this.onStatusChange?.(this.getStatus());
    return this.getStatus();
  }

  nextLook({ reason = "manual-next" } = {}) {
    this.activeLook = this._drawFromBag(this.vibe);
    this.elapsedSec = 0;
    this.silenceSec = 0;
    this.trackChangeArmed = false;
    this.transitionCount += 1;
    this.onApplyLook?.(this.activeLook, reason);
    this.onStatusChange?.(this.getStatus());
    return this.activeLook;
  }

  /** Directly activates a specific curated look (by ID or look object) and notifies `onApplyLook`. */
  selectLook(lookIdOrEntry, { reason = "select" } = {}) {
    const target = typeof lookIdOrEntry === "string"
      ? CURATED_LOOKS.find((entry) => entry.id === lookIdOrEntry) || null
      : (lookIdOrEntry && typeof lookIdOrEntry === "object" ? lookIdOrEntry : null);
    if (!target) return this.activeLook;
    this.activeLook = target;
    this.lastIdByVibe[this.vibe] = target.id;
    this.lastCategoryByVibe[this.vibe] = lookCategory(target);
    if (target.sceneId === BUTTERCHURN_SCENE_ID && target.milkdropPresetId) {
      this.lastMilkdropPresetId = target.milkdropPresetId;
    }
    this.elapsedSec = 0;
    this.silenceSec = 0;
    this.trackChangeArmed = false;
    this.transitionCount += 1;
    this.onApplyLook?.(this.activeLook, reason);
    this.onStatusChange?.(this.getStatus());
    return this.activeLook;
  }

  /**
   * Aligns `activeLook` metadata with an externally selected `preset` (HUD engine/preset picker or URL preset)
   * without re-triggering `onApplyLook`, keeping `director` status and `dualCanvas` 100% consistent.
   */
  syncFromPreset(preset) {
    if (!preset || typeof preset !== "object") return this.getStatus();
    if (preset.sceneId === BUTTERCHURN_SCENE_ID) {
      const meta = getMilkdropPresetMeta(preset.deck?.milkdropPresetId);
      if (this.activeLook?.sceneId === BUTTERCHURN_SCENE_ID && this.activeLook?.milkdropPresetId === meta.id) {
        return this.getStatus();
      }
      const matched = CURATED_LOOKS.find((entry) => entry.milkdropPresetId === meta.id);
      this.activeLook = matched || Object.freeze({
        id: `milkdrop-${meta.id}`,
        vibe: this.vibe,
        name: `MilkDrop · ${meta.title}`,
        sceneId: BUTTERCHURN_SCENE_ID,
        category: "butterchurn",
        milkdropPresetId: meta.id,
        milkdropTitle: meta.title,
        milkdropAuthor: formatMilkdropAuthorCredit(meta),
        visual: Object.freeze({ ...(preset.visual || {}) }),
        particles: Object.freeze({ ...(preset.particles || {}) }),
      });
      this.lastMilkdropPresetId = meta.id;
      this.lastCategoryByVibe[this.vibe] = "butterchurn";
      this.onStatusChange?.(this.getStatus());
      return this.getStatus();
    }

    const form = preset.particles?.formationType;
    const kaleido = (preset.particles?.kaleidoSegments ?? 0) > 0;
    if (
      this.activeLook
      && this.activeLook.sceneId === preset.sceneId
      && (preset.sceneId !== "particle-swarm-3d" || this.activeLook.particles?.formationType === form)
      && (((this.activeLook.particles?.kaleidoSegments ?? 0) > 0) === kaleido)
    ) {
      return this.getStatus();
    }
    const matchFn = (entry) => entry.sceneId === preset.sceneId
      && (preset.sceneId !== "particle-swarm-3d" || entry.particles?.formationType === form)
      && (((entry.particles?.kaleidoSegments ?? 0) > 0) === kaleido);
    const matched = CURATED_LOOKS.find((entry) => entry.vibe === this.vibe && matchFn(entry))
      || CURATED_LOOKS.find(matchFn)
      || CURATED_LOOKS.find((entry) => entry.sceneId === preset.sceneId);
    const cat = lookCategory(preset);
    this.activeLook = matched || Object.freeze({
      id: `custom-${preset.sceneId}`,
      vibe: this.vibe,
      name: preset.name || preset.sceneId,
      sceneId: preset.sceneId,
      category: cat,
      visual: Object.freeze({ ...(preset.visual || {}) }),
      particles: Object.freeze({ ...(preset.particles || {}) }),
    });
    this.lastCategoryByVibe[this.vibe] = lookCategory(this.activeLook);
    this.onStatusChange?.(this.getStatus());
    return this.getStatus();
  }

  /**
   * Audio-driven choreography tick with macro phrase-novelty cuts.
   * STRICT GUARDS: complete no-op when mode === "manual", hold === true, or hidden === true.
   */
  tick({
    deltaSeconds = 0,
    rms = 0,
    onset = 0,
    beat = 0,
    phraseNovelty = 0,
    isPhrase = false,
    noiseGateThreshold = 0.015,
    hidden = false,
  } = {}) {
    const isHidden = hidden === true || (typeof document !== "undefined" && document.hidden === true);
    if (this.mode === "manual" || this.hold || isHidden) {
      return { transitioned: false, reason: "guarded", look: this.activeLook };
    }
    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? Math.min(deltaSeconds, 0.25) : 0;
    if (!(dt > 0)) return { transitioned: false, reason: "zero-dt", look: this.activeLook };

    const gate = Number.isFinite(noiseGateThreshold) ? Math.max(0.005, noiseGateThreshold) : 0.015;
    const isSilent = !(rms >= gate);
    const strongBeat = onset >= STRONG_ONSET_THRESHOLD || beat === true || beat >= 0.5;
    const novelty = Number.isFinite(phraseNovelty) ? phraseNovelty : 0;
    const phrasePeak = isPhrase === true || novelty >= PHRASE_CUT_NOVELTY_THRESHOLD;

    if (isSilent) {
      this.silenceSec += dt;
      if (this.silenceSec >= TRACK_CHANGE_SILENCE_SEC) {
        this.trackChangeArmed = true;
      }
      return { transitioned: false, reason: "silence", look: this.activeLook };
    }

    this.silenceSec = 0;
    this.elapsedSec += dt;

    if (this.trackChangeArmed && (strongBeat || phrasePeak)) {
      const next = this.nextLook({ reason: "track-change" });
      return { transitioned: true, reason: "track-change", look: next };
    }

    const hardFloor = Math.max(MINIMUM_DWELL_SECONDS, this.minimumDwellSeconds);
    if (this.elapsedSec >= hardFloor && phrasePeak) {
      const next = this.nextLook({ reason: "phrase-cut" });
      return { transitioned: true, reason: "phrase-cut", look: next };
    }

    const win = this._windowForVibe(this.vibe);
    if (this.elapsedSec >= win.min && strongBeat) {
      const next = this.nextLook({ reason: "beat-window" });
      return { transitioned: true, reason: "beat-window", look: next };
    }
    if (this.elapsedSec >= win.max) {
      const next = this.nextLook({ reason: "max-window" });
      return { transitioned: true, reason: "max-window", look: next };
    }
    return { transitioned: false, reason: "holding", look: this.activeLook };
  }

  getStatus() {
    const win = this._windowForVibe(this.vibe);
    const isBc = this.activeLook?.sceneId === BUTTERCHURN_SCENE_ID;
    const bcMeta = isBc ? getMilkdropPresetMeta(this.activeLook?.milkdropPresetId) : null;
    return {
      mode: this.mode,
      vibe: this.vibe,
      hold: this.hold,
      activeLookId: this.activeLook?.id || "",
      activeLookName: this.activeLook?.name || "",
      activeLookSceneId: this.activeLook?.sceneId || "",
      activeLookCategory: lookCategory(this.activeLook),
      activeMilkdropPresetId: isBc ? bcMeta.id : "",
      activeMilkdropAuthor: isBc ? (this.activeLook?.milkdropAuthor || formatMilkdropAuthorCredit(bcMeta)) : "",
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
      dwellSeconds: win.min,
      minimumDwellSeconds: this.minimumDwellSeconds,
      windowMinSec: win.min,
      windowMaxSec: win.max,
      silenceSec: Number(this.silenceSec.toFixed(2)),
      trackChangeArmed: this.trackChangeArmed,
      transitionCount: this.transitionCount,
      bagRemaining: this.bags[this.vibe]?.length ?? 0,
    };
  }
}

// ---- Graft-Ready #embed=stage & #diag=1 helpers ----

export function isEmbedStageMode(search = "", hash = "") {
  return /(?:^|[?&#])embed=stage(?:&|$)/i.test(String(search || ""))
    || /(?:^|[#&])embed=stage(?:&|$)/i.test(String(hash || ""));
}

export function isDiagMode(search = "", hash = "") {
  return /(?:^|[?&#])diag=1(?:&|$)/i.test(String(search || ""))
    || /(?:^|[#&])diag=1(?:&|$)/i.test(String(hash || ""));
}

/**
 * Strict postMessage origin allowlist for #embed=stage:
 * ONLY https://musicman12091.github.io and http(s)://localhost(:port) / http(s)://127.0.0.1(:port).
 */
export function isAllowedBridgeOrigin(origin) {
  if (typeof origin !== "string" || !origin) return false;
  if (origin === "https://musicman12091.github.io") return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

export const BRIDGE_ACTIONS = Object.freeze([
  "setMode",
  "nextLook",
  "hold",
  "stop",
  "setMilkdropPreset",
]);
export const BRIDGE_COOLDOWN_MS = 250;
export const BRIDGE_MAX_NONCES = 128;

export function parseBridgeCommand(data) {
  if (!data || typeof data !== "object" || data.type !== "zur:command") return null;
  if (!BRIDGE_ACTIONS.includes(data.action)) return null;
  return { action: data.action, value: data.value };
}

/**
 * Stateful `#embed=stage` postMessage nonce/requestId deduplicator & transition cooldown guard.
 * - Rejects replayed non-empty `requestId` / `nonce` tokens (bounded ring buffer of 128 entries).
 * - Enforces `cooldownMs` (default 250 ms) between mutating look/preset commands (`setMode`, `nextLook`, `setMilkdropPreset`)
 *   while allowing immediate `stop` and `hold` safety commands.
 */
export class BridgeCommandGuard {
  constructor({ cooldownMs = BRIDGE_COOLDOWN_MS, maxNonces = BRIDGE_MAX_NONCES } = {}) {
    this.cooldownMs = Number.isFinite(cooldownMs) && cooldownMs >= 0 ? cooldownMs : BRIDGE_COOLDOWN_MS;
    this.maxNonces = Math.max(16, Math.floor(Number.isFinite(maxNonces) ? maxNonces : BRIDGE_MAX_NONCES));
    this.seenNonces = new Set();
    this.nonceOrder = [];
    this.lastCommandAtMs = -Infinity;
  }

  accept(data, nowMs = performance.now()) {
    const cmd = parseBridgeCommand(data);
    if (!cmd) return null;

    const rawNonce = data.requestId ?? data.nonce;
    let nonce = null;
    if (rawNonce != null) {
      if ((typeof rawNonce !== "string" && typeof rawNonce !== "number") || String(rawNonce).trim() === "") {
        return null;
      }
      nonce = String(rawNonce).trim();
      if (this.seenNonces.has(nonce)) {
        return null;
      }
    }

    const isCooldownGated = cmd.action === "nextLook"
      || cmd.action === "setMode"
      || cmd.action === "setMilkdropPreset";
    const ts = Number.isFinite(nowMs) ? nowMs : 0;
    if (isCooldownGated && ts - this.lastCommandAtMs < this.cooldownMs) {
      return null;
    }

    if (nonce !== null) {
      this.seenNonces.add(nonce);
      this.nonceOrder.push(nonce);
      while (this.nonceOrder.length > this.maxNonces) {
        const oldest = this.nonceOrder.shift();
        this.seenNonces.delete(oldest);
      }
    }
    if (isCooldownGated) {
      this.lastCommandAtMs = ts;
    }
    if (cmd.action === "setMilkdropPreset" && !MILKDROP_PRESET_IDS.includes(cmd.value)) {
      return { action: cmd.action, value: getMilkdropPresetMeta(cmd.value).id, requestId: nonce };
    }
    return nonce !== null ? { ...cmd, requestId: nonce } : cmd;
  }
}
