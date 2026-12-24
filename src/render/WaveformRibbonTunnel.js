/**
 * ZUR v7.1 — Flagship A-Tier Hardware/Low-GPU Scene: `waveform-ribbon-tunnel`
 * (@Aloboimusic 3D Topographic Cliff Wall + AIU Kintsugi Palette Support)
 *
 * 96-ring circular RAM history buffer (128 polar segments, exact 0 === 2π closure, zero per-frame GC)
 * rendered in a single pass with Painter's-Algorithm 3D occlusion (Back-to-Front: Oldest -> Newest, ZERO FBO bloom):
 *   A. Razor-Crisp Solid Contour Core: kills wide soft smoothstep/exp feathering across ribbon width; keeps >= 80%
 *      (>= 78%) of strip width at full 1.0 opacity with a tight <= 1px fwidth(d) anti-aliased edge at 1:1 1080p.
 *   B. Dense 96-Ring Grooved Perspective Spacing: u = 0.35 * t + 0.65 * pow(t, 1.35) from rMin = 0.16 portal out to
 *      rMax = 1.34 so inner rings never crush onto 1 pixel and outer rings never leave wide empty gaps.
 *   C. Vertical 3D Ridge Elevation + Clean Black Portal: +Y lift proportional to disp * (1.0 - 0.35 * t) plus gentle
 *      3D camera sway; each ring's opaque #030206 occlusion skirt (with audio-gated dark-indigo slope shading) hides
 *      behind-crest valleys like sculpted 3D topographic cliffs while keeping r < 0.16 pure unobstructed black.
 *   D. Clean Palette Switching & True Silence Gate: default Aloboi Electric (#FFFFFF -> #E62EFF/#7B2BFF -> #00E5FF,
 *      max(R,G,B) >= 0.90 at active core) + AIU Kintsugi (#FFF3D1 -> #D4AF37 24k gold -> #E1061D blood crimson),
 *      with strict audio-energy gating so silence = pure black void (maxRGB === 0).
 */
import { AUDIO_TEX_UNIT, AUDIO_TEX_WIDTH } from "./VelocityMedia.js";

export const RING_COUNT = 96;
export const RING_SEGMENTS = 128;
export const RING_VERTS_PER_EDGE = RING_SEGMENTS + 1; // 129 (index 128 === index 0 for exact 0 === 2π closure)
export const RING_MIN_RADIUS = 0.16; // Strict NDC portal void floor (r < 0.16 remains 100% pure unobstructed black)
export const RING_MAX_RADIUS = 1.34; // Outer ring baseline radius in circle-space NDC
export const RING_SMOOTH_PASSES = 3;
export const RING_SMOOTH_RADIUS = 5;
export const RING_DEPTH_LINEAR = 0.35;
export const RING_DEPTH_CURVE = 0.65;
export const RING_DEPTH_EXP = 1.35;
export const RIDGE_LIFT_SCALE = 0.44;
export const RIDGE_LIFT_DECAY = 0.35;
export const CREST_SOLID_CORE_MIN = 0.80; // >= 80% (>= 78%) of strip width at full 1.0 opacity
export const CREST_MAX_FWIDTH = 1.0 - CREST_SOLID_CORE_MIN; // 0.20 (<= 1px fwidth AA band)
export const RIBBON_MIN_THICKNESS = 0.003;
export const RIBBON_INNER_MIN_THICKNESS = 0.0052;
export const RIBBON_MAX_THICKNESS = 0.012;
export const SILHOUETTE_HEX = "#030206";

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

function mix3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Balanced 96-ring perspective depth parameter u(t) = 0.35 * t + 0.65 * pow(t, 1.35).
 * du/dt(0) = 0.35 prevents inner-ring 1px crushing; pow(t, 1.35) prevents wide outer gaps.
 */
export function perspectiveDepthU(t) {
  const tc = clamp01(t);
  return RING_DEPTH_LINEAR * tc + RING_DEPTH_CURVE * Math.pow(tc, RING_DEPTH_EXP);
}

/** Base tunnel radius from rMin = 0.16 at t = 0 out to rMax = 1.34 at t = 1. */
export function baseRadiusForAge(t) {
  return RING_MIN_RADIUS + perspectiveDepthU(t) * (RING_MAX_RADIUS - RING_MIN_RADIUS);
}

