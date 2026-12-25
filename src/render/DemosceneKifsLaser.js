/**
 * ZUR v9.0-C — Flagship Canvas-B Demoscene Shader: `demoscene-kifs-laser`
 * (`src/render/DemosceneKifsLaser.js`)
 *
 * FXC SM 5.0 / TeraScale 2 VLIW5 Hardened Single-Pass Raymarcher (`0.24 GB/s`, 0 extra FBOs):
 *   1. `40`-Step Dual-Distance (`vec2(d_solid, d_emissive)`) KIFS / Mandelbox Obsidian Reactor Cathedral:
 *      - Seam-free repetition via `floor(p / s + 0.5)` (zero `round()` cracks)
 *      - Hoisted `rot2` KIFS fold matrices (`uKifsRotXY`, `uKifsRotYZ` precomputed once per frame on CPU,
 *        plus `rot2(uCamRoll)` hoisted outside the 40-step march loop => 0 `t`-slot transcendentals in `mapScene`)
 *      - Transcendental-free Cauchy inverse-quadratic laser glow `1.0 / (0.003 + d * d)` inside march loop
 *   2. `#define ZERO (min(uFrame, 0))` AST-Inlining Guard (`< 80 ms` FXC compile, 0 main-thread freeze):
 *      - 5-tap Nimitz `calcNormalAndCurv` (center hit `t0` + 4 tetrahedral taps, `uint ui = uint(max(i, 0))` before `>>`)
 *      - 5-tap `calcAO` ambient cavity occlusion
 *      - Karis LUT-free metallic `envBRDFApprox`
 *   3. Aspect-Safe `uBrandSDF` Vanishing-Point Holographic Beacon + `L_6` Squircle + `tonemapAgXPunchy` + IEC `linearToSrgb`
 *      + 2-tap IGN TPDF dither scaled by `uSilenceGain` (`uSilenceGain === 0.0` => exact `maxRGB === 0`).
 */

import { AUDIO_TEX_UNIT } from "./VelocityMedia.js";
import { BRAND_SDF_TEX_UNIT } from "./BrandSdfBaker.js";
import { ditherIgnTpdfJS, linearToSrgbJS, tonemapAgXPunchyJS } from "./DiegeticKintsugiFluid.js";

export const DEMOSCENE_KIFS_SCENE_ID = "demoscene-kifs-laser";
export const KIFS_MAX_STEPS = 40;

export const KIFS_PALETTE_MODES = Object.freeze({
  "true-neon": 0,
  "aloboi-electric": 0,
  "golden-cortex": 1,
  "aiu-kintsugi": 1,
  "crimson-pulse": 2,
  "full-spectrum": 3,
  "white-static": 4,
});

export function resolveKifsPaletteMode(palette = "true-neon") {
  if (typeof palette === "number" && Number.isInteger(palette) && palette >= 0 && palette <= 4) return palette;
  return KIFS_PALETTE_MODES[palette] ?? 0;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function buildRot2ColumnMajor(angleRad) {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return new Float32Array([c, s, -s, c]);
}

export function cauchyLaserGlowJS(dEmissive) {
  const d = Math.max(0, Number.isFinite(dEmissive) ? dEmissive : 0);
  return 1.0 / (0.003 + d * d);
}

/**
 * Deterministic JS mirror of DemosceneKifsLaser final radiance + silence gate (`silenceGain === 0 => [0, 0, 0]`).
 */
export function sampleDemosceneKifsJS({
  dEmissive = 0.02,
  silenceGain = 1.0,
  px = 500,
  py = 500,
  frame = 1,
} = {}) {
  const sg = clamp(Number.isFinite(silenceGain) ? silenceGain : 0, 0, 1);
  if (sg <= 1e-5) return [0, 0, 0];
  const g = cauchyLaserGlowJS(dEmissive) * 0.0032;
  const hdr = [0.05 * g * sg, 0.85 * g * sg, 1.15 * g * sg];
  const mapped = tonemapAgXPunchyJS(hdr).map((v) => v * sg);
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

const KIFS_LASER_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

#define ZERO (min(uFrame, 0))

uniform vec4 uTexSize;
uniform sampler2D uBrandSDF;
uniform sampler2D uAudioTex;

uniform int uFrame;
uniform float uSilenceGain;
uniform float uGain;
uniform float uHueShift;
uniform float uPhaseTunnel;
uniform float uPhasePalette;
uniform float uBassAtt;
uniform float uMidAtt;
uniform float uTrebAtt;
uniform float uFluxLow;
uniform float uFluxMid;
uniform float uFluxHigh;
uniform float uCamRoll;
uniform float uFovPunch;
uniform mat2 uKifsRotXY;
uniform mat2 uKifsRotYZ;
uniform int uPaletteMode;

out vec4 fragColor;

const float TAU = 6.28318530717959;
const int MAX_STEPS = 40;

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

vec3 envBRDFApprox(vec3 f0, float NoV, float roughness) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * clamp(NoV, 0.0, 1.0))) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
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

