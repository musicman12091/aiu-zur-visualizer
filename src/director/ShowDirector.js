/**
 * ZUR v6.3 Scripted Light Show Director + Graft-Ready #embed=stage Bridge helpers.
 *
 * Curated high-contrast look deck grouped into 3 vibes ("chill" | "club" | "chaos").
 * Transitions on strong beat onsets after the vibe hold window or after a track-change
 * silence gap (RMS < gate for >= 1.8 s followed by onset). Respects True Gate (Silence = Black).
 *
 * Strict guards:
 * - tick() is a complete no-op when mode === "manual", hold === true, or hidden === true.
 * - applyLookToPreset() NEVER mutates audio capture source, includeSystemAudio, preAmpGain,
 *   noiseGateThreshold, visual.gain, resolution/FPS, or particles.particleCountTier.
 */

import {
  AURORA_SCENE_ID,
  MEGASTRUCTURE_SCENE_ID,
  PARTICLE_SCENE_ID,
  PULSE_SCENE_ID,
  SPECTRAL_CANYON_SCENE_ID,
  normalizeParticles,
} from "../render/particleMath.js";

export const DIRECTOR_MODES = Object.freeze(["chill", "club", "chaos", "manual"]);
export const DIRECTOR_VIBES = Object.freeze(["chill", "club", "chaos"]);

export const VIBE_WINDOWS_SEC = Object.freeze({
  chill: Object.freeze({ min: 35, max: 55 }),
  club: Object.freeze({ min: 20, max: 35 }),
  chaos: Object.freeze({ min: 12, max: 22 }),
});

export const TRACK_CHANGE_SILENCE_SEC = 1.8;
export const STRONG_ONSET_THRESHOLD = 0.45;

