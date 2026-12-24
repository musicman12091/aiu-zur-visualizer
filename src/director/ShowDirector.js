/**
 * ZUR v7.1 — Scripted Light Show Director (WMP / MilkDrop 45s/60s/90s Pacing + Crisp 4-Scene Shuffle-Bag).
 *
 * Cycles through ZUR's razor-crisp visual roster (`waveform-ribbon-tunnel`, `particle-swarm-3d`,
 * `megastructure-3d`, `pulse-field-3d`) using a per-vibe Fisher-Yates shuffle bag (zero repeats per cycle,
 * zero consecutive seam duplicates across reshuffles) plus safe per-visit micro-variation.
 *
 * WMP / MILKDROP PACING:
 * - Chaos = 45s, Club = 60s, Chill = 90s, with hard floor MINIMUM_DWELL_SECONDS = 45.
 *
 * STRICT GUARDS:
 * - tick() is a complete no-op when mode === "manual", hold === true, or document.hidden === true.
 * - Look transitions NEVER overwrite audio capture source, suppressLocalAudio, System audio,
 *   Pre-Amp Gain, Noise Gate, Visual Gain, or Particle Tier.
 * - NEVER pairs gas/fluid flow with neural-brain, wormhole, or supermassive-blackhole.
 * - Keeps particleSize crisp (0.40..0.60) and caps ribbon trailLength <= 0.42 (<= 0.55).
 */
import { normalizeParticles } from "../render/particleMath.js";

export const DIRECTOR_MODES = Object.freeze(["chill", "club", "chaos", "manual"]);
export const DIRECTOR_VIBES = Object.freeze(["chill", "club", "chaos"]);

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
const SUBTLE_HUE_STEPS = Object.freeze([0.0, 0.04, -0.04, 0.06, -0.06]);

function look(id, vibe, name, sceneId, visual, particles) {
  return Object.freeze({
    id,
    vibe,
    name,
    sceneId,
    visual: Object.freeze({ ...visual }),
    particles: Object.freeze({ ...particles }),
  });
}

/**
 * Crisp 4-Scene Curated Look Deck (50 looks: 12 chill, 14 club, 24 chaos).
 * Features multiple distinct `waveform-ribbon-tunnel` palettes/dynamics (Aloboi Electric, AIU Kintsugi,
 * Crimson Kintsugi, Cyber Spectrum, Monochrome Scope) + crisp 16k-32k `particle-swarm-3d` formations,
 * `megastructure-3d`, and all 3 `pulse-field-3d` layouts. Zero blurry/washed-out legacy GLSL scenes.
 */
