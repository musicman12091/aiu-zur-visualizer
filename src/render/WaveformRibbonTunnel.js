/**
 * ZUR v6.9 — Flagship A-Tier Low-GPU Scene: `waveform-ribbon-tunnel` (@Aloboimusic Liquid-Neon 3D Tunnel)
 *
 * 88-ring circular RAM history buffer (128 polar segments, exact 0 === 2π closure, zero per-frame GC)
 * rendered in a single pass with Painter's-Algorithm 3D occlusion (Back-to-Front: Oldest -> Newest, ZERO FBO bloom):
 *   A. Organic Mountain Lobes: 3-pass circular wrap-around smoothing kernel (radius 5 bins across 128 segments)
 *      weighted toward low/mid harmonic bins sculpts 3-6 towering, silky mountain crests (zero jagged teeth).
 *   B. Clean Black Void Portal: every vertex strictly clamped r >= rMin (0.14 NDC) AFTER displacement & smoothing;
 *      opaque #030206 inner occlusion skirt anchors cleanly with zero geometry pinching across the portal.
 *   C. Exponential Depth Packing & 3D Perspective Tilt: 88 rings with zScale = pow(t, 1.85) pack the innermost
 *      25 rings into a continuous extruded 3D cliff wall, with time-drifting sway (±0.08 NDC) + upward peak lift.
 *   D. Continuous (t, peakHeight) Liquid-Neon Ribbon: variable-thickness Triangle-Strip crest (0.008-0.012 NDC
 *      inner/peaks tapering to 0.003 NDC outer, ZERO GL_LINE_STRIP), #FFFFFF->#F5B8FF -> #E62EFF->#6E1BFF ->
 *      #00E5FF->#073A52, gated on max(R, G, B) radiance (>= 0.85 near portal), never uniform Rec. 709 luma.
 * Respects u_viewportXOffset / u_viewportYOffset and True Gate — Silence = Black.
 */
import { AUDIO_TEX_UNIT, AUDIO_TEX_WIDTH } from "./VelocityMedia.js";

