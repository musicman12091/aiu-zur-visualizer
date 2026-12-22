#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform vec3 u_eye;
uniform vec3 u_forward;
uniform vec3 u_right;
uniform vec3 u_up;
uniform vec3 u_palette[5];
uniform float u_time;
uniform float u_bass;
uniform int u_steps;
// ZUR-GH-007: same viewport-shifted optical centre (0.0, u_viewportYOffset) as kaleido.frag.glsl and
// render.vert.glsl (gl_Position.y += u_viewportYOffset * w), so N-fold mirrors fold AROUND the core.
uniform float u_viewportXOffset;
uniform float u_viewportYOffset;
uniform float u_cameraZoom;   // ZUR-GH-009: pinch / wheel zoom 0.35..3.50 (scales the raymarch FOV)
uniform int u_colorPalette;   // 0 true-neon, 1 full-spectrum, 2 white-static, 3 crimson-pulse, 4 golden-cortex
uniform float u_spectralCentroid;
uniform float u_emission;       // ZUR-GH-013 reactivity emission (0.00 = true-gate silence, black)
uniform float u_hueShift;       // ZUR-GH-014 universal palette Hue Shift (turns), same as render.frag.glsl

vec3 hueRotate(vec3 c, float turns) {
  if (abs(turns) < 1e-4) return c;
  float a = turns * 6.28318530718;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float cb = c.b - y;
  float cr = c.r - y;
  float nr = y + (cb * sin(a) + cr * cos(a));
  float nb = y + (cb * cos(a) - cr * sin(a));
  float ng = (y - 0.2126 * nr - 0.0722 * nb) / 0.7152;
  return max(vec3(nr, ng, nb), vec3(0.0));
}

out vec4 fragColor;

float mandelbulbDistance(vec3 p) {
  vec3 z = p;
  float derivative = 1.0;
  float radius = 0.0;
  for (int i = 0; i < 8; i++) {
    radius = length(z);
    if (radius > 1.35) break;
    float theta = acos(clamp(z.z / max(radius, 1e-5), -1.0, 1.0));
    float phi = atan(z.y, z.x);
    derivative = pow(radius, 7.0) * 8.0 * derivative + 1.0;
    float raised = pow(radius, 8.0);
    theta *= 8.0;
    phi *= 8.0;
    z = raised * vec3(sin(theta) * cos(phi), sin(theta) * sin(phi), cos(theta)) + p;
  }
  return 0.5 * log(max(radius, 1e-5)) * radius / max(derivative, 1e-5);
}

vec3 coreNormal(vec3 p) {
  const float e = 0.0015;
  return normalize(vec3(
    mandelbulbDistance(p + vec3(e, 0.0, 0.0)) - mandelbulbDistance(p - vec3(e, 0.0, 0.0)),
    mandelbulbDistance(p + vec3(0.0, e, 0.0)) - mandelbulbDistance(p - vec3(0.0, e, 0.0)),
    mandelbulbDistance(p + vec3(0.0, 0.0, e)) - mandelbulbDistance(p - vec3(0.0, 0.0, e))
  ));
}

void main() {
  // NDC centre of the swarm is (0.0, u_viewportYOffset) -> uv centre (0.5, 0.5 + 0.5 * u_viewportYOffset).
  vec2 opticalCenter = vec2(0.5 + 0.5 * u_viewportXOffset, 0.5 + 0.5 * u_viewportYOffset);
  vec2 screen = (gl_FragCoord.xy / u_resolution - opticalCenter) * vec2(u_resolution.x / u_resolution.y, 1.0);
  float zoomFov = 0.72 / max(u_cameraZoom, 0.1);
  vec3 ray = normalize(u_forward + u_right * screen.x * zoomFov + u_up * screen.y * zoomFov);
  float nearBound = max(0.0, -dot(u_eye, ray) - 1.35);
  float travel = nearBound;
  float distanceToCore = 100.0;
  vec3 point = u_eye;
  for (int stepIndex = 0; stepIndex < 24; stepIndex++) {
    if (stepIndex >= u_steps) break;
    point = u_eye + ray * travel;
    if (length(point) > 1.35) {
      distanceToCore = length(point) - 1.35;
      if (travel > nearBound + 2.7) break;
    }
    distanceToCore = mandelbulbDistance(point);
    float d = distanceToCore;
    if (d < 0.01 || travel > 20.0) break;
    travel += max(distanceToCore * 0.72, 0.008);
  }
  if (travel > 20.0 || distanceToCore > 0.025 || length(point) > 1.5) {
    fragColor = vec4(0.0);
    return;
  }
  vec3 normal = coreNormal(point);
  vec3 light = normalize(vec3(0.45, 0.7, -0.4));
  float diffuse = max(dot(normal, light), 0.0);
  float rim = pow(1.0 - max(dot(normal, -ray), 0.0), 2.2);
  // ZUR-GH-013: seam-free gradient (no angular term): radius, height, depth and the spectral centroid.
  float band = fract(length(point) * 1.7 + point.y * 0.22 + point.z * 0.16 + u_spectralCentroid * 0.3 + u_time * 0.025);
  float ramp = 1.0 - abs(band * 2.0 - 1.0);   // ping-pong: continuous across the fract() wrap
  vec3 color = mix(mix(u_palette[0], u_palette[2], smoothstep(0.0, 0.5, ramp)), u_palette[4], smoothstep(0.5, 1.0, ramp));
  if (u_colorPalette == 1) {
    vec3 k = abs(fract(vec3(band + length(point) * 0.9) + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
    color = mix(vec3(1.0), clamp(k - 1.0, 0.0, 1.0), 0.95);
  } else if (u_colorPalette == 4) {
    // golden-cortex: gold #FFD700 -> #FF9900 shell with cyan-white axon seams
    color = mix(vec3(1.0, 0.6795, 0.0), vec3(1.0, 0.3185, 0.0), ramp);
    color = mix(color, vec3(0.0, 1.0, 1.0), smoothstep(0.82, 0.95, ramp) * 0.5);
  } else if (u_colorPalette == 2) {
    color = mix(vec3(1.0), vec3(0.6867, 0.8388, 1.0), rim) * 0.7;
  } else if (u_colorPalette == 3) {
    // crimson-pulse #2B0005 -> #D90416 -> #FF2A38 (linear)
    color = mix(mix(vec3(0.0242, 0.0, 0.0015), vec3(0.6939, 0.0012, 0.0080), smoothstep(0.0, 0.5, ramp)),
                vec3(1.0, 0.0232, 0.0395), smoothstep(0.5, 1.0, ramp));
  } else {
    // true-neon #00F5FF #FF007F #00FF66 #8A2BE2 (linear), sampled by band
    vec3 c0 = mix(vec3(0.0, 0.9131, 1.0), vec3(1.0, 0.0, 0.2122), smoothstep(0.0, 0.34, ramp));
    vec3 c1 = mix(c0, vec3(0.2542, 0.0242, 0.7605), smoothstep(0.34, 0.67, ramp));
    color = mix(c1, vec3(0.0, 1.0, 0.1329), smoothstep(0.67, 1.0, ramp));
  }
  color = hueRotate(color, u_hueShift);
  color *= 0.35 + 0.8 * diffuse + 0.4 * u_bass;
  color += u_palette[4] * (rim * (0.25 + 0.5 * u_bass));
  float alpha = clamp(0.55 + rim * 0.35 + u_bass * 0.1, 0.0, 1.0);
  alpha *= clamp(u_emission, 0.0, 1.0);
  fragColor = vec4(color * alpha, alpha);
}
