#version 300 es
// ZUR v6.0 (ZUR-GH-013) — crisp neon pinpoints. Every style is additive (ONE, ONE); silence is black in true-gate.
// Palettes are smooth cosine / mix() gradients over radialNorm, depthNorm, speedNorm and u_spectralCentroid; there are
// no angular colour buckets anywhere, so a ring of agents never shows a hue seam.
precision highp float;
precision highp int;

uniform int u_shape;             // 0 dart cone, 1 quad, 2 dart SDF quad
uniform float u_radianceScale;
uniform float u_particleSize;    // user multiplier 0.5x – 4.0x
uniform float u_activeCount;     // live agent count
uniform float u_trailEnergyNorm; // ZUR-GH-008: clamp((1 - keepFactor) / (1 - 0.55), 0.18, 1.0)
uniform vec3 u_lightDir;

in vec2 v_local;
in vec2 v_uv;
flat in vec3 v_normal;
in vec3 v_view;
flat in float v_seed;
in float v_neuralPulse;
flat in float v_tint;
flat in float v_hue;
flat in vec3 v_worldPos;
flat in float v_speedNorm;
flat in vec3 v_bh;
flat in float v_axon;
flat in float v_region;
flat in float v_spark;
flat in vec4 v_style;
flat in float v_band;
flat in float v_gyriShell;

uniform int u_formationType;     // 5 logo-attractor, 6 neural-brain
uniform int u_pulseLayout;       // -1 = swarm scene, 0 band-clouds, 1 geodesic-sphere, 2 wave-grid
uniform int u_megastructure;     // 1 = orbit swarm around the Mandelbulb core (0.35x swarm alpha)
uniform int u_particleStyle;     // 0 crisp-dot, 1 dart3d, 2 synapse-node, 3 star-streak
uniform int u_colorPalette;      // 0 true-neon, 1 full-spectrum, 2 white-static, 3 crimson-pulse, 4 golden-cortex
uniform float u_time;
uniform float u_treble;
uniform float u_highMid;
uniform float u_bass;
uniform float u_onset;
uniform float u_spectralCentroid;
uniform float u_hueShift;        // ZUR-GH-014 universal palette: Hue Shift (turns) applied to every engine
uniform float u_hueCycleSpeed;   // ZUR v7.4: active live spectrum rotation speed (0.0 = static palette)

out vec4 fragColor;

const float RADIANCE_BUDGET = 1.6;
const float CORTEX_SOMA_ALPHA = 0.52;
const float CORTEX_SOMA_RADIANCE = 1.85;
const float CORTEX_PULSE_BOOST = 3.2;
const float CORTEX_AXON_BASELINE = 0.22;
const float LOGO_NEON_RADIANCE = 1.9;
const float MEGA_SWARM_ALPHA = 0.35;
const float CRISP_DOT_GAIN = 2.4;
const float CRISP_DISC_GAIN = 0.55;     // ZUR-GH-014: the solid AA disc carries ~2.5x the energy of the old exp(-16 r2) core
const float PULSE_NODE_GAIN = 1.3;     // ZUR-GH-014: pulse lattice nodes are sharp neon points (full-energy disc)
// ZUR v9.1 formations (u_formationType 11..20): a solid anti-aliased bead (1.6 .. 2.1 px radius on the [8k] line
// formations at 8,192 agents) plus a dim glow skirt min(V91_GLOW_MAX_PX, V91_GLOW_RATIO * bead) wide that reaches zero
// at the quad edge. render.vert.glsl builds the quad as bead + skirt; the bead radius is recovered from it here.
const float V91_GLOW_RATIO = 1.875;
const float V91_GLOW_MAX_PX = 3.0;
const float V91_GLOW_GAIN = 0.12;
const float V91_BEAD_GAIN = 3.2;
const vec3 BRAIN_CRIMSON = vec3(1.0, 0.0024, 0.0090);       // #FF0818 in linear light
const vec3 BRAIN_CRIMSON_DEEP = vec3(0.578, 0.0, 0.0030);   // #C8000A in linear light
const vec3 BRAIN_SCARLET_FLASH = vec3(1.0, 0.0908, 0.1329); // #FF5566 in linear light (peak synapse flash only)
const float TAU = 6.28318530718;

vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

// iq cosine palette: a + b * cos(TAU * (c * t + d)), continuous in t.
vec3 cosinePalette(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  return a + b * cos(TAU * (c * t + d));
}

