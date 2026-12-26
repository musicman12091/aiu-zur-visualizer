const CACHE = "zur-shell-v28";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./sw.js",
  "./src/app/main.js",
  "./src/app/AppState.js",
  "./src/app/VJAutopilot.js",
  "./src/director/ShowDirector.js",
  "./src/audio/AudioEngine.js",
  "./src/audio/FeatureExtractor.js",
  "./src/audio/PerceptualAudioChoreographer.js",
  "./src/render/RenderHost.js",
  "./src/render/ButterchurnStage.js",
  "./src/render/milkdropCatalog.js",
  "./src/render/ShaderHost.js",
  "./src/vendor/butterchurn.esm.js",
  "./src/render/TransitionController.js",
  "./src/controls/ControlHUD.js",
  "./src/controls/palettes.js",
  "./src/controls/hudTabs.js",
  "./src/render/VelocityMedia.js",
  "./src/render/WaveformRibbonTunnel.js",
  "./src/render/BrandSdfBaker.js",
  "./src/render/DiegeticKintsugiFluid.js",
  "./src/render/DemosceneKifsLaser.js",
  "./src/render/ParticleSystem3D.js",
  "./src/render/LogoAttractor.js",
  "./src/render/spectralMath.js",
  "./src/render/particleMath.js",
  "./src/render/PostProcessPass.js",
  "./src/shaders/sim.vert.glsl",
  "./src/shaders/sim.frag.glsl",
  "./src/shaders/render.vert.glsl",
  "./src/shaders/render.frag.glsl",
  "./src/shaders/post.vert.glsl",
  "./src/shaders/trail.frag.glsl",
  "./src/shaders/kaleido.frag.glsl",
  "./src/shaders/core.frag.glsl",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./presets/manifest.json",
  "./presets/eos-phat-dark-heart-nobal-cause-cpe-ap4.json",
  "./presets/aderrasi-geiss-airhandler-kali-mix-canvas-mix.json",
  "./presets/cope-the-neverending-explosion-of-red-liquid-fire.json",
  "./presets/rovastar-geiss-hyperkaleidoscope-glow-2-motion-blur-jelly.json",
  "./presets/flexi-stahlregen-jelly-showoff-parade.json",
  "./presets/geiss-reaction-diffusion-3.json",
  "./presets/martin-liquid-arrows.json",
  "./presets/flexi-patternton-district-of-media-capitol-of-the-united-abstractions-of.json",
  "./presets/flexi-area-51.json",
  "./presets/geiss-cauldron-painterly-2-saturation-remix.json",
  "./presets/adamfx-2-geiss-zylot-and-flexi-reaction-diffusion-3-overload-mix-2-eatit.json",
  "./presets/geiss-reaction-diffusion-2.json",
  "./presets/flexi-bouncing-balls-double-mindblob-neon-mix.json",
  "./presets/flexi-smashing-fractals-acid-etching-mix.json",
  "./presets/flexi-fishbrain-geiss-martin-tokamak-witchery.json",
  "./presets/flexi-infused-with-the-spiral.json",
  "./presets/flexi-martin-cascading-decay-swing.json",
  "./presets/geiss-cauldron-painterly-saturation-remix.json",
  "./presets/flexi-predator-prey-spirals.json",
  "./presets/flexi-martin-geiss-dedicated-to-the-sherwin-maxawow.json",
  "./presets/fishbrain-flexi-witchcraft-2-0.json",
  "./presets/flexi-smashing-fractals-2-0.json",
  "./presets/flexi-predator-prey-spirals-stahlregens-gelatine-finish.json",
  "./presets/flexi-martin-geiss-painterly-rogue-wave-strike.json",
  "./presets/flexi-martin-geiss-painterly-rogue-wave-strike-color-emboss-mix.json",
  "./presets/martin-extreme-heat.json",
  "./presets/eos-particle-storm-b-couldn-t-not.json",
  "./presets/aderrasi-wanderer-in-curved-space-mash0000-faclempt-kibitzing-meshuggana.json",
  "./presets/martin-stormy-sea-2010-update.json",
  "./presets/cope-martin-mother-of-pearl.json",
  "./presets/flexi-mom-why-the-sky-looks-different-today.json",
  "./presets/flexi-geiss-pogo-cubes-vs-tokamak-vs-game-of-life-stahls-jelly-4-5-finis.json",
  "./presets/martin-another-kind-of-groove.json",
  "./presets/martin-reflections-on-black-tiles.json",
  "./presets/rovastar-loadus-geiss-fractaldrop-triple-mix.json",
  "./presets/stahlregen-boz-eo-s-geiss-phat-rovastar-zylot-machine-code-jelly.json",
  "./presets/martin-crystal-palace.json",
  "./presets/stahlregen-martin-others-psychedelic-metal-flower.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(Promise.all([
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)),
    self.skipWaiting(),
  ]));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        // Evict only this app's own stale shells; caches owned by anything else on the origin are left alone.
        keys.filter((key) => key.startsWith("zur-shell-") && key !== CACHE).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const networkFirst = request.mode === "navigate" || url.pathname.endsWith("/") || /\.(html|js|glsl)$/i.test(url.pathname);
  if (!networkFirst) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
    return;
  }
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match("./index.html"))),
  );
});