/** Vertical +Y 3D ridge elevation proportional to smoothed wave displacement * (1.0 - 0.35 * t). */
export function ridgeElevationForAge(displacement, t) {
  const disp = Math.max(0, Number.isFinite(displacement) ? displacement : 0);
  const tc = clamp01(t);
  return disp * RIDGE_LIFT_SCALE * (1.0 - RIDGE_LIFT_DECAY * tc);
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
 * Deterministic JS mirror of SKIRT_FRAG's opaque #030206 occlusion skirt + audio-gated dark-indigo slope shading.
 * Strictly returns [0, 0, 0] (maxRGB === 0) whenever energy <= 0.001 or emission <= 0.001 (True Silence Gate).
 */
export function sampleSkirtColor({
  across = 1,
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
  const baseSkirt = [0.01176, 0.00784, 0.02353]; // #030206
  const slope = smoothstepJS(0.15, 1.0, clamp01(0.5 + 0.5 * across)) * clamp01(peak);
  const slopeTint = mode === 1 || mode === 2
    ? [0.042, 0.018, 0.024] // subtle dark crimson-umber cliff shading for Kintsugi
    : [0.028, 0.016, 0.072]; // subtle dark-indigo cliff slope shading for Aloboi Electric
  const depthFade = 1.0 - 0.45 * clamp01(age);
  return [
    baseSkirt[0] + slopeTint[0] * slope * energyGate * depthFade,
    baseSkirt[1] + slopeTint[1] * slope * energyGate * depthFade,
    baseSkirt[2] + slopeTint[2] * slope * energyGate * depthFade,
  ];
}

/**
 * Deterministic JS mirror of the GLSL (t, peakHeight, palette) contour color ramp.
 * - Mode 0 (Aloboi Electric / true-neon, default):
 *     #FFFFFF inner rim -> #E62EFF / #7B2BFF electric violet-magenta mid wall -> #00E5FF cyan outer contours.
 * - Mode 1 (AIU Kintsugi / golden-cortex):
 *     #FFF3D1 inner rim -> #D4AF37 24k gold mid wall -> #E1061D blood crimson outer contours.
 * - Mode 2 (Crimson Kintsugi / crimson-pulse):
 *     #FFF3D1 inner rim -> #E1061D blood crimson mid wall -> #D4AF37 24k gold outer contours.
 * - Mode 3 (Cyber Spectrum / full-spectrum):
 *     #FFFFFF inner rim -> #00E5FF electric cyan -> #E62EFF magenta -> #7B2BFF ultraviolet outer contours.
 * - Mode 4 (Monochrome Scope / white-static):
 *     #FFFFFF inner rim -> #D8ECFF ice silver -> #6FA2CC steel outer contours.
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
    // AIU Kintsugi: #FFF3D1 -> #D4AF37 (24k gold) -> #E1061D (blood crimson)
    cInner = [1.0, 0.9529, 0.8196];
    cRim = [0.9569, 0.8353, 0.4549];
    cMidA = [0.8314, 0.6863, 0.2157];
    cMidB = [0.7608, 0.3412, 0.1294];
    cOuterA = [0.8824, 0.0235, 0.1137];
    cOuterB = [0.4863, 0.0157, 0.0745];
  } else if (mode === 2) {
    // Crimson Kintsugi Overdrive: #FFF3D1 -> #E1061D -> #D4AF37
    cInner = [1.0, 0.9529, 0.8196];
    cRim = [1.0, 0.451, 0.498];
    cMidA = [0.8824, 0.0235, 0.1137];
    cMidB = [0.6392, 0.0196, 0.1451];
    cOuterA = [0.8314, 0.6863, 0.2157];
    cOuterB = [0.4784, 0.3333, 0.0941];
  } else if (mode === 3) {
    // Cyber Spectrum: #FFFFFF -> #00E5FF -> #E62EFF -> #7B2BFF
    cInner = [1.0, 1.0, 1.0];
    cRim = [0.5804, 0.9608, 1.0];
    cMidA = [0.0, 0.898, 1.0];
    cMidB = [0.902, 0.1804, 1.0];
    cOuterA = [0.4824, 0.1686, 1.0];
    cOuterB = [0.0, 0.72, 0.88];
  } else if (mode === 4) {
    // Monochrome Silver Scope: #FFFFFF -> #D8ECFF -> #6FA2CC
    cInner = [1.0, 1.0, 1.0];
    cRim = [0.92, 0.96, 1.0];
    cMidA = [0.8471, 0.9255, 1.0];
    cMidB = [0.62, 0.78, 0.92];
    cOuterA = [0.4353, 0.6353, 0.8];
    cOuterB = [0.22, 0.36, 0.49];
  } else {
    // Default Mode 0 — Aloboi Electric: #FFFFFF -> #E62EFF / #7B2BFF -> #00E5FF
    cInner = [1.0, 1.0, 1.0];
    cRim = [0.9608, 0.702, 1.0];
    cMidA = [0.902, 0.1804, 1.0]; // #E62EFF
    cMidB = [0.4824, 0.1686, 1.0]; // #7B2BFF
    cOuterA = [0.0, 0.898, 1.0]; // #00E5FF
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
    col = mix3(col, cInner, pk * 0.20 * (1.0 - u));
  } else {
    const u = (tc - 0.56) / 0.44;
    const outerCol = mix3(cOuterA, cOuterB, smoothstepJS(0.0, 1.0, u));
    const seamIn = smoothstepJS(0.56, 0.63, tc);
    col = mix3(cMidB, outerCol, seamIn);
    col = mix3(col, cOuterA, pk * 0.40 * (1.0 - u * 0.55));
  }

  // Gate active inner core strictly on max(R, G, B) >= 0.90 (never uniform Rec. 709 luma)
  const maxRad = Math.max(col[0], col[1], col[2], 1e-5);
  const portalFloor = tc < 0.18 ? 0.94 : 0.0;
  const boost = maxRad < portalFloor ? portalFloor / maxRad : 1.0;
  return [
    Math.min(1.0, col[0] * boost),
    Math.min(1.0, col[1] * boost),
    Math.min(1.0, col[2] * boost),
  ];
}

const RIBBON_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
layout(location = 1) in float a_across;
layout(location = 2) in float a_peak;

uniform float u_aspect;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;

out float v_across;
out float v_peak;
out vec2 v_localPos;

void main() {
  vec2 ndc = u_aspect >= 1.0 ? vec2(a_pos.x / u_aspect, a_pos.y) : vec2(a_pos.x, a_pos.y * u_aspect);
  ndc += vec2(u_viewportXOffset, u_viewportYOffset);
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_across = a_across;
  v_peak = a_peak;
  v_localPos = a_pos;
}
`;

const SKIRT_FRAG = `#version 300 es
precision highp float;

uniform float u_age;
uniform float u_energy;
uniform float u_emission;
uniform int u_paletteMode;

in float v_across;
in float v_peak;
in vec2 v_localPos;
out vec4 fragColor;

void main() {
  // Keep center portal (r < 0.16) 100% pure unobstructed black (0.16 * 0.16 = 0.0256)
  if (dot(v_localPos, v_localPos) < 0.0256) discard;

  // Strictly gate base #030206 occlusion skirt AND subtle dark-indigo slope shading by ring audio energy & emission
  float activeGate = step(0.001, u_emission) * step(0.001, u_energy);
  float energyGate = clamp(u_energy, 0.0, 1.0) * activeGate;
  vec3 baseSkirt = vec3(0.01176, 0.00784, 0.02353) * activeGate;
  float slope = smoothstep(0.15, 1.0, clamp(0.5 + 0.5 * v_across, 0.0, 1.0)) * clamp(v_peak, 0.0, 1.0);
  vec3 slopeTint = (u_paletteMode == 1 || u_paletteMode == 2)
    ? vec3(0.042, 0.018, 0.024)
    : vec3(0.028, 0.016, 0.072);
  vec3 skirt = baseSkirt + slopeTint * slope * energyGate * (1.0 - 0.45 * clamp(u_age, 0.0, 1.0));
  fragColor = vec4(skirt, 1.0);
}
`;

const RIBBON_FRAG = `#version 300 es
precision highp float;

uniform float u_age;
uniform float u_energy;
uniform float u_emission;
uniform float u_hueShift;
uniform float u_gain;
uniform int u_paletteMode;
uniform sampler2D u_audioTex;

in float v_across;
in float v_peak;
in vec2 v_localPos;
out vec4 fragColor;

const float TAU = 6.2831853;

// Saturation-preserving Rodrigues RGB rotation around (1,1,1)/sqrt(3) (avoids Rec. 709 luma desaturation)
vec3 hueRotateSat(vec3 c, float turns) {
  float a = turns * TAU;
  vec3 k = vec3(0.57735027);
  float ca = cos(a);
  float sa = sin(a);
  return max(c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca), vec3(0.0));
}

vec3 tunnelPalette(float t, float pk, int mode) {
  vec3 cInner  = vec3(1.0);
  vec3 cRim    = vec3(1.0);
  vec3 cMidA   = vec3(1.0);
  vec3 cMidB   = vec3(1.0);
  vec3 cOuterA = vec3(1.0);
  vec3 cOuterB = vec3(1.0);

  if (mode == 1) {
    // AIU Kintsugi: #FFF3D1 -> #D4AF37 (24k gold) -> #E1061D (blood crimson)
    cInner  = vec3(1.0000, 0.9529, 0.8196);
    cRim    = vec3(0.9569, 0.8353, 0.4549);
    cMidA   = vec3(0.8314, 0.6863, 0.2157);
    cMidB   = vec3(0.7608, 0.3412, 0.1294);
    cOuterA = vec3(0.8824, 0.0235, 0.1137);
    cOuterB = vec3(0.4863, 0.0157, 0.0745);
  } else if (mode == 2) {
    // Crimson Kintsugi Overdrive: #FFF3D1 -> #E1061D -> #D4AF37
    cInner  = vec3(1.0000, 0.9529, 0.8196);
    cRim    = vec3(1.0000, 0.4510, 0.4980);
    cMidA   = vec3(0.8824, 0.0235, 0.1137);
    cMidB   = vec3(0.6392, 0.0196, 0.1451);
    cOuterA = vec3(0.8314, 0.6863, 0.2157);
    cOuterB = vec3(0.4784, 0.3333, 0.0941);
  } else if (mode == 3) {
    // Cyber Spectrum: #FFFFFF -> #00E5FF -> #E62EFF -> #7B2BFF
    cInner  = vec3(1.0000, 1.0000, 1.0000);
    cRim    = vec3(0.5804, 0.9608, 1.0000);
    cMidA   = vec3(0.0000, 0.8980, 1.0000);
    cMidB   = vec3(0.9020, 0.1804, 1.0000);
    cOuterA = vec3(0.4824, 0.1686, 1.0000);
    cOuterB = vec3(0.0000, 0.7200, 0.8800);
  } else if (mode == 4) {
    // Monochrome Silver Scope: #FFFFFF -> #D8ECFF -> #6FA2CC
    cInner  = vec3(1.0000, 1.0000, 1.0000);
    cRim    = vec3(0.9200, 0.9600, 1.0000);
    cMidA   = vec3(0.8471, 0.9255, 1.0000);
    cMidB   = vec3(0.6200, 0.7800, 0.9200);
    cOuterA = vec3(0.4353, 0.6353, 0.8000);
    cOuterB = vec3(0.2200, 0.3600, 0.4900);
  } else {
    // Default Aloboi Electric: #FFFFFF -> #E62EFF / #7B2BFF -> #00E5FF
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
    col = mix(col, cInner, pk * 0.20 * (1.0 - u));
  } else {
    float u = (t - 0.56) / 0.44;
    vec3 outerCol = mix(cOuterA, cOuterB, smoothstep(0.0, 1.0, u));
    float seamIn = smoothstep(0.56, 0.63, t);
    col = mix(cMidB, outerCol, seamIn);
    col = mix(col, cOuterA, pk * 0.40 * (1.0 - u * 0.55));
  }
  return col;
}

void main() {
  // Keep center portal (r < 0.16) 100% pure unobstructed black
  if (dot(v_localPos, v_localPos) < 0.0256) discard;

  float activeGate = step(0.001, u_emission) * step(0.001, u_energy);
  if (activeGate <= 0.0) discard;

  float d = abs(v_across);
  float pk = clamp(v_peak, 0.0, 1.0);

  // ZUR v7.1: Razor-crisp solid core (>= 80% of strip width at full 1.0 opacity, <= 1px fwidth tight AA edge; zero soft blur)
  float fw = clamp(fwidth(d), 0.015, 0.20);
  float edgeAA = 1.0 - smoothstep(1.0 - fw, 1.0, d);

  float sparkle = texture(u_audioTex, vec2(clamp(u_age, 0.0, 1.0), 0.25)).r;
  vec3 base = tunnelPalette(u_age, pk, u_paletteMode);
  vec3 tinted = abs(u_hueShift) > 0.001
    ? mix(base, hueRotateSat(base, u_hueShift), smoothstep(0.10, 0.28, u_age))
    : base;

  // Blazing core highlight near portal rim + on elevated 3D ridge crests (uniform across solid strip core)
  float innerWeight = smoothstep(0.22, 0.0, u_age);
  vec3 hotRim = (u_paletteMode == 1 || u_paletteMode == 2) ? vec3(1.0, 0.965, 0.86) : vec3(1.0);
  vec3 col = mix(tinted, hotRim, 0.65 * innerWeight + 0.22 * pk * smoothstep(0.60, 0.0, u_age));

  // Gate active core brightness strictly on max(R, G, B) >= 0.90 (never uniform Rec. 709 luma)
  float maxRad = max(col.r, max(col.g, col.b));
  float portalFloor = mix(0.0, 0.94, smoothstep(0.20, 0.0, u_age));
  float radScale = maxRad > 1e-4 ? max(1.0, portalFloor / maxRad) : 1.0;
  col *= radScale;

  // Graceful outer boundary fade only at the very edge (t > 0.88) so all 96 rings remain crisp and legible
  float outerFade = 1.0 - smoothstep(0.88, 1.0, u_age) * 0.45;
  float ringVis = clamp(u_energy * 1.35, 0.0, 1.0) * outerFade * activeGate;
  float intensity = clamp((1.05 + 0.18 * u_gain + 0.12 * sparkle + 0.16 * pk) * activeGate, 0.0, 1.45);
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

/**
 * Pure zero-allocation circular history buffer of 96 polar audio rings (128 segments, exact 0 === 2π closure).
 */
export class RibbonRingBuffer {
  constructor(ringCount = RING_COUNT, segments = RING_SEGMENTS) {
    this.ringCount = ringCount;
    this.segments = segments;
    this.stride = segments + 1;
    this.radii = new Float32Array(ringCount * this.stride);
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
    // Exact 0 === 2π closure (zero floating-point seam)
    this.cosTable[segments] = this.cosTable[0];
    this.sinTable[segments] = this.sinTable[0];

    this.reset();
  }

  reset() {
    this.radii.fill(RING_MIN_RADIUS);
    this.energy.fill(0);
    this.thickness.fill(RIBBON_MIN_THICKNESS);
    this.head = 0;
  }

  /**
   * Pushes one live frame into the circular buffer at t = 0 from the 512x2 R8 audio buffer.
   * Weights displacement toward low/mid harmonic bins, applies a 3-pass circular wrap-around
   * smoothing kernel (radius 5 bins across 128 angular segments) to sculpt 4-6 organic mountain lobes,
   * and strictly clamps r >= rMin (0.16 NDC) so the central black void portal stays 100% unobstructed.
   */
  pushFrame(audioData, { bass = 0, mid = 0, onset = 0, emission = 1, cleanGate = 1, r0 = RING_MIN_RADIUS, phase = 0 } = {}) {
    const slot = this.head;
    const baseOffset = slot * this.stride;
    const gate = Math.max(0, Math.min(1, cleanGate));
    const em = Math.max(0, Math.min(1, emission));
    const minFloor = Math.max(RING_MIN_RADIUS, r0);

    if (em <= 0.001 || gate <= 0.001) {
      // True Gate silence: decay existing rings cleanly toward 0 so silence = pitch black (maxRGB === 0)
      for (let r = 0; r < this.ringCount; r += 1) {
        this.energy[r] *= 0.70;
        if (this.energy[r] < 0.004) this.energy[r] = 0;
      }
      for (let i = 0; i <= this.segments; i += 1) this.radii[baseOffset + i] = minFloor;
      this.energy[slot] = 0;
      this.thickness[slot] = RIBBON_MIN_THICKNESS;
      this.head = (this.head + 1) % this.ringCount;
      return slot;
    }

    const n = this.segments;
    const bufA = this._smoothA;
    const bufB = this._smoothB;
    const lobeScale = (0.34 + 0.22 * bass + 0.12 * mid + 0.11 * onset) * gate;
    const waveScale = (0.13 + 0.10 * onset) * gate;

    for (let i = 0; i < n; i += 1) {
      // Smooth 2π-periodic low/mid harmonic folding around 0..2π (exact 0 === 2π closure, balanced 360° lobes)
      const theta = (i / n) * Math.PI * 2;
      const fold2U = 0.5 - 0.5 * Math.cos(theta * 2.0 + 0.25);
      const fold3U = 0.5 - 0.5 * Math.cos(theta * 3.0 - 0.40);
      const fold5U = 0.5 - 0.5 * Math.cos(theta * 5.0 + 0.85);

      const lowBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(fold2U * 185));
      const midBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(fold3U * 235));
      const hiMidBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(fold5U * 265));

      const fftLow = audioData ? audioData[lowBin] / 255 : 0;
      const fftMid = audioData ? audioData[midBin] / 255 : 0;
      const fftHiMid = audioData ? audioData[hiMidBin] / 255 : 0;

      const harmonicFft = fftLow * 0.42 + fftMid * 0.36 + fftHiMid * 0.22;

      // Gentle breathing organic lobe modulation (strictly multiplied by audio energy so silence = 0)
      const lobeMask = 0.52
        + 0.24 * Math.cos(theta * 5.0 + phase * 0.28)
        + 0.16 * Math.cos(theta * 4.0 - phase * 0.20 + 0.6)
        + 0.12 * Math.cos(theta * 3.0 + phase * 0.15 - 0.8);
      const shapedLobe = Math.pow(Math.max(0, harmonicFft * (0.45 + 0.95 * lobeMask)), 1.30);

      const waveRaw = audioData ? ((audioData[AUDIO_TEX_WIDTH + lowBin] / 255) - 0.5) * 2.0 : 0;
      const waveLift = Math.max(0, waveRaw) * waveScale;

      bufA[i] = shapedLobe * lobeScale + waveLift;
    }

    // 3-pass circular wrap-around smoothing kernel (radius 5 bins across 128 angular segments)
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

    // Re-anchor valleys to rMin (0.16) so towering mountain crests rise >= 2.2x-3.6x above the black portal floor
    let minDisp = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (src[i] < minDisp) minDisp = src[i];
    }
    const valleyAnchor = Number.isFinite(minDisp) ? minDisp * 0.95 : 0;

    for (let i = 0; i < n; i += 1) {
      const disp = Math.max(0, src[i] - valleyAnchor);
      // Strict r >= rMin (0.16 NDC) clamp AFTER displacement & smoothing
      this.radii[baseOffset + i] = Math.max(minFloor, Math.min(0.68, minFloor + disp));
    }
    // Exact closure at 2π === 0
    this.radii[baseOffset + n] = this.radii[baseOffset];

    const dynThick = RIBBON_INNER_MIN_THICKNESS
      + Math.min(1, bass * 0.55 + onset * 0.65) * (RIBBON_MAX_THICKNESS - RIBBON_INNER_MIN_THICKNESS);
    this.thickness[slot] = Math.max(RIBBON_MIN_THICKNESS, Math.min(RIBBON_MAX_THICKNESS, dynThick));
    this.energy[slot] = Math.max(0.32, Math.min(1.4, (0.64 + 0.60 * bass + 0.45 * mid + 0.55 * onset) * em));
    this.head = (this.head + 1) % this.ringCount;
    return slot;
  }

  /** Returns the ring slot index at `ageIndex` (0 = newest inner portal, ringCount - 1 = oldest outer rim). */
  slotForAgeIndex(ageIndex) {
    return (this.head - 1 - ageIndex + this.ringCount * 2) % this.ringCount;
  }

  /** Balanced perspective depth u = 0.35 * t + 0.65 * pow(t, 1.35) for t in [0..1]. */
  static zScaleForAge(t) {
    return perspectiveDepthU(t);
  }

  /** Base tunnel radius from rMin = 0.16 (t = 0) out to rMax = 1.34 (t = 1). */
  static baseRadiusForAge(t) {
    return baseRadiusForAge(t);
  }

  /** Outward ring scale relative to rMin = 0.16 (1.0 at t = 0 -> 8.375 at t = 1). */
  static scaleForAge(t) {
    return baseRadiusForAge(t) / RING_MIN_RADIUS;
  }
}