// Continuous gradient coordinate: radius, depth, elevation, speed and spectral centroid. No angular term.
float gradientT() {
  float radialNorm = clamp(length(v_worldPos) / 3.2, 0.0, 1.0);
  float depthNorm = clamp((v_worldPos.z + 3.2) / 6.4, 0.0, 1.0);
  float yNorm = clamp((v_worldPos.y + 3.2) / 6.4, 0.0, 1.0);
  return 0.85 * radialNorm + 0.45 * depthNorm + 0.55 * yNorm + 0.18 * v_speedNorm + 0.30 * u_spectralCentroid + v_hue + 0.18 * v_region
    + (v_band >= 0.0 ? v_band * 0.2 : 0.0);
}

// true-neon (v6.2): 4 distinct simultaneous Rec. 709-safe neon bands (Cyan #00F5FF, Magenta #FF007F, Electric Lime #00FF66,
// Royal Violet #8A2BE2) with crisp plateaus so additive particles never collapse into monochrome cyan-blue or pastel white-out.
vec3 trueNeon(float t) {
  float g = fract(t) * 4.0;
  vec3 c0 = vec3(0.00, 0.96, 1.00); // Cyan #00F5FF
  vec3 c1 = vec3(1.00, 0.00, 0.50); // Magenta #FF007F
  vec3 c2 = vec3(0.00, 1.00, 0.40); // Electric Lime #00FF66
  vec3 c3 = vec3(0.54, 0.17, 0.89); // Royal Violet #8A2BE2
  vec3 col = mix(c0, c1, smoothstep(0.65, 1.0, g));
  col = mix(col, c2, smoothstep(1.65, 2.0, g));
  col = mix(col, c3, smoothstep(2.65, 3.0, g));
  col = mix(col, c0, smoothstep(3.65, 4.0, g));
  return col;
}

// full-spectrum: rainbow cosine with a saturation lift (continuous, wraps cleanly at t = 1).
vec3 fullSpectrum(float t) {
  vec3 c = cosinePalette(t, vec3(0.5), vec3(0.5), vec3(1.0), vec3(0.0, 0.33, 0.67));
  float m = min(min(c.r, c.g), c.b);
  float M = max(max(c.r, c.g), c.b);
  return clamp((c - m * 0.85) / max(M - m * 0.85, 1e-3), 0.0, 1.0);
}

// ZUR v7.2: Shifts low-SDR-luma pure dark-blue / navy (#0018FF) toward luminous electric cyan-violet (#38B6FF / #7B4DFF)
// while leaving cyan, magenta, crimson, gold, and silence (vec3(0.0)) 100% untouched.
vec3 liftDarkNavy(vec3 c) {
  float b = c.b;
  float rgMax = max(c.r, c.g);
  float navyMask = smoothstep(0.18, 0.55, b - rgMax) * (1.0 - smoothstep(0.22, 0.52, c.g));
  vec3 cyanViolet = vec3(max(c.r, b * 0.38), max(c.g, b * 0.68), b);
  return mix(c, cyanViolet, navyMask * 0.88);
}

