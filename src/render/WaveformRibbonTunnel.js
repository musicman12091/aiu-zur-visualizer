/**
 * ZUR v7.3 — Flagship A-Tier Hardware 3D Scene: `waveform-ribbon-tunnel`
 * (@Aloboimusic Oblique ~36-Degree 3D Perspective Topographic Cliff Tunnel + Hardware Depth Occlusion)
 *
 * 64-ring circular RAM history buffer (128 polar segments, exact 0 === 2π closure, zero per-frame GC)
 * transformed into true 3D funnel world coordinates (x, y, z) and rendered at an oblique ~36-degree
 * camera pitch angle with hardware gl.DEPTH_TEST (gl.LEQUAL) occlusion (ZERO multi-pass FBO bloom):
 *   A. 64 Well-Spaced 3D Contour Rings + Tight Radius-2 Wrap Kernel + 4.5x Wave Extrusion:
 *      Preserves 4–7 dramatic sculptural 3D wave fingers around each ring using pow(abs(wave), 1.25)
 *      boosted 4.5x on bass/mid/synth energy, exposing dark 3D obsidian canyon walls between neon crests.
 *   B. True 3D Funnel Geometry + Oblique ~36-Degree Camera Perspective:
 *      Funnel depth z = mix(3.4, 0.72, pow(t, 0.88)) and base radius R = mix(0.34, 1.95, pow(t, 1.12))
 *      for t = k / 63.0 (t = 0 deep uncapped throat -> t = 1 foreground rim), with +Y mountain cliff
 *      extrusion up to 0.55..0.85 world units + perpendicular radial/forward relief. Projected through
 *      a 58-degree FOV 3D camera tilted at pitch = 0.63 + 0.08 * sin(uTime * 0.32), yaw = 0.22 * cos(uTime * 0.24),
 *      and slight roll (`clipXY = viewPos.xy / (max(viewPos.z, 0.28) * tanHalfFov)`).
 *   C. Two-Pass Hardware Depth Occlusion + Strict GL State Cleanup:
 *      Pass 1 draws the solid 3D canyon surface mesh (TRIANGLE_STRIP between ring k and k + 1) in deep
 *      obsidian (#020105, subtle audio-gated dark-violet/crimson slope shading <= 0.10, strictly 0.0 on silence)
 *      writing hardware depth while leaving the t = 0 portal throat uncapped (pure black void).
 *      Pass 2 draws razor-crisp glowing neon ridge ribbons along each crest with a -0.006 closer view-Z bias
 *      + polygonOffset so visible crests glow sharp while taller foreground 3D cliffs physically occlude 10–20
 *      rings behind them. Immediately restores gl.disable(gl.DEPTH_TEST) and polygonOffset on exit.
 */
import { AUDIO_TEX_UNIT, AUDIO_TEX_WIDTH } from "./VelocityMedia.js";

export const RING_COUNT = 64;
export const RING_SEGMENTS = 128;
export const RING_VERTS_PER_EDGE = RING_SEGMENTS + 1; // 129 (index 128 === index 0 for exact 0 === 2π closure)
export const CANYON_STRIP_COUNT = RING_COUNT - 1; // 63 annular 3D surface strips (t = 0 throat left uncapped)
export const VERTS_PER_STRIP = RING_VERTS_PER_EDGE * 2; // 258 vertices per TRIANGLE_STRIP

export const FUNNEL_Z_THROAT = 3.4;
export const FUNNEL_Z_RIM = 0.72;
export const FUNNEL_Z_EXP = 0.88;
export const FUNNEL_R_THROAT = 0.34;
export const FUNNEL_R_RIM = 2.56; // ZUR v8.0: expanded outer radius so projected NDC rMax >= 1.54 (> sqrt(2) = 1.414) fills all 4 square corners
export const FUNNEL_R_EXP = 1.12;
export const FUNNEL_THROAT_AXIS_DROP = -0.78;
export const FUNNEL_THROAT_AXIS_EXP = 1.35;
export const SQUARE_NDC_R_MIN = 1.54;

export const RING_MIN_RADIUS = 0.16;
export const RING_MAX_RADIUS = FUNNEL_R_RIM;
export const RING_SMOOTH_PASSES = 2;
export const RING_SMOOTH_RADIUS = 2;
export const RING_DEPTH_EXP = FUNNEL_R_EXP;
export const WAVE_EXTRUSION_BOOST = 4.5;
export const WAVE_POWER_EXP = 1.25;
export const MAX_CLIFF_DISP = 0.85;

export const CAMERA_FOV_DEG = 58;
export const CAMERA_TAN_HALF_FOV = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
export const CAMERA_BASE_PITCH = 0.63; // ~36.1 degrees oblique downward camera pitch
export const CAMERA_PITCH_SWAY = 0.08;
export const CAMERA_YAW_SWAY = 0.22;
export const CAMERA_ROLL_SWAY = 0.055;
export const CAMERA_PIVOT_Z = 1.95;
export const CAMERA_DIST = 2.45;
export const CAMERA_PAN_Y = -0.10;
export const CAMERA_NEAR_CLAMP = 0.28;
export const CAMERA_DEPTH_NEAR = 0.25;
export const CAMERA_DEPTH_FAR = 8.0;
export const RIBBON_VIEW_Z_BIAS = -0.006;

export const CREST_SOLID_CORE_MIN = 0.80; // >= 80% (>= 78%) of strip width at full 1.0 opacity
export const CREST_MAX_FWIDTH = 1.0 - CREST_SOLID_CORE_MIN; // 0.20 (<= 1px fwidth AA band)
export const RIBBON_MIN_THICKNESS = 0.003;
export const RIBBON_INNER_MIN_THICKNESS = 0.0054;
export const RIBBON_MAX_THICKNESS = 0.012;
export const SILHOUETTE_HEX = "#020105";
export const SLOPE_SHADING_MAX = 0.10;

const CANYON_FLOATS_PER_VERT = 7; // wx, wy, wz, slope, peak, age, energy
const RIBBON_FLOATS_PER_VERT = 8; // wx, wy, wz, offX, offY, across, peak, ageEnergyPacked (or 9 floats -> let's use 9 floats: wx,wy,wz, offX,offY, across, peak, age, energy)
const RIBBON_STRIDE_FLOATS = 9;

export const TUNNEL_PALETTE_MODES = Object.freeze({
  "aloboi-electric": 0,
  "true-neon": 0,
  "aiu-kintsugi": 1,
  "golden-cortex": 1,
  "crimson-pulse": 2,
  "full-spectrum": 3,
  "white-static": 4,
});

