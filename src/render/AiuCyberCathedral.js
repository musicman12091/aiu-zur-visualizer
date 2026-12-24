/**
 * ZUR v8.0 — Full-Square-Field (1:1) Hero Stage Scene C: `aiu-cyber-cathedral`
 * (AIU Subterranean Brutalist Megastructure Flythrough)
 *
 * Pure 3D architectural stage art (ZERO HUD/debug corner boxes, zero extra FBOs, zero fBm fog,
 * <= 23k vertices, <= 2.2k cymatic dust points):
 *   1. Endless 3D Perspective Flythrough: 28 seamless z-wrapping brutalist architectural bays filling
 *      100% of the 1:1 square frame right into all 4 corners ((-1,-1), (1,-1), (-1,1), (1,1)).
 *   2. Chamfered Obsidian / 24k-Gold Wireframe Archway Pillars: Solid hardware-depth-occluding brutalist
 *      obsidian (#040407) columns & chamfered vault ribs edged with razor-sharp fwidth() 24k gold (#D4AF37).
 *   3. 64 Live Vertical Gold FFT Spectrum Bars (`CATHEDRAL_FFT_BAR_COUNT = 64`): 32 etched directly up
 *      the left wall pillars + 32 etched directly up the right wall pillars, driven live from TEXTURE3.
 *   4. Full-Width Chladni Cymatic Standing-Wave Floor & Ceiling Lattice: Real 2D Chladni nodal standing
 *      waves shimmering across the full width of both floor and ceiling into all 4 corners.
 *   5. Crimson (#E1061D) & Electric Cyan (#00F0FF) Diagonal Laser Scan-Beams crisscrossing the nave.
 *   6. Glowing 3D Neon Vector "AIU" Archway Sign Every 6th Gate (`(firstBayIndex + b) % 6 === 0`),
 *      advancing seamlessly without modulo wrap pops.
 *   7. Strict True Silence Gate (0 audio => maxRGB === 0) and mandatory finally-block GL state cleanup.
 */
import { AUDIO_TEX_UNIT } from "./VelocityMedia.js";

export const CYBER_CATHEDRAL_SCENE_ID = "aiu-cyber-cathedral";
export const CATHEDRAL_BAY_COUNT = 28;
export const CATHEDRAL_BAY_SPACING = 1.32;
export const CATHEDRAL_FFT_BAR_COUNT = 64; // 32 left wall pillars + 32 right wall pillars
export const CATHEDRAL_SIGN_INTERVAL = 6;  // Glowing 3D neon vector "AIU" archway sign every 6th gate
export const CATHEDRAL_DUST_COUNT = 2200;

export const CATHEDRAL_PALETTE_MODES = Object.freeze({
  "true-neon": 0,      // High-Voltage Cyan #00F0FF / Orchid #A838FF / Crimson Laser
  "aloboi-electric": 0,
  "golden-cortex": 1,  // Signature AIU Brutalist 24k Gold #D4AF37 / #FFF0B8 + Crimson/Cyan Lasers
  "aiu-kintsugi": 1,
  "crimson-pulse": 2,  // Blood-Crimson #E1061D Primary + 24k Gold Accents
  "full-spectrum": 3,  // Prismatic Cyber Megastructure
  "white-static": 4,   // Monochrome Platinum / Ice-Cyan Brutalism
});