export const CURATED_LOOKS = Object.freeze([
  // ==================== CHILL (12 looks: 90s dwell) ====================
  look("chill-ribbon-aloboi", "chill", "Aloboi Electric Cliff Tunnel", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { colorPalette: "true-neon", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, particleSize: 0.42 }),
  look("chill-ribbon-kintsugi", "chill", "AIU Kintsugi Gold Cliffs", "waveform-ribbon-tunnel",
    { cameraMode: "orbit-3d", hueShift: 0.0 },
    { colorPalette: "golden-cortex", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, particleSize: 0.42 }),
  look("chill-ribbon-spectrum", "chill", "Cyber Cyan Contour Drift", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: -0.06 },
    { colorPalette: "full-spectrum", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, particleSize: 0.44 }),
  look("chill-wormhole", "chill", "Deep Wormhole Drift", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0 },
    { formationType: "wormhole", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 0.9, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chill-galaxy", "chill", "Living Spiral Halo", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: -0.05 },
    { formationType: "living-galaxy", flowMode: "fluid", particleStyle: "crisp-dot", colorPalette: "golden-cortex",
      kineticMode: "off", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 0.85, particleSize: 0.46, cameraZoom: 1.05 }),
  look("chill-pulse-clouds", "chill", "Band Clouds Horizon", "pulse-field-3d",
    { cameraMode: "orbit-3d", hueShift: 0.08 },
    { pulseLayout: "band-clouds", colorPalette: "true-neon", trailType: "comet", trailLength: 0.14,
      kaleidoSegments: 0, kaleidoSpin: false, oscillationType: "off", particleSize: 0.45, cameraZoom: 1.0 }),
  look("chill-brain-lucid", "chill", "Lucid Neural Cortex", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0 },
    { formationType: "neural-brain", flowMode: "physarum", particleStyle: "synapse-node", colorPalette: "golden-cortex",
      kineticMode: "synapse-cascade", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 0.8, particleSize: 0.42, cameraZoom: 1.0 }),
  look("chill-gargantua-haze", "chill", "Event Horizon Drift", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: -0.04 },
    { formationType: "supermassive-blackhole", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "golden-cortex",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.15, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.4, oscillationSpeed: 0.85, particleSize: 0.44, cameraZoom: 1.0 }),
  look("chill-megastructure", "chill", "Obsidian Megastructure", "megastructure-3d",
    { cameraMode: "orbit-3d", hueShift: 0.12 },
    { formationType: "fractal-core", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", particleSize: 0.42, cameraZoom: 1.0 }),
  look("chill-ferro-rings", "chill", "Harmonic Ferrofluid Calm", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.18 },
    { formationType: "harmonic-ferrofluid", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "full-spectrum",
      kineticMode: "off", trailType: "ribbon", trailLength: 0.24, kaleidoSegments: 4, kaleidoSpin: false,
      oscillationType: "wave", oscillationAmount: 0.4, oscillationSpeed: 0.8, particleSize: 0.45, cameraZoom: 1.0 }),
  look("chill-pulse-sphere", "chill", "Geodesic Pulse Sphere", "pulse-field-3d",
    { cameraMode: "orbit-3d", hueShift: -0.10 },
    { pulseLayout: "geodesic-sphere", colorPalette: "golden-cortex", trailType: "comet", trailLength: 0.14,
      kaleidoSegments: 0, kaleidoSpin: false, oscillationType: "off", particleSize: 0.46, cameraZoom: 1.0 }),
  look("chill-neon-rings", "chill", "Velvet Polygon Rings", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.06 },
    { formationType: "polygon-rings", flowMode: "murmuration", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "wave", oscillationAmount: 0.45, oscillationSpeed: 0.85, particleSize: 0.44, cameraZoom: 1.0 }),

  // ==================== CLUB (14 looks: 60s dwell) ====================
  look("club-ribbon-aloboi", "club", "Aloboi Electric Ridge Wall", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { colorPalette: "true-neon", trailType: "electric", trailLength: 0.16, kaleidoSegments: 0, particleSize: 0.46 }),
  look("club-ribbon-kintsugi", "club", "AIU Kintsugi 24k Tunnel", "waveform-ribbon-tunnel",
    { cameraMode: "orbit-3d", hueShift: 0.0 },
    { colorPalette: "golden-cortex", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, particleSize: 0.46 }),
  look("club-ribbon-crimson", "club", "Crimson Lacquer Cliff Drive", "waveform-ribbon-tunnel",
    { cameraMode: "beat-bank", hueShift: 0.0 },
    { colorPalette: "crimson-pulse", trailType: "electric", trailLength: 0.15, kaleidoSegments: 0, particleSize: 0.46 }),
  look("club-ribbon-prism", "club", "Prism Contour Canyon", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.08 },
    { colorPalette: "full-spectrum", trailType: "electric", trailLength: 0.15, kaleidoSegments: 0, particleSize: 0.46 }),
  look("club-tunnel", "club", "Neon Vortex", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { formationType: "neon-tunnel", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.18, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.8, oscillationSpeed: 1.2, particleSize: 0.48, cameraZoom: 1.0 }),
  look("club-ferro", "club", "Ferrofluid Kaleidoscope", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.14 },
    { formationType: "harmonic-ferrofluid", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "electric", trailLength: 0.16, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.7, oscillationSpeed: 1.2, particleSize: 0.50, cameraZoom: 1.0 }),
  look("club-brain", "club", "Synapse Cortex", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.0 },
    { formationType: "neural-brain", flowMode: "physarum", particleStyle: "synapse-node", colorPalette: "golden-cortex",
      kineticMode: "synapse-cascade", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.0, particleSize: 0.46, cameraZoom: 1.0 }),
  look("club-gargantua", "club", "Gargantua Accretion", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0 },
    { formationType: "supermassive-blackhole", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "crimson-pulse",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.0, particleSize: 0.48, cameraZoom: 1.0 }),
  look("club-mega", "club", "Mandelbulb Core", "megastructure-3d",
    { cameraMode: "orbit-3d", hueShift: -0.10 },
    { formationType: "fractal-core", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.0, particleSize: 0.48, cameraZoom: 1.0 }),
  look("club-polygon-prism", "club", "Polygon Ring Drive", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.22 },
    { formationType: "polygon-rings", flowMode: "murmuration", particleStyle: "dart3d", colorPalette: "full-spectrum",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.30, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.65, oscillationSpeed: 1.25, particleSize: 0.52, cameraZoom: 1.0 }),
  look("club-pulse-grid", "club", "Club Wave Grid", "pulse-field-3d",
    { cameraMode: "beat-bank", hueShift: 0.06 },
    { pulseLayout: "wave-grid", colorPalette: "true-neon", trailType: "electric", trailLength: 0.16,
      kaleidoSegments: 4, kaleidoSpin: true, oscillationType: "pulse", particleSize: 0.50, cameraZoom: 1.0 }),
  look("club-wormhole-drive", "club", "Hyper Wormhole Drive", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.30 },
    { formationType: "wormhole", flowMode: "murmuration", particleStyle: "star-streak", colorPalette: "full-spectrum",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.18, kaleidoSegments: 4, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.6, oscillationSpeed: 1.2, particleSize: 0.50, cameraZoom: 1.0 }),
  look("club-galaxy-spiral", "club", "Neon Spiral Arms", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.16 },
    { formationType: "living-galaxy", flowMode: "fluid", particleStyle: "star-streak", colorPalette: "true-neon",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.28, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "wave", oscillationAmount: 0.55, oscillationSpeed: 1.1, particleSize: 0.48, cameraZoom: 1.05 }),
  look("club-supernova-pulse", "club", "Supernova Bass Shell", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: -0.06 },
    { formationType: "supernova-shell", flowMode: "fish", particleStyle: "star-streak", colorPalette: "crimson-pulse",
      kineticMode: "shock-shatter", trailType: "comet", trailLength: 0.18, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "pulse", oscillationAmount: 0.8, oscillationSpeed: 1.35, particleSize: 0.54, cameraZoom: 1.0 }),

  // ==================== CHAOS (24 looks: 45s dwell — FULL CRISP ARSENAL) ====================
  look("chaos-ribbon-aloboi", "chaos", "Aloboi Electric Topographic Cliffs", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { colorPalette: "true-neon", trailType: "electric", trailLength: 0.18, kaleidoSegments: 0, particleSize: 0.48 }),
  look("chaos-ribbon-kintsugi", "chaos", "AIU Kintsugi Crimson Cliffs", "waveform-ribbon-tunnel",
    { cameraMode: "orbit-3d", hueShift: 0.0 },
    { colorPalette: "golden-cortex", trailType: "electric", trailLength: 0.16, kaleidoSegments: 0, particleSize: 0.48 }),
  look("chaos-ribbon-crimson-bank", "chaos", "Blood & Gold Cliff Overdrive", "waveform-ribbon-tunnel",
    { cameraMode: "beat-bank", hueShift: 0.0 },
    { colorPalette: "crimson-pulse", trailType: "strobe", trailLength: 0.16, kaleidoSegments: 0, particleSize: 0.46 }),
  look("chaos-ribbon-cyber-spectrum", "chaos", "Cyber Spectrum Ridge Storm", "waveform-ribbon-tunnel",
    { cameraMode: "beat-bank", hueShift: 0.14 },
    { colorPalette: "full-spectrum", trailType: "electric", trailLength: 0.16, kaleidoSegments: 0, particleSize: 0.48 }),
  look("chaos-ribbon-silver-scope", "chaos", "Silver Scope Cliff Wall", "waveform-ribbon-tunnel",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { colorPalette: "white-static", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, particleSize: 0.44 }),
  look("chaos-wormhole-vortex", "chaos", "Wormhole Hyper-Rift", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { formationType: "wormhole", flowMode: "physarum", particleStyle: "star-streak", colorPalette: "true-neon",
      kineticMode: "accretion-warp", trailType: "electric", trailLength: 0.22, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.85, oscillationSpeed: 1.6, particleSize: 0.54, cameraZoom: 1.05 }),
  look("chaos-blackhole-crimson", "chaos", "Singularity Warp", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0 },
    { formationType: "supermassive-blackhole", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "crimson-pulse",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.20, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "pulse", oscillationAmount: 0.7, oscillationSpeed: 1.5, particleSize: 0.50, cameraZoom: 1.0 }),
  look("chaos-brain-cortex", "chaos", "Golden Cortex Overclock", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.04 },
    { formationType: "neural-brain", flowMode: "physarum", particleStyle: "synapse-node", colorPalette: "golden-cortex",
      kineticMode: "synapse-cascade", trailType: "electric", trailLength: 0.18, kaleidoSegments: 4, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.6, oscillationSpeed: 1.3, particleSize: 0.50, cameraZoom: 1.0 }),
  look("chaos-crimson-brain", "chaos", "Crimson Synapse Overdrive", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0 },
    { formationType: "neural-brain", flowMode: "physarum", particleStyle: "synapse-node", colorPalette: "crimson-pulse",
      kineticMode: "synapse-cascade", trailType: "strobe", trailLength: 0.18, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.6, oscillationSpeed: 1.4, particleSize: 0.52, cameraZoom: 1.0 }),
  look("chaos-living-galaxy", "chaos", "Spiral Galaxy Ribbon", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.18 },
    { formationType: "living-galaxy", flowMode: "fluid", particleStyle: "star-streak", colorPalette: "full-spectrum",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.38, kaleidoSegments: 4, kaleidoSpin: true,
      oscillationType: "wave", oscillationAmount: 0.8, oscillationSpeed: 1.5, particleSize: 0.52, cameraZoom: 1.05 }),
  look("chaos-prism-vortex", "chaos", "Prism Star Vortex", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.25 },
    { formationType: "neon-tunnel", flowMode: "physarum", particleStyle: "star-streak", colorPalette: "full-spectrum",
      kineticMode: "off", trailType: "electric", trailLength: 0.22, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "wave", oscillationAmount: 0.9, oscillationSpeed: 1.6, particleSize: 0.58, cameraZoom: 1.05 }),
  look("chaos-hyper-rings", "chaos", "16x Dart Prism Rings", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: -0.20 },
    { formationType: "polygon-rings", flowMode: "murmuration", particleStyle: "dart3d", colorPalette: "full-spectrum",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.42, kaleidoSegments: 16, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.85, oscillationSpeed: 1.5, particleSize: 0.56, cameraZoom: 1.0 }),
  look("chaos-shatter", "chaos", "Supernova Shock Shatter", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: -0.15 },
    { formationType: "supernova-shell", flowMode: "gas", particleStyle: "star-streak", colorPalette: "crimson-pulse",
      kineticMode: "shock-shatter", trailType: "strobe", trailLength: 0.20, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "pulse", oscillationAmount: 1.1, oscillationSpeed: 1.8, particleSize: 0.60, cameraZoom: 1.0 }),
  look("chaos-fractal-darts", "chaos", "Fractal Core Dart Storm", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.12 },
    { formationType: "fractal-core", flowMode: "physarum", particleStyle: "dart3d", colorPalette: "true-neon",
      kineticMode: "shock-shatter", trailType: "electric", trailLength: 0.20, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "bounce", oscillationAmount: 0.85, oscillationSpeed: 1.6, particleSize: 0.55, cameraZoom: 1.0 }),
  look("chaos-ferrofluid-spike", "chaos", "16x Ferrofluid Reactor", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.32 },
    { formationType: "harmonic-ferrofluid", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "ribbon-curtain", trailType: "comet", trailLength: 0.20, kaleidoSegments: 16, kaleidoSpin: true,
      oscillationType: "pulse", oscillationAmount: 0.9, oscillationSpeed: 1.7, particleSize: 0.50, cameraZoom: 1.0 }),
  look("chaos-crimson-splatter", "chaos", "Crimson Shock Swarm", "particle-swarm-3d",
    { cameraMode: "beat-bank", hueShift: 0.0 },
    { formationType: "free-3d", flowMode: "fish", particleStyle: "crisp-dot", colorPalette: "crimson-pulse",
      kineticMode: "shock-shatter", trailType: "strobe", trailLength: 0.20, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "pulse", oscillationAmount: 1.0, oscillationSpeed: 1.75, particleSize: 0.52, cameraZoom: 1.0 }),
  look("chaos-white-static-prism", "chaos", "White-Static Dart Prism", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { formationType: "free-3d", flowMode: "murmuration", particleStyle: "dart3d", colorPalette: "white-static",
      kineticMode: "shock-shatter", trailType: "comet", trailLength: 0.14, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.75, oscillationSpeed: 1.5, particleSize: 0.42, cameraZoom: 1.0 }),
  look("chaos-golden-wormhole", "chaos", "Golden Ribbon Wormhole", "particle-swarm-3d",
    { cameraMode: "tunnel-fly", hueShift: -0.08 },
    { formationType: "wormhole", flowMode: "murmuration", particleStyle: "star-streak", colorPalette: "golden-cortex",
      kineticMode: "accretion-warp", trailType: "ribbon", trailLength: 0.34, kaleidoSegments: 4, kaleidoSpin: true,
      oscillationType: "wave", oscillationAmount: 0.7, oscillationSpeed: 1.4, particleSize: 0.52, cameraZoom: 1.0 }),
  look("chaos-supernova-ribbon", "chaos", "16x Spectrum Supernova", "particle-swarm-3d",
    { cameraMode: "orbit-3d", hueShift: 0.28 },
    { formationType: "supernova-shell", flowMode: "fish", particleStyle: "dart3d", colorPalette: "full-spectrum",
      kineticMode: "ribbon-curtain", trailType: "ribbon", trailLength: 0.40, kaleidoSegments: 16, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.9, oscillationSpeed: 1.6, particleSize: 0.54, cameraZoom: 1.0 }),
  look("chaos-mega-neon", "chaos", "Hyper Mandelbulb Reactor", "megastructure-3d",
    { cameraMode: "beat-bank", hueShift: 0.20 },
    { formationType: "fractal-core", flowMode: "physarum", particleStyle: "star-streak", colorPalette: "true-neon",
      kineticMode: "shock-shatter", trailType: "electric", trailLength: 0.18, kaleidoSegments: 4, kaleidoSpin: true,
      oscillationType: "pulse", particleSize: 0.48, cameraZoom: 1.0 }),
  look("chaos-mega-crimson", "chaos", "Crimson Megastructure", "megastructure-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.0 },
    { formationType: "fractal-core", flowMode: "physarum", particleStyle: "dart3d", colorPalette: "crimson-pulse",
      kineticMode: "accretion-warp", trailType: "strobe", trailLength: 0.18, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "off", particleSize: 0.50, cameraZoom: 1.0 }),
  look("chaos-laser-grid", "chaos", "Laser Wave Grid", "pulse-field-3d",
    { cameraMode: "beat-bank", hueShift: 0.35 },
    { pulseLayout: "wave-grid", colorPalette: "true-neon", trailType: "electric", trailLength: 0.18,
      kaleidoSegments: 8, kaleidoSpin: true, oscillationType: "pulse", particleSize: 0.54, cameraZoom: 1.0 }),
  look("chaos-pulse-geodesic", "chaos", "16x Geodesic Shock Sphere", "pulse-field-3d",
    { cameraMode: "orbit-3d", hueShift: -0.18 },
    { pulseLayout: "geodesic-sphere", colorPalette: "full-spectrum", trailType: "strobe", trailLength: 0.18,
      kaleidoSegments: 16, kaleidoSpin: true, oscillationType: "pulse", particleSize: 0.52, cameraZoom: 1.0 }),
  look("chaos-pulse-clouds", "chaos", "Hyper Band Clouds", "pulse-field-3d",
    { cameraMode: "tunnel-fly", hueShift: 0.26 },
    { pulseLayout: "band-clouds", colorPalette: "golden-cortex", trailType: "ribbon", trailLength: 0.32,
      kaleidoSegments: 4, kaleidoSpin: true, oscillationType: "wave", particleSize: 0.50, cameraZoom: 1.0 }),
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
 * Builds a no-repeat Fisher-Yates shuffle bag for a deck, explicitly preventing
 * the first look of the new bag from matching lastId of the prior bag.
 */
