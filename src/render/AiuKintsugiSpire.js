/**
 * ZUR v8.0 — Full-Square-Field (1:1) Hero Stage Scene A: `aiu-kintsugi-spire`
 * (AI: UNDERGROUND // Kintsugi Fault-Line & Pirate Broadcast Spire)
 *
 * Modular zero-FBO, zero-fBm-fog WebGL2 renderer (<= 16k ribbon verts, <= 2.4k pinpoint sparks):
 *   1. Pass 1 (Full-Square [-1,+1]^2 Background): Analytic 2-nearest Voronoi obsidian plates (#040406
 *      with bass-heaving facet tilt) split by razor-sharp fwidth() ~1.5px molten 24k gold
 *      (#FFF0B8 -> #D4AF37) and glowing blood-crimson (#E1061D) kintsugi lightning fissures + 4 primary
 *      corner fault arteries ripping outward to (-1,-1), (1,-1), (-1,1), (1,1) on kick/bass hits.
 *   2. Pass 2 (3D Vector-Ribbon Centerpiece + Oscilloscope Carrier Waves): High-precision 3D steel-truss
 *      pirate radio broadcast tower (4 tapered lattice legs, 10 girder/X-brace tiers, 4 corner guy cables,
 *      3 parabolic microwave dishes, top beacon, subtle 3D orbit/tilt) + geometric vector-ribbon
 *      "AI: UNDERGROUND" emblem across the lower truss, emitting 360-deg radial carrier-wave oscilloscope
 *      rings (out to r = 1.64 > sqrt(2)) and horizontal live waveform needles from TEXTURE3 audio data.
 *   3. Pass 3 (Pinpoint Sparks): Crisp 0.9px pinpoint broadcast & glyph sparks (<= 2.4k points).
 *   4. Strict True Silence Gate (0 audio => maxRGB === 0) and mandatory finally-block GL state cleanup.
 */
import { AUDIO_TEX_UNIT, NOISE_TEX_UNIT } from "./VelocityMedia.js";

export const KINTSUGI_SPIRE_SCENE_ID = "aiu-kintsugi-spire";
export const SPIRE_MAX_VERTS_BUDGET = 32000;
export const SPIRE_MAX_POINTS_BUDGET = 12000;
export const SPIRE_SPARK_COUNT = 2400;
export const SPIRE_CARRIER_RING_COUNT = 8;
export const SPIRE_CARRIER_RING_SEGMENTS = 144;
export const SPIRE_CARRIER_MAX_RADIUS = 1.64; // > sqrt(2) = 1.4142 for 100% 1:1 square corner sweep
export const OBSIDIAN_PLATE_HEX = "#040406";

export const SPIRE_PALETTE_MODES = Object.freeze({
  "true-neon": 0,
  "aloboi-electric": 0,
  "golden-cortex": 1,
  "aiu-kintsugi": 1,
  "crimson-pulse": 2,
  "full-spectrum": 3,
  "white-static": 4,
});

