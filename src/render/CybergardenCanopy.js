/**
 * ZUR v8.0 — Full-Square-Field (1:1) Hero Stage Scene B: `cybergarden-canopy`
 * (Cybergarden // Bioluminescent Mycelium & Neural Canopy)
 *
 * Modular zero-FBO, zero-fBm-fog WebGL2 renderer (<= 26k ribbon verts, 12,000 delicate 0.7px spores):
 *   1. Zero Centered Ball: Recursive 3D vascular/mycelium tree network (~1,200+ curved 3D quadratic-Bezier
 *      branches -> ~3,600 smooth sub-segments tapering from 4.6px corner trunks down to fine ~1px capillaries)
 *      rooted directly into ALL FOUR CORNERS ((-1,-1), (1,-1), (-1,1), (1,1)) and outer edges, cross-linking
 *      via anastomosis hyphae bridges across the entire 1:1 square frame.
 *   2. 12,000 Delicate 0.7px Spore Particles (`SPORE_COUNT = 12000`): Drifting through the 3D bioluminescent
 *      canopy across all 4 quadrants with zero central ball clump.
 *   3. Inward-Racing Bioluminescent Energy Pulses: Blazing white-gold (#FFF6D6), electric cyan (#00F0FF),
 *      and ultraviolet (#A838FF) action-potential surges racing inward from the 4 corners along the veins
 *      on beat transients (with AIU Gold/Crimson & Active Hue-Shift palette support).
 *   4. Strict True Silence Gate (0 audio => maxRGB === 0) and mandatory finally-block GL state cleanup.
 */
import { AUDIO_TEX_UNIT } from "./VelocityMedia.js";

export const CYBERGARDEN_SCENE_ID = "cybergarden-canopy";
export const CANOPY_MAX_VERTS_BUDGET = 32000;
export const CANOPY_SPORE_COUNT = 12000;
export const CANOPY_SPORE_RADIUS_PX = 0.7;

export const CANOPY_PALETTE_MODES = Object.freeze({
  "true-neon": 0,      // Signature Cybergarden: White-Gold #FFF6D6 + Electric Cyan #00F0FF + Ultraviolet #A838FF
  "aloboi-electric": 0,
  "golden-cortex": 1,  // AIU Kintsugi Gold #D4AF37 + White-Gold #FFF6D6 + Blood-Crimson #E1061D
  "aiu-kintsugi": 1,
  "crimson-pulse": 2,  // Crimson-First Mycelium + Molten Gold pulses
  "full-spectrum": 3,  // High-Voltage Cyan / Orchid / Emerald / Gold Prismatic Canopy
  "white-static": 4,   // Silver-Ice Bioluminescent Filaments
});

