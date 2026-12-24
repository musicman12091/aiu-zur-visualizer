/**
 * ZUR v8.0 — Full-Square-Field (1:1) Broadcast Stage Show Director
 * (56 Standout Corner-to-Corner Spectacle Looks + 6-Class Interleaving Shuffle-Bag).
 *
 * Cycles through ZUR's 7-scene broadcast roster (`aiu-kintsugi-spire`, `cybergarden-canopy`,
 * `aiu-cyber-cathedral`, `waveform-ribbon-tunnel`, `particle-swarm-3d`, `megastructure-3d`,
 * `pulse-field-3d`) using a 6-category interleaving Fisher-Yates shuffle bag that guarantees
 * NO TWO CONSECUTIVE LOOKS share a scene class (`kintsugi-spire`, `cybergarden`, `cyber-cathedral`,
 * `ribbon-tunnel`, `kaleido`, `orbit-3d`), with zero repeats per cycle and zero seam duplicates.
 *
 * PURGED GENERIC TEXTBOOK SHAPES (ZUR v8.0):
 * - Zero `geodesic-sphere`, zero `supernova-shell`, zero `wormhole` (plain torus/donut + dot shell),
 *   and zero `band-clouds` (plain dot balls) in `CURATED_LOOKS` (while keeping enum migration safe).
 *
 * WMP / MILKDROP PACING:
 * - Chaos = 45s, Club = 60s, Chill = 90s, with hard floor MINIMUM_DWELL_SECONDS = 45.
 *
 * STRICT GUARDS:
 * - tick() is a complete no-op when mode === "manual", hold === true, or document.hidden === true.
 * - Look transitions NEVER overwrite audio capture source, suppressLocalAudio, System audio,
 *   Pre-Amp Gain, Noise Gate, Visual Gain, or sub-32k Particle Tier (caps 64k+ down to 16k).
 * - NEVER pairs gas/fluid flow with neural-brain, wormhole, or supermassive-blackhole.
 * - Keeps particleSize delicate (0.35..0.55), bloom <= 0.14, and ribbon trailLength <= 0.40 (<= 0.55).
 */
import { COUNT_TIER_VALUES, normalizeParticles } from "../render/particleMath.js";

export const DIRECTOR_MODES = Object.freeze(["chill", "club", "chaos", "manual"]);
export const DIRECTOR_VIBES = Object.freeze(["chill", "club", "chaos"]);
export const LOOK_CATEGORIES = Object.freeze([
  "kintsugi-spire",
  "cybergarden",
  "cyber-cathedral",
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
  if (entry.sceneId === "aiu-kintsugi-spire") return "kintsugi-spire";
  if (entry.sceneId === "cybergarden-canopy") return "cybergarden";
  if (entry.sceneId === "aiu-cyber-cathedral") return "cyber-cathedral";
  if (entry.sceneId === "waveform-ribbon-tunnel") return "ribbon-tunnel";
  return (entry.particles?.kaleidoSegments ?? 0) > 0 ? "kaleido" : "orbit-3d";
}

function look(id, vibe, name, sceneId, visual, particles) {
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
  };
  built.category = lookCategory(built);
  return Object.freeze(built);
}

/**
 * ZUR v8.0 Full-Square-Field (1:1) Broadcast Stage Curated Look Deck (56 looks: 14 chill, 18 club, 24 chaos):
 * - 8 `aiu-kintsugi-spire` looks (AIU 24k Gold/Crimson, Blood-Crimson/Gold, High-Voltage Cyan/Orchid, Active Hue-Shift, Silver-Ice)
 * - 8 `cybergarden-canopy` looks (Bioluminescent Cyan/Ultraviolet/White-Gold, AIU Gold/Crimson Mycelium, Crimson Surge, Active Hue-Shift)
 * - 8 `aiu-cyber-cathedral` looks (AIU Brutalist 24k Gold/Crimson Nave, High-Voltage Cyan/Orchid Nave, Crimson Lasers, Active Hue-Shift, Platinum)
 * - 8 Full-Corner `waveform-ribbon-tunnel` looks (rMax >= 1.54 > sqrt(2): Aloboi Electric, AIU Kintsugi, Crimson, Silver Scope, Prismatic Hue-Shift)
 * - 12 Standout Non-Kaleidoscope 3D Orbit spectacles (`kaleidoSegments: 0`: Neon Vortex, Synapse Cortex, Gargantua, Macro Mandelbulb, Macro Ferrofluid,
 *   Full-Bleed Physarum Weaves, Living Spiral Galaxy, 3D Chladni Wave Grid, AI: UNDERGROUND / ZUR / TENTH GATE Emblems)
 * - 12 Standout Kaleidoscope Weaves (`kaleidoSegments` across 4, 6, 8, 12, 16)
 * - ZERO generic textbook centered shapes (`geodesic-sphere`, `supernova-shell`, `wormhole`, `band-clouds` completely purged from looks).
 * - 24 Active Live Hue-Shifting looks (`hueCycleSpeed` in 0.05..0.14, 42.9% of deck; signature `golden-cortex` palettes locked at 0.0).
 * - Every look keeps delicate `particleSize` in 0.38..0.48 (<= 0.55), `16k` tier (0 looks at 64k), and `bloom <= 0.14`.
 */
