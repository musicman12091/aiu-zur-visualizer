import {
  AGENTS_PER_ROW,
  BYTES_PER_AGENT,
  DEFAULT_PARTICLES,
  FLOATS_PER_AGENT,
  FLOW_DAMPING_PER_STEP,
  FLOW_MODES,
  FORMATION_TYPES,
  MAX_PARTICLES,
  MAX_STEPS_PER_FRAME,
  dartVertexCount,
  planSimStep,
  createShockBuffer,
  dampingRateFromRetention,
  billboardBasis,
  effectiveTrailLength,
  lissajous,
  OSCILLATION_TYPES,
  PULSE_LAYOUTS,
  TRAIL_TYPES,
  densityScaleBoost,
  densityTrailScale,
  keepForDt,
  minRenderRadiusPx,
  PARTICLE_STYLES,
  COLOR_PALETTES,
  KINETIC_MODES,
  REACTIVITY_MODES,
  NEON_VORTEX_ORBIT_DIST,
  SWARM_ORBIT_SPEED_DEFAULT,
  SWARM_PITCH_SPEED_DEFAULT,
  squareAspectOrbitScale,
  writeSwarmOrbitEye,
  cleanGate,
  gatedTrailKeep,
  maxBandEnergy,
  reactivityEmission,
  clampCameraZoom,
  normalizeParticles,
  projectionScales,
  resolveParticleCount,
  simStateBytes,
  tauFromKeep60,
  trailKeepFactor,
  trailRadianceScale,
  visibleThreshold,
} from "./particleMath.js";
import { sampleLogoTargets } from "./LogoAttractor.js";
import { capKeepFactor, trailEnergyNorm } from "./PostProcessPass.js";

export const SHADER_FILES = Object.freeze({
  sim: "sim.vert.glsl",
  simFrag: "sim.frag.glsl",
  renderVert: "render.vert.glsl",
  renderFrag: "render.frag.glsl",
  postVert: "post.vert.glsl",
  trailFrag: "trail.frag.glsl",
  kaleidoFrag: "kaleido.frag.glsl",
  coreFrag: "core.frag.glsl",
});

/** Fetches every Stage 2 shader next to src/shaders/. */
export async function loadParticleShaders(baseUrl) {
  const entries = await Promise.all(Object.entries(SHADER_FILES).map(async ([key, file]) => {
    const response = await fetch(new URL(`../shaders/${file}`, baseUrl));
    if (!response.ok) throw new Error(`Could not load ${file}`);
    return [key, await response.text()];
  }));
  return Object.fromEntries(entries);
}

export const SPAWN_HALF = 1.25 * 3.2;

/** Deterministic initial state (allocated once). */
export function seedParticleState(count = MAX_PARTICLES, seed = 0x2f981b9d) {
  const data = new Float32Array(count * FLOATS_PER_AGENT);
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < count; i += 1) {
    const o = i * FLOATS_PER_AGENT;
    // ZUR-GH-014: uniform ball of radius SPAWN_HALF (never a cube: un-converged 256k agents used to show a square box).
    const cz = rand() * 2 - 1;
    const ca = rand() * Math.PI * 2;
    const cr = SPAWN_HALF * Math.cbrt(Math.max(rand(), 1e-6));
    const cs = Math.sqrt(Math.max(0, 1 - cz * cz));
    data[o] = Math.cos(ca) * cs * cr;
    data[o + 1] = Math.sin(ca) * cs * cr;
    data[o + 2] = cz * cr;
    data[o + 3] = rand();
    data[o + 4] = (rand() - 0.5) * 0.4;
    data[o + 5] = (rand() - 0.5) * 0.4;
    data[o + 6] = (rand() - 0.5) * 0.4;
    data[o + 7] = rand();
  }
  return data;
}

function compile(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "compile failed";
    gl.deleteShader(shader);
    throw new Error(`${label}: ${log}`);
  }
  return shader;
}

function link(gl, vertexSource, fragmentSource, label, varyings) {
  const program = gl.createProgram();
  const vs = compile(gl, gl.VERTEX_SHADER, vertexSource, `${label}.vert`);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSource, `${label}.frag`);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  if (varyings) gl.transformFeedbackVaryings(program, varyings, gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || "link failed";
    gl.deleteProgram(program);
    throw new Error(`${label}: ${log}`);
  }
  return program;
}

function locations(gl, program, names) {
  const out = {};
  for (const name of names) out[name] = gl.getUniformLocation(program, name);
  return out;
}

