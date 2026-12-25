/**
 * ZUR v9.0-C — Boot-Time 2D Euclidean Distance Transform Brand SDF Baker (`src/render/BrandSdfBaker.js`)
 *
 * Rasterizes the AI: UNDERGROUND Pirate Radio Broadcast Tower (`x = 0`, `y in [-0.36, +0.68]`)
 * and lower-third brutalist `"AI: UNDERGROUND"` typography (`y = -0.58`) onto an offscreen
 * `512x512` 2D Canvas at boot (with a deterministic software vector fallback for headless Node tests),
 * executes linear-time `O(N)` Felzenszwalb-Huttenlocher separable 1D/2D exact squared EDT (~4 ms JS,
 * 0 boot FBOs, 1.0 MB persistent VRAM), and packs `uBrandSDF` (`512x512 RGBA8`, `GL_LINEAR`, `GL_CLAMP_TO_EDGE`):
 *   - `.r`: Normalized Signed Distance `0.5 + 0.5 * clamp(d / (size * 0.12), -1.0, 1.0)` (`< 0.5` inside, `> 0.5` outside)
 *   - `.g`: Analytic outward unit normal X `nx * 0.5 + 0.5` (eliminates 4 neighbor taps/px in shaders)
 *   - `.b`: Analytic outward unit normal Y `ny * 0.5 + 0.5` (in WebGL bottom-up `iso` coordinates)
 *   - `.a`: Radial Spire Beacon Emitter Mask `max(0.0, 1.0 - distToSpire / (size * 0.18))`
 *
 * Aspect-safe isotropic sampling in `#version 300 es`:
 *   vec2 iso = (2.0 * gl_FragCoord.xy - uTexSize.xy) / min(uTexSize.x, uTexSize.y);
 *   vec2 brandUv = clamp(iso * 0.5 + 0.5, 0.001, 0.999);
 */

export const BRAND_SDF_SIZE = 512;
export const BRAND_SDF_TEX_UNIT = 5; // gl.TEXTURE5 -> uBrandSDF = 5
export const BRAND_SDF_SPREAD_FRAC = 0.12;
export const BRAND_SPIRE_RADIUS_FRAC = 0.18;

export const TOWER_X = 0.0;
export const TOWER_Y_MIN = -0.36;
export const TOWER_Y_MAX = 0.68;
export const BRAND_TEXT = "AI: UNDERGROUND";
export const BRAND_TEXT_Y = -0.58;
export const SPIRE_BEACON_ISO = Object.freeze([0.0, 0.65]);

const EDT_INF = 1e20;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Pure JS mirror of the aspect-safe min-axis isotropic shader coordinate formula:
 *   vec2 iso = (2.0 * gl_FragCoord.xy - uTexSize.xy) / min(uTexSize.x, uTexSize.y);
 */
export function brandIsoCoords(fragX, fragY, width, height) {
  const minDim = Math.max(1, Math.min(width, height));
  const ix = (2.0 * fragX - width) / minDim;
  const iy = (2.0 * fragY - height) / minDim;
  return [ix, iy];
}

export function brandUvFromIso(isoX, isoY) {
  return [
    clamp(isoX * 0.5 + 0.5, 0.001, 0.999),
    clamp(isoY * 0.5 + 0.5, 0.001, 0.999),
  ];
}

/**
 * Exact 1D squared Euclidean Distance Transform (Felzenszwalb & Huttenlocher 2012):
 *   D[q] = min_{0 <= p < length} ((q - p)^2 + f[p])
 * Operates in-place on `grid[offset + q * stride]` using pre-allocated typed scratch buffers.
 */
export function edt1D(
  grid,
  offset,
  stride,
  length,
  scratchF = new Float64Array(length),
  scratchV = new Int32Array(length),
  scratchZ = new Float64Array(length + 1),
) {
  if (length <= 0) return;
  for (let q = 0; q < length; q += 1) {
    scratchF[q] = grid[offset + q * stride];
  }
  scratchV[0] = 0;
  scratchZ[0] = -EDT_INF;
  scratchZ[1] = EDT_INF;
  let k = 0;

  for (let q = 1; q < length; q += 1) {
    const fq = scratchF[q];
    const q2 = q * q;
    let vk = scratchV[k];
    let s = ((fq + q2) - (scratchF[vk] + vk * vk)) / (2 * (q - vk));
    while (s <= scratchZ[k]) {
      k -= 1;
      vk = scratchV[k];
      s = ((fq + q2) - (scratchF[vk] + vk * vk)) / (2 * (q - vk));
    }
    k += 1;
    scratchV[k] = q;
    scratchZ[k] = s;
    scratchZ[k + 1] = EDT_INF;
  }

  k = 0;
  for (let q = 0; q < length; q += 1) {
    while (scratchZ[k + 1] < q) k += 1;
    const vk = scratchV[k];
    const dx = q - vk;
    grid[offset + q * stride] = dx * dx + scratchF[vk];
  }
}