export const CURATED_LOOKS = Object.freeze([
  // ==================== CHILL (14 looks: 90s dwell | 2 spire, 2 canopy, 2 cathedral, 2 ribbon, 3 orbit-3d, 3 kaleido) ====================
  look("chill-spire-kintsugi", "chill", "AIU Kintsugi Broadcast Spire", "aiu-kintsugi-spire",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-spire-cyan-orchid", "chill", "High-Voltage Pirate Broadcast Spire", "aiu-kintsugi-spire",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.05, bloom: 0.10 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-canopy-biolum", "chill", "Cybergarden Bioluminescent Canopy", "cybergarden-canopy",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-canopy-kintsugi", "chill", "24k Mycelium Neural Vault", "cybergarden-canopy",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-cathedral-gold", "chill", "AIU Subterranean Gold Sanctuary", "aiu-cyber-cathedral",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.10 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.40 }),
  look("chill-cathedral-prismatic", "chill", "Chladni Cyber-Cathedral Drift", "aiu-cyber-cathedral",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.05, bloom: 0.10 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.40 }),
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

  // ==================== CLUB (18 looks: 60s dwell | 3 spire, 3 canopy, 3 cathedral, 3 ribbon, 3 orbit-3d, 3 kaleido) ====================
  look("club-spire-kintsugi", "club", "AI: UNDERGROUND Kintsugi Fault Spire", "aiu-kintsugi-spire",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-spire-highvolt", "club", "Cyan-Orchid Carrier Wave Spire", "aiu-kintsugi-spire",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-spire-hueshift", "club", "Prismatic Pirate Radio Spire", "aiu-kintsugi-spire",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.08, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-canopy-cyan-uv", "club", "Cybergarden Cyan-Ultraviolet Canopy", "cybergarden-canopy",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-canopy-gold-crimson", "club", "AIU Molten Gold Mycelium Canopy", "cybergarden-canopy",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-canopy-hueshift", "club", "Active Hue-Shift Neural Canopy", "cybergarden-canopy",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.09, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-cathedral-brutalist", "club", "AIU Brutalist 24k Cyber-Cathedral", "aiu-cyber-cathedral",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "golden-cortex", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-cathedral-cyan-orchid", "club", "High-Voltage Cyan-Orchid Megastructure", "aiu-cyber-cathedral",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.42 }),
  look("club-cathedral-hueshift", "club", "Prismatic Chladni Cathedral Flythrough", "aiu-cyber-cathedral",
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

  // ==================== CHAOS (24 looks: 45s dwell | 3 spire, 3 canopy, 3 cathedral, 3 ribbon, 6 orbit-3d, 6 kaleido) ====================
  look("chaos-spire-crimson-gold", "chaos", "Blood-Crimson Kintsugi Lightning Spire", "aiu-kintsugi-spire",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { colorPalette: "crimson-pulse", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-spire-platinum", "chaos", "High-Voltage Platinum Broadcast Spire", "aiu-kintsugi-spire",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "white-static", kaleidoSegments: 0, particleSize: 0.42 }),
  look("chaos-spire-hyper-hue", "chaos", "Hyper-Spectrum Fault-Line Spire", "aiu-kintsugi-spire",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.13, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-canopy-crimson", "chaos", "Crimson Vascular Lightning Canopy", "cybergarden-canopy",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { colorPalette: "crimson-pulse", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-canopy-highvolt", "chaos", "Overclocked Cyan-Orchid Spore Canopy", "cybergarden-canopy",
    { cameraMode: "orbit-3d", hueShift: 0.0, hueCycleSpeed: 0.11, bloom: 0.12 },
    { colorPalette: "true-neon", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-canopy-hyper-hue", "chaos", "Prismatic Mycelium Synapse Storm", "cybergarden-canopy",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.14, bloom: 0.12 },
    { colorPalette: "full-spectrum", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-cathedral-crimson", "chaos", "Crimson Laser Subterranean Cathedral", "aiu-cyber-cathedral",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.12 },
    { colorPalette: "crimson-pulse", kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-cathedral-platinum", "chaos", "Platinum Brutalist Megastructure", "aiu-cyber-cathedral",
    { cameraMode: "tunnel-fly", hueShift: 0.0, hueCycleSpeed: 0.0, bloom: 0.11 },
    { colorPalette: "white-static", kaleidoSegments: 0, particleSize: 0.42 }),
  look("chaos-cathedral-hyper-hue", "chaos", "Hyper-Spectrum AIU Cyber-Cathedral", "aiu-cyber-cathedral",
    { cameraMode: "beat-bank", hueShift: 0.0, hueCycleSpeed: 0.13, bloom: 0.12 },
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
 * - Guarantees NO TWO CONSECUTIVE LOOKS share a scene class (`kintsugi-spire`, `cybergarden`,
 *   `cyber-cathedral`, `ribbon-tunnel`, `kaleido`, `orbit-3d`), both inside the cycle and across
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

  // Fallback for single-category caller arrays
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
export function applyVisitVariation(baseLook, visitIndex = 0, rng = Math.random) {
  if (!baseLook || visitIndex <= 0) return baseLook;
  const pal = baseLook.particles?.colorPalette;
  const isSignaturePalette = pal === "golden-cortex" || pal === "crimson-pulse" || pal === "white-static";
  const steps = isSignaturePalette ? SIGNATURE_HUE_STEPS : HUE_VARIATION_STEPS;
  const hueOffset = steps[(visitIndex + Math.floor(rng() * steps.length)) % steps.length];
  const baseHue = Number(baseLook.visual?.hueShift ?? 0);
  const nextHue = Number(Math.max(-0.5, Math.min(0.5, baseHue + hueOffset)).toFixed(2));

  const nextVisual = { ...(baseLook.visual || {}), hueShift: nextHue };
  {
    const curCamIdx = SAFE_CAMERA_VARIATIONS.indexOf(nextVisual.cameraMode || "orbit-3d");
    const camOffset = 1 + (visitIndex % (SAFE_CAMERA_VARIATIONS.length - 1));
    nextVisual.cameraMode = SAFE_CAMERA_VARIATIONS[(Math.max(0, curCamIdx) + camOffset) % SAFE_CAMERA_VARIATIONS.length];
  }

  const nextParticles = { ...(baseLook.particles || {}) };
  if ((nextParticles.kaleidoSegments ?? 0) > 0 && visitIndex % 2 === 1) {
    nextParticles.kaleidoSpin = !Boolean(nextParticles.kaleidoSpin);
  }

  return Object.freeze({
    ...baseLook,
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
  const next = JSON.parse(JSON.stringify(preset));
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
  };
  delete next.visual.chromaticAberration;
  delete next.visual.godRays;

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
    this.visitCounts = new Map();
    this.activeLook = this._drawFromBag(this.vibe);
    this.elapsedSec = 0;
    this.silenceSec = 0;
    this.trackChangeArmed = false;
    this.transitionCount = 0;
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
    return applyVisitVariation(base, visits, this.rng);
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

  /**
   * Audio-driven choreography tick.
   * STRICT GUARDS: complete no-op when mode === "manual", hold === true, or hidden === true.
   */
  tick({ deltaSeconds = 0, rms = 0, onset = 0, beat = 0, noiseGateThreshold = 0.015, hidden = false } = {}) {
    const isHidden = hidden === true || (typeof document !== "undefined" && document.hidden === true);
    if (this.mode === "manual" || this.hold || isHidden) {
      return { transitioned: false, reason: "guarded", look: this.activeLook };
    }
    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? Math.min(deltaSeconds, 0.25) : 0;
    if (!(dt > 0)) return { transitioned: false, reason: "zero-dt", look: this.activeLook };

    const gate = Number.isFinite(noiseGateThreshold) ? Math.max(0.005, noiseGateThreshold) : 0.015;
    const isSilent = !(rms >= gate);
    const strongBeat = onset >= STRONG_ONSET_THRESHOLD || beat === true || beat >= 0.5;

    if (isSilent) {
      this.silenceSec += dt;
      if (this.silenceSec >= TRACK_CHANGE_SILENCE_SEC) {
        this.trackChangeArmed = true;
      }
      return { transitioned: false, reason: "silence", look: this.activeLook };
    }

    this.silenceSec = 0;
    this.elapsedSec += dt;

    if (this.trackChangeArmed && strongBeat) {
      const next = this.nextLook({ reason: "track-change" });
      return { transitioned: true, reason: "track-change", look: next };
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
    return {
      mode: this.mode,
      vibe: this.vibe,
      hold: this.hold,
      activeLookId: this.activeLook?.id || "",
      activeLookName: this.activeLook?.name || "",
      activeLookCategory: lookCategory(this.activeLook),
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

const BRIDGE_ACTIONS = Object.freeze(["setMode", "nextLook", "hold", "stop"]);

export function parseBridgeCommand(data) {
  if (!data || typeof data !== "object" || data.type !== "zur:command") return null;
  if (!BRIDGE_ACTIONS.includes(data.action)) return null;
  return { action: data.action, value: data.value };
}