export function resolveSpirePaletteMode(palette = "golden-cortex") {
  if (typeof palette === "number" && Number.isInteger(palette) && palette >= 0 && palette <= 4) return palette;
  return SPIRE_PALETTE_MODES[palette] ?? 1;
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstepJS(edge0, edge1, x) {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic JS mirror of BG_FRAG's 2-nearest Voronoi obsidian plate (#040406) + molten 24k gold
 * (#FFF0B8 -> #D4AF37) & blood-crimson (#E1061D) kintsugi fault fissures + True Silence Gate.
 */
export function sampleKintsugiPlateJS(ndcX, ndcY, {
  bass = 0.7,
  onset = 0.6,
  emission = 1,
  cleanGate = 1,
  palette = "golden-cortex",
} = {}) {
  const gate = emission > 0.001 && cleanGate > 0.001 ? clamp01(emission) * clamp01(cleanGate) : 0;
  if (gate <= 0) return [0, 0, 0];

  const mode = resolveSpirePaletteMode(palette);
  const px = ndcX * 3.1;
  const py = ndcY * 3.1;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;

  let d1 = 8.0;
  let d2 = 8.0;
  for (let j = -1; j <= 1; j += 1) {
    for (let i = -1; i <= 1; i += 1) {
      const cx = ix + i;
      const cy = iy + j;
      const s1 = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453;
      const s2 = Math.sin(cx * 269.5 + cy * 183.3) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const jx = 0.14 + 0.72 * r1 + 0.035 * bass * Math.sin(r1 * Math.PI * 2 + cy);
      const jy = 0.14 + 0.72 * r2 + 0.035 * bass * Math.sin(r2 * Math.PI * 2 + cx);
      const dist = Math.hypot(i + jx - fx, j + jy - fy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  const edgeDist = Math.max(0, (d2 - d1) * 0.5);
  const fw = 0.012;
  const goldCore = 1.0 - smoothstepJS(fw * 0.55, fw * 1.65, edgeDist);
  const crimsonRim = (1.0 - smoothstepJS(fw * 1.35, fw * 3.5, edgeDist)) * (1.0 - goldCore * 0.55);

  // Obsidian #040406 base
  let r = 0.015686 * (1 + 0.45 * bass);
  let g = 0.015686 * (1 + 0.40 * bass);
  let b = 0.023529 * (1 + 0.55 * bass);

  const hotCore = mode === 0 || mode === 3 ? [0.88, 0.99, 1.0] : [1.0, 0.941, 0.722]; // #FFF0B8
  const midGold = mode === 0 ? [0.0, 0.941, 1.0] : mode === 3 ? [0.659, 0.22, 1.0] : [0.831, 0.686, 0.216]; // #D4AF37
  const bloodCrimson = mode === 0 ? [0.659, 0.22, 1.0] : [0.882, 0.024, 0.114]; // #E1061D

  const surge = 0.65 + 0.55 * bass + 0.65 * onset;
  r += (bloodCrimson[0] * crimsonRim * 0.95 + (midGold[0] * 0.65 + hotCore[0] * 0.55) * goldCore) * surge;
  g += (bloodCrimson[1] * crimsonRim * 0.95 + (midGold[1] * 0.65 + hotCore[1] * 0.55) * goldCore) * surge;
  b += (bloodCrimson[2] * crimsonRim * 0.95 + (midGold[2] * 0.65 + hotCore[2] * 0.55) * goldCore) * surge;

  return [
    Math.min(1, r * gate),
    Math.min(1, g * gate),
    Math.min(1, b * gate),
  ];
}

// High-precision chamfered architectural glyph stroke definitions in [0,1]x[0,1]
const VECTOR_GLYPHS = Object.freeze({
  A: [[0.04, 0, 0.50, 1], [0.50, 1, 0.96, 0], [0.20, 0.36, 0.80, 0.36]],
  I: [[0.18, 1, 0.82, 1], [0.50, 1, 0.50, 0], [0.18, 0, 0.82, 0]],
  ":": [
    [0.40, 0.68, 0.60, 0.68], [0.60, 0.68, 0.60, 0.82], [0.60, 0.82, 0.40, 0.82], [0.40, 0.82, 0.40, 0.68],
    [0.40, 0.18, 0.60, 0.18], [0.60, 0.18, 0.60, 0.32], [0.60, 0.32, 0.40, 0.32], [0.40, 0.32, 0.40, 0.18],
  ],
  U: [[0.06, 1, 0.06, 0.24], [0.06, 0.24, 0.28, 0], [0.28, 0, 0.72, 0], [0.72, 0, 0.94, 0.24], [0.94, 0.24, 0.94, 1]],
  N: [[0.06, 0, 0.06, 1], [0.06, 1, 0.94, 0], [0.94, 0, 0.94, 1]],
  D: [[0.06, 0, 0.06, 1], [0.06, 1, 0.66, 1], [0.66, 1, 0.94, 0.74], [0.94, 0.74, 0.94, 0.26], [0.94, 0.26, 0.66, 0], [0.66, 0, 0.06, 0]],
  E: [[0.92, 1, 0.06, 1], [0.06, 1, 0.06, 0], [0.06, 0, 0.92, 0], [0.06, 0.52, 0.76, 0.52]],
  R: [
    [0.06, 0, 0.06, 1], [0.06, 1, 0.72, 1], [0.72, 1, 0.94, 0.82], [0.94, 0.82, 0.94, 0.64],
    [0.94, 0.64, 0.72, 0.50], [0.72, 0.50, 0.06, 0.50], [0.56, 0.50, 0.94, 0],
  ],
  G: [
    [0.92, 0.80, 0.72, 1], [0.72, 1, 0.28, 1], [0.28, 1, 0.06, 0.76], [0.06, 0.76, 0.06, 0.24],
    [0.06, 0.24, 0.28, 0], [0.28, 0, 0.74, 0], [0.74, 0, 0.94, 0.22], [0.94, 0.22, 0.94, 0.48], [0.94, 0.48, 0.52, 0.48],
  ],
  O: [
    [0.28, 1, 0.72, 1], [0.72, 1, 0.94, 0.76], [0.94, 0.76, 0.94, 0.24], [0.94, 0.24, 0.72, 0],
    [0.72, 0, 0.28, 0], [0.28, 0, 0.06, 0.24], [0.06, 0.24, 0.06, 0.76], [0.06, 0.76, 0.28, 1],
  ],
});

/**
 * Builds the entire static 3D vector-ribbon geometry + pinpoint spark seed buffer once at boot.
 * Vertex stride = 12 floats:
 *   a_p0 (vec3), a_p1 (vec3), a_meta (vec4: side, endSel, halfWidthPx, kind), a_param (vec2: u, group)
 * Kinds:
 *   0 = 3D steel-truss lattice legs, girders, X-braces, guy-wires
 *   1 = 3 parabolic broadcast dishes + top beacon structure
 *   2 = "AI: UNDERGROUND" geometric vector-ribbon emblem & lower truss sign frame
 *   3 = 360-deg radial carrier-wave oscilloscope rings (8 x 144 segments, r -> 1.64)
 *   4 = horizontal live waveform needles & precision carrier ticks across [-1, +1]
 */
export function buildSpireGeometry() {
  const segments = [];
  const glyphSegmentsForSparks = [];

  const pushSeg = (x0, y0, z0, x1, y1, z1, halfWidthPx, kind, paramU = 0, paramGroup = 0) => {
    segments.push([x0, y0, z0, x1, y1, z1, halfWidthPx, kind, paramU, paramGroup]);
  };

  // 1. Tapered 10-tier 3D steel-truss pirate broadcast spire
  const tiers = 10;
  const tierY = [];
  const tierW = [];
  for (let t = 0; t <= tiers; t += 1) {
    const f = t / tiers;
    const y = -1.12 + f * 2.12; // -1.12 (base) -> +1.00 (upper mast platform)
    // Graceful Eiffel/pirate-radio concave hyperbolic taper
    const w = 0.036 + 0.41 * Math.pow(1.0 - f, 1.55);
    tierY.push(y);
    tierW.push(w);
  }

  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let t = 0; t < tiers; t += 1) {
    const y0 = tierY[t];
    const y1 = tierY[t + 1];
    const w0 = tierW[t];
    const w1 = tierW[t + 1];
    const f = t / tiers;
    const legThick = 2.2 - 0.7 * f;
    const braceThick = 1.35 - 0.35 * f;

    for (let c = 0; c < 4; c += 1) {
      const [sxA, szA] = corners[c];
      const [sxB, szB] = corners[(c + 1) % 4];
      const ax0 = sxA * w0; const az0 = szA * w0;
      const ax1 = sxA * w1; const az1 = szA * w1;
      const bx0 = sxB * w0; const bz0 = szB * w0;
      const bx1 = sxB * w1; const bz1 = szB * w1;

      // Main corner lattice leg
      pushSeg(ax0, y0, az0, ax1, y1, az1, legThick, 0, f, 0);
      // Horizontal perimeter girder at y1
      pushSeg(ax1, y1, az1, bx1, y1, bz1, braceThick * 1.1, 0, f, 1);
      // Twin X-braces on each of the 4 truss faces
      pushSeg(ax0, y0, az0, bx1, y1, bz1, braceThick, 0, f, 2);
      pushSeg(bx0, y0, bz0, ax1, y1, az1, braceThick, 0, f, 2);
    }
    // Internal diagonal torsion cross-tie every 2nd tier
    if (t % 2 === 0) {
      pushSeg(-w1, y1, -w1, w1, y1, w1, 1.05, 0, f, 3);
      pushSeg(w1, y1, -w1, -w1, y1, w1, 1.05, 0, f, 3);
    }
  }

  // Upper lightning spire mast & cross-dipoles (y = 1.00 -> 1.28)
  pushSeg(0, 0.96, 0, 0, 1.28, 0, 2.4, 1, 1.0, 0);
  for (let d = 0; d < 3; d += 1) {
    const dy = 1.05 + d * 0.075;
    const span = 0.16 - d * 0.038;
    pushSeg(-span, dy, 0, span, dy, 0, 1.45, 1, 0.9, 1);
    pushSeg(0, dy, -span, 0, dy, span, 1.45, 1, 0.9, 1);
  }
  // Top beacon diamond + diffraction spikes at (0, 1.28, 0)
  const by = 1.28;
  const br = 0.048;
  pushSeg(0, by + br, 0, br, by, 0, 2.2, 1, 1.0, 2);
  pushSeg(br, by, 0, 0, by - br, 0, 2.2, 1, 1.0, 2);
  pushSeg(0, by - br, 0, -br, by, 0, 2.2, 1, 1.0, 2);
  pushSeg(-br, by, 0, 0, by + br, 0, 2.2, 1, 1.0, 2);
  pushSeg(-0.15, by, 0, 0.15, by, 0, 1.5, 1, 1.0, 2);
  pushSeg(0, by - 0.12, 0, 0, by + 0.14, 0, 1.5, 1, 1.0, 2);

  // 4 Corner Tension Guy-Wire Cables anchoring spire waist directly toward all 4 stage corners
  const anchorTargets = [
    [-1.42, -1.32, -0.55],
    [1.42, -1.32, -0.55],
    [1.42, 1.28, -0.45],
    [-1.42, 1.28, -0.45],
  ];
  for (let c = 0; c < 4; c += 1) {
    const [tx, ty, tz] = anchorTargets[c];
    const sx = (c === 1 || c === 2 ? 1 : -1) * tierW[6];
    const sy = tierY[6];
    const sz = (c >= 2 ? 1 : -1) * tierW[6];
    const cableSegs = 6;
    for (let s = 0; s < cableSegs; s += 1) {
      const u0 = s / cableSegs;
      const u1 = (s + 1) / cableSegs;
      const sag0 = -0.04 * Math.sin(u0 * Math.PI);
      const sag1 = -0.04 * Math.sin(u1 * Math.PI);
      pushSeg(
        sx + (tx - sx) * u0, sy + (ty - sy) * u0 + sag0, sz + (tz - sz) * u0,
        sx + (tx - sx) * u1, sy + (ty - sy) * u1 + sag1, sz + (tz - sz) * u1,
        1.25, 0, u0, 4,
      );
    }
  }

  // 2. Three 3D Parabolic Broadcast Dishes mounted on mid/upper truss tiers
  const dishSpecs = [
    { tier: 5, az: -0.68, pitch: 0.18, radius: 0.175, sideX: -1 },
    { tier: 6, az: 0.72, pitch: 0.14, radius: 0.165, sideX: 1 },
    { tier: 8, az: 0.08, pitch: -0.10, radius: 0.135, sideX: 0 },
  ];
  dishSpecs.forEach((dish, dIdx) => {
    const mountY = tierY[dish.tier];
    const mountW = tierW[dish.tier];
    const mx = dish.sideX * (mountW + 0.07);
    const mz = dish.sideX === 0 ? mountW + 0.07 : 0.05;
    const ca = Math.cos(dish.az);
    const sa = Math.sin(dish.az);
    const cp = Math.cos(dish.pitch);
    const sp = Math.sin(dish.pitch);
    const localToWorld = (lx, ly, lz) => {
      const y1 = ly * cp - lz * sp;
      const z1 = ly * sp + lz * cp;
      const x2 = lx * ca + z1 * sa;
      const z2 = -lx * sa + z1 * ca;
      return [mx + x2, mountY + y1, mz + z2];
    };

    // Mounting boom arm
    pushSeg(dish.sideX * mountW * 0.8, mountY, 0, mx, mountY, mz, 1.8, 1, 0.5, 3 + dIdx);

    const rimSegs = 16;
    const R = dish.radius;
    const depth = R * 0.36;
    for (let i = 0; i < rimSegs; i += 1) {
      const a0 = (i / rimSegs) * Math.PI * 2;
      const a1 = ((i + 1) / rimSegs) * Math.PI * 2;
      const p0 = localToWorld(Math.cos(a0) * R, Math.sin(a0) * R, depth);
      const p1 = localToWorld(Math.cos(a1) * R, Math.sin(a1) * R, depth);
      pushSeg(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 1.65, 1, i / rimSegs, 3 + dIdx);

      // Inner concentric dish ring
      const p0In = localToWorld(Math.cos(a0) * R * 0.55, Math.sin(a0) * R * 0.55, depth * 0.30);
      const p1In = localToWorld(Math.cos(a1) * R * 0.55, Math.sin(a1) * R * 0.55, depth * 0.30);
      pushSeg(p0In[0], p0In[1], p0In[2], p1In[0], p1In[1], p1In[2], 1.15, 1, i / rimSegs, 3 + dIdx);

      // 8 parabolic radial ribs + 4 feed-horn struts
      if (i % 2 === 0) {
        const apex = localToWorld(0, 0, 0);
        pushSeg(apex[0], apex[1], apex[2], p0[0], p0[1], p0[2], 1.15, 1, 0.4, 3 + dIdx);
      }
      if (i % 4 === 0) {
        const horn = localToWorld(0, 0, depth * 1.65);
        pushSeg(p0[0], p0[1], p0[2], horn[0], horn[1], horn[2], 1.2, 1, 0.9, 3 + dIdx);
      }
    }
  });

  // 3. Crisp Geometric Vector-Ribbon "AI: UNDERGROUND" Emblem across the Lower Truss
  const emblemText = "AI: UNDERGROUND";
  const charW = 0.072;
  const charH = 0.118;
  const charGap = 0.024;
  const totalW = emblemText.length * charW + (emblemText.length - 1) * charGap;
  const startX = -totalW * 0.5;
  const emblemY = -0.52;
  const emblemZ = 0.34;

  // Structural chamfered gantry sign frame mounted across the lower truss legs
  const fw = totalW * 0.5 + 0.055;
  const fhTop = emblemY + charH + 0.036;
  const fhBot = emblemY - 0.036;
  const ch = 0.028;
  pushSeg(-fw + ch, fhTop, emblemZ, fw - ch, fhTop, emblemZ, 1.75, 2, 0.0, 0);
  pushSeg(fw - ch, fhTop, emblemZ, fw, fhTop - ch, emblemZ, 1.75, 2, 0.2, 0);
  pushSeg(fw, fhTop - ch, emblemZ, fw, fhBot + ch, emblemZ, 1.75, 2, 0.3, 0);
  pushSeg(fw, fhBot + ch, emblemZ, fw - ch, fhBot, emblemZ, 1.75, 2, 0.4, 0);
  pushSeg(fw - ch, fhBot, emblemZ, -fw + ch, fhBot, emblemZ, 1.75, 2, 0.5, 0);
  pushSeg(-fw + ch, fhBot, emblemZ, -fw, fhBot + ch, emblemZ, 1.75, 2, 0.7, 0);
  pushSeg(-fw, fhBot + ch, emblemZ, -fw, fhTop - ch, emblemZ, 1.75, 2, 0.8, 0);
  pushSeg(-fw, fhTop - ch, emblemZ, -fw + ch, fhTop, emblemZ, 1.75, 2, 0.9, 0);

  for (let idx = 0; idx < emblemText.length; idx += 1) {
    const chKey = emblemText[idx];
    const strokes = VECTOR_GLYPHS[chKey];
    if (!strokes) continue;
    const ox = startX + idx * (charW + charGap);
    const charU = idx / Math.max(1, emblemText.length - 1);
    for (const [x0, y0, x1, y1] of strokes) {
      const gx0 = ox + x0 * charW;
      const gy0 = emblemY + y0 * charH;
      const gx1 = ox + x1 * charW;
      const gy1 = emblemY + y1 * charH;
      pushSeg(gx0, gy0, emblemZ + 0.012, gx1, gy1, emblemZ + 0.012, 2.35, 2, charU, 1);
      glyphSegmentsForSparks.push([gx0, gy0, emblemZ + 0.016, gx1, gy1, emblemZ + 0.016]);
    }
  }

  // 4. 360-Deg Radial Carrier-Wave Oscilloscope Rings (8 rings x 144 segments, displaced live in vertex shader)
  for (let rIdx = 0; rIdx < SPIRE_CARRIER_RING_COUNT; rIdx += 1) {
    for (let s = 0; s < SPIRE_CARRIER_RING_SEGMENTS; s += 1) {
      const u0 = s / SPIRE_CARRIER_RING_SEGMENTS;
      const u1 = (s + 1) / SPIRE_CARRIER_RING_SEGMENTS;
      // Encode angular fractions u0, u1 in a_p0.x, a_p1.x; ring index in paramGroup
      pushSeg(u0, 0, 0, u1, 0, 0, 1.65, 3, u0, rIdx);
    }
  }

  // 5. Horizontal Live Waveform Needles & Carrier Frequency Ticks across [-1.04, +1.04]
  const needleSegs = 160;
  for (let lane = 0; lane < 2; lane += 1) {
    const baseY = lane === 0 ? 0.04 : -0.14;
    for (let s = 0; s < needleSegs; s += 1) {
      const u0 = s / needleSegs;
      const u1 = (s + 1) / needleSegs;
      const x0 = -1.04 + u0 * 2.08;
      const x1 = -1.04 + u1 * 2.08;
      pushSeg(x0, baseY, 0, x1, baseY, 0, lane === 0 ? 1.85 : 1.35, 4, u0, lane);
    }
  }
  // Vertical frequency graduation needle ticks across left & right flanks
  const tickCount = 56;
  for (let t = 0; t < tickCount; t += 1) {
    const u = t / (tickCount - 1);
    const x = -1.02 + u * 2.04;
    if (Math.abs(x) < 0.20) continue; // clear central truss core
    pushSeg(x, -0.05, 0, x, -0.05, 1, 1.35, 4, u, 2);
  }

  // Pack 6 vertices (2 triangles) per segment into static Float32Array
  const floatsPerVert = 12;
  const ribbonData = new Float32Array(segments.length * 6 * floatsPerVert);
  const quadCorners = [
    [-1, 0], [1, 0], [-1, 1],
    [-1, 1], [1, 0], [1, 1],
  ];
  let ptr = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const [x0, y0, z0, x1, y1, z1, hw, kind, pU, pG] = segments[i];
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
      ribbonData[ptr + 10] = pU;
      ribbonData[ptr + 11] = pG;
      ptr += floatsPerVert;
    }
  }

  // Build deterministic pinpoint spark buffer (SPIRE_SPARK_COUNT * 4 floats: x, y, z, kindSeed)
  const sparkData = new Float32Array(SPIRE_SPARK_COUNT * 4);
  let seed = 0x51a7e801;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < SPIRE_SPARK_COUNT; i += 1) {
    const base = i * 4;
    if (i < 640 && glyphSegmentsForSparks.length > 0) {
      // Pinpoint sparks dancing directly along the "AI: UNDERGROUND" geometric emblem strokes
      const gSeg = glyphSegmentsForSparks[i % glyphSegmentsForSparks.length];
      const t = rand();
      sparkData[base] = gSeg[0] + (gSeg[3] - gSeg[0]) * t + (rand() - 0.5) * 0.008;
      sparkData[base + 1] = gSeg[1] + (gSeg[4] - gSeg[1]) * t + (rand() - 0.5) * 0.008;
      sparkData[base + 2] = gSeg[2] + (rand() - 0.5) * 0.012;
      sparkData[base + 3] = rand(); // [0..1) = emblem spark
    } else {
      // Full-square [-1.05, +1.05]^2 kintsugi fault & corner carrier sparks
      sparkData[base] = (rand() * 2 - 1) * 1.05;
      sparkData[base + 1] = (rand() * 2 - 1) * 1.05;
      sparkData[base + 2] = rand();
      sparkData[base + 3] = 1.0 + rand(); // [1..2) = full-field fault/carrier spark
    }
  }

  return {
    ribbonData,
    ribbonVertexCount: segments.length * 6,
    segmentCount: segments.length,
    sparkData,
    sparkCount: SPIRE_SPARK_COUNT,
  };
}

const BG_VERT = `#version 300 es
precision highp float;
out vec2 v_ndc;
void main() {
  vec2 pos = vec2(
    gl_VertexID == 1 ? 3.0 : -1.0,
    gl_VertexID == 2 ? 3.0 : -1.0
  );
  v_ndc = pos;
  gl_Position = vec4(pos, 0.999, 1.0);
}
`;

const HUE_GLSL = `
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

void spirePaletteColors(int mode, out vec3 hotCore, out vec3 primaryGold, out vec3 accentCrimson) {
  hotCore = vec3(1.0, 0.9412, 0.7216);      // #FFF0B8 molten 24k highlight
  primaryGold = vec3(0.8314, 0.6863, 0.2157); // #D4AF37 24k gold
  accentCrimson = vec3(0.8824, 0.0235, 0.1137); // #E1061D blood crimson
  if (mode == 0) {
    hotCore = vec3(0.92, 0.99, 1.0);
    primaryGold = vec3(0.0, 0.9412, 1.0);     // #00F0FF high-voltage cyan
    accentCrimson = vec3(0.6588, 0.2196, 1.0); // #A838FF electric orchid
  } else if (mode == 2) {
    hotCore = vec3(1.0, 0.93, 0.78);
    primaryGold = vec3(0.8824, 0.0235, 0.1137);
    accentCrimson = vec3(0.8314, 0.6863, 0.2157);
  } else if (mode == 3) {
    hotCore = vec3(1.0, 0.98, 0.92);
    primaryGold = vec3(0.0, 0.9412, 1.0);
    accentCrimson = vec3(0.94, 0.16, 0.68);
  } else if (mode == 4) {
    hotCore = vec3(1.0, 1.0, 1.0);
    primaryGold = vec3(0.82, 0.91, 1.0);
    accentCrimson = vec3(0.38, 0.64, 0.88);
  }
}
`;

const BG_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform float u_aspect;
uniform float u_time;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_onset;
uniform float u_gain;
uniform float u_gate;
uniform float u_hueShift;
uniform float u_hueCycleSpeed;
uniform int u_paletteMode;
uniform sampler2D u_audioTex;
uniform sampler2D u_noiseTex;

in vec2 v_ndc;
out vec4 fragColor;

${HUE_GLSL}

void voronoiPlates(vec2 p, float heave, out float edgeDist, out vec2 cellHash, out vec2 cellLocal) {
  edgeDist = 1.0;
  cellHash = vec2(0.5);
  cellLocal = vec2(0.0);
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  vec2 bestRnd = vec2(0.5);
  vec2 bestVec = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 cid = ip + g;
      vec2 rnd = fract(sin(vec2(
        dot(cid, vec2(127.1, 311.7)),
        dot(cid, vec2(269.5, 183.3))
      )) * 43758.5453);
      vec2 jitter = 0.14 + 0.72 * rnd + 0.038 * heave * sin(rnd * TAU + cid.yx + u_time * 0.65);
      vec2 r = g + jitter - fp;
      float dist = length(r);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestRnd = rnd;
        bestVec = r;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  edgeDist = max(0.0, (d2 - d1) * 0.5);
  cellHash = bestRnd;
  cellLocal = bestVec;
}

float cornerFaultDist(vec2 ndc, vec2 cornerSign, float phaseSeed) {
  vec2 dir = normalize(cornerSign);
  vec2 perp = vec2(-dir.y, dir.x);
  float along = dot(ndc, dir);
  float across = dot(ndc, perp);
  float segA = abs(fract(along * 3.8 + phaseSeed) * 2.0 - 1.0) - 0.5;
  float segB = abs(fract(along * 9.6 - phaseSeed * 1.7) * 2.0 - 1.0) - 0.5;
  float jag = (segA * 0.085 + segB * 0.026) * smoothstep(0.05, 0.35, along);
  float validRay = step(0.02, along);
  return mix(2.0, abs(across - jag), validRay);
}

void main() {
  // Full-square [-1, +1]^2 coordinates scaled isotropically while filling 100% of all 4 corners
  vec2 stageP = vec2(v_ndc.x * max(1.0, u_aspect * 0.82), v_ndc.y);
  float cornerRad = length(v_ndc);
  float lutJag = (texture(u_noiseTex, stageP * 0.24 + vec2(0.13, -0.07)).r - 0.5) * 0.034;

  float vDist = 1.0;
  vec2 cellHash = vec2(0.5);
  vec2 cellLocal = vec2(0.0);
  voronoiPlates(stageP * 3.15 + vec2(lutJag), u_bass + 0.5 * u_onset, vDist, cellHash, cellLocal);
  float plateEdge = max(0.0, vDist - abs(lutJag) * 0.22);

  // Secondary finer tectonic sub-fractures across outer plates & corners
  float subDist = 1.0;
  vec2 subHash = vec2(0.5);
  vec2 subLocal = vec2(0.0);
  voronoiPlates(stageP * 6.4 - vec2(lutJag * 1.4), u_bass * 0.6, subDist, subHash, subLocal);

  // 4 Primary corner-directed kintsugi lightning fault arteries ripping directly into (-1,-1),(1,-1),(-1,1),(1,1)
  float dCorner0 = cornerFaultDist(v_ndc, vec2(-1.0, -1.0), 0.11);
  float dCorner1 = cornerFaultDist(v_ndc, vec2(1.0, -1.0), 0.37);
  float dCorner2 = cornerFaultDist(v_ndc, vec2(-1.0, 1.0), 0.63);
  float dCorner3 = cornerFaultDist(v_ndc, vec2(1.0, 1.0), 0.89);
  float minCornerFault = min(min(dCorner0, dCorner1), min(dCorner2, dCorner3));

  // Unconditional fwidth() at top-level uniform control flow (0 HLSL D3D11 X4000/X3570 gradient warnings)
  float fwPlate = clamp(fwidth(plateEdge), 0.0012, 0.020);
  float fwSub = clamp(fwidth(subDist), 0.0015, 0.025);
  float fwCorner = clamp(fwidth(minCornerFault), 0.0010, 0.015);

  // Razor-sharp ~1.5px molten 24k gold core + tight blood-crimson kintsugi stress rim (ZERO blurry fBm fog)
  float goldSeam = 1.0 - smoothstep(fwPlate * 0.55, fwPlate * 1.65, plateEdge);
  float crimsonSeam = (1.0 - smoothstep(fwPlate * 1.25, fwPlate * 3.4, plateEdge)) * (1.0 - goldSeam * 0.55);

  float subSeam = (1.0 - smoothstep(fwSub * 0.5, fwSub * 1.5, subDist)) * (0.38 + 0.62 * smoothstep(0.45, 1.25, cornerRad));
  float cornerGold = 1.0 - smoothstep(fwCorner * 0.65, fwCorner * 1.85, minCornerFault);
  float cornerCrimson = (1.0 - smoothstep(fwCorner * 1.4, fwCorner * 4.0, minCornerFault)) * (1.0 - cornerGold * 0.5);

  // Radial outward shockwave ripping from spire base (0,0) to r = 1.45 (all 4 corners) on kick/bass hits
  float fftCorner = texture(u_audioTex, vec2(clamp(cornerRad * 0.55, 0.02, 0.95), 0.25)).r;
  float ripWave = fract(cornerRad * 0.68 - u_time * (0.55 + 0.65 * u_bass));
  float ripPulse = smoothstep(0.32, 0.0, abs(ripWave - 0.5)) * (0.45 + 0.85 * u_bass + 0.95 * u_onset);
  float cornerReach = 0.72 + 0.58 * u_bass + 0.72 * u_onset + 0.45 * fftCorner + 0.55 * ripPulse;

  // Analytic #040406 obsidian plate with subtle bass-heaving 3D facet tilt & bevel rim
  vec2 tiltN = (cellHash - 0.5) * (0.35 + 0.95 * u_bass + 0.55 * u_onset);
  vec3 plateNormal = normalize(vec3(tiltN + cellLocal * 0.22, 1.0));
  vec3 lightDir = normalize(vec3(-0.35, 0.55, 0.76));
  float facetDiff = clamp(dot(plateNormal, lightDir), 0.0, 1.0);
  float bevel = (1.0 - smoothstep(fwPlate * 1.5, fwPlate * 5.5, plateEdge)) * (0.4 + 0.6 * facetDiff);
  vec3 obsidian = vec3(0.015686, 0.015686, 0.023529) * (0.85 + 0.65 * facetDiff) + vec3(0.022, 0.018, 0.028) * bevel * (0.4 + 0.8 * u_bass);

  vec3 hotCore = vec3(0.0);
  vec3 primaryGold = vec3(0.0);
  vec3 accentCrimson = vec3(0.0);
  spirePaletteColors(u_paletteMode, hotCore, primaryGold, accentCrimson);

  float totalGold = clamp(goldSeam + cornerGold * 1.15 + subSeam * 0.55, 0.0, 1.0);
  float totalCrimson = clamp(crimsonSeam + cornerCrimson * 1.10 + subSeam * 0.45, 0.0, 1.0);

  vec3 moltenGold = mix(primaryGold, hotCore, clamp(0.45 * totalGold + 0.45 * u_onset + 0.30 * ripPulse, 0.0, 1.0));
  vec3 fissureLight = accentCrimson * totalCrimson * (0.78 + 0.55 * cornerReach)
    + moltenGold * totalGold * (0.92 + 0.62 * cornerReach);

  float liveTurns = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed - cornerRad * 0.14) + 0.045 * u_onset + 0.025 * u_bass
    : 0.0);
  if (abs(liveTurns) > 0.001) {
    fissureLight = hueRotateSat(fissureLight, liveTurns);
  }

  vec3 finalRgb = min(obsidian + fissureLight * clamp(0.85 + 0.22 * u_gain, 0.5, 1.45), vec3(1.0)) * u_gate;
  fragColor = vec4(finalRgb, 1.0);
}
`;

const RIBBON_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;

layout(location = 0) in vec3 a_p0;
layout(location = 1) in vec3 a_p1;
layout(location = 2) in vec4 a_meta;  // x = side, y = endSel, z = halfWidthPx, w = kind
layout(location = 3) in vec2 a_param; // x = u, y = group

uniform vec2 u_resolution;
uniform float u_aspect;
uniform float u_time;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_onset;
uniform float u_camYaw;
uniform float u_camPitch;
uniform float u_camRoll;
uniform float u_cameraZoom;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;
uniform sampler2D u_audioTex;

out float v_across;
out float v_kind;
out float v_u;
out float v_group;
out float v_audioAmp;

const float TAU_V = 6.28318530718;

vec4 projectSpire3D(vec3 worldPos) {
  float cy = cos(u_camYaw);
  float sy = sin(u_camYaw);
  vec3 p1 = vec3(worldPos.x * cy + worldPos.z * sy, worldPos.y, -worldPos.x * sy + worldPos.z * cy);

  float cp = cos(u_camPitch);
  float sp = sin(u_camPitch);
  vec3 p2 = vec3(p1.x, p1.y * cp - p1.z * sp, p1.y * sp + p1.z * cp);

  float cr = cos(u_camRoll);
  float sr = sin(u_camRoll);
  vec3 p3 = vec3(p2.x * cr - p2.y * sr, p2.x * sr + p2.y * cr, p2.z);

  float camDist = 2.45 / max(u_cameraZoom, 0.45);
  float safeZ = max(camDist - p3.z, 0.32);
  float tanHalfFov = 0.57735; // 60-deg FOV
  vec2 clipXY = p3.xy / (safeZ * tanHalfFov);
  vec2 ndc = u_aspect >= 1.0 ? vec2(clipXY.x / u_aspect, clipXY.y) : vec2(clipXY.x, clipXY.y * u_aspect);
  ndc += vec2(u_viewportXOffset, u_viewportYOffset);
  float nearP = 0.25;
  float farP = 9.0;
  float clipZ = ((farP + nearP) * safeZ - 2.0 * farP * nearP) / (farP - nearP);
  return vec4(ndc, clipZ / safeZ, 1.0);
}

vec2 carrierRingPoint(float u, float ringIdx, out float ampOut) {
  float cyc = fract(ringIdx / 8.0 + u_time * (0.14 + 0.05 * u_bass));
  float baseR = mix(0.14, 1.64, pow(cyc, 0.92));
  float ang = u * TAU_V + ringIdx * 0.39 + u_time * 0.18 * (mod(ringIdx, 2.0) < 0.5 ? 1.0 : -1.0);
  float waveU = 0.5 - 0.5 * cos(ang * 2.0 + ringIdx * 0.5);
  float fftU = 0.5 - 0.5 * cos(ang * 3.0 - ringIdx * 0.3);
  float waveSample = (texture(u_audioTex, vec2(clamp(waveU, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;
  float fftSample = texture(u_audioTex, vec2(clamp(fftU * 0.78, 0.01, 0.98), 0.25)).r;
  float disp = (waveSample * (0.055 + 0.075 * u_mid) + (fftSample - 0.25) * (0.045 + 0.085 * u_bass)) * (0.55 + 0.65 * cyc);
  ampOut = clamp(abs(waveSample) * 0.75 + fftSample * 0.85, 0.0, 1.4);
  float r = max(0.08, baseR + disp);
  // Subtle beacon-centered origin offset that relaxes to (0,0) as carrier rings sweep all 4 corners
  vec2 beaconCenter = vec2(u_viewportXOffset, 0.38 + u_viewportYOffset) * (1.0 - smoothstep(0.22, 0.95, cyc));
  vec2 dir = vec2(cos(ang), sin(ang));
  vec2 aspectScale = u_aspect >= 1.0 ? vec2(1.0, 1.0) : vec2(1.0, u_aspect);
  return beaconCenter + dir * r * aspectScale;
}

vec2 needlePoint(vec3 rawP, float group, out float ampOut) {
  float u = clamp((rawP.x + 1.04) / 2.08, 0.01, 0.99);
  float wave = (texture(u_audioTex, vec2(u, 0.75)).r - 0.5) * 2.0;
  float fft = texture(u_audioTex, vec2(abs(u - 0.5) * 1.65 + 0.02, 0.25)).r;
  ampOut = clamp(abs(wave) * 0.8 + fft * 0.9, 0.0, 1.4);
  vec2 outNdc = vec2(rawP.x, rawP.y + u_viewportYOffset * 0.5);
  if (group < 0.5) {
    float centerMask = smoothstep(0.08, 0.26, abs(rawP.x - u_viewportXOffset));
    outNdc.y = rawP.y + wave * (0.16 + 0.20 * u_mid + 0.14 * u_onset) * (0.35 + 0.65 * centerMask);
  } else if (group < 1.5) {
    outNdc.y = rawP.y + (fft - 0.15) * (0.12 + 0.18 * u_bass) * sin(u * 36.0 + u_time * 7.0);
  } else {
    float tickH = (0.018 + 0.14 * fft * (0.65 + 0.65 * u_bass)) * (rawP.z > 0.5 ? 1.0 : -1.0);
    outNdc.y = rawP.y + tickH;
  }
  return outNdc;
}

void main() {
  float side = a_meta.x;
  float endSel = a_meta.y;
  float halfWidthPx = a_meta.z;
  float kind = a_meta.w;

  vec4 c0 = vec4(0.0, 0.0, 0.0, 1.0);
  vec4 c1 = vec4(0.0, 0.0, 0.0, 1.0);
  float amp0 = 0.5;
  float amp1 = 0.5;

  if (kind < 2.5) {
    vec3 w0 = a_p0;
    vec3 w1 = a_p1;
    if (kind > 0.5 && kind < 1.5 && a_param.y >= 2.5) {
      // Subtle parabolic dish gimbal scan
      float sway = 0.09 * sin(u_time * 0.85 + a_param.y * 1.9);
      w0.x += sway * 0.04;
      w1.x += sway * 0.04;
    }
    if (kind > 1.5) {
      // Crisp "AI: UNDERGROUND" emblem subtle onset pulse
      float pulse = 1.0 + 0.028 * u_onset;
      w0.xy *= pulse;
      w1.xy *= pulse;
      amp0 = 0.85 + 0.45 * u_onset + 0.25 * u_high;
      amp1 = amp0;
    } else {
      float fftTruss = texture(u_audioTex, vec2(clamp(a_param.x * 0.75 + 0.03, 0.02, 0.96), 0.25)).r;
      amp0 = 0.45 + 0.65 * fftTruss + 0.45 * u_bass;
      amp1 = amp0;
    }
    c0 = projectSpire3D(w0);
    c1 = projectSpire3D(w1);
  } else if (kind < 3.5) {
    vec2 r0 = carrierRingPoint(a_p0.x, a_param.y, amp0);
    vec2 r1 = carrierRingPoint(a_p1.x, a_param.y, amp1);
    c0 = vec4(r0, 0.15, 1.0);
    c1 = vec4(r1, 0.15, 1.0);
  } else {
    vec2 n0 = needlePoint(a_p0, a_param.y, amp0);
    vec2 n1 = needlePoint(a_p1, a_param.y, amp1);
    c0 = vec4(n0, 0.10, 1.0);
    c1 = vec4(n1, 0.10, 1.0);
  }

  vec2 res = max(u_resolution, vec2(2.0));
  vec2 s0 = c0.xy * 0.5 * res;
  vec2 s1 = c1.xy * 0.5 * res;
  vec2 seg = s1 - s0;
  float segLen = length(seg);
  vec2 dir = segLen > 1e-3 ? (seg / segLen) : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);

  vec4 baseClip = mix(c0, c1, endSel);
  vec2 offsetNdc = (perp * (side * halfWidthPx) + dir * ((endSel - 0.5) * 0.75)) * (2.0 / res);
  gl_Position = vec4(baseClip.xy + offsetNdc, baseClip.z, 1.0);

  v_across = side;
  v_kind = kind;
  v_u = a_param.x;
  v_group = a_param.y;
  v_audioAmp = mix(amp0, amp1, endSel);
}
`;