export function resolveCathedralPaletteMode(palette = "golden-cortex") {
  if (typeof palette === "number" && Number.isInteger(palette) && palette >= 0 && palette <= 4) return palette;
  return CATHEDRAL_PALETTE_MODES[palette] ?? 1;
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** True when world bay index `worldBayIndex` carries the 3D neon vector "AIU" archway sign (every 6th gate). */
export function isAiuSignGate(worldBayIndex) {
  return (((Math.floor(worldBayIndex) % CATHEDRAL_SIGN_INTERVAL) + CATHEDRAL_SIGN_INTERVAL) % CATHEDRAL_SIGN_INTERVAL) === 0;
}

/** Real 2D Chladni cymatic standing-wave amplitude cos(n*pi*u)*cos(m*pi*v) - cos(m*pi*u)*cos(n*pi*v). */
export function chladniStandingWaveJS(u, v, n = 3, m = 5) {
  return Math.cos(n * Math.PI * u) * Math.cos(m * Math.PI * v)
    - Math.cos(m * Math.PI * u) * Math.cos(n * Math.PI * v);
}

/** Deterministic JS mirror of brutalist obsidian wall shading + True Silence Gate. */
export function sampleCathedralObsidianJS({ bevel = 0.6, bass = 0.8, emission = 1, cleanGate = 1 } = {}) {
  const gate = emission > 0.001 && cleanGate > 0.001 ? clamp01(emission) * clamp01(cleanGate) : 0;
  if (gate <= 0) return [0, 0, 0];
  const lift = clamp01(bevel) * (0.35 + 0.65 * clamp01(bass));
  return [
    Math.min(0.09, (0.015686 + 0.036 * lift) * gate),
    Math.min(0.09, (0.015686 + 0.026 * lift) * gate),
    Math.min(0.09, (0.027451 + 0.032 * lift) * gate),
  ];
}

// Double-stroke architectural neon vector segments for "A", "I", "U" in [0,1]x[0,1]
const AIU_NEON_GLYPHS = Object.freeze({
  A: [
    [0.04, 0.0, 0.46, 1.0], [0.54, 1.0, 0.96, 0.0], [0.46, 1.0, 0.54, 1.0],
    [0.14, 0.0, 0.50, 0.84], [0.50, 0.84, 0.86, 0.0],
    [0.24, 0.34, 0.76, 0.34], [0.28, 0.42, 0.72, 0.42],
  ],
  I: [
    [0.18, 1.0, 0.82, 1.0], [0.18, 0.0, 0.82, 0.0],
    [0.44, 0.0, 0.44, 1.0], [0.56, 0.0, 0.56, 1.0],
  ],
  U: [
    [0.06, 1.0, 0.06, 0.24], [0.06, 0.24, 0.28, 0.0], [0.28, 0.0, 0.72, 0.0],
    [0.72, 0.0, 0.94, 0.24], [0.94, 0.24, 0.94, 1.0],
    [0.18, 1.0, 0.18, 0.28], [0.18, 0.28, 0.34, 0.10], [0.34, 0.10, 0.66, 0.10],
    [0.66, 0.10, 0.82, 0.28], [0.82, 0.28, 0.82, 1.0],
  ],
});

/**
 * Builds static GPU geometry for all 28 z-wrapping architectural bays:
 *   - solidData: Pass 1 solid chamfered brutalist obsidian pillar & vault facets (6 floats/vert: x, y, relZ, baySlot, bevel, faceTag)
 *   - ribbonData: Pass 2 vector wireframes, 64 etched vertical wall FFT bars, Chladni floor/ceiling lattice,
 *                 diagonal crimson/cyan laser scan-beams, and every-6th-gate 3D neon vector "AIU" signs.
 *   - dustData: Pass 3 crisp cymatic cathedral dust sparks.
 */
export function buildCathedralGeometry() {
  const W_OUT = 2.68;
  const H_OUT = 2.68;
  const W_IN = 1.44;
  const H_IN = 1.46;
  const CHAMF = 0.48; // 45-deg brutalist archway haunch chamfer

  // Octagonal chamfered inner archway opening vertices (CCW)
  const archOct = [
    [-W_IN + CHAMF, -H_IN],
    [W_IN - CHAMF, -H_IN],
    [W_IN, -H_IN + CHAMF],
    [W_IN, H_IN - CHAMF],
    [W_IN - CHAMF, H_IN],
    [-W_IN + CHAMF, H_IN],
    [-W_IN, H_IN - CHAMF],
    [-W_IN, -H_IN + CHAMF],
  ];
  const outerOct = [
    [-W_OUT, -H_OUT],
    [W_OUT, -H_OUT],
    [W_OUT, -H_OUT],
    [W_OUT, H_OUT],
    [W_OUT, H_OUT],
    [-W_OUT, H_OUT],
    [-W_OUT, H_OUT],
    [-W_OUT, -H_OUT],
  ];

  // ---- Pass 1: Solid Chamfered Brutalist Obsidian Archway Facets & Vault Shell ----
  const solidTris = [];
  const pushSolidQuad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, baySlot, bevel) => {
    solidTris.push(
      ax, ay, az, baySlot, bevel, 1,
      bx, by, bz, baySlot, bevel, 1,
      cx, cy, cz, baySlot, bevel * 0.7, 1,
      ax, ay, az, baySlot, bevel, 1,
      cx, cy, cz, baySlot, bevel * 0.7, 1,
      dx, dy, dz, baySlot, bevel * 0.7, 1,
    );
  };

  const pillarDepth = 0.34;
  for (let b = 0; b < CATHEDRAL_BAY_COUNT; b += 1) {
    // Front archway diaphragm ring (8 chamfered quads framing the full outer square [-W_OUT, +W_OUT]^2)
    const outerRing = [
      [-W_OUT, -H_OUT],
      [W_OUT, -H_OUT],
      [W_OUT, -H_IN + CHAMF],
      [W_OUT, H_IN - CHAMF],
      [W_OUT, H_OUT],
      [-W_OUT, H_OUT],
      [-W_OUT, H_IN - CHAMF],
      [-W_OUT, -H_IN + CHAMF],
    ];
    for (let k = 0; k < 8; k += 1) {
      const kNext = (k + 1) % 8;
      const inA = archOct[k];
      const inB = archOct[kNext];
      const outA = outerRing[k];
      const outB = outerRing[kNext];
      const bevel = (k === 1 || k === 3 || k === 5 || k === 7) ? 0.95 : 0.48;
      pushSolidQuad(
        inA[0], inA[1], 0,
        inB[0], inB[1], 0,
        outB[0], outB[1], 0,
        outA[0], outA[1], 0,
        b, bevel,
      );
      // Deep 3D chamfered archway soffit / pillar thickness (0 -> +pillarDepth)
      pushSolidQuad(
        inA[0], inA[1], 0,
        inB[0], inB[1], 0,
        inB[0], inB[1], pillarDepth,
        inA[0], inA[1], pillarDepth,
        b, bevel * 1.15,
      );
    }
    void outerOct;
  }
  const solidData = new Float32Array(solidTris);

  // ---- Pass 2: Crisp 3D Vector-Ribbon Segments ----
  // Segment tuple: [x0, y0, relZ0, x1, y1, relZ1, halfWidthPx, kind, baySlot, paramA, paramB]
  // Kinds:
  //   0 = Chamfered 24k-gold archway pillar wireframes & longitudinal vault corner beams
  //   1 = 64 live vertical gold FFT spectrum bars etched up Left & Right wall pillars (32 L + 32 R)
  //   2 = Full-width Chladni cymatic standing-wave floor & ceiling lattice
  //   3 = Crimson / Cyan diagonal laser scan-beams
  //   4 = Glowing 3D neon vector "AIU" archway sign every 6th gate
  const segments = [];
  const pushSeg = (x0, y0, z0, x1, y1, z1, hw, kind, baySlot, paramA = 0, paramB = 0) => {
    segments.push([x0, y0, z0, x1, y1, z1, hw, kind, baySlot, paramA, paramB]);
  };

  for (let b = 0; b < CATHEDRAL_BAY_COUNT; b += 1) {
    // A. Chamfered archway wireframe (front & back soffit faces + soffit cross-edges + longitudinal beams to next bay)
    for (let k = 0; k < 8; k += 1) {
      const a = archOct[k];
      const c = archOct[(k + 1) % 8];
      // Front chamfered gold rim
      pushSeg(a[0], a[1], 0, c[0], c[1], 0, 2.05, 0, b, k / 8, 0);
      // Back soffit gold rim
      pushSeg(a[0], a[1], pillarDepth, c[0], c[1], pillarDepth, 1.35, 0, b, k / 8, 1);
      // 3D chamfered soffit corner strut
      pushSeg(a[0], a[1], 0, a[0], a[1], pillarDepth, 1.55, 0, b, k / 8, 1);
      // Longitudinal vault stringer beam spanning across the bay gap into all 4 corners
      pushSeg(a[0], a[1], pillarDepth, a[0], a[1], CATHEDRAL_BAY_SPACING, 1.25, 0, b, k / 8, 2);
    }

    // Recessed brutalist pillar flutes on Left & Right wall faces
    for (const side of [-1, 1]) {
      const wx = side * (W_IN + 0.22);
      pushSeg(wx, -H_IN + 0.18, -0.01, wx, H_IN - 0.18, -0.01, 1.35, 0, b, side > 0 ? 0.75 : 0.25, 3);
      pushSeg(side * W_IN, H_IN - CHAMF, 0, side * (W_IN + 0.55), H_IN + 0.35, 0, 1.25, 0, b, 0.5, 3);
      pushSeg(side * W_IN, -H_IN + CHAMF, 0, side * (W_IN + 0.55), -H_IN - 0.35, 0, 1.25, 0, b, 0.5, 3);
    }

    // B. 64 Live Vertical Gold FFT Spectrum Bars etched directly up Left & Right wall pillars!
    // Across bays 0..15 (16 bays * 2 channels/wall * 2 walls = 64 distinct live vertical FFT bars)
    if (b < 16) {
      for (let sideIdx = 0; sideIdx < 2; sideIdx += 1) {
        const sideSign = sideIdx === 0 ? -1 : 1;
        for (let subCol = 0; subCol < 2; subCol += 1) {
          const barIndex = b * 4 + sideIdx * 2 + subCol; // 0..63 (exact 64 FFT bars)
          const binU = (0.5 + (b * 2 + subCol)) / 32.0;  // Low bass in foreground bays -> high harmonics deeper down nave
          const zOff = 0.48 + subCol * 0.44;
          const wallX = sideSign * (W_IN - 0.015);
          const yBase = -H_IN + CHAMF * 0.52;
          const yMax = H_IN - CHAMF * 0.52;
          // Etched dark-gold vertical guide slot on the wall pillar
          pushSeg(wallX, yBase, zOff, wallX, yMax, zOff, 1.05, 1, b, binU, 0.0);
          // Live FFT vertical gold spectrum bar (top endpoint y1 scaled dynamically by TEXTURE3 in vertex shader)
          pushSeg(wallX, yBase, zOff, wallX, yMax, zOff, 2.85, 1, b, binU, 1.0 + barIndex * 0.001);
        }
      }
    }

    // C. Full-Width Chladni Cymatic Standing-Wave Floor (y = -H_IN) & Ceiling (y = +H_IN) Lattice
    const latticeCols = 14;
    const xSpan = W_OUT * 0.92;
    for (const ySign of [-1, 1]) {
      const yPlane = ySign * H_IN;
      for (let c = 0; c <= latticeCols; c += 1) {
        const u0 = c / latticeCols;
        const x0 = -xSpan + u0 * (xSpan * 2);
        // Longitudinal cymatic filament across bay
        pushSeg(x0, yPlane, 0, x0, yPlane, CATHEDRAL_BAY_SPACING, 1.15, 2, b, u0, ySign > 0 ? 1.0 : 0.0);
        if (c < latticeCols) {
          const u1 = (c + 1) / latticeCols;
          const x1 = -xSpan + u1 * (xSpan * 2);
          // Mid-bay transverse Chladni standing-wave rib
          const zMid = CATHEDRAL_BAY_SPACING * 0.5;
          pushSeg(x0, yPlane, zMid, x1, yPlane, zMid, 1.15, 2, b, (u0 + u1) * 0.5, ySign > 0 ? 1.5 : 0.5);
        }
      }
    }

    // D. Crimson / Cyan Diagonal Laser Scan-Beams
    const laserSide = (b % 2 === 0) ? -1 : 1;
    const colorFlag = (b % 2 === 0) ? 0.0 : 1.0; // 0 = Blood-Crimson #E1061D, 1 = High-Voltage Cyan #00F0FF
    pushSeg(
      laserSide * (W_IN - 0.06), H_IN - CHAMF - 0.08, 0.22,
      -laserSide * (W_IN - 0.12), -H_IN + 0.05, CATHEDRAL_BAY_SPACING * 0.92,
      1.65, 3, b, colorFlag, b / CATHEDRAL_BAY_COUNT,
    );

    // E. Glowing 3D Neon Vector "AIU" Archway Sign (rendered on every 6th gate via (u_firstBayMod6 + b) % 6 == 0)
    const signLetters = ["A", "I", "U"];
    const lw = 0.28;
    const lh = 0.36;
    const lGap = 0.10;
    const signTotalW = signLetters.length * lw + (signLetters.length - 1) * lGap;
    const signStartX = -signTotalW * 0.5;
    const signY = 0.66;
    const signZ = 0.16;

    // Chamfered archway suspension frame + mounting struts into upper vault lintel
    const sfw = signTotalW * 0.5 + 0.10;
    const sfTop = signY + lh + 0.07;
    const sfBot = signY - 0.07;
    pushSeg(-sfw, sfTop, signZ, sfw, sfTop, signZ, 1.55, 4, b, 0.0, 0.0);
    pushSeg(-sfw, sfBot, signZ, sfw, sfBot, signZ, 1.55, 4, b, 0.5, 0.0);
    pushSeg(-sfw, sfBot, signZ, -sfw, sfTop, signZ, 1.55, 4, b, 0.2, 0.0);
    pushSeg(sfw, sfBot, signZ, sfw, sfTop, signZ, 1.55, 4, b, 0.8, 0.0);
    pushSeg(-sfw * 0.7, sfTop, signZ, -sfw * 0.85, H_IN, signZ, 1.35, 4, b, 0.1, 0.0);
    pushSeg(sfw * 0.7, sfTop, signZ, sfw * 0.85, H_IN, signZ, 1.35, 4, b, 0.9, 0.0);

    for (let li = 0; li < signLetters.length; li += 1) {
      const strokes = AIU_NEON_GLYPHS[signLetters[li]];
      const ox = signStartX + li * (lw + lGap);
      for (const [x0, y0, x1, y1] of strokes) {
        pushSeg(
          ox + x0 * lw, signY + y0 * lh, signZ,
          ox + x1 * lw, signY + y1 * lh, signZ,
          2.55, 4, b, li / 2.0, 1.0,
        );
      }
    }
  }

  // Pack 6 vertices per segment (13 floats -> let's pack cleanly into 12 floats:
  // a_p0 (vec3), a_p1 (vec3), a_meta (vec4: side, endSel, halfWidthPx, kind), a_param (vec3 -> baySlot, paramA, paramB) -> 13 floats = 52 bytes)
  const floatsPerVert = 13;
  const ribbonData = new Float32Array(segments.length * 6 * floatsPerVert);
  const quadCorners = [
    [-1, 0], [1, 0], [-1, 1],
    [-1, 1], [1, 0], [1, 1],
  ];
  let ptr = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const [x0, y0, z0, x1, y1, z1, hw, kind, baySlot, pA, pB] = segments[i];
    for (let c = 0; c < 6; c += 1) {
      const [side, endSel] = quadCorners[c];
      ribbonData[ptr] = x0;
      ribbonData[ptr + 1] = y0;
      ribbonData[ptr + 2] = z0;
      ribbonData[ptr + 3] = x1;
      ribbonData[ptr + 4] = y1;
      ribbonData[ptr + 5] = z1;
      ribbonData[ptr + 6] = side;
      ribbonData[ptr + 7] = endSel;
      ribbonData[ptr + 8] = hw;
      ribbonData[ptr + 9] = kind;
      ribbonData[ptr + 10] = baySlot;
      ribbonData[ptr + 11] = pA;
      ribbonData[ptr + 12] = pB;
      ptr += floatsPerVert;
    }
  }

  // ---- Pass 3: Cymatic Cathedral Dust Sparks ----
  const dustData = new Float32Array(CATHEDRAL_DUST_COUNT * 4);
  let seed = 0x93c467e3;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const totalTunnelZ = CATHEDRAL_BAY_COUNT * CATHEDRAL_BAY_SPACING;
  for (let i = 0; i < CATHEDRAL_DUST_COUNT; i += 1) {
    const base = i * 4;
    dustData[base] = (rand() * 2 - 1) * 1.65;
    dustData[base + 1] = (rand() * 2 - 1) * 1.55;
    dustData[base + 2] = rand() * totalTunnelZ;
    dustData[base + 3] = rand();
  }

  return {
    solidData,
    solidVertexCount: solidTris.length / 6,
    ribbonData,
    ribbonVertexCount: segments.length * 6,
    segmentCount: segments.length,
    fftBarCount: CATHEDRAL_FFT_BAR_COUNT,
    dustData,
    dustCount: CATHEDRAL_DUST_COUNT,
  };
}