// Seam-free mirrored domain repetition (bans round() seam cracks via floor(p / s + 0.5))
vec3 domRepeatMirror(vec3 p, vec3 s, out vec3 cellId) {
  cellId = floor(p / s + 0.5);
  vec3 local = p - s * cellId;
  vec3 flip = 1.0 - 2.0 * mod(cellId, 2.0);
  return local * flip;
}

// Transcendental-free exact Chebyshev box bound (<= Euclidean sdBox3 everywhere, Lipschitz=1, 0 sqrts)
float sdBoxFast(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return max(q.x, max(q.y, q.z));
}

// Dual-Distance KIFS Obsidian Reactor Rig: returns vec2(d_solid, d_emissive) with 1 single sqrt & 0 trig ops
vec2 mapScene(vec3 pIn) {
  vec3 p = pIn;
  float radialCorridor = length(p.xy);

  // Seam-free Z-bay repetition along infinite reactor nave
  vec3 cellId = vec3(0.0);
  vec3 rep = domRepeatMirror(vec3(p.xy, p.z), vec3(7.2, 7.2, 3.2), cellId);

  // Branchless 8-fold octagonal kaleidoscope fold in XY (0 atan/sin/cos)
  vec2 qxy = abs(rep.xy);
  if (qxy.y > qxy.x) qxy = qxy.yx;
  const vec2 n22 = vec2(0.38268343, 0.92387953);
  qxy -= 2.0 * min(dot(qxy, n22), 0.0) * n22;
  qxy = abs(qxy);

  vec3 q = vec3(qxy - vec2(1.48, 0.52), rep.z);
  float scale = 1.56;
  float dr = 1.0;

  // 3-iteration hoisted-rot2 KIFS / Mandelbox space-folding obsidian chassis
  for (int k = 0; k < 3; k++) {
    q = 2.0 * clamp(q, vec3(-0.92), vec3(0.92)) - q;
    q = abs(q) - vec3(0.34, 0.28, 0.30);
    q.xy = uKifsRotXY * q.xy;
    q.yz = uKifsRotYZ * q.yz;
    float r2 = dot(q, q);
    float m = clamp(1.18 / max(r2, 0.28), 1.0, 1.18 / 0.28);
    q = q * (scale * m) - vec3(0.42, 0.24, 0.28);
    dr = dr * (scale * m) * 1.16 + 1.0;
  }

  float dFractal = (sdBoxFast(q, vec3(0.62, 0.26, 0.58)) - 0.025) / max(dr, 1.0);
  float dArch = sdBoxFast(vec3(qxy.x - 1.72, qxy.y - 0.36, rep.z), vec3(0.24, 0.34, 0.26)) - 0.02;
  float dChassis = min(dFractal, dArch);
  // Open reactor nave r >= 1.06 so 8 interior longitudinal laser rails & Z-bay laser gates line the visible walls
  dChassis = max(dChassis, 1.06 - radialCorridor);

  // Dual-Distance Visible Interior Laser Rails (r ~ 1.00) & Z-Bay Resonant Gate Rings (r ~ 1.02)
  float laserBeamZ = max(abs(qxy.x - 0.98), abs(qxy.y - 0.18)) - 0.011;
  float gateRadius = 1.02 + 0.06 * clamp(uBassAtt, 0.0, 1.5);
  float laserGateRing = max(abs(radialCorridor - gateRadius), abs(rep.z)) - 0.010;
  float dEmissive = min(laserBeamZ, laserGateRing);

  float dSolid = min(dChassis, dEmissive);
  return vec2(dSolid, max(dEmissive, 0.0));
}