const RIBBON_FRAG = `#version 300 es
precision highp float;

uniform float u_time;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_onset;
uniform float u_gain;
uniform float u_gate;
uniform float u_hueShift;
uniform float u_hueCycleSpeed;
uniform int u_paletteMode;

in float v_across;
in float v_kind;
in float v_u;
in float v_group;
in float v_audioAmp;
out vec4 fragColor;

${HUE_GLSL}

void main() {
  float d = abs(v_across);
  float fw = clamp(fwidth(d), 0.04, 0.38);
  float edgeAA = 1.0 - smoothstep(1.0 - fw, 1.0, d);
  float coreMask = 1.0 - smoothstep(0.0, 0.52, d);

  vec3 hotCore = vec3(0.0);
  vec3 primaryGold = vec3(0.0);
  vec3 accentCrimson = vec3(0.0);
  spirePaletteColors(u_paletteMode, hotCore, primaryGold, accentCrimson);

  vec3 col = vec3(0.0);
  float alpha = edgeAA;

  if (v_kind < 0.5) {
    // 3D Steel-truss legs, girders, X-braces, corner guy-wires
    vec3 steelBase = mix(vec3(0.16, 0.17, 0.22), primaryGold, 0.52 + 0.35 * clamp(v_audioAmp, 0.0, 1.0));
    float guyPulse = v_group > 3.5 ? smoothstep(0.28, 0.0, abs(fract(v_u - u_time * 1.4) - 0.5)) : 0.0;
    col = mix(steelBase, hotCore, 0.42 * coreMask + 0.55 * guyPulse + 0.25 * u_onset);
    col = mix(col, accentCrimson, 0.28 * smoothstep(0.65, 1.0, v_u) * u_bass);
    alpha *= 0.88 + 0.12 * coreMask;
  } else if (v_kind < 1.5) {
    // Parabolic broadcast dishes & top strobe beacon
    bool isBeacon = v_group > 1.5 && v_group < 2.5;
    float beaconFlash = isBeacon ? (0.75 + 0.65 * u_onset + 0.35 * sin(u_time * 12.0)) : 0.0;
    col = isBeacon
      ? mix(accentCrimson, hotCore, clamp(0.48 * coreMask + 0.45 * u_onset, 0.0, 1.0)) * max(1.0, beaconFlash)
      : mix(primaryGold, hotCore, 0.55 * coreMask + 0.25 * u_high);
  } else if (v_kind < 2.5) {
    // "AI: UNDERGROUND" geometric vector-ribbon emblem & gantry frame
    bool isGlyph = v_group > 0.5;
    float shimmer = 0.88 + 0.32 * sin(v_u * 12.0 - u_time * 5.2) * (0.35 + u_high);
    col = isGlyph
      ? mix(primaryGold, hotCore, clamp(0.64 * coreMask + 0.36 * u_onset, 0.0, 1.0)) * (1.12 * shimmer)
      : mix(accentCrimson, primaryGold, 0.55 + 0.35 * coreMask) * 0.92;
  } else if (v_kind < 3.5) {
    // 360-deg radial carrier-wave oscilloscope rings sweeping out to r = 1.64 (all 4 corners)
    float cyc = fract(v_group / 8.0 + u_time * (0.14 + 0.05 * u_bass));
    float ringFade = smoothstep(0.0, 0.08, cyc) * (1.0 - smoothstep(0.88, 1.0, cyc) * 0.45);
    vec3 ringTone = mod(v_group, 2.0) < 0.5 ? primaryGold : mix(accentCrimson, primaryGold, 0.42);
    col = mix(ringTone, hotCore, clamp(0.50 * coreMask + 0.38 * v_audioAmp, 0.0, 1.0)) * (0.85 + 0.50 * v_audioAmp);
    alpha *= ringFade * 0.92;
  } else {
    // Horizontal live waveform needles & precision spectrum ticks
    vec3 needleTone = v_group < 0.5 ? primaryGold : accentCrimson;
    col = mix(needleTone, hotCore, clamp(0.58 * coreMask + 0.35 * v_audioAmp, 0.0, 1.0)) * (0.88 + 0.45 * v_audioAmp);
    alpha *= 0.90;
  }

  float liveTurns = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed - v_u * 0.16) + 0.045 * u_onset + 0.025 * u_bass
    : 0.0);
  if (abs(liveTurns) > 0.001) {
    col = hueRotateSat(col, liveTurns);
  }

  float intensity = clamp(0.96 + 0.20 * u_gain, 0.5, 1.45) * u_gate;
  vec3 outRgb = min(col * intensity, vec3(1.0)) * alpha;
  fragColor = vec4(outRgb, alpha * u_gate);
}
`;