/**
 * Exact 2D separable squared Euclidean Distance Transform over a `width x height` Float64Array / Float32Array grid.
 * Grid entries are `0` at seed/feature pixels and `EDT_INF` (`1e20`) elsewhere.
 */
export function edt2D(grid, width, height) {
  const maxDim = Math.max(width, height);
  const scratchF = new Float64Array(maxDim);
  const scratchV = new Int32Array(maxDim);
  const scratchZ = new Float64Array(maxDim + 1);

  for (let x = 0; x < width; x += 1) {
    edt1D(grid, x, width, height, scratchF, scratchV, scratchZ);
  }
  for (let y = 0; y < height; y += 1) {
    edt1D(grid, y * width, 1, width, scratchF, scratchV, scratchZ);
  }
  return grid;
}

// Chamfered architectural vector strokes in [0..1]x[0..1] (y=0 bottom, y=1 top) for deterministic fallback & crisp emblem reinforcement
const GLYPH_STROKES = Object.freeze({
  A: [[0.05, 0, 0.50, 1], [0.50, 1, 0.95, 0], [0.20, 0.36, 0.80, 0.36]],
  I: [[0.18, 1, 0.82, 1], [0.50, 1, 0.50, 0], [0.18, 0, 0.82, 0]],
  ":": [[0.42, 0.70, 0.58, 0.70], [0.50, 0.64, 0.50, 0.76], [0.42, 0.24, 0.58, 0.24], [0.50, 0.18, 0.50, 0.30]],
  " ": [],
  U: [[0.08, 1, 0.08, 0.24], [0.08, 0.24, 0.30, 0], [0.30, 0, 0.70, 0], [0.70, 0, 0.92, 0.24], [0.92, 0.24, 0.92, 1]],
  N: [[0.08, 0, 0.08, 1], [0.08, 1, 0.92, 0], [0.92, 0, 0.92, 1]],
  D: [[0.08, 0, 0.08, 1], [0.08, 1, 0.64, 1], [0.64, 1, 0.92, 0.74], [0.92, 0.74, 0.92, 0.26], [0.92, 0.26, 0.64, 0], [0.64, 0, 0.08, 0]],
  E: [[0.90, 1, 0.08, 1], [0.08, 1, 0.08, 0], [0.08, 0, 0.90, 0], [0.08, 0.52, 0.76, 0.52]],
  R: [[0.08, 0, 0.08, 1], [0.08, 1, 0.70, 1], [0.70, 1, 0.92, 0.80], [0.92, 0.80, 0.92, 0.62], [0.92, 0.62, 0.70, 0.50], [0.70, 0.50, 0.08, 0.50], [0.54, 0.50, 0.92, 0]],
  G: [[0.90, 0.80, 0.70, 1], [0.70, 1, 0.30, 1], [0.30, 1, 0.08, 0.76], [0.08, 0.76, 0.08, 0.24], [0.08, 0.24, 0.30, 0], [0.30, 0, 0.74, 0], [0.74, 0, 0.92, 0.22], [0.92, 0.22, 0.92, 0.48], [0.92, 0.48, 0.52, 0.48]],
  O: [[0.30, 1, 0.70, 1], [0.70, 1, 0.92, 0.76], [0.92, 0.76, 0.92, 0.24], [0.92, 0.24, 0.70, 0], [0.70, 0, 0.30, 0], [0.30, 0, 0.08, 0.24], [0.08, 0.24, 0.08, 0.76], [0.08, 0.76, 0.30, 1]],
});

/**
 * Generates the deterministic Pirate Radio Broadcast Tower (`x = 0`, `y in [-0.36, +0.68]`)
 * segment list `[x0, y0, x1, y1, radiusIso]` in `[-1..+1]^2` isotropic coordinates (`+y` up).
 */