// Returns the un-tinted palette colour (peak channel ~1) for this fragment's agent (single-exit return for ANGLE D3D11).
vec3 palettePick(float rim) {
  float t = gradientT();
  vec3 picked = trueNeon(t);
  if (u_colorPalette == 1) {
    picked = fullSpectrum(t);
  } else if (u_colorPalette == 4) {
    // golden-cortex: metallic gold soma gradient, dim-cyan structural axon web, blazing white-gold / electric-amber packets
    vec3 somaGold = mix(vec3(1.0, 0.6795, 0.0), vec3(1.0, 0.3916, 0.0), 0.5 + 0.5 * cos(TAU * t)) * CORTEX_SOMA_RADIANCE;
    if (v_neuralPulse > 0.55) {
      float fireT = clamp((v_neuralPulse - 0.55) * 2.2, 0.0, 1.0);
      picked = mix(vec3(1.0, 0.68, 0.08), vec3(1.0, 0.97, 0.85), fireT);
    } else if (v_axon > 0.5) {
      picked = mix(vec3(0.0, 0.82, 1.0), vec3(0.38, 0.92, 1.0), 0.35 + 0.35 * fract(v_seed * 3.1));
    } else {
      picked = somaGold;
    }
  } else if (u_colorPalette == 2) {
    // white-static: #FFFFFF core, #D8ECFF rim; treble flicker is a mild gate so it never clips
    float flick = step(0.35, fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + u_time * 43.0) * 43758.5453)) * u_treble;
    vec3 c = mix(vec3(1.0), vec3(0.6867, 0.8388, 1.0), clamp(rim + 0.3 * (0.5 + 0.5 * cos(TAU * t)), 0.0, 1.0));
    picked = c * (0.55 + 0.45 * flick);
  } else if (u_colorPalette == 3) {
    // crimson-pulse: #2B0005 -> #D90416 -> #FF2A38 gradient, ruby flash on beat / onset
    float k = clamp(0.35 + 0.65 * (0.5 + 0.5 * cos(TAU * t)) + 0.5 * u_onset, 0.0, 1.0);
    vec3 c = mix(mix(vec3(0.0242, 0.0, 0.0015), vec3(0.6939, 0.0012, 0.0080), smoothstep(0.0, 0.5, k)),
                 vec3(1.0, 0.0232, 0.0395), smoothstep(0.5, 1.0, k));
    if (u_formationType == 6) {
      c = v_neuralPulse > 0.65 ? BRAIN_SCARLET_FLASH : mix(BRAIN_CRIMSON_DEEP, BRAIN_CRIMSON, 0.5 + 0.5 * cos(TAU * t));
    }
    picked = c * (1.0 + 0.8 * clamp(u_bass * 0.6 + u_onset, 0.0, 1.0));
  }

  // O(1) 3D Neural Network override on non-crimson palettes: dim-cyan structural axon web + blazing white-gold packets
  if (u_formationType == 6 && u_colorPalette != 3 && u_colorPalette != 4) {
    if (v_neuralPulse > 0.55) {
      float fireT = clamp((v_neuralPulse - 0.55) * 2.2, 0.0, 1.0);
      picked = mix(vec3(1.0, 0.68, 0.08), vec3(1.0, 0.97, 0.85), fireT);
    } else if (v_axon > 0.5) {
      picked = vec3(0.0, 0.80, 1.0);
    }
  }
  return liftDarkNavy(picked);
}

