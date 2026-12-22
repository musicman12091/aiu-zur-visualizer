/**
 * ZUR v6.8 — Flagship A-Tier Low-GPU Scene: `waveform-ribbon-tunnel`
 *
 * 72-ring circular RAM history buffer (256 polar segments, seamless 0 === 2π wrap)
 * rendered with Painter's-Algorithm 3D occlusion (Back-to-Front: Oldest -> Newest):
 *   1. Dark opaque inner silhouette skirt (#03020A) triangle strip occluding older ridges behind foreground spikes.
 *   2. Razor-sharp curve-normal Triangle-Strip neon crest ribbon (256x2+2 verts, ZERO GL_LINE_STRIP!) with NDC
 *      halfWidth 0.0045..0.007 and tight pow(max(0.0, 1.0 - abs(v_across)), 3.5) core over exponential spacing exp(age * 2.45).
 *   3. High-contrast radial peak extrusion:
 *      r(θ) = r0 + pow(fftSample, 1.35) * (0.45 + 0.35 * bass) + centeredWave * (0.28 + 0.20 * onset)
 *   4. Subtle 3D perspective tunnel drift:
 *      offset = vec2(sin(t * 0.7 + age * 2.0), cos(t * 0.5 + age * 1.7)) * age * 0.14
 *   Color-graded by ring age: white-hot (0) -> neon magenta/pink -> electric violet -> deep cobalt -> dark teal -> black (1).
 * Respects u_viewportXOffset / u_viewportYOffset and True Gate — Silence = Black.
 */
import { AUDIO_TEX_UNIT, AUDIO_TEX_WIDTH } from "./VelocityMedia.js";

export const RING_COUNT = 72;
export const RING_SEGMENTS = 256;
export const RING_VERTS_PER_EDGE = RING_SEGMENTS + 1; // 257 (index 256 === index 0 for exact 0 === 2π closure)
export const RIBBON_MIN_THICKNESS = 0.0045;
export const RIBBON_MAX_THICKNESS = 0.007;
export const RING_SCALE_K = 2.45;
export const SILHOUETTE_HEX = "#03020A";

const RIBBON_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
layout(location = 1) in float a_across;

uniform float u_aspect;
uniform vec2 u_tunnelOffset;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;

out float v_across;

void main() {
  vec2 ndc = u_aspect >= 1.0 ? vec2(a_pos.x / u_aspect, a_pos.y) : vec2(a_pos.x, a_pos.y * u_aspect);
  ndc += u_tunnelOffset + vec2(u_viewportXOffset, u_viewportYOffset);
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_across = a_across;
}
`;

const SKIRT_FRAG = `#version 300 es
precision mediump float;

uniform float u_emission;
out vec4 fragColor;