export function buildPirateTowerSegments() {
  const segs = [];
  const add = (x0, y0, x1, y1, r) => {
    segs.push([x0, y0, x1, y1, r]);
  };

  // Concave hyperbolic 8-tier pirate radio truss from y = -0.36 (base) to y = +0.50 (upper deck)
  const tiers = 8;
  const ys = [];
  const ws = [];
  for (let t = 0; t <= tiers; t += 1) {
    const f = t / tiers;
    const y = TOWER_Y_MIN + f * (0.50 - TOWER_Y_MIN);
    const w = 0.024 + 0.176 * Math.pow(1.0 - f, 1.52);
    ys.push(y);
    ws.push(w);
  }

  for (let t = 0; t < tiers; t += 1) {
    const y0 = ys[t];
    const y1 = ys[t + 1];
    const w0 = ws[t];
    const w1 = ws[t + 1];
    const f = t / tiers;
    const legR = 0.0155 - 0.004 * f;
    const braceR = 0.0095 - 0.002 * f;

    // Outer tapered steel legs + central spine mast
    add(-w0, y0, -w1, y1, legR);
    add(w0, y0, w1, y1, legR);
    if (t >= 3) add(0, y0, 0, y1, braceR * 0.95);

    // Horizontal cross-girder deck
    add(-w1, y1, w1, y1, braceR * 1.15);

    // X-brace truss diagonals
    add(-w0, y0, w1, y1, braceR);
    add(w0, y0, -w1, y1, braceR);
  }

  // Grounded base footing bar at y = -0.36
  add(-ws[0] * 1.18, TOWER_Y_MIN, ws[0] * 1.18, TOWER_Y_MIN, 0.016);

  // Twin microwave dish outriggers at tiers 5 and 7
  const dishY1 = ys[5];
  const dishW1 = ws[5] + 0.068;
  add(-dishW1, dishY1, dishW1, dishY1, 0.011);
  add(-dishW1, dishY1 - 0.026, -dishW1, dishY1 + 0.026, 0.012);
  add(dishW1, dishY1 - 0.026, dishW1, dishY1 + 0.026, 0.012);

  const dishY2 = ys[7];
  const dishW2 = ws[7] + 0.052;
  add(-dishW2, dishY2, dishW2, dishY2, 0.010);

  // Upper lightning antenna spire mast (y = 0.50 -> 0.68) + cross-dipole array + beacon diamond at (0, 0.65)
  add(0, 0.50, 0, TOWER_Y_MAX, 0.015);
  add(-0.070, 0.56, 0.070, 0.56, 0.0095);
  add(-0.048, 0.605, 0.048, 0.605, 0.0090);

  // Beacon diamond centered at (0, 0.65) topping at y = +0.68
  const by = SPIRE_BEACON_ISO[1];
  const br = 0.030;
  add(0, by + br, br, by, 0.013);
  add(br, by, 0, by - br, 0.013);
  add(0, by - br, -br, by, 0.013);
  add(-br, by, 0, by + br, 0.013);

  return segs;
}

/**
 * Generates fallback vector stroke segments for `"AI: UNDERGROUND"` centered at `y = -0.58`.
 */
export function buildBrandTextSegments(text = BRAND_TEXT, centerY = BRAND_TEXT_Y) {
  const chars = Array.from(String(text || BRAND_TEXT).toUpperCase());
  const charW = 0.082;
  const charH = 0.112;
  const gap = 0.022;
  const step = charW + gap;
  const totalW = chars.length * step - gap;
  const startX = -0.5 * totalW;
  const baseY = centerY - 0.5 * charH;
  const strokeR = 0.0115;

  const segs = [];
  for (let idx = 0; idx < chars.length; idx += 1) {
    const strokes = GLYPH_STROKES[chars[idx]];
    if (!strokes || strokes.length === 0) continue;
    const ox = startX + idx * step;
    for (let s = 0; s < strokes.length; s += 1) {
      const [u0, v0, u1, v1] = strokes[s];
      segs.push([
        ox + u0 * charW,
        baseY + v0 * charH,
        ox + u1 * charW,
        baseY + v1 * charH,
        strokeR,
      ]);
    }
  }
  return segs;
}

function rasterizeCapsuleToMask(mask, size, x0Iso, y0Iso, x1Iso, y1Iso, radiusIso) {
  const toPx = (iso) => (iso * 0.5 + 0.5) * size;
  const ax = toPx(x0Iso);
  const ay = toPx(y0Iso);
  const bx = toPx(x1Iso);
  const by = toPx(y1Iso);
  const rPx = Math.max(1.1, radiusIso * 0.5 * size);
  const r2 = rPx * rPx;

  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - rPx - 1));
  const maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx) + rPx + 1));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - rPx - 1));
  const maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by) + rPx + 1));

  const abx = bx - ax;
  const aby = by - ay;
  const abLen2 = abx * abx + aby * aby;

  for (let py = minY; py <= maxY; py += 1) {
    const cy = py + 0.5;
    const rowOff = py * size;
    for (let px = minX; px <= maxX; px += 1) {
      if (mask[rowOff + px]) continue;
      const cx = px + 0.5;
      const apx = cx - ax;
      const apy = cy - ay;
      let t = abLen2 > 1e-8 ? (apx * abx + apy * aby) / abLen2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const dx = apx - abx * t;
      const dy = apy - aby * t;
      if (dx * dx + dy * dy <= r2) {
        mask[rowOff + px] = 1;
      }
    }
  }
}