const SPARK_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;

layout(location = 0) in vec4 a_spark; // x, y, z, kindSeed

uniform float u_aspect;
uniform float u_time;
uniform float u_bass;
uniform float u_high;
uniform float u_onset;
uniform float u_camYaw;
uniform float u_camPitch;
uniform float u_cameraZoom;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;
uniform sampler2D u_audioTex;

out float v_sparkEnergy;
out float v_sparkKind;

void main() {
  float kindSeed = a_spark.w;
  vec2 outNdc = vec2(0.0);
  float energy = 0.0;
  float ptSize = 1.6;

  if (kindSeed < 1.0) {
    // Pinpoint sparks shimmering on "AI: UNDERGROUND" vector strokes
    float tw = 0.5 + 0.5 * sin(u_time * 9.5 + kindSeed * 62.8);
    vec3 wp = vec3(
      a_spark.x + 0.006 * sin(u_time * 5.0 + kindSeed * 31.0),
      a_spark.y + 0.008 * cos(u_time * 6.2 + kindSeed * 47.0),
      a_spark.z
    );
    float cy = cos(u_camYaw);
    float sy = sin(u_camYaw);
    vec3 p1 = vec3(wp.x * cy + wp.z * sy, wp.y, -wp.x * sy + wp.z * cy);
    float cp = cos(u_camPitch);
    float sp = sin(u_camPitch);
    vec3 p2 = vec3(p1.x, p1.y * cp - p1.z * sp, p1.y * sp + p1.z * cp);
    float safeZ = max(2.45 / max(u_cameraZoom, 0.45) - p2.z, 0.35);
    vec2 clipXY = p2.xy / (safeZ * 0.57735);
    outNdc = (u_aspect >= 1.0 ? vec2(clipXY.x / u_aspect, clipXY.y) : vec2(clipXY.x, clipXY.y * u_aspect))
      + vec2(u_viewportXOffset, u_viewportYOffset);
    energy = (0.55 + 0.75 * tw) * (0.65 + 0.65 * u_high + 0.55 * u_onset);
    ptSize = 1.5 + 0.9 * tw * (0.5 + u_onset);
    v_sparkKind = 0.0;
  } else {
    // Full-square [-1, +1]^2 kintsugi fissure & corner carrier sparks
    float s = kindSeed - 1.0;
    float rise = fract(a_spark.z + u_time * (0.08 + 0.10 * s));
    float radial = fract(length(a_spark.xy) * 0.65 + u_time * 0.16);
    float fft = texture(u_audioTex, vec2(clamp(s * 0.88 + 0.02, 0.02, 0.98), 0.25)).r;
    outNdc = vec2(
      a_spark.x + 0.035 * sin(u_time * 1.4 + s * 29.0),
      a_spark.y + 0.045 * (rise - 0.5)
    );
    energy = (0.42 + 0.85 * fft + 0.55 * u_bass) * sin(rise * 3.14159265);
    ptSize = 1.3 + 1.0 * fft;
    v_sparkKind = 1.0;
  }

  gl_Position = vec4(outNdc, 0.05, 1.0);
  gl_PointSize = clamp(ptSize, 1.1, 2.8);
  v_sparkEnergy = energy;
}
`;

const SPARK_FRAG = `#version 300 es
precision highp float;