export function resolveCanopyPaletteMode(palette = "true-neon") {
  if (typeof palette === "number" && Number.isInteger(palette) && palette >= 0 && palette <= 4) return palette;
  return CANOPY_PALETTE_MODES[palette] ?? 0;
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/**
 * Deterministic JS mirror of VEIN_FRAG bioluminescent pulse coloring + True Silence Gate.
 */
export function sampleCanopyVeinColorJS({
  pathDist = 0.35,
  pulseClock = 0.35,
  taper = 0.6,
  onset = 0.8,
  emission = 1,
  cleanGate = 1,
  palette = "true-neon",
} = {}) {
  const gate = emission > 0.001 && cleanGate > 0.001 ? clamp01(emission) * clamp01(cleanGate) : 0;
  if (gate <= 0) return [0, 0, 0];

  const mode = resolveCanopyPaletteMode(palette);
  const whiteGold = [1.0, 0.9647, 0.8392]; // #FFF6D6
  let veinPrimary = [0.0, 0.9412, 1.0];    // #00F0FF electric cyan
  let veinDeep = [0.6588, 0.2196, 1.0];    // #A838FF ultraviolet
  if (mode === 1) {
    veinPrimary = [0.8314, 0.6863, 0.2157]; // #D4AF37 24k gold
    veinDeep = [0.8824, 0.0235, 0.1137];    // #E1061D blood crimson
  } else if (mode === 2) {
    veinPrimary = [0.8824, 0.0235, 0.1137];
    veinDeep = [0.8314, 0.6863, 0.2157];
  } else if (mode === 4) {
    veinPrimary = [0.82, 0.94, 1.0];
    veinDeep = [0.42, 0.68, 0.92];
  }

  const wavePhase = ((pathDist * 1.45 - pulseClock) % 1 + 1) % 1;
  const dWave = wavePhase - 0.5;
  const pulse = Math.exp(-dWave * dWave * 46.0) * (0.55 + 0.75 * clamp01(onset));
  const t = clamp01(taper);
  const base = [
    veinDeep[0] + (veinPrimary[0] - veinDeep[0]) * t,
    veinDeep[1] + (veinPrimary[1] - veinDeep[1]) * t,
    veinDeep[2] + (veinPrimary[2] - veinDeep[2]) * t,
  ];
  const mixW = clamp01(pulse * 0.88);
  return [
    Math.min(1, (base[0] * (0.55 + 0.75 * pulse) + (whiteGold[0] - base[0]) * mixW) * gate),
    Math.min(1, (base[1] * (0.55 + 0.75 * pulse) + (whiteGold[1] - base[1]) * mixW) * gate),
    Math.min(1, (base[2] * (0.55 + 0.75 * pulse) + (whiteGold[2] - base[2]) * mixW) * gate),
  ];
}

/**
 * Generates the recursive 3D vascular/mycelium canopy rooted into all 4 corners + outer edges
 * and 12,000 delicate 0.7px spore particles across the entire 1:1 square stage (zero centered ball).
 */
export function buildCybergardenGeometry(seedInit = 0x7c91e34b) {
  let seed = seedInit >>> 0;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // 16 Root Trunks: 8 heavy corner roots (2 per corner (-1,-1), (1,-1), (-1,1), (1,1)) + 8 outer-edge roots
  const rootSpecs = [
    // Bottom-Left (-1, -1) twin trunks arcing along left-vault & bottom-vault
    { x: -1.05, y: -1.05, z: 0.16, angle: 0.62, len: 0.44, width: 4.5, treeId: 0, cornerRoot: true },
    { x: -1.05, y: -1.05, z: -0.10, angle: 0.96, len: 0.42, width: 4.1, treeId: 1, cornerRoot: true },
    // Bottom-Right (+1, -1) twin trunks
    { x: 1.05, y: -1.05, z: 0.16, angle: Math.PI - 0.62, len: 0.44, width: 4.5, treeId: 2, cornerRoot: true },
    { x: 1.05, y: -1.05, z: -0.10, angle: Math.PI - 0.96, len: 0.42, width: 4.1, treeId: 3, cornerRoot: true },
    // Top-Left (-1, +1) twin trunks
    { x: -1.05, y: 1.05, z: 0.14, angle: -0.62, len: 0.44, width: 4.5, treeId: 4, cornerRoot: true },
    { x: -1.05, y: 1.05, z: -0.12, angle: -0.96, len: 0.42, width: 4.1, treeId: 5, cornerRoot: true },
    // Top-Right (+1, +1) twin trunks
    { x: 1.05, y: 1.05, z: 0.14, angle: -Math.PI + 0.62, len: 0.44, width: 4.5, treeId: 6, cornerRoot: true },
    { x: 1.05, y: 1.05, z: -0.12, angle: -Math.PI + 0.96, len: 0.42, width: 4.1, treeId: 7, cornerRoot: true },
    // 8 Outer-edge roots (2 bottom, 2 top, 2 left, 2 right)
    { x: -0.44, y: -1.05, z: 0.08, angle: 1.28, len: 0.36, width: 3.3, treeId: 8, cornerRoot: false },
    { x: 0.44, y: -1.05, z: -0.06, angle: Math.PI - 1.28, len: 0.36, width: 3.3, treeId: 9, cornerRoot: false },
    { x: -0.44, y: 1.05, z: 0.06, angle: -1.28, len: 0.36, width: 3.3, treeId: 10, cornerRoot: false },
    { x: 0.44, y: 1.05, z: -0.08, angle: -Math.PI + 1.28, len: 0.36, width: 3.3, treeId: 11, cornerRoot: false },
    { x: -1.05, y: -0.44, z: -0.05, angle: 0.28, len: 0.36, width: 3.3, treeId: 12, cornerRoot: false },
    { x: -1.05, y: 0.44, z: 0.07, angle: -0.28, len: 0.36, width: 3.3, treeId: 13, cornerRoot: false },
    { x: 1.05, y: -0.44, z: 0.07, angle: Math.PI - 0.28, len: 0.36, width: 3.3, treeId: 14, cornerRoot: false },
    { x: 1.05, y: 0.44, z: -0.05, angle: -Math.PI + 0.28, len: 0.36, width: 3.3, treeId: 15, cornerRoot: false },
  ];

  const curvedBranches = []; // Each entry is a quadratic 3D Bezier curve subdivided into 3 chords
  const subSegments = [];    // [x0,y0,z0, x1,y1,z1, w0,w1, path0,path1, taper, treePhase]
  const tipNodes = [];       // Terminal & mid nodes for cross-linking anastomosis bridges

  const addCurvedBranch = (p0, ctrl, p2, wStart, wEnd, pathStart, pathEnd, taper, treeId) => {
    curvedBranches.push({ p0, ctrl, p2, wStart, wEnd, pathStart, pathEnd, taper, treeId });
    const steps = 3;
    const treePhase = (treeId / 16) + (rand() * 0.08);
    let prev = p0;
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const omt = 1 - t;
      const nx = omt * omt * p0[0] + 2 * omt * t * ctrl[0] + t * t * p2[0];
      const ny = omt * omt * p0[1] + 2 * omt * t * ctrl[1] + t * t * p2[1];
      const nz = omt * omt * p0[2] + 2 * omt * t * ctrl[2] + t * t * p2[2];
      const cur = [nx, ny, nz];
      const t0 = (s - 1) / steps;
      const ws0 = wStart + (wEnd - wStart) * t0;
      const ws1 = wStart + (wEnd - wStart) * t;
      const ps0 = pathStart + (pathEnd - pathStart) * t0;
      const ps1 = pathStart + (pathEnd - pathStart) * t;
      subSegments.push([
        prev[0], prev[1], prev[2],
        cur[0], cur[1], cur[2],
        ws0, ws1, ps0, ps1, taper, treePhase,
      ]);
      prev = cur;
    }
  };

  // BFS queue so branch budget distributes evenly across all 4 corners and all 16 roots
  const queue = [];
  for (const r of rootSpecs) {
    queue.push({
      x: r.x,
      y: r.y,
      z: r.z,
      angle: r.angle,
      dz: (rand() - 0.5) * 0.18,
      len: r.len,
      width: r.width,
      depth: 0,
      path: 0.0,
      treeId: r.treeId,
    });
  }

  const MAX_CURVED_BRANCHES = 1180; // ~3,540 sub-segments -> 21,240 verts (<= 32,000 budget)
  while (queue.length > 0 && curvedBranches.length < MAX_CURVED_BRANCHES - 180) {
    const node = queue.shift();
    let dirX = Math.cos(node.angle);
    let dirY = Math.sin(node.angle);

    // Gentle vaulted-canopy swirl around exact origin so branches weave an open lacy cathedral canopy (ZERO centered ball)
    const nextRawX = node.x + dirX * node.len;
    const nextRawY = node.y + dirY * node.len;
    const distOrigin = Math.hypot(nextRawX, nextRawY);
    let angleAdj = node.angle;
    if (distOrigin < 0.24) {
      const swirlSign = (node.treeId % 2 === 0) ? 1 : -1;
      angleAdj += swirlSign * 0.48 * (1 - distOrigin / 0.24);
      dirX = Math.cos(angleAdj);
      dirY = Math.sin(angleAdj);
    }

    // Soft stage boundary turn-back so tendrils stay richly inside [-1.06, +1.06]^2
    let endX = node.x + dirX * node.len;
    let endY = node.y + dirY * node.len;
    if (Math.abs(endX) > 1.05) endX = Math.sign(endX) * (1.05 - (Math.abs(endX) - 1.05) * 0.45);
    if (Math.abs(endY) > 1.05) endY = Math.sign(endY) * (1.05 - (Math.abs(endY) - 1.05) * 0.45);
    const endZ = Math.max(-0.48, Math.min(0.48, node.z + node.dz + (rand() - 0.5) * 0.14));

    const perpX = -dirY;
    const perpY = dirX;
    const bow = (rand() - 0.5) * node.len * 0.52;
    const ctrl = [
      (node.x + endX) * 0.5 + perpX * bow,
      (node.y + endY) * 0.5 + perpY * bow,
      (node.z + endZ) * 0.5 + (rand() - 0.5) * 0.08,
    ];

    const nextWidth = Math.max(0.52, node.width * (node.depth === 0 ? 0.72 : 0.70));
    const nextPath = Math.min(1.0, node.path + (0.18 + 0.02 * node.depth));
    const taperNorm = clamp01((node.width - 0.52) / 4.0);

    addCurvedBranch(
      [node.x, node.y, node.z],
      ctrl,
      [endX, endY, endZ],
      node.width,
      nextWidth,
      node.path,
      nextPath,
      taperNorm,
      node.treeId,
    );

    if (node.depth >= 2) {
      tipNodes.push({ x: endX, y: endY, z: endZ, width: nextWidth, path: nextPath, treeId: node.treeId });
    }

    if (node.depth <= 1) {
      // Sprout delicate lateral rootlet capillaries directly in the corner/edge root zone for lush 4-corner coverage
      for (let rf = -1; rf <= 1; rf += 2) {
        const latAng = angleAdj + rf * (0.75 + 0.35 * rand());
        const latLen = node.len * (0.48 + 0.20 * rand());
        const lx = Math.max(-1.05, Math.min(1.05, node.x + (endX - node.x) * 0.45 + Math.cos(latAng) * latLen));
        const ly = Math.max(-1.05, Math.min(1.05, node.y + (endY - node.y) * 0.45 + Math.sin(latAng) * latLen));
        const lz = Math.max(-0.45, Math.min(0.45, node.z + (rand() - 0.5) * 0.14));
        const sx0 = node.x + (endX - node.x) * 0.45;
        const sy0 = node.y + (endY - node.y) * 0.45;
        const sz0 = node.z + (endZ - node.z) * 0.45;
        const lCtrl = [
          (sx0 + lx) * 0.5 + (rand() - 0.5) * 0.10,
          (sy0 + ly) * 0.5 + (rand() - 0.5) * 0.10,
          (sz0 + lz) * 0.5,
        ];
        addCurvedBranch(
          [sx0, sy0, sz0],
          lCtrl,
          [lx, ly, lz],
          Math.max(0.75, node.width * 0.46),
          0.54,
          node.path + 0.08,
          Math.min(1.0, node.path + 0.32),
          0.25,
          node.treeId,
        );
      }
    }

    if (node.depth < 5) {
      const childCount = node.depth === 0 ? 3 : (node.depth <= 3 ? 2 : (rand() < 0.65 ? 2 : 1));
      const baseSpread = node.depth === 0 ? 0.46 : (0.34 + 0.05 * node.depth);
      for (let c = 0; c < childCount; c += 1) {
        const slotOffset = childCount === 3
          ? (c - 1) * baseSpread
          : childCount === 2
            ? (c === 0 ? -1 : 1) * baseSpread * (0.78 + 0.44 * rand())
            : (rand() - 0.5) * 0.45;
        queue.push({
          x: endX,
          y: endY,
          z: endZ,
          angle: angleAdj + slotOffset + (rand() - 0.5) * 0.16,
          dz: node.dz * 0.6 + (rand() - 0.5) * 0.16,
          len: node.len * (0.74 + 0.12 * rand()),
          width: nextWidth,
          depth: node.depth + 1,
          path: nextPath,
          treeId: node.treeId,
        });
      }
    }
  }

  // Anastomosis Cross-Linking Pass: weave curved 1px neural hyphae bridges between branches from DIFFERENT corner/edge roots
  const usedTips = new Uint8Array(tipNodes.length);
  let crossLinks = 0;
  for (let i = 0; i < tipNodes.length && curvedBranches.length < MAX_CURVED_BRANCHES; i += 1) {
    if (usedTips[i]) continue;
    const a = tipNodes[i];
    let bestJ = -1;
    let bestDist = 0.44;
    for (let j = i + 1; j < tipNodes.length; j += 1) {
      if (usedTips[j]) continue;
      const b = tipNodes[j];
      if (b.treeId === a.treeId) continue;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > 0.10 && d < bestDist) {
        bestDist = d;
        bestJ = j;
      }
    }
    if (bestJ >= 0) {
      const b = tipNodes[bestJ];
      usedTips[i] = 1;
      usedTips[bestJ] = 1;
      const midX = (a.x + b.x) * 0.5 + (rand() - 0.5) * 0.12;
      const midY = (a.y + b.y) * 0.5 + (rand() - 0.5) * 0.12;
      const midZ = (a.z + b.z) * 0.5 + (rand() - 0.5) * 0.14;
      const wLink = Math.max(0.50, Math.min(1.05, (a.width + b.width) * 0.42));
      addCurvedBranch(
        [a.x, a.y, a.z],
        [midX, midY, midZ],
        [b.x, b.y, b.z],
        wLink,
        wLink,
        Math.min(a.path, b.path),
        1.0,
        0.12,
        a.treeId,
      );
      crossLinks += 1;
    }
  }

  // Pack 6 vertices per sub-segment (11 floats/vert):
  // a_p0 (vec3), a_p1 (vec3), a_meta (vec3: side, endSel, halfWidthPx), a_vein (vec2: pathDist, packedTaperPhase)
  const floatsPerVert = 12;
  const veinData = new Float32Array(subSegments.length * 6 * floatsPerVert);
  const quadCorners = [
    [-1, 0], [1, 0], [-1, 1],
    [-1, 1], [1, 0], [1, 1],
  ];
  let ptr = 0;
  for (let i = 0; i < subSegments.length; i += 1) {
    const [x0, y0, z0, x1, y1, z1, w0, w1, path0, path1, taper, treePhase] = subSegments[i];
    for (let c = 0; c < 6; c += 1) {
      const [side, endSel] = quadCorners[c];
      veinData[ptr] = x0;
      veinData[ptr + 1] = y0;
      veinData[ptr + 2] = z0;
      veinData[ptr + 3] = x1;
      veinData[ptr + 4] = y1;
      veinData[ptr + 5] = z1;
      veinData[ptr + 6] = side;
      veinData[ptr + 7] = endSel;
      veinData[ptr + 8] = endSel < 0.5 ? w0 : w1;
      veinData[ptr + 9] = endSel < 0.5 ? path0 : path1;
      veinData[ptr + 10] = taper;
      veinData[ptr + 11] = treePhase;
      ptr += floatsPerVert;
    }
  }

  // Build 12,000 delicate 0.7px spore particles anchored across all 4 corners + cross-linked canopy (zero centered ball)
  const sporeData = new Float32Array(CANOPY_SPORE_COUNT * 4); // x, y, z, seedPhase
  const branchCount = curvedBranches.length;
  const cornerBranches = curvedBranches.filter(
    (br) => (Math.abs(br.p0[0]) > 0.58 && Math.abs(br.p0[1]) > 0.58) || (Math.abs(br.p2[0]) > 0.58 && Math.abs(br.p2[1]) > 0.58),
  );
  for (let i = 0; i < CANOPY_SPORE_COUNT; i += 1) {
    const base = i * 4;
    if (i < 3600 && cornerBranches.length > 0) {
      // Rich spore cloud around all 4 corner vascular root fans
      const br = cornerBranches[i % cornerBranches.length];
      const t = rand();
      const omt = 1 - t;
      const bx = omt * omt * br.p0[0] + 2 * omt * t * br.ctrl[0] + t * t * br.p2[0];
      const by = omt * omt * br.p0[1] + 2 * omt * t * br.ctrl[1] + t * t * br.p2[1];
      const bz = omt * omt * br.p0[2] + 2 * omt * t * br.ctrl[2] + t * t * br.p2[2];
      const spread = 0.02 + 0.095 * rand();
      const ang = rand() * Math.PI * 2;
      sporeData[base] = Math.max(-1.05, Math.min(1.05, bx + Math.cos(ang) * spread));
      sporeData[base + 1] = Math.max(-1.05, Math.min(1.05, by + Math.sin(ang) * spread));
      sporeData[base + 2] = bz + (rand() - 0.5) * 0.14;
      sporeData[base + 3] = rand();
    } else if (i < 10200 && branchCount > 0) {
      const br = curvedBranches[(i * 7 + Math.floor(rand() * 13)) % branchCount];
      const t = rand();
      const omt = 1 - t;
      const bx = omt * omt * br.p0[0] + 2 * omt * t * br.ctrl[0] + t * t * br.p2[0];
      const by = omt * omt * br.p0[1] + 2 * omt * t * br.ctrl[1] + t * t * br.p2[1];
      const bz = omt * omt * br.p0[2] + 2 * omt * t * br.ctrl[2] + t * t * br.p2[2];
      const spread = 0.025 + 0.085 * rand();
      const ang = rand() * Math.PI * 2;
      let sx = bx + Math.cos(ang) * spread;
      let sy = by + Math.sin(ang) * spread;
      const r0 = Math.hypot(sx, sy);
      if (r0 < 0.19) {
        const push = 0.21 / Math.max(r0, 1e-3);
        sx *= push;
        sy *= push;
      }
      sporeData[base] = sx;
      sporeData[base + 1] = sy;
      sporeData[base + 2] = bz + (rand() - 0.5) * 0.14;
      sporeData[base + 3] = rand();
    } else {
      // Outer corner & canopy ambient spores (repelled gently from exact (0,0) so zero central ball forms)
      let sx = (rand() * 2 - 1) * 1.05;
      let sy = (rand() * 2 - 1) * 1.05;
      const r0 = Math.hypot(sx, sy);
      if (r0 < 0.24) {
        const push = 0.26 / Math.max(r0, 1e-3);
        sx *= push;
        sy *= push;
      }
      sporeData[base] = sx;
      sporeData[base + 1] = sy;
      sporeData[base + 2] = (rand() - 0.5) * 0.6;
      sporeData[base + 3] = rand();
    }
  }

  return {
    veinData,
    veinVertexCount: subSegments.length * 6,
    curvedBranchCount: curvedBranches.length,
    subSegmentCount: subSegments.length,
    crossLinkCount: crossLinks,
    rootCount: rootSpecs.length,
    cornerRootCount: rootSpecs.filter((r) => r.cornerRoot).length,
    sporeData,
    sporeCount: CANOPY_SPORE_COUNT,
  };
}