/**
 * Rasterizes the Pirate Tower (`x = 0`, `y in [-0.36, +0.68]`) and `"AI: UNDERGROUND"` (`y = -0.58`)
 * onto an offscreen `512x512` 2D Canvas at boot (falling back to software capsule rasterization in Node).
 * Output `mask` is stored in WebGL bottom-up row order (`row = 0` -> `iso.y = -1`, `row = size-1` -> `iso.y = +1`).
 */
export function rasterizeBrandMask2D(size = BRAND_SDF_SIZE, { forceSoftware = false } = {}) {
  const mask = new Uint8Array(size * size);
  const towerSegs = buildPirateTowerSegments();

  if (!forceSoftware && typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, size, size);

      const toCanvasX = (ix) => (ix * 0.5 + 0.5) * size;
      const toCanvasY = (iy) => (0.5 - iy * 0.5) * size;

      // 1. Draw Pirate Radio Broadcast Tower (`x = 0`, `y in [-0.36, +0.68]`)
      ctx.strokeStyle = "#ffffff";
      ctx.fillStyle = "#ffffff";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = 0; i < towerSegs.length; i += 1) {
        const [x0, y0, x1, y1, rIso] = towerSegs[i];
        ctx.lineWidth = Math.max(2.2, rIso * size);
        ctx.beginPath();
        ctx.moveTo(toCanvasX(x0), toCanvasY(y0));
        ctx.lineTo(toCanvasX(x1), toCanvasY(y1));
        ctx.stroke();
      }
      // Solid beacon core diamond at spire top
      const bx = toCanvasX(SPIRE_BEACON_ISO[0]);
      const by = toCanvasY(SPIRE_BEACON_ISO[1]);
      const brPx = 0.017 * size;
      ctx.beginPath();
      ctx.moveTo(bx, by - brPx);
      ctx.lineTo(bx + brPx, by);
      ctx.lineTo(bx, by + brPx);
      ctx.lineTo(bx - brPx, by);
      ctx.closePath();
      ctx.fill();

      // 2. Draw lower-third brutalist `"AI: UNDERGROUND"` (`y = -0.58`)
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      let fontPx = Math.round(size * 0.082);
      const maxTextW = size * 0.84;
      ctx.font = `900 ${fontPx}px "Segoe UI", Impact, Arial, sans-serif`;
      while (ctx.measureText(BRAND_TEXT).width > maxTextW && fontPx > 14) {
        fontPx -= 2;
        ctx.font = `900 ${fontPx}px "Segoe UI", Impact, Arial, sans-serif`;
      }
      const textCy = toCanvasY(BRAND_TEXT_Y);
      ctx.lineWidth = Math.max(1.5, size * 0.0055);
      ctx.strokeText(BRAND_TEXT, size * 0.5, textCy);
      ctx.fillText(BRAND_TEXT, size * 0.5, textCy);

      const rgba = ctx.getImageData(0, 0, size, size).data;
      // Pack in WebGL bottom-up row order so texRow 0 === iso.y -1.0 and texRow (size-1) === iso.y +1.0
      for (let cy = 0; cy < size; cy += 1) {
        const texRow = size - 1 - cy;
        const srcOff = cy * size * 4;
        const dstOff = texRow * size;
        for (let cx = 0; cx < size; cx += 1) {
          mask[dstOff + cx] = rgba[srcOff + cx * 4] >= 128 ? 1 : 0;
        }
      }
      return { mask, usedCanvas2D: true };
    }
  }

  // Deterministic pure-JS vector capsule fallback for Node.js contract verification
  for (let i = 0; i < towerSegs.length; i += 1) {
    const [x0, y0, x1, y1, r] = towerSegs[i];
    rasterizeCapsuleToMask(mask, size, x0, y0, x1, y1, r);
  }
  const textSegs = buildBrandTextSegments(BRAND_TEXT, BRAND_TEXT_Y);
  for (let i = 0; i < textSegs.length; i += 1) {
    const [x0, y0, x1, y1, r] = textSegs[i];
    rasterizeCapsuleToMask(mask, size, x0, y0, x1, y1, r);
  }
  return { mask, usedCanvas2D: false };
}