// --- tiny allocation-free mat4 helpers (column-major) ---
function perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  out.fill(0);
  const scales = projectionScales(f, aspect);
  out[0] = scales.x;
  out[5] = scales.y;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function lookAt(out, eye, target) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = zz; // cross(up=(0,1,0), z)
  let xy = 0;
  let xz = -zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function multiply(out, a, b) {
  for (let c = 0; c < 4; c += 1) {
    const b0 = b[c * 4];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

/** ZUR v9.1: extra framing zoom for new formations whose spec-fixed extent is small in the +/-4 volume (swarm scene only). */
export const V91_PRESENCE_ZOOM = Object.freeze({ "bipolar-magnetic-dipole": 1.2 });

const SIM_UNIFORMS = [
  "u_dt", "u_time", "u_mode", "u_count", "u_damping", "u_rms", "u_sub", "u_bass", "u_mid", "u_high",
  "u_onset", "u_waveSpeed", "u_shock", "u_neighbors", "u_useNeighbors",
  "u_particleStyle", "u_kineticMode", "u_reactivityGain",
  "u_formationType", "u_oscillationType", "u_oscillationAmount", "u_oscillationSpeed", "u_pulseLayout", "u_megastructure", "u_bands",
  "u_billboardRight", "u_billboardUp", "u_cleanGate", "u_reactivityMode",
];
const RENDER_UNIFORMS = [
  "u_viewProj", "u_camPos", "u_resolution", "u_projScale", "u_shape", "u_size", "u_minRadiusPx",
  "u_visibleThreshold", "u_exposure", "u_palette", "u_time", "u_high", "u_rms", "u_intensity",
  "u_radianceScale", "u_lightDir", "u_rimColor",
  "u_trailType", "u_trailLength", "u_densityScaleBoost", "u_pulseLayout", "u_bands",
  "u_particleSize", "u_activeCount", "u_viewportXOffset", "u_viewportYOffset", "u_trailEnergyNorm",
  "u_cameraZoom", "u_particleStyle", "u_colorPalette", "u_formationType", "u_reactivityGain",
  "u_bass", "u_onset", "u_treble", "u_spectralCentroid", "u_kineticMode", "u_megastructure",
  "u_reactivityMode", "u_highMid", "u_hueShift", "u_hueCycleSpeed", "u_neuralPhase",
  "u_silenceGain", "u_fluxMid", "u_fluxHigh",
];
const POST_UNIFORMS = [
  "u_scene", "u_resolution", "u_kaleidoSegments", "u_kaleidoAngle", "u_kaleidoZoom",
  "u_exposure", "u_blackFloor", "u_viewportXOffset", "u_viewportYOffset", "u_paletteHue", "u_coreSpecular", "u_colorPalette",
];

// ZUR v9.0-C: Live full-screen Physarum slime-mold chemotaxis trail background rendered FIRST behind
// additive "AI: UNDERGROUND" logo particles SECOND (with gl.DEPTH_TEST strictly disabled).
const LOGO_PHYSARUM_UPDATE_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform vec4 u_texSize;
uniform sampler2D u_prevTrail;
uniform float u_time;
uniform float u_decay;
uniform float u_silenceGain;
uniform float u_bass;
uniform float u_mid;
uniform float u_onset;
uniform int u_frame;
uniform int u_colorPalette;

out vec4 fragColor;

const float TAU = 6.28318530718;

float physarumField2D(vec2 p, float t) {
  vec2 q1 = p * 2.35 + vec2(sin(p.y * 1.8 + t * 0.34), cos(p.x * 1.8 - t * 0.29)) * 0.52;
  float r1 = 1.0 - abs(sin(q1.x) * cos(q1.y) + sin(q1.y * 1.3 - q1.x * 0.7) * 0.5) * 0.72;
  vec2 q2 = p * 4.70 + vec2(cos(q1.y * 1.6 - t * 0.22), sin(q1.x * 1.6 + t * 0.26)) * 0.38;
  float r2 = 1.0 - abs(sin(q2.x + q2.y) * cos(q2.x - q2.y));
  return clamp(r1 * r1 * 0.62 + r2 * r2 * 0.38, 0.0, 1.0);
}

float ditherIgnTpdf(vec2 fragPx, int frame) {
  uint uf = uint(max(frame, 0)) & 1023u;
  float f = float(uf);
  vec2 p1 = fragPx + f * vec2(5.588238, 3.141592);
  vec2 p2 = fragPx + (f + 13.0) * vec2(2.718281, 7.389056);
  float u1 = fract(52.9829189 * fract(dot(p1, vec2(0.06711056, 0.00583715))));
  float u2 = fract(52.9829189 * fract(dot(p2, vec2(0.06711056, 0.00583715))));
  return (u1 + u2 - 1.0) * (1.0 / 255.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy * u_texSize.zw;
  vec2 iso = (2.0 * gl_FragCoord.xy - u_texSize.xy) / min(u_texSize.x, u_texSize.y);

  // 3-sensor Physarum chemotaxis gradient steering across the full 1000x1000 / 1332x750 field
  float eps = 0.035;
  float fC = physarumField2D(iso, u_time);
  float fX = physarumField2D(iso + vec2(eps, 0.0), u_time);
  float fY = physarumField2D(iso + vec2(0.0, eps), u_time);
  vec2 grad = vec2(fX - fC, fY - fC) / eps;
  vec2 curl = vec2(grad.y, -grad.x);
  vec2 flow = (grad * 0.55 + curl * 0.85) * (0.0042 + 0.0034 * clamp(u_bass * 0.6 + u_onset * 0.9, 0.0, 1.5));

  vec2 uvAdv = clamp(uv - flow, u_texSize.zw * 0.5, vec2(1.0) - u_texSize.zw * 0.5);
  vec3 prev = textureLod(u_prevTrail, uvAdv, 0.0).rgb;

  // Crisp slime-mold filament ridge emission across ~24% of the field (preserving 65%-75% deep obsidian voids)
  float filament = smoothstep(0.54, 0.72, fC);
  vec3 baseCol = vec3(0.02, 0.66, 0.96);
  if (u_colorPalette == 4) {
    baseCol = mix(vec3(0.88, 0.48, 0.04), vec3(0.04, 0.76, 0.96), clamp(filament, 0.0, 1.0));
  } else if (u_colorPalette == 3) {
    baseCol = vec3(0.92, 0.03, 0.06);
  } else if (u_colorPalette == 2) {
    baseCol = vec3(0.62, 0.76, 0.92);
  } else if (u_colorPalette == 1) {
    float h = fract(length(iso) * 0.35 + u_time * 0.06);
    baseCol = 0.5 + 0.5 * cos(TAU * (h + vec3(0.0, 0.33, 0.67)));
  }

  float deposit = filament * (0.085 + 0.115 * clamp(u_mid * 0.6 + u_bass * 0.5 + u_onset * 0.8, 0.0, 1.6));
  vec3 decayed = max(prev * u_decay - vec3(0.5 / 255.0), vec3(0.0));
  float dither = ditherIgnTpdf(floor(gl_FragCoord.xy), u_frame) * u_silenceGain;
  vec3 nextCol = clamp(decayed + baseCol * deposit * u_silenceGain + vec3(dither), vec3(0.0), vec3(1.0));
  fragColor = vec4(nextCol * step(1e-5, u_silenceGain), 1.0);
}
`;

const LOGO_PHYSARUM_BLIT_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform vec4 u_texSize;
uniform sampler2D u_physarumTex;
uniform float u_silenceGain;

out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy * u_texSize.zw;
  vec3 raw = textureLod(u_physarumTex, uv, 0.0).rgb;
  float peak = max(raw.r, max(raw.g, raw.b));
  vec3 trail = min(raw * smoothstep(0.07, 0.24, peak) * 0.052, vec3(0.022)) * u_silenceGain;
  fragColor = vec4(trail * step(1e-5, u_silenceGain), 1.0);
}
`;

/**
 * WebGL2 transform-feedback particle scene. Shares the Stage 1 ShaderHost
 * context; renders Pass 1 into its own scene FBO and Pass 2 (kaleidoscope +
 * tone map) into the default framebuffer.
 */
export class ParticleSystem3D {
  constructor(gl, sources, { mobile = false } = {}) {
    this.gl = gl;
    this.sources = sources;
    this.mobile = mobile;
    this.ready = false;
    this.error = "";
    this.width = 0;
    this.height = 0;
    this.read = 0;
    this.simTime = 0;
    this.neuralPhase = 0;
    this.stepsLastFrame = 0;
    this.dartVerts = 12;
    this.coreEye = null;
    this.coreForwardOut = null;
    this.totalSteps = 0;
    this.framesRendered = 0;
    this.autoCount = resolveParticleCount("16k", mobile);
    this.slowWindows = 0;
    this.count = this.autoCount;
    this.sceneFormat = "none";
    this.kaleidoAngle = 0;
    this.kickVelocity = 0;
    this.prevOnset = 0;
    this.lastShockAt = -10;
    this.shockCursor = 0;
    this.shock = createShockBuffer(); // every slot starts empty (w < 0), see sim.vert.glsl
    this.logoText = DEFAULT_PARTICLES.attractorText;
    this.logoTargets = sampleLogoTargets(this.logoText, MAX_PARTICLES);
    this.logoPhysarumTargets = [];
    this.logoPhysarumRead = 0;
    this._logoPhysarumWasLit = false;
    this._wasAlwaysLit = false;
    this.lastLogoLayerOrder = [];
    this.viewProj = new Float32Array(16);
    this.view = new Float32Array(16);
    this.proj = new Float32Array(16);
    this.eye = new Float32Array(3);
    this.origin = new Float32Array(3);
    this.coreForward = new Float32Array(3);
    this.coreRight = new Float32Array(3);
    this.coreUp = new Float32Array(3);
    this.billboardRight = new Float32Array([1, 0, 0]);
    this.billboardUp = new Float32Array([0, 1, 0]);
    this.lightDir = new Float32Array([0.35, 0.82, 0.45]);
    this.rimColor = new Float32Array(3);
    this.bands = new Float32Array(5);
    this.initialState = seedParticleState(MAX_PARTICLES);
    this.init();
  }

  init() {
    const gl = this.gl;
    this.ready = false;
    try {
      const s = this.sources;
      this.simProgram = link(gl, s.sim, s.simFrag, "sim", ["v_pos", "v_vel"]);
      this.renderProgram = link(gl, s.renderVert, s.renderFrag, "render");
      this.trailProgram = link(gl, s.postVert, s.trailFrag, "trail");
      this.postProgram = link(gl, s.postVert, s.kaleidoFrag, "kaleido");
      this.coreProgram = link(gl, s.postVert, s.coreFrag, "fractal-core");
      this.physarumBgUpdateProgram = link(gl, s.postVert, LOGO_PHYSARUM_UPDATE_FRAG, "logo-physarum-update");
      this.physarumBgBlitProgram = link(gl, s.postVert, LOGO_PHYSARUM_BLIT_FRAG, "logo-physarum-blit");
      this.simLoc = locations(gl, this.simProgram, SIM_UNIFORMS);
      this.renderLoc = locations(gl, this.renderProgram, RENDER_UNIFORMS);
      this.trailLoc = locations(gl, this.trailProgram, ["u_fade", "u_trailType", "u_trailLength", "u_time"]);
      this.postLoc = locations(gl, this.postProgram, POST_UNIFORMS);
      this.physarumBgUpdateLoc = locations(gl, this.physarumBgUpdateProgram, [
        "u_texSize", "u_prevTrail", "u_time", "u_decay", "u_silenceGain",
        "u_bass", "u_mid", "u_onset", "u_frame", "u_colorPalette",
      ]);
      this.physarumBgBlitLoc = locations(gl, this.physarumBgBlitProgram, [
        "u_texSize", "u_physarumTex", "u_silenceGain",
      ]);
      this.coreLoc = locations(gl, this.coreProgram, [
        "u_resolution", "u_eye", "u_forward", "u_right", "u_up", "u_palette", "u_time", "u_bass", "u_lowMid", "u_onset", "u_steps",
        "u_cameraZoom", "u_colorPalette", "u_spectralCentroid", "u_hueCycleSpeed", "u_viewportXOffset", "u_viewportYOffset", "u_emission", "u_hueShift",
      ]);

      // Ping-pong interleaved Float32 state: [a_pos vec4 | a_vel vec4] x MAX_PARTICLES.
      this.buffers = [gl.createBuffer(), gl.createBuffer()];
      for (const buffer of this.buffers) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, this.initialState, gl.DYNAMIC_COPY);
      }
      this.logoTargetVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.logoTargetVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.logoTargets, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      this.updateVaos = [gl.createVertexArray(), gl.createVertexArray()];
      this.renderVaos = [gl.createVertexArray(), gl.createVertexArray()];
      for (let i = 0; i < 2; i += 1) {
        this._bindStateVao(this.updateVaos[i], this.buffers[i], 0, true);
        this._bindStateVao(this.renderVaos[i], this.buffers[i], 1);
      }
      this.emptyVao = gl.createVertexArray();
      gl.bindVertexArray(null);
      this.tf = gl.createTransformFeedback();

      // Neighbor texture: GPU-side copy of the read buffer (2 RGBA32F texels / agent).
      this.neighborTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.neighborTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, AGENTS_PER_ROW * 2, MAX_PARTICLES / AGENTS_PER_ROW);
      gl.bindTexture(gl.TEXTURE_2D, null);

      this.hdrSupported = false;
      this.read = 0;
      this.scene = null;
      this.ready = true;
      this.error = "";
      if (this.width && this.height) this.resize(this.width, this.height);
    } catch (error) {
      this.error = error?.message || String(error);
      this.ready = false;
      throw error;
    }
  }

  _bindStateVao(vao, buffer, divisor, withLogoTarget = false) {
    const gl = this.gl;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, BYTES_PER_AGENT, 0);
    gl.vertexAttribDivisor(0, divisor);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, BYTES_PER_AGENT, 16);
    gl.vertexAttribDivisor(1, divisor);
    if (withLogoTarget) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.logoTargetVBO);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, 0);
      gl.vertexAttribDivisor(2, 0);
    } else {
      gl.disableVertexAttribArray(2);
      gl.vertexAttribDivisor(2, 0);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  _makeSceneTarget(internalFormat, format, type) {
    // ZUR v7.4 DDR3 zero-chop FBO: RGBA8 color-only target (zero DEPTH_COMPONENT24 allocation on particle FBO).
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, this.width, this.height, 0, format, type, null);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!complete) {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      return null;
    }
    return { texture, depth: null, framebuffer };
  }

  resize(width, height) {
    this.width = Math.max(2, width);
    this.height = Math.max(2, height);
    if (!this.ready) return;
    const gl = this.gl;
    if (this.scene) {
      gl.deleteFramebuffer(this.scene.framebuffer);
      if (this.scene.depth) gl.deleteRenderbuffer(this.scene.depth);
      gl.deleteTexture(this.scene.texture);
      this.scene = null;
    }
    if (this.logoPhysarumTargets?.length) {
      for (const tgt of this.logoPhysarumTargets) {
        if (tgt?.framebuffer) gl.deleteFramebuffer(tgt.framebuffer);
        if (tgt?.texture) gl.deleteTexture(tgt.texture);
      }
      this.logoPhysarumTargets = [];
    }
    // ZUR v7.1 / v7.4 FirePro V3900 DDR3 bandwidth fast path: RGBA8 color-only offscreen FBO (zero depth buffer).
    this.scene = this._makeSceneTarget(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    this.sceneFormat = "RGBA8";
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const physA = this._makeSceneTarget(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    const physB = this._makeSceneTarget(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    if (physA && physB) {
      for (const tgt of [physA, physB]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.framebuffer);
        gl.viewport(0, 0, this.width, this.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      this.logoPhysarumTargets = [physA, physB];
      this.logoPhysarumRead = 0;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** ZUR-GH-009: tiers are fixed (64k..256k); the auto tier was removed, so FPS windows no longer change the count. */
  reportFps() {
    this.slowWindows = 0;
  }

  resetAuto() {
    this.slowWindows = 0;
  }

  /** ZUR-GH-014: RenderHost pauses the swarm completely (no sim step, no draw) on spectral-canyon-3d / aurora-ribbons. */
  pause() {
    this.paused = true;
    this.simPaused = true;
    this.stepsLastFrame = 0;
  }

  triggerShockwave(rms = 0) {
    this._pushShock(this.simTime, rms);
  }

  _pushShock(time, rms) {
    const group = (this.shockCursor * 3 + 1) % 5;
    const p = lissajous(group, time);
    const o = this.shockCursor * 4;
    this.shock[o] = p[0] + (Math.sin(time * 7.1) * 0.8);
    this.shock[o + 1] = p[1] + (Math.cos(time * 5.3) * 0.5);
    this.shock[o + 2] = p[2] + (Math.sin(time * 3.7) * 0.8);
    this.shock[o + 3] = time;
    this.shockCursor = (this.shockCursor + 1) % 4;
    this.lastShockAt = time;
    this.kickVelocity += 1.2 + rms * 2;
  }

  /**
   * frame: ShaderHost.frame (time, delta, bands, onset, gain, trailHalfLifeMs)
   * palette: ShaderHost.palette Float32Array(15)
   * extras: { pulse: boolean (pulse-field-3d), bands: [sub, bass, lowMid, highMid, treble],
   *   viewportYOffset: NDC lift for the portrait HUD drawer (0 when hidden) }
   */
  render(frame, palette, particlesInput, visual, canvasWidth, canvasHeight, extras = {}) {
    if (!this.ready || !this.scene) return;
    const gl = this.gl;
    const inputParticles = particlesInput || normalizeParticles(null);
    // ZUR-GH-014: Megastructure always flies its own fractal-core orbit swarm, so a stored Brain / Wormhole / Logo /
    // Ferrofluid formation can never composite on top of the Mandelbulb (the stored formation is kept for later).
    const particles = extras.megastructure && inputParticles.formationType !== "fractal-core"
      ? { ...inputParticles, formationType: "fractal-core" } : inputParticles;
    this.paused = false;
    const dt = Math.min(Math.max(frame.delta || 0, 0), 0.25);
    const modeIndex = Math.max(0, FLOW_MODES.indexOf(particles.flowMode));
    const tierCount = resolveParticleCount(particles.particleCountTier, this.mobile);
    this.count = tierCount;
    // Logo glyph needs dense coverage; floor active agents at 16k even if HUD tier is 2k.
    if (particles.formationType === "logo-attractor") {
      this.count = Math.max(this.count, 16384);
    }
    const count = this.count;
    // ZUR v9.1: transform feedback and the instanced draw both run over the prefix 0..count-1 of the ping-pong buffers,
    // so the "8k" tier (8,192 agents) touches exactly the first 256 KB of state per step.
    this.stateBytes = simStateBytes(count);
    const attractorText = particles.attractorText || DEFAULT_PARTICLES.attractorText;
    if (attractorText !== this.logoText) {
      this.logoText = attractorText;
      this.logoTargets = sampleLogoTargets(attractorText, MAX_PARTICLES);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.logoTargetVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.logoTargets);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
    const styleIndex = Math.max(0, PARTICLE_STYLES.indexOf(particles.particleStyle));
    const paletteIndex = Math.max(0, COLOR_PALETTES.indexOf(particles.colorPalette));
    // ZUR v9.1: presence is 1 for every formation outside V91_PRESENCE_ZOOM, for pulse scenes and for the megastructure.
    const presenceZoom = !extras.pulse && !extras.megastructure ? (V91_PRESENCE_ZOOM[particles.formationType] ?? 1) : 1;
    const zoom = clampCameraZoom(clampCameraZoom(particles.cameraZoom) * presenceZoom);
    const formationIndex = Math.max(0, FORMATION_TYPES.indexOf(particles.formationType));
    const centroid = extras.spectralCentroid ?? 0.5;
    const pulse = Boolean(extras.pulse);
    const pulseLayout = pulse ? Math.max(0, PULSE_LAYOUTS.indexOf(particles.pulseLayout)) : -1;
    const trailType = Math.max(0, TRAIL_TYPES.indexOf(particles.trailType));
    // ZUR-GH-007: logo-attractor clamps the effective trail decay (fade + capsule stretch) so glyphs stay sharp.
    const trailLength = effectiveTrailLength(particles.formationType, particles.trailLength);
    const viewportXOffset = extras.viewportXOffset || 0;
    const viewportYOffset = extras.viewportYOffset || 0;
    const densityBoost = densityScaleBoost(count, particles.densityAutoScale);
    for (let i = 0; i < 5; i += 1) this.bands[i] = Math.max(0, extras.bands?.[i] || 0);
    // ZUR-GH-013 true silence-to-peak gate (render.vert.glsl recomputes the same smoothstep from u_bands).
    const reactivityMode = REACTIVITY_MODES.includes(particles.reactivityMode) ? particles.reactivityMode : "true-gate";
    const reactivityIndex = REACTIVITY_MODES.indexOf(reactivityMode);
    const gate = frame.isSilent ? 0 : cleanGate(maxBandEnergy(this.bands), particles.reactivityGain);
    const emission = reactivityEmission(reactivityMode, gate);
    const perceptual = extras.perceptual || frame.perceptual || null;
    const rawSilenceGain = Number.isFinite(extras.silenceGain)
      ? extras.silenceGain
      : Number.isFinite(frame.silenceGain)
        ? frame.silenceGain
        : emission;
    const silenceGain = (frame.isSilent || emission <= 0.001) ? 0 : Math.min(1, Math.max(0, rawSilenceGain));
    const fluxMid = perceptual ? Math.max(0, perceptual.fluxMid || 0) : Math.max(0, (frame.onset || 0) * 0.45 * silenceGain);
    const fluxHigh = perceptual ? Math.max(0, perceptual.fluxHigh || 0) : Math.max(0, (frame.onset || 0) * 0.50 * silenceGain);
    this.cleanGate = gate;
    this.emission = emission;
    this.silenceGain = silenceGain;
    this.reactivityMode = reactivityMode;

    // Predator shockwave ring buffer: audio onset rising edge, or an ambient pulse in silence.
    const onset = frame.onset || 0;
    if (onset > 0.55 && this.prevOnset <= 0.55 && this.simTime - this.lastShockAt > 0.25) {
      this._pushShock(this.simTime, frame.rms || 0);
    } else if (reactivityMode === "ambient-vj" && (frame.rms || 0) < 0.01 && this.simTime - this.lastShockAt > 7) {
      // ambient-vj only: idle shockwave in silence (true-gate / ember-floor stay still and dark)
      this._pushShock(this.simTime, 0);
    }
    this.prevOnset = onset;

    // ZUR-GH-012: strictly one transform-feedback step per frame, dt = min(frameDt, 1/30). No catch-up accumulator.
    const plan = planSimStep(frame.delta || 0);
    // ZUR-GH-014: pulse-field-3d draws an analytic dot lattice (render.vert.glsl pulseLatticeNode), so the swarm
    // transform-feedback simulation is paused there; only the lattice clock advances.
    const steps = pulse ? 0 : Math.min(plan.steps, MAX_STEPS_PER_FRAME);
    const simDt = plan.simDt;
    if (pulse) this.simTime += simDt;
    this.neuralPhase = (this.neuralPhase + simDt * (0.68 + 2.45 * onset + 0.85 * (frame.bass || 0)) * gate) % 1024;
    this.stepsLastFrame = steps;
    this.simPaused = pulse;

    const neonVortex = !pulse && !extras.megastructure && particles.formationType === "neon-tunnel";
    const neuralBrain = !pulse && !extras.megastructure && particles.formationType === "neural-brain";
    const waveGrid = pulse && particles.pulseLayout === "wave-grid";
    const cameraMode = visual?.cameraMode || "orbit-3d";
    const mega = Boolean(extras.megastructure);
    const camTime = this.simTime + steps * simDt;
    let baseDist = neonVortex ? (NEON_VORTEX_ORBIT_DIST - (frame.bass || 0) * 0.35)
      : neuralBrain ? (10.6 - (frame.bass || 0) * 0.30)
      : (11.5 - (frame.bass || 0) * 0.90);
    if (mega && cameraMode === "tunnel-fly") baseDist = 9.4 + Math.sin(camTime * 0.55) * 2.0 - (frame.bass || 0) * 0.75;
    baseDist *= squareAspectOrbitScale(this.width / (this.height || 1));
    writeSwarmOrbitEye(
      this.eye,
      camTime,
      particles.kaleidoSegments || 0,
      cameraMode === "static" ? "static" : cameraMode === "tunnel-fly" ? "tunnel-fly" : cameraMode === "beat-bank" ? "beat-bank" : "orbit-3d",
      baseDist,
      waveGrid,
      SWARM_ORBIT_SPEED_DEFAULT,
      SWARM_PITCH_SPEED_DEFAULT,
    );

    const useNeighbors = modeIndex >= 2 && modeIndex <= 3 && !pulse ? 1 : 0;
    if (steps > 0) {
      gl.useProgram(this.simProgram);
      const L = this.simLoc;
      gl.uniform1f(L.u_dt, simDt);
      gl.uniform1i(L.u_mode, modeIndex);
      gl.uniform1i(L.u_count, count);
      gl.uniform1f(L.u_damping, dampingRateFromRetention(FLOW_DAMPING_PER_STEP[FLOW_MODES[modeIndex]]));
      gl.uniform1f(L.u_rms, frame.rms || 0);
      gl.uniform1f(L.u_sub, frame.sub || 0);
      gl.uniform1f(L.u_bass, frame.bass || 0);
      gl.uniform1f(L.u_mid, frame.mid || 0);
      gl.uniform1f(L.u_high, frame.high || 0);
      gl.uniform1f(L.u_onset, onset);
      gl.uniform1f(L.u_waveSpeed, 4.5);
      gl.uniform4fv(L.u_shock, this.shock);
      gl.uniform1i(L.u_useNeighbors, useNeighbors);
      gl.uniform1i(L.u_formationType, Math.max(0, FORMATION_TYPES.indexOf(particles.formationType)));
      gl.uniform1i(L.u_particleStyle, styleIndex);
      gl.uniform1i(L.u_kineticMode, Math.max(0, KINETIC_MODES.indexOf(particles.kineticMode)));
      gl.uniform1f(L.u_reactivityGain, particles.reactivityGain);
      gl.uniform1i(L.u_oscillationType, Math.max(0, OSCILLATION_TYPES.indexOf(particles.oscillationType)));
      gl.uniform1f(L.u_oscillationAmount, particles.oscillationAmount);
      gl.uniform1f(L.u_oscillationSpeed, particles.oscillationSpeed);
      gl.uniform1i(L.u_pulseLayout, pulseLayout);
      gl.uniform1i(L.u_megastructure, extras.megastructure ? 1 : 0);
      gl.uniform1fv(L.u_bands, this.bands);
      gl.uniform1f(L.u_cleanGate, gate);
      gl.uniform1i(L.u_reactivityMode, reactivityIndex);
      // ZUR-GH-007: logo glyph plane billboards onto the active camera (previous frame's eye; slow orbit).
      billboardBasis(this.eye, this.origin, this.billboardRight, this.billboardUp);
      gl.uniform3fv(L.u_billboardRight, this.billboardRight);
      gl.uniform3fv(L.u_billboardUp, this.billboardUp);
      gl.uniform1i(L.u_neighbors, 1);
      if (useNeighbors) {
        // GPU-side copy of the current state for 6-neighbor ring flocking (no CPU readback).
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.neighborTex);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, this.buffers[this.read]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AGENTS_PER_ROW * 2, Math.ceil(count / AGENTS_PER_ROW), gl.RGBA, gl.FLOAT, 0);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      }
      gl.enable(gl.RASTERIZER_DISCARD);
      for (let i = 0; i < steps; i += 1) {
        this.simTime += simDt;
        gl.uniform1f(L.u_time, this.simTime);
        const write = 1 - this.read;
        gl.bindVertexArray(this.updateVaos[this.read]);
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.tf);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.buffers[write]);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, count);
        gl.endTransformFeedback();
        // Hazard-free unbind before the buffer is used as a vertex source (Chrome ANGLE).
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
        gl.bindVertexArray(null);
        this.read = write;
      }
      gl.disable(gl.RASTERIZER_DISCARD);
      this.totalSteps += steps;
    }

    // Camera: ZUR v7.4 smooth 360-deg + +/-39-deg spherical lookAt(0,0,0) orbit when kaleidoSegments === 0, centered when > 0.
    const t = this.simTime;
    const aspect = this.width / this.height;
    perspective(this.proj, ((waveGrid ? 36 : 50) * Math.PI) / 180, aspect, 0.1, 60);
    lookAt(this.view, this.eye, this.origin);
    if (cameraMode === "beat-bank") {
      const bankDamp = (particles.kaleidoSegments || 0) > 0 ? 0.35 : 1.0;
      const bank = (Math.sin(t * 2.0) * 0.07 + (frame.onset || 0) * 0.18) * bankDamp;
      const c = Math.cos(bank);
      const s = Math.sin(bank);
      for (let column = 0; column < 4; column += 1) {
        const x = this.view[column * 4];
        const y = this.view[column * 4 + 1];
        this.view[column * 4] = x * c - y * s;
        this.view[column * 4 + 1] = x * s + y * c;
      }
    }
    multiply(this.viewProj, this.proj, this.view);

    // Pass 1: scene FBO — trail fade, then particles.
    // ZUR-GH-008: keepFactor capped at 0.90 for >= 16k agents (and <= 0.45 inside a formation/flow/scene transition);
    // u_trailEnergyNorm bounds the closed-form steady state 1 / (1 - keep) so long trails never wash out to white.
    const keep60 = capKeepFactor(
      trailKeepFactor(particles.trailType, trailLength) * densityTrailScale(count, particles.densityAutoScale),
      count,
      extras.trailKeepCap ?? 1,
    );
    const energyNorm = trailEnergyNorm(keep60);
    this.lastKeep60 = keep60;
    this.lastTrailEnergyNorm = energyNorm;
    const tau = tauFromKeep60(keep60);
    // ZUR v9.0.1: When Always Lit is toggled OFF during silence, immediately clear the scene trail FBO so Canvas B hits maxRGB === 0.
    const alwaysLitActive = Boolean(extras.alwaysLit);
    if (this._wasAlwaysLit && !alwaysLitActive && (frame.isSilent || emission <= 0.001)) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.framebuffer);
      gl.viewport(0, 0, this.width, this.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (this.logoPhysarumTargets.length === 2) {
        for (const tgt of this.logoPhysarumTargets) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.framebuffer);
          gl.viewport(0, 0, this.width, this.height);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        this._logoPhysarumWasLit = false;
      }
    }
    this._wasAlwaysLit = alwaysLitActive;
    // ZUR-GH-013: with the gate closed the trail fades with a 120 ms time constant (silence goes black fast).
    const keep = gatedTrailKeep(keepForDt(keep60, dt), dt, gate, reactivityMode);
    this.lastKeep = keep;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.trailProgram);
    gl.uniform1f(this.trailLoc.u_fade, 1 - keep);
    gl.uniform1i(this.trailLoc.u_trailType, trailType);
    gl.uniform1f(this.trailLoc.u_trailLength, trailLength);
    gl.uniform1f(this.trailLoc.u_time, t);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (extras.megastructure) {
      const C = this.coreLoc;
      const fl = Math.hypot(this.eye[0], this.eye[1], this.eye[2]) || 1;
      const forward = this.coreForward;
      const right = this.coreRight;
      const up = this.coreUp;
      forward[0] = -this.eye[0] / fl;
      forward[1] = -this.eye[1] / fl;
      forward[2] = -this.eye[2] / fl;
      const rightLength = Math.hypot(forward[2], forward[0]) || 1;
      right[0] = forward[2] / rightLength;
      right[1] = 0;
      right[2] = -forward[0] / rightLength;
      up[0] = right[1] * forward[2] - right[2] * forward[1];
      up[1] = right[2] * forward[0] - right[0] * forward[2];
      up[2] = right[0] * forward[1] - right[1] * forward[0];
      gl.useProgram(this.coreProgram);
      gl.uniform2f(C.u_resolution, this.width, this.height);
      gl.uniform3fv(C.u_eye, this.eye);
      this.coreEye = Array.from(this.eye);
      this.coreForwardOut = Array.from(forward);
      gl.uniform3fv(C.u_forward, forward);
      gl.uniform3fv(C.u_right, right);
      gl.uniform3fv(C.u_up, up);
      gl.uniform3fv(C.u_palette, palette);
      gl.uniform1f(C.u_time, t);
      gl.uniform1f(C.u_bass, frame.bass || 0);
      if (C.u_lowMid) gl.uniform1f(C.u_lowMid, this.bands[2]);
      if (C.u_onset) gl.uniform1f(C.u_onset, onset);
      gl.uniform1f(C.u_cameraZoom, zoom);
      gl.uniform1i(C.u_colorPalette, paletteIndex);
      gl.uniform1f(C.u_spectralCentroid, centroid);
      gl.uniform1i(C.u_steps, visual?.qualityTier === "safe" ? 16 : 24);
      // ZUR-GH-007: core, swarm (u_viewportYOffset in render.vert) and kaleido fold share one optical centre.
      gl.uniform1f(C.u_viewportXOffset, viewportXOffset);
      gl.uniform1f(C.u_viewportYOffset, viewportYOffset);
      gl.uniform1f(C.u_emission, emission);
      gl.uniform1f(C.u_hueShift, visual?.hueShift || 0);
      if (C.u_hueCycleSpeed) gl.uniform1f(C.u_hueCycleSpeed, visual?.hueCycleSpeed || 0);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // ZUR v9.0-C Keeper 2 Upgrade: For logo-attractor ("AI: UNDERGROUND"), draw the full-screen Physarum
    // chemotaxis trail background FIRST (with DEPTH_TEST off) before drawing additive logo particles SECOND.
    this.lastLogoLayerOrder.length = 0;
    const isLogoScene = !pulse && !extras.megastructure && particles.formationType === "logo-attractor";
    if (isLogoScene && this.logoPhysarumTargets.length === 2) {
      if (silenceGain <= 1e-5) {
        if (this._logoPhysarumWasLit) {
          for (const tgt of this.logoPhysarumTargets) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.framebuffer);
            gl.viewport(0, 0, this.width, this.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.framebuffer);
          gl.viewport(0, 0, this.width, this.height);
          this._logoPhysarumWasLit = false;
        }
      } else {
        this._logoPhysarumWasLit = true;
        const readPhys = this.logoPhysarumTargets[this.logoPhysarumRead];
        const writePhys = this.logoPhysarumTargets[1 - this.logoPhysarumRead];
        const physDecay = Math.pow(0.88, Math.max(dt * 60, 0.25));

        // Step A: Advance full-screen Physarum slime-mold trail ping-pong buffer (DEPTH_TEST off)
        gl.bindFramebuffer(gl.FRAMEBUFFER, writePhys.framebuffer);
        gl.viewport(0, 0, this.width, this.height);
        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.disable(gl.BLEND);
        gl.useProgram(this.physarumBgUpdateProgram);
        const UL = this.physarumBgUpdateLoc;
        gl.uniform4f(UL.u_texSize, this.width, this.height, 1 / this.width, 1 / this.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, readPhys.texture);
        gl.uniform1i(UL.u_prevTrail, 0);
        gl.uniform1f(UL.u_time, t);
        gl.uniform1f(UL.u_decay, physDecay);
        gl.uniform1f(UL.u_silenceGain, silenceGain);
        gl.uniform1f(UL.u_bass, frame.bass || 0);
        gl.uniform1f(UL.u_mid, frame.mid || 0);
        gl.uniform1f(UL.u_onset, onset);
        gl.uniform1i(UL.u_frame, Number.isInteger(extras.frameIndex) ? extras.frameIndex : this.framesRendered);
        gl.uniform1i(UL.u_colorPalette, paletteIndex);
        gl.bindVertexArray(this.emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.logoPhysarumRead = 1 - this.logoPhysarumRead;

        // Step B (FIRST): Draw Physarum trail background into scene FBO (DEPTH_TEST off)
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.framebuffer);
        gl.viewport(0, 0, this.width, this.height);
        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(this.physarumBgBlitProgram);
        const BL = this.physarumBgBlitLoc;
        gl.uniform4f(BL.u_texSize, this.width, this.height, 1 / this.width, 1 / this.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, writePhys.texture);
        gl.uniform1i(BL.u_physarumTex, 0);
        gl.uniform1f(BL.u_silenceGain, silenceGain);
        gl.bindVertexArray(this.emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindTexture(gl.TEXTURE_2D, null);
        this.lastLogoLayerOrder.push("physarum-trail");
      }
    }

    // ZUR-GH-013: only dart3d (PARTICLE_STYLES index 1) draws the 12-vertex cone (TRIANGLES); crisp-dot / synapse-node /
    // star-streak bind the 4-vertex billboard quad (TRIANGLE_STRIP).
    const dart = styleIndex === 1;
    const dartVerts = dart ? dartVertexCount(count) : 4;
    this.dartVerts = dartVerts;
    // ZUR-GH-008: particle splatting never depth-tests. Additive darts / premultiplied capsules are order-independent,
    // and a depth test against stale or sibling-dart depth punched dark dotted seams through bright dart3d spheres.
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    // ZUR-GH-013: every style is additive; crisp pinpoints are bounded by crispDotExposure(), darts by crowdNorm.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.renderProgram);
    const R = this.renderLoc;
    gl.uniformMatrix4fv(R.u_viewProj, false, this.viewProj);
    gl.uniform3fv(R.u_camPos, this.eye);
    gl.uniform2f(R.u_resolution, this.width, this.height);
    gl.uniform1f(R.u_projScale, this.proj[5]);
    gl.uniform1i(R.u_shape, dart ? (dartVerts === 12 ? 0 : 2) : 1);
    gl.uniform1i(R.u_megastructure, extras.megastructure ? 1 : 0);
    gl.uniform1f(R.u_cameraZoom, zoom);
    gl.uniform1i(R.u_particleStyle, styleIndex);
    gl.uniform1i(R.u_kineticMode, Math.max(0, KINETIC_MODES.indexOf(particles.kineticMode)));
    gl.uniform1i(R.u_colorPalette, paletteIndex);
    gl.uniform1i(R.u_formationType, formationIndex);
    gl.uniform1f(R.u_reactivityGain, particles.reactivityGain);
    gl.uniform1f(R.u_bass, frame.bass || 0);
    gl.uniform1f(R.u_onset, onset);
    gl.uniform1f(R.u_treble, extras.bands?.[4] || frame.high || 0);
    gl.uniform1f(R.u_highMid, this.bands[3]);
    gl.uniform1i(R.u_reactivityMode, reactivityIndex);
    gl.uniform1f(R.u_spectralCentroid, centroid);
    gl.uniform1f(R.u_hueShift, visual?.hueShift || 0);
    if (R.u_hueCycleSpeed) gl.uniform1f(R.u_hueCycleSpeed, visual?.hueCycleSpeed || 0);
    if (R.u_neuralPhase) gl.uniform1f(R.u_neuralPhase, this.neuralPhase);
    if (R.u_silenceGain) gl.uniform1f(R.u_silenceGain, silenceGain);
    if (R.u_fluxMid) gl.uniform1f(R.u_fluxMid, fluxMid);
    if (R.u_fluxHigh) gl.uniform1f(R.u_fluxHigh, fluxHigh);
    gl.uniform1f(R.u_size, particles.particleSize);
    gl.uniform1f(R.u_particleSize, particles.particleSize);
    gl.uniform1f(R.u_activeCount, count);
    gl.uniform1f(R.u_viewportXOffset, viewportXOffset);
    gl.uniform1f(R.u_viewportYOffset, viewportYOffset);
    gl.uniform1f(R.u_minRadiusPx, minRenderRadiusPx(1.6, this.height, 1));
    gl.uniform1ui(R.u_visibleThreshold, visibleThreshold(visual?.qualityTier === "safe" ? 0.75 : 1));
    gl.uniform1f(R.u_exposure, 1 / 30);
    gl.uniform3fv(R.u_palette, palette);
    gl.uniform1f(R.u_time, t);
    gl.uniform1f(R.u_high, frame.high || 0);
    gl.uniform1f(R.u_rms, frame.rms || 0);
    gl.uniform1f(R.u_intensity, Math.min(1.2, Math.max(0.18, 0.22 * Math.sqrt(16384 / count))) * (dart ? 0.55 : 0.5));
    gl.uniform1f(R.u_radianceScale, trailRadianceScale(dt, tau));
    gl.uniform1f(R.u_trailEnergyNorm, energyNorm);
    gl.uniform1i(R.u_trailType, trailType);
    gl.uniform1f(R.u_trailLength, trailLength);
    gl.uniform1f(R.u_densityScaleBoost, densityBoost);
    gl.uniform1i(R.u_pulseLayout, pulseLayout);
    gl.uniform1fv(R.u_bands, this.bands);
    gl.uniform3fv(R.u_lightDir, this.lightDir);
    this.rimColor[0] = palette[12];
    this.rimColor[1] = palette[13];
    this.rimColor[2] = palette[14];
    gl.uniform3fv(R.u_rimColor, this.rimColor);
    gl.bindVertexArray(this.renderVaos[this.read]);
    if (dart && dartVerts === 12) gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, count);
    else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    if (isLogoScene && silenceGain > 1e-5) {
      this.lastLogoLayerOrder.push("logo-additive");
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);

    // Pass 2: default framebuffer — kaleidoscope + tone map + sRGB.
    if (particles.kaleidoSpin) {
      const spinDamp = neuralBrain ? 0.20 : 1.0;
      this.kaleidoAngle += dt * (0.12 + 0.6 * (frame.mid || 0) + this.kickVelocity) * spinDamp;
      this.kickVelocity *= Math.exp(-dt * 3.5);
      if (this.kaleidoAngle > Math.PI * 64) this.kaleidoAngle -= Math.PI * 64;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvasWidth, canvasHeight);
    gl.disable(gl.BLEND);
    gl.useProgram(this.postProgram);
    const P = this.postLoc;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.texture);
    gl.uniform1i(P.u_scene, 0);
    gl.uniform2f(P.u_resolution, this.width, this.height);
    gl.uniform1f(P.u_kaleidoSegments, particles.kaleidoSegments);
    gl.uniform1f(P.u_kaleidoAngle, this.kaleidoAngle);
    gl.uniform1f(P.u_kaleidoZoom, 1);
    gl.uniform1f(P.u_exposure, frame.gain ?? 1);
    gl.uniform1f(P.u_blackFloor, this.sceneFormat === "RGBA8" ? 3 / 255 : 0);
    gl.uniform1f(P.u_viewportXOffset, viewportXOffset);
    gl.uniform1f(P.u_viewportYOffset, viewportYOffset);
    gl.uniform3f(P.u_paletteHue, palette[0], palette[1], palette[2]);
    gl.uniform1i(P.u_colorPalette, paletteIndex);
    gl.uniform1f(P.u_coreSpecular, extras.megastructure ? 1 : 0);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.framesRendered += 1;
  }

  stats() {
    return {
      ready: this.ready,
      error: this.error,
      count: this.count,
      stateBytes: this.stateBytes ?? simStateBytes(this.count),
      autoCount: this.autoCount,
      sceneFormat: this.sceneFormat,
      totalSteps: this.totalSteps,
      stepsLastFrame: this.stepsLastFrame,
      simSteps: this.stepsLastFrame,
      dartVerts: this.dartVerts,
      cleanGate: this.cleanGate ?? 0,
      emission: this.emission ?? 0,
      silenceGain: this.silenceGain ?? 0,
      lastLogoLayerOrder: [...this.lastLogoLayerOrder],
      reactivityMode: this.reactivityMode || "true-gate",
      trailKeep: this.lastKeep ?? 0,
      coreEye: this.coreEye,
      coreForward: this.coreForwardOut,
      eye: Array.from(this.eye),
      framesRendered: this.framesRendered,
      simTime: this.simTime,
      kaleidoAngle: this.kaleidoAngle,
      readBuffer: this.read,
      paused: Boolean(this.paused),
      simPaused: Boolean(this.simPaused),
    };
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    for (const vao of [...(this.updateVaos || []), ...(this.renderVaos || [])]) {
      gl.bindVertexArray(vao);
      gl.disableVertexAttribArray(2);
      gl.vertexAttribDivisor(2, 0);
    }
    gl.bindVertexArray(null);
    if (this.logoTargetVBO) gl.deleteBuffer(this.logoTargetVBO);
    this.logoTargetVBO = null;
  }
}
