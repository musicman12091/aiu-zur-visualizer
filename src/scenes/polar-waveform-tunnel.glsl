// ZUR v6.6 — Polar Waveform Tunnel (single-pass + Milkdrop zoom/rotate feedback, 3-vertex triangle).
// Samples u_audioTex (TEXTURE3: Row 0 FFT along radius, Row 1 centered waveform around angle) + u_noiseTex (TEXTURE4).
vec3 renderScene(highp vec2 uv) {
  highp vec2 shifted = uv - vec2(0.5 * u_viewportXOffset, 0.5 * u_viewportYOffset);
  highp float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  highp vec2 p = (shifted - 0.5) * vec2(aspect, 1.0);

  highp float r = length(p);
  highp float ang = atan(p.y, p.x);
  highp float angU = fract(ang / 6.2831853 + 0.5);
  highp float mirroredAngU = abs(angU * 2.0 - 1.0);

  // Subtle tileable LUT warp (1 cheap texture tap on TEXTURE4)
  mediump vec4 lut = texture(u_noiseTex, vec2(mirroredAngU * 1.5, r * 0.7 - u_time * 0.08));
  highp float radialCoord = fract(0.32 / max(r, 0.06) + u_time * (0.28 + 0.45 * u_bass) + lut.r * 0.08);

  // Live FFT along radius (Row 0, y = 0.25) + live centered waveform around angle (Row 1, y = 0.75)
  mediump float fft = texture(u_audioTex, vec2(clamp(r * 1.35, 0.0, 1.0), 0.25)).r;
  mediump float waveRaw = texture(u_audioTex, vec2(mirroredAngU, 0.75)).r;
  mediump float wave = (waveRaw - 0.5) * 2.0 * u_cleanGate;

  // Crisp SDF tunnel rings displaced by live waveform
  highp float ringPhase = fract(radialCoord * 6.0 + wave * 0.35);
  mediump float ringDist = abs(ringPhase - 0.5);
  mediump float ringGlow = smoothstep(0.16, 0.015, ringDist);

  // Inner radial oscilloscope halo anchored at r ~ 0.26 + wave
  mediump float scopeDist = abs(r - (0.24 + wave * 0.14 + fft * 0.08));
  mediump float scopeLine = smoothstep(0.022, 0.0025, scopeDist);

  // Angular FFT spokes
  mediump float spoke = smoothstep(0.18, 0.85, fft) * smoothstep(0.04, 0.35, r) * (0.45 + 0.55 * lut.g);

  mediump vec3 c0 = mix(u_palette[0], u_palette[1], clamp(r * 1.4, 0.0, 1.0));
  mediump vec3 c1 = mix(u_palette[2], u_palette[4], clamp(fft + u_onset * 0.5, 0.0, 1.0));
  mediump vec3 col = c0 * ringGlow * (0.45 + 0.95 * fft + 0.4 * u_bass);
  col += c1 * scopeLine * (1.1 + 0.8 * u_onset);
  col += u_palette[3] * spoke * 0.45;

  // Subtle Milkdrop-style zoom/rotate feedback from u_history (gated cleanly in silence)
  highp float fbAngle = (0.012 + 0.025 * u_bass) * u_cleanGate;
  highp float cs = cos(fbAngle);
  highp float sn = sin(fbAngle);
  highp vec2 rel = uv - 0.5;
  highp vec2 fbUv = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs) * (0.985 - 0.012 * u_onset) + 0.5;
  mediump vec3 fb = texture(u_history, clamp(fbUv, 0.002, 0.998)).rgb * 0.62;

  mediump float vignette = smoothstep(1.15, 0.08, r);
  mediump vec3 outCol = (col * vignette + fb * 0.42) * u_gain * u_cleanGate;
  return outCol;
}