uniform float u_time;
uniform float u_bass;
uniform float u_onset;
uniform float u_gate;
uniform float u_hueShift;
uniform float u_hueCycleSpeed;
uniform int u_paletteMode;

in float v_sparkEnergy;
in float v_sparkKind;
out vec4 fragColor;

${HUE_GLSL}

void main() {
  float r = length(gl_PointCoord - vec2(0.5));
  float disc = 1.0 - smoothstep(0.10, 0.50, r);

  vec3 hotCore = vec3(0.0);
  vec3 primaryGold = vec3(0.0);
  vec3 accentCrimson = vec3(0.0);
  spirePaletteColors(u_paletteMode, hotCore, primaryGold, accentCrimson);

  vec3 col = v_sparkKind < 0.5
    ? mix(primaryGold, hotCore, 0.72)
    : mix(accentCrimson, hotCore, clamp(0.45 + 0.45 * v_sparkEnergy, 0.0, 1.0));

  float liveTurns = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed) + 0.045 * u_onset + 0.025 * u_bass
    : 0.0);
  if (abs(liveTurns) > 0.001) {
    col = hueRotateSat(col, liveTurns);
  }

  float a = disc * clamp(v_sparkEnergy, 0.0, 1.35) * u_gate;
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

export class AiuKintsugiSpire {
  constructor(gl) {
    this.id = KINTSUGI_SPIRE_SCENE_ID;
    this.gl = gl;
    this.ready = false;
    this.time = 0;
    this.geom = buildSpireGeometry();
    this.init();
  }