/** 15 curated, verified, high-contrast looks (5 per vibe). Zero pastel white-out trails. */
export const CURATED_LOOKS = Object.freeze([
  // ---- CHILL (35-55 s) ----
  Object.freeze({
    id: "chill-wormhole",
    name: "Wormhole Drift",
    vibe: "chill",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "orbit-3d", hueShift: 0.0, chromaticAberration: 0.22, godRays: 0.30 }),
    particles: Object.freeze({
      formationType: "wormhole", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.6, oscillationSpeed: 1.0, particleSize: 0.45, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "chill-canyon",
    name: "Midnight Canyon",
    vibe: "chill",
    sceneId: SPECTRAL_CANYON_SCENE_ID,
    visual: Object.freeze({ cameraMode: "orbit-3d", hueShift: 0.06, chromaticAberration: 0.18, godRays: 0.25 }),
    particles: Object.freeze({ colorPalette: "true-neon", trailType: "comet", trailLength: 0.12, particleSize: 0.44, kaleidoSegments: 0 }),
  }),
  Object.freeze({
    id: "chill-galaxy",
    name: "Deep Spiral",
    vibe: "chill",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "orbit-3d", hueShift: 0.0, chromaticAberration: 0.20, godRays: 0.32 }),
    particles: Object.freeze({
      formationType: "living-galaxy", flowMode: "fluid", particleStyle: "crisp-dot", colorPalette: "golden-cortex",
      kineticMode: "off", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 0.9, particleSize: 0.48, cameraZoom: 1.05,
    }),
  }),
  Object.freeze({
    id: "chill-aurora",
    name: "Velvet Aurora",
    vibe: "chill",
    sceneId: AURORA_SCENE_ID,
    visual: Object.freeze({ cameraMode: "orbit-3d", hueShift: -0.08, chromaticAberration: 0.15, godRays: 0.25 }),
    particles: Object.freeze({ colorPalette: "true-neon", trailType: "comet", trailLength: 0.12, particleSize: 0.42, kaleidoSegments: 0 }),
  }),
  Object.freeze({
    id: "chill-pulse",
    name: "Harmonic Clouds",
    vibe: "chill",
    sceneId: PULSE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "orbit-3d", hueShift: 0.0, chromaticAberration: 0.20, godRays: 0.28 }),
    particles: Object.freeze({
      pulseLayout: "band-clouds", colorPalette: "true-neon", trailType: "comet", trailLength: 0.14, particleSize: 0.46,
      kaleidoSegments: 0, kaleidoSpin: false, cameraZoom: 1.0,
    }),
  }),

  // ---- CLUB (20-35 s) ----
  Object.freeze({
    id: "club-tunnel",
    name: "Neon Vortex",
    vibe: "club",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "tunnel-fly", hueShift: 0.0, chromaticAberration: 0.30, godRays: 0.38 }),
    particles: Object.freeze({
      formationType: "neon-tunnel", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.18, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.8, oscillationSpeed: 1.2, particleSize: 0.50, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "club-ferro",
    name: "Ferrofluid Pulse",
    vibe: "club",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "beat-bank", hueShift: 0.0, chromaticAberration: 0.32, godRays: 0.35 }),
    particles: Object.freeze({
      formationType: "harmonic-ferrofluid", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "electric", trailLength: 0.16, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.7, oscillationSpeed: 1.2, particleSize: 0.52, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "club-brain",
    name: "Golden Cortex",
    vibe: "club",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "orbit-3d", hueShift: 0.0, chromaticAberration: 0.26, godRays: 0.34 }),
    particles: Object.freeze({
      formationType: "neural-brain", flowMode: "physarum", particleStyle: "synapse-node", colorPalette: "golden-cortex",
      kineticMode: "synapse-cascade", trailType: "comet", trailLength: 0.12, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.0, particleSize: 0.46, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "club-gargantua",
    name: "Gargantua Disk",
    vibe: "club",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "orbit-3d", hueShift: 0.0, chromaticAberration: 0.28, godRays: 0.40 }),
    particles: Object.freeze({
      formationType: "supermassive-blackhole", flowMode: "fluid", particleStyle: "crisp-dot", colorPalette: "crimson-pulse",
      kineticMode: "accretion-warp", trailType: "comet", trailLength: 0.16, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.0, particleSize: 0.48, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "club-mega",
    name: "Mandelbulb Core",
    vibe: "club",
    sceneId: MEGASTRUCTURE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "tunnel-fly", hueShift: 0.04, chromaticAberration: 0.30, godRays: 0.42 }),
    particles: Object.freeze({
      formationType: "fractal-core", flowMode: "physarum", particleStyle: "crisp-dot", colorPalette: "true-neon",
      kineticMode: "off", trailType: "comet", trailLength: 0.14, kaleidoSegments: 0, kaleidoSpin: false,
      oscillationType: "off", oscillationAmount: 0.5, oscillationSpeed: 1.0, particleSize: 0.50, cameraZoom: 1.0,
    }),
  }),

  // ---- CHAOS (12-22 s) ----
  Object.freeze({
    id: "chaos-prism-vortex",
    name: "Prism Tunnel",
    vibe: "chaos",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "beat-bank", hueShift: 0.0, chromaticAberration: 0.45, godRays: 0.48 }),
    particles: Object.freeze({
      formationType: "neon-tunnel", flowMode: "physarum", particleStyle: "star-streak", colorPalette: "full-spectrum",
      kineticMode: "off", trailType: "electric", trailLength: 0.22, kaleidoSegments: 8, kaleidoSpin: true,
      oscillationType: "wave", oscillationAmount: 0.9, oscillationSpeed: 1.6, particleSize: 0.62, cameraZoom: 1.05,
    }),
  }),
  Object.freeze({
    id: "chaos-shatter",
    name: "Shock Shatter",
    vibe: "chaos",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "beat-bank", hueShift: 0.0, chromaticAberration: 0.48, godRays: 0.45 }),
    particles: Object.freeze({
      formationType: "supernova-shell", flowMode: "gas", particleStyle: "star-streak", colorPalette: "crimson-pulse",
      kineticMode: "shock-shatter", trailType: "strobe", trailLength: 0.20, kaleidoSegments: 6, kaleidoSpin: true,
      oscillationType: "pulse", oscillationAmount: 1.1, oscillationSpeed: 1.8, particleSize: 0.65, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "chaos-crimson-brain",
    name: "Crimson Synapse",
    vibe: "chaos",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "beat-bank", hueShift: 0.0, chromaticAberration: 0.40, godRays: 0.42 }),
    particles: Object.freeze({
      formationType: "neural-brain", flowMode: "physarum", particleStyle: "synapse-node", colorPalette: "crimson-pulse",
      kineticMode: "synapse-cascade", trailType: "electric", trailLength: 0.18, kaleidoSegments: 4, kaleidoSpin: true,
      oscillationType: "off", oscillationAmount: 0.6, oscillationSpeed: 1.2, particleSize: 0.58, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "chaos-hyper-rings",
    name: "Hyper Rings",
    vibe: "chaos",
    sceneId: PARTICLE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "tunnel-fly", hueShift: 0.0, chromaticAberration: 0.42, godRays: 0.46 }),
    particles: Object.freeze({
      formationType: "polygon-rings", flowMode: "murmuration", particleStyle: "dart3d", colorPalette: "full-spectrum",
      kineticMode: "off", trailType: "ribbon", trailLength: 0.20, kaleidoSegments: 12, kaleidoSpin: true,
      oscillationType: "helix", oscillationAmount: 0.85, oscillationSpeed: 1.5, particleSize: 0.60, cameraZoom: 1.0,
    }),
  }),
  Object.freeze({
    id: "chaos-laser-grid",
    name: "Laser Grid",
    vibe: "chaos",
    sceneId: PULSE_SCENE_ID,
    visual: Object.freeze({ cameraMode: "beat-bank", hueShift: 0.0, chromaticAberration: 0.38, godRays: 0.40 }),
    particles: Object.freeze({
      pulseLayout: "wave-grid", colorPalette: "true-neon", trailType: "electric", trailLength: 0.18, particleSize: 0.56,
      kaleidoSegments: 6, kaleidoSpin: true, cameraZoom: 1.0,
    }),
  }),
]);