const CATHEDRAL_CAMERA_GLSL = `
uniform float u_aspect;
uniform float u_fracScroll;
uniform float u_camYaw;
uniform float u_camPitch;
uniform float u_camRoll;
uniform float u_cameraZoom;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;

const float BAY_SPACING = 1.32;
const float Z_NEAR_BASE = 0.24;

vec4 projectCathedral3D(vec3 worldPos, float zBias, out float outSafeZ) {
  float cy = cos(u_camYaw);
  float sy = sin(u_camYaw);
  vec3 p1 = vec3(worldPos.x * cy + worldPos.z * sy, worldPos.y, -worldPos.x * sy + worldPos.z * cy);

  float cp = cos(u_camPitch);
  float sp = sin(u_camPitch);
  vec3 p2 = vec3(p1.x, p1.y * cp - p1.z * sp, p1.y * sp + p1.z * cp);

  float cr = cos(u_camRoll);
  float sr = sin(u_camRoll);
  vec3 p3 = vec3(p2.x * cr - p2.y * sr, p2.x * sr + p2.y * cr, p2.z);

  float safeZ = max(p3.z + zBias, 0.18);
  outSafeZ = safeZ;
  float tanHalfFov = 0.6494 / max(u_cameraZoom, 0.55); // ~66-deg wide brutalist architectural FOV
  vec2 clipXY = p3.xy / (safeZ * tanHalfFov);
  vec2 ndc = u_aspect >= 1.0 ? vec2(clipXY.x / u_aspect, clipXY.y) : vec2(clipXY.x, clipXY.y * u_aspect);
  ndc += vec2(u_viewportXOffset, u_viewportYOffset);
  float nearP = 0.16;
  float farP = 42.0;
  float clipZ = ((farP + nearP) * safeZ - 2.0 * farP * nearP) / (farP - nearP);
  return vec4(ndc * safeZ, clipZ, safeZ);
}
`;