/**
 * Pure 3D topographic ring projection (shared by WaveformRibbonTunnel.render and contract tests):
 * Projects ring `slot` at normalized age `t in [0, 1]` into 2D contour coordinates `(outX, outY, outPeak)`
 * with balanced perspective spacing u = 0.35*t + 0.65*pow(t, 1.35), +Y vertical ridge elevation
 * proportional to smoothed wave displacement * (1.0 - 0.35 * t), gentle 3D camera sway, and strict
 * r >= rMin + halfW clearance so the center portal (r < 0.16) stays pure unobstructed black.
 */
export function projectTunnelRing(
  buffer,
  slot,
  t,
  {
    time = 0,
    onset = 0,
    cameraMode = "tunnel-fly",
    minClearance = RING_MIN_RADIUS,
    outX = new Float32Array(buffer.stride),
    outY = new Float32Array(buffer.stride),
    outPeak = new Float32Array(buffer.stride),
  } = {},
) {
  const segs = buffer.segments;
  const stride = buffer.stride;
  const cosT = buffer.cosTable;
  const sinT = buffer.sinTable;
  const tc = clamp01(t);
  const u = perspectiveDepthU(tc);
  const rBase = RING_MIN_RADIUS + u * (RING_MAX_RADIUS - RING_MIN_RADIUS);

  // Gentle 3D camera sway (strictly 0 at t = 0 so the r = 0.16 portal rim remains stationary and unobstructed)
  let swayX = 0;
  let swayY = 0;
  if (cameraMode === "orbit-3d") {
    swayX = Math.sin(time * 0.42 + tc * 1.45) * u * 0.075;
    swayY = Math.cos(time * 0.34 + tc * 1.25) * u * 0.055;
  } else if (cameraMode === "beat-bank") {
    const bankAmp = 0.065 + 0.025 * clamp01(onset);
    swayX = Math.sin(time * 0.62 + tc * 1.75) * u * bankAmp;
    swayY = Math.cos(time * 0.48 + tc * 1.40) * u * 0.052;
  } else if (cameraMode !== "static") {
    swayX = Math.sin(time * 0.48 + tc * 1.60) * u * 0.065;
    swayY = Math.cos(time * 0.36 + tc * 1.30) * u * 0.050;
  }

  const twist = tc * 0.11 + (cameraMode === "static" ? 0 : time * 0.04);
  const ct = Math.cos(twist);
  const st = Math.sin(twist);
  const base = slot * stride;
  const radialDispGain = 0.56 + 0.54 * u;
  const floorR = Math.max(RING_MIN_RADIUS, minClearance);

  for (let i = 0; i < segs; i += 1) {
    const rRaw = Math.max(RING_MIN_RADIUS, buffer.radii[base + i]);
    const disp = Math.max(0, rRaw - RING_MIN_RADIUS);
    const peakNorm = clamp01(disp / 0.28);
    const r = rBase + disp * radialDispGain;

    const rx = cosT[i] * ct - sinT[i] * st;
    const ry = cosT[i] * st + sinT[i] * ct;

    let px = rx * r + swayX;
    let py = ry * r + ridgeElevationForAge(disp, tc) + swayY;

    // Guarantee every contour vertex stays strictly outside the clean rMin (0.16) black portal void
    const dist = Math.hypot(px, py);
    if (dist < floorR) {
      if (dist > 1e-6) {
        const push = floorR / dist;
        px *= push;
        py *= push;
      } else {
        px = rx * floorR;
        py = ry * floorR;
      }
    }

    outX[i] = px;
    outY[i] = py;
    outPeak[i] = peakNorm;
  }
  outX[segs] = outX[0];
  outY[segs] = outY[0];
  outPeak[segs] = outPeak[0];
  return { outX, outY, outPeak, u, rBase, swayX, swayY };
}

