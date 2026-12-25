/**
 * ZUR v9.0-D — Locked 38-Preset D3D11-Sieved MilkDrop2 Catalog (`src/render/milkdropCatalog.js`)
 *
 * Mirrors `./presets/manifest.json` 1:1 so `AppState`, `ShowDirector`, `RenderHost`,
 * and `ControlHUD` have deterministic synchronous access to all 38 vetted MilkDrop2 presets
 * and author attributions without runtime CDN dependencies or startup race conditions.
 */

export const BUTTERCHURN_SCENE_ID = "butterchurn-milkdrop";

function entry(id, title, author, authors, category) {
  return Object.freeze({
    id,
    title,
    author,
    authors: Object.freeze(authors),
    category,
    file: `./presets/${id}.json`,
  });
}

export const MILKDROP_PRESETS = Object.freeze([
  entry("eos-phat-dark-heart-nobal-cause-cpe-ap4", "EoS_Phat Dark_heart_nobal_cause cpe ap4+", "Eo.S.", ["Eo.S."], "milkdrop-warp"),
  entry("aderrasi-geiss-airhandler-kali-mix-canvas-mix", "Airhandler (Kali Mix) - Canvas Mix", "Aderrasi", ["Geiss", "Aderrasi"], "milkdrop-warp"),
  entry("cope-the-neverending-explosion-of-red-liquid-fire", "The Neverending Explosion of Red Liquid Fire", "Cope", ["Cope"], "fluid-plasma"),
  entry("rovastar-geiss-hyperkaleidoscope-glow-2-motion-blur-jelly", "Hyperkaleidoscope Glow 2 motion blur (Jelly)", "Rovastar", ["Geiss", "Rovastar"], "reaction-diffusion"),
  entry("flexi-stahlregen-jelly-showoff-parade", "jelly showoff parade", "Flexi", ["Flexi", "Stahlregen"], "reaction-diffusion"),
  entry("geiss-reaction-diffusion-3", "Reaction Diffusion 3", "Geiss", ["Geiss"], "reaction-diffusion"),
  entry("martin-liquid-arrows", "liquid arrows", "martin", ["martin"], "milkdrop-warp"),
  entry("flexi-patternton-district-of-media-capitol-of-the-united-abstractions-of", "patternton, district of media, capitol of the united abstractions of fractopia", "Flexi", ["Flexi"], "milkdrop-warp"),
  entry("flexi-area-51", "area 51", "Flexi", ["Flexi"], "milkdrop-warp"),
  entry("geiss-cauldron-painterly-2-saturation-remix", "Cauldron - painterly 2 (saturation remix)", "Geiss", ["Geiss"], "reaction-diffusion"),
  entry("adamfx-2-geiss-zylot-and-flexi-reaction-diffusion-3-overload-mix-2-eatit", "Reaction Diffusion 3 (Overload Mix 2) EATIT4 hypno", "Geiss", ["Flexi", "Geiss"], "reaction-diffusion"),
  entry("geiss-reaction-diffusion-2", "Reaction Diffusion 2", "Geiss", ["Geiss"], "reaction-diffusion"),
  entry("flexi-bouncing-balls-double-mindblob-neon-mix", "bouncing balls [double mindblob neon mix]", "Flexi", ["Flexi"], "reaction-diffusion"),
  entry("flexi-smashing-fractals-acid-etching-mix", "smashing fractals [acid etching mix]", "Flexi", ["Flexi"], "fractal-kaleido"),
  entry("flexi-fishbrain-geiss-martin-tokamak-witchery", "tokamak witchery", "martin", ["Flexi", "martin", "Geiss"], "reaction-diffusion"),
  entry("flexi-infused-with-the-spiral", "infused with the spiral", "Flexi", ["Flexi"], "tunnel-vortex"),
  entry("flexi-martin-cascading-decay-swing", "cascading decay swing", "martin", ["Flexi", "martin"], "milkdrop-warp"),
  entry("geiss-cauldron-painterly-saturation-remix", "Cauldron - painterly (saturation remix)", "Geiss", ["Geiss"], "reaction-diffusion"),
  entry("flexi-predator-prey-spirals", "predator-prey-spirals", "Flexi", ["Flexi"], "tunnel-vortex"),
  entry("flexi-martin-geiss-dedicated-to-the-sherwin-maxawow", "dedicated to the sherwin maxawow", "Geiss", ["Flexi", "martin", "Geiss"], "milkdrop-warp"),
  entry("fishbrain-flexi-witchcraft-2-0", "witchcraft 2.0", "Flexi", ["Flexi"], "milkdrop-warp"),
  entry("flexi-smashing-fractals-2-0", "smashing fractals 2.0", "Flexi", ["Flexi"], "fractal-kaleido"),
  entry("flexi-predator-prey-spirals-stahlregens-gelatine-finish", "predator-prey-spirals [stahlregens gelatine finish]", "Flexi", ["Flexi"], "tunnel-vortex"),
  entry("flexi-martin-geiss-painterly-rogue-wave-strike", "painterly rogue wave strike", "martin", ["Flexi", "martin", "Geiss"], "milkdrop-warp"),
  entry("flexi-martin-geiss-painterly-rogue-wave-strike-color-emboss-mix", "painterly rogue wave strike (color emboss mix)", "Geiss", ["Flexi", "martin", "Geiss"], "milkdrop-warp"),
  entry("martin-extreme-heat", "extreme heat", "martin", ["martin"], "milkdrop-warp"),
  entry("eos-particle-storm-b-couldn-t-not", "particle storm B - couldn't not", "Eo.S.", ["Eo.S."], "milkdrop-warp"),
  entry("aderrasi-wanderer-in-curved-space-mash0000-faclempt-kibitzing-meshuggana", "Wanderer in Curved Space - mash0000 - faclempt kibitzing meshuggana schmaltz (Geiss color mix)", "Geiss", ["Geiss", "Aderrasi"], "milkdrop-warp"),
  entry("martin-stormy-sea-2010-update", "stormy sea (2010 update)", "martin", ["martin"], "milkdrop-warp"),
  entry("cope-martin-mother-of-pearl", "mother-of-pearl", "Cope", ["martin", "Cope"], "milkdrop-warp"),
  entry("flexi-mom-why-the-sky-looks-different-today", "mom, why the sky looks different today", "Flexi", ["Flexi"], "milkdrop-warp"),
  entry("flexi-geiss-pogo-cubes-vs-tokamak-vs-game-of-life-stahls-jelly-4-5-finis", "pogo cubes vs. tokamak vs. game of life [stahls jelly 4.5 finish]", "Geiss", ["Flexi", "Geiss"], "reaction-diffusion"),
  entry("martin-another-kind-of-groove", "another kind of groove", "martin", ["martin"], "milkdrop-warp"),
  entry("martin-reflections-on-black-tiles", "reflections on black tiles", "martin", ["martin"], "milkdrop-warp"),
  entry("rovastar-loadus-geiss-fractaldrop-triple-mix", "FractalDrop (Triple Mix)", "Rovastar", ["Geiss", "Rovastar"], "fractal-kaleido"),
  entry("stahlregen-boz-eo-s-geiss-phat-rovastar-zylot-machine-code-jelly", "Machine Code [Jelly]", "Eo.S.", ["Geiss", "Rovastar", "Eo.S.", "Stahlregen"], "reaction-diffusion"),
  entry("martin-crystal-palace", "crystal palace", "martin", ["martin"], "fractal-kaleido"),
  entry("stahlregen-martin-others-psychedelic-metal-flower", "Psychedelic Metal Flower", "Stahlregen", ["martin", "Stahlregen"], "milkdrop-warp"),
]);

export const MILKDROP_PRESET_IDS = Object.freeze(MILKDROP_PRESETS.map((p) => p.id));
export const DEFAULT_MILKDROP_PRESET_ID = MILKDROP_PRESETS[0].id;

const PRESET_MAP = new Map(MILKDROP_PRESETS.map((p) => [p.id, p]));

export function getMilkdropPresetMeta(id) {
  if (typeof id === "string" && PRESET_MAP.has(id)) return PRESET_MAP.get(id);
  return MILKDROP_PRESETS[0];
}

export function formatMilkdropAuthorCredit(meta) {
  if (!meta || typeof meta !== "object") return "MilkDrop";
  if (Array.isArray(meta.authors) && meta.authors.length > 0) {
    return meta.authors.join(" + ");
  }
  return String(meta.author || "MilkDrop");
}