/**
 * Runs the full 1D/2D separable EDT on `mask` (or freshly rasterized `512x512` brand canvas)
 * and packs `Uint8Array(size * size * 4)` for `uBrandSDF`:
 *   .r = normalized SDF (0.5 contour, < 0.5 inside, > 0.5 outside)
 *   .g = unit gradient nx * 0.5 + 0.5
 *   .b = unit gradient ny * 0.5 + 0.5
 *   .a = radial spire beacon mask
 */
export function bakeBrandSdf(size = BRAND_SDF_SIZE, { mask: inputMask = null, forceSoftware = false } = {}) {
  const t0 = typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

  let mask = inputMask;
  let usedCanvas2D = false;
  if (!mask) {
    const raster = rasterizeBrandMask2D(size, { forceSoftware });
    mask = raster.mask;
    usedCanvas2D = raster.usedCanvas2D;
  }

  const total = size * size;
  const outsideGrid = new Float64Array(total);
  const insideGrid = new Float64Array(total);

  for (let i = 0; i < total; i += 1) {
    if (mask[i]) {
      outsideGrid[i] = 0;
      insideGrid[i] = EDT_INF;
    } else {
      outsideGrid[i] = EDT_INF;
      insideGrid[i] = 0;
    }
  }

  edt2D(outsideGrid, size, size);
  edt2D(insideGrid, size, size);

  const sdfPixels = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    const dOut = outsideGrid[i] <= 0 ? 0 : Math.max(0, Math.sqrt(outsideGrid[i]) - 0.5);
    const dIn = insideGrid[i] <= 0 ? 0 : Math.max(0, Math.sqrt(insideGrid[i]) - 0.5);
    sdfPixels[i] = dOut - dIn; // < 0 inside, > 0 outside, continuous C1 across boundary
  }

  const spreadPx = Math.max(1, size * BRAND_SDF_SPREAD_FRAC);
  const spireRadiusPx = Math.max(1, size * BRAND_SPIRE_RADIUS_FRAC);
  const spireX = (SPIRE_BEACON_ISO[0] * 0.5 + 0.5) * size;
  const spireY = (SPIRE_BEACON_ISO[1] * 0.5 + 0.5) * size;

  const data = new Uint8Array(total * 4);
  for (let y = 0; y < size; y += 1) {
    const yPrev = y > 0 ? y - 1 : 0;
    const yNext = y + 1 < size ? y + 1 : size - 1;
    const rowOff = y * size;
    const prevRowOff = yPrev * size;
    const nextRowOff = yNext * size;
    const dySpire = (y + 0.5) - spireY;

    for (let x = 0; x < size; x += 1) {
      const xPrev = x > 0 ? x - 1 : 0;
      const xNext = x + 1 < size ? x + 1 : size - 1;
      const idx = rowOff + x;

      const d = sdfPixels[idx];
      const normSdf = 0.5 + 0.5 * clamp(d / spreadPx, -1.0, 1.0);

      const gx = sdfPixels[rowOff + xNext] - sdfPixels[rowOff + xPrev];
      const gy = sdfPixels[nextRowOff + x] - sdfPixels[prevRowOff + x];
      const gLen = Math.hypot(gx, gy);
      const nx = gLen > 1e-6 ? gx / gLen : 0.0;
      const ny = gLen > 1e-6 ? gy / gLen : 1.0;

      const dxSpire = (x + 0.5) - spireX;
      const distSpire = Math.hypot(dxSpire, dySpire);
      const spireMask = Math.max(0.0, 1.0 - distSpire / spireRadiusPx);

      const outOff = idx * 4;
      data[outOff] = Math.round(clamp(normSdf, 0.0, 1.0) * 255);
      data[outOff + 1] = Math.round(clamp(nx * 0.5 + 0.5, 0.0, 1.0) * 255);
      data[outOff + 2] = Math.round(clamp(ny * 0.5 + 0.5, 0.0, 1.0) * 255);
      data[outOff + 3] = Math.round(clamp(spireMask, 0.0, 1.0) * 255);
    }
  }

  const t1 = typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

  return {
    size,
    data,
    mask,
    sdfPixels,
    elapsedMs: Number((t1 - t0).toFixed(3)),
    usedCanvas2D,
  };
}

/**
 * Uploads `uBrandSDF` (`512x512 RGBA8`, `GL_LINEAR`, `GL_CLAMP_TO_EDGE`) once to `gl.TEXTURE5`.
 */
export function createBrandSdfTexture(gl, baked = null) {
  const result = baked || bakeBrandSdf(BRAND_SDF_SIZE);
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + BRAND_SDF_TEX_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    result.size,
    result.size,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    result.data,
  );
  return { texture: tex, baked: result };
}