void shade() {
  // ZUR-GH-010: nothing is emitted inside the r < 0.24 event horizon.
  if (v_bh.z > 0.0 && distance(gl_FragCoord.xy, v_bh.xy) < v_bh.z) discard;
  if (v_tint <= 0.0) discard;
  // Darts keep the ZUR-GH-010 density norm; crisp quads use the pinpoint exposure curve below.
  float crowdNorm = clamp(pow(65536.0 / max(float(u_activeCount), 65536.0), 0.58), 0.28, 1.0);
  crowdNorm *= RADIANCE_BUDGET / (1.0 + 0.32 * u_particleSize * u_particleSize);
  bool logo = u_formationType == 5;
  float logoBoost = logo ? LOGO_NEON_RADIANCE : 1.0;
  if (logo) crowdNorm = max(crowdNorm, 1.0);
  bool cortexFiring = u_formationType == 6 && v_neuralPulse > 0.55;
  bool cortexSoma = u_formationType == 6 && v_axon < 0.5 && !cortexFiring;
  float paletteBoost = cortexFiring ? CORTEX_PULSE_BOOST : 1.0;
  float sizeNorm = u_particleSize > 1.5 ? 1.0 / pow(max(u_particleSize, 1.0), 0.65) : 1.0;
  float energyNorm = clamp(u_trailEnergyNorm, 0.18, 1.0);

  if (u_shape == 1) {
    // ZUR v6.4: Crisp pinpoint core + continuously anchored tapered capsule SDF trail (head anchored at v_uv.y = 0).
    float exposure = clamp(pow(16384.0 / max(float(u_activeCount), 1.0), 0.52), 0.16, 1.0);
    if (logo) exposure = 1.0;
    float headR = max(v_style.x, 0.65);
    float tailPx = v_style.y;
    float stretch = max(v_style.z, 1.0);
    vec2 p = v_local / headR;                    // head-normalised, +x = travel direction
    float r2 = dot(p, p);
    float head = r2 < 1.0 ? exp(-r2 * 16.0) : 0.0;
    bool disc = u_particleStyle == 0 || v_band >= 0.0;
    // Crisp pinpoint core + tight exponential glow halo (no wide blurry Gaussian disc at 0.45x or 1.0x).
    float r = sqrt(r2);
    float pinpointCore = r2 < 1.0 ? exp(-r2 * 36.0) : 0.0;
    float tightHalo = exp(-r * 6.5) * smoothstep(1.0, 0.50, sqrt(r2));
    float headShape = disc
      ? (pinpointCore * 2.4 + tightHalo * 0.85) * (v_band >= 0.0 ? PULSE_NODE_GAIN * 1.2 : CRISP_DISC_GAIN * 2.4)
      : (pinpointCore * 2.0 + head * 0.55);
    if (u_pulseLayout < 0 && u_megastructure == 0 && u_formationType >= 11) {
      // ZUR v9.1 bead: full disc out to beadPx with a 1 px anti-aliased rim and a gentle centre weighting, then a
      // linear glow skirt from the rim down to zero at the quad edge (it has to clear the RGBA8 3/255 black floor).
      float skirtKnee = V91_GLOW_MAX_PX / V91_GLOW_RATIO * (1.0 + V91_GLOW_RATIO);
      float beadPx = max(headR <= skirtKnee ? headR / (1.0 + V91_GLOW_RATIO) : headR - V91_GLOW_MAX_PX, 0.5);
      float skirtPx = max(headR - beadPx, 0.25);
      float distPx = r * headR;
      float rim = clamp(beadPx - distPx + 0.5, 0.0, 1.0);
      float rn = distPx / beadPx;
      float glow = clamp(1.0 - (distPx - beadPx) / skirtPx, 0.0, 1.0);
      headShape = (rim * (0.6 + 0.4 * exp(-rn * rn * 2.5)) + V91_GLOW_GAIN * glow) * V91_BEAD_GAIN;
    }
    // Continuous tapered capsule SDF anchored directly at particle head (v_uv.y = 0):
    // tapers width smoothly toward tail tip (width *= mix(1.0, 0.15, t)) with exp(-t * 3.2) fade-out.
    float capsule = 0.0;
    if (tailPx > 0.25) {
      float projX = clamp(v_local.x, -tailPx, 0.0);
      float t = clamp(-projX / tailPx, 0.0, 1.0);
      float width = headR * mix(1.0, 0.15, t);
      vec2 delta = vec2(v_local.x - projX, v_local.y);
      float dNorm = length(delta) / max(width, 0.25);
      float d2 = dNorm * dNorm;
      float trailCore = exp(-d2 * 28.0);
      float trailHalo = exp(-dNorm * 5.5) * smoothstep(1.0, 0.15, dNorm);
      float tailFade = exp(-t * 3.2);
      capsule = (trailCore * 1.85 + trailHalo * 0.65) * tailFade * step(dNorm, 1.0);
    }
    // energy-conserving stretch: the streak spreads the same energy as the resting dot
    float conserve = 1.0 / (1.0 + 0.35 * (stretch - 1.0));
    float shape = max(headShape, capsule) * conserve;
    vec3 base = palettePick(sqrt(min(r2, 1.0)));
    bool sphereDots = (u_pulseLayout == 1) || (u_pulseLayout < 0 && u_megastructure == 0 && (u_formationType == 3 || u_formationType == 9));
    if (u_formationType == 1) {
      // Neon Vortex active peak-channel floor: max(R,G,B) >= 0.88 on spiral arms (still strictly scaled by v_tint -> 0 in silence)
      float bPeak = max(base.r, max(base.g, base.b));
      if (bPeak > 1e-4 && bPeak < 0.88) base *= 0.88 / bPeak;
    }
    if (sphereDots && u_colorPalette != 3) {
      // ZUR v7.3: Lift faint dark-blue spherical dot formations toward luminous electric cyan-white (strictly 0 in silence via v_tint)
      float blueDom = clamp(((base.b - max(base.r, base.g) * 0.65) / max(base.b, 1e-4)) * 1.45, 0.0, 1.0);
      base = mix(base, vec3(0.58, 0.96, 1.0), blueDom * 0.82);
      float sPeak = max(base.r, max(base.g, base.b));
      if (sPeak > 1e-4 && sPeak < 0.92) base *= 0.92 / sPeak;
    }
    float lum = v_tint * u_radianceScale * exposure * energyNorm * paletteBoost * logoBoost * CRISP_DOT_GAIN;
    if (cortexSoma) lum *= CORTEX_SOMA_ALPHA * (v_gyriShell > 0.5 ? 0.92 : 1.6);
    if (u_formationType == 6 && v_axon > 0.5 && !cortexFiring) lum *= CORTEX_AXON_BASELINE * 2.2;
    vec3 outC = base * shape * lum;
    if (v_spark > 0.5) {
      // synapse-node axon tracer spark: only lit by onsets / high-mids (dark otherwise)
      float sparkGate = clamp(u_onset * 1.6 + u_highMid * 1.4, 0.0, 1.0);
      vec3 flashC = u_colorPalette == 3 ? BRAIN_SCARLET_FLASH : vec3(0.7454, 1.0, 1.0);
      outC = mix(base, flashC, 0.6) * shape * lum * sparkGate * 1.6;
    }
    // ZUR v7.4: Restore 8719341 razor-fine pinpoint hot centre (tiny white core, zero white-core bloating)
    outC += vec3(1.0) * exp(-r2 * 64.0) * step(r2, 1.0) * lum * (disc ? 0.32 : 0.24) * sizeNorm * (v_spark > 0.5 ? 0.0 : 1.0);
    if (max(max(outC.r, outC.g), outC.b) < 1e-4) discard;
    fragColor = vec4(outC, 1.0);
    return;
  }
  if (u_shape == 2) {
    // ZUR-GH-012: dart SDF on the 4-vertex quad. u = -1 at the tail, +1 at the nose; the half width tapers 1 -> 0.
    float u = v_local.x;
    float halfWidth = max(0.5 * (1.0 - u), 1e-3);
    float inside = halfWidth - abs(v_local.y);
    float cover = smoothstep(0.0, 0.22, inside) * (1.0 - smoothstep(0.92, 1.0, u));
    if (cover < 0.02) discard;
    float rim = pow(1.0 - clamp(inside / halfWidth, 0.0, 1.0), 2.5);
    float spine = exp(-v_local.y * v_local.y * 9.0);
    vec3 pc = palettePick(rim);
    vec3 dartBody = pc * v_tint * (0.45 + 0.55 * spine) * paletteBoost * (cortexSoma ? 0.62 : 1.0);
    vec3 rimColor = mix(pc, vec3(0.6867, 0.8388, 1.0), u_colorPalette == 2 ? 0.5 : 0.0) * v_tint * 0.8 * paletteBoost;
    vec3 hot = mix(pc * v_tint, vec3(1.0), 0.25) * spine * 0.3 * sizeNorm;
    vec3 quadColor = (dartBody * (0.4 + 0.6 * exp(-u * u * 1.5)) + rimColor * (0.65 * rim) + hot) * cover;
    fragColor = vec4(quadColor * u_radianceScale * 4.0 * sqrt(crowdNorm) * energyNorm * logoBoost * 0.85, 1.0);
    return;
  }
  // u_shape == 0: dart3d cone
  vec3 n = normalize(v_normal);
  vec3 v = normalize(v_view);
  float facing = abs(dot(n, v));
  float normalShade = abs(dot(n, u_lightDir));
  float rim = pow(1.0 - facing, 2.5);
  float r2 = v_local.x * v_local.x;
  float core = exp(-r2 * 42.0) * 0.30;
  float halo = exp(-r2 * 4.5);
  vec3 pc = palettePick(rim);
  float somaFade = cortexSoma ? 0.62 : paletteBoost;
  vec3 paletteColor = pc * v_tint * somaFade;
  vec3 paletteColorSecondary = mix(pc, vec3(0.6867, 0.8388, 1.0), u_colorPalette == 2 ? 0.5 : 0.0) * v_tint * 0.8 * somaFade;
  vec3 dartColor = paletteColor * (0.45 + 0.85 * normalShade) + paletteColorSecondary * (0.65 * rim);
  vec3 hot = mix(pc * v_tint, vec3(1.0), 0.25) * core * sizeNorm;
  fragColor = vec4((dartColor * (0.4 + 0.6 * halo) + hot) * u_radianceScale * 4.0 * sqrt(crowdNorm) * energyNorm * logoBoost, 1.0);
}

// Saturation-preserving chroma rotation (turns), single-exit return + anti-navy lift (0 in silence when peak <= 1e-5).
vec3 rotateChromaSat(vec3 c, float turns) {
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
    rot = liftDarkNavy(rot);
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

void main() {
  fragColor = vec4(0.0);
  shade();
  float liveHue = u_hueShift + (u_hueCycleSpeed > 0.0001
    ? fract(u_time * u_hueCycleSpeed) + 0.045 * clamp(u_onset, 0.0, 1.0) + 0.025 * clamp(u_bass, 0.0, 1.0)
    : 0.0);
  fragColor.rgb = rotateChromaSat(fragColor.rgb, liveHue);
  // ZUR-GH-012: the orbit swarm is a faint halo around the Mandelbulb core, never a fog bank in front of it.
  if (u_megastructure == 1) fragColor *= MEGA_SWARM_ALPHA;
}