/**
 * WebGL2 ScenePlugin for `waveform-ribbon-tunnel` (Single-Pass Painter's Algorithm Back-to-Front, Triangle-Strip only).
 */
export class WaveformRibbonTunnel {
  constructor(gl) {
    this.gl = gl;
    this.ready = false;
    this.buffer = new RibbonRingBuffer(RING_COUNT, RING_SEGMENTS);
    // Reusable vertex & contour scratch (4 floats per vertex: x, y, across, peak) — zero per-frame GC
    this.verts = new Float32Array(RING_VERTS_PER_EDGE * 2 * 4);
    this.skirtVerts = new Float32Array(RING_VERTS_PER_EDGE * 2 * 4);
    this.ringX = new Float32Array(RING_VERTS_PER_EDGE);
    this.ringY = new Float32Array(RING_VERTS_PER_EDGE);
    this.ringPeak = new Float32Array(RING_VERTS_PER_EDGE);
    this.time = 0;
    this.init();
  }

  init() {
    const gl = this.gl;
    this.dispose();
    this.skirtProg = link(gl, RIBBON_VERT, SKIRT_FRAG);
    this.ribbonProg = link(gl, RIBBON_VERT, RIBBON_FRAG);

    this.vao = gl.createVertexArray();
    this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.verts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 16, 12);
    gl.bindVertexArray(null);