const CANOPY_COLOR_GLSL = `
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

void canopyPaletteColors(int mode, out vec3 whiteGold, out vec3 electricCyan, out vec3 ultraviolet) {
  whiteGold = vec3(1.0, 0.9647, 0.8392);    // #FFF6D6 blazing white-gold
  electricCyan = vec3(0.0, 0.9412, 1.0);    // #00F0FF electric cyan
  ultraviolet = vec3(0.6588, 0.2196, 1.0);  // #A838FF ultraviolet
  if (mode == 1) {
    electricCyan = vec3(0.8314, 0.6863, 0.2157); // #D4AF37 24k gold
    ultraviolet = vec3(0.8824, 0.0235, 0.1137);  // #E1061D blood crimson
  } else if (mode == 2) {
    electricCyan = vec3(0.8824, 0.0235, 0.1137);
    ultraviolet = vec3(0.8314, 0.6863, 0.2157);
  } else if (mode == 3) {
    electricCyan = vec3(0.0, 0.96, 0.86);
    ultraviolet = vec3(0.76, 0.18, 1.0);
  } else if (mode == 4) {
    whiteGold = vec3(1.0, 1.0, 1.0);
    electricCyan = vec3(0.80, 0.93, 1.0);
    ultraviolet = vec3(0.38, 0.64, 0.90);
  }
}
`;