  init() {
    const gl = this.gl;
    if (!gl) return;
    this.dispose();

    this.bgProg = linkProgram(gl, BG_VERT, BG_FRAG, "kintsugi-spire-bg");
    this.ribbonProg = linkProgram(gl, RIBBON_VERT, RIBBON_FRAG, "kintsugi-spire-ribbon");
    this.sparkProg = linkProgram(gl, SPARK_VERT, SPARK_FRAG, "kintsugi-spire-spark");

    this.emptyVao = gl.createVertexArray();

    this.ribbonVao = gl.createVertexArray();
    this.ribbonVbo = gl.createBuffer();
    gl.bindVertexArray(this.ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.geom.ribbonData, gl.STATIC_DRAW);
    const stride = 12 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 40);

    this.sparkVao = gl.createVertexArray();
    this.sparkVbo = gl.createBuffer();
    gl.bindVertexArray(this.sparkVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.geom.sparkData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.bgLoc = {
      aspect: gl.getUniformLocation(this.bgProg, "u_aspect"),
      time: gl.getUniformLocation(this.bgProg, "u_time"),
      bass: gl.getUniformLocation(this.bgProg, "u_bass"),
      mid: gl.getUniformLocation(this.bgProg, "u_mid"),
      high: gl.getUniformLocation(this.bgProg, "u_high"),
      onset: gl.getUniformLocation(this.bgProg, "u_onset"),
      gain: gl.getUniformLocation(this.bgProg, "u_gain"),
      gate: gl.getUniformLocation(this.bgProg, "u_gate"),
      hueShift: gl.getUniformLocation(this.bgProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.bgProg, "u_hueCycleSpeed"),
      paletteMode: gl.getUniformLocation(this.bgProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.bgProg, "u_audioTex"),
      noiseTex: gl.getUniformLocation(this.bgProg, "u_noiseTex"),
    };
    this.ribbonLoc = {
      resolution: gl.getUniformLocation(this.ribbonProg, "u_resolution"),
      aspect: gl.getUniformLocation(this.ribbonProg, "u_aspect"),
      time: gl.getUniformLocation(this.ribbonProg, "u_time"),
      bass: gl.getUniformLocation(this.ribbonProg, "u_bass"),
      mid: gl.getUniformLocation(this.ribbonProg, "u_mid"),
      high: gl.getUniformLocation(this.ribbonProg, "u_high"),
      onset: gl.getUniformLocation(this.ribbonProg, "u_onset"),
      gain: gl.getUniformLocation(this.ribbonProg, "u_gain"),
      gate: gl.getUniformLocation(this.ribbonProg, "u_gate"),
      camYaw: gl.getUniformLocation(this.ribbonProg, "u_camYaw"),
      camPitch: gl.getUniformLocation(this.ribbonProg, "u_camPitch"),
      camRoll: gl.getUniformLocation(this.ribbonProg, "u_camRoll"),
      cameraZoom: gl.getUniformLocation(this.ribbonProg, "u_cameraZoom"),
      vx: gl.getUniformLocation(this.ribbonProg, "u_viewportXOffset"),
      vy: gl.getUniformLocation(this.ribbonProg, "u_viewportYOffset"),
      hueShift: gl.getUniformLocation(this.ribbonProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.ribbonProg, "u_hueCycleSpeed"),
      paletteMode: gl.getUniformLocation(this.ribbonProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.ribbonProg, "u_audioTex"),
    };
    this.sparkLoc = {
      aspect: gl.getUniformLocation(this.sparkProg, "u_aspect"),
      time: gl.getUniformLocation(this.sparkProg, "u_time"),
      bass: gl.getUniformLocation(this.sparkProg, "u_bass"),
      high: gl.getUniformLocation(this.sparkProg, "u_high"),
      onset: gl.getUniformLocation(this.sparkProg, "u_onset"),
      gate: gl.getUniformLocation(this.sparkProg, "u_gate"),
      camYaw: gl.getUniformLocation(this.sparkProg, "u_camYaw"),
      camPitch: gl.getUniformLocation(this.sparkProg, "u_camPitch"),
      cameraZoom: gl.getUniformLocation(this.sparkProg, "u_cameraZoom"),
      vx: gl.getUniformLocation(this.sparkProg, "u_viewportXOffset"),
      vy: gl.getUniformLocation(this.sparkProg, "u_viewportYOffset"),
      hueShift: gl.getUniformLocation(this.sparkProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.sparkProg, "u_hueCycleSpeed"),
      paletteMode: gl.getUniformLocation(this.sparkProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.sparkProg, "u_audioTex"),
    };
    this.ready = true;
  }