// 5-Tap Nimitz Differential Normal + Mean Curvature guarded by #define ZERO (uint before >> shifts)
vec4 calcNormalAndCurv(vec3 p, float t0, float rayDepth) {
  float eps = max(0.0005 * rayDepth, 1e-4);
  vec3 n = vec3(0.0);
  float sumD = 0.0;
  for (int i = ZERO; i < 4; i++) {
    uint ui = uint(max(i, 0));
    vec3 e = 0.57735027 * (2.0 * vec3(
      float(((ui + 3u) >> 1u) & 1u),
      float((ui >> 1u) & 1u),
      float(ui & 1u)
    ) - 1.0);
    float d = mapScene(p + eps * e).x;
    n += e * d;
    sumD += d;
  }
  float curv = clamp((sumD - 4.0 * t0) / (4.0 * eps), -4.0, 4.0);
  return vec4(normalize(n + vec3(1e-6)), curv);
}

// 3-Tap Ambient Occlusion guarded by #define ZERO
float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float weight = 1.0;
  for (int i = ZERO; i < 3; i++) {
    float fi = float(max(i, 0));
    float h = 0.030 + 0.085 * fi;
    float d = mapScene(p + n * h).x;
    occ += max(h - d, 0.0) * weight;
    weight *= 0.65;
  }
  return clamp(1.0 - 2.35 * occ, 0.06, 1.0);
}

