/**
 * ZUR v7.0: Hardware vs Software WebGL renderer classifier.
 * Queries WEBGL_debug_renderer_info UNMASKED_RENDERER_WEBGL (never masked gl.RENDERER).
 * Only known software rasterizers are classified as software; empty string & hardware GPUs (e.g. AMD FirePro V3900) return false.
 */
export const SOFTWARE_RENDERER_RE = /SwiftShader|Microsoft Basic Render|llvmpipe|Softpipe|Mesa OffScreen/i;

export function isSoftwareRenderer(unmaskedRenderer = "") {
  return typeof unmaskedRenderer === "string" && SOFTWARE_RENDERER_RE.test(unmaskedRenderer);
}

export function detectUnmaskedRenderer(gl) {
  if (!gl || typeof gl.getExtension !== "function") return "";
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return "";
    const value = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

import {
  AUDIO_TEX_UNIT, NOISE_TEX_UNIT, AudioTexturePacker,
  createAudioR8Texture, createNoiseLutTexture, uploadAudioR8Texture,
} from "./VelocityMedia.js";
import { createBrandSdfTexture } from "./BrandSdfBaker.js";

const VERTEX_SOURCE = `#version 300 es
void main() {
  vec2 pos = vec2(
    gl_VertexID == 1 ? 3.0 : -1.0,
    gl_VertexID == 2 ? 3.0 : -1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const COMPOSITE_HEADER = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform float u_time;
uniform float u_delta;
uniform vec2 u_resolution;
uniform float u_rms;
uniform float u_sub;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_onset;
uniform float u_beat;
uniform vec3 u_palette[5];
uniform float u_gain;
uniform float u_complexity;
uniform float u_trailHalfLifeMs;
uniform float u_cameraShake;
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;
uniform float u_cleanGate;
uniform float u_kaleidoSegments;
uniform sampler2D u_history;
uniform sampler2D u_audioTex;
uniform sampler2D u_noiseTex;
out vec4 fragColor;
`;

const PRESENT_SOURCE = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D u_frame;
uniform vec2 u_resolution;
uniform float u_bloom;
uniform float u_emission;   // ZUR-GH-013 reactivity emission: 0.00 in true-gate silence (black), 0.06 ember-floor, 1 ambient-vj
out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec3 color = texture(u_frame, uv).rgb;
  vec3 blur = vec3(0.0);
  if (u_bloom > 0.001) {
    vec2 px = 4.0 / u_resolution;
    blur = (
      texture(u_frame, uv + vec2(px.x, 0.0)).rgb +
      texture(u_frame, uv - vec2(px.x, 0.0)).rgb +
      texture(u_frame, uv + vec2(0.0, px.y)).rgb +
      texture(u_frame, uv - vec2(0.0, px.y)).rgb
    ) * 0.25;
  }
  vec3 linear = (color + blur * u_bloom) * u_emission;
  fragColor = vec4(pow(max(linear, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
}
`;

export function shouldBypassBloomPass(bloom) {
  return !(Number.isFinite(bloom) && bloom > 0.001);
}

export function trailDecay(deltaSeconds, trailHalfLifeMs) {
  if (!(trailHalfLifeMs > 0) || !(deltaSeconds >= 0)) return 0;
  return 0.5 ** ((deltaSeconds * 1000) / trailHalfLifeMs);
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "shader compile failed";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function link(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || "program link failed";
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

export function makeTarget(gl, width, height, opts = {}) {
  const wantDepth = Boolean(opts?.depth);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  let depth = null;
  if (wantDepth) {
    depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
  }
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (depth) {
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }
  let status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (depth && status !== gl.FRAMEBUFFER_COMPLETE && gl.DEPTH_COMPONENT16) {
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (depth) gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(framebuffer);
    if (depth) gl.deleteRenderbuffer(depth);
    gl.deleteTexture(texture);
    throw new Error(`Trail framebuffer incomplete (${status})`);
  }
  return { texture, depth, framebuffer };
}

export class ShaderHost {
  constructor(canvas, { onContextLost, onContextRestored } = {}) {
    this.canvas = canvas;
    this.onContextLost = onContextLost;
    this.onContextRestored = onContextRestored;
    this.sceneSource = "";
    this.sceneSources = new Map();
    this.scenePrograms = new Map();
    this.activeSceneId = "waveform-ribbon-tunnel";
    this.audioPacker = new AudioTexturePacker();
    this.audioTexture = null;
    this.noiseTexture = null;
    this.brandSdfBaked = null;
    this.brandSdfTexture = null;
    this.gl = null;
    this.lost = false;
    this.ready = false;
    this.error = "";
    this.width = 0;
    this.height = 0;
    this.index = 0;
    this.targets = [];
    this.composite = null;
    this.present = null;
    this.palette = new Float32Array(15);
    this.frame = {
      time: 0,
      delta: 0,
      rms: 0,
      sub: 0,
      bass: 0,
      mid: 0,
      high: 0,
      onset: 0,
      beat: 0,
      gain: 1,
      complexity: 0.35,
      trailHalfLifeMs: 220,
      cameraShake: 0,
      bloom: 0.35,
      emission: 1,
      viewportXOffset: 0,
      viewportYOffset: 0,
      cleanGate: 1,
      kaleidoSegments: 0,
    };
    this._onLost = (event) => {
      event.preventDefault();
      this.lost = true;
      this.ready = false;
      this.onContextLost?.();
    };
    this._onRestored = () => {
      this.lost = false;
      try {
        this._createContext();
        for (const [sid, src] of this.sceneSources.entries()) this.registerSceneSource(sid, src);
        if (this.sceneSource && !this.sceneSources.size) this.setSceneSource(this.sceneSource);
        this.setActiveSceneId(this.activeSceneId);
        if (this.width && this.height) this.resize(this.width, this.height);
        this.onContextRestored?.();
      } catch (error) {
        this.error = error.message || String(error);
      }
    };
    canvas.addEventListener("webglcontextlost", this._onLost);
    canvas.addEventListener("webglcontextrestored", this._onRestored);
    this._createContext();
  }

  _createContext() {
    const gl = this.canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: true,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: false,
    });
    if (!gl) {
      this.gl = null;
      this.ready = false;
      this.error = "WebGL2 is unavailable";
      this.canvas.dataset.webgl = "unavailable";
      return;
    }
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.unmaskedRenderer = detectUnmaskedRenderer(gl);
    this.softwareRenderer = isSoftwareRenderer(this.unmaskedRenderer);
    this.canvas.dataset.webgl = "webgl2";
    this.canvas.dataset.rendererClass = this.softwareRenderer ? "software" : "hardware";
    this.present = null;
    this.composite = null;
    this.scenePrograms = new Map();
    this.targets = [];
    // ZUR v6.6 Velocity-PC: pre-bake 256x256 tileable RGBA8 Noise LUT once on TEXTURE4 + 512x2 R8 audio tex on TEXTURE3
    this.noiseTexture = createNoiseLutTexture(gl);
    this.audioTexture = createAudioR8Texture(gl, this.audioPacker.data);
    // ZUR v9.0-C: pre-bake 512x512 RGBA8 2D EDT Brand SDF once at boot on TEXTURE5 (reuses cached EDT data on context restore)
    const brandRes = createBrandSdfTexture(gl, this.brandSdfBaked);
    this.brandSdfBaked = brandRes.baked;
    this.brandSdfTexture = brandRes.texture;
    gl.activeTexture(gl.TEXTURE0);
  }

  _compileSceneProgram(source) {
    if (!source.includes("vec3 renderScene")) {
      throw new Error("Scene must implement vec3 renderScene(vec2 uv)");
    }
    const fragment = `${COMPOSITE_HEADER}
${source}
void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 shake = vec2(sin(u_time * 13.0), cos(u_time * 17.0)) * u_cameraShake * u_onset * 0.02;
  float halfLife = max(u_trailHalfLifeMs, 1.0);
  float decay = pow(0.5, (u_delta * 1000.0) / halfLife);
  vec3 history = texture(u_history, uv).rgb;
  vec3 scene = renderScene(uv + shake);
  vec3 color = mix(scene, history, decay);
  fragColor = vec4(min(color, vec3(1.0)), 1.0);
}
`;
    const gl = this.gl;
    const program = link(gl, VERTEX_SOURCE, fragment);
    const loc = {
      time: gl.getUniformLocation(program, "u_time"),
      delta: gl.getUniformLocation(program, "u_delta"),
      resolution: gl.getUniformLocation(program, "u_resolution"),
      rms: gl.getUniformLocation(program, "u_rms"),
      sub: gl.getUniformLocation(program, "u_sub"),
      bass: gl.getUniformLocation(program, "u_bass"),
      mid: gl.getUniformLocation(program, "u_mid"),
      high: gl.getUniformLocation(program, "u_high"),
      onset: gl.getUniformLocation(program, "u_onset"),
      beat: gl.getUniformLocation(program, "u_beat"),
      palette: gl.getUniformLocation(program, "u_palette"),
      gain: gl.getUniformLocation(program, "u_gain"),
      complexity: gl.getUniformLocation(program, "u_complexity"),
      trail: gl.getUniformLocation(program, "u_trailHalfLifeMs"),
      shake: gl.getUniformLocation(program, "u_cameraShake"),
      viewportXOffset: gl.getUniformLocation(program, "u_viewportXOffset"),
      viewportYOffset: gl.getUniformLocation(program, "u_viewportYOffset"),
      cleanGate: gl.getUniformLocation(program, "u_cleanGate"),
      kaleidoSegments: gl.getUniformLocation(program, "u_kaleidoSegments"),
      history: gl.getUniformLocation(program, "u_history"),
      audioTex: gl.getUniformLocation(program, "u_audioTex"),
      noiseTex: gl.getUniformLocation(program, "u_noiseTex"),
    };
    return { program, loc };
  }

  registerSceneSource(sceneId, source) {
    this.sceneSources.set(sceneId, source);
    if (!this.gl || this.lost) return;
    const entry = this._compileSceneProgram(source);
    this.scenePrograms.set(sceneId, entry);
    if (!this.present) {
      const gl = this.gl;
      this.present = link(gl, VERTEX_SOURCE, PRESENT_SOURCE);
      this.presentLoc = {
        frame: gl.getUniformLocation(this.present, "u_frame"),
        resolution: gl.getUniformLocation(this.present, "u_resolution"),
        bloom: gl.getUniformLocation(this.present, "u_bloom"),
        emission: gl.getUniformLocation(this.present, "u_emission"),
      };
    }
    if (sceneId === this.activeSceneId || !this.composite) {
      this.composite = entry.program;
      this.compositeLoc = entry.loc;
    }
    this.ready = true;
    this.error = "";
  }

  setActiveSceneId(sceneId) {
    if (!sceneId) return;
    this.activeSceneId = sceneId;
    const entry = this.scenePrograms.get(sceneId) || this.scenePrograms.values().next().value;
    if (entry) {
      this.composite = entry.program;
      this.compositeLoc = entry.loc;
    }
  }

  updateAudioTexture({ analyser = null, frequencyDb = null, waveform = null, perceptualBytes = null, isSilent = false, syntheticBeat = null } = {}) {
    if (isSilent) {
      this.audioPacker.fillSilence();
    } else if (perceptualBytes && perceptualBytes.length === this.audioPacker.data.length) {
      this.audioPacker.data.set(perceptualBytes);
    } else if (analyser) {
      this.audioPacker.packFromAnalyser(analyser, { isSilent: false });
    } else if (frequencyDb && waveform) {
      this.audioPacker.packFloatSnapshot(frequencyDb, waveform, { isSilent: false });
    } else if (syntheticBeat) {
      this.audioPacker.packSyntheticBeat(syntheticBeat);
    } else {
      this.audioPacker.fillSilence();
    }
    if (this.gl && !this.lost && this.audioTexture) {
      uploadAudioR8Texture(this.gl, this.audioTexture, this.audioPacker.data);
    }
  }

  setSceneSource(source) {
    this.sceneSource = source;
    this.registerSceneSource("custom-scene", source);
  }

  _disposeTargets() {
    const gl = this.gl;
    if (!gl || !this.targets.length) return;
    for (const target of this.targets) {
      if (target.framebuffer) gl.deleteFramebuffer(target.framebuffer);
      if (target.depth) gl.deleteRenderbuffer(target.depth);
      if (target.texture) gl.deleteTexture(target.texture);
    }
    this.targets = [];
  }

  _ensureTargets() {
    if (!this.gl || this.lost || !this.width || !this.height) return;
    if (this.targets.length === 2 && this._targetW === this.width && this._targetH === this.height) return;
    const gl = this.gl;
    this._disposeTargets();
    this.targets = [makeTarget(gl, this.width, this.height, { depth: false }), makeTarget(gl, this.width, this.height, { depth: false })];
    this._targetW = this.width;
    this._targetH = this.height;
    this.index = 0;
    for (const target of this.targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, this.width, this.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(target.depth ? (gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT) : gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize(width, height) {
    this.width = Math.max(2, width);
    this.height = Math.max(2, height);
    if (!this.gl || this.lost) return;
    const gl = this.gl;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    // ZUR v7.1 FirePro V3900 DDR3 fast path: skip allocating offscreen post-FX RGBA8 FBOs unless a custom GLSL scene is registered.
    if (this.scenePrograms.size > 0) {
      this._ensureTargets();
    } else {
      this._disposeTargets();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  setFrame(frame) {
    this.frame = { ...this.frame, ...frame };
    const colors = frame.palette || [];
    for (let index = 0; index < 5; index += 1) {
      const color = colors[index] || [0, 0, 0];
      this.palette[index * 3] = color[0];
      this.palette[index * 3 + 1] = color[1];
      this.palette[index * 3 + 2] = color[2];
    }
  }

  render() {
    if (!this.ready || this.lost || !this.gl || !this.composite) return;
    const gl = this.gl;
    const frame = this.frame;
    const bypassBloom = shouldBypassBloomPass(frame.bloom);
    const bypassHistory = !(frame.trailHalfLifeMs > 1);
    // ZUR v7.1 DDR3 fast path: when bloom <= 0.001 and no trail history FBO is needed, render directly to default framebuffer.
    if (bypassBloom && bypassHistory) {
      gl.bindVertexArray(this.vao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      if ((Number.isFinite(frame.emission) ? frame.emission : 1) <= 0.001) {
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      gl.useProgram(this.composite);
      const loc = this.compositeLoc;
      gl.uniform1f(loc.time, frame.time);
      gl.uniform1f(loc.delta, frame.delta);
      gl.uniform2f(loc.resolution, this.width, this.height);
      gl.uniform1f(loc.rms, frame.rms);
      gl.uniform1f(loc.sub, frame.sub);
      gl.uniform1f(loc.bass, frame.bass);
      gl.uniform1f(loc.mid, frame.mid);
      gl.uniform1f(loc.high, frame.high);
      gl.uniform1f(loc.onset, frame.onset);
      gl.uniform1f(loc.beat, frame.beat);
      gl.uniform3fv(loc.palette, this.palette);
      gl.uniform1f(loc.gain, frame.gain);
      gl.uniform1f(loc.complexity, frame.complexity);
      gl.uniform1f(loc.trail, 0.001);
      gl.uniform1f(loc.shake, frame.cameraShake);
      if (loc.viewportXOffset) gl.uniform1f(loc.viewportXOffset, frame.viewportXOffset || 0);
      if (loc.viewportYOffset) gl.uniform1f(loc.viewportYOffset, frame.viewportYOffset || 0);
      if (loc.cleanGate) gl.uniform1f(loc.cleanGate, Number.isFinite(frame.cleanGate) ? frame.cleanGate : 1);
      if (loc.kaleidoSegments) gl.uniform1f(loc.kaleidoSegments, frame.kaleidoSegments ?? 0);
      if (this.audioTexture && loc.audioTex) {
        gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, this.audioTexture);
        gl.uniform1i(loc.audioTex, AUDIO_TEX_UNIT);
      }
      if (this.noiseTexture && loc.noiseTex) {
        gl.activeTexture(gl.TEXTURE0 + NOISE_TEX_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, this.noiseTexture);
        gl.uniform1i(loc.noiseTex, NOISE_TEX_UNIT);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    this._ensureTargets();
    if (this.targets.length < 2) return;
    const read = this.targets[this.index];
    const write = this.targets[1 - this.index];
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.composite);
    const loc = this.compositeLoc;
    gl.uniform1f(loc.time, frame.time);
    gl.uniform1f(loc.delta, frame.delta);
    gl.uniform2f(loc.resolution, this.width, this.height);
    gl.uniform1f(loc.rms, frame.rms);
    gl.uniform1f(loc.sub, frame.sub);
    gl.uniform1f(loc.bass, frame.bass);
    gl.uniform1f(loc.mid, frame.mid);
    gl.uniform1f(loc.high, frame.high);
    gl.uniform1f(loc.onset, frame.onset);
    gl.uniform1f(loc.beat, frame.beat);
    gl.uniform3fv(loc.palette, this.palette);
    gl.uniform1f(loc.gain, frame.gain);
    gl.uniform1f(loc.complexity, frame.complexity);
    gl.uniform1f(loc.trail, frame.trailHalfLifeMs);
    gl.uniform1f(loc.shake, frame.cameraShake);
    if (loc.viewportXOffset) gl.uniform1f(loc.viewportXOffset, frame.viewportXOffset || 0);
    if (loc.viewportYOffset) gl.uniform1f(loc.viewportYOffset, frame.viewportYOffset || 0);
    if (loc.cleanGate) gl.uniform1f(loc.cleanGate, Number.isFinite(frame.cleanGate) ? frame.cleanGate : 1);
    if (loc.kaleidoSegments) gl.uniform1f(loc.kaleidoSegments, frame.kaleidoSegments ?? 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, read.texture);
    gl.uniform1i(loc.history, 0);
    if (this.audioTexture && loc.audioTex) {
      gl.activeTexture(gl.TEXTURE0 + AUDIO_TEX_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, this.audioTexture);
      gl.uniform1i(loc.audioTex, AUDIO_TEX_UNIT);
    }
    if (this.noiseTexture && loc.noiseTex) {
      gl.activeTexture(gl.TEXTURE0 + NOISE_TEX_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, this.noiseTexture);
      gl.uniform1i(loc.noiseTex, NOISE_TEX_UNIT);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.present);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, write.texture);
    gl.uniform1i(this.presentLoc.frame, 0);
    gl.uniform2f(this.presentLoc.resolution, this.width, this.height);
    gl.uniform1f(this.presentLoc.bloom, bypassBloom ? 0.0 : frame.bloom);
    gl.uniform1f(this.presentLoc.emission, Number.isFinite(frame.emission) ? frame.emission : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.index = 1 - this.index;
  }
}
