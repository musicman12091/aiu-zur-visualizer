/**
 * ZUR v9.0-C — Flagship Canvas-B Brand Scene: `diegetic-kintsugi-fluid`
 * (`src/render/DiegeticKintsugiFluid.js`)
 *
 * FXC SM 5.0 / TeraScale 2 VLIW5 Hardened Architecture (~1.08 GB/s @ 1000x1000 60 Hz):
 *   1. FBO Topology (`RGBA8`, `depth: false`, zero-cleared on init & resize):
 *      - `pingA`, `pingB`: `w * h` ping-pong smoke/ember advection buffers
 *      - `blurTemp`, `blur1`: `(w >> 1) * (h >> 1)` separable 5-tap hardware-bilinear 9-weight Gaussian (`G9`) FBOs
 *   2. Pass 1 (Incompressible Analytical Curl + `uBrandSDF` Vortex Shedding + Flexi `DoG` + `SO(3)` Hue + Decay):
 *      - Unrolled 3-corner 2D Simplex Noise `simplexNoiseD2` returning `vec3(psi, dPsi/dx, dPsi/dy)` -> `v = (dPsi/dy, -dPsi/dx)`
 *      - Tangential vortex deflection & outward kick shockwaves around the Pirate Tower & `"AI: UNDERGROUND"` (`uBrandSDF`)
 *      - Flexi `DoG` reaction-diffusion sharpening + Rodrigues `SO(3)` `hueRotMatrix`
 *      - Stagnation-free `-0.5 / 255.0` `RGBA8` decay + 2-tap IGN TPDF dither scaled by `uSilenceGain`
 *   3. Pass 2a/2b (5-Tap Bilinear 9-Weight Binomial Gaussian Pyramid `Blur1` at `(w >> 1) * (h >> 1)`).
 *   4. Pass 3 (Diegetic Kintsugi Obsidian + Curved-Meniscus 24k Gold + Beer-Lambert Crimson Magma Composite):
 *      - Fracture-attractor 3x3 Voronoi volcanic obsidian plates (`65%-75%` deep obsidian negative space)
 *      - Curved-meniscus 24k molten gold (`F0_GOLD = vec3(1.00, 0.78, 0.34)`) with dual-lobe specular (`42` & `180`)
 *      - Subsurface Beer-Lambert crimson magma (`vec3(0.95, 0.035, 0.008)`) & spire carrier-wave rings
 *      - Super-elliptical `L_6` squircle framing (zero circular vignette)
 *      - Wrensch Estrin `tonemapAgXPunchy` + piecewise IEC 61966-2-1 `linearToSrgb` + `ditherIGN_TPDF * uSilenceGain`
 *      - Strict True Silence Gate (`uSilenceGain === 0.0` => exact `maxRGB === 0`)
 */

import { AUDIO_TEX_UNIT } from "./VelocityMedia.js";
import { BRAND_SDF_TEX_UNIT } from "./BrandSdfBaker.js";

export const DIEGETIC_KINTSUGI_SCENE_ID = "diegetic-kintsugi-fluid";
export const KINTSUGI_F0_GOLD = Object.freeze([1.0, 0.78, 0.34]);
export const KINTSUGI_CRIMSON_MAGMA = Object.freeze([0.95, 0.035, 0.008]);

export const KINTSUGI_FLUID_PALETTES = Object.freeze({
  "golden-cortex": 0,
  "aiu-kintsugi": 0,
  "crimson-pulse": 1,
  "true-neon": 2,
  "aloboi-electric": 2,
  "full-spectrum": 3,
  "white-static": 4,
});