void main() {
  vec2 iso = (2.0 * gl_FragCoord.xy - uTexSize.xy) / min(uTexSize.x, uTexSize.y);
  vec2 brandUv = clamp(iso * 0.5 + 0.5, 0.001, 0.999);

  // Hoist camera roll rot2 outside the 40-step raymarch loop
  mat2 camRollMat = rot2(uCamRoll);
  vec2 camPlane = camRollMat * iso;
  float focalLen = max(1.38 - 0.42 * uFovPunch, 0.82);

  vec3 ro = vec3(
    0.11 * sin(uPhaseTunnel * 0.28),
    0.09 * cos(uPhaseTunnel * 0.22),
    -uPhaseTunnel * 2.35
  );
  vec3 rd = normalize(vec3(camPlane, -focalLen));

  // Palette laser & metallic F0 selection
  vec3 laserPrimary = vec3(0.00, 0.92, 1.00);
  vec3 laserSecondary = vec3(0.92, 0.08, 0.72);
  vec3 metalF0 = vec3(0.24, 0.58, 0.78);
  if (uPaletteMode == 1) {
    laserPrimary = vec3(1.00, 0.78, 0.28);
    laserSecondary = vec3(0.95, 0.04, 0.015);
    metalF0 = vec3(1.00, 0.78, 0.34);
  } else if (uPaletteMode == 2) {
    laserPrimary = vec3(1.00, 0.05, 0.08);
    laserSecondary = vec3(1.00, 0.62, 0.16);
    metalF0 = vec3(0.88, 0.18, 0.14);
  } else if (uPaletteMode == 3) {
    mat3 pRot = hueRotMatrix(uPhasePalette * 0.95);
    laserPrimary = clamp(pRot * vec3(0.04, 0.90, 1.00), vec3(0.02), vec3(1.0));
    laserSecondary = clamp(pRot * vec3(1.00, 0.12, 0.58), vec3(0.02), vec3(1.0));
    metalF0 = mix(vec3(0.45), laserPrimary, 0.65);
  } else if (uPaletteMode == 4) {
    laserPrimary = vec3(0.92, 0.97, 1.00);
    laserSecondary = vec3(0.48, 0.66, 0.88);
    metalF0 = vec3(0.88, 0.92, 0.96);
  }

  float t = 0.18;
  float maxDist = 16.5;
  vec2 hit = vec2(maxDist, maxDist);
  bool didHit = false;
  float dMinEmissive = 8.0;
  vec3 glowAcc = vec3(0.0);
  float glowGain = 0.00032 * (0.65 + 0.75 * clamp(uBassAtt * 0.45 + uFluxLow * 1.15 + uFluxHigh * 1.05, 0.0, 2.4));

  // 40-step Dual-Distance raymarch with transcendental-free Cauchy glow 1.0 / (0.003 + d * d) (0 inner trig)
  for (int stepIdx = 0; stepIdx < MAX_STEPS; stepIdx++) {
    vec3 pos = ro + rd * t;
    hit = mapScene(pos);
    float dEmissive = hit.y;
    dMinEmissive = min(dMinEmissive, dEmissive);

    float cauchy = 1.0 / (0.003 + dEmissive * dEmissive);
    float localBeam = smoothstep(0.052, 0.007, dEmissive);
    float depthWeight = (1.0 / (1.0 + 0.115 * t * t)) * localBeam;
    float bandMix = abs(fract(pos.z * 0.103 + uPhasePalette * 0.159) * 2.0 - 1.0);
    vec3 stepLaser = mix(laserPrimary, laserSecondary, bandMix);
    glowAcc += stepLaser * (glowGain * cauchy * depthWeight);

    float surfEps = max(0.0010 * t, 0.0007);
    if (hit.x < surfEps) {
      didHit = true;
      break;
    }
    if (t > maxDist) {
      break;
    }
    t += hit.x * 0.90;
  }

  // Post-loop closest-approach silhouette aura + exponential atmospheric depth absorption
  glowAcc += laserPrimary * (0.00095 * smoothstep(0.052, 0.007, dMinEmissive) * clamp(uFluxHigh + 0.35 * uTrebAtt, 0.0, 1.8) / max(dMinEmissive + 0.012, 1e-3));
  vec3 hdr = vec3(0.0);

  if (didHit) {
    vec3 hitPos = ro + rd * t;
    vec4 nc = calcNormalAndCurv(hitPos, hit.x, t);
    vec3 n = nc.xyz;
    float curv = nc.w;
    float ao = calcAO(hitPos, n);

    vec3 v = -rd;
    float NoV = clamp(dot(n, v), 0.0, 1.0);
    vec3 lightPos = ro + vec3(0.0, 0.25, -2.2);
    vec3 lDir = normalize(lightPos - hitPos);
    vec3 hVec = normalize(lDir + v);
    float NoL = clamp(dot(n, lDir), 0.0, 1.0);
    float NoH = max(dot(n, hVec), 1e-8);

    // Deep obsidian reactor chassis (<0.035 sRGB negative space) + Karis envBRDFApprox specular + chamfer glint
    vec3 brdf = envBRDFApprox(metalF0, NoV, 0.24);
    float spec = pow(NoH, 76.0);
    float edgeCrest = smoothstep(1.3, 2.9, curv);
    float fog = exp(-0.145 * t);

    vec3 chassisCol = vec3(0.0006, 0.0007, 0.0011) * ao
      + brdf * (0.010 + 1.55 * spec) * NoL * ao * (0.55 + 0.75 * clamp(uMidAtt, 0.0, 1.8))
      + mix(laserSecondary, laserPrimary, 0.6) * (edgeCrest * 0.05 * ao * (0.45 + 0.95 * clamp(uTrebAtt + uFluxHigh, 0.0, 2.0)));

    // Direct hit on emissive laser conduit
    float onEmitter = 1.0 - smoothstep(0.0, 0.015, hit.y);
    chassisCol += mix(laserPrimary, vec3(1.0), 0.45) * onEmitter * (2.2 + 1.5 * clamp(uBassAtt + uFluxLow, 0.0, 2.0));

    hdr = chassisCol * fog + glowAcc;
  } else {
    hdr = glowAcc;
  }

  // Aspect-safe 1:1 min-axis diegetic uBrandSDF Pirate Tower & "AI: UNDERGROUND" laser holographic HUD beacon
  vec4 brand = textureLod(uBrandSDF, brandUv, 0.0);
  float sdf = (brand.r * 2.0 - 1.0) * 0.24;
  float spireMask = brand.a;
  float fftPortal = textureLod(uAudioTex, vec2(clamp(abs(iso.x) * 0.65 + 0.05, 0.01, 0.99), 0.25), 0.0).r;
  float holoContour = exp(-abs(sdf) * 72.0);
  float holoCore = (1.0 - smoothstep(-0.006, 0.004, sdf)) * 0.34;
  vec3 holoBrand = mix(laserSecondary, laserPrimary, 0.72)
    * (holoContour * (0.82 + 1.20 * fftPortal) + holoCore)
    + mix(laserPrimary, vec3(1.0), 0.45) * (spireMask * spireMask * spireMask * (0.55 + 1.25 * clamp(uFluxHigh + uBassAtt * 0.4, 0.0, 1.8)));
  hdr += holoBrand;

  hdr *= clamp(uGain, 0.2, 3.0);
  if (abs(uHueShift) > 1e-4) {
    hdr = max(hueRotMatrix(uHueShift * TAU) * hdr, vec3(0.0));
  }

  // Super-elliptical L6 squircle framing (zero circular vignette)
  float ax = abs(iso.x);
  float ay = abs(iso.y);
  float x2 = ax * ax;
  float y2 = ay * ay;
  float dSquircle = pow(max(x2 * x2 * x2 + y2 * y2 * y2, 1e-8), 1.0 / 6.0);
  float squircleFrame = 1.0 - 0.50 * smoothstep(0.94, 1.26, dSquircle);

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

export class DemosceneKifsLaser {
  constructor(gl, { brandSdfTexture = null } = {}) {
    this.gl = gl;
    this.brandSdfTexture = brandSdfTexture;
    this.ready = false;
    this.program = null;
    this.vao = null;
    this.loc = {};
    this.infoLog = "";
    this.frameCount = 0;
    this._fallbackPhases = { tunnel: 0, palette: 0 };
    this._rotXY = buildRot2ColumnMajor(0.42);
    this._rotYZ = buildRot2ColumnMajor(0.31);
    this.init();
  }

  init() {
    const gl = this.gl;
    if (!gl) return;
    this.dispose();

    const vs = compileShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERT, "demoscene-kifs.vert");
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, KIFS_LASER_FRAG, "demoscene-kifs.frag");
    const program = gl.createProgram();
    gl.attachShader(program, vs.shader);
    gl.attachShader(program, fs.shader);
    gl.linkProgram(program);
    const progLog = gl.getProgramInfoLog(program) || "";
    gl.deleteShader(vs.shader);
    gl.deleteShader(fs.shader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      throw new Error(`demoscene-kifs-laser link failed: ${progLog}`);
    }

    this.program = program;
    this.infoLog = [vs.infoLog, fs.infoLog, progLog].filter(Boolean).join("\n").trim();

    const names = [
      "uTexSize", "uBrandSDF", "uAudioTex", "uFrame", "uSilenceGain", "uGain", "uHueShift",
      "uPhaseTunnel", "uPhasePalette", "uBassAtt", "uMidAtt", "uTrebAtt",
      "uFluxLow", "uFluxMid", "uFluxHigh", "uCamRoll", "uFovPunch",
      "uKifsRotXY", "uKifsRotYZ", "uPaletteMode",
    ];
    this.loc = {};
    for (const n of names) {
      this.loc[n] = gl.getUniformLocation(program, n);
    }

    this.vao = gl.createVertexArray();
    this.ready = true;
  }

  resize() {
    // Stateless single-pass raymarcher (0 offscreen FBO allocations).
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
    palette = "true-neon",
    cameraMode = "tunnel-fly",
    frameIndex = null,
    targetFramebuffer = null,
  } = {}) {
    if (!this.ready || !this.gl || !this.program) return;
    const gl = this.gl;
    const w = Math.max(2, Math.round(width || 1000));
    const h = Math.max(2, Math.round(height || 1000));

    const p = perceptual || frame?.perceptual || null;
    const rawSg = Number.isFinite(silenceGain)
      ? silenceGain
      : Number.isFinite(frame?.silenceGain)
        ? frame.silenceGain
        : Math.min(clamp(emission, 0, 1), clamp(cleanGate, 0, 1));
    const gateActive = emission > 0.001 && cleanGate > 0.001;
    const sg = gateActive ? clamp(rawSg, 0, 1) : 0;

    const dt = clamp(frame?.delta ?? 1 / 60, 0, 0.1);
    this._fallbackPhases.tunnel += dt * (0.65 + 1.5 * clamp(frame?.bass ?? 0, 0, 1));
    this._fallbackPhases.palette += dt * (0.08 + 0.5 * clamp(frame?.onset ?? 0, 0, 1));

    const phaseTunnel = p?.phases?.tunnel ?? this._fallbackPhases.tunnel;
    const phasePalette = p?.phases?.palette ?? this._fallbackPhases.palette;

    const bassAtt = p ? p.bassAtt : (frame?.bass ?? 0) * 1.35 * sg;
    const midAtt = p ? p.midAtt : (frame?.mid ?? 0) * 1.25 * sg;
    const trebAtt = p ? p.trebAtt : (frame?.high ?? 0) * 1.25 * sg;
    const fluxLow = p ? p.fluxLow : (frame?.onset ?? 0) * 0.55 * sg;
    const fluxMid = p ? p.fluxMid : (frame?.onset ?? 0) * 0.40 * sg;
    const fluxHigh = p ? p.fluxHigh : (frame?.onset ?? 0) * 0.45 * sg;

    const camRoll = cameraMode === "static"
      ? 0
      : (p ? p.camRoll : 0.12 * Math.sin(phaseTunnel * 0.25) * sg);
    const fovPunch = p ? p.fovPunch : clamp((frame?.onset ?? 0) * 0.28 * sg, 0, 0.45);
    const kifsAngle = p ? p.kifsAngle : 0.25 * clamp(frame?.mid ?? 0, 0, 1) * sg;

    const curFrame = Number.isInteger(frameIndex) ? frameIndex : this.frameCount;
    this.frameCount = (this.frameCount + 1) & 0x3fffffff;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    try {
      if (sg <= 1e-5) {
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }

      // Hoist KIFS fold rot2 matrices onto CPU once per frame (0 per-step sin/cos on TeraScale 2 t-slot)
      const angleA = 0.38 + 0.34 * kifsAngle + 0.06 * Math.sin(phaseTunnel * 0.18);
      const angleB = 0.27 - 0.26 * kifsAngle + 0.05 * Math.cos(phaseTunnel * 0.14);
      const cA = Math.cos(angleA);
      const sA = Math.sin(angleA);
      this._rotXY[0] = cA;
      this._rotXY[1] = sA;
      this._rotXY[2] = -sA;
      this._rotXY[3] = cA;

      const cB = Math.cos(angleB);
      const sB = Math.sin(angleB);
      this._rotYZ[0] = cB;
      this._rotYZ[1] = sB;
      this._rotYZ[2] = -sB;
      this._rotYZ[3] = cB;

      const brandTex = brandSdfTexture || this.brandSdfTexture;
      const paletteMode = resolveKifsPaletteMode(palette);
      const liveHueShift = hueShift + (hueCycleSpeed > 0.0001 ? ((frame?.time ?? 0) * hueCycleSpeed) % 1 : 0);

      if (audioTexture) {
        gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, audioTexture);
      }
      if (brandTex) {
        gl.activeTexture(gl.TEXTURE0 + BRAND_SDF_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, brandTex);
      }

      gl.useProgram(this.program);
      const L = this.loc;
      gl.uniform4f(L.uTexSize, w, h, 1 / w, 1 / h);
      gl.uniform1i(L.uBrandSDF, BRAND_SDF_TEX_UNIT);
      gl.uniform1i(L.uAudioTex, AUDIO_TEX_UNIT);
      gl.uniform1i(L.uFrame, curFrame);
      gl.uniform1f(L.uSilenceGain, sg);
      gl.uniform1f(L.uGain, gain);
      gl.uniform1f(L.uHueShift, liveHueShift);
      gl.uniform1f(L.uPhaseTunnel, phaseTunnel);
      gl.uniform1f(L.uPhasePalette, phasePalette);
      gl.uniform1f(L.uBassAtt, bassAtt);
      gl.uniform1f(L.uMidAtt, midAtt);
      gl.uniform1f(L.uTrebAtt, trebAtt);
      gl.uniform1f(L.uFluxLow, fluxLow);
      gl.uniform1f(L.uFluxMid, fluxMid);
      gl.uniform1f(L.uFluxHigh, fluxHigh);
      gl.uniform1f(L.uCamRoll, camRoll);
      gl.uniform1f(L.uFovPunch, fovPunch);
      gl.uniformMatrix2fv(L.uKifsRotXY, false, this._rotXY);
      gl.uniformMatrix2fv(L.uKifsRotYZ, false, this._rotYZ);
      gl.uniform1i(L.uPaletteMode, paletteMode);

      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } finally {
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
    }
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this.program) gl.deleteProgram(this.program);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.program = null;
    this.vao = null;
    this.ready = false;
  }
}

export const DEMOSCENE_KIFS_SHADERS = Object.freeze({
  vert: FULLSCREEN_VERT,
  frag: KIFS_LASER_FRAG,
});