export const RING_COUNT = 88;
export const RING_SEGMENTS = 128;
export const RING_VERTS_PER_EDGE = RING_SEGMENTS + 1; // 129 (index 128 === index 0 for exact 0 === 2π closure)
export const RING_MIN_RADIUS = 0.14; // Strict NDC portal void floor (kills 6-spoke center asterisk)
export const RING_SMOOTH_PASSES = 3;
export const RING_SMOOTH_RADIUS = 5;
export const RING_DEPTH_EXP = 1.85;
export const RING_OUTER_SPAN = 3.8;
export const RIBBON_MIN_THICKNESS = 0.003;
export const RIBBON_INNER_MIN_THICKNESS = 0.008;
export const RIBBON_MAX_THICKNESS = 0.012;
export const SILHOUETTE_HEX = "#030206";

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstepJS(edge0, edge1, x) {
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
 * Deterministic JS mirror of the GLSL (t, peakHeight) liquid-neon color ramp.
 * - Inner core (t < 0.18): #FFFFFF -> #F5B8FF
 * - Mid wall (0.18 <= t < 0.55): #E62EFF -> #6E1BFF
 * - Outer ripples (t >= 0.55): #00E5FF -> #073A52
 * Radiance is gated on max(R, G, B) (never Rec. 709 luma) so magenta and cyan stay deeply saturated.
 */
export function sampleTunnelColor(t, peakHeight = 0.5) {
  const tc = clamp01(t);
  const pk = clamp01(peakHeight);

  const cWhite = [1.0, 1.0, 1.0];
  const cOrchid = [0.9608, 0.7216, 1.0];
  const cMagenta = [0.902, 0.1804, 1.0];
  const cViolet = [0.4314, 0.1059, 1.0];
  const cCyan = [0.0, 0.898, 1.0];
  const cTeal = [0.0275, 0.2275, 0.3216];

  let col;
  if (tc < 0.18) {
    const u = tc / 0.18;
    col = mix3(cWhite, cOrchid, u * (1.0 - pk * 0.35));
  } else if (tc < 0.55) {
    const u = (tc - 0.18) / 0.37;
    const midCol = mix3(cMagenta, cViolet, smoothstepJS(0.0, 1.0, u));
    const seamIn = smoothstepJS(0.18, 0.24, tc);
    col = mix3(cOrchid, midCol, seamIn);
    col = mix3(col, cOrchid, pk * 0.22 * (1.0 - u));
  } else {
    const u = (tc - 0.55) / 0.45;
    const outerCol = mix3(cCyan, cTeal, smoothstepJS(0.0, 1.0, u));
    const seamIn = smoothstepJS(0.55, 0.62, tc);
    col = mix3(cViolet, outerCol, seamIn);
    col = mix3(col, cCyan, pk * 0.35 * (1.0 - u * 0.65));
  }

  // Gate core brightness on max(R, G, B) radiance (>= 0.85 near portal), never Rec. 709 luma
  const maxRad = Math.max(col[0], col[1], col[2], 1e-5);
  const portalFloor = tc < 0.18 ? 0.92 : 0.0;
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
uniform vec2 u_tunnelOffset;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;

out float v_across;
out float v_peak;

void main() {
  vec2 ndc = u_aspect >= 1.0 ? vec2(a_pos.x / u_aspect, a_pos.y) : vec2(a_pos.x, a_pos.y * u_aspect);
  ndc += u_tunnelOffset + vec2(u_viewportXOffset, u_viewportYOffset);
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_across = a_across;
  v_peak = a_peak;
}
`;

const SKIRT_FRAG = `#version 300 es
precision mediump float;

uniform float u_emission;
out vec4 fragColor;

void main() {
  // #030206 dark opaque inner silhouette skirt (pitch black 0,0,0 in True Gate silence)
  vec3 skirt = vec3(0.01176, 0.00784, 0.02353) * step(0.001, u_emission);
  fragColor = vec4(skirt, 1.0);
}
`;

const RIBBON_FRAG = `#version 300 es
precision mediump float;

uniform float u_age;
uniform float u_energy;
uniform float u_emission;
uniform float u_hueShift;
uniform float u_gain;
uniform sampler2D u_audioTex;

in float v_across;
in float v_peak;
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

// Continuous (t, peakHeight) liquid-neon ramp:
//   t < 0.18:        #FFFFFF -> #F5B8FF (blazing white-hot -> electric orchid)
//   0.18 <= t < 0.55: #E62EFF -> #6E1BFF (electric magenta -> deep violet)
//   t >= 0.55:        #00E5FF -> #073A52 (crisp cyan -> dark teal)
vec3 tunnelPalette(float t, float pk) {
  vec3 cWhite   = vec3(1.0000, 1.0000, 1.0000);
  vec3 cOrchid  = vec3(0.9608, 0.7216, 1.0000);
  vec3 cMagenta = vec3(0.9020, 0.1804, 1.0000);
  vec3 cViolet  = vec3(0.4314, 0.1059, 1.0000);
  vec3 cCyan    = vec3(0.0000, 0.8980, 1.0000);
  vec3 cTeal    = vec3(0.0275, 0.2275, 0.3216);

  vec3 col;
  if (t < 0.18) {
    float u = t / 0.18;
    col = mix(cWhite, cOrchid, u * (1.0 - pk * 0.35));
  } else if (t < 0.55) {
    float u = (t - 0.18) / 0.37;
    vec3 midCol = mix(cMagenta, cViolet, smoothstep(0.0, 1.0, u));
    float seamIn = smoothstep(0.18, 0.24, t);
    col = mix(cOrchid, midCol, seamIn);
    col = mix(col, cOrchid, pk * 0.22 * (1.0 - u));
  } else {
    float u = (t - 0.55) / 0.45;
    vec3 outerCol = mix(cCyan, cTeal, smoothstep(0.0, 1.0, u));
    float seamIn = smoothstep(0.55, 0.62, t);
    col = mix(cViolet, outerCol, seamIn);
    col = mix(col, cCyan, pk * 0.35 * (1.0 - u * 0.65));
  }
  return col;
}

void main() {
  float d = abs(v_across);
  float pk = clamp(v_peak, 0.0, 1.0);

  // ZUR v7.0: analytic smoothstep() edge falloff across crest width (razor-sharp lines, zero jaggies with antialias: false)
  float fw = max(fwidth(d), 0.04);
  float edgeAA = 1.0 - smoothstep(1.0 - fw * 1.5, 1.0, d);
  float crestBand = 1.0 - smoothstep(0.25, 1.0, d);

  // Silky neon crest core + crisp perpendicular glow (zero FBO bloom needed)
  float core = pow(max(0.0, 1.0 - d), 2.4) * smoothstep(1.0, 0.15, d);
  float halo = exp(-d * 3.0) * 0.72 * crestBand;
  float alpha = clamp((core * 1.10 + halo) * edgeAA, 0.0, 1.0);

  float sparkle = texture(u_audioTex, vec2(clamp(u_age, 0.0, 1.0), 0.25)).r;
  vec3 base = tunnelPalette(u_age, pk);
  vec3 tinted = abs(u_hueShift) > 0.001
    ? mix(base, hueRotateSat(base, u_hueShift), smoothstep(0.10, 0.28, u_age))
    : base;

  // Blazing white-hot core highlight near portal + on towering peaks
  float innerWeight = smoothstep(0.24, 0.0, u_age);
  vec3 col = mix(tinted, vec3(1.0), core * (0.72 * innerWeight + 0.22 * pk * smoothstep(0.65, 0.0, u_age)));

  // Gate core brightness strictly on max(R, G, B) radiance (never uniform Rec. 709 luma)
  float maxRad = max(col.r, max(col.g, col.b));
  float portalFloor = mix(0.0, 0.92, smoothstep(0.22, 0.0, u_age));
  float radScale = maxRad > 1e-4 ? max(1.0, portalFloor / maxRad) : 1.0;
  col *= radScale;

  // Outer ripple graceful fade so oldest rings dissolve smoothly into the dark
  float outerFade = 1.0 - smoothstep(0.84, 1.0, u_age) * 0.55;
  float ringVis = clamp(u_energy, 0.0, 1.25) * outerFade;
  float intensity = clamp(ringVis * (1.15 + 0.25 * u_gain + 0.15 * sparkle + 0.20 * pk), 0.0, 1.75);
  fragColor = vec4(col * intensity, alpha * clamp(ringVis, 0.0, 1.0));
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
 * Pure zero-allocation circular history buffer of 88 polar audio rings (128 segments, exact 0 === 2π closure).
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
   * Weights radial displacement toward low/mid harmonic bins, applies a 3-pass circular wrap-around
   * smoothing kernel (radius 5 bins across 128 angular segments) to sculpt 3-6 organic mountain lobes,
   * and strictly clamps r >= rMin (0.14 NDC) so the central black void portal stays clean.
   */
  pushFrame(audioData, { bass = 0, mid = 0, onset = 0, emission = 1, cleanGate = 1, r0 = RING_MIN_RADIUS, phase = 0 } = {}) {
    const slot = this.head;
    const baseOffset = slot * this.stride;
    const gate = Math.max(0, Math.min(1, cleanGate));
    const em = Math.max(0, Math.min(1, emission));
    const minFloor = Math.max(RING_MIN_RADIUS, r0);

    if (em <= 0.001) {
      // True Gate silence: decay existing rings cleanly toward 0 so silence = pitch black
      for (let r = 0; r < this.ringCount; r += 1) {
        this.energy[r] *= 0.72;
        if (this.energy[r] < 0.004) this.energy[r] = 0;
      }
      for (let i = 0; i <= this.segments; i += 1) this.radii[baseOffset + i] = minFloor;
      this.energy[slot] = 0;
      this.thickness[slot] = RIBBON_MIN_THICKNESS;
      this.head = (this.head + 1) % this.ringCount;
      return slot;
    }

    const n = this.segments;
    const halfSeg = n * 0.5;
    const bufA = this._smoothA;
    const bufB = this._smoothB;
    const lobeScale = (0.30 + 0.20 * bass + 0.11 * mid + 0.10 * onset) * gate;
    const waveScale = (0.12 + 0.10 * onset) * gate;

    for (let i = 0; i < n; i += 1) {
      // Smooth 2π-periodic low/mid harmonic folding around 0..2π (exact 0 === 2π closure, balanced 360° lobes)
      const theta = (i / n) * Math.PI * 2;
      const fold2U = 0.5 - 0.5 * Math.cos(theta * 2.0 + 0.25); // 2-lobe low-end fold (balanced left/right)
      const fold3U = 0.5 - 0.5 * Math.cos(theta * 3.0 - 0.40); // 3-lobe mid-low fold
      const fold5U = 0.5 - 0.5 * Math.cos(theta * 5.0 + 0.85); // 5-lobe harmonic crest fold

      const lowBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(fold2U * 185));
      const midBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(fold3U * 235));
      const hiMidBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(fold5U * 265));

      const fftLow = audioData ? audioData[lowBin] / 255 : 0;
      const fftMid = audioData ? audioData[midBin] / 255 : 0;
      const fftHiMid = audioData ? audioData[hiMidBin] / 255 : 0;

      // Weighted toward low/mid harmonic bins for 4-6 towering, fluid 360° mountain crests
      const harmonicFft = fftLow * 0.42 + fftMid * 0.36 + fftHiMid * 0.22;

      // Gentle breathing organic lobe modulation (strictly multiplied by audio energy so silence = 0)
      const lobeMask = 0.52
        + 0.24 * Math.cos(theta * 5.0 + phase * 0.28)
        + 0.16 * Math.cos(theta * 4.0 - phase * 0.20 + 0.6)
        + 0.12 * Math.cos(theta * 3.0 + phase * 0.15 - 0.8);
      const shapedLobe = Math.pow(Math.max(0, harmonicFft * (0.45 + 0.95 * lobeMask)), 1.30);

      // Gentle positive-biased waveform crest accent from Row 1
      const waveRaw = audioData ? ((audioData[AUDIO_TEX_WIDTH + lowBin] / 255) - 0.5) * 2.0 : 0;
      const waveLift = Math.max(0, waveRaw) * waveScale;

      bufA[i] = shapedLobe * lobeScale + waveLift;
    }

    // 3-pass circular wrap-around box/Gaussian smoothing kernel (radius 5 bins across 128 angular segments)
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

    // Re-anchor valleys to rMin so towering mountain crests rise 2.5x-3.8x cleanly above the black portal floor
    let minDisp = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (src[i] < minDisp) minDisp = src[i];
    }
    const valleyAnchor = Number.isFinite(minDisp) ? minDisp * 0.94 : 0;

    for (let i = 0; i < n; i += 1) {
      const disp = Math.max(0, src[i] - valleyAnchor);
      // Strict r >= rMin (0.14 NDC) clamp AFTER displacement & smoothing — kills center asterisk completely
      this.radii[baseOffset + i] = Math.max(minFloor, Math.min(0.62, minFloor + disp));
    }
    // Exact closure at 2π === 0
    this.radii[baseOffset + n] = this.radii[baseOffset];

    const dynThick = RIBBON_INNER_MIN_THICKNESS
      + Math.min(1, bass * 0.55 + onset * 0.65) * (RIBBON_MAX_THICKNESS - RIBBON_INNER_MIN_THICKNESS);
    this.thickness[slot] = Math.max(RIBBON_MIN_THICKNESS, Math.min(RIBBON_MAX_THICKNESS, dynThick));
    this.energy[slot] = Math.max(0.28, Math.min(1.4, (0.60 + 0.60 * bass + 0.45 * mid + 0.55 * onset) * em));
    this.head = (this.head + 1) % this.ringCount;
    return slot;
  }

  /** Returns the ring slot index at `ageIndex` (0 = newest inner portal, ringCount - 1 = oldest outer rim). */
  slotForAgeIndex(ageIndex) {
    return (this.head - 1 - ageIndex + this.ringCount * 2) % this.ringCount;
  }

  /** Exponential radial depth spacing zScale = pow(t, 1.85) for t in [0..1]. */
  static zScaleForAge(t) {
    return Math.pow(Math.max(0, Math.min(1, t)), RING_DEPTH_EXP);
  }

  /** Outward ring scale from inner portal (t = 0 -> 1.0) to outer rim (t = 1 -> 5.2). */
  static scaleForAge(t) {
    return 1.0 + RibbonRingBuffer.zScaleForAge(t) * RING_OUTER_SPAN;
  }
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
      tunnelOffset: gl.getUniformLocation(this.skirtProg, "u_tunnelOffset"),
      vx: gl.getUniformLocation(this.skirtProg, "u_viewportXOffset"),
      vy: gl.getUniformLocation(this.skirtProg, "u_viewportYOffset"),
      emission: gl.getUniformLocation(this.skirtProg, "u_emission"),
    };
    this.ribbonLoc = {
      aspect: gl.getUniformLocation(this.ribbonProg, "u_aspect"),
      tunnelOffset: gl.getUniformLocation(this.ribbonProg, "u_tunnelOffset"),
      vx: gl.getUniformLocation(this.ribbonProg, "u_viewportXOffset"),
      vy: gl.getUniformLocation(this.ribbonProg, "u_viewportYOffset"),
      age: gl.getUniformLocation(this.ribbonProg, "u_age"),
      energy: gl.getUniformLocation(this.ribbonProg, "u_energy"),
      emission: gl.getUniformLocation(this.ribbonProg, "u_emission"),
      hueShift: gl.getUniformLocation(this.ribbonProg, "u_hueShift"),
      gain: gl.getUniformLocation(this.ribbonProg, "u_gain"),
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
  }) {
    if (!this.ready || !this.gl) return;
    const gl = this.gl;
    this.time += Math.min(frame?.delta ?? 0.016, 0.05);

    this.buffer.pushFrame(audioData, {
      bass: frame?.bass ?? 0,
      mid: frame?.mid ?? 0,
      onset: frame?.onset ?? 0,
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

    if (emission <= 0.001) return;

    const aspect = width / Math.max(height, 1);
    const segs = this.buffer.segments;
    const stride = this.buffer.stride;
    const cosT = this.buffer.cosTable;
    const sinT = this.buffer.sinTable;
    const ringX = this.ringX;
    const ringY = this.ringY;
    const ringPeak = this.ringPeak;
    const vertCount = stride * 2;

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
      const zScale = RibbonRingBuffer.zScaleForAge(t);
      const scale = 1.0 + zScale * RING_OUTER_SPAN;

      // Subtle time-drifting 3D tunnel center sway (cx, cy) scaled by t (±0.08 NDC)
      const cx = Math.sin(this.time * 0.55 + t * 1.8) * t * 0.08;
      const cy = Math.cos(this.time * 0.42 + t * 1.4) * t * 0.08;

      // Gentle slow rotation drift along depth for liquid-neon flow
      const twist = t * 0.14 + this.time * 0.05;
      const ct = Math.cos(twist);
      const st = Math.sin(twist);
      const base = slot * stride;
      const minAllowedR = RING_MIN_RADIUS * scale;

      // Precompute closed 2D ring contour points + upward 3D perspective lift on high peaks (zero GC)
      for (let i = 0; i < segs; i += 1) {
        const rRaw = Math.max(RING_MIN_RADIUS, this.buffer.radii[base + i]);
        const peakNorm = clamp01((rRaw - RING_MIN_RADIUS) / 0.26);
        const r = rRaw * scale;
        const rx = cosT[i] * ct - sinT[i] * st;
        const ry = cosT[i] * st + sinT[i] * ct;

        let px = rx * r;
        let py = ry * r;

        // Upward perspective lift on high wave crests so tall peaks loom forward over the portal
        const liftY = peakNorm * peakNorm * (0.045 + 0.035 * (1.0 - t)) * (1.0 + zScale * 0.9);
        py += liftY;

        // Guarantee upward lift never pushes any vertex inside the clean rMin black void portal
        const dist = Math.hypot(px, py);
        if (dist < minAllowedR && dist > 1e-6) {
          const push = minAllowedR / dist;
          px *= push;
          py *= push;
        }

        ringX[i] = px;
        ringY[i] = py;
        ringPeak[i] = peakNorm;
      }
      ringX[segs] = ringX[0];
      ringY[segs] = ringY[0];
      ringPeak[segs] = ringPeak[0];

      // Variable-thickness factors: 0.008-0.012 NDC on inner (t < 0.22) + high peaks, tapering to 0.003 NDC outer
      const innerBoost = t < 0.22 ? (1.0 - t / 0.22) : 0.0;
      const outerTaper = 1.0 - Math.pow(t, 0.72);
      const ringThickScale = this.buffer.thickness[slot] / RIBBON_MAX_THICKNESS;

      // Build opaque #030206 inner occlusion skirt + variable-thickness luminous Triangle-Strip neon crest
      let ptr = 0;
      for (let i = 0; i <= segs; i += 1) {
        const idx = i === segs ? 0 : i;
        const prevIdx = (idx + segs - 1) % segs;
        const nextIdx = (idx + 1) % segs;

        const px = ringX[idx];
        const py = ringY[idx];
        const pk = ringPeak[idx];

        // Curve tangent -> perpendicular outward normal for uniform silky ribbon thickness along ridges
        const tx = ringX[nextIdx] - ringX[prevIdx];
        const ty = ringY[nextIdx] - ringY[prevIdx];
        const tLen = Math.hypot(tx, ty) || 1e-5;
        const nx = ty / tLen;
        const ny = -tx / tLen;

        const halfW = Math.max(
          RIBBON_MIN_THICKNESS,
          Math.min(
            RIBBON_MAX_THICKNESS,
            (RIBBON_MIN_THICKNESS + outerTaper * 0.005 + innerBoost * 0.002 + pk * (0.0018 + innerBoost * 0.0022))
              * (0.85 + 0.15 * ringThickScale)
          )
        );

        // Skirt: clean anchor at ring center (0, 0) out to contour crest (px, py) — never pinches across portal
        this.skirtVerts[ptr] = 0;
        this.skirtVerts[ptr + 1] = 0;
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

      // Pass 1: Opaque dark inner silhouette skirt (#030206) occludes older ridges behind foreground crests
      gl.disable(gl.BLEND);
      gl.useProgram(this.skirtProg);
      gl.uniform1f(this.skirtLoc.aspect, aspect);
      gl.uniform2f(this.skirtLoc.tunnelOffset, cx, cy);
      gl.uniform1f(this.skirtLoc.vx, viewportXOffset);
      gl.uniform1f(this.skirtLoc.vy, viewportYOffset);
      gl.uniform1f(this.skirtLoc.emission, emission);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.skirtVerts);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, vertCount);

      // Pass 2: Variable-thickness luminous Triangle-Strip neon crest ribbon (NEVER GL_LINE_STRIP)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(this.ribbonProg);
      gl.uniform1f(this.ribbonLoc.aspect, aspect);
      gl.uniform2f(this.ribbonLoc.tunnelOffset, cx, cy);
      gl.uniform1f(this.ribbonLoc.vx, viewportXOffset);
      gl.uniform1f(this.ribbonLoc.vy, viewportYOffset);
      gl.uniform1f(this.ribbonLoc.age, t);
      gl.uniform1f(this.ribbonLoc.energy, ringE);
      gl.uniform1f(this.ribbonLoc.emission, emission);
      gl.uniform1f(this.ribbonLoc.hueShift, hueShift);
      gl.uniform1f(this.ribbonLoc.gain, gain);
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