  resize() {
    // Renders directly to targetFramebuffer; zero offscreen FBO allocation.
  }

  render({
    audioTexture = null,
    noiseTexture = null,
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
    cameraMode = "orbit-3d",
    cameraZoom = 1.0,
    targetFramebuffer = null,
  } = {}) {
    if (!this.ready || !this.gl) return;
    const gl = this.gl;
    const dt = Math.min(Math.max(frame?.delta ?? 0.016, 0), 0.05);
    const gate = emission > 0.001 && cleanGate > 0.001 ? clamp01(emission) * clamp01(cleanGate) : 0;
    this.time += dt * (0.35 + 0.65 * gate);

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    try {
      // Strict True Silence Gate: 0 audio => exact black [0, 0, 0]
      if (gate <= 0.001) return;

      const aspect = width / Math.max(height, 1);
      const bass = clamp01(frame?.bass ?? 0);
      const mid = clamp01(frame?.mid ?? 0);
      const high = clamp01(frame?.high ?? 0);
      const onset = clamp01(frame?.onset ?? 0);
      const paletteMode = resolveSpirePaletteMode(palette);

      const staticCam = cameraMode === "static";
      const camYaw = staticCam ? 0.14 : 0.34 * Math.sin(this.time * 0.24) + (cameraMode === "orbit-3d" ? 0.12 * Math.cos(this.time * 0.15) : 0);
      const camPitch = staticCam ? 0.09 : 0.11 + 0.07 * Math.sin(this.time * 0.31);
      const camRoll = staticCam ? 0.0 : (cameraMode === "beat-bank" ? 0.055 * Math.sin(this.time * 0.52) + 0.045 * onset : 0.025 * Math.sin(this.time * 0.21));

      if (audioTexture) {
        gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, audioTexture);
      }
      if (noiseTexture) {
        gl.activeTexture(gl.TEXTURE0 + NOISE_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, noiseTexture);
      }

      // Pass 1: Full-square [-1, +1]^2 Voronoi obsidian plates + molten gold & crimson kintsugi fault fissures
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.BLEND);
      gl.useProgram(this.bgProg);
      gl.uniform1f(this.bgLoc.aspect, aspect);
      gl.uniform1f(this.bgLoc.time, this.time);
      gl.uniform1f(this.bgLoc.bass, bass);
      gl.uniform1f(this.bgLoc.mid, mid);
      gl.uniform1f(this.bgLoc.high, high);
      gl.uniform1f(this.bgLoc.onset, onset);
      gl.uniform1f(this.bgLoc.gain, gain);
      gl.uniform1f(this.bgLoc.gate, gate);
      gl.uniform1f(this.bgLoc.hueShift, hueShift);
      gl.uniform1f(this.bgLoc.hueCycleSpeed, hueCycleSpeed);
      gl.uniform1i(this.bgLoc.paletteMode, paletteMode);
      gl.uniform1i(this.bgLoc.audioTex, AUDIO_TEX_UNIT);
      gl.uniform1i(this.bgLoc.noiseTex, NOISE_TEX_UNIT);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2: 3D steel-truss tower, parabolic dishes, "AI: UNDERGROUND" vector emblem, carrier rings & live needles
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.ribbonProg);
      gl.uniform2f(this.ribbonLoc.resolution, width, height);
      gl.uniform1f(this.ribbonLoc.aspect, aspect);
      gl.uniform1f(this.ribbonLoc.time, this.time);
      gl.uniform1f(this.ribbonLoc.bass, bass);
      gl.uniform1f(this.ribbonLoc.mid, mid);
      gl.uniform1f(this.ribbonLoc.high, high);
      gl.uniform1f(this.ribbonLoc.onset, onset);
      gl.uniform1f(this.ribbonLoc.gain, gain);
      gl.uniform1f(this.ribbonLoc.gate, gate);
      gl.uniform1f(this.ribbonLoc.camYaw, camYaw);
      gl.uniform1f(this.ribbonLoc.camPitch, camPitch);
      gl.uniform1f(this.ribbonLoc.camRoll, camRoll);
      gl.uniform1f(this.ribbonLoc.cameraZoom, cameraZoom);
      gl.uniform1f(this.ribbonLoc.vx, viewportXOffset);
      gl.uniform1f(this.ribbonLoc.vy, viewportYOffset);
      gl.uniform1f(this.ribbonLoc.hueShift, hueShift);
      gl.uniform1f(this.ribbonLoc.hueCycleSpeed, hueCycleSpeed);
      gl.uniform1i(this.ribbonLoc.paletteMode, paletteMode);
      gl.uniform1i(this.ribbonLoc.audioTex, AUDIO_TEX_UNIT);
      gl.bindVertexArray(this.ribbonVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.geom.ribbonVertexCount);

      // Pass 3: Crisp pinpoint glyph & kintsugi fault sparks
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.sparkProg);
      gl.uniform1f(this.sparkLoc.aspect, aspect);
      gl.uniform1f(this.sparkLoc.time, this.time);
      gl.uniform1f(this.sparkLoc.bass, bass);
      gl.uniform1f(this.sparkLoc.high, high);
      gl.uniform1f(this.sparkLoc.onset, onset);
      gl.uniform1f(this.sparkLoc.gate, gate);
      gl.uniform1f(this.sparkLoc.camYaw, camYaw);
      gl.uniform1f(this.sparkLoc.camPitch, camPitch);
      gl.uniform1f(this.sparkLoc.cameraZoom, cameraZoom);
      gl.uniform1f(this.sparkLoc.vx, viewportXOffset);
      gl.uniform1f(this.sparkLoc.vy, viewportYOffset);
      gl.uniform1f(this.sparkLoc.hueShift, hueShift);
      gl.uniform1f(this.sparkLoc.hueCycleSpeed, hueCycleSpeed);
      gl.uniform1i(this.sparkLoc.paletteMode, paletteMode);
      gl.uniform1i(this.sparkLoc.audioTex, AUDIO_TEX_UNIT);
      gl.bindVertexArray(this.sparkVao);
      gl.drawArrays(gl.POINTS, 0, this.geom.sparkCount);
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
    if (this.bgProg) gl.deleteProgram(this.bgProg);
    if (this.ribbonProg) gl.deleteProgram(this.ribbonProg);
    if (this.sparkProg) gl.deleteProgram(this.sparkProg);
    if (this.emptyVao) gl.deleteVertexArray(this.emptyVao);
    if (this.ribbonVao) gl.deleteVertexArray(this.ribbonVao);
    if (this.ribbonVbo) gl.deleteBuffer(this.ribbonVbo);
    if (this.sparkVao) gl.deleteVertexArray(this.sparkVao);
    if (this.sparkVbo) gl.deleteBuffer(this.sparkVbo);
    this.bgProg = null;
    this.ribbonProg = null;
    this.sparkProg = null;
    this.emptyVao = null;
    this.ribbonVao = null;
    this.ribbonVbo = null;
    this.sparkVao = null;
    this.sparkVbo = null;
    this.ready = false;
  }
}