const CATHEDRAL_COLOR_GLSL = `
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

void cathedralPaletteColors(int mode, out vec3 hotGold, out vec3 mainGold, out vec3 laserCrimson, out vec3 laserCyan) {
  hotGold = vec3(1.0, 0.945, 0.76);           // #FFF1C2 blazing white-gold
  mainGold = vec3(0.8314, 0.6863, 0.2157);    // #D4AF37 24k gold
  laserCrimson = vec3(0.8824, 0.0235, 0.1137); // #E1061D blood crimson
  laserCyan = vec3(0.0, 0.9412, 1.0);         // #00F0FF electric cyan
  if (mode == 0) {
    hotGold = vec3(0.92, 0.99, 1.0);
    mainGold = vec3(0.0, 0.9412, 1.0);        // High-voltage cyan pillars
    laserCrimson = vec3(0.6588, 0.2196, 1.0); // Electric orchid
    laserCyan = vec3(1.0, 0.12, 0.48);
  } else if (mode == 2) {
    hotGold = vec3(1.0, 0.92, 0.78);
    mainGold = vec3(0.8824, 0.0235, 0.1137);
    laserCrimson = vec3(0.8314, 0.6863, 0.2157);
    laserCyan = vec3(0.0, 0.9412, 1.0);
  } else if (mode == 3) {
    hotGold = vec3(1.0, 0.98, 0.90);
    mainGold = vec3(0.0, 0.9412, 1.0);
    laserCrimson = vec3(0.95, 0.14, 0.55);
    laserCyan = vec3(0.8314, 0.6863, 0.2157);
  } else if (mode == 4) {
    hotGold = vec3(1.0, 1.0, 1.0);
    mainGold = vec3(0.80, 0.90, 1.0);
    laserCrimson = vec3(0.45, 0.72, 0.96);
    laserCyan = vec3(0.92, 0.97, 1.0);
  }
}
`;

const SOLID_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_meta; // x = baySlot, y = bevel, z = faceTag

${CATHEDRAL_CAMERA_GLSL}

out float v_bevel;
out float v_depthNorm;

void main() {
  float bayZ = (a_meta.x - u_fracScroll) * BAY_SPACING + Z_NEAR_BASE + a_pos.z;
  vec3 wp = vec3(a_pos.x, a_pos.y, bayZ);
  float safeZ = 1.0;
  gl_Position = projectCathedral3D(wp, 0.0, safeZ);
  v_bevel = a_meta.y;
  v_depthNorm = clamp(safeZ / 36.0, 0.0, 1.0);
}
`;

const SOLID_FRAG = `#version 300 es
precision highp float;

uniform float u_bass;
uniform float u_onset;
uniform float u_gate;
uniform int u_paletteMode;

in float v_bevel;
in float v_depthNorm;
out vec4 fragColor;