export function resolveTunnelPaletteMode(palette = "aloboi-electric") {
  if (typeof palette === "number" && Number.isInteger(palette) && palette >= 0 && palette <= 4) return palette;
  return TUNNEL_PALETTE_MODES[palette] ?? 0;
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstepJS(edge0, edge1, x) {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mixScalar(a, b, t) {
  return a + (b - a) * t;
}

function mix3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/** 3D funnel depth z(t) = mix(3.4, 0.72, pow(t, 0.88)) for normalized ring age t = k / 63.0. */
export function funnelDepthZ(t) {
  return mixScalar(FUNNEL_Z_THROAT, FUNNEL_Z_RIM, Math.pow(clamp01(t), FUNNEL_Z_EXP));
}

/** 3D base funnel radius R(t) = mix(0.34, 1.95, pow(t, 1.12)) for normalized ring age t = k / 63.0. */
export function funnelRadiusR(t) {
  return mixScalar(FUNNEL_R_THROAT, FUNNEL_R_RIM, Math.pow(clamp01(t), FUNNEL_R_EXP));
}

/** Gentle 3D curved vortex horn axis y(t) so the ~36-degree oblique camera looks straight into the open t = 0 throat. */
export function funnelAxisY(t) {
  return FUNNEL_THROAT_AXIS_DROP * Math.pow(1.0 - clamp01(t), FUNNEL_THROAT_AXIS_EXP);
}

/** Normalized radial progression u(t) = pow(t, 1.12) in [0, 1]. */
export function perspectiveDepthU(t) {
  return Math.pow(clamp01(t), FUNNEL_R_EXP);
}

/** Base 3D funnel radius R(t) from 0.34 (t = 0 deep throat) out to 2.75 (t = 1 full-corner rim). */
export function baseRadiusForAge(t) {
  return funnelRadiusR(t);
}

/**
 * ZUR v8.0: Computes the minimum projected screen NDC radius hypot(ndcX, ndcY) around all 128 polar segments
 * of the outer rim (t = 1.0). Guaranteed >= 1.54 (> sqrt(2) = 1.4142) on 1:1 square viewports (aspect = 1.0)
 * so 3D wave cliffs fill all 4 corners with zero inscribed-circle black corners.
 */
export function outerRingMinNdcRadius({ aspect = 1.0, time = 0, cameraMode = "tunnel-fly", onset = 0 } = {}) {
  const cam = computeTunnelCamera(time, { cameraMode, onset });
  let minR = Infinity;
  for (let i = 0; i < RING_SEGMENTS; i += 1) {
    const theta = (i / RING_SEGMENTS) * Math.PI * 2;
    const [wx, wy, wz] = extrudeTunnelVertex3D(1.0, Math.cos(theta), Math.sin(theta), 0);
    const proj = projectWorldPoint3D(wx, wy, wz, cam, { aspect });
    const r = Math.hypot(proj.ndcX, proj.ndcY);
    if (r < minR) minR = r;
  }
  return minR;
}

/** Vertical +Y 3D mountain cliff elevation (up to 0.55..0.85 world units on strong beats). */
export function ridgeElevationForAge(displacement, t, sinTheta = 0) {
  const disp = Math.max(0, Number.isFinite(displacement) ? displacement : 0);
  const tc = clamp01(t);
  const throatEnv = 0.34 + 0.66 * smoothstepJS(0.0, 0.16, tc);
  return disp * throatEnv * (1.26 - 0.38 * sinTheta);
}

/**
 * Oblique ~36-degree 3D camera parameters (`pitch = 0.63 + 0.08 * sin(uTime * 0.32)`,
 * `yaw = 0.22 * cos(uTime * 0.24)`, slight roll, 58-deg FOV).
 */
export function computeTunnelCamera(time = 0, { cameraMode = "tunnel-fly", onset = 0 } = {}) {
  const staticCam = cameraMode === "static";
  const pitch = CAMERA_BASE_PITCH + (staticCam ? 0 : CAMERA_PITCH_SWAY * Math.sin(time * 0.32));
  const yawAmp = cameraMode === "orbit-3d" ? 0.28 : CAMERA_YAW_SWAY;
  const yaw = staticCam ? 0 : yawAmp * Math.cos(time * 0.24);
  const roll = staticCam
    ? 0
    : cameraMode === "beat-bank"
      ? 0.085 * Math.sin(time * 0.42) + 0.075 * clamp01(onset)
      : CAMERA_ROLL_SWAY * Math.sin(time * 0.19);
  return {
    pitch,
    yaw,
    roll,
    cosPitch: Math.cos(pitch),
    sinPitch: Math.sin(pitch),
    cosYaw: Math.cos(yaw),
    sinYaw: Math.sin(yaw),
    cosRoll: Math.cos(roll),
    sinRoll: Math.sin(roll),
    pivotZ: CAMERA_PIVOT_Z,
    camDist: CAMERA_DIST,
    camPanY: CAMERA_PAN_Y,
    tanHalfFov: CAMERA_TAN_HALF_FOV,
  };
}

/**
 * Extrudes one 3D funnel vertex (wx, wy, wz) at ring age t in [0, 1] and polar direction (rx, ry)
 * perpendicular to the funnel wall AND vertically in +Y (0.55..0.85 cliff height on strong beats).
 */
export function extrudeTunnelVertex3D(t, rx, ry, disp) {
  const tc = clamp01(t);
  const zBase = funnelDepthZ(tc);
  const rBase = funnelRadiusR(tc);
  const yAxis = funnelAxisY(tc);
  const throatEnv = 0.34 + 0.66 * smoothstepJS(0.0, 0.16, tc);
  const h = Math.max(0, disp) * throatEnv;
  const radialOut = h * 0.44;
  const cliffLiftY = h * (1.26 - 0.38 * ry);
  const forwardReliefZ = -h * 0.06;
  return [
    (rBase + radialOut) * rx,
    yAxis + rBase * ry + cliffLiftY,
    zBase + forwardReliefZ,
  ];
}

/**
 * Deterministic JS mirror of CANYON_VERT / RIBBON_VERT 3D camera rotation + perspective projection:
 * clipXY = viewPos.xy / (max(viewPos.z, 0.28) * tanHalfFov), plus monotonic hardware depth ndcZ in [-1, 1].
 */
export function projectWorldPoint3D(wx, wy, wz, cam, { aspect = 16 / 9, zBias = 0 } = {}) {
  const px = wx;
  const py = wy;
  const pz = wz - cam.pivotZ;

  // 1. Yaw around Y
  const x1 = px * cam.cosYaw + pz * cam.sinYaw;
  const y1 = py;
  const z1 = -px * cam.sinYaw + pz * cam.cosYaw;

  // 2. Oblique ~36-degree downward pitch around X
  const x2 = x1;
  const y2 = y1 * cam.cosPitch + z1 * cam.sinPitch;
  const z2 = -y1 * cam.sinPitch + z1 * cam.cosPitch;

  // 3. Slight camera roll around Z
  const x3 = x2 * cam.cosRoll - y2 * cam.sinRoll;
  const y3 = x2 * cam.sinRoll + y2 * cam.cosRoll;
  const z3 = z2;

  const viewX = x3;
  const viewY = y3 + cam.camPanY;
  const viewZ = z3 + cam.camDist + zBias;
  const minZ = Math.max(0.26, CAMERA_NEAR_CLAMP + zBias);
  const safeZ = Math.max(viewZ, minZ);
  const denom = safeZ * cam.tanHalfFov;
  const clipX = viewX / denom;
  const clipY = viewY / denom;
  const ndcX = aspect >= 1.0 ? clipX / aspect : clipX;
  const ndcY = aspect >= 1.0 ? clipY : clipY * aspect;
  const ndcZ = ((CAMERA_DEPTH_FAR + CAMERA_DEPTH_NEAR) * safeZ - 2.0 * CAMERA_DEPTH_FAR * CAMERA_DEPTH_NEAR)
    / ((CAMERA_DEPTH_FAR - CAMERA_DEPTH_NEAR) * safeZ);
  return { viewX, viewY, viewZ, safeZ, clipX, clipY, ndcX, ndcY, ndcZ };
}

/**
 * Deterministic JS mirror of RIBBON_FRAG's razor-crisp edge opacity profile across v_across in [-1, 1].
 * Solid core (1.0 full opacity) across >= 80% (>= 78%) of strip width, with <= 1px fwidth AA transition at the rim.
 */
export function crestEdgeAlpha(across, fwidthD = 0.08) {
  const d = Math.abs(across);
  const fw = Math.min(CREST_MAX_FWIDTH, Math.max(0.015, Number.isFinite(fwidthD) ? fwidthD : 0.08));
  return 1.0 - smoothstepJS(1.0 - fw, 1.0, d);
}

/**
 * Deterministic JS mirror of CANYON_FRAG's deep obsidian (#020105) 3D canyon wall + audio-gated slope shading.
 * Strictly <= 0.10 max channel on steep active cliffs and [0, 0, 0] (maxRGB === 0) on silence (True Silence Gate).
 */
export function sampleCanyonColor({
  slope = 0.85,
  across = null,
  peak = 0.8,
  age = 0.2,
  energy = 1,
  emission = 1,
  palette = "aloboi-electric",
} = {}) {
  const activeGate = emission > 0.001 && energy > 0.001 ? 1 : 0;
  if (!activeGate) return [0, 0, 0];
  const mode = resolveTunnelPaletteMode(palette);
  const energyGate = clamp01(energy) * activeGate;
  const baseObsidian = [0.007843, 0.003922, 0.019608]; // #020105
  const slopeFactor = across !== null
    ? smoothstepJS(0.15, 1.0, clamp01(0.5 + 0.5 * across)) * clamp01(peak)
    : clamp01(slope) * (0.35 + 0.65 * clamp01(peak));
  const slopeTint = mode === 1 || mode === 2
    ? [0.068, 0.014, 0.026] // subtle dark-crimson cliff slope shading (max R <= 0.076 <= 0.10)
    : [0.044, 0.015, 0.076]; // subtle dark-violet cliff slope shading (max B <= 0.096 <= 0.10)
  const depthFade = 1.0 - 0.35 * clamp01(age);
  return [
    Math.min(SLOPE_SHADING_MAX, baseObsidian[0] + slopeTint[0] * slopeFactor * energyGate * depthFade),
    Math.min(SLOPE_SHADING_MAX, baseObsidian[1] + slopeTint[1] * slopeFactor * energyGate * depthFade),
    Math.min(SLOPE_SHADING_MAX, baseObsidian[2] + slopeTint[2] * slopeFactor * energyGate * depthFade),
  ];
}

export const sampleSkirtColor = sampleCanyonColor;

/**
 * ZUR v9.0-C: Deterministic JS mirror of RIBBON_FRAG's high-frequency `trebAtt` + `fluxHigh`
 * traveling crest shimmer along the ~36-deg 3D WaveformRibbonTunnel ridges (strictly 0 on silence).
 */
export function computeCrestShimmer({
  theta = 0,
  age = 0.25,
  peak = 0.8,
  trebAtt = 1.0,
  fluxHigh = 0.4,
  shimmerPhase = 1.2,
  emission = 1,
  energy = 1,
} = {}) {
  const activeGate = emission > 0.001 && energy > 0.001 ? 1 : 0;
  if (!activeGate) return 0;
  const pk = clamp01(peak);
  const ag = clamp01(age);
  const drive = Math.min(1.6, Math.max(0, 0.42 * Math.max(0, trebAtt) + 1.35 * Math.max(0, fluxHigh))) * activeGate;
  if (drive <= 0) return 0;
  const waveA = 0.5 + 0.5 * Math.sin(theta * 14.0 - shimmerPhase * 1.55 + ag * 18.0);
  const waveB = 0.5 + 0.5 * Math.cos(theta * 22.0 + shimmerPhase * 1.15 - ag * 26.0);
  return Math.pow(Math.max(waveA * waveB, 1e-8), 2.2) * drive * (0.45 + 0.55 * pk);
}

/**
 * Deterministic JS mirror of the GLSL (t, peakHeight, palette) contour color ramp.
 * Active inner core strictly satisfies max(R, G, B) >= 0.90 (never uniform Rec. 709 luma).
 */
export function sampleTunnelColor(t, peakHeight = 0.5, palette = "aloboi-electric") {
  const tc = clamp01(t);
  const pk = clamp01(peakHeight);
  const mode = resolveTunnelPaletteMode(palette);

  let cInner;
  let cRim;
  let cMidA;
  let cMidB;
  let cOuterA;
  let cOuterB;

  if (mode === 1) {
    cInner = [1.0, 0.9529, 0.8196];
    cRim = [0.9569, 0.8353, 0.4549];
    cMidA = [0.8314, 0.6863, 0.2157];
    cMidB = [0.7608, 0.3412, 0.1294];
    cOuterA = [0.8824, 0.0235, 0.1137];
    cOuterB = [0.4863, 0.0157, 0.0745];
  } else if (mode === 2) {
    cInner = [1.0, 0.9529, 0.8196];
    cRim = [1.0, 0.451, 0.498];
    cMidA = [0.8824, 0.0235, 0.1137];
    cMidB = [0.6392, 0.0196, 0.1451];
    cOuterA = [0.8314, 0.6863, 0.2157];
    cOuterB = [0.4784, 0.3333, 0.0941];
  } else if (mode === 3) {
    cInner = [1.0, 1.0, 1.0];
    cRim = [0.5804, 0.9608, 1.0];
    cMidA = [0.0, 0.898, 1.0];
    cMidB = [0.902, 0.1804, 1.0];
    cOuterA = [0.4824, 0.1686, 1.0];
    cOuterB = [0.0, 0.72, 0.88];
  } else if (mode === 4) {
    cInner = [1.0, 1.0, 1.0];
    cRim = [0.92, 0.96, 1.0];
    cMidA = [0.8471, 0.9255, 1.0];
    cMidB = [0.62, 0.78, 0.92];
    cOuterA = [0.4353, 0.6353, 0.8];
    cOuterB = [0.22, 0.36, 0.49];
  } else {
    cInner = [1.0, 1.0, 1.0];
    cRim = [0.9608, 0.702, 1.0];
    cMidA = [0.902, 0.1804, 1.0];
    cMidB = [0.4824, 0.1686, 1.0];
    cOuterA = [0.0, 0.898, 1.0];
    cOuterB = [0.0196, 0.4824, 0.6824];
  }

  let col;
  if (tc < 0.18) {
    const u = tc / 0.18;
    col = mix3(cInner, cRim, u * (1.0 - pk * 0.38));
  } else if (tc < 0.56) {
    const u = (tc - 0.18) / 0.38;
    const midCol = mix3(cMidA, cMidB, smoothstepJS(0.0, 1.0, u));
    const seamIn = smoothstepJS(0.18, 0.24, tc);
    col = mix3(cRim, midCol, seamIn);
    col = mix3(col, cInner, pk * 0.24 * (1.0 - u));
  } else {
    const u = (tc - 0.56) / 0.44;
    const outerCol = mix3(cOuterA, cOuterB, smoothstepJS(0.0, 1.0, u));
    const seamIn = smoothstepJS(0.56, 0.63, tc);
    col = mix3(cMidB, outerCol, seamIn);
    col = mix3(col, cOuterA, pk * 0.44 * (1.0 - u * 0.55));
  }

  const maxRad = Math.max(col[0], col[1], col[2], 1e-5);
  const portalFloor = tc < 0.18 ? 0.94 : 0.0;
  const boost = maxRad < portalFloor ? portalFloor / maxRad : 1.0;
  return [
    Math.min(1.0, col[0] * boost),
    Math.min(1.0, col[1] * boost),
    Math.min(1.0, col[2] * boost),
  ];
}

const CAMERA_PROJECT_GLSL = `
uniform float u_aspect;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;
uniform float u_tanHalfFov;
uniform float u_camPitch;
uniform float u_camYaw;
uniform float u_camRoll;
uniform float u_camPivotZ;
uniform float u_camPanY;
uniform float u_camDist;

vec3 worldToView(vec3 worldPos) {
  vec3 p = vec3(worldPos.x, worldPos.y, worldPos.z - u_camPivotZ);
  float cy = cos(u_camYaw);
  float sy = sin(u_camYaw);
  vec3 p1 = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);

  float cp = cos(u_camPitch);
  float sp = sin(u_camPitch);
  vec3 p2 = vec3(p1.x, p1.y * cp + p1.z * sp, -p1.y * sp + p1.z * cp);

  float cr = cos(u_camRoll);
  float sr = sin(u_camRoll);
  vec3 p3 = vec3(p2.x * cr - p2.y * sr, p2.x * sr + p2.y * cr, p2.z);
  return vec3(p3.x, p3.y + u_camPanY, p3.z + u_camDist);
}

vec4 viewToClip(vec3 viewPos, vec2 screenOffset, float zBias) {
  float minZ = max(0.26, 0.28 + zBias);
  float safeZ = max(viewPos.z + zBias, minZ);
  vec2 clipXY = viewPos.xy / (safeZ * u_tanHalfFov);
  vec2 ndc = u_aspect >= 1.0 ? vec2(clipXY.x / u_aspect, clipXY.y) : vec2(clipXY.x, clipXY.y * u_aspect);
  ndc += screenOffset + vec2(u_viewportXOffset, u_viewportYOffset);
  float nearP = 0.25;
  float farP = 8.0;
  float clipZ = ((farP + nearP) * safeZ - 2.0 * farP * nearP) / (farP - nearP);
  return vec4(ndc * safeZ, clipZ, safeZ);
}
`;

const CANYON_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_worldPos;
layout(location = 1) in vec4 a_meta; // x = slope, y = peak, z = age, w = energy

${CAMERA_PROJECT_GLSL}

out float v_slope;
out float v_peak;
out float v_age;
out float v_energy;

void main() {
  vec3 viewPos = worldToView(a_worldPos);
  gl_Position = viewToClip(viewPos, vec2(0.0), 0.0);
  v_slope = a_meta.x;
  v_peak = a_meta.y;
  v_age = a_meta.z;
  v_energy = a_meta.w;
}
`;

const CANYON_FRAG = `#version 300 es
precision highp float;

uniform float u_emission;
uniform int u_paletteMode;

in float v_slope;
in float v_peak;
in float v_age;
in float v_energy;
out vec4 fragColor;

void main() {
  // Strictly gate base #020105 obsidian canyon wall AND <= 0.10 slope shading by audio energy & emission (0.0 on silence)
  float activeGate = step(0.001, u_emission) * step(0.001, v_energy);
  float energyGate = clamp(v_energy, 0.0, 1.0) * activeGate;
  vec3 baseObsidian = vec3(0.007843, 0.003922, 0.019608) * activeGate; // #020105
  float slopeFactor = clamp(v_slope, 0.0, 1.0) * (0.35 + 0.65 * clamp(v_peak, 0.0, 1.0));
  vec3 slopeTint = (u_paletteMode == 1 || u_paletteMode == 2)
    ? vec3(0.068, 0.014, 0.026)
    : vec3(0.044, 0.015, 0.076);
  vec3 canyon = min(vec3(0.10) * activeGate, baseObsidian + slopeTint * slopeFactor * energyGate * (1.0 - 0.35 * clamp(v_age, 0.0, 1.0)));
  fragColor = vec4(canyon, 1.0);
}
`;

const RIBBON_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_worldPos;
layout(location = 1) in vec2 a_screenOffset;
layout(location = 2) in vec4 a_ribbonMeta; // x = across, y = peak, z = age, w = energy

uniform float u_zBias;
${CAMERA_PROJECT_GLSL}

out float v_across;
out float v_peak;
out float v_age;
out float v_energy;
out vec2 v_worldXY;

void main() {
  vec3 viewPos = worldToView(a_worldPos);
  gl_Position = viewToClip(viewPos, a_screenOffset, u_zBias);
  v_across = a_ribbonMeta.x;
  v_peak = a_ribbonMeta.y;
  v_age = a_ribbonMeta.z;
  v_energy = a_ribbonMeta.w;
  v_worldXY = a_worldPos.xy;
}
`;

const RIBBON_FRAG = `#version 300 es
precision highp float;

uniform float u_emission;
uniform float u_hueShift;
uniform float u_hueCycleSpeed;
uniform float u_time;
uniform float u_onset;
uniform float u_bass;
uniform float u_gain;
uniform float u_trebAtt;
uniform float u_fluxHigh;
uniform float u_shimmerPhase;
uniform int u_paletteMode;
uniform sampler2D u_audioTex;

in float v_across;
in float v_peak;
in float v_age;
in float v_energy;
in vec2 v_worldXY;
out vec4 fragColor;

const float TAU = 6.28318530718;

vec3 hueRotateSat(vec3 c, float turns) {
  vec3 result = c;
  float peak = max(c.r, max(c.g, c.b));
  if (peak > 1e-5 && abs(turns) >= 1e-4) {
    float low = min(c.r, min(c.g, c.b));
    float origSat = (peak - low) / peak;
    float a = turns * TAU;
    vec3 k = vec3(0.57735026919);
    float ca = cos(a);
    float sa = sin(a);
    vec3 rot = max(c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca), vec3(0.0));
    float rPeak = max(rot.r, max(rot.g, rot.b));
    float rLow = min(rot.r, min(rot.g, rot.b));
    if (rPeak > 1e-5) {
      vec3 pure = (rot - rLow) / max(rPeak - rLow, 1e-5);
      vec3 satRestored = mix(vec3(1.0), pure, origSat) * peak;
      result = origSat > 1e-3 ? satRestored : rot * (peak / rPeak);
    }
  }
  return result;
}

vec3 tunnelPalette(float t, float pk, int mode) {
  vec3 cInner  = vec3(1.0);
  vec3 cRim    = vec3(1.0);
  vec3 cMidA   = vec3(1.0);
  vec3 cMidB   = vec3(1.0);
  vec3 cOuterA = vec3(1.0);
  vec3 cOuterB = vec3(1.0);

  if (mode == 1) {
    cInner  = vec3(1.0000, 0.9529, 0.8196);
    cRim    = vec3(0.9569, 0.8353, 0.4549);
    cMidA   = vec3(0.8314, 0.6863, 0.2157);
    cMidB   = vec3(0.7608, 0.3412, 0.1294);
    cOuterA = vec3(0.8824, 0.0235, 0.1137);
    cOuterB = vec3(0.4863, 0.0157, 0.0745);
  } else if (mode == 2) {
    cInner  = vec3(1.0000, 0.9529, 0.8196);
    cRim    = vec3(1.0000, 0.4510, 0.4980);
    cMidA   = vec3(0.8824, 0.0235, 0.1137);
    cMidB   = vec3(0.6392, 0.0196, 0.1451);
    cOuterA = vec3(0.8314, 0.6863, 0.2157);
    cOuterB = vec3(0.4784, 0.3333, 0.0941);
  } else if (mode == 3) {
    cInner  = vec3(1.0000, 1.0000, 1.0000);
    cRim    = vec3(0.5804, 0.9608, 1.0000);
    cMidA   = vec3(0.0000, 0.8980, 1.0000);
    cMidB   = vec3(0.9020, 0.1804, 1.0000);
    cOuterA = vec3(0.4824, 0.1686, 1.0000);
    cOuterB = vec3(0.0000, 0.7200, 0.8800);
  } else if (mode == 4) {
    cInner  = vec3(1.0000, 1.0000, 1.0000);
    cRim    = vec3(0.9200, 0.9600, 1.0000);
    cMidA   = vec3(0.8471, 0.9255, 1.0000);
    cMidB   = vec3(0.6200, 0.7800, 1.0000);
    cOuterA = vec3(0.4353, 0.6353, 0.8000);
    cOuterB = vec3(0.2200, 0.3600, 0.4900);
  } else {
    cInner  = vec3(1.0000, 1.0000, 1.0000);
    cRim    = vec3(0.9608, 0.7020, 1.0000);
    cMidA   = vec3(0.9020, 0.1804, 1.0000);
    cMidB   = vec3(0.4824, 0.1686, 1.0000);
    cOuterA = vec3(0.0000, 0.8980, 1.0000);
    cOuterB = vec3(0.0196, 0.4824, 0.6824);
  }

  vec3 col = vec3(0.0);
  if (t < 0.18) {
    float u = t / 0.18;
    col = mix(cInner, cRim, u * (1.0 - pk * 0.38));
  } else if (t < 0.56) {
    float u = (t - 0.18) / 0.38;
    vec3 midCol = mix(cMidA, cMidB, smoothstep(0.0, 1.0, u));
    float seamIn = smoothstep(0.18, 0.24, t);
    col = mix(cRim, midCol, seamIn);
    col = mix(col, cInner, pk * 0.26 * (1.0 - u));
  } else {
    float u = (t - 0.56) / 0.44;
    vec3 outerCol = mix(cOuterA, cOuterB, smoothstep(0.0, 1.0, u));
    float seamIn = smoothstep(0.56, 0.63, t);
    col = mix(cMidB, outerCol, seamIn);
    col = mix(col, cOuterA, pk * 0.44 * (1.0 - u * 0.55));
  }
  return col;
}

void main() {
  float activeGate = step(0.001, u_emission) * step(0.001, v_energy);
  if (activeGate <= 0.0) discard;

  float d = abs(v_across);
  float pk = clamp(v_peak, 0.0, 1.0);
  float age = clamp(v_age, 0.0, 1.0);

  // Razor-crisp solid core (>= 80% of strip width at full 1.0 opacity, <= 1px fwidth tight AA edge; zero soft blur)
  float fw = clamp(fwidth(d), 0.015, 0.20);
  float edgeAA = 1.0 - smoothstep(1.0 - fw, 1.0, d);

  float sparkle = texture(u_audioTex, vec2(age, 0.25)).r;
  vec3 base = tunnelPalette(age, pk, u_paletteMode);
  float liveHue = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed - age * 0.22) + 0.045 * clamp(u_onset, 0.0, 1.0) + 0.025 * clamp(u_bass, 0.0, 1.0)
    : 0.0);
  vec3 tinted = abs(liveHue) > 0.001
    ? mix(base, hueRotateSat(base, liveHue), smoothstep(0.08, 0.24, age))
    : base;

  // Blazing core highlight near portal throat + on elevated 3D wave cliff fingers
  float innerWeight = smoothstep(0.22, 0.0, age);
  vec3 hotRim = (u_paletteMode == 1 || u_paletteMode == 2) ? vec3(1.0, 0.965, 0.86) : vec3(1.0);
  vec3 col = mix(tinted, hotRim, 0.62 * innerWeight + 0.30 * pk * smoothstep(0.85, 0.0, age));

  // ZUR v9.0-C: High-frequency trebAtt + fluxHigh incandescent gold/cyan shimmer ripples traveling along 3D crests
  float theta = atan(v_worldXY.y, v_worldXY.x);
  float shimmerDrive = clamp(0.42 * u_trebAtt + 1.35 * u_fluxHigh, 0.0, 1.6) * activeGate;
  float waveA = 0.5 + 0.5 * sin(theta * 14.0 - u_shimmerPhase * 1.55 + age * 18.0);
  float waveB = 0.5 + 0.5 * cos(theta * 22.0 + u_shimmerPhase * 1.15 - age * 26.0);
  float crestShimmer = pow(max(waveA * waveB, 1e-8), 2.2) * shimmerDrive * (0.45 + 0.55 * pk);
  vec3 shimmerTint = (u_paletteMode == 1 || u_paletteMode == 2)
    ? vec3(1.0, 0.94, 0.72)
    : vec3(0.80, 0.98, 1.0);
  col = mix(col, shimmerTint, clamp(crestShimmer * 0.58, 0.0, 0.75));

  float maxRad = max(col.r, max(col.g, col.b));
  float portalFloor = mix(0.0, 0.94, smoothstep(0.20, 0.0, age));
  float radScale = maxRad > 1e-4 ? max(1.0, portalFloor / maxRad) : 1.0;
  col *= radScale;

  float outerFade = 1.0 - smoothstep(0.94, 1.0, age) * 0.16;
  float ringVis = clamp(v_energy * 1.38, 0.0, 1.0) * outerFade * activeGate;
  float intensity = clamp((1.08 + 0.18 * u_gain + 0.12 * sparkle + 0.20 * pk + 0.24 * crestShimmer) * activeGate, 0.0, 1.55);
  fragColor = vec4(min(col * intensity, vec3(1.0)), edgeAA * ringVis);
}
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const msg = gl.getShaderInfoLog(shader) || "waveform-ribbon-tunnel shader compile failed";
    gl.deleteShader(shader);
    throw new Error(msg);
  }
  return shader;
}

function link(gl, vertSrc, fragSrc) {
  const program = gl.createProgram();
  const vs = compile(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragSrc);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const msg = gl.getProgramInfoLog(program) || "waveform-ribbon-tunnel program link failed";
    gl.deleteProgram(program);
    throw new Error(msg);
  }
  return program;
}

function cameraUniformLocations(gl, prog) {
  return {
    aspect: gl.getUniformLocation(prog, "u_aspect"),
    vx: gl.getUniformLocation(prog, "u_viewportXOffset"),
    vy: gl.getUniformLocation(prog, "u_viewportYOffset"),
    tanHalfFov: gl.getUniformLocation(prog, "u_tanHalfFov"),
    camPitch: gl.getUniformLocation(prog, "u_camPitch"),
    camYaw: gl.getUniformLocation(prog, "u_camYaw"),
    camRoll: gl.getUniformLocation(prog, "u_camRoll"),
    camPivotZ: gl.getUniformLocation(prog, "u_camPivotZ"),
    camPanY: gl.getUniformLocation(prog, "u_camPanY"),
    camDist: gl.getUniformLocation(prog, "u_camDist"),
  };
}

function bindCameraUniforms(gl, loc, cam, aspect, vx, vy) {
  gl.uniform1f(loc.aspect, aspect);
  gl.uniform1f(loc.vx, vx);
  gl.uniform1f(loc.vy, vy);
  gl.uniform1f(loc.tanHalfFov, cam.tanHalfFov);
  gl.uniform1f(loc.camPitch, cam.pitch);
  gl.uniform1f(loc.camYaw, cam.yaw);
  gl.uniform1f(loc.camRoll, cam.roll);
  gl.uniform1f(loc.camPivotZ, cam.pivotZ);
  gl.uniform1f(loc.camPanY, cam.camPanY);
  gl.uniform1f(loc.camDist, cam.camDist);
}

/**
 * Pure zero-allocation circular history buffer of 64 polar 3D audio rings (128 segments, exact 0 === 2π closure).
 */
export class RibbonRingBuffer {
  constructor(ringCount = RING_COUNT, segments = RING_SEGMENTS) {
    this.ringCount = ringCount;
    this.segments = segments;
    this.stride = segments + 1;
    this.radii = new Float32Array(ringCount * this.stride);
    this.displacements = new Float32Array(ringCount * this.stride);
    this.energy = new Float32Array(ringCount);
    this.thickness = new Float32Array(ringCount);
    this.head = 0;

    // Pre-allocated ping-pong smoothing scratch buffers (zero per-frame GC)
    this._smoothA = new Float32Array(segments);
    this._smoothB = new Float32Array(segments);
    this.cosTable = new Float32Array(this.stride);
    this.sinTable = new Float32Array(this.stride);
    for (let i = 0; i < segments; i += 1) {
      const theta = (i / segments) * Math.PI * 2;
      this.cosTable[i] = Math.cos(theta);
      this.sinTable[i] = Math.sin(theta);
    }
    this.cosTable[segments] = this.cosTable[0];
    this.sinTable[segments] = this.sinTable[0];

    this.reset();
  }

  reset() {
    this.radii.fill(RING_MIN_RADIUS);
    this.displacements.fill(0);
    this.energy.fill(0);
    this.thickness.fill(RIBBON_MIN_THICKNESS);
    this.head = 0;
    this._silentStreak = 0;
  }

  /**
   * Pushes one live frame into the circular buffer at t = 0 from the 512x2 R8 audio buffer.
   * Uses pow(abs(wave), 1.25) + bass/mid/synth harmonic bins with 4.5x wave peak extrusion and a
   * tight radius-2 circular wrap kernel so 4–7 dramatic sculptural 3D wave fingers rise sharply
   * out of the dark obsidian funnel wall without over-smoothing into a flat rounded square.
   */
  pushFrame(audioData, { bass = 0, mid = 0, onset = 0, emission = 1, cleanGate = 1, r0 = RING_MIN_RADIUS, phase = 0 } = {}) {
    const slot = this.head;
    const baseOffset = slot * this.stride;
    const gate = Math.max(0, Math.min(1, cleanGate));
    const em = Math.max(0, Math.min(1, emission));
    const minFloor = Math.max(RING_MIN_RADIUS, r0);

    if (em <= 0.001 || gate <= 0.001) {
      this._silentStreak = (this._silentStreak || 0) + 1;
      // Preserve staccato kick rings across brief <=14-frame inter-beat gaps so waves travel to all 4 corners (k=63),
      // while decaying all 64 rings cleanly to 0 within 36 consecutive silent frames (True Silence Gate).
      const decay = this._silentStreak <= 14 ? 0.94 : 0.65;
      for (let r = 0; r < this.ringCount; r += 1) {
        this.energy[r] *= decay;
        if (this.energy[r] < 0.004) this.energy[r] = 0;
      }
      for (let i = 0; i <= this.segments; i += 1) {
        this.radii[baseOffset + i] = minFloor;
        this.displacements[baseOffset + i] = 0;
      }
      this.energy[slot] = 0;
      this.thickness[slot] = RIBBON_MIN_THICKNESS;
      this.head = (this.head + 1) % this.ringCount;
      return slot;
    }
    this._silentStreak = 0;

    const n = this.segments;
    const bufA = this._smoothA;
    const bufB = this._smoothB;
    const driveGain = WAVE_EXTRUSION_BOOST * (0.145 + 0.115 * bass + 0.085 * mid + 0.075 * onset) * gate;

    for (let i = 0; i < n; i += 1) {
      const theta = (i / n) * Math.PI * 2;

      // 2π-periodic time-domain waveform lookup -> pow(abs(wave), 1.25)
      const waveU2 = 0.5 - 0.5 * Math.cos(theta * 2.0 + phase * 0.35);
      const waveU3 = 0.5 - 0.5 * Math.cos(theta * 3.0 - phase * 0.24);
      const wBinA = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(8 + waveU2 * 384));
      const wBinB = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(24 + waveU3 * 436));
      const waveA = audioData ? ((audioData[AUDIO_TEX_WIDTH + wBinA] - 128) / 127.5) : 0;
      const waveB = audioData ? ((audioData[AUDIO_TEX_WIDTH + wBinB] - 128) / 127.5) : 0;
      const wave = 0.58 * waveA + 0.42 * waveB;
      const waveShaped = Math.pow(Math.abs(wave), WAVE_POWER_EXP);

      // Bass / mid / synth harmonic bins folded smoothly around 0..2π
      const fold2U = 0.5 - 0.5 * Math.cos(theta * 2.0 + 0.25);
      const fold3U = 0.5 - 0.5 * Math.cos(theta * 3.0 - 0.45);
      const fold5U = 0.5 - 0.5 * Math.cos(theta * 5.0 + 0.85);
      const lowBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(2 + fold2U * 94));
      const midBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(18 + fold3U * 172));
      const synthBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(40 + fold5U * 240));

      const fftBass = audioData ? audioData[lowBin] / 255 : 0;
      const fftMid = audioData ? audioData[midBin] / 255 : 0;
      const fftSynth = audioData ? audioData[synthBin] / 255 : 0;
      const synthHarmonic = Math.pow(Math.max(0, fftBass * 0.44 + fftMid * 0.36 + fftSynth * 0.20), WAVE_POWER_EXP);

      // 4–7 sculptural wave fingers around the 360° ring (deep valleys between fingers; strictly 0 when audio = 0)
      const fingerField = Math.max(
        0,
        0.44
          + 0.34 * Math.cos(theta * 5.0 + phase * 0.34)
          + 0.24 * Math.cos(theta * 6.0 - phase * 0.26 + 0.70)
          + 0.18 * Math.cos(theta * 4.0 + phase * 0.19 - 1.05),
      );
      const fingerEnvelope = Math.pow(fingerField, 1.32);

      bufA[i] = (waveShaped * 0.56 + synthHarmonic * 0.54) * fingerEnvelope * driveGain;
    }

    // Tight radius-2 circular wrap-around smoothing kernel (2 passes: preserves sharp 4–7 sculptural wave fingers)
    let src = bufA;
    let dst = bufB;
    const rad = RING_SMOOTH_RADIUS;
    const invKernel = 1 / (rad * 2 + 1);
    for (let pass = 0; pass < RING_SMOOTH_PASSES; pass += 1) {
      for (let i = 0; i < n; i += 1) {
        let sum = 0;
        for (let k = -rad; k <= rad; k += 1) {
          sum += src[(i + k + n) % n];
        }
        dst[i] = sum * invKernel;
      }
      const tmp = src;
      src = dst;
      dst = tmp;
    }

    // Anchor deep canyon valleys cleanly to 0 displacement so tall wave cliffs rise sharply out of the funnel wall
    let minDisp = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (src[i] < minDisp) minDisp = src[i];
    }
    const valleyAnchor = Number.isFinite(minDisp) ? minDisp * 0.94 : 0;

    for (let i = 0; i < n; i += 1) {
      const rawDisp = Math.max(0, src[i] - valleyAnchor);
      const disp = MAX_CLIFF_DISP * Math.tanh(rawDisp / 0.62);
      this.displacements[baseOffset + i] = disp;
      this.radii[baseOffset + i] = minFloor + disp;
    }
    this.displacements[baseOffset + n] = this.displacements[baseOffset];
    this.radii[baseOffset + n] = this.radii[baseOffset];

    const dynThick = RIBBON_INNER_MIN_THICKNESS
      + Math.min(1, bass * 0.55 + onset * 0.65) * (RIBBON_MAX_THICKNESS - RIBBON_INNER_MIN_THICKNESS);
    this.thickness[slot] = Math.max(RIBBON_MIN_THICKNESS, Math.min(RIBBON_MAX_THICKNESS, dynThick));
    this.energy[slot] = Math.max(0.32, Math.min(1.4, (0.64 + 0.60 * bass + 0.45 * mid + 0.55 * onset) * em));
    this.head = (this.head + 1) % this.ringCount;
    return slot;
  }

  /** Returns the ring slot index at `ageIndex` (0 = newest deep throat, ringCount - 1 = oldest foreground rim). */
  slotForAgeIndex(ageIndex) {
    return (this.head - 1 - ageIndex + this.ringCount * 2) % this.ringCount;
  }

  static zScaleForAge(t) {
    return perspectiveDepthU(t);
  }

  static baseRadiusForAge(t) {
    return funnelRadiusR(t);
  }

  static scaleForAge(t) {
    return funnelRadiusR(t) / FUNNEL_R_THROAT;
  }
}

/**
 * Pure 3D oblique perspective ring projection (shared by WaveformRibbonTunnel.render and contract tests):
 * Builds 3D funnel coordinates (outWorldX, outWorldY, outWorldZ) for ring `slot` at normalized age `t in [0, 1]`
 * and projects through the ~36-degree oblique 3D camera into screen NDC `(outX, outY)` + view depth `outViewZ`
 * and hardware NDC depth `outNdcZ`.
 */
export function projectTunnelRing(
  buffer,
  slot,
  t,
  {
    time = 0,
    onset = 0,
    aspect = 16 / 9,
    cameraMode = "tunnel-fly",
    camera = null,
    zBias = 0,
    outX = new Float32Array(buffer.stride),
    outY = new Float32Array(buffer.stride),
    outViewZ = new Float32Array(buffer.stride),
    outNdcZ = new Float32Array(buffer.stride),
    outWorldX = new Float32Array(buffer.stride),
    outWorldY = new Float32Array(buffer.stride),
    outWorldZ = new Float32Array(buffer.stride),
    outPeak = new Float32Array(buffer.stride),
  } = {},
) {
  const segs = buffer.segments;
  const stride = buffer.stride;
  const cosT = buffer.cosTable;
  const sinT = buffer.sinTable;
  const tc = clamp01(t);
  const cam = camera || computeTunnelCamera(time, { cameraMode, onset });
  const zBase = funnelDepthZ(tc);
  const rBase = funnelRadiusR(tc);

  const twist = tc * 0.10 + (cameraMode === "static" ? 0 : time * 0.035);
  const ct = Math.cos(twist);
  const st = Math.sin(twist);
  const base = slot * stride;

  for (let i = 0; i < segs; i += 1) {
    const disp = buffer.displacements
      ? buffer.displacements[base + i]
      : Math.max(0, buffer.radii[base + i] - RING_MIN_RADIUS);
    const peakNorm = clamp01(disp / 0.58);
    const rx = cosT[i] * ct - sinT[i] * st;
    const ry = cosT[i] * st + sinT[i] * ct;

    const [wx, wy, wz] = extrudeTunnelVertex3D(tc, rx, ry, disp);
    const proj = projectWorldPoint3D(wx, wy, wz, cam, { aspect, zBias });

    outWorldX[i] = wx;
    outWorldY[i] = wy;
    outWorldZ[i] = wz;
    outX[i] = proj.ndcX;
    outY[i] = proj.ndcY;
    outViewZ[i] = proj.viewZ;
    outNdcZ[i] = proj.ndcZ;
    outPeak[i] = peakNorm;
  }

  outWorldX[segs] = outWorldX[0];
  outWorldY[segs] = outWorldY[0];
  outWorldZ[segs] = outWorldZ[0];
  outX[segs] = outX[0];
  outY[segs] = outY[0];
  outViewZ[segs] = outViewZ[0];
  outNdcZ[segs] = outNdcZ[0];
  outPeak[segs] = outPeak[0];

  return {
    outX,
    outY,
    outViewZ,
    outNdcZ,
    outWorldX,
    outWorldY,
    outWorldZ,
    outPeak,
    zBase,
    rBase,
    camera: cam,
  };
}

/**
 * WebGL2 ScenePlugin for `waveform-ribbon-tunnel`
 * (Oblique ~36-degree 3D Perspective + Two-Pass Hardware gl.DEPTH_TEST Occlusion, Triangle-Strip only).
 */
export class WaveformRibbonTunnel {
  constructor(gl) {
    this.gl = gl;
    this.ready = false;
    this.buffer = new RibbonRingBuffer(RING_COUNT, RING_SEGMENTS);

    const totalGrid = RING_COUNT * RING_VERTS_PER_EDGE;
    this._gridWX = new Float32Array(totalGrid);
    this._gridWY = new Float32Array(totalGrid);
    this._gridWZ = new Float32Array(totalGrid);
    this._gridSX = new Float32Array(totalGrid);
    this._gridSY = new Float32Array(totalGrid);
    this._gridPeak = new Float32Array(totalGrid);
    this._gridSlope = new Float32Array(totalGrid);
    this._ringEnergy = new Float32Array(RING_COUNT);
    this._ringHalfW = new Float32Array(RING_COUNT);

    this.canyonVerts = new Float32Array(CANYON_STRIP_COUNT * VERTS_PER_STRIP * CANYON_FLOATS_PER_VERT);
    this.ribbonVerts = new Float32Array(RING_COUNT * VERTS_PER_STRIP * RIBBON_STRIDE_FLOATS);
    this.time = 0;
    this.shimmerPhase = 0;
    this.init();
  }

  init() {
    const gl = this.gl;
    this.dispose();
    this.canyonProg = link(gl, CANYON_VERT, CANYON_FRAG);
    this.skirtProg = this.canyonProg; // backwards-compat alias for program-link health checks
    this.ribbonProg = link(gl, RIBBON_VERT, RIBBON_FRAG);

    // Pass 1 VAO/VBO: 3D solid obsidian canyon surface mesh (7 floats = 28 bytes/vert)
    this.canyonVao = gl.createVertexArray();
    this.canyonVbo = gl.createBuffer();
    gl.bindVertexArray(this.canyonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.canyonVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.canyonVerts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, CANYON_FLOATS_PER_VERT * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, CANYON_FLOATS_PER_VERT * 4, 12);

    // Pass 2 VAO/VBO: 3D glowing neon ridge ribbons (9 floats = 36 bytes/vert)
    this.ribbonVao = gl.createVertexArray();
    this.ribbonVbo = gl.createBuffer();
    gl.bindVertexArray(this.ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.ribbonVerts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, RIBBON_STRIDE_FLOATS * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, RIBBON_STRIDE_FLOATS * 4, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, RIBBON_STRIDE_FLOATS * 4, 20);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.canyonLoc = {
      ...cameraUniformLocations(gl, this.canyonProg),
      emission: gl.getUniformLocation(this.canyonProg, "u_emission"),
      paletteMode: gl.getUniformLocation(this.canyonProg, "u_paletteMode"),
    };
    this.ribbonLoc = {
      ...cameraUniformLocations(gl, this.ribbonProg),
      zBias: gl.getUniformLocation(this.ribbonProg, "u_zBias"),
      emission: gl.getUniformLocation(this.ribbonProg, "u_emission"),
      hueShift: gl.getUniformLocation(this.ribbonProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.ribbonProg, "u_hueCycleSpeed"),
      time: gl.getUniformLocation(this.ribbonProg, "u_time"),
      onset: gl.getUniformLocation(this.ribbonProg, "u_onset"),
      bass: gl.getUniformLocation(this.ribbonProg, "u_bass"),
      gain: gl.getUniformLocation(this.ribbonProg, "u_gain"),
      trebAtt: gl.getUniformLocation(this.ribbonProg, "u_trebAtt"),
      fluxHigh: gl.getUniformLocation(this.ribbonProg, "u_fluxHigh"),
      shimmerPhase: gl.getUniformLocation(this.ribbonProg, "u_shimmerPhase"),
      paletteMode: gl.getUniformLocation(this.ribbonProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.ribbonProg, "u_audioTex"),
    };
    this.ready = true;
  }

  resize() {
    // Uses target framebuffer hardware depth attachment directly; zero extra offscreen FBO allocation.
  }

  render({
    audioData,
    audioTexture,
    frame,
    perceptual = null,
    width,
    height,
    viewportXOffset = 0,
    viewportYOffset = 0,
    emission = 1,
    cleanGate = 1,
    hueShift = 0,
    hueCycleSpeed = 0,
    gain = 1,
    palette = "aloboi-electric",
    cameraMode = "tunnel-fly",
    targetFramebuffer = null,
  }) {
    if (!this.ready || !this.gl) return;
    const gl = this.gl;
    const dt = Math.min(Math.max(frame?.delta ?? 0.016, 0), 0.05);
    this.time += dt;

    const p = perceptual || frame?.perceptual || null;
    const trebAtt = p ? Math.max(0, p.trebAtt || 0) : Math.max(0, (frame?.high ?? 0) * 1.25);
    const fluxHigh = p ? Math.max(0, p.fluxHigh || 0) : Math.max(0, (frame?.onset ?? 0) * 0.45);
    this.shimmerPhase = (this.shimmerPhase + dt * (2.6 + 7.5 * Math.min(fluxHigh, 1.5) + 2.4 * Math.min(trebAtt, 2.0))) % 4096;

    const onset = frame?.onset ?? 0;
    this.buffer.pushFrame(audioData, {
      bass: frame?.bass ?? 0,
      mid: frame?.mid ?? 0,
      onset,
      emission,
      cleanGate,
      phase: this.time,
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    try {
      if (emission <= 0.001 || cleanGate <= 0.001) return;

      const ringCount = this.buffer.ringCount;
      const segs = this.buffer.segments;
      const stride = this.buffer.stride;
      const aspect = width / Math.max(height, 1);
      const cam = computeTunnelCamera(this.time, { cameraMode, onset });
      const paletteMode = resolveTunnelPaletteMode(palette);

      const gWX = this._gridWX;
      const gWY = this._gridWY;
      const gWZ = this._gridWZ;
      const gSX = this._gridSX;
      const gSY = this._gridSY;
      const gPeak = this._gridPeak;
      const gSlope = this._gridSlope;
      const rEnergy = this._ringEnergy;
      const rHalfW = this._ringHalfW;
      const cosT = this.buffer.cosTable;
      const sinT = this.buffer.sinTable;

      let anyActiveRing = false;

      // Build 3D world & screen-projected ring grid for k = 0 (t = 0 deep throat) -> k = 63 (t = 1 foreground rim)
      for (let k = 0; k < ringCount; k += 1) {
        const slot = this.buffer.slotForAgeIndex(k);
        const e = this.buffer.energy[slot];
        rEnergy[k] = e;
        if (e > 0.001) anyActiveRing = true;

        const t = k / (ringCount - 1);
        const innerBoost = t < 0.22 ? (1.0 - t / 0.22) : 0.0;
        const perspScale = 0.72 + 0.58 * t;
        const ringThickScale = this.buffer.thickness[slot] / RIBBON_MAX_THICKNESS;
        rHalfW[k] = (RIBBON_MIN_THICKNESS + 0.0015 * perspScale + innerBoost * 0.0010) * (0.86 + 0.14 * ringThickScale);

        const zBase = funnelDepthZ(t);
        const rBase = funnelRadiusR(t);
        const yAxis = funnelAxisY(t);
        const throatEnv = 0.34 + 0.66 * smoothstepJS(0.0, 0.16, t);
        const twist = t * 0.10 + (cameraMode === "static" ? 0 : this.time * 0.035);
        const ct = Math.cos(twist);
        const st = Math.sin(twist);

        const bufBase = slot * stride;
        const rowBase = k * stride;

        for (let i = 0; i < segs; i += 1) {
          const disp = this.buffer.displacements[bufBase + i];
          const prevDisp = this.buffer.displacements[bufBase + ((i + segs - 1) % segs)];
          const nextDisp = this.buffer.displacements[bufBase + ((i + 1) % segs)];
          const angGrad = Math.abs(nextDisp - prevDisp) * 3.8;
          const h = disp * throatEnv;

          const rx = cosT[i] * ct - sinT[i] * st;
          const ry = cosT[i] * st + sinT[i] * ct;

          const wx = (rBase + h * 0.44) * rx;
          const wy = yAxis + rBase * ry + h * (1.26 - 0.38 * ry);
          const wz = zBase - h * 0.06;

          // Project for screen-tangent normal computation (matches RIBBON_VERT bit-for-bit)
          const pz = wz - cam.pivotZ;
          const x1 = wx * cam.cosYaw + pz * cam.sinYaw;
          const z1 = -wx * cam.sinYaw + pz * cam.cosYaw;
          const y2 = wy * cam.cosPitch + z1 * cam.sinPitch;
          const z2 = -wy * cam.sinPitch + z1 * cam.cosPitch;
          const vx = x1 * cam.cosRoll - y2 * cam.sinRoll;
          const vy = x1 * cam.sinRoll + y2 * cam.cosRoll + cam.camPanY;
          const vz = Math.max(z2 + cam.camDist + RIBBON_VIEW_Z_BIAS, 0.274);
          const invDenom = 1.0 / (vz * cam.tanHalfFov);
          const clipX = vx * invDenom;
          const clipY = vy * invDenom;

          const outIdx = rowBase + i;
          gWX[outIdx] = wx;
          gWY[outIdx] = wy;
          gWZ[outIdx] = wz;
          gSX[outIdx] = aspect >= 1.0 ? clipX / aspect : clipX;
          gSY[outIdx] = aspect >= 1.0 ? clipY : clipY * aspect;
          gPeak[outIdx] = clamp01(disp / 0.58);
          gSlope[outIdx] = clamp01(angGrad + gPeak[outIdx] * 0.55);
        }

        // Exact 0 === 2π seam closure
        const endIdx = rowBase + segs;
        gWX[endIdx] = gWX[rowBase];
        gWY[endIdx] = gWY[rowBase];
        gWZ[endIdx] = gWZ[rowBase];
        gSX[endIdx] = gSX[rowBase];
        gSY[endIdx] = gSY[rowBase];
        gPeak[endIdx] = gPeak[rowBase];
        gSlope[endIdx] = gSlope[rowBase];
      }

      if (!anyActiveRing) return;

      // Pass 1: Build & draw solid 3D obsidian canyon surface mesh (TRIANGLE_STRIP between ring k and k + 1).
      // Inner t = 0 (k = 0) portal throat is left uncapped so the open throat remains a pure black void.
      const canyonV = this.canyonVerts;
      let cPtr = 0;
      for (let k = 0; k < ringCount - 1; k += 1) {
        const rowA = k * stride;
        const rowB = (k + 1) * stride;
        const ageA = k / (ringCount - 1);
        const ageB = (k + 1) / (ringCount - 1);
        const eA = rEnergy[k];
        const eB = rEnergy[k + 1];

        for (let i = 0; i <= segs; i += 1) {
          const idxA = rowA + i;
          const idxB = rowB + i;
          const cliffStep = clamp01(Math.abs(gWY[idxB] - gWY[idxA]) * 2.4);
          const slopeA = Math.max(gSlope[idxA], cliffStep);
          const slopeB = Math.max(gSlope[idxB], cliffStep);

          canyonV[cPtr] = gWX[idxA];
          canyonV[cPtr + 1] = gWY[idxA];
          canyonV[cPtr + 2] = gWZ[idxA];
          canyonV[cPtr + 3] = slopeA;
          canyonV[cPtr + 4] = gPeak[idxA];
          canyonV[cPtr + 5] = ageA;
          canyonV[cPtr + 6] = eA;

          canyonV[cPtr + 7] = gWX[idxB];
          canyonV[cPtr + 8] = gWY[idxB];
          canyonV[cPtr + 9] = gWZ[idxB];
          canyonV[cPtr + 10] = slopeB;
          canyonV[cPtr + 11] = gPeak[idxB];
          canyonV[cPtr + 12] = ageB;
          canyonV[cPtr + 13] = eB;
          cPtr += 14;
        }
      }

      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.useProgram(this.canyonProg);
      bindCameraUniforms(gl, this.canyonLoc, cam, aspect, viewportXOffset, viewportYOffset);
      gl.uniform1f(this.canyonLoc.emission, emission);
      gl.uniform1i(this.canyonLoc.paletteMode, paletteMode);
      gl.bindVertexArray(this.canyonVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.canyonVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, canyonV);
      for (let k = 0; k < CANYON_STRIP_COUNT; k += 1) {
        if (rEnergy[k] <= 0.001 && rEnergy[k + 1] <= 0.001) continue;
        gl.drawArrays(gl.TRIANGLE_STRIP, k * VERTS_PER_STRIP, VERTS_PER_STRIP);
      }

      // Pass 2: Build & draw razor-crisp glowing neon ridge ribbons along each ring crest with -0.006 view-Z bias
      // + polygonOffset, tested against Pass 1's hardware depth buffer so taller foreground 3D cliffs occlude behind-crests.
      const ribbonV = this.ribbonVerts;
      let rPtr = 0;
      const invAspect = aspect >= 1.0 ? 1.0 / aspect : 1.0;
      const yAspect = aspect < 1.0 ? aspect : 1.0;

      for (let k = 0; k < ringCount; k += 1) {
        const row = k * stride;
        const age = k / (ringCount - 1);
        const ringE = rEnergy[k];
        const baseHalfW = rHalfW[k];

        for (let i = 0; i <= segs; i += 1) {
          const iMod = i === segs ? 0 : i;
          const prev = row + ((iMod + segs - 1) % segs);
          const curr = row + iMod;
          const next = row + ((iMod + 1) % segs);

          // Compute screen-perpendicular normal in square pixel space so ribbon width stays uniform on steep 3D cliffs
          const tx = (gSX[next] - gSX[prev]) / invAspect;
          const ty = (gSY[next] - gSY[prev]) / yAspect;
          const tLen = Math.hypot(tx, ty) || 1e-5;
          const nx = (ty / tLen) * invAspect;
          const ny = (-tx / tLen) * yAspect;

          const pk = gPeak[curr];
          const halfW = Math.max(RIBBON_MIN_THICKNESS, Math.min(0.0074, baseHalfW + pk * 0.0015));
          const ox = nx * halfW;
          const oy = ny * halfW;

          const wx = gWX[curr];
          const wy = gWY[curr];
          const wz = gWZ[curr];

          ribbonV[rPtr] = wx;
          ribbonV[rPtr + 1] = wy;
          ribbonV[rPtr + 2] = wz;
          ribbonV[rPtr + 3] = -ox;
          ribbonV[rPtr + 4] = -oy;
          ribbonV[rPtr + 5] = -1.0;
          ribbonV[rPtr + 6] = pk;
          ribbonV[rPtr + 7] = age;
          ribbonV[rPtr + 8] = ringE;

          ribbonV[rPtr + 9] = wx;
          ribbonV[rPtr + 10] = wy;
          ribbonV[rPtr + 11] = wz;
          ribbonV[rPtr + 12] = ox;
          ribbonV[rPtr + 13] = oy;
          ribbonV[rPtr + 14] = 1.0;
          ribbonV[rPtr + 15] = pk;
          ribbonV[rPtr + 16] = age;
          ribbonV[rPtr + 17] = ringE;
          rPtr += 18;
        }
      }

      if (audioTexture) {
        gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, audioTexture);
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1.0, -1.0);
      gl.depthMask(false);

      gl.useProgram(this.ribbonProg);
      bindCameraUniforms(gl, this.ribbonLoc, cam, aspect, viewportXOffset, viewportYOffset);
      gl.uniform1f(this.ribbonLoc.zBias, RIBBON_VIEW_Z_BIAS);
      gl.uniform1f(this.ribbonLoc.emission, emission);
      gl.uniform1f(this.ribbonLoc.hueShift, hueShift);
      if (this.ribbonLoc.hueCycleSpeed) gl.uniform1f(this.ribbonLoc.hueCycleSpeed, hueCycleSpeed);
      if (this.ribbonLoc.time) gl.uniform1f(this.ribbonLoc.time, this.time);
      if (this.ribbonLoc.onset) gl.uniform1f(this.ribbonLoc.onset, onset);
      if (this.ribbonLoc.bass) gl.uniform1f(this.ribbonLoc.bass, frame?.bass ?? 0);
      gl.uniform1f(this.ribbonLoc.gain, gain);
      if (this.ribbonLoc.trebAtt) gl.uniform1f(this.ribbonLoc.trebAtt, trebAtt);
      if (this.ribbonLoc.fluxHigh) gl.uniform1f(this.ribbonLoc.fluxHigh, fluxHigh);
      if (this.ribbonLoc.shimmerPhase) gl.uniform1f(this.ribbonLoc.shimmerPhase, this.shimmerPhase);
      gl.uniform1i(this.ribbonLoc.paletteMode, paletteMode);
      if (this.ribbonLoc.audioTex) gl.uniform1i(this.ribbonLoc.audioTex, AUDIO_TEX_UNIT);

      gl.bindVertexArray(this.ribbonVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbonV);
      // Draw far-to-near (k = 0 deep throat -> k = 63 foreground rim) for clean 1px AA compositing over depth-tested ridges
      for (let k = 0; k < ringCount; k += 1) {
        if (rEnergy[k] <= 0.001) continue;
        gl.drawArrays(gl.TRIANGLE_STRIP, k * VERTS_PER_STRIP, VERTS_PER_STRIP);
      }
    } finally {
      // MANDATORY CLEANUP: restore GL state so ParticleSystem3D and post-FX quads are never depth-clipped
      gl.depthMask(true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(0, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this.canyonProg) gl.deleteProgram(this.canyonProg);
    if (this.ribbonProg) gl.deleteProgram(this.ribbonProg);
    if (this.canyonVbo) gl.deleteBuffer(this.canyonVbo);
    if (this.canyonVao) gl.deleteVertexArray(this.canyonVao);
    if (this.ribbonVbo) gl.deleteBuffer(this.ribbonVbo);
    if (this.ribbonVao) gl.deleteVertexArray(this.ribbonVao);
    this.canyonProg = null;
    this.skirtProg = null;
    this.ribbonProg = null;
    this.canyonVbo = null;
    this.canyonVao = null;
    this.ribbonVbo = null;
    this.ribbonVao = null;
    this.ready = false;
  }
}