export function resolveKintsugiFluidPalette(palette = "golden-cortex") {
  if (typeof palette === "number" && Number.isInteger(palette) && palette >= 0 && palette <= 4) return palette;
  return KINTSUGI_FLUID_PALETTES[palette] ?? 0;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Pure JS mirror of Wrensch Estrin `tonemapAgXPunchy` for deterministic contract verification.
 */
export function tonemapAgXPunchyJS([r, g, b]) {
  const cr = Math.max(0, r);
  const cg = Math.max(0, g);
  const cb = Math.max(0, b);

  // Column-major mat3 inset * c
  let ir = 0.842479062253094 * cr + 0.0784335999999992 * cg + 0.0792237451477643 * cb;
  let ig = 0.0423282422610123 * cr + 0.878468636469772 * cg + 0.0791661274605434 * cb;
  let ib = 0.0423756549057051 * cr + 0.0784336 * cg + 0.879142973793104 * cb;

  const minEv = -12.47393;
  const maxEv = 4.026069;
  const invSpan = 1 / (maxEv - minEv);

  const mapPoly = (v) => {
    const ev = clamp((Math.log2(Math.max(v, 1e-10)) - minEv) * invSpan, 0, 1);
    const x2 = ev * ev;
    const x4 = x2 * x2;
    const p = 15.5 * x4 * x2 - 40.14 * x4 * ev + 31.96 * x4 - 6.868 * x2 * ev + 0.4298 * x2 + 0.1191 * ev - 0.00232;
    return Math.pow(Math.max(p, 1e-8), 1.35);
  };

  ir = mapPoly(ir);
  ig = mapPoly(ig);
  ib = mapPoly(ib);

  const luma = 0.2126 * ir + 0.7152 * ig + 0.0722 * ib;
  const sr = luma + 1.4 * (ir - luma);
  const sg = luma + 1.4 * (ig - luma);
  const sb = luma + 1.4 * (ib - luma);

  const or = 1.19687900512017 * sr - 0.0980208811401368 * sg - 0.0990297440797205 * sb;
  const og = -0.0528968517574562 * sr + 1.15190312990417 * sg - 0.0989611768448433 * sb;
  const ob = -0.0529716355144438 * sr - 0.0980434501171241 * sg + 1.15107367264116 * sb;

  return [
    Math.pow(Math.max(or, 1e-8), 2.2),
    Math.pow(Math.max(og, 1e-8), 2.2),
    Math.pow(Math.max(ob, 1e-8), 2.2),
  ];
}

/**
 * Pure JS mirror of piecewise IEC 61966-2-1 `linearToSrgb`.
 */
export function linearToSrgbJS([r, g, b]) {
  const enc = (v) => {
    const c = Math.max(0, v);
    return c < 0.0031308
      ? c * 12.92
      : 1.055 * Math.pow(Math.max(c, 1e-8), 1.0 / 2.4) - 0.055;
  };
  return [enc(r), enc(g), enc(b)];
}

/**
 * Pure JS mirror of 2-tap Jimenez IGN Triangular-PDF dither (`[-1/255, +1/255]`, zero mean).
 */
export function ditherIgnTpdfJS(px, py, frame) {
  const fract = (x) => x - Math.floor(x);
  const f = (Math.max(0, frame | 0) & 1023);
  const p1x = px + f * 5.588238;
  const p1y = py + f * 3.141592;
  const p2x = px + (f + 13.0) * 2.718281;
  const p2y = py + (f + 13.0) * 7.389056;
  const u1 = fract(52.9829189 * fract(p1x * 0.06711056 + p1y * 0.00583715));
  const u2 = fract(52.9829189 * fract(p2x * 0.06711056 + p2y * 0.00583715));
  return (u1 + u2 - 1.0) * (1.0 / 255.0);
}

/**
 * Deterministic JS mirror of DiegeticKintsugiFluid final output stage proving `silenceGain === 0 => [0, 0, 0]`.
 */
export function sampleDiegeticKintsugiJS({
  hdr = [1.8, 1.2, 0.4],
  isoX = 0.0,
  isoY = 0.0,
  px = 500,
  py = 500,
  frame = 1,
  silenceGain = 1.0,
} = {}) {
  const sg = clamp(Number.isFinite(silenceGain) ? silenceGain : 0, 0, 1);
  if (sg <= 1e-5) return [0, 0, 0];
  const ax = Math.abs(isoX);
  const ay = Math.abs(isoY);
  const x2 = ax * ax;
  const y2 = ay * ay;
  const dSq = Math.pow(Math.max(x2 * x2 * x2 + y2 * y2 * y2, 1e-8), 1.0 / 6.0);
  const tSq = clamp((dSq - 0.92) / (1.24 - 0.92), 0, 1);
  const squircle = 1.0 - 0.52 * (tSq * tSq * (3 - 2 * tSq));
  const scaledHdr = [hdr[0] * squircle * sg, hdr[1] * squircle * sg, hdr[2] * squircle * sg];
  const mapped = tonemapAgXPunchyJS(scaledHdr).map((c) => c * sg);
  const srgb = linearToSrgbJS(mapped);
  const dither = ditherIgnTpdfJS(px, py, frame) * sg;
  return [
    clamp(srgb[0] + dither, 0, 1),
    clamp(srgb[1] + dither, 0, 1),
    clamp(srgb[2] + dither, 0, 1),
  ];
}

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
void main() {
  vec2 pos = vec2(
    gl_VertexID == 1 ? 3.0 : -1.0,
    gl_VertexID == 2 ? 3.0 : -1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const COMMON_COLOR_GLSL = `
const float TAU = 6.28318530717959;

mat2 rot2(float a) {
  vec2 cs = normalize(vec2(cos(a), sin(a)));
  return mat2(cs.x, cs.y, -cs.y, cs.x);
}

mat3 hueRotMatrix(float theta) {
  float c = cos(theta);
  float k = (1.0 - c) * 0.33333333;
  float t = sin(theta) * 0.57735027;
  return mat3(
    c + k, k + t, k - t,
    k - t, c + k, k + t,
    k + t, k - t, c + k
  );
}

float ditherIGN_TPDF(vec2 fragPx, int frame) {
  uint uf = uint(max(frame, 0)) & 1023u;
  float f = float(uf);
  vec2 p1 = fragPx + f * vec2(5.588238, 3.141592);
  vec2 p2 = fragPx + (f + 13.0) * vec2(2.718281, 7.389056);
  float u1 = fract(52.9829189 * fract(dot(p1, vec2(0.06711056, 0.00583715))));
  float u2 = fract(52.9829189 * fract(dot(p2, vec2(0.06711056, 0.00583715))));
  return (u1 + u2 - 1.0) * (1.0 / 255.0);
}

vec3 tonemapAgXPunchy(vec3 cIn) {
  const mat3 inset = mat3(
    0.842479062253094,  0.0423282422610123, 0.0423756549057051,
    0.0784335999999992, 0.878468636469772,  0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104
  );
  const mat3 outset = mat3(
    1.19687900512017,   -0.0528968517574562, -0.0529716355144438,
   -0.0980208811401368,  1.15190312990417,   -0.0980434501171241,
   -0.0990297440797205, -0.0989611768448433,  1.15107367264116
  );
  const float minEv = -12.47393;
  const float maxEv = 4.026069;

  vec3 c = inset * max(cIn, vec3(0.0));
  c = clamp((log2(max(c, vec3(1e-10))) - minEv) / (maxEv - minEv), 0.0, 1.0);
  vec3 x2 = c * c;
  vec3 x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  c = pow(max(c, vec3(1e-8)), vec3(1.35));
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = outset * (luma + 1.4 * (c - luma));
  return pow(max(c, vec3(1e-8)), vec3(2.2));
}

vec3 linearToSrgb(vec3 cIn) {
  vec3 c = max(cIn, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(1e-8)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
`;

// Pass 1: Analytical Curl Advection + uBrandSDF Vortex Shedding + Flexi DoG + SO(3) Hue + Stagnation-Free RGBA8 Decay
const FEEDBACK_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform vec4 uTexSize;
uniform sampler2D uPrevTex;
uniform sampler2D uBlur1Tex;
uniform sampler2D uBrandSDF;
uniform sampler2D uAudioTex;

uniform int uFrame;
uniform float uSilenceGain;
uniform float uDecay;
uniform float uPhaseCurl;
uniform float uPhasePalette;
uniform float uBassAtt;
uniform float uMidAtt;
uniform float uTrebAtt;
uniform float uFluxLow;
uniform float uFluxHigh;
uniform float uHueDelta;
uniform int uPaletteMode;

out vec4 fragColor;

${COMMON_COLOR_GLSL}

uvec3 pcg3d(uvec3 vIn) {
  uvec3 v = vIn * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

float hash12(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)));
  uint h = pcg3d(uvec3(q, 0x2545u)).x;
  return float(h >> 8u) * (1.0 / 16777216.0);
}

vec2 latticeGrad(vec2 cell, mat2 spin) {
  float a = TAU * hash12(cell);
  return spin * vec2(cos(a), sin(a));
}

// Unrolled 3-corner 2D Simplex Noise returning vec3(psi, dPsi/dx, dPsi/dy)
vec3 simplexNoiseD2(vec2 p, float flowAngle) {
  const float SKEW = 0.36602540378;
  const float UNSKEW = 0.21132486541;
  vec2 cell = floor(p + (p.x + p.y) * SKEW);
  vec2 d0 = p - cell + (cell.x + cell.y) * UNSKEW;
  vec2 o = (d0.x > d0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec2 c0 = cell;
  vec2 c1 = cell + o;
  vec2 c2 = cell + 1.0;
  vec2 x0 = d0;
  vec2 x1 = d0 - o + UNSKEW;
  vec2 x2 = d0 - 1.0 + 2.0 * UNSKEW;
  mat2 spin = rot2(flowAngle);

  vec3 sum = vec3(0.0);
  float t0 = max(0.5 - dot(x0, x0), 0.0);
  float t0_3 = t0 * t0 * t0;
  vec2 g0 = latticeGrad(c0, spin);
  float gd0 = dot(g0, x0);
  sum += vec3(t0_3 * t0 * gd0, t0_3 * t0 * g0 - 8.0 * t0_3 * gd0 * x0);

  float t1 = max(0.5 - dot(x1, x1), 0.0);
  float t1_3 = t1 * t1 * t1;
  vec2 g1 = latticeGrad(c1, spin);
  float gd1 = dot(g1, x1);
  sum += vec3(t1_3 * t1 * gd1, t1_3 * t1 * g1 - 8.0 * t1_3 * gd1 * x1);

  float t2 = max(0.5 - dot(x2, x2), 0.0);
  float t2_3 = t2 * t2 * t2;
  vec2 g2 = latticeGrad(c2, spin);
  float gd2 = dot(g2, x2);
  sum += vec3(t2_3 * t2 * gd2, t2_3 * t2 * g2 - 8.0 * t2_3 * gd2 * x2);

  return 99.2 * sum;
}

void main() {
  vec2 uvOrig = gl_FragCoord.xy * uTexSize.zw;
  vec2 iso = (2.0 * gl_FragCoord.xy - uTexSize.xy) / min(uTexSize.x, uTexSize.y);
  vec2 brandUv = clamp(iso * 0.5 + 0.5, 0.001, 0.999);

  vec4 brand = textureLod(uBrandSDF, brandUv, 0.0);
  float sdf = (brand.r * 2.0 - 1.0) * 0.24;
  vec2 sdfNormal = normalize(brand.gb * 2.0 - 1.0 + vec2(1e-5));
  float spireMask = brand.a;

  // 2-octave divergence-free analytical curl v = (dPsi/dy, -dPsi/dx)
  vec3 s1 = simplexNoiseD2(iso * 1.90 + vec2(0.0, -uPhaseCurl * 0.24), uPhaseCurl * 0.42);
  vec3 s2 = simplexNoiseD2(iso * 4.15 + vec2(uPhaseCurl * 0.14, -uPhaseCurl * 0.31), -uPhaseCurl * 0.68);
  vec2 curlVel = vec2(s1.z, -s1.y) * 0.68 + vec2(s2.z, -s2.y) * 0.32;
  // Upward buoyant plume rising across the Pirate Radio Tower spire
  curlVel += vec2(0.0, 0.28 + 0.36 * clamp(uBassAtt, 0.0, 2.5));

  // Tangential vortex shedding around Pirate Tower & "AI: UNDERGROUND" + outward bass-flux shockwave
  float boundaryProx = exp(-max(sdf, 0.0) * 14.0);
  vec2 tangent = vec2(-sdfNormal.y, sdfNormal.x);
  float tangSign = dot(curlVel, tangent) >= 0.0 ? 1.0 : -1.0;
  vec2 shedVel = mix(curlVel, tangent * tangSign * (length(curlVel) * 1.25 + 0.35), boundaryProx * 0.72);
  vec2 shockPush = sdfNormal * (0.0065 * clamp(uFluxLow, 0.0, 1.5) + 0.0025 * max(uBassAtt - 0.85, 0.0)) * boundaryProx;

  float speedScale = 0.0038 + 0.0026 * clamp(uMidAtt, 0.0, 2.0);
  vec2 aspectStep = vec2(min(uTexSize.x, uTexSize.y)) * uTexSize.zw;
  vec2 uvAdv = clamp(
    uvOrig - (shedVel * speedScale + shockPush) * aspectStep,
    uTexSize.zw * 0.5,
    vec2(1.0) - uTexSize.zw * 0.5
  );

  // Flexi Difference-of-Gaussians (DoG) sharpening to counteract sub-pixel bilinear viscosity
  vec3 i0 = textureLod(uPrevTex, uvAdv, 0.0).rgb;
  vec3 b1 = textureLod(uBlur1Tex, uvAdv, 0.0).rgb;
  vec2 wideOff = uTexSize.zw * 4.5;
  vec3 b2 = 0.25 * (
    textureLod(uBlur1Tex, clamp(uvAdv + vec2(wideOff.x, wideOff.y), 0.001, 0.999), 0.0).rgb +
    textureLod(uBlur1Tex, clamp(uvAdv + vec2(-wideOff.x, wideOff.y), 0.001, 0.999), 0.0).rgb +
    textureLod(uBlur1Tex, clamp(uvAdv + vec2(wideOff.x, -wideOff.y), 0.001, 0.999), 0.0).rgb +
    textureLod(uBlur1Tex, clamp(uvAdv + vec2(-wideOff.x, -wideOff.y), 0.001, 0.999), 0.0).rgb
  );
  vec3 iRD = i0 + 0.08 * (i0 - b1) - 0.05 * (b1 - b2);

  // Rodrigues SO(3) energy-conserving hue drift
  vec3 advected = hueRotMatrix(uHueDelta) * clamp(iRD, vec3(0.0), vec3(1.2));

  // Diegetic ember & magma smoke emission tightly hugging Brand contour + Spire beacon
  float contourGlow = exp(-abs(sdf) * 46.0);
  float fftSpec = textureLod(uAudioTex, vec2(clamp(abs(iso.x) * 0.65 + 0.05, 0.01, 0.99), 0.25), 0.0).r;
  vec3 magmaEmit = vec3(0.88, 0.045, 0.012);
  vec3 goldEmit = vec3(1.00, 0.78, 0.34);
  if (uPaletteMode == 2) {
    magmaEmit = vec3(0.54, 0.06, 0.92);
    goldEmit = vec3(0.00, 0.94, 1.00);
  } else if (uPaletteMode == 3) {
    mat3 pRot = hueRotMatrix(uPhasePalette * 0.85);
    magmaEmit = clamp(pRot * magmaEmit, vec3(0.0), vec3(1.0));
    goldEmit = clamp(pRot * goldEmit, vec3(0.0), vec3(1.0));
  } else if (uPaletteMode == 4) {
    magmaEmit = vec3(0.45, 0.58, 0.74);
    goldEmit = vec3(0.96, 0.98, 1.00);
  }

  float emitDrive = 0.045 + 0.095 * clamp(uFluxLow * 1.4 + uBassAtt * 0.35, 0.0, 1.6) + 0.055 * fftSpec;
  float beaconDrive = spireMask * spireMask * (0.04 + 0.16 * clamp(uFluxHigh * 1.8 + uTrebAtt * 0.35, 0.0, 1.6));
  vec3 injection = magmaEmit * (contourGlow * emitDrive) + goldEmit * (beaconDrive + contourGlow * 0.032 * clamp(uFluxHigh, 0.0, 1.4));

  // Stagnation-free RGBA8 decay (-0.5/255) + silence-gated 2-tap IGN TPDF dither
  vec3 decayed = max(advected * uDecay - vec3(0.5 / 255.0), vec3(0.0));
  float dither = ditherIGN_TPDF(floor(gl_FragCoord.xy), uFrame) * uSilenceGain;
  vec3 outCol = clamp(decayed + injection * uSilenceGain + vec3(dither), vec3(0.0), vec3(1.0));
  fragColor = vec4(outCol * step(1e-5, uSilenceGain), 1.0);
}
`;

// Pass 2: 5-Tap Hardware-Bilinear 9-Weight Binomial Gaussian Kernel G9
const BLUR_G9_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform vec4 uTexSize;
uniform vec2 uBlurAxis;
uniform sampler2D uSrcTex;

out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy * uTexSize.zw;
  vec2 dx = uBlurAxis * uTexSize.zw;
  vec2 off1 = dx * 1.3333333;
  vec2 off2 = dx * 3.1111111;

  vec3 acc = 0.2734375 * textureLod(uSrcTex, uv, 0.0).rgb
    + 0.3281250 * (
      textureLod(uSrcTex, clamp(uv - off1, vec2(0.001), vec2(0.999)), 0.0).rgb +
      textureLod(uSrcTex, clamp(uv + off1, vec2(0.001), vec2(0.999)), 0.0).rgb
    )
    + 0.03515625 * (
      textureLod(uSrcTex, clamp(uv - off2, vec2(0.001), vec2(0.999)), 0.0).rgb +
      textureLod(uSrcTex, clamp(uv + off2, vec2(0.001), vec2(0.999)), 0.0).rgb
    );

  fragColor = vec4(clamp(acc, vec3(0.0), vec3(1.0)), 1.0);
}
`;

// Pass 3: Fracture-Attractor 3x3 Voronoi Obsidian + Curved-Meniscus 24k Gold + Beer-Lambert Crimson Magma + AgX
const COMPOSITE_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform vec4 uTexSize;
uniform sampler2D uFluidTex;
uniform sampler2D uBlur1Tex;
uniform sampler2D uBrandSDF;
uniform sampler2D uAudioTex;

uniform int uFrame;
uniform float uSilenceGain;
uniform float uGain;
uniform float uHueShift;
uniform float uPhaseTunnel;
uniform float uPhaseCurl;
uniform float uPhasePalette;
uniform float uBassAtt;
uniform float uMidAtt;
uniform float uTrebAtt;
uniform float uFluxLow;
uniform float uFluxMid;
uniform float uFluxHigh;
uniform int uPaletteMode;

out vec4 fragColor;

${COMMON_COLOR_GLSL}

const vec3 F0_GOLD = vec3(1.00, 0.78, 0.34);
const vec3 CRIMSON_MAGMA = vec3(0.95, 0.035, 0.008);

uvec3 pcg3dComp(uvec3 vIn) {
  uvec3 v = vIn * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

vec2 hash22(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + ivec2(4096));
  uvec3 h = pcg3dComp(uvec3(q, 0x6d2bu));
  return vec2(float(h.x >> 8u), float(h.y >> 8u)) * (1.0 / 16777216.0);
}

// 3x3 Tectonic Voronoi returning vec4(edgeDist, cellTiltX, cellTiltY, nearestDist)
vec4 voronoiObsidian3x3(vec2 x, float heave) {
  vec2 n = floor(x);
  vec2 f = x - n;

  float md1 = 8.0;
  float md2 = 8.0;
  vec2 mr = vec2(0.0);
  vec2 mHash = vec2(0.5);

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 h = hash22(n + g);
      vec2 o = 0.14 + 0.72 * h + 0.035 * heave * sin(TAU * h + vec2(uPhaseCurl * 0.25));
      vec2 r = g + o - f;
      float d = length(r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
        mr = r;
        mHash = h;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }

  float edgeDist = max((md2 - md1) * 0.5, 0.0);
  return vec4(edgeDist, mHash.x - 0.5, mHash.y - 0.5, md1);
}

void main() {
  vec2 uv = gl_FragCoord.xy * uTexSize.zw;
  vec2 iso = (2.0 * gl_FragCoord.xy - uTexSize.xy) / min(uTexSize.x, uTexSize.y);
  vec2 brandUv = clamp(iso * 0.5 + 0.5, 0.001, 0.999);

  vec4 brand = textureLod(uBrandSDF, brandUv, 0.0);
  float sdf = (brand.r * 2.0 - 1.0) * 0.24;
  vec2 sdfNormal = normalize(brand.gb * 2.0 - 1.0 + vec2(1e-5));
  float spireMask = brand.a;

  // Sample fluid smoke & Blur1 pyramid for heightfield refraction & advection glow
  vec3 smokeSharp = textureLod(uFluidTex, uv, 0.0).rgb;
  vec3 smokeBlur = textureLod(uBlur1Tex, uv, 0.0).rgb;
  vec2 pxOff = uTexSize.zw * 1.5;
  float hx1 = dot(textureLod(uFluidTex, clamp(uv + vec2(pxOff.x, 0.0), 0.001, 0.999), 0.0).rgb, vec3(0.3333));
  float hx2 = dot(textureLod(uFluidTex, clamp(uv - vec2(pxOff.x, 0.0), 0.001, 0.999), 0.0).rgb, vec3(0.3333));
  float hy1 = dot(textureLod(uFluidTex, clamp(uv + vec2(0.0, pxOff.y), 0.001, 0.999), 0.0).rgb, vec3(0.3333));
  float hy2 = dot(textureLod(uFluidTex, clamp(uv - vec2(0.0, pxOff.y), 0.001, 0.999), 0.0).rgb, vec3(0.3333));
  vec3 smokeNorm = normalize(vec3(hx2 - hx1, hy2 - hy1, 0.16));

  // Fracture-Attractor 3x3 Voronoi Obsidian fused with Pirate Tower & "AI: UNDERGROUND" perimeter kintsugi seams
  float bassHeave = clamp(uBassAtt * 0.65 + uFluxLow * 1.2, 0.0, 2.0);
  vec2 warpedDomain = iso * 3.85 - sdfNormal * (0.42 * exp(-abs(sdf) * 8.0));
  vec4 vor = voronoiObsidian3x3(warpedDomain, bassHeave);

  float glyphSeam = abs(sdf + 0.006) * 1.35;
  float seamBlend = exp(-abs(sdf) * 10.5);
  float crackField = min(vor.x, mix(vor.x, glyphSeam, seamBlend));

  // Palette-aware metallic F0 & subsurface magma colors (default 0 = 24k Gold F0_GOLD + Beer-Lambert Crimson Magma)
  vec3 f0Metal = F0_GOLD;
  vec3 magmaCol = CRIMSON_MAGMA;
  vec3 carrierCol = vec3(1.00, 0.84, 0.42);
  if (uPaletteMode == 1) {
    f0Metal = vec3(1.00, 0.42, 0.24);
    magmaCol = vec3(1.00, 0.020, 0.015);
    carrierCol = vec3(1.00, 0.24, 0.18);
  } else if (uPaletteMode == 2) {
    f0Metal = vec3(0.18, 0.95, 1.00);
    magmaCol = vec3(0.68, 0.04, 0.96);
    carrierCol = vec3(0.00, 0.96, 1.00);
  } else if (uPaletteMode == 3) {
    mat3 pRot = hueRotMatrix(uPhasePalette * 0.75);
    f0Metal = clamp(pRot * F0_GOLD, vec3(0.08), vec3(1.0));
    magmaCol = clamp(pRot * CRIMSON_MAGMA, vec3(0.02), vec3(1.0));
    carrierCol = f0Metal;
  } else if (uPaletteMode == 4) {
    f0Metal = vec3(0.95, 0.97, 1.00);
    magmaCol = vec3(0.28, 0.44, 0.68);
    carrierCol = vec3(0.92, 0.96, 1.00);
  }

  // 1. Deep Obsidian Tectonic Facet Base (70% negative-space law: sRGB luma < 0.035 after AgX)
  vec3 viewDir = normalize(vec3(-iso * 0.32, 1.0));
  vec3 lightDir = normalize(vec3(0.28 * sin(uPhaseCurl * 0.35), 0.58, 0.78));
  vec3 plateNorm = normalize(vec3(vor.y * 0.24, vor.z * 0.24, 1.0) + smokeNorm * 0.14);
  vec3 halfVec = normalize(lightDir + viewDir);
  float plateSpec = pow(max(dot(plateNorm, halfVec), 1e-8), 48.0);
  float insideMonolith = 1.0 - smoothstep(-0.012, 0.006, sdf);
  vec3 obsidian = vec3(0.0008, 0.0009, 0.0014) + vec3(0.0028, 0.0032, 0.0048) * plateSpec * (0.4 + 0.6 * clamp(uMidAtt, 0.0, 1.5));
  // Recessed beveled obsidian glass monolith relief for Pirate Tower & "AI: UNDERGROUND"
  float bevelBand = exp(-abs(sdf) * 68.0);
  vec3 bevelNorm = normalize(vec3(-sdfNormal * 0.75, 0.66));
  float bevelFresnel = pow(max(1.0 - max(dot(bevelNorm, viewDir), 0.0), 1e-8), 3.0);
  obsidian += f0Metal * (bevelBand * (0.14 + 0.34 * bevelFresnel) * (0.55 + 0.65 * clamp(uTrebAtt + uFluxHigh, 0.0, 1.8)));

  // 2. Subsurface Beer-Lambert Crimson Magma tightly confined to tectonic fissures & monolith core
  float magmaDepth = max(crackField * 105.0, 0.0);
  vec3 beerLambert = exp(-magmaDepth * vec3(1.50, 6.6, 12.0));
  float fissureMask = smoothstep(0.034, 0.004, crackField);
  float magmaSurge = (0.42 + 0.85 * clamp(uBassAtt * 0.55 + uFluxLow * 1.45, 0.0, 2.2)) * fissureMask;
  vec3 subsurfaceMagma = magmaCol * dot(beerLambert, vec3(0.65, 0.25, 0.10)) * magmaSurge;
  float monolithEmber = insideMonolith * exp(-max(-sdf, 0.0) * 42.0) * (0.28 + 0.62 * clamp(uMidAtt * 0.5 + uFluxMid * 1.4, 0.0, 1.8));
  subsurfaceMagma += magmaCol * monolithEmber;

  // 3. Curved-Meniscus 24k Molten Gold Veins (F0 = vec3(1.00, 0.78, 0.34))
  float crackWidth = 0.011 + 0.005 * clamp(uBassAtt * 0.40 + uFluxLow * 0.90, 0.0, 1.4);
  float goldMask = 1.0 - smoothstep(crackWidth * 0.68, crackWidth, crackField);
  float uCrack = clamp(crackField / max(crackWidth, 0.001), 0.0, 1.0);
  float meniscusProfile = sin(uCrack * 3.14159265);
  float slopeMag = cos(uCrack * 3.14159265);
  vec2 crackGradDir = normalize(sdfNormal * seamBlend + vec2(vor.y, vor.z) * (1.0 - seamBlend) + vec2(1e-4));
  vec3 goldNorm = normalize(vec3(crackGradDir * slopeMag * 0.82, 0.58 + 0.42 * meniscusProfile));
  float gNdotV = clamp(dot(goldNorm, viewDir), 0.0, 1.0);
  float gNdotH = max(dot(goldNorm, halfVec), 1e-8);
  vec3 fresnelGold = f0Metal + (vec3(1.0) - f0Metal) * pow(max(1.0 - gNdotV, 1e-8), 5.0);
  float specLobeA = pow(gNdotH, 42.0);
  float specLobeB = pow(gNdotH, 180.0);
  float goldPulse = 0.85 + 0.95 * clamp(uBassAtt * 0.4 + uFluxLow * 1.1 + uFluxHigh * 0.9, 0.0, 2.2);
  vec3 moltenGold = goldMask * (
    f0Metal * (0.48 + 0.62 * meniscusProfile) * goldPulse
    + fresnelGold * specLobeA * 1.85 * goldPulse
    + vec3(1.0, 0.97, 0.88) * specLobeB * 3.20 * (0.6 + 0.9 * clamp(uTrebAtt + uFluxHigh, 0.0, 2.0))
  );

  // 4. Pirate Radio Spire Beacon Oscilloscope Carrier Rings emanating from (0.0, 0.65)
  vec2 spireDelta = iso - vec2(0.0, 0.65);
  float spireDist = length(spireDelta);
  float waveSample = textureLod(uAudioTex, vec2(fract(atan(spireDelta.y, spireDelta.x) / TAU + 0.5), 0.75), 0.0).r * 2.0 - 1.0;
  float carrierPhase = spireDist * 26.0 - uPhaseTunnel * 3.4 + waveSample * 1.35 * clamp(uMidAtt, 0.0, 1.8);
  float carrierRing = pow(max(0.5 + 0.5 * cos(carrierPhase), 1e-8), 26.0) * exp(-spireDist * 4.85) * smoothstep(0.02, 0.09, spireDist);
  vec3 radioCarrier = carrierCol * carrierRing * (0.28 + 0.95 * clamp(uTrebAtt * 0.5 + uFluxHigh * 1.6, 0.0, 2.0))
    + carrierCol * (spireMask * spireMask * spireMask) * (0.45 + 1.45 * clamp(uFluxHigh + uFluxLow, 0.0, 2.0));

  // 5. Advected Smoke Composite (gated above low noise floor to preserve 65-75% deep obsidian) + L6 Squircle Framing
  vec3 rawPlume = smokeSharp * 0.90 + smokeBlur * 0.44;
  float plumePeak = max(rawPlume.r, max(rawPlume.g, rawPlume.b));
  vec3 advectedPlume = rawPlume * smoothstep(0.045, 0.175, plumePeak) * (0.85 + 0.40 * clamp(uGain, 0.2, 3.0));
  vec3 hdr = (obsidian + subsurfaceMagma + moltenGold + radioCarrier + advectedPlume) * clamp(uGain, 0.2, 3.0);

  if (abs(uHueShift) > 1e-4) {
    hdr = max(hueRotMatrix(uHueShift * TAU) * hdr, vec3(0.0));
  }

  float ax = abs(iso.x);
  float ay = abs(iso.y);
  float x2 = ax * ax;
  float y2 = ay * ay;
  float dSquircle = pow(max(x2 * x2 * x2 + y2 * y2 * y2, 1e-8), 1.0 / 6.0);
  float squircleFrame = 1.0 - 0.52 * smoothstep(0.92, 1.24, dSquircle);

  hdr = max(hdr * squircleFrame * uSilenceGain, vec3(0.0));
  vec3 mapped = tonemapAgXPunchy(hdr) * uSilenceGain;
  float dither = ditherIGN_TPDF(floor(gl_FragCoord.xy), uFrame) * uSilenceGain;
  vec3 srgb = clamp(linearToSrgb(mapped) + vec3(dither), vec3(0.0), vec3(1.0));
  fragColor = vec4(srgb * step(1e-5, uSilenceGain), 1.0);
}
`;

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  const infoLog = gl.getShaderInfoLog(shader) || "";
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    throw new Error(`${label} compile failed: ${infoLog}`);
  }
  return { shader, infoLog };
}

function linkProgram(gl, vertSrc, fragSrc, label) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc, `${label}.vert`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc, `${label}.frag`);
  const program = gl.createProgram();
  gl.attachShader(program, vs.shader);
  gl.attachShader(program, fs.shader);
  gl.linkProgram(program);
  const progLog = gl.getProgramInfoLog(program) || "";
  gl.deleteShader(vs.shader);
  gl.deleteShader(fs.shader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error(`${label} link failed: ${progLog}`);
  }
  return {
    program,
    infoLog: [vs.infoLog, fs.infoLog, progLog].filter(Boolean).join("\n").trim(),
  };
}

function createRgba8Target(gl, width, height) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status === gl.FRAMEBUFFER_COMPLETE) {
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    throw new Error(`DiegeticKintsugiFluid RGBA8 FBO incomplete (${status})`);
  }
  return { texture, framebuffer, width, height };
}

function deleteTarget(gl, target) {
  if (!gl || !target) return;
  if (target.framebuffer) gl.deleteFramebuffer(target.framebuffer);
  if (target.texture) gl.deleteTexture(target.texture);
}

export class DiegeticKintsugiFluid {
  constructor(gl, { brandSdfTexture = null } = {}) {
    this.gl = gl;
    this.brandSdfTexture = brandSdfTexture;
    this.ready = false;
    this.fboW = 0;
    this.fboH = 0;
    this.blurW = 0;
    this.blurH = 0;
    this.pingIndex = 0;
    this.pingTargets = [];
    this.blurTemp = null;
    this.blur1 = null;
    this.vao = null;
    this.frameCount = 0;
    this._wasActive = false;
    this._fallbackPhases = { tunnel: 0, curl: 0, palette: 0 };
    this.infoLogs = { feedback: "", blur: "", composite: "" };
    this.init();
  }

  init() {
    const gl = this.gl;
    if (!gl) return;
    this.dispose();

    const fb = linkProgram(gl, FULLSCREEN_VERT, FEEDBACK_FRAG, "kintsugi-feedback");
    const bl = linkProgram(gl, FULLSCREEN_VERT, BLUR_G9_FRAG, "kintsugi-blur-g9");
    const cp = linkProgram(gl, FULLSCREEN_VERT, COMPOSITE_FRAG, "kintsugi-composite");

    this.feedbackProg = fb.program;
    this.blurProg = bl.program;
    this.compositeProg = cp.program;
    this.infoLogs = {
      feedback: fb.infoLog,
      blur: bl.infoLog,
      composite: cp.infoLog,
    };

    const locs = (prog, names) => {
      const out = {};
      for (const n of names) out[n] = gl.getUniformLocation(prog, n);
      return out;
    };

    this.feedbackLoc = locs(this.feedbackProg, [
      "uTexSize", "uPrevTex", "uBlur1Tex", "uBrandSDF", "uAudioTex",
      "uFrame", "uSilenceGain", "uDecay", "uPhaseCurl", "uPhasePalette",
      "uBassAtt", "uMidAtt", "uTrebAtt", "uFluxLow", "uFluxHigh", "uHueDelta", "uPaletteMode",
    ]);
    this.blurLoc = locs(this.blurProg, ["uTexSize", "uBlurAxis", "uSrcTex"]);
    this.compositeLoc = locs(this.compositeProg, [
      "uTexSize", "uFluidTex", "uBlur1Tex", "uBrandSDF", "uAudioTex",
      "uFrame", "uSilenceGain", "uGain", "uHueShift",
      "uPhaseTunnel", "uPhaseCurl", "uPhasePalette",
      "uBassAtt", "uMidAtt", "uTrebAtt", "uFluxLow", "uFluxMid", "uFluxHigh", "uPaletteMode",
    ]);

    this.vao = gl.createVertexArray();
    this.ready = true;
    if (this.fboW > 0 && this.fboH > 0) {
      const w = this.fboW;
      const h = this.fboH;
      this.fboW = 0;
      this.fboH = 0;
      this.resize(w, h);
    }
  }

  _disposeFbos() {
    const gl = this.gl;
    if (!gl) return;
    for (const t of this.pingTargets) deleteTarget(gl, t);
    this.pingTargets = [];
    deleteTarget(gl, this.blurTemp);
    deleteTarget(gl, this.blur1);
    this.blurTemp = null;
    this.blur1 = null;
  }

  _clearAllFbos() {
    const gl = this.gl;
    if (!gl) return;
    for (const t of [...this.pingTargets, this.blurTemp, this.blur1]) {
      if (!t?.framebuffer) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.framebuffer);
      gl.viewport(0, 0, t.width, t.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Zero-clears & reallocates `w * h` ping-pong RGBA8 FBOs + `(w >> 1) * (h >> 1)` `Blur1` RGBA8 FBOs.
   */
  resize(width, height) {
    if (!this.ready || !this.gl) return;
    const w = Math.max(2, Math.round(width || 2));
    const h = Math.max(2, Math.round(height || 2));
    if (w === this.fboW && h === this.fboH && this.pingTargets.length === 2 && this.blur1) return;

    const gl = this.gl;
    this._disposeFbos();
    const bw = Math.max(2, w >> 1);
    const bh = Math.max(2, h >> 1);

    this.pingTargets = [createRgba8Target(gl, w, h), createRgba8Target(gl, w, h)];
    this.blurTemp = createRgba8Target(gl, bw, bh);
    this.blur1 = createRgba8Target(gl, bw, bh);
    this.fboW = w;
    this.fboH = h;
    this.blurW = bw;
    this.blurH = bh;
    this.pingIndex = 0;
  }

  render({
    audioTexture = null,
    brandSdfTexture = null,
    frame = null,
    perceptual = null,
    width = 1000,
    height = 1000,
    emission = 1,
    cleanGate = 1,
    silenceGain = null,
    hueShift = 0,
    hueCycleSpeed = 0,
    gain = 1,
    palette = "golden-cortex",
    frameIndex = null,
    targetFramebuffer = null,
  } = {}) {
    if (!this.ready || !this.gl) return;
    const gl = this.gl;
    const w = Math.max(2, Math.round(width || this.fboW || 1000));
    const h = Math.max(2, Math.round(height || this.fboH || 1000));
    this.resize(w, h);

    const p = perceptual || frame?.perceptual || null;
    const rawSg = Number.isFinite(silenceGain)
      ? silenceGain
      : Number.isFinite(frame?.silenceGain)
        ? frame.silenceGain
        : Math.min(clamp(emission, 0, 1), clamp(cleanGate, 0, 1));
    const gateActive = emission > 0.001 && cleanGate > 0.001;
    const sg = gateActive ? clamp(rawSg, 0, 1) : 0;

    const dt = clamp(frame?.delta ?? 1 / 60, 0, 0.1);
    this._fallbackPhases.tunnel += dt * (0.65 + 1.4 * clamp(frame?.bass ?? 0, 0, 1));
    this._fallbackPhases.curl += dt * (0.30 + 0.8 * clamp(frame?.mid ?? 0, 0, 1));
    this._fallbackPhases.palette += dt * (0.08 + 0.5 * clamp(frame?.onset ?? 0, 0, 1));

    const phaseTunnel = p?.phases?.tunnel ?? this._fallbackPhases.tunnel;
    const phaseCurl = p?.phases?.curl ?? this._fallbackPhases.curl;
    const phasePalette = p?.phases?.palette ?? this._fallbackPhases.palette;

    const bassAtt = p ? p.bassAtt : (frame?.bass ?? 0) * 1.35 * sg;
    const midAtt = p ? p.midAtt : (frame?.mid ?? 0) * 1.25 * sg;
    const trebAtt = p ? p.trebAtt : (frame?.high ?? 0) * 1.25 * sg;
    const fluxLow = p ? p.fluxLow : (frame?.onset ?? 0) * 0.55 * sg;
    const fluxMid = p ? p.fluxMid : (frame?.onset ?? 0) * 0.40 * sg;
    const fluxHigh = p ? p.fluxHigh : (frame?.onset ?? 0) * 0.45 * sg;

    const curFrame = Number.isInteger(frameIndex) ? frameIndex : this.frameCount;
    this.frameCount = (this.frameCount + 1) & 0x3fffffff;

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    try {
      if (sg <= 1e-5) {
        if (this._wasActive) {
          this._clearAllFbos();
          this._wasActive = false;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      this._wasActive = true;

      const brandTex = brandSdfTexture || this.brandSdfTexture;
      const paletteMode = resolveKintsugiFluidPalette(palette);
      const readPing = this.pingTargets[this.pingIndex];
      const writePing = this.pingTargets[1 - this.pingIndex];
      const decay = Math.pow(0.83, Math.max(dt * 60, 0.25));
      const hueDelta = dt * (0.10 + 0.55 * hueCycleSpeed + 0.16 * clamp(fluxHigh, 0, 1));
      const liveHueShift = hueShift + (hueCycleSpeed > 0.0001 ? ((frame?.time ?? 0) * hueCycleSpeed) % 1 : 0);

      gl.bindVertexArray(this.vao);

      if (audioTexture) {
        gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, audioTexture);
      }
      if (brandTex) {
        gl.activeTexture(gl.TEXTURE0 + BRAND_SDF_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, brandTex);
      }

      // Pass 1: Analytical Curl + uBrandSDF Vortex Shedding + Flexi DoG + SO(3) Hue + -0.5/255 Decay -> writePing (w * h)
      gl.bindFramebuffer(gl.FRAMEBUFFER, writePing.framebuffer);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.feedbackProg);
      const FL = this.feedbackLoc;
      gl.uniform4f(FL.uTexSize, w, h, 1 / w, 1 / h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, readPing.texture);
      gl.uniform1i(FL.uPrevTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.blur1.texture);
      gl.uniform1i(FL.uBlur1Tex, 1);
      gl.uniform1i(FL.uBrandSDF, BRAND_SDF_TEX_UNIT);
      gl.uniform1i(FL.uAudioTex, AUDIO_TEX_UNIT);
      gl.uniform1i(FL.uFrame, curFrame);
      gl.uniform1f(FL.uSilenceGain, sg);
      gl.uniform1f(FL.uDecay, decay);
      gl.uniform1f(FL.uPhaseCurl, phaseCurl);
      gl.uniform1f(FL.uPhasePalette, phasePalette);
      gl.uniform1f(FL.uBassAtt, bassAtt);
      gl.uniform1f(FL.uMidAtt, midAtt);
      gl.uniform1f(FL.uTrebAtt, trebAtt);
      gl.uniform1f(FL.uFluxLow, fluxLow);
      gl.uniform1f(FL.uFluxHigh, fluxHigh);
      gl.uniform1f(FL.uHueDelta, hueDelta);
      gl.uniform1i(FL.uPaletteMode, paletteMode);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2a: Horizontal 5-Tap Bilinear Gaussian G9 (writePing -> blurTemp at (w>>1)*(h>>1))
      const bw = this.blurW;
      const bh = this.blurH;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurTemp.framebuffer);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(this.blurProg);
      const BL = this.blurLoc;
      gl.uniform4f(BL.uTexSize, bw, bh, 1 / bw, 1 / bh);
      gl.uniform2f(BL.uBlurAxis, 1.0, 0.0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, writePing.texture);
      gl.uniform1i(BL.uSrcTex, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2b: Vertical 5-Tap Bilinear Gaussian G9 (blurTemp -> blur1 at (w>>1)*(h>>1))
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blur1.framebuffer);
      gl.viewport(0, 0, bw, bh);
      gl.uniform4f(BL.uTexSize, bw, bh, 1 / bw, 1 / bh);
      gl.uniform2f(BL.uBlurAxis, 0.0, 1.0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.blurTemp.texture);
      gl.uniform1i(BL.uSrcTex, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 3: Final Diegetic Kintsugi Obsidian + 24k Gold Meniscus + Crimson Magma + AgX Composite -> targetFramebuffer
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.compositeProg);
      const CL = this.compositeLoc;
      gl.uniform4f(CL.uTexSize, w, h, 1 / w, 1 / h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, writePing.texture);
      gl.uniform1i(CL.uFluidTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.blur1.texture);
      gl.uniform1i(CL.uBlur1Tex, 1);
      gl.uniform1i(CL.uBrandSDF, BRAND_SDF_TEX_UNIT);
      gl.uniform1i(CL.uAudioTex, AUDIO_TEX_UNIT);
      gl.uniform1i(CL.uFrame, curFrame);
      gl.uniform1f(CL.uSilenceGain, sg);
      gl.uniform1f(CL.uGain, gain);
      gl.uniform1f(CL.uHueShift, liveHueShift);
      gl.uniform1f(CL.uPhaseTunnel, phaseTunnel);
      gl.uniform1f(CL.uPhaseCurl, phaseCurl);
      gl.uniform1f(CL.uPhasePalette, phasePalette);
      gl.uniform1f(CL.uBassAtt, bassAtt);
      gl.uniform1f(CL.uMidAtt, midAtt);
      gl.uniform1f(CL.uTrebAtt, trebAtt);
      gl.uniform1f(CL.uFluxLow, fluxLow);
      gl.uniform1f(CL.uFluxMid, fluxMid);
      gl.uniform1f(CL.uFluxHigh, fluxHigh);
      gl.uniform1i(CL.uPaletteMode, paletteMode);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      this.pingIndex = 1 - this.pingIndex;
    } finally {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
    }
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    this._disposeFbos();
    if (this.feedbackProg) gl.deleteProgram(this.feedbackProg);
    if (this.blurProg) gl.deleteProgram(this.blurProg);
    if (this.compositeProg) gl.deleteProgram(this.compositeProg);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.feedbackProg = null;
    this.blurProg = null;
    this.compositeProg = null;
    this.vao = null;
    this.fboW = 0;
    this.fboH = 0;
    this.ready = false;
  }
}

export const DIEGETIC_KINTSUGI_SHADERS = Object.freeze({
  vert: FULLSCREEN_VERT,
  feedbackFrag: FEEDBACK_FRAG,
  blurFrag: BLUR_G9_FRAG,
  compositeFrag: COMPOSITE_FRAG,
});