void main() {
  // Subtle chamfered brutalist obsidian (#040407) facet shading, strictly 0.0 on silence
  float depthAtten = 1.0 - 0.72 * v_depthNorm;
  float lift = clamp(v_bevel, 0.0, 1.2) * (0.30 + 0.55 * u_bass + 0.35 * u_onset) * depthAtten;
  vec3 tint = (u_paletteMode == 0 || u_paletteMode == 3)
    ? vec3(0.018, 0.028, 0.044)
    : vec3(0.034, 0.024, 0.016);
  vec3 obsidian = min(vec3(0.09), (vec3(0.015686, 0.015686, 0.027451) * depthAtten + tint * lift)) * u_gate;
  fragColor = vec4(obsidian, 1.0);
}
`;

const RIBBON_VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in vec3 a_p0;
layout(location = 1) in vec3 a_p1;
layout(location = 2) in vec4 a_meta;  // x = side, y = endSel, z = halfWidthPx, w = kind
layout(location = 3) in vec3 a_param; // x = baySlot, y = paramA, z = paramB

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_onset;
uniform int u_firstBayIndex;
uniform int u_firstBayMod6;
uniform sampler2D u_audioTex;

${CATHEDRAL_CAMERA_GLSL}

out float v_across;
out float v_kind;
out float v_paramA;
out float v_paramB;
out float v_energy;
out float v_depthNorm;

float evalChladni(float xWorld, float zAbs) {
  float nMode = 2.0 + floor(mod(u_time * 0.22, 3.0));
  float mMode = 4.0 + floor(mod(u_time * 0.17 + 1.0, 3.0));
  float u = xWorld * 0.42;
  float v = zAbs * 0.24;
  return cos(nMode * 3.14159265 * u) * cos(mMode * 3.14159265 * v)
    - cos(mMode * 3.14159265 * u) * cos(nMode * 3.14159265 * v);
}

void main() {
  float side = a_meta.x;
  float endSel = a_meta.y;
  float halfWidthPx = a_meta.z;
  float kind = a_meta.w;
  float baySlot = a_param.x;
  float paramA = a_param.y;
  float paramB = a_param.z;

  int slotInt = int(floor(baySlot + 0.5));
  int gateMod = (u_firstBayMod6 + slotInt) % 6;

  // Every-6th-gate guard for glowing 3D neon vector "AIU" archway sign (kind == 4)
  bool culledSign = (kind > 3.5) && (gateMod != 0);

  float baseBayZ = (baySlot - u_fracScroll) * BAY_SPACING + Z_NEAR_BASE;
  float absBayBase = float(u_firstBayIndex + slotInt) * BAY_SPACING;

  vec3 w0 = vec3(a_p0.x, a_p0.y, baseBayZ + a_p0.z);
  vec3 w1 = vec3(a_p1.x, a_p1.y, baseBayZ + a_p1.z);
  float energy = 0.65;

  if (kind > 0.5 && kind < 1.5) {
    // 64 live vertical gold FFT spectrum bars etched directly up Left & Right wall pillars
    float fft = texture(u_audioTex, vec2(clamp(paramA * 0.86 + 0.015, 0.015, 0.96), 0.25)).r;
    if (paramB > 0.5) {
      float barFill = clamp(0.05 + pow(fft, 0.88) * (0.92 + 0.32 * u_bass + 0.25 * u_onset), 0.04, 1.0);
      w1.y = mix(a_p0.y, a_p1.y, barFill);
      energy = 0.72 + 0.85 * fft + 0.45 * u_onset;
    } else {
      energy = 0.24 + 0.25 * fft;
    }
  } else if (kind > 1.5 && kind < 2.5) {
    // Full-width Chladni cymatic standing-wave floor & ceiling lattice
    float ch0 = evalChladni(a_p0.x, absBayBase + a_p0.z);
    float ch1 = evalChladni(a_p1.x, absBayBase + a_p1.z);
    float ySign = paramB >= 0.75 ? -1.0 : 1.0; // displace slightly into the nave
    float dispScale = (0.045 + 0.095 * u_bass + 0.065 * u_mid);
    w0.y += ySign * ch0 * dispScale;
    w1.y += ySign * ch1 * dispScale;
    float nodal0 = 1.0 - smoothstep(0.0, 0.42, abs(ch0));
    float nodal1 = 1.0 - smoothstep(0.0, 0.42, abs(ch1));
    energy = 0.30 + 0.95 * mix(nodal0, nodal1, endSel) * (0.65 + 0.65 * u_bass + 0.55 * u_mid);
  } else if (kind > 2.5 && kind < 3.5) {
    // Crimson / Cyan diagonal laser scan-beams sweeping across the nave
    float sweep = 0.62 * sin(u_time * 1.55 + paramB * 18.85);
    w1.x = clamp(w1.x * 0.45 + sweep * 1.65, -1.40, 1.40);
    energy = 0.62 + 0.75 * u_onset + 0.55 * u_high;
  } else if (kind > 3.5) {
    // Glowing 3D neon vector "AIU" archway sign every 6th gate
    energy = 0.95 + 0.55 * u_onset + 0.35 * u_high;
  } else {
    float fftArch = texture(u_audioTex, vec2(clamp(paramA * 0.70 + 0.03, 0.02, 0.95), 0.25)).r;
    energy = 0.58 + 0.55 * fftArch + 0.42 * u_bass;
  }

  // Exact 3D near-plane segment clipping at z = 0.20 so straddling beams project cleanly into all 4 corners
  bool behindBoth = (w0.z < 0.20) && (w1.z < 0.20);
  if (!behindBoth && w0.z < 0.20) {
    float tClip0 = clamp((0.20 - w0.z) / max(w1.z - w0.z, 1e-4), 0.0, 1.0);
    w0 = mix(w0, w1, tClip0);
  } else if (!behindBoth && w1.z < 0.20) {
    float tClip1 = clamp((0.20 - w1.z) / max(w0.z - w1.z, 1e-4), 0.0, 1.0);
    w1 = mix(w1, w0, tClip1);
  }

  float sz0 = 1.0;
  float sz1 = 1.0;
  vec4 c0 = projectCathedral3D(w0, -0.012, sz0);
  vec4 c1 = projectCathedral3D(w1, -0.012, sz1);

  vec2 res = max(u_resolution, vec2(2.0));
  vec2 n0 = c0.xy / c0.w;
  vec2 n1 = c1.xy / c1.w;
  vec2 s0 = n0 * 0.5 * res;
  vec2 s1 = n1 * 0.5 * res;
  vec2 seg = s1 - s0;
  float segLen = length(seg);
  vec2 dir = segLen > 1e-3 ? (seg / segLen) : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);

  float safeZ = mix(sz0, sz1, endSel);
  float perspWidth = clamp(1.45 / max(safeZ * 0.35 + 0.45, 0.45), 0.48, 1.75);
  float hw = max(0.55, halfWidthPx * (kind > 0.5 && kind < 1.5 ? perspWidth * 1.15 : perspWidth));

  vec2 baseNdc = mix(n0, n1, endSel);
  float baseClipZ = mix(c0.z / c0.w, c1.z / c1.w, endSel);
  vec2 offsetNdc = (perp * (side * hw) + dir * ((endSel - 0.5) * 0.75)) * (2.0 / res);

  gl_Position = (culledSign || behindBoth)
    ? vec4(2.0, 2.0, 2.0, 1.0)
    : vec4((baseNdc + offsetNdc) * safeZ, baseClipZ * safeZ, safeZ);

  v_across = side;
  v_kind = kind;
  v_paramA = paramA;
  v_paramB = paramB;
  v_energy = energy;
  v_depthNorm = clamp(safeZ / 36.0, 0.0, 1.0);
}
`;