const VEIN_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;

layout(location = 0) in vec3 a_p0;
layout(location = 1) in vec3 a_p1;
layout(location = 2) in vec4 a_meta; // x = side, y = endSel, z = halfWidthPx, w = pathDist
layout(location = 3) in vec2 a_vein; // x = taper, y = treePhase

uniform vec2 u_resolution;
uniform float u_aspect;
uniform float u_time;
uniform float u_bass;
uniform float u_mid;
uniform float u_onset;
uniform float u_camYaw;
uniform float u_camPitch;
uniform float u_camRoll;
uniform sampler2D u_audioTex;

out float v_across;
out float v_pathDist;
out float v_taper;
out float v_treePhase;
out float v_fftAmp;

vec2 projectCanopyStage(vec3 p, float pathDist, float fftAmp) {
  // Keep corner roots (pathDist == 0) firmly anchored into (-1,-1), (1,-1), (-1,1), (1,1) while interior canopy sways in 3D
  float swayMask = smoothstep(0.0, 0.35, pathDist);
  vec3 wp = p;
  wp.x += swayMask * 0.024 * sin(u_time * 1.15 + p.y * 4.2 + p.z * 3.0) * (0.5 + 0.8 * u_mid);
  wp.y += swayMask * 0.024 * cos(u_time * 1.05 + p.x * 4.2 - p.z * 3.0) * (0.5 + 0.8 * u_mid);
  wp.z += swayMask * 0.055 * sin(u_time * 1.5 + (p.x + p.y) * 3.2) * (0.4 + 0.9 * u_bass + 0.5 * fftAmp);

  // Subtle 3D depth parallax tilting interior canopy without detaching corner trunks
  float px = wp.x + wp.z * sin(u_camYaw) * 0.28 * swayMask;
  float py = wp.y + wp.z * sin(u_camPitch) * 0.28 * swayMask;
  float cr = cos(u_camRoll * swayMask);
  float sr = sin(u_camRoll * swayMask);
  vec2 rot = vec2(px * cr - py * sr, px * sr + py * cr);
  float persp = 1.0 / max(0.55, 1.0 - wp.z * 0.24 * swayMask);
  return rot * mix(1.0, persp, swayMask * 0.65);
}

