// ZUR v6.6 — Domain Warp Plasma (single-pass LUT-powered fluid warp + onset RGB CA impulse).
// Replaces expensive per-pixel trig FBM with 2 tileable u_noiseTex (TEXTURE4) taps + live u_audioTex (TEXTURE3).
vec3 renderScene(highp vec2 uv) {
  highp vec2 shifted = uv - vec2(0.5 * u_viewportXOffset, 0.5 * u_viewportYOffset);
  highp float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  highp vec2 p = (shifted - 0.5) * vec2(aspect, 1.0);

  highp float t = u_time * (0.14 + 0.16 * u_mid);
  mediump float lowFft = texture(u_audioTex, vec2(0.08, 0.25)).r;
  mediump float midFft = texture(u_audioTex, vec2(0.32, 0.25)).r;
  mediump float highFft = texture(u_audioTex, vec2(0.72, 0.25)).r;
  mediump float wave = (texture(u_audioTex, vec2(clamp(shifted.x, 0.0, 1.0), 0.75)).r - 0.5) * 2.0 * u_cleanGate;

  // Two-stage LUT domain warp (zero per-pixel sin/cos FBM loops)
  highp vec2 baseUv = p * (0.55 + 0.18 * lowFft) + vec2(t * 0.35, -t * 0.22);
  mediump vec4 n1 = texture(u_noiseTex, baseUv);
  highp vec2 warp = (n1.rb - 0.5) * (0.48 + 0.55 * (u_bass + lowFft) + 0.25 * wave);
  highp vec2 warpedUv = baseUv * 1.45 + warp + vec2(-t * 0.28, t * 0.31);

  // UV-offset RGB Chromatic Aberration impulse on snare / onset hits
  highp float caAmp = (0.004 + 0.022 * u_onset + 0.012 * u_chromaticAberration * (u_onset + highFft)) * u_cleanGate;
  highp vec2 caDir = normalize(p + vec2(1e-4)) * caAmp;

  mediump float fR = texture(u_noiseTex, warpedUv + caDir).g;
  mediump float fG = texture(u_noiseTex, warpedUv).g;
  mediump float fB = texture(u_noiseTex, warpedUv - caDir).g;

  // Crisp contour ridges through the plasma field
  mediump float ridgeR = smoothstep(0.18, 0.88, fR);
  mediump float ridgeG = smoothstep(0.18, 0.88, fG);
  mediump float ridgeB = smoothstep(0.18, 0.88, fB);
  mediump float crest = smoothstep(0.62, 0.92, fG) * (0.55 + 0.85 * midFft + 0.55 * u_onset);

  mediump vec3 palBase = mix(u_palette[0], u_palette[2], ridgeG);
  mediump vec3 palHot = mix(u_palette[3], u_palette[4], clamp(highFft + u_onset * 0.6, 0.0, 1.0));
  mediump vec3 rgbSplit = vec3(ridgeR, ridgeG, ridgeB);
  mediump vec3 col = palBase * (0.35 + 0.85 * rgbSplit) + palHot * crest * 0.85;

  // Crisp thin waveform filament riding across the plasma
  mediump float filament = smoothstep(0.018, 0.002, abs(p.y - wave * 0.28 - (fG - 0.5) * 0.14));
  col += u_palette[4] * filament * (0.7 + 0.7 * u_onset);

  return col * u_gain * u_cleanGate;
}