const RIBBON_FRAG = `#version 300 es
precision highp float;

uniform float u_time;
uniform float u_bass;
uniform float u_onset;
uniform float u_gain;
uniform float u_gate;
uniform float u_hueShift;
uniform float u_hueCycleSpeed;
uniform int u_paletteMode;

in float v_across;
in float v_kind;
in float v_paramA;
in float v_paramB;
in float v_energy;
in float v_depthNorm;
out vec4 fragColor;

${CATHEDRAL_COLOR_GLSL}

void main() {
  float d = abs(v_across);
  float fw = clamp(fwidth(d), 0.04, 0.40);
  float edgeAA = 1.0 - smoothstep(1.0 - fw, 1.0, d);
  float coreMask = 1.0 - smoothstep(0.0, 0.52, d);

  vec3 hotGold = vec3(0.0);
  vec3 mainGold = vec3(0.0);
  vec3 laserCrimson = vec3(0.0);
  vec3 laserCyan = vec3(0.0);
  cathedralPaletteColors(u_paletteMode, hotGold, mainGold, laserCrimson, laserCyan);

  float depthFog = 1.0 - 0.74 * pow(v_depthNorm, 1.15);
  vec3 col = vec3(0.0);
  float alpha = edgeAA;

  if (v_kind < 0.5) {
    // Chamfered 24k-gold archway pillars & longitudinal corner vault ribs
    col = mix(mainGold, hotGold, clamp(0.45 * coreMask + 0.30 * u_onset, 0.0, 1.0));
    alpha *= (v_paramB > 1.5 ? 0.72 : 0.94) * depthFog;
  } else if (v_kind < 1.5) {
    // 64 live vertical gold FFT spectrum bars etched directly up Left & Right wall pillars
    bool isLiveBar = v_paramB > 0.5;
    col = isLiveBar
      ? mix(mainGold, hotGold, clamp(0.55 * coreMask + 0.42 * v_energy, 0.0, 1.0)) * 1.18
      : mainGold * 0.34;
    alpha *= (isLiveBar ? 0.96 : 0.48) * depthFog;
  } else if (v_kind < 2.5) {
    // Full-width Chladni cymatic standing-wave floor & ceiling lattice
    vec3 cymaticTone = mix(mainGold * 0.72, laserCyan, clamp(v_energy * 0.42, 0.0, 0.75));
    col = mix(cymaticTone, hotGold, clamp(0.48 * coreMask * v_energy, 0.0, 1.0));
    alpha *= clamp(0.32 + 0.68 * v_energy, 0.0, 1.0) * depthFog;
  } else if (v_kind < 3.5) {
    // Crimson / Cyan diagonal laser scan-beams
    vec3 beamColor = v_paramA < 0.5 ? laserCrimson : laserCyan;
    col = mix(beamColor, vec3(1.0, 0.97, 0.95), 0.58 * coreMask);
    alpha *= (0.74 + 0.26 * u_onset) * depthFog;
  } else {
    // Glowing 3D neon vector "AIU" archway sign every 6th gate
    bool isGlyph = v_paramB > 0.5;
    vec3 signBase = isGlyph ? mix(mainGold, laserCrimson, 0.22) : laserCrimson;
    col = mix(signBase, hotGold, clamp(0.68 * coreMask + 0.28 * u_onset, 0.0, 1.0)) * (isGlyph ? 1.28 : 0.92);
    alpha *= (0.85 + 0.15 * coreMask) * (1.0 - 0.55 * v_depthNorm);
  }

  float liveTurns = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed - v_depthNorm * 0.28) + 0.045 * u_onset + 0.025 * u_bass
    : 0.0);
  if (abs(liveTurns) > 0.001) {
    col = hueRotateSat(col, liveTurns);
  }

  float rad = clamp((0.68 + 0.52 * v_energy) * (0.92 + 0.20 * u_gain), 0.0, 1.55) * u_gate;
  vec3 finalRgb = min(col * rad, vec3(1.0)) * alpha;
  fragColor = vec4(finalRgb, alpha * u_gate);
}
`;

const DUST_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;

layout(location = 0) in vec4 a_dust; // x, y, z, seed

uniform float u_time;
uniform float u_travelZ;
uniform float u_bass;
uniform float u_high;
uniform float u_onset;
uniform sampler2D u_audioTex;

${CATHEDRAL_CAMERA_GLSL}

out float v_dustEnergy;
out float v_dustSeed;

const float TUNNEL_LEN = 36.96; // 28 * 1.32

void main() {
  float s = a_dust.w;
  float wrappedZ = mod(a_dust.z - u_travelZ, TUNNEL_LEN);
  if (wrappedZ < 0.0) wrappedZ += TUNNEL_LEN;
  wrappedZ += 0.35;

  float fft = texture(u_audioTex, vec2(clamp(s * 0.88 + 0.02, 0.02, 0.98), 0.25)).r;
  vec3 wp = vec3(
    a_dust.x + 0.06 * sin(u_time * 0.9 + s * 25.0),
    a_dust.y + 0.06 * cos(u_time * 0.8 + s * 31.0),
    wrappedZ
  );
  float safeZ = 1.0;
  gl_Position = projectCathedral3D(wp, -0.02, safeZ);
  float depthFade = 1.0 - clamp(safeZ / TUNNEL_LEN, 0.0, 1.0);
  gl_PointSize = clamp((1.3 + 1.1 * fft) * (0.65 + 0.85 * depthFade), 1.1, 2.5);
  v_dustEnergy = (0.35 + 0.85 * fft + 0.45 * u_high + 0.45 * u_onset) * depthFade;
  v_dustSeed = s;
}
`;

const DUST_FRAG = `#version 300 es
precision highp float;

uniform float u_time;
uniform float u_bass;
uniform float u_onset;
uniform float u_gate;
uniform float u_hueShift;
uniform float u_hueCycleSpeed;
uniform int u_paletteMode;

in float v_dustEnergy;
in float v_dustSeed;
out vec4 fragColor;

${CATHEDRAL_COLOR_GLSL}