    this.skirtLoc = {
      aspect: gl.getUniformLocation(this.skirtProg, "u_aspect"),
      vx: gl.getUniformLocation(this.skirtProg, "u_viewportXOffset"),
      vy: gl.getUniformLocation(this.skirtProg, "u_viewportYOffset"),
      age: gl.getUniformLocation(this.skirtProg, "u_age"),
      energy: gl.getUniformLocation(this.skirtProg, "u_energy"),
      emission: gl.getUniformLocation(this.skirtProg, "u_emission"),
      paletteMode: gl.getUniformLocation(this.skirtProg, "u_paletteMode"),
    };
    this.ribbonLoc = {
      aspect: gl.getUniformLocation(this.ribbonProg, "u_aspect"),
      vx: gl.getUniformLocation(this.ribbonProg, "u_viewportXOffset"),
      vy: gl.getUniformLocation(this.ribbonProg, "u_viewportYOffset"),
      age: gl.getUniformLocation(this.ribbonProg, "u_age"),
      energy: gl.getUniformLocation(this.ribbonProg, "u_energy"),
      emission: gl.getUniformLocation(this.ribbonProg, "u_emission"),
      hueShift: gl.getUniformLocation(this.ribbonProg, "u_hueShift"),
      gain: gl.getUniformLocation(this.ribbonProg, "u_gain"),
      paletteMode: gl.getUniformLocation(this.ribbonProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.ribbonProg, "u_audioTex"),
    };
    this.ready = true;
  }

  resize() {
    // Resolution-independent NDC triangle strips; ZERO FBO allocation.
  }

  render({
    audioData,
    audioTexture,
    frame,
    width,
    height,
    viewportXOffset = 0,
    viewportYOffset = 0,
    emission = 1,
    cleanGate = 1,
    hueShift = 0,
    gain = 1,
    palette = "aloboi-electric",
    cameraMode = "tunnel-fly",
  }) {
    if (!this.ready || !this.gl) return;
    const gl = this.gl;
    this.time += Math.min(frame?.delta ?? 0.016, 0.05);

    const onset = frame?.onset ?? 0;
    this.buffer.pushFrame(audioData, {
      bass: frame?.bass ?? 0,
      mid: frame?.mid ?? 0,
      onset,
      emission,
      cleanGate,
      phase: this.time,
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (emission <= 0.001 || cleanGate <= 0.001) return;

    const aspect = width / Math.max(height, 1);
    const segs = this.buffer.segments;
    const stride = this.buffer.stride;
    const ringX = this.ringX;
    const ringY = this.ringY;
    const ringPeak = this.ringPeak;
    const vertCount = stride * 2;
    const paletteMode = resolveTunnelPaletteMode(palette);
    const skirtInnerAnchor = RING_MIN_RADIUS - 0.002; // 0.158; SKIRT_FRAG discards r < 0.16 for an exact circular portal

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (audioTexture) {
      gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, audioTexture);
    }

    // Painter's Algorithm: Back-to-Front (Oldest ageIndex = RING_COUNT - 1 -> Newest ageIndex = 0)
    for (let ageIndex = this.buffer.ringCount - 1; ageIndex >= 0; ageIndex -= 1) {
      const slot = this.buffer.slotForAgeIndex(ageIndex);
      const ringE = this.buffer.energy[slot];
      if (ringE <= 0.001) continue;

      const t = ageIndex / (this.buffer.ringCount - 1);
      const innerBoost = t < 0.20 ? (1.0 - t / 0.20) : 0.0;
      const outerTaper = 1.0 - Math.pow(t, 0.78);
      const ringThickScale = this.buffer.thickness[slot] / RIBBON_MAX_THICKNESS;
      const baseHalfW = RIBBON_MIN_THICKNESS + outerTaper * 0.0016 + innerBoost * 0.0012;

      projectTunnelRing(this.buffer, slot, t, {
        time: this.time,
        onset,
        cameraMode,
        minClearance: RING_MIN_RADIUS + baseHalfW,
        outX: ringX,
        outY: ringY,
        outPeak: ringPeak,
      });

      // Build opaque #030206 cliff occlusion skirt (from portal rim r=0.16 to crest) + razor-crisp Triangle-Strip crest
      let ptr = 0;
      for (let i = 0; i <= segs; i += 1) {
        const idx = i === segs ? 0 : i;
        const prevIdx = (idx + segs - 1) % segs;
        const nextIdx = (idx + 1) % segs;

        const px = ringX[idx];
        const py = ringY[idx];
        const pk = ringPeak[idx];

        const tx = ringX[nextIdx] - ringX[prevIdx];
        const ty = ringY[nextIdx] - ringY[prevIdx];
        const tLen = Math.hypot(tx, ty) || 1e-5;
        const nx = ty / tLen;
        const ny = -tx / tLen;

        const halfW = Math.max(
          RIBBON_MIN_THICKNESS,
          Math.min(
            0.0068,
            (baseHalfW + pk * (0.0009 + innerBoost * 0.0011)) * (0.88 + 0.12 * ringThickScale),
          ),
        );

        // Skirt spans radially from portal rim (r = 0.16) to contour crest (px, py) — center portal stays pure black
        const pLen = Math.hypot(px, py) || 1;
        const ux = px / pLen;
        const uy = py / pLen;
        this.skirtVerts[ptr] = ux * skirtInnerAnchor;
        this.skirtVerts[ptr + 1] = uy * skirtInnerAnchor;
        this.skirtVerts[ptr + 2] = -1;
        this.skirtVerts[ptr + 3] = pk;
        this.skirtVerts[ptr + 4] = px;
        this.skirtVerts[ptr + 5] = py;
        this.skirtVerts[ptr + 6] = 1;
        this.skirtVerts[ptr + 7] = pk;

        // Crest ribbon: inner edge (-halfW) -> outer edge (+halfW) along curve normal
        this.verts[ptr] = px - nx * halfW;
        this.verts[ptr + 1] = py - ny * halfW;
        this.verts[ptr + 2] = -1;
        this.verts[ptr + 3] = pk;
        this.verts[ptr + 4] = px + nx * halfW;
        this.verts[ptr + 5] = py + ny * halfW;
        this.verts[ptr + 6] = 1;
        this.verts[ptr + 7] = pk;
        ptr += 8;
      }

      // Pass 1: Opaque #030206 cliff skirt (+ audio-gated dark-indigo slope shading) occludes behind-crest valleys
      gl.disable(gl.BLEND);
      gl.useProgram(this.skirtProg);
      gl.uniform1f(this.skirtLoc.aspect, aspect);
      gl.uniform1f(this.skirtLoc.vx, viewportXOffset);
      gl.uniform1f(this.skirtLoc.vy, viewportYOffset);
      gl.uniform1f(this.skirtLoc.age, t);
      gl.uniform1f(this.skirtLoc.energy, ringE);
      gl.uniform1f(this.skirtLoc.emission, emission);
      gl.uniform1i(this.skirtLoc.paletteMode, paletteMode);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.skirtVerts);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, vertCount);

      // Pass 2: Razor-crisp solid-core Triangle-Strip contour ribbon (standard alpha blend so overlapping cores never blur)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.ribbonProg);
      gl.uniform1f(this.ribbonLoc.aspect, aspect);
      gl.uniform1f(this.ribbonLoc.vx, viewportXOffset);
      gl.uniform1f(this.ribbonLoc.vy, viewportYOffset);
      gl.uniform1f(this.ribbonLoc.age, t);
      gl.uniform1f(this.ribbonLoc.energy, ringE);
      gl.uniform1f(this.ribbonLoc.emission, emission);
      gl.uniform1f(this.ribbonLoc.hueShift, hueShift);
      gl.uniform1f(this.ribbonLoc.gain, gain);
      gl.uniform1i(this.ribbonLoc.paletteMode, paletteMode);
      if (this.ribbonLoc.audioTex) gl.uniform1i(this.ribbonLoc.audioTex, AUDIO_TEX_UNIT);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, vertCount);
    }

    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this.skirtProg) gl.deleteProgram(this.skirtProg);
    if (this.ribbonProg) gl.deleteProgram(this.ribbonProg);
    if (this.vbo) gl.deleteBuffer(this.vbo);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.skirtProg = null;
    this.ribbonProg = null;
    this.vbo = null;
    this.vao = null;
    this.ready = false;
  }
}
