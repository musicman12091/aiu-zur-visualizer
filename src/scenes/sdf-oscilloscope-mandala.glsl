// ZUR v6.6 — SDF Oscilloscope Mandala (single-pass razor-sharp 2D SDF mirrored waveform + radial FFT bursts).
// Infinite-resolution smoothstep glow (zero blur passes), sampling u_audioTex (TEXTURE3) & u_noiseTex (TEXTURE4).
vec3 renderScene(highp vec2 uv) {
  highp vec2 shifted = uv - vec2(0.5 * u_viewportXOffset, 0.5 * u_viewportYOffset);
  highp float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  highp vec2 p = (shifted - 0.5) * vec2(aspect, 1.0);

  highp float r = length(p);
  highp float ang = atan(p.y, p.x) + u_time * (0.22 + 0.35 * u_bass);

  // Polar mandala symmetry (8-fold default, honors kaleidoscope segment count when active)
  highp float folds = max(6.0, u_kaleidoSegments > 0.5 ? u_kaleidoSegments : 8.0);
  highp float sector = 6.2831853 / folds;
  highp float aFold = abs(mod(ang + 3.14159265, sector) - sector * 0.5);
  highp float uSector = clamp(aFold / (sector * 0.5), 0.0, 1.0);

  // Live centered waveform (Row 1) & radial FFT spectrum (Row 0)
  mediump float wave = (texture(u_audioTex, vec2(uSector, 0.75)).r - 0.5) * 2.0 * u_cleanGate;
  mediump float fft = texture(u_audioTex, vec2(uSector, 0.25)).r;
  mediump float subFft = texture(u_audioTex, vec2(0.06, 0.25)).r;
  mediump float lutMod = texture(u_noiseTex, vec2(uSector * 0.5, u_time * 0.06)).r;

  // Dual mirrored 2D SDF oscilloscope traces
  highp float rTrace1 = 0.20 + 0.14 * wave + 0.08 * fft + 0.03 * sin(uSector * 12.566 + u_time * 2.0);
  highp float rTrace2 = 0.34 - 0.12 * wave + 0.11 * subFft + 0.04 * (lutMod - 0.5);
  highp float d1 = abs(r - rTrace1);
  highp float d2 = abs(r - rTrace2);

  // Infinite-resolution smoothstep core + tight exponential SDF glow (zero blur passes)
  mediump float line1 = smoothstep(0.0085, 0.0012, d1) + exp(-d1 * 48.0) * 0.55;
  mediump float line2 = smoothstep(0.0095, 0.0015, d2) + exp(-d2 * 40.0) * 0.45;

  // Radial spectrum burst rays anchored at mandala center
  highp float rayLen = 0.08 + 0.42 * fft + 0.14 * u_onset;
  mediump float rayMask = smoothstep(rayLen + 0.03, rayLen * 0.35, r) * smoothstep(0.015, 0.045, r);
  mediump float rayBlade = smoothstep(0.18, 0.01, abs(aFold - sector * 0.25)) * rayMask * (0.4 + 0.9 * fft);

  // Center pinpoint core
  mediump float core = exp(-r * r * 140.0) * (0.45 + 0.95 * (u_bass + u_onset));

  mediump vec3 c1 = mix(u_palette[0], u_palette[4], uSector);
  mediump vec3 c2 = mix(u_palette[2], u_palette[3], clamp(fft + u_onset * 0.5, 0.0, 1.0));
  mediump vec3 col = c1 * line1 * (0.95 + 0.65 * u_onset)
    + c2 * line2 * (0.85 + 0.55 * fft)
    + u_palette[1] * rayBlade * 0.85
    + mix(u_palette[4], vec3(1.0), 0.35) * core;

  return col * u_gain * u_cleanGate;
}