void main() {
  // #03020A dark opaque inner silhouette skirt (pitch black 0,0,0 in True Gate silence)
  vec3 skirt = vec3(0.01176, 0.00784, 0.03922) * step(0.001, u_emission);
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
out vec4 fragColor;

const float TAU = 6.2831853;

vec3 hueRotate(vec3 c, float turns) {
  float a = turns * TAU;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float cb = c.b - y;
  float cr = c.r - y;
  float nr = y + (cb * sin(a) + cr * cos(a));
  float nb = y + (cb * cos(a) - cr * sin(a));
  float ng = (y - 0.2126 * nr - 0.0722 * nb) / 0.7152;
  return max(vec3(nr, ng, nb), vec3(0.0));
}

// Age color ramp: white-hot (0) -> neon magenta/pink -> electric violet -> deep cobalt -> dark teal -> black (1)
vec3 agePalette(float age) {
  vec3 c0 = vec3(1.00, 0.98, 1.00); // white-hot core
  vec3 c1 = vec3(1.00, 0.14, 0.76); // neon magenta/pink
  vec3 c2 = vec3(0.62, 0.20, 1.00); // electric violet
  vec3 c3 = vec3(0.12, 0.44, 1.00); // deep cobalt
  vec3 c4 = vec3(0.04, 0.62, 0.68); // dark teal
  vec3 c5 = vec3(0.00, 0.00, 0.00); // black

  vec3 col = mix(c0, c1, smoothstep(0.00, 0.15, age));
  col = mix(col, c2, smoothstep(0.15, 0.36, age));
  col = mix(col, c3, smoothstep(0.36, 0.60, age));
  col = mix(col, c4, smoothstep(0.60, 0.84, age));
  col = mix(col, c5, smoothstep(0.84, 1.00, age));
  return col;
}

void main() {
  float d = abs(v_across);
  // Razor-sharp ribbed contour core + crisp perpendicular neon halo (zero solid donut blur)
  float core = pow(max(0.0, 1.0 - d), 3.5);
  float glow = exp(-d * 4.6) * 0.65;
  float alpha = clamp((core * 1.15 + glow) * (1.0 - smoothstep(0.90, 1.0, d)), 0.0, 1.0);

  float sparkle = texture(u_audioTex, vec2(clamp(u_age, 0.0, 1.0), 0.25)).r;
  vec3 base = agePalette(u_age);
  vec3 tinted = mix(base, hueRotate(base, u_hueShift), smoothstep(0.08, 0.26, u_age));
  vec3 hotCore = mix(tinted, vec3(1.0), core * (0.78 * smoothstep(0.35, 0.0, u_age) + 0.18 * sparkle));

  float ringVis = clamp(u_energy, 0.0, 1.25);
  float intensity = clamp(ringVis * (1.30 + 0.30 * u_gain + 0.20 * sparkle), 0.0, 1.85);
  fragColor = vec4(hotCore * intensity, alpha * clamp(ringVis, 0.0, 1.0));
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
 * Pure zero-allocation circular history buffer of 72 polar audio rings (256 segments, exact 0 === 2π closure).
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

    this._smoothScratch = new Float32Array(this.stride);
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
    this.radii.fill(0.11);
    this.energy.fill(0);
    this.thickness.fill(RIBBON_MIN_THICKNESS);
    this.head = 0;
  }

  /**
   * Pushes one live frame into the circular buffer at age = 0 from the 512x2 R8 audio buffer.
   * Mirrors multi-band FFT harmonics + sharp waveform peaks around π so r(0) === r(2π) seamlessly
   * and tall jagged ridges erupt 2x-4x beyond r0.
   */
  pushFrame(audioData, { bass = 0, mid = 0, onset = 0, emission = 1, cleanGate = 1, r0 = 0.11 } = {}) {
    const slot = this.head;
    const baseOffset = slot * this.stride;
    const gate = Math.max(0, Math.min(1, cleanGate));
    const em = Math.max(0, Math.min(1, emission));

    if (em <= 0.001) {
      // True Gate silence: decay existing rings cleanly toward 0 so silence = pitch black
      for (let r = 0; r < this.ringCount; r += 1) {
        this.energy[r] *= 0.72;
        if (this.energy[r] < 0.004) this.energy[r] = 0;
      }
      for (let i = 0; i <= this.segments; i += 1) this.radii[baseOffset + i] = r0;
      this.energy[slot] = 0;
      this.thickness[slot] = RIBBON_MIN_THICKNESS;
      this.head = (this.head + 1) % this.ringCount;
      return slot;
    }

    const halfSeg = this.segments / 2;
    const fftWeight = (0.45 + 0.35 * bass) * gate;
    const waveWeight = (0.28 + 0.20 * onset) * gate;
    const scratch = this._smoothScratch;

    for (let i = 0; i < this.segments; i += 1) {
      // Mirrored u in [0..1] around π: u(0) === u(segments) === 0 for seamless 0 === 2π wrap
      const u = i <= halfSeg ? i / halfSeg : (this.segments - i) / halfSeg;

      // Multi-band FFT harmonic folding around 0..2π (symmetric triangle fold keeps 0 === 2π exact)
      const primaryBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(u * (AUDIO_TEX_WIDTH - 1)));
      const foldPhase = (u * 4.0) % 2.0;
      const foldU = 1.0 - Math.abs(foldPhase - 1.0);
      const harmonicBin = Math.min(AUDIO_TEX_WIDTH - 1, Math.round(foldU * 380));

      const fftPrimary = audioData ? audioData[primaryBin] / 255 : 0;
      const fftHarmonic = audioData ? audioData[harmonicBin] / 255 : 0;
      const fftSample = Math.max(fftPrimary, fftHarmonic * 0.90);

      // Sharp time-domain waveform peaks around the full ring
      const centeredWave = audioData ? ((audioData[AUDIO_TEX_WIDTH + primaryBin] / 255) - 0.5) * 2.0 : 0;

      // High-contrast ridge extrusion: tall jagged ridges erupt 2x-4x beyond r0
      const radial = r0
        + Math.pow(fftSample, 1.35) * fftWeight
        + centeredWave * waveWeight;
      scratch[i] = Math.max(0.085, Math.min(0.46, radial));
    }

    // Light peak-preserving 3-tap circular filter (0.16 / 0.68 / 0.16) keeps jagged ridges crisp without noise
    const n = this.segments;
    for (let i = 0; i < n; i += 1) {
      const prev = scratch[(i + n - 1) % n];
      const curr = scratch[i];
      const next = scratch[(i + 1) % n];
      this.radii[baseOffset + i] = prev * 0.16 + curr * 0.68 + next * 0.16;
    }
    // Exact closure at 2π === 0
    this.radii[baseOffset + this.segments] = this.radii[baseOffset];

    const dynHalfWidth = RIBBON_MIN_THICKNESS
      + Math.min(1, bass * 0.55 + onset * 0.65) * (RIBBON_MAX_THICKNESS - RIBBON_MIN_THICKNESS);
    this.thickness[slot] = Math.max(RIBBON_MIN_THICKNESS, Math.min(RIBBON_MAX_THICKNESS, dynHalfWidth));
    this.energy[slot] = Math.max(0.22, Math.min(1.4, (0.55 + 0.65 * bass + 0.45 * mid + 0.6 * onset) * em));
    this.head = (this.head + 1) % this.ringCount;
    return slot;
  }

  /** Returns the ring slot index at `ageIndex` (0 = newest, ringCount - 1 = oldest). */
  slotForAgeIndex(ageIndex) {
    return (this.head - 1 - ageIndex + this.ringCount * 2) % this.ringCount;
  }

  /** Exponential outward scale for normalized age in [0..1]. */
  static scaleForAge(age) {
    return Math.exp(age * RING_SCALE_K);
  }
}