void main() {
  float r = length(gl_PointCoord - vec2(0.5));
  float pinpoint = 1.0 - smoothstep(0.10, 0.48, r);

  vec3 hotGold = vec3(0.0);
  vec3 mainGold = vec3(0.0);
  vec3 laserCrimson = vec3(0.0);
  vec3 laserCyan = vec3(0.0);
  cathedralPaletteColors(u_paletteMode, hotGold, mainGold, laserCrimson, laserCyan);

  vec3 col = v_dustSeed < 0.62 ? mix(mainGold, hotGold, 0.55) : (v_dustSeed < 0.82 ? laserCyan : laserCrimson);
  float liveTurns = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed) + 0.045 * u_onset + 0.025 * u_bass
    : 0.0);
  if (abs(liveTurns) > 0.001) {
    col = hueRotateSat(col, liveTurns);
  }

  float a = pinpoint * clamp(v_dustEnergy, 0.0, 1.2) * u_gate;
  fragColor = vec4(min(col * a, vec3(1.0)), a);
}
`;

function compileShader(gl, type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || `${label} compile failed`;
    gl.deleteShader(sh);
    throw new Error(info);
  }
  return sh;
}

function linkProgram(gl, vertSrc, fragSrc, label) {
  const prog = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc, `${label}.vert`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc, `${label}.frag`);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || `${label} link failed`;
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  return prog;
}

function camUniformLocations(gl, prog) {
  return {
    aspect: gl.getUniformLocation(prog, "u_aspect"),
    fracScroll: gl.getUniformLocation(prog, "u_fracScroll"),
    camYaw: gl.getUniformLocation(prog, "u_camYaw"),
    camPitch: gl.getUniformLocation(prog, "u_camPitch"),
    camRoll: gl.getUniformLocation(prog, "u_camRoll"),
    cameraZoom: gl.getUniformLocation(prog, "u_cameraZoom"),
    vx: gl.getUniformLocation(prog, "u_viewportXOffset"),
    vy: gl.getUniformLocation(prog, "u_viewportYOffset"),
  };
}

function bindCamUniforms(gl, loc, aspect, fracScroll, camYaw, camPitch, camRoll, cameraZoom, vx, vy) {
  gl.uniform1f(loc.aspect, aspect);
  gl.uniform1f(loc.fracScroll, fracScroll);
  gl.uniform1f(loc.camYaw, camYaw);
  gl.uniform1f(loc.camPitch, camPitch);
  gl.uniform1f(loc.camRoll, camRoll);
  gl.uniform1f(loc.cameraZoom, cameraZoom);
  gl.uniform1f(loc.vx, vx);
  gl.uniform1f(loc.vy, vy);
}

export class AiuCyberCathedral {
  constructor(gl) {
    this.id = CYBER_CATHEDRAL_SCENE_ID;
    this.gl = gl;
    this.ready = false;
    this.time = 0;
    this.travelZ = 0;
    this.geom = buildCathedralGeometry();
    this.init();
  }

  init() {
    const gl = this.gl;
    if (!gl) return;
    this.dispose();

    this.solidProg = linkProgram(gl, SOLID_VERT, SOLID_FRAG, "cathedral-solid");
    this.ribbonProg = linkProgram(gl, RIBBON_VERT, RIBBON_FRAG, "cathedral-ribbon");
    this.dustProg = linkProgram(gl, DUST_VERT, DUST_FRAG, "cathedral-dust");

    this.solidVao = gl.createVertexArray();
    this.solidVbo = gl.createBuffer();
    gl.bindVertexArray(this.solidVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.solidVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.geom.solidData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

    this.ribbonVao = gl.createVertexArray();
    this.ribbonVbo = gl.createBuffer();
    gl.bindVertexArray(this.ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.geom.ribbonData, gl.STATIC_DRAW);
    const rStride = 13 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, rStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, rStride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, rStride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, rStride, 40);

    this.dustVao = gl.createVertexArray();
    this.dustVbo = gl.createBuffer();
    gl.bindVertexArray(this.dustVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dustVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.geom.dustData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.solidLoc = {
      ...camUniformLocations(gl, this.solidProg),
      bass: gl.getUniformLocation(this.solidProg, "u_bass"),
      onset: gl.getUniformLocation(this.solidProg, "u_onset"),
      gate: gl.getUniformLocation(this.solidProg, "u_gate"),
      paletteMode: gl.getUniformLocation(this.solidProg, "u_paletteMode"),
    };
    this.ribbonLoc = {
      ...camUniformLocations(gl, this.ribbonProg),
      resolution: gl.getUniformLocation(this.ribbonProg, "u_resolution"),
      time: gl.getUniformLocation(this.ribbonProg, "u_time"),
      bass: gl.getUniformLocation(this.ribbonProg, "u_bass"),
      mid: gl.getUniformLocation(this.ribbonProg, "u_mid"),
      high: gl.getUniformLocation(this.ribbonProg, "u_high"),
      onset: gl.getUniformLocation(this.ribbonProg, "u_onset"),
      gain: gl.getUniformLocation(this.ribbonProg, "u_gain"),
      gate: gl.getUniformLocation(this.ribbonProg, "u_gate"),
      hueShift: gl.getUniformLocation(this.ribbonProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.ribbonProg, "u_hueCycleSpeed"),
      paletteMode: gl.getUniformLocation(this.ribbonProg, "u_paletteMode"),
      firstBayIndex: gl.getUniformLocation(this.ribbonProg, "u_firstBayIndex"),
      firstBayMod6: gl.getUniformLocation(this.ribbonProg, "u_firstBayMod6"),
      audioTex: gl.getUniformLocation(this.ribbonProg, "u_audioTex"),
    };
    this.dustLoc = {
      ...camUniformLocations(gl, this.dustProg),
      time: gl.getUniformLocation(this.dustProg, "u_time"),
      travelZ: gl.getUniformLocation(this.dustProg, "u_travelZ"),
      bass: gl.getUniformLocation(this.dustProg, "u_bass"),
      high: gl.getUniformLocation(this.dustProg, "u_high"),
      onset: gl.getUniformLocation(this.dustProg, "u_onset"),
      gate: gl.getUniformLocation(this.dustProg, "u_gate"),
      hueShift: gl.getUniformLocation(this.dustProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.dustProg, "u_hueCycleSpeed"),
      paletteMode: gl.getUniformLocation(this.dustProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.dustProg, "u_audioTex"),
    };
    this.ready = true;
  }

  resize() {
    // Uses targetFramebuffer hardware depth attachment directly; zero extra offscreen FBO allocation.
  }

  render({
    audioTexture = null,
    frame,
    width,
    height,
    viewportXOffset = 0,
    viewportYOffset = 0,
    emission = 1,
    cleanGate = 1,
    hueShift = 0,
    hueCycleSpeed = 0,
    gain = 1,
    palette = "golden-cortex",
    cameraMode = "tunnel-fly",
    cameraZoom = 1.0,
    targetFramebuffer = null,
  } = {}) {
    if (!this.ready || !this.gl) return;
    const gl = this.gl;
    const dt = Math.min(Math.max(frame?.delta ?? 0.016, 0), 0.05);
    const gate = emission > 0.001 && cleanGate > 0.001 ? clamp01(emission) * clamp01(cleanGate) : 0;
    const bass = clamp01(frame?.bass ?? 0);
    const mid = clamp01(frame?.mid ?? 0);
    const high = clamp01(frame?.high ?? 0);
    const onset = clamp01(frame?.onset ?? 0);

    this.time += dt * (0.35 + 0.65 * gate);
    const flySpeed = cameraMode === "static" ? 0.0 : (3.15 + 1.85 * bass + 1.45 * onset);
    this.travelZ = (this.travelZ + dt * flySpeed * gate) % (CATHEDRAL_BAY_SPACING * 6000);

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    try {
      if (gate <= 0.001) return;

      const aspect = width / Math.max(height, 1);
      const paletteMode = resolveCathedralPaletteMode(palette);
      const rawBayFloat = this.travelZ / CATHEDRAL_BAY_SPACING;
      const firstBayIndex = Math.floor(rawBayFloat);
      const fracScroll = rawBayFloat - firstBayIndex;
      const firstBayMod6 = ((firstBayIndex % CATHEDRAL_SIGN_INTERVAL) + CATHEDRAL_SIGN_INTERVAL) % CATHEDRAL_SIGN_INTERVAL;

      const staticCam = cameraMode === "static";
      const camYaw = staticCam ? 0.0 : 0.055 * Math.sin(this.time * 0.28);
      const camPitch = staticCam ? 0.0 : 0.042 * Math.cos(this.time * 0.23);
      const camRoll = staticCam ? 0.0 : (cameraMode === "beat-bank" ? 0.08 * Math.sin(this.time * 0.48) + 0.06 * onset : 0.03 * Math.sin(this.time * 0.19));

      if (audioTexture) {
        gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, audioTexture);
      }

      // Pass 1: Solid chamfered brutalist obsidian pillars & soffits writing hardware depth
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.useProgram(this.solidProg);
      bindCamUniforms(gl, this.solidLoc, aspect, fracScroll, camYaw, camPitch, camRoll, cameraZoom, viewportXOffset, viewportYOffset);
      gl.uniform1f(this.solidLoc.bass, bass);
      gl.uniform1f(this.solidLoc.onset, onset);
      gl.uniform1f(this.solidLoc.gate, gate);
      gl.uniform1i(this.solidLoc.paletteMode, paletteMode);
      gl.bindVertexArray(this.solidVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.geom.solidVertexCount);

      // Pass 2: 24k-gold chamfered wireframes, 64 wall FFT bars, Chladni floor/ceiling lattice, lasers & "AIU" signs
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1.0, -1.0);
      gl.depthMask(false);

      gl.useProgram(this.ribbonProg);
      bindCamUniforms(gl, this.ribbonLoc, aspect, fracScroll, camYaw, camPitch, camRoll, cameraZoom, viewportXOffset, viewportYOffset);
      gl.uniform2f(this.ribbonLoc.resolution, width, height);
      gl.uniform1f(this.ribbonLoc.time, this.time);
      gl.uniform1f(this.ribbonLoc.bass, bass);
      gl.uniform1f(this.ribbonLoc.mid, mid);
      gl.uniform1f(this.ribbonLoc.high, high);
      gl.uniform1f(this.ribbonLoc.onset, onset);
      gl.uniform1f(this.ribbonLoc.gain, gain);
      gl.uniform1f(this.ribbonLoc.gate, gate);
      gl.uniform1f(this.ribbonLoc.hueShift, hueShift);
      gl.uniform1f(this.ribbonLoc.hueCycleSpeed, hueCycleSpeed);
      gl.uniform1i(this.ribbonLoc.paletteMode, paletteMode);
      gl.uniform1i(this.ribbonLoc.firstBayIndex, firstBayIndex);
      gl.uniform1i(this.ribbonLoc.firstBayMod6, firstBayMod6);
      gl.uniform1i(this.ribbonLoc.audioTex, AUDIO_TEX_UNIT);
      gl.bindVertexArray(this.ribbonVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.geom.ribbonVertexCount);

      // Pass 3: Subtle cymatic cathedral dust sparks
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.dustProg);
      bindCamUniforms(gl, this.dustLoc, aspect, fracScroll, camYaw, camPitch, camRoll, cameraZoom, viewportXOffset, viewportYOffset);
      gl.uniform1f(this.dustLoc.time, this.time);
      gl.uniform1f(this.dustLoc.travelZ, this.travelZ);
      gl.uniform1f(this.dustLoc.bass, bass);
      gl.uniform1f(this.dustLoc.high, high);
      gl.uniform1f(this.dustLoc.onset, onset);
      gl.uniform1f(this.dustLoc.gate, gate);
      gl.uniform1f(this.dustLoc.hueShift, hueShift);
      gl.uniform1f(this.dustLoc.hueCycleSpeed, hueCycleSpeed);
      gl.uniform1i(this.dustLoc.paletteMode, paletteMode);
      gl.uniform1i(this.dustLoc.audioTex, AUDIO_TEX_UNIT);
      gl.bindVertexArray(this.dustVao);
      gl.drawArrays(gl.POINTS, 0, this.geom.dustCount);
    } finally {
      gl.depthMask(true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(0, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this.solidProg) gl.deleteProgram(this.solidProg);
    if (this.ribbonProg) gl.deleteProgram(this.ribbonProg);
    if (this.dustProg) gl.deleteProgram(this.dustProg);
    if (this.solidVao) gl.deleteVertexArray(this.solidVao);
    if (this.solidVbo) gl.deleteBuffer(this.solidVbo);
    if (this.ribbonVao) gl.deleteVertexArray(this.ribbonVao);
    if (this.ribbonVbo) gl.deleteBuffer(this.ribbonVbo);
    if (this.dustVao) gl.deleteVertexArray(this.dustVao);
    if (this.dustVbo) gl.deleteBuffer(this.dustVbo);
    this.solidProg = null;
    this.ribbonProg = null;
    this.dustProg = null;
    this.solidVao = null;
    this.solidVbo = null;
    this.ribbonVao = null;
    this.ribbonVbo = null;
    this.dustVao = null;
    this.dustVbo = null;
    this.ready = false;
  }
}