void main() {
  float side = a_meta.x;
  float endSel = a_meta.y;
  float halfWidthPx = a_meta.z;
  float pathDist = a_meta.w;
  float taper = a_vein.x;
  float treePhase = a_vein.y;

  float fft = texture(u_audioTex, vec2(clamp(fract(treePhase) * 0.82 + 0.02, 0.02, 0.96), 0.25)).r;
  vec2 n0 = projectCanopyStage(a_p0, clamp(pathDist - 0.04, 0.0, 1.0), fft);
  vec2 n1 = projectCanopyStage(a_p1, pathDist, fft);

  vec2 res = max(u_resolution, vec2(2.0));
  vec2 s0 = n0 * 0.5 * res;
  vec2 s1 = n1 * 0.5 * res;
  vec2 seg = s1 - s0;
  float segLen = length(seg);
  vec2 dir = segLen > 1e-3 ? (seg / segLen) : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);

  float pulseSwell = 1.0 + 0.24 * u_onset * taper + 0.16 * u_bass * taper;
  float hw = max(0.52, halfWidthPx * pulseSwell);
  vec2 baseNdc = mix(n0, n1, endSel);
  // 0.65px longitudinal overlap keeps curved Bezier joints watertight with zero pinholes
  vec2 offsetNdc = (perp * (side * hw) + dir * ((endSel - 0.5) * 0.85)) * (2.0 / res);

  gl_Position = vec4(baseNdc + offsetNdc, 0.1, 1.0);
  v_across = side;
  v_pathDist = pathDist;
  v_taper = taper;
  v_treePhase = treePhase;
  v_fftAmp = fft;
}
`;

const VEIN_FRAG = `#version 300 es
precision highp float;

