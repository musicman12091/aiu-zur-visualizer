/**
 * ZUR v9.0-B — Live D3D11 90-Frame Flash-Guard Optical & Strobe Sieve
 * (`scripts/sieve-butterchurn-presets.mjs`)
 *
 * Launches headless Chrome with `--use-angle=d3d11 --ignore-gpu-blocklist` on a temporary
 * `--user-data-dir` profile at `1000x1000` (`deviceScaleFactor: 1`, `pixelRatio: 1`), renders each
 * staged `./presets/*.json` candidate for 90 stereo beat frames on Canvas A (`#zur-canvas-butterchurn`),
 * feeds `ctx2d.getImageData(0, 0, 1000, 1000)` (`flipY: false`) into `flash-guard`
 * `createFlashFrameCounter({ width: 1000, height: 1000, deltaMs: 16.67, flipY: false })` + `classifyFlashRisk`,
 * DELETES any `./presets/*.json` failing:
 *   - `exceedsThreshold === true`
 *   - `exceedsRedThreshold === true`
 *   - `meanLuminance > 0.42`
 *   - `p95 > 16.8` ms
 * Locks the top 36–40 survivors in `./presets/manifest.json` (deleting unpicked `./presets/*.json` files
 * so disk matches manifest 1:1), verifies Silence `maxRGB === 0`, dual-canvas 1.5s zero-dip fade,
 * rAF gating, and 0 errors, and writes UTF-8 (no BOM) report to `scratch/v90b-sieve.txt`.
 */

import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

export const SIEVE_WIDTH = 1000;
export const SIEVE_HEIGHT = 1000;
export const SIEVE_FRAMES = 90;
export const SIEVE_WARMUP_FRAMES = 4;
export const SIEVE_DELTA_MS = 16.67;
export const MAX_MEAN_LUMINANCE = 0.42;
export const MIN_MEAN_LUMINANCE = 0.002;
export const MAX_P95_MS = 16.8;
export const MIN_LOCK_COUNT = 36;
export const MAX_LOCK_COUNT = 40;
export const TARGET_LOCK_COUNT = 38;

const WHITELISTED_AUTHORS = [
  "Flexi",
  "martin",
  "Geiss",
  "Rovastar",
  "Eo.S.",
  "Stahlregen",
  "Cope",
  "Aderrasi",
];

function scoreSurvivor(item) {
  let score = 0;
  if (item.flashRisk === "none") score += 45;
  else if (item.flashRisk === "low") score += 28;
  else if (item.flashRisk === "medium") score += 8;

  // Favor rich dark-stage contrast (sweet spot meanLuminance ~0.04..0.28, well below 0.42)
  const luma = item.meanLuminance;
  if (luma >= 0.03 && luma <= 0.28) score += 24;
  else if (luma > 0.28 && luma <= 0.36) score += 14;
  else score += 6;

  // Favor active organic motion energy without flash volatility
  score += Math.min(18, item.motionEnergy * 220);

  // Favor GPU headroom below 16.8ms on FirePro V3900
  score += Math.max(0, (MAX_P95_MS - item.p95Ms) * 1.8);

  if (item.entry.pack === "base") score += 6;
  return Number(score.toFixed(3));
}

function selectLockedSurvivors(survivors, targetCount = TARGET_LOCK_COUNT) {
  const ranked = survivors
    .map((s) => ({ ...s, qualityScore: scoreSurvivor(s) }))
    .sort((a, b) => b.qualityScore - a.qualityScore || a.entry.id.localeCompare(b.entry.id));

  if (ranked.length <= targetCount) return ranked;

  const picked = [];
  const pickedIds = new Set();

  // Pass 1: Guarantee representation for every whitelisted master present among survivors
  for (const master of ["Eo.S.", "Aderrasi", "Cope", "Rovastar", "Stahlregen", "Geiss", "martin", "Flexi"]) {
    const match = ranked.find(
      (r) => !pickedIds.has(r.entry.id) && (r.entry.authors || [r.entry.author]).includes(master),
    );
    if (match && picked.length < targetCount) {
      picked.push(match);
      pickedIds.add(match.entry.id);
    }
  }

  // Pass 2: Fill up to targetCount in descending qualityScore order
  for (const item of ranked) {
    if (picked.length >= targetCount) break;
    if (pickedIds.has(item.entry.id)) continue;
    picked.push(item);
    pickedIds.add(item.entry.id);
  }

  return picked;
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glsl": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
};

mkdirSync("scratch", { recursive: true });

const manifestRaw = JSON.parse(readFileSync("presets/manifest.json", "utf8"));
const candidates = manifestRaw.presets || [];
if (candidates.length < MIN_LOCK_COUNT) {
  throw new Error(`Expected >= ${MIN_LOCK_COUNT} staged preset candidates in presets/manifest.json, found ${candidates.length}`);
}

const http404s = [];
const externalRequests = [];

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const cleanPath = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, "");
  const rel = !cleanPath || cleanPath === "." ? "index.html" : cleanPath;
  if (rel.includes("..")) {
    res.writeHead(400);
    res.end("bad path");
    return;
  }
  const full = join(process.cwd(), rel);
  if (!existsSync(full)) {
    if (rel !== "favicon.ico") http404s.push(url.pathname);
    res.writeHead(404);
    res.end("not found");
    return;
  }
  res.writeHead(200, {
    "content-type": mime[extname(full).toLowerCase()] || "application/octet-stream",
    "cache-control": "no-store, no-cache, must-revalidate",
  });
  res.end(readFileSync(full));
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();