/**
 * WebGL2 ScenePlugin for `waveform-ribbon-tunnel` (Painter's Algorithm Back-to-Front, Triangle-Strip only).
 */
export class WaveformRibbonTunnel {
  constructor(gl) {
    this.gl = gl;
    this.ready = false;
    this.buffer = new RibbonRingBuffer(RING_COUNT, RING_SEGMENTS);
    // Reusable vertex & contour scratch — zero per-frame GC
    this.verts = new Float32Array(RING_VERTS_PER_EDGE * 2 * 3);
    this.skirtVerts = new Float32Array(RING_VERTS_PER_EDGE * 2 * 3);
    this.ringX = new Float32Array(RING_VERTS_PER_EDGE);
    this.ringY = new Float32Array(RING_VERTS_PER_EDGE);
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
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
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
    // Resolution-independent NDC triangle strips; no FBO allocation needed.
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

      const age = ageIndex / (this.buffer.ringCount - 1);
      // Base 0.48 framing keeps all 72 age-graded rings (white -> magenta -> violet -> cobalt -> teal) inside viewport
      const scale = 0.48 * RibbonRingBuffer.scaleForAge(age);
      // True NDC halfWidth (~0.0045..0.007) — uniform razor-thin contour ribbon on both peaks and steep walls
      const halfThick = this.buffer.thickness[slot] * (0.90 + 0.15 * age);
      // Subtle 3D perspective tunnel sway & gentle ridge twist
      const offsetX = Math.sin(this.time * 0.7 + age * 2.0) * age * 0.14;
      const offsetY = Math.cos(this.time * 0.5 + age * 1.7) * age * 0.14;
      const twist = age * 0.16 + this.time * 0.08;
      const ct = Math.cos(twist);
      const st = Math.sin(twist);
      const base = slot * stride;

      // Precompute closed 2D ring contour points (zero GC)
      for (let i = 0; i < segs; i += 1) {
        const r = this.buffer.radii[base + i] * scale;
        const rx = cosT[i] * ct - sinT[i] * st;
        const ry = cosT[i] * st + sinT[i] * ct;
        ringX[i] = rx * r;
        ringY[i] = ry * r;
      }
      ringX[segs] = ringX[0];
      ringY[segs] = ringY[0];

      // Build opaque dark inner silhouette skirt + curve-normal luminous neon crest ribbon
      let ptr = 0;
      for (let i = 0; i <= segs; i += 1) {
        const idx = i === segs ? 0 : i;
        const prevIdx = (idx + segs - 1) % segs;
        const nextIdx = (idx + 1) % segs;

        const px = ringX[idx];
        const py = ringY[idx];

        // Curve tangent -> perpendicular outward normal so steep spike walls keep uniform ribbon width
        const tx = ringX[nextIdx] - ringX[prevIdx];
        const ty = ringY[nextIdx] - ringY[prevIdx];
        const tLen = Math.hypot(tx, ty) || 1e-5;
        const nx = ty / tLen;
        const ny = -tx / tLen;

        // Skirt: inner void (0, 0) -> contour ridge (px, py)
        this.skirtVerts[ptr] = 0;
        this.skirtVerts[ptr + 1] = 0;
        this.skirtVerts[ptr + 2] = -1;
        this.skirtVerts[ptr + 3] = px;
        this.skirtVerts[ptr + 4] = py;
        this.skirtVerts[ptr + 5] = 1;

        // Crest ribbon: perpendicular mitered strip (p - n * halfThick) -> (p + n * halfThick)
        this.verts[ptr] = px - nx * halfThick;
        this.verts[ptr + 1] = py - ny * halfThick;
        this.verts[ptr + 2] = -1;
        this.verts[ptr + 3] = px + nx * halfThick;
        this.verts[ptr + 4] = py + ny * halfThick;
        this.verts[ptr + 5] = 1;
        ptr += 6;
      }

      // Pass 1: Opaque dark inner silhouette skirt (#03020A) occludes older ridges behind foreground spikes
      gl.disable(gl.BLEND);
      gl.useProgram(this.skirtProg);
      gl.uniform1f(this.skirtLoc.aspect, aspect);
      gl.uniform2f(this.skirtLoc.tunnelOffset, offsetX, offsetY);
      gl.uniform1f(this.skirtLoc.vx, viewportXOffset);
      gl.uniform1f(this.skirtLoc.vy, viewportYOffset);
      gl.uniform1f(this.skirtLoc.emission, emission);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.skirtVerts);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, vertCount);

      // Pass 2: Thin luminous curve-normal Triangle-Strip neon crest ribbon (NEVER GL_LINE_STRIP)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(this.ribbonProg);
      gl.uniform1f(this.ribbonLoc.aspect, aspect);
      gl.uniform2f(this.ribbonLoc.tunnelOffset, offsetX, offsetY);
      gl.uniform1f(this.ribbonLoc.vx, viewportXOffset);
      gl.uniform1f(this.ribbonLoc.vy, viewportYOffset);
      gl.uniform1f(this.ribbonLoc.age, age);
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