uniform float u_time;
uniform float u_pulseClock;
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
in float v_pathDist;
in float v_taper;
in float v_treePhase;
in float v_fftAmp;
out vec4 fragColor;

${CANOPY_COLOR_GLSL}

void main() {
  float d = abs(v_across);
  float fw = clamp(fwidth(d), 0.05, 0.42);
  float edgeAA = 1.0 - smoothstep(1.0 - fw, 1.0, d);
  float coreFilament = 1.0 - smoothstep(0.0, 0.54, d);

  vec3 whiteGold = vec3(0.0);
  vec3 electricCyan = vec3(0.0);
  vec3 ultraviolet = vec3(0.0);
  canopyPaletteColors(u_paletteMode, whiteGold, electricCyan, ultraviolet);

  // Two harmonic inward-racing action-potential wave trains traveling from corner trunks (0.0) -> fine canopy tips (1.0)
  float waveA = fract(v_pathDist * 1.45 - u_pulseClock - v_treePhase);
  float waveB = fract(v_pathDist * 2.70 - u_pulseClock * 1.35 + v_treePhase * 1.7);
  float surgeA = exp(-pow(waveA - 0.5, 2.0) * 48.0);
  float surgeB = exp(-pow(waveB - 0.5, 2.0) * 64.0) * 0.65;
  float energyPulse = (surgeA + surgeB) * (0.52 + 0.88 * u_onset + 0.62 * u_bass + 0.55 * v_fftAmp);

  // Ultraviolet fine capillaries -> Electric Cyan vascular veins -> Blazing White-Gold pulse heads & trunk cores
  vec3 structuralVein = mix(ultraviolet, electricCyan, clamp(v_taper * 0.85 + 0.25 * v_fftAmp, 0.0, 1.0));
  float hotMix = clamp(0.34 * coreFilament * v_taper + energyPulse * (0.55 + 0.45 * coreFilament), 0.0, 1.0);
  vec3 col = mix(structuralVein, whiteGold, hotMix);

  float liveTurns = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed - v_pathDist * 0.20) + 0.045 * u_onset + 0.025 * u_bass
    : 0.0);
  if (abs(liveTurns) > 0.001) {
    col = hueRotateSat(col, liveTurns);
  }

  float lumDrive = (0.48 + 0.36 * v_taper + 0.48 * v_fftAmp + 0.92 * energyPulse + 0.20 * u_high)
    * clamp(0.92 + 0.20 * u_gain, 0.5, 1.45) * u_gate;
  float alpha = edgeAA * clamp(0.76 + 0.24 * coreFilament + 0.25 * energyPulse, 0.0, 1.0);
  fragColor = vec4(min(col * lumDrive, vec3(1.0)) * alpha, alpha * u_gate);
}
`;

const SPORE_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;

layout(location = 0) in vec4 a_spore; // x, y, z, seed

uniform float u_time;
uniform float u_pulseClock;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_onset;
uniform float u_camYaw;
uniform float u_camPitch;
uniform sampler2D u_audioTex;

out float v_sporeSeed;
out float v_sporeGlow;
out float v_cornerDist;

void main() {
  float s = a_spore.w;
  float fft = texture(u_audioTex, vec2(clamp(s * 0.90 + 0.02, 0.02, 0.98), 0.25)).r;

  // Gentle 3D bioluminescent curl drift (never clumping at center)
  float driftX = 0.036 * sin(u_time * 0.65 + a_spore.y * 4.5 + s * 19.0)
    + 0.014 * cos(u_time * 1.4 + a_spore.z * 6.0);
  float driftY = 0.036 * cos(u_time * 0.58 + a_spore.x * 4.5 - s * 23.0)
    + 0.014 * sin(u_time * 1.3 - a_spore.z * 6.0);
  float pz = a_spore.z + 0.06 * sin(u_time * 0.9 + s * 31.0);

  vec2 pos = vec2(
    a_spore.x + driftX + pz * sin(u_camYaw) * 0.18,
    a_spore.y + driftY + pz * sin(u_camPitch) * 0.18
  );

  // Inward radial wave from the 4 corners igniting spores as vein pulses pass
  float rFromOrigin = length(pos);
  float inwardDist = clamp(1.42 - rFromOrigin, 0.0, 1.42) / 1.42;
  float sporeWave = exp(-pow(fract(inwardDist * 1.45 - u_pulseClock - s * 0.22) - 0.5, 2.0) * 38.0);
  float twinkle = 0.5 + 0.5 * sin(u_time * (3.2 + 4.5 * s) + s * 62.83);

  gl_Position = vec4(pos, 0.05, 1.0);
  // Delicate 0.7px effective radius pinpoint spore (1.4px..1.9px quad diameter with tight radial disc)
  gl_PointSize = clamp(1.42 + 0.48 * fft + 0.35 * sporeWave * u_onset, 1.35, 2.15);
  v_sporeSeed = s;
  v_sporeGlow = (0.34 + 0.52 * twinkle + 0.75 * fft + 0.85 * sporeWave * (0.5 + u_onset + 0.5 * u_high));
  v_cornerDist = inwardDist;
}
`;

