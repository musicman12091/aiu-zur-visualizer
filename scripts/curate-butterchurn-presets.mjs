/**
 * ZUR v9.0-A — Static MilkDrop2 / Butterchurn Preset Curation Pipeline
 * (`scripts/curate-butterchurn-presets.mjs`)
 *
 * Inspects the actual `node_modules/butterchurn-presets@3.0.0-beta.4` layout
 * (`presetPackMeta.js`: `base`, `extra`, `nonMinimal`, plus `presets/converted/*.json`)
 * and stages ~50 (`TARGET_STAGE_COUNT = 50`) pure-GPU MilkDrop2 candidate presets into `./presets/`:
 *   - Strictly excludes `md1` (CPU-only MilkDrop 1), `broken` / `epileptic`, and `image`
 *     (external bitmap-dependent) packs as well as any custom external `sampler_*` textures.
 *   - Enforces `typeof preset.warp === "string" && preset.warp.length > 200` and
 *     `typeof preset.comp === "string" && preset.comp.length > 200` (avoiding `baseVals.warp` float collisions).
 *   - Enforces serialized UTF-8 (no BOM) JSON file size `< 15000` bytes (`< 15 KB`).
 *   - Curates across the 8 whitelisted MilkDrop2 masters:
 *     `Flexi`, `martin`, `Geiss`, `Rovastar`, `Eo.S.`, `Stahlregen`, `Cope`, `Aderrasi`.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  getBasePresetKeys,
  getExtraPresetKeys,
  getImagePresetKeys,
  getMD1PresetKeys,
  getNonMinimalPresetKeys,
} from "../node_modules/butterchurn-presets/presetPackMeta.js";

export const TARGET_STAGE_COUNT = 50;
export const MAX_PRESET_BYTES = 15000; // < 15 KB (both decimal 15,000 B and binary 15,360 B)
export const MIN_SHADER_LENGTH = 200;

export const WHITELISTED_AUTHORS = Object.freeze([
  "Flexi",
  "martin",
  "Geiss",
  "Rovastar",
  "Eo.S.",
  "Stahlregen",
  "Cope",
  "Aderrasi",
]);

const AUTHOR_MATCHERS = Object.freeze([
  { canonical: "Flexi", re: /(?:^|[^a-z0-9])flexi(?:[^a-z0-9]|$)/i },
  { canonical: "martin", re: /(?:^|[^a-z0-9])martin(?:[^a-z0-9]|$)/i },
  { canonical: "Geiss", re: /(?:^|[^a-z0-9])geiss(?:[^a-z0-9]|$)/i },
  { canonical: "Rovastar", re: /(?:^|[^a-z0-9])rovastar(?:[^a-z0-9]|$)/i },
  { canonical: "Eo.S.", re: /(?:^|[^a-z0-9])eo\.?s\.?(?:[^a-z0-9]|$)/i },
  { canonical: "Stahlregen", re: /(?:^|[^a-z0-9])stahl(?:regen)?(?:[^a-z0-9]|$)/i },
  { canonical: "Cope", re: /(?:^|[^a-z0-9])cope(?:[^a-z0-9]|$)/i },
  { canonical: "Aderrasi", re: /(?:^|[^a-z0-9])aderrasi(?:[^a-z0-9]|$)/i },
]);

// Built-in procedural/FBO samplers natively provided by Butterchurn without external bitmap packs.
const NON_BUILTIN_SAMPLER_RE = /\bsampler_(?!(?:fw_|fc_|pw_|pc_)?(?:main|blur1|blur2|blur3|noise_lq_lite|noise_lq|noise_mq|noise_hq|noisevol_lq|noisevol_hq)\b)[a-zA-Z0-9_]+/;

// Iconic MilkDrop2 works prioritized at the front of each author's queue when eligible (< 15 KB, non-image, non-md1).
const PRIORITY_SUBSTRINGS = Object.freeze([
  "dedicated to the sherwin maxawow",
  "painterly rogue wave strike",
  "infused with the spiral",
  "witchcraft reloaded",
  "witchcraft 2.0",
  "cauldron - painterly",
  "reaction diffusion 2",
  "reaction diffusion 3",
  "fractaldrop",
  "glowsticks v2",
  "machine code",
  "neverending explosion of red liquid fire",
  "airhandler (kali mix)",
  "astral projection",
  "cascading decay swing",
  "predator-prey-spirals",
  "smashing fractals",
  "reflections on black tiles",
  "castle in the air",
  "glass corridor",
  "the bridge of khazad-dum",
  "hyperkaleidoscope",
  "mother-of-pearl",
  "passage (mandala mix)",
  "wanderer in curved space",
  "psychedelic metal flower",
  "thumbdrum tokamak",
]);

export function matchWhitelistedAuthors(presetKey) {
  if (typeof presetKey !== "string" || !presetKey) return [];
  const matched = [];
  for (const entry of AUTHOR_MATCHERS) {
    if (entry.re.test(presetKey)) matched.push(entry.canonical);
  }
  return matched;
}

export function slugifyPresetKey(presetKey) {
  const ascii = String(presetKey || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  return (ascii || "preset").slice(0, 72).replace(/-+$/g, "");
}

export function classifyPresetCategory(presetKey) {
  const k = String(presetKey || "").toLowerCase();
  if (/reaction diffusion|mindblob|jelly|tokamak|cauldron|organic/.test(k)) return "reaction-diffusion";
  if (/tunnel|corridor|spiral|vortex|wormhole|bridge/.test(k)) return "tunnel-vortex";
  if (/fractal|mandel|kaleido|mandala|crystal|diamond/.test(k)) return "fractal-kaleido";
  if (/fire|lava|explosion|plasma|glowstick|laser|acid/.test(k)) return "fluid-plasma";
  return "milkdrop-warp";
}

export function extractDisplayTitle(presetKey) {
  const cleaned = String(presetKey || "").replace(/^_+/, "").trim();
  const dashIdx = cleaned.indexOf(" - ");
  if (dashIdx > 0 && dashIdx + 3 < cleaned.length) {
    return cleaned.slice(dashIdx + 3).trim();
  }
  return cleaned;
}

export function isEligiblePreset(presetKey, parsed, serializedBytes, { md1Set, imageSet } = {}) {
  if (typeof presetKey !== "string" || !presetKey) return { ok: false, reason: "empty-key" };
  if (md1Set?.has(presetKey)) return { ok: false, reason: "excluded-md1" };
  if (imageSet?.has(presetKey)) return { ok: false, reason: "excluded-image-pack" };
  if (/broken|epileptic/i.test(presetKey)) return { ok: false, reason: "excluded-broken-or-unsafe" };
  if (!(serializedBytes > 0 && serializedBytes < MAX_PRESET_BYTES)) {
    return { ok: false, reason: "exceeds-15kb" };
  }
  if (!parsed || typeof parsed !== "object") return { ok: false, reason: "invalid-object" };
  if (typeof parsed.warp !== "string" || parsed.warp.length <= MIN_SHADER_LENGTH) {
    return { ok: false, reason: "missing-or-short-warp-shader" };
  }
  if (typeof parsed.comp !== "string" || parsed.comp.length <= MIN_SHADER_LENGTH) {
    return { ok: false, reason: "missing-or-short-comp-shader" };
  }
  const combinedShaders = `${parsed.warp}\n${parsed.comp}`;
  if (NON_BUILTIN_SAMPLER_RE.test(combinedShaders)) {
    return { ok: false, reason: "external-image-sampler" };
  }
  const authors = matchWhitelistedAuthors(presetKey);
  if (authors.length === 0) return { ok: false, reason: "unlisted-author" };
  return { ok: true, authors };
}

function scoreCandidate(key, parsed, packTag) {
  const lower = key.toLowerCase();
  let score = 0;
  for (let i = 0; i < PRIORITY_SUBSTRINGS.length; i += 1) {
    if (lower.includes(PRIORITY_SUBSTRINGS[i])) {
      score += 500 - i * 8;
      break;
    }
  }
  if (packTag === "base") score += 45;
  else if (packTag === "nonMinimal") score += 30;
  else score += 20;
  const rating = Number(parsed?.baseVals?.rating ?? 3);
  if (Number.isFinite(rating)) score += rating * 8;
  // Favor rich warp + comp shaders with compact clean ASTs
  score += Math.min(40, Math.floor((parsed.warp.length + parsed.comp.length) / 120));
  return score;
}

export function curateButterchurnPresets({
  repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  targetCount = TARGET_STAGE_COUNT,
} = {}) {
  const presetsPkgDir = join(repoRoot, "node_modules", "butterchurn-presets");
  const convertedDir = join(presetsPkgDir, "presets", "converted");
  if (!existsSync(convertedDir)) {
    throw new Error(`Missing butterchurn-presets converted directory: ${convertedDir}`);
  }

  const baseKeys = getBasePresetKeys().presets;
  const extraKeys = getExtraPresetKeys().presets;
  const nonMinimalKeys = getNonMinimalPresetKeys().presets;
  const md1Set = new Set(getMD1PresetKeys().presets);
  const imageSet = new Set(getImagePresetKeys().presets);

  const baseSet = new Set(baseKeys);
  const nonMinimalSet = new Set(nonMinimalKeys);

  // Build deterministic union of base, extra, and nonMinimal packs (strictly excluding md1 and image).
  const candidateKeys = [];
  const seenKeys = new Set();
  for (const key of [...baseKeys, ...nonMinimalKeys, ...extraKeys]) {
    if (seenKeys.has(key) || md1Set.has(key) || imageSet.has(key)) continue;
    seenKeys.add(key);
    candidateKeys.push(key);
  }

  const eligiblePool = [];
  for (const key of candidateKeys) {
    if (/broken|epileptic/i.test(key)) continue;
    let filePath = join(convertedDir, `${key}.json`);
    if (!existsSync(filePath) && /\.milk$/i.test(key)) {
      filePath = join(convertedDir, `${key.replace(/\.milk$/i, "")}.json`);
    }
    if (!existsSync(filePath)) continue;

    const rawText = readFileSync(filePath, "utf8");
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      continue;
    }
    const cleanJson = JSON.stringify(parsed);
    const byteLength = Buffer.byteLength(cleanJson, "utf8");
    const check = isEligiblePreset(key, parsed, byteLength, { md1Set, imageSet });
    if (!check.ok) continue;

    const packTag = baseSet.has(key) ? "base" : nonMinimalSet.has(key) ? "nonMinimal" : "extra";
    eligiblePool.push({
      key,
      parsed,
      cleanJson,
      bytes: byteLength,
      authors: check.authors,
      primaryAuthor: check.authors[0],
      pack: packTag,
      score: scoreCandidate(key, parsed, packTag),
    });
  }

  eligiblePool.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

  // Round-robin across all 8 whitelisted authors first so every master is represented, then fill by score.
  const selected = [];
  const selectedKeys = new Set();

  const queuesByAuthor = new Map(WHITELISTED_AUTHORS.map((author) => [author, []]));
  for (const item of eligiblePool) {
    for (const author of item.authors) {
      queuesByAuthor.get(author)?.push(item);
    }
  }

  const AUTHOR_QUOTAS = {
    Flexi: 14,
    martin: 12,
    Geiss: 9,
    Rovastar: 4,
    "Eo.S.": 3,
    Stahlregen: 3,
    Cope: 3,
    Aderrasi: 2,
  };
  const authorCounts = Object.fromEntries(WHITELISTED_AUTHORS.map((a) => [a, 0]));

  // Pass 1: Guarantee representation for rarer whitelisted masters first, then major masters up to quota.
  const orderedAuthors = ["Eo.S.", "Aderrasi", "Cope", "Rovastar", "Stahlregen", "Geiss", "martin", "Flexi"];
  let madeProgress = true;
  while (selected.length < targetCount && madeProgress) {
    madeProgress = false;
    for (const author of orderedAuthors) {
      if (selected.length >= targetCount) break;
      if (authorCounts[author] >= AUTHOR_QUOTAS[author]) continue;
      const queue = queuesByAuthor.get(author) || [];
      while (queue.length > 0) {
        const candidate = queue.shift();
        if (selectedKeys.has(candidate.key)) continue;
        selected.push({ ...candidate, creditedAuthor: author });
        selectedKeys.add(candidate.key);
        authorCounts[author] += 1;
        madeProgress = true;
        break;
      }
    }
  }

  // Pass 2: Top up to targetCount from highest-scoring remaining eligible presets.
  for (const candidate of eligiblePool) {
    if (selected.length >= targetCount) break;
    if (selectedKeys.has(candidate.key)) continue;
    selected.push({ ...candidate, creditedAuthor: candidate.primaryAuthor });
    selectedKeys.add(candidate.key);
  }

  const outDir = join(repoRoot, "presets");
  mkdirSync(outDir, { recursive: true });
  for (const existing of readdirSync(outDir)) {
    if (existing.endsWith(".json")) {
      unlinkSync(join(outDir, existing));
    }
  }

  const usedSlugs = new Set();
  const manifestEntries = [];

  for (const item of selected) {
    let slug = slugifyPresetKey(item.key);
    if (slug === "manifest") slug = "preset-manifest-mix";
    let suffix = 2;
    const baseSlug = slug;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);

    const fileName = `${slug}.json`;
    const relPath = `./presets/${fileName}`;
    const absPath = join(outDir, fileName);

    // Write strict UTF-8 without BOM
    writeFileSync(absPath, `${item.cleanJson}\n`, { encoding: "utf8" });

    manifestEntries.push({
      id: slug,
      title: extractDisplayTitle(item.key),
      originalKey: item.key,
      author: item.creditedAuthor,
      authors: item.authors,
      category: classifyPresetCategory(item.key),
      pack: item.pack,
      bytes: item.bytes + 1,
      warpLength: item.parsed.warp.length,
      compLength: item.parsed.comp.length,
      file: relPath,
    });
  }

  const manifest = {
    version: "9.0-a-staged",
    stage: "static-candidates",
    count: manifestEntries.length,
    maxBytes: MAX_PRESET_BYTES,
    minShaderLength: MIN_SHADER_LENGTH,
    excludedPacks: ["md1", "broken", "image"],
    whitelistedAuthors: [...WHITELISTED_AUTHORS],
    presets: manifestEntries,
  };

  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, { encoding: "utf8" });
  return {
    eligibleCount: eligiblePool.length,
    stagedCount: manifestEntries.length,
    manifest,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const result = curateButterchurnPresets();
  const byAuthor = {};
  for (const entry of result.manifest.presets) {
    for (const a of entry.authors) byAuthor[a] = (byAuthor[a] || 0) + 1;
  }
  console.log(
    `[curate-butterchurn-presets] Staged ${result.stagedCount} / ${result.eligibleCount} eligible presets into ./presets/`,
  );
  console.log("[curate-butterchurn-presets] Author coverage:", JSON.stringify(byAuthor));
}