export function looksForVibe(vibe) {
  const v = DIRECTOR_VIBES.includes(vibe) ? vibe : "club";
  return CURATED_LOOKS.filter((look) => look.vibe === v);
}

/**
 * Pure: applies a curated look onto a copy of `preset`.
 * NEVER mutates audio.*, visual.gain, resolution/FPS/tier, or particles.particleCountTier.
 */
export function applyLookToPreset(preset, look) {
  if (!preset || !look) return preset;
  const next = JSON.parse(JSON.stringify(preset));
  next.sceneId = look.sceneId || next.sceneId;
  next.name = `Show · ${look.name}`;
  // Visual aesthetic keys only — preserve gain, width, height, fps, qualityTier, fpsGovernor.
  const lv = look.visual || {};
  next.visual = {
    ...next.visual,
    ...(lv.cameraMode != null ? { cameraMode: lv.cameraMode } : {}),
    ...(lv.hueShift != null ? { hueShift: lv.hueShift } : {}),
    ...(lv.chromaticAberration != null ? { chromaticAberration: lv.chromaticAberration } : {}),
    ...(lv.godRays != null ? { godRays: lv.godRays } : {}),
  };
  // Particle aesthetic keys only — preserve particleCountTier, densityAutoScale, reactivityMode, reactivityGain.
  const lp = look.particles || {};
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
  constructor({ mode = "club", hold = false, onApplyLook = null, onStatusChange = null } = {}) {
    this.mode = DIRECTOR_MODES.includes(mode) ? mode : "club";
    this.vibe = DIRECTOR_VIBES.includes(this.mode) ? this.mode : "club";
    this.hold = Boolean(hold);
    this.onApplyLook = onApplyLook;
    this.onStatusChange = onStatusChange;
    this.vibeIndex = { chill: 0, club: 0, chaos: 0 };
    this.activeLook = looksForVibe(this.vibe)[0];
    this.elapsedSec = 0;
    this.silenceSec = 0;
    this.trackChangeArmed = false;
    this.transitionCount = 0;
  }

  setMode(mode, { applyImmediately = true } = {}) {
    if (!DIRECTOR_MODES.includes(mode)) return this.getStatus();
    this.mode = mode;
    if (DIRECTOR_VIBES.includes(mode)) {
      this.vibe = mode;
      const deck = looksForVibe(mode);
      const idx = this.vibeIndex[mode] % deck.length;
      this.activeLook = deck[idx];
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
    const deck = looksForVibe(this.vibe);
    this.vibeIndex[this.vibe] = (this.vibeIndex[this.vibe] + 1) % deck.length;
    this.activeLook = deck[this.vibeIndex[this.vibe]];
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
      const look = this.nextLook({ reason: "track-change" });
      return { transitioned: true, reason: "track-change", look };
    }

    const win = VIBE_WINDOWS_SEC[this.vibe] || VIBE_WINDOWS_SEC.club;
    if (this.elapsedSec >= win.min && strongBeat) {
      const look = this.nextLook({ reason: "beat-window" });
      return { transitioned: true, reason: "beat-window", look };
    }
    if (this.elapsedSec >= win.max) {
      const look = this.nextLook({ reason: "max-window" });
      return { transitioned: true, reason: "max-window", look };
    }
    return { transitioned: false, reason: "holding", look: this.activeLook };
  }

  getStatus() {
    const win = VIBE_WINDOWS_SEC[this.vibe] || VIBE_WINDOWS_SEC.club;
    return {
      mode: this.mode,
      vibe: this.vibe,
      hold: this.hold,
      activeLookId: this.activeLook?.id || "",
      activeLookName: this.activeLook?.name || "",
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
      windowMinSec: win.min,
      windowMaxSec: win.max,
      silenceSec: Number(this.silenceSec.toFixed(2)),
      trackChangeArmed: this.trackChangeArmed,
      transitionCount: this.transitionCount,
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