export function createShuffleBag(items, { lastId = null, rng = Math.random } = {}) {
  const bag = fisherYatesShuffle(items, rng);
  if (lastId != null && bag.length > 1 && bag[0]?.id === lastId) {
    const swapIdx = 1 + Math.floor(rng() * (bag.length - 1));
    const tmp = bag[0];
    bag[0] = bag[swapIdx];
    bag[swapIdx] = tmp;
  }
  return bag;
}

/**
 * Applies subtle safe per-visit micro-variation (hueShift offset, alternate cameraMode,
 * or kaleidoSpin toggle from safe allowlists) without mutating the base look or violating
 * safety invariants (particleSize, trailLength, audio/gain/tier).
 */
export function applyVisitVariation(baseLook, visitIndex = 0, rng = Math.random) {
  if (!baseLook || visitIndex <= 0) return baseLook;
  const pal = baseLook.particles?.colorPalette;
  const steps = pal === "crimson-pulse" || pal === "white-static" ? SUBTLE_HUE_STEPS : HUE_VARIATION_STEPS;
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
 * NEVER mutates audio.*, visual.gain, resolution/FPS/tier, or particles.particleCountTier.
 */
export function applyLookToPreset(preset, nextLook) {
  if (!preset || !nextLook) return preset;
  const next = JSON.parse(JSON.stringify(preset));
  next.sceneId = nextLook.sceneId || next.sceneId;
  next.name = "Show · " + nextLook.name;
  // Visual aesthetic keys only — preserve gain, width, height, fps, qualityTier, fpsGovernor.
  const lv = nextLook.visual || {};
  next.visual = {
    ...next.visual,
    ...(lv.cameraMode != null ? { cameraMode: lv.cameraMode } : {}),
    ...(lv.hueShift != null ? { hueShift: lv.hueShift } : {}),
  };
  delete next.visual.chromaticAberration;
  delete next.visual.godRays;
  // Particle aesthetic keys only — preserve particleCountTier (crisp 16k-32k default), densityAutoScale, reactivityMode, reactivityGain.
  const lp = nextLook.particles || {};
  const {
    particleCountTier: _ignoredTier,
    densityAutoScale: _ignoredAuto,
    reactivityMode: _ignoredReactivityMode,
    reactivityGain: _ignoredReactivityGain,
    ...safeParticlePatch
  } = lp;
  next.particles = normalizeParticles({
    ...(next.particles || {}),
    ...safeParticlePatch,
    particleCountTier: next.particles?.particleCountTier ?? "16k",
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
        rng: this.rng,
      });
    }
    const base = this.bags[v].shift();
    const visits = this.visitCounts.get(base.id) || 0;
    this.visitCounts.set(base.id, visits + 1);
    this.lastIdByVibe[v] = base.id;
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
      // Respect True Gate (Silence = Black): never transition during silence.
      return { transitioned: false, reason: "silence", look: this.activeLook };
    }

    // Audio is active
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