const SPORE_FRAG = `#version 300 es
precision highp float;

uniform float u_time;
uniform float u_bass;
uniform float u_onset;
uniform float u_gain;
uniform float u_gate;
uniform float u_hueShift;
uniform float u_hueCycleSpeed;
uniform int u_paletteMode;

in float v_sporeSeed;
in float v_sporeGlow;
in float v_cornerDist;
out vec4 fragColor;

${CANOPY_COLOR_GLSL}

void main() {
  float r = length(gl_PointCoord - vec2(0.5));
  // Crisp 0.7px pinpoint disc (zero blurry fog halo)
  float pinpoint = 1.0 - smoothstep(0.08, 0.46, r);

  vec3 whiteGold = vec3(0.0);
  vec3 electricCyan = vec3(0.0);
  vec3 ultraviolet = vec3(0.0);
  canopyPaletteColors(u_paletteMode, whiteGold, electricCyan, ultraviolet);

  vec3 baseTone = v_sporeSeed < 0.38
    ? electricCyan
    : (v_sporeSeed < 0.76 ? ultraviolet : whiteGold);
  vec3 col = mix(baseTone, whiteGold, clamp(0.32 * v_sporeGlow, 0.0, 0.85));

  float liveTurns = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed - v_cornerDist * 0.18) + 0.045 * u_onset + 0.025 * u_bass
    : 0.0);
  if (abs(liveTurns) > 0.001) {
    col = hueRotateSat(col, liveTurns);
  }

  float energy = pinpoint * clamp(v_sporeGlow * (0.82 + 0.18 * u_gain), 0.0, 1.25) * u_gate;
  fragColor = vec4(min(col * energy, vec3(1.0)), energy);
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

export class CybergardenCanopy {
  constructor(gl) {
    this.id = CYBERGARDEN_SCENE_ID;
    this.gl = gl;
    this.ready = false;
    this.time = 0;
    this.pulseClock = 0;
    this.geom = buildCybergardenGeometry();
    this.init();
  }

  init() {
    const gl = this.gl;
    if (!gl) return;
    this.dispose();

    this.veinProg = linkProgram(gl, VEIN_VERT, VEIN_FRAG, "cybergarden-vein");
    this.sporeProg = linkProgram(gl, SPORE_VERT, SPORE_FRAG, "cybergarden-spore");

    this.veinVao = gl.createVertexArray();
    this.veinVbo = gl.createBuffer();
    gl.bindVertexArray(this.veinVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.veinVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.geom.veinData, gl.STATIC_DRAW);
    const stride = 12 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 40);

    this.sporeVao = gl.createVertexArray();
    this.sporeVbo = gl.createBuffer();
    gl.bindVertexArray(this.sporeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sporeVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.geom.sporeData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.veinLoc = {
      resolution: gl.getUniformLocation(this.veinProg, "u_resolution"),
      aspect: gl.getUniformLocation(this.veinProg, "u_aspect"),
      time: gl.getUniformLocation(this.veinProg, "u_time"),
      pulseClock: gl.getUniformLocation(this.veinProg, "u_pulseClock"),
      bass: gl.getUniformLocation(this.veinProg, "u_bass"),
      mid: gl.getUniformLocation(this.veinProg, "u_mid"),
      high: gl.getUniformLocation(this.veinProg, "u_high"),
      onset: gl.getUniformLocation(this.veinProg, "u_onset"),
      gain: gl.getUniformLocation(this.veinProg, "u_gain"),
      gate: gl.getUniformLocation(this.veinProg, "u_gate"),
      camYaw: gl.getUniformLocation(this.veinProg, "u_camYaw"),
      camPitch: gl.getUniformLocation(this.veinProg, "u_camPitch"),
      camRoll: gl.getUniformLocation(this.veinProg, "u_camRoll"),
      hueShift: gl.getUniformLocation(this.veinProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.veinProg, "u_hueCycleSpeed"),
      paletteMode: gl.getUniformLocation(this.veinProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.veinProg, "u_audioTex"),
    };
    this.sporeLoc = {
      time: gl.getUniformLocation(this.sporeProg, "u_time"),
      pulseClock: gl.getUniformLocation(this.sporeProg, "u_pulseClock"),
      bass: gl.getUniformLocation(this.sporeProg, "u_bass"),
      mid: gl.getUniformLocation(this.sporeProg, "u_mid"),
      high: gl.getUniformLocation(this.sporeProg, "u_high"),
      onset: gl.getUniformLocation(this.sporeProg, "u_onset"),
      gain: gl.getUniformLocation(this.sporeProg, "u_gain"),
      gate: gl.getUniformLocation(this.sporeProg, "u_gate"),
      camYaw: gl.getUniformLocation(this.sporeProg, "u_camYaw"),
      camPitch: gl.getUniformLocation(this.sporeProg, "u_camPitch"),
      hueShift: gl.getUniformLocation(this.sporeProg, "u_hueShift"),
      hueCycleSpeed: gl.getUniformLocation(this.sporeProg, "u_hueCycleSpeed"),
      paletteMode: gl.getUniformLocation(this.sporeProg, "u_paletteMode"),
      audioTex: gl.getUniformLocation(this.sporeProg, "u_audioTex"),
    };
    this.ready = true;
  }

  resize() {
    // Direct targetFramebuffer rendering; zero offscreen FBO allocation.
  }

  render({
    audioTexture = null,
    frame,
    width,
    height,
    emission = 1,
    cleanGate = 1,
    hueShift = 0,
    hueCycleSpeed = 0,
    gain = 1,
    palette = "true-neon",
    cameraMode = "orbit-3d",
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
    // Inward vein energy pulses surge sharply on beat transients
    this.pulseClock = (this.pulseClock + dt * (0.36 + 1.55 * onset + 0.65 * bass) * gate) % 1024;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    try {
      if (gate <= 0.001) return;

      const aspect = width / Math.max(height, 1);
      const paletteMode = resolveCanopyPaletteMode(palette);
      const staticCam = cameraMode === "static";
      const camYaw = staticCam ? 0.0 : 0.32 * Math.sin(this.time * 0.27);
      const camPitch = staticCam ? 0.0 : 0.28 * Math.cos(this.time * 0.21);
      const camRoll = staticCam ? 0.0 : (cameraMode === "beat-bank" ? 0.06 * Math.sin(this.time * 0.45) + 0.05 * onset : 0.025 * Math.sin(this.time * 0.19));

      if (audioTexture) {
        gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, audioTexture);
      }

      // Pass 1: Recursive corner-rooted 3D vascular/mycelium tree network & cross-linked 1px capillaries
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.veinProg);
      gl.uniform2f(this.veinLoc.resolution, width, height);
      gl.uniform1f(this.veinLoc.aspect, aspect);
      gl.uniform1f(this.veinLoc.time, this.time);
      gl.uniform1f(this.veinLoc.pulseClock, this.pulseClock);
      gl.uniform1f(this.veinLoc.bass, bass);
      gl.uniform1f(this.veinLoc.mid, mid);
      gl.uniform1f(this.veinLoc.high, high);
      gl.uniform1f(this.veinLoc.onset, onset);
      gl.uniform1f(this.veinLoc.gain, gain);
      gl.uniform1f(this.veinLoc.gate, gate);
      gl.uniform1f(this.veinLoc.camYaw, camYaw);
      gl.uniform1f(this.veinLoc.camPitch, camPitch);
      gl.uniform1f(this.veinLoc.camRoll, camRoll);
      gl.uniform1f(this.veinLoc.hueShift, hueShift);
      gl.uniform1f(this.veinLoc.hueCycleSpeed, hueCycleSpeed);
      gl.uniform1i(this.veinLoc.paletteMode, paletteMode);
      gl.uniform1i(this.veinLoc.audioTex, AUDIO_TEX_UNIT);
      gl.bindVertexArray(this.veinVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.geom.veinVertexCount);

      // Pass 2: 12,000 delicate 0.7px bioluminescent spore particles
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.sporeProg);
      gl.uniform1f(this.sporeLoc.time, this.time);
      gl.uniform1f(this.sporeLoc.pulseClock, this.pulseClock);
      gl.uniform1f(this.sporeLoc.bass, bass);
      gl.uniform1f(this.sporeLoc.mid, mid);
      gl.uniform1f(this.sporeLoc.high, high);
      gl.uniform1f(this.sporeLoc.onset, onset);
      gl.uniform1f(this.sporeLoc.gain, gain);
      gl.uniform1f(this.sporeLoc.gate, gate);
      gl.uniform1f(this.sporeLoc.camYaw, camYaw);
      gl.uniform1f(this.sporeLoc.camPitch, camPitch);
      gl.uniform1f(this.sporeLoc.hueShift, hueShift);
      gl.uniform1f(this.sporeLoc.hueCycleSpeed, hueCycleSpeed);
      gl.uniform1i(this.sporeLoc.paletteMode, paletteMode);
      gl.uniform1i(this.sporeLoc.audioTex, AUDIO_TEX_UNIT);
      gl.bindVertexArray(this.sporeVao);
      gl.drawArrays(gl.POINTS, 0, this.geom.sporeCount);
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
    if (this.veinProg) gl.deleteProgram(this.veinProg);
    if (this.sporeProg) gl.deleteProgram(this.sporeProg);
    if (this.veinVao) gl.deleteVertexArray(this.veinVao);
    if (this.veinVbo) gl.deleteBuffer(this.veinVbo);
    if (this.sporeVao) gl.deleteVertexArray(this.sporeVao);
    if (this.sporeVbo) gl.deleteBuffer(this.sporeVbo);
    this.veinProg = null;
    this.sporeProg = null;
    this.veinVao = null;
    this.veinVbo = null;
    this.sporeVao = null;
    this.sporeVbo = null;
    this.ready = false;
  }
}