// Verify every sw.js precached asset returns HTTP 200 (0 404s)
const swSrc = readFileSync("sw.js", "utf8");
const assetsBlock = swSrc.match(/const ASSETS = \[([\s\S]*?)\];/)?.[1] || "";
const swAssets = [...assetsBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
for (const asset of swAssets) {
  const sub = asset.startsWith("./") ? asset.slice(1) : asset;
  const res = await fetch(`http://127.0.0.1:${port}${sub}`);
  if (!res.ok) {
    server.close();
    throw new Error(`sw.js precache asset returned ${res.status}: ${asset}`);
  }
}

// Ephemeral free debugging port
const freePortServer = createServer();
await new Promise((resolve) => freePortServer.listen(0, "127.0.0.1", resolve));
const debugPort = freePortServer.address().port;
await new Promise((resolve) => freePortServer.close(resolve));

const chromeCandidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];
const chromeBin = chromeCandidates.find((p) => existsSync(p));
if (!chromeBin) {
  server.close();
  throw new Error("Chrome binary not found on Velocity PC");
}

const profileDir = mkdtempSync(join(tmpdir(), "zur-v90b-d3d11-"));
const chromeStderr = [];
const cdpConsoleErrors = [];
const cdpPageExceptions = [];

const chrome = spawn(chromeBin, [
  "--headless=new",
  "--use-angle=d3d11",
  "--ignore-gpu-blocklist",
  "--autoplay-policy=no-user-gesture-required",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  `--user-data-dir=${profileDir}`,
  `--remote-debugging-port=${debugPort}`,
  `--window-size=${SIEVE_WIDTH},${SIEVE_HEIGHT}`,
  "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });

const spawnedChildPid = chrome.pid;

chrome.stderr.on("data", (chunk) => {
  const txt = String(chunk).trim();
  if (txt) chromeStderr.push(txt);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws = null;

try {
  let target = null;
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      if (res.ok) {
        const list = await res.json();
        target = list.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
        if (target) break;
      }
    } catch {
      // Waiting for CDP HTTP endpoint.
    }
    await sleep(150);
  }
  if (!target) throw new Error("Timed out connecting to headless Chrome D3D11 CDP");

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.method === "Runtime.consoleAPICalled") {
      const level = msg.params?.type || "log";
      const text = (msg.params?.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
      if (level === "error") {
        cdpConsoleErrors.push(text);
      }
    } else if (msg.method === "Runtime.exceptionThrown") {
      cdpPageExceptions.push(msg.params?.exceptionDetails?.text || "exception");
    } else if (msg.method === "Network.requestWillBeSent") {
      const reqUrl = String(msg.params?.request?.url || "");
      if (reqUrl && !reqUrl.startsWith(`http://127.0.0.1:${port}/`) && !reqUrl.startsWith("data:") && !reqUrl.startsWith("blob:")) {
        externalRequests.push(reqUrl);
      }
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await cdp("Runtime.enable");
  await cdp("Log.enable");
  await cdp("Page.enable");
  await cdp("Network.enable");
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: SIEVE_WIDTH,
    height: SIEVE_HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await cdp("Page.navigate", { url: `http://127.0.0.1:${port}/?debug=1` });

  for (let i = 0; i < 80; i += 1) {
    const r = await cdp("Runtime.evaluate", { expression: "window.__ZUR_BOOT__ || ''", returnByValue: true });
    if (r.result?.value === "ok" || r.result?.value === "error") break;
    await sleep(150);
  }

  // Prepare page for deterministic 90-frame optical sieve on Canvas A (1000x1000)
  const prepEval = await cdp("Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const d = window.__ZUR_DEBUG__;
      if (!d || window.__ZUR_BOOT__ !== "ok") {
        return { ok: false, boot: window.__ZUR_BOOT__, err: document.getElementById("hud-error")?.textContent || "" };
      }
      d.hud?.setHidden?.(true);
      d.renderHost.stop();
      d.renderHost.setActiveEngine("butterchurn", { immediate: true });
      d.renderHost.applySize();

      const customGl = d.shaderHost.gl;
      const customAttrs = customGl.getContextAttributes();
      const extCustom = customGl.getExtension("WEBGL_debug_renderer_info");
      const customRenderer = extCustom ? customGl.getParameter(extCustom.UNMASKED_RENDERER_WEBGL) : customGl.getParameter(customGl.RENDERER);

      const bcStage = d.butterchurnStage;
      const bcGl = bcStage?.visualizer?.gl;
      const extBc = bcGl?.getExtension("WEBGL_debug_renderer_info");
      const bcRenderer = extBc ? bcGl.getParameter(extBc.UNMASKED_RENDERER_WEBGL) : (bcGl?.getParameter(bcGl.RENDERER) || "unavailable");

      // Load flash-guard ESM from local dev node_modules once
      const fg = await import("/node_modules/flash-guard/dist/index.js");
      window.__ZUR_SIEVE_FG__ = fg;

      // Build deterministic 94-frame (4 warmup + 90 measured) 128-BPM stereo 1024-byte beat bank
      const totalFrames = ${SIEVE_WARMUP_FRAMES + SIEVE_FRAMES};
      const sr = 48000;
      const beatFrames = [];
      for (let f = 0; f < totalFrames; f += 1) {
        const t0 = f / 60;
        const beatPos = (f % 28) / 28; // ~128.57 BPM kick cycle
        const snarePos = ((f + 14) % 28) / 28;
        const kickAmp = Math.exp(-beatPos * 7.5);
        const kickFreq = 50 + 95 * Math.exp(-beatPos * 22);
        const snareAmp = Math.exp(-snarePos * 11.0);

        const waveL = new Uint8Array(1024);
        const waveR = new Uint8Array(1024);
        const waveM = new Uint8Array(1024);
        for (let i = 0; i < 1024; i += 1) {
          const ts = t0 + i / sr;
          const kick = Math.sin(2 * Math.PI * kickFreq * ts) * kickAmp * 0.62;
          const sub = Math.sin(2 * Math.PI * 55 * ts) * 0.24;
          const midL = (Math.sin(2 * Math.PI * 220 * ts) + 0.65 * Math.sin(2 * Math.PI * 440 * ts + 0.3)) * 0.18;
          const midR = (Math.sin(2 * Math.PI * 220 * ts + 0.7) + 0.65 * Math.sin(2 * Math.PI * 554.37 * ts)) * 0.18;
          const hi = Math.sin(2 * Math.PI * (2640 + (i % 7) * 310) * ts) * snareAmp * 0.22;
          const sL = Math.max(-0.98, Math.min(0.98, kick + sub + midL + hi));
          const sR = Math.max(-0.98, Math.min(0.98, kick + sub + midR - hi * 0.8));
          const bL = Math.round(128 + sL * 127);
          const bR = Math.round(128 + sR * 127);
          waveL[i] = bL;
          waveR[i] = bR;
          waveM[i] = (bL + bR) >> 1;
        }
        beatFrames.push({ timeByteArray: waveM, timeByteArrayL: waveL, timeByteArrayR: waveR });
      }
      window.__ZUR_SIEVE_BEATS__ = beatFrames;

      return {
        ok: true,
        customRenderer,
        bcRenderer,
        customAttrs,
        dualState: d.renderHost.getDualCanvasState(),
        bcTexSize: {
          x: bcStage.visualizer.renderer.texsizeX,
          y: bcStage.visualizer.renderer.texsizeY,
          meshW: bcStage.visualizer.renderer.mesh_width,
          meshH: bcStage.visualizer.renderer.mesh_height,
          pixelRatio: bcStage.visualizer.renderer.pixelRatio,
          textureRatio: bcStage.visualizer.renderer.textureRatio,
        },
      };
    })()`,
  });

  if (prepEval.exceptionDetails) {
    throw new Error(`Prep evaluation threw: ${JSON.stringify(prepEval.exceptionDetails)}`);
  }
  const prep = prepEval.result?.value;
  if (!prep?.ok) {
    throw new Error(`Boot/prep failed: ${JSON.stringify(prep)}`);
  }
  if (!/FirePro V3900/i.test(prep.customRenderer) || !/FirePro V3900/i.test(prep.bcRenderer)) {
    throw new Error(`Expected hardware AMD FirePro V3900 on both WebGL2 contexts, got custom="${prep.customRenderer}", bc="${prep.bcRenderer}"`);
  }

  process.stdout.write(`[sieve] D3D11 GPU verified: ${prep.bcRenderer} @ ${prep.bcTexSize.x}x${prep.bcTexSize.y} (mesh ${prep.bcTexSize.meshW}x${prep.bcTexSize.meshH}, pixelRatio=${prep.bcTexSize.pixelRatio}, textureRatio=${prep.bcTexSize.textureRatio})\n`);

  const allResults = [];
  for (let idx = 0; idx < candidates.length; idx += 1) {
    const entry = candidates[idx];
    const evalPreset = await cdp("Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const d = window.__ZUR_DEBUG__;
        const stage = d.butterchurnStage;
        const bcGl = stage.visualizer.gl;
        const bcRenderer = stage.visualizer.renderer;
        const { createFlashFrameCounter, classifyFlashRisk } = window.__ZUR_SIEVE_FG__;
        const beats = window.__ZUR_SIEVE_BEATS__;

        // Drain any prior GL error & clear internal feedback FBOs so every preset is evaluated from clean #000000 state
        while (bcGl.getError() !== bcGl.NO_ERROR) {}
        for (const fb of [bcRenderer.prevFrameBuffer, bcRenderer.targetFrameBuffer, bcRenderer.compFrameBuffer]) {
          if (fb) {
            bcGl.bindFramebuffer(bcGl.FRAMEBUFFER, fb);
            bcGl.viewport(0, 0, bcRenderer.texsizeX, bcRenderer.texsizeY);
            bcGl.clearColor(0, 0, 0, 1);
            bcGl.clear(bcGl.COLOR_BUFFER_BIT);
          }
        }
        bcGl.bindFramebuffer(bcGl.FRAMEBUFFER, null);
        bcGl.clearColor(0, 0, 0, 1);
        bcGl.clear(bcGl.COLOR_BUFFER_BIT);
        stage.clearToBlack();

        const res = await fetch(${JSON.stringify(entry.file)});
        if (!res.ok) return { loadError: "HTTP " + res.status };
        const presetJson = await res.json();

        try {
          await stage.loadPreset(presetJson, {
            blendTime: 0,
            id: ${JSON.stringify(entry.id)},
            title: ${JSON.stringify(entry.title)},
            launchTitle: false,
          });
        } catch (err) {
          return { loadError: err?.message || String(err) };
        }

        // Force full post-onset steady-state opacity for accurate optical luminance & flash measurement
        stage.isSilent = false;
        stage.opacity = 1;

        // Warmup frames (compiles HLSL warp/comp pipelines on D3D11 & seeds feedback buffer)
        for (let w = 0; w < ${SIEVE_WARMUP_FRAMES}; w += 1) {
          stage.opacity = 1;
          stage.render({
            audioLevels: beats[w],
            silenceGain: 1.0,
            deltaSeconds: 1 / 60,
            phraseNovelty: 0,
          });
        }
        bcGl.finish();
        const postWarmupGlErr = bcGl.getError();

        const counter = createFlashFrameCounter({
          width: ${SIEVE_WIDTH},
          height: ${SIEVE_HEIGHT},
          deltaMs: ${SIEVE_DELTA_MS},
          flipY: false,
        });

        const frameTimes = [];
        for (let f = 0; f < ${SIEVE_FRAMES}; f += 1) {
          stage.opacity = 1;
          const t0 = performance.now();
          stage.render({
            audioLevels: beats[${SIEVE_WARMUP_FRAMES} + f],
            silenceGain: 1.0,
            deltaSeconds: 1 / 60,
            phraseNovelty: 0,
          });
          bcGl.finish();
          const dtMs = performance.now() - t0;
          frameTimes.push(dtMs);

          const img = stage.ctx2d.getImageData(0, 0, ${SIEVE_WIDTH}, ${SIEVE_HEIGHT});
          counter.push(img.data);
        }

        const analysis = counter.analyze();
        const flashRisk = classifyFlashRisk(analysis);
        const sorted = [...frameTimes].sort((a, b) => a - b);
        const p95Ms = Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(3));
        const meanMs = Number((frameTimes.reduce((s, v) => s + v, 0) / frameTimes.length).toFixed(3));
        const maxMs = Number(sorted[sorted.length - 1].toFixed(3));
        const glErr = postWarmupGlErr || bcGl.getError();

        return {
          frameCount: analysis.frameCount,
          meanLuminance: Number(analysis.meanLuminance.toFixed(5)),
          motionEnergy: Number(analysis.motionEnergy.toFixed(5)),
          luminanceVolatility: Number(analysis.luminanceVolatility.toFixed(5)),
          maxFlashLuminanceDelta: Number(analysis.maxFlashLuminanceDelta.toFixed(5)),
          totalFlashes: analysis.totalFlashes,
          peakFlashesPerSecond: Number(analysis.peakFlashesPerSecond.toFixed(3)),
          exceedsThreshold: Boolean(analysis.exceedsThreshold),
          totalRedFlashes: analysis.totalRedFlashes,
          peakRedFlashesPerSecond: Number(analysis.peakRedFlashesPerSecond.toFixed(3)),
          exceedsRedThreshold: Boolean(analysis.exceedsRedThreshold),
          flashRisk,
          meanMs,
          p95Ms,
          maxMs,
          glErr,
        };
      })()`,
    });

    if (evalPreset.exceptionDetails) {
      throw new Error(`Sieve exception on ${entry.id}: ${JSON.stringify(evalPreset.exceptionDetails)}`);
    }
    const metrics = evalPreset.result?.value || { loadError: "empty-result" };
    const failReasons = [];
    if (metrics.loadError) failReasons.push(`loadError(${metrics.loadError})`);
    if (metrics.glErr) failReasons.push(`glErr(${metrics.glErr})`);
    if (metrics.exceedsThreshold) failReasons.push(`exceedsThreshold(${metrics.peakFlashesPerSecond}/s)`);
    if (metrics.exceedsRedThreshold) failReasons.push(`exceedsRedThreshold(${metrics.peakRedFlashesPerSecond}/s)`);
    if (metrics.meanLuminance > MAX_MEAN_LUMINANCE) failReasons.push(`meanLuminance(${metrics.meanLuminance}>${MAX_MEAN_LUMINANCE})`);
    if (metrics.meanLuminance < MIN_MEAN_LUMINANCE) failReasons.push(`deadLuminance(${metrics.meanLuminance}<${MIN_MEAN_LUMINANCE})`);
    if (metrics.p95Ms > MAX_P95_MS) failReasons.push(`p95Ms(${metrics.p95Ms}>${MAX_P95_MS}ms)`);

    const passed = failReasons.length === 0;
    allResults.push({ entry, ...metrics, passed, failReasons });
    process.stdout.write(
      `[${String(idx + 1).padStart(2, "0")}/${candidates.length}] ${passed ? "PASS" : "PRUNE"} ${entry.id} | luma=${metrics.meanLuminance} risk=${metrics.flashRisk} fl=${metrics.peakFlashesPerSecond}/s red=${metrics.peakRedFlashesPerSecond}/s p95=${metrics.p95Ms}ms${passed ? "" : " -> " + failReasons.join(", ")}\n`,
    );
  }

  const survivors = allResults.filter((r) => r.passed);
  const failedCandidates = allResults.filter((r) => !r.passed);

  if (survivors.length < MIN_LOCK_COUNT) {
    throw new Error(`Only ${survivors.length} presets survived the D3D11 optical sieve (need >= ${MIN_LOCK_COUNT})`);
  }

  const targetLock = Math.min(MAX_LOCK_COUNT, Math.max(MIN_LOCK_COUNT, Math.min(TARGET_LOCK_COUNT, survivors.length)));
  const locked = selectLockedSurvivors(survivors, targetLock);
  const lockedIds = new Set(locked.map((item) => item.entry.id));
  const lockedFiles = new Set(locked.map((item) => item.entry.file));

  // DELETE every ./presets/*.json that failed the sieve or was trimmed outside the top 36-40 lock set
  const deletedPresets = [];
  for (const r of allResults) {
    if (!lockedIds.has(r.entry.id)) {
      const diskPath = r.entry.file.slice(2);
      if (existsSync(diskPath)) {
        unlinkSync(diskPath);
      }
      deletedPresets.push({
        id: r.entry.id,
        file: r.entry.file,
        reason: r.passed ? "ranked-outside-top-lock" : r.failReasons.join("; "),
        meanLuminance: r.meanLuminance,
        p95Ms: r.p95Ms,
        exceedsThreshold: r.exceedsThreshold,
        exceedsRedThreshold: r.exceedsRedThreshold,
        flashRisk: r.flashRisk,
      });
    }
  }
  // Sweep any stray orphan .json in ./presets/ not in lockedFiles
  for (const f of readdirSync("presets")) {
    if (f.endsWith(".json") && f !== "manifest.json" && !lockedFiles.has(`./presets/${f}`)) {
      unlinkSync(join("presets", f));
    }
  }

  const lockedManifestEntries = locked.map((item) => ({
    ...item.entry,
    sieve: {
      frames: SIEVE_FRAMES,
      width: SIEVE_WIDTH,
      height: SIEVE_HEIGHT,
      deltaMs: SIEVE_DELTA_MS,
      meanLuminance: item.meanLuminance,
      motionEnergy: item.motionEnergy,
      peakFlashesPerSecond: item.peakFlashesPerSecond,
      peakRedFlashesPerSecond: item.peakRedFlashesPerSecond,
      exceedsThreshold: false,
      exceedsRedThreshold: false,
      flashRisk: item.flashRisk,
      meanMs: item.meanMs,
      p95Ms: item.p95Ms,
      qualityScore: item.qualityScore,
    },
  }));

  const lockedManifest = {
    version: "9.0-b-locked",
    stage: "d3d11-optical-sieve-locked",
    count: lockedManifestEntries.length,
    hardwareRenderer: prep.bcRenderer,
    resolution: `${SIEVE_WIDTH}x${SIEVE_HEIGHT}`,
    sieveGates: {
      frames: SIEVE_FRAMES,
      deltaMs: SIEVE_DELTA_MS,
      flipY: false,
      maxMeanLuminance: MAX_MEAN_LUMINANCE,
      maxP95Ms: MAX_P95_MS,
      rejectExceedsThreshold: true,
      rejectExceedsRedThreshold: true,
    },
    maxBytes: manifestRaw.maxBytes || 15000,
    minShaderLength: manifestRaw.minShaderLength || 200,
    excludedPacks: ["md1", "broken", "image"],
    whitelistedAuthors: [...WHITELISTED_AUTHORS],
    presets: lockedManifestEntries,
  };

  writeFileSync("presets/manifest.json", `${JSON.stringify(lockedManifest, null, 2)}\n`, { encoding: "utf8" });

  // Live Post-Sieve Verification on D3D11 Chrome:
  //   1. Canvas A Silence maxRGB === 0 (full 1000x1000 scan), onset opacity ramp, & launchSongTitleAnim("AI: UNDERGROUND")
  //   2. Dual-Canvas 1.5s Zero-Dip Cross-Engine Fade (Canvas A opacity===1, Canvas B opacity 0<->1, deferred visibility:hidden, rAF gating)
  //   3. Resize setRendererSize + <= 1M px cap check (1920x1080 DPR 2 -> 1332x750 pixelRatio=1, restored to 1000x1000)
  //   4. Canvas B Silence maxRGB === 0, destinationConnections === 0, 0 GL/console/page errors
  const liveVerifyEval = await cdp("Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const d = window.__ZUR_DEBUG__;
      const stage = d.butterchurnStage;
      const host = d.renderHost;
      const bcGl = stage.visualizer.gl;
      const customGl = d.shaderHost.gl;
      const beats = window.__ZUR_SIEVE_BEATS__;

      // 1. Load locked preset #0 WITH default launchTitle: true -> verify launchSongTitleAnim("AI: UNDERGROUND")
      const titlesBefore = stage.titleLaunchCount;
      await stage.loadPresetUrl(${JSON.stringify(lockedManifestEntries[0].file)}, {
        blendTime: 0,
        id: ${JSON.stringify(lockedManifestEntries[0].id)},
        launchTitle: true,
      });
      const titleLaunchedOnLoad = stage.titleLaunchCount === titlesBefore + 1;

      // Render 15 active beat frames so Canvas A is visibly lit before testing Silence Gate
      let activeMaxRgbA = 0;
      for (let i = 0; i < 15; i += 1) {
        stage.render({ audioLevels: beats[i], silenceGain: 1.0, deltaSeconds: 1 / 60 });
      }
      {
        const litData = stage.ctx2d.getImageData(0, 0, 1000, 1000).data;
        for (let i = 0; i < litData.length; i += 4) {
          const m = Math.max(litData[i], litData[i + 1], litData[i + 2]);
          if (m > activeMaxRgbA) activeMaxRgbA = m;
        }
      }

      // Drop to Silence (silenceGain <= 0.001): verify render() is skipped & full 1,000,000-pixel outputCanvas maxRGB === 0
      const rendersBeforeSilence = stage.renderCount;
      const silentRes = stage.render({ audioLevels: beats[0], silenceGain: 0.0005, deltaSeconds: 1 / 60 });
      const rendersAfterSilence = stage.renderCount;
      const silentPixelsA = stage.ctx2d.getImageData(0, 0, 1000, 1000).data;
      let silenceMaxRgbA = 0;
      let minAlphaA = 255;
      for (let i = 0; i < silentPixelsA.length; i += 4) {
        const m = Math.max(silentPixelsA[i], silentPixelsA[i + 1], silentPixelsA[i + 2]);
        if (m > silenceMaxRgbA) silenceMaxRgbA = m;
        if (silentPixelsA[i + 3] < minAlphaA) minAlphaA = silentPixelsA[i + 3];
      }

      // Verify smooth monotonic onset opacity ramp after silence
      const onsetOpacities = [];
      for (let i = 0; i < 16; i += 1) {
        const r = stage.render({ audioLevels: beats[i], silenceGain: 1.0, deltaSeconds: 1 / 60 });
        onsetOpacities.push(Number(r.opacity.toFixed(4)));
      }

      // 2. Restart live RenderHost rAF loop and verify 1.5s cross-engine fade & rAF gating
      host.setActiveEngine("custom", { immediate: true });
      host.start();
      await new Promise((r) => setTimeout(r, 120));
      const steadyCustom = {
        dual: host.getDualCanvasState(),
        rendered: { ...host.lastRenderedEngines },
      };

      // Start 1.5s fade Custom -> Butterchurn
      host.setActiveEngine("butterchurn");
      await new Promise((r) => setTimeout(r, 650)); // mid-fade (~0.65s into 1.5s fade)
      const midFadeToBc = {
        dual: host.getDualCanvasState(),
        rendered: { ...host.lastRenderedEngines },
      };
      await new Promise((r) => setTimeout(r, 1100)); // after 1.5s fade completes (~1.75s total)
      const steadyBc = {
        dual: host.getDualCanvasState(),
        rendered: { ...host.lastRenderedEngines },
      };

      // Reverse 1.5s fade Butterchurn -> Custom
      host.setActiveEngine("custom");
      await new Promise((r) => setTimeout(r, 650)); // mid-fade
      const midFadeToCustom = {
        dual: host.getDualCanvasState(),
        rendered: { ...host.lastRenderedEngines },
      };
      await new Promise((r) => setTimeout(r, 1100)); // after 1.5s fade completes
      const restoredCustom = {
        dual: host.getDualCanvasState(),
        rendered: { ...host.lastRenderedEngines },
      };

      // Verify Canvas B Silence maxRGB === 0 when audio is stopped
      document.getElementById("btn-stop-quick")?.click();
      await new Promise((r) => setTimeout(r, 320));
      const silenceMaxRgbB = await new Promise((resolve) => {
        const origOnFrame = host.onFrame;
        host.onFrame = (info) => {
          origOnFrame?.(info);
          host.onFrame = origOnFrame;
          const buf = new Uint8Array(200 * 200 * 4);
          customGl.bindFramebuffer(customGl.FRAMEBUFFER, null);
          customGl.readPixels(400, 400, 200, 200, customGl.RGBA, customGl.UNSIGNED_BYTE, buf);
          let m = 0;
          for (let i = 0; i < buf.length; i += 4) {
            const v = Math.max(buf[i], buf[i + 1], buf[i + 2]);
            if (v > m) m = v;
          }
          resolve(m);
        };
      });

      const qa = d.buildQaJson();
      return {
        titleLaunchedOnLoad,
        activeMaxRgbA,
        silenceRenderSkipped: silentRes.rendered === false && rendersAfterSilence === rendersBeforeSilence,
        silenceMaxRgbA,
        silenceAlphaA: minAlphaA,
        silenceMaxRgbB,
        onsetOpacities,
        steadyCustom,
        midFadeToBc,
        steadyBc,
        midFadeToCustom,
        restoredCustom,
        bcGlErr: bcGl.getError(),
        customGlErr: customGl.getError(),
        destinationConnections: qa.audio.destinationConnections,
        consoleErrors: qa.consoleErrors,
      };
    })()`,
  });

  if (liveVerifyEval.exceptionDetails) {
    throw new Error(`Post-sieve verification threw: ${JSON.stringify(liveVerifyEval.exceptionDetails)}`);
  }
  const lv = liveVerifyEval.result?.value;

  // Test viewport resize -> <= 1M px cap (1920x1080 @ DPR 2 -> 1332x750 on both Canvas A and B + Butterchurn texsizeX/Y)
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await sleep(220);
  const resizeCheckEval = await cdp("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const d = window.__ZUR_DEBUG__;
      const sz = d.renderHost.applySize();
      const r = d.butterchurnStage.visualizer.renderer;
      return {
        resolved: { width: sz.width, height: sz.height, pixelRatio: sz.pixelRatio, totalPixels: sz.width * sz.height },
        canvasA: { width: d.butterchurnCanvas.width, height: d.butterchurnCanvas.height },
        canvasB: { width: d.customCanvas.width, height: d.customCanvas.height },
        butterchurnRenderer: { texsizeX: r.texsizeX, texsizeY: r.texsizeY, pixelRatio: r.pixelRatio, textureRatio: r.textureRatio },
      };
    })()`,
  });
  const resizeReport = resizeCheckEval.result?.value;

  // Strict Assertions on Live Verification
  if (!lv.titleLaunchedOnLoad) throw new Error("Expected launchSongTitleAnim('AI: UNDERGROUND') on loadPreset");
  if (!(lv.activeMaxRgbA > 20)) throw new Error(`Expected active Canvas A maxRGB > 20, got ${lv.activeMaxRgbA}`);
  if (!lv.silenceRenderSkipped) throw new Error("Expected visualizer.render() to be skipped when silenceGain <= 0.001");
  if (lv.silenceMaxRgbA !== 0 || lv.silenceAlphaA !== 255) {
    throw new Error(`Canvas A Silence Gate failed: maxRGB=${lv.silenceMaxRgbA}, alpha=${lv.silenceAlphaA}`);
  }
  if (lv.silenceMaxRgbB !== 0) {
    throw new Error(`Canvas B Silence Gate failed: maxRGB=${lv.silenceMaxRgbB}`);
  }
  if (!(lv.onsetOpacities[0] > 0 && lv.onsetOpacities[0] < 0.6 && lv.onsetOpacities.at(-1) >= 0.99)) {
    throw new Error(`Unexpected onset opacity ramp: ${JSON.stringify(lv.onsetOpacities)}`);
  }

  // Crossfade & rAF gating assertions
  if (lv.steadyCustom.dual.canvasA.visibility !== "hidden" || lv.steadyCustom.dual.canvasB.visibility !== "visible") {
    throw new Error(`Steady custom visibility mismatch: ${JSON.stringify(lv.steadyCustom)}`);
  }
  if (lv.steadyCustom.rendered.butterchurn !== false || lv.steadyCustom.rendered.custom !== true) {
    throw new Error(`Steady custom rAF gate mismatch: ${JSON.stringify(lv.steadyCustom)}`);
  }
  if (
    lv.midFadeToBc.dual.canvasA.opacity !== "1" ||
    lv.midFadeToBc.dual.canvasA.visibility !== "visible" ||
    lv.midFadeToBc.dual.canvasB.visibility !== "visible" ||
    !(Number(lv.midFadeToBc.dual.canvasB.opacity) > 0 && Number(lv.midFadeToBc.dual.canvasB.opacity) < 1) ||
    lv.midFadeToBc.rendered.butterchurn !== true ||
    lv.midFadeToBc.rendered.custom !== true
  ) {
    throw new Error(`Mid-fade to Butterchurn zero-dip/rAF mismatch: ${JSON.stringify(lv.midFadeToBc)}`);
  }
  if (
    lv.steadyBc.dual.canvasA.opacity !== "1" ||
    lv.steadyBc.dual.canvasA.visibility !== "visible" ||
    lv.steadyBc.dual.canvasB.opacity !== "0" ||
    lv.steadyBc.dual.canvasB.visibility !== "hidden" ||
    lv.steadyBc.rendered.butterchurn !== true ||
    lv.steadyBc.rendered.custom !== false
  ) {
    throw new Error(`Steady Butterchurn visibility/rAF gate mismatch: ${JSON.stringify(lv.steadyBc)}`);
  }
  if (
    lv.midFadeToCustom.dual.canvasA.opacity !== "1" ||
    lv.midFadeToCustom.dual.canvasA.visibility !== "visible" ||
    lv.midFadeToCustom.dual.canvasB.visibility !== "visible" ||
    lv.midFadeToCustom.rendered.butterchurn !== true ||
    lv.midFadeToCustom.rendered.custom !== true
  ) {
    throw new Error(`Mid-fade to Custom zero-dip/rAF mismatch: ${JSON.stringify(lv.midFadeToCustom)}`);
  }
  if (
    lv.restoredCustom.dual.canvasA.visibility !== "hidden" ||
    lv.restoredCustom.dual.canvasB.opacity !== "1" ||
    lv.restoredCustom.dual.canvasB.visibility !== "visible" ||
    lv.restoredCustom.rendered.butterchurn !== false ||
    lv.restoredCustom.rendered.custom !== true
  ) {
    throw new Error(`Restored Custom visibility/rAF gate mismatch: ${JSON.stringify(lv.restoredCustom)}`);
  }
  if (
    !(resizeReport.resolved.totalPixels <= 1_000_000) ||
    resizeReport.butterchurnRenderer.texsizeX !== resizeReport.resolved.width ||
    resizeReport.butterchurnRenderer.texsizeY !== resizeReport.resolved.height
  ) {
    throw new Error(`1920x1080 DPR2 <= 1M px resize check failed: ${JSON.stringify(resizeReport)}`);
  }
  if (lv.bcGlErr !== 0 || lv.customGlErr !== 0) {
    throw new Error(`WebGL errors detected: bc=${lv.bcGlErr}, custom=${lv.customGlErr}`);
  }
  if (lv.destinationConnections !== 0) {
    throw new Error(`Expected destinationConnections === 0, got ${lv.destinationConnections}`);
  }
  if (lv.consoleErrors.length > 0 || cdpConsoleErrors.length > 0 || cdpPageExceptions.length > 0) {
    throw new Error(`Console/page errors detected: ${JSON.stringify({ page: lv.consoleErrors, cdpConsoleErrors, cdpPageExceptions })}`);
  }
  if (http404s.length > 0) {
    throw new Error(`HTTP 404s detected: ${http404s.join(", ")}`);
  }
  if (externalRequests.length > 0) {
    throw new Error(`Non-local CDN requests detected: ${externalRequests.join(", ")}`);
  }

  // Re-run unit & contract test suite against the locked manifest
  const contractOut = execFileSync(process.execPath, ["tests/verify-contracts.mjs"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  const authorCoverage = {};
  for (const entry of lockedManifestEntries) {
    for (const a of entry.authors || [entry.author]) {
      authorCoverage[a] = (authorCoverage[a] || 0) + 1;
    }
  }

  const summary = {
    timestamp: new Date().toISOString(),
    version: "ZUR v9.0-B",
    chromeChildPid: spawnedChildPid,
    gpuRendererCustom: prep.customRenderer,
    gpuRendererButterchurn: prep.bcRenderer,
    customContextAttributes: prep.customAttrs,
    butterchurnConfig: prep.bcTexSize,
    sieveConfig: {
      width: SIEVE_WIDTH,
      height: SIEVE_HEIGHT,
      framesPerPreset: SIEVE_FRAMES,
      warmupFrames: SIEVE_WARMUP_FRAMES,
      deltaMs: SIEVE_DELTA_MS,
      flipY: false,
      gates: {
        exceedsThreshold: false,
        exceedsRedThreshold: false,
        maxMeanLuminance: MAX_MEAN_LUMINANCE,
        maxP95Ms: MAX_P95_MS,
      },
    },
    counts: {
      initialCandidates: candidates.length,
      passedAllGates: survivors.length,
      failedGates: failedCandidates.length,
      lockedInManifest: lockedManifestEntries.length,
      deletedFromDisk: deletedPresets.length,
      filesRemainingOnDisk: readdirSync("presets").filter((f) => f.endsWith(".json") && f !== "manifest.json").length,
    },
    authorCoverage,
    deletedPresets,
    lockedPresets: lockedManifestEntries.map((e) => ({
      id: e.id,
      author: e.author,
      category: e.category,
      bytes: e.bytes,
      ...e.sieve,
    })),
    liveVerification: {
      swPrecacheAssetsChecked: swAssets.length,
      http404Count: http404s.length,
      externalCdnRequests: externalRequests.length,
      titleLaunchedOnLoad: lv.titleLaunchedOnLoad,
      activeMaxRgbCanvasA: lv.activeMaxRgbA,
      silenceRenderSkipped: lv.silenceRenderSkipped,
      silenceMaxRgbCanvasA: lv.silenceMaxRgbA,
      silenceMaxRgbCanvasB: lv.silenceMaxRgbB,
      onsetOpacities: lv.onsetOpacities,
      crossfadeZeroDipAndRafGating: {
        steadyCustom: lv.steadyCustom,
        midFadeToButterchurn: lv.midFadeToBc,
        steadyButterchurn: lv.steadyBc,
        midFadeToCustom: lv.midFadeToCustom,
        restoredCustom: lv.restoredCustom,
      },
      resize1MPxCapAt1080pDpr2: resizeReport,
      bcGlError: lv.bcGlErr,
      customGlError: lv.customGlErr,
      destinationConnections: lv.destinationConnections,
      consoleErrorCount: lv.consoleErrors.length + cdpConsoleErrors.length,
      pageExceptionCount: cdpPageExceptions.length,
    },
  };

  const logText = [
    "=== ZUR v9.0-B LIVE D3D11 90-FRAME FLASH-GUARD OPTICAL SIEVE & DUAL-CANVAS VERIFICATION ===",
    JSON.stringify(summary, null, 2),
    "",
    "=== CONTRACT SUITE OUTPUT (tests/verify-contracts.mjs) ===",
    contractOut.trim(),
    "",
  ].join("\n");

  writeFileSync("scratch/v90b-sieve.txt", logText, { encoding: "utf8" });
  process.stdout.write(`\n[sieve] Locked ${lockedManifestEntries.length} presets in ./presets/manifest.json (deleted ${deletedPresets.length} presets). Saved UTF-8 log -> scratch/v90b-sieve.txt\n`);
} finally {
  try { ws?.close(); } catch {}
  try {
    if (chrome && !chrome.killed) chrome.kill();
  } catch {}
  try { server.close(); } catch {}
  await sleep(350);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
}
