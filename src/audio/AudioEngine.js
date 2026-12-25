/**
 * Analysis-only capture. The graph ends at AnalyserNode.
 * Deliberately absent: source.connect(context.destination);
 * ZUR-GH-013: the ONE exception is a user-loaded audio file (mode "file-track") with Speaker Monitor checked:
 * AudioElement -> MediaElementAudioSourceNode -> AnalyserNode, plus source -> destination through monitorConnect().
 * Tab capture, microphone, Demo Beat and the test oscillator always stay at destinationConnections === 0.
 *
 * resume() and getDisplayMedia()/getUserMedia() are invoked synchronously
 * inside the start functions, before either promise is awaited.
 */

import {
  MILKDROP_ATTACK_RATE,
  MILKDROP_LONG_AVG_RATE,
  MILKDROP_RELEASE_RATE,
  PERCEPTUAL_BIN_COUNT,
  PERCEPTUAL_FFT_SIZE,
  PERCEPTUAL_SMOOTHING,
  PerceptualAudioChoreographer,
  SecondOrderSpring,
  adjustRateToFPS,
  computeK2Stable,
  findZeroCrossingOffset,
} from "./PerceptualAudioChoreographer.js";

export {
  MILKDROP_ATTACK_RATE,
  MILKDROP_LONG_AVG_RATE,
  MILKDROP_RELEASE_RATE,
  PERCEPTUAL_BIN_COUNT,
  PERCEPTUAL_FFT_SIZE,
  PERCEPTUAL_SMOOTHING,
  PerceptualAudioChoreographer,
  SecondOrderSpring,
  adjustRateToFPS,
  computeK2Stable,
  findZeroCrossingOffset,
};

let capture = null;
let bootContext = null;
let context = null;
let source = null;
let analyser = null;
let analyserRight = null;
let perceptualAnalyser = null;
let perceptualAnalyserL = null;
let perceptualAnalyserR = null;
let perceptualSplitter = null;
let perceptualChannelCount = 2;
const choreographer = new PerceptualAudioChoreographer();
let frequencyData = null;
let waveformData = null;
let frequencyRightData = null;
let waveformRightData = null;
let liveNodes = [];
let currentMode = "idle";
let videoSink = null;
let destinationRefusals = 0;
let session = 0;
let tail = Promise.resolve();

// ZUR-GH-012 Android mic fallback: "raw" (echo/noise processing off) -> "shared" ({ audio: true }) -> silent "demo" beat.
export const DEMO_BEAT_BPM = 124;
export const MIC_STAGE_LABELS = Object.freeze({
  raw: "",
  shared: "Mic opened in shared mode (raw processing unavailable)",
  demo: "Mic locked by another app — Demo Beat 124 BPM (silent)",
});
// ZUR-GH-013 loaded audio track (WAV / MP3 / OGG) + Speaker Monitor.
export const TRACK_ACCEPT = ".wav,.mp3,.ogg,audio/wav,audio/x-wav,audio/mpeg,audio/ogg";
let trackElement = null;
let trackUrl = "";
let trackName = "";
let speakerMonitor = false;
let monitorConnected = false;
let destinationConnections = 0;
let micStage = "idle";
let micAttempts = [];
let demoBeat = { running: false, bpm: 0 };
let demoTimer = null;

function enqueue(task) {
  const run = tail.then(task, task);
  tail = run.then(() => {}, () => {});
  return run;
}

async function settleResume(resumePromise, timeoutMs = 200) {
  let timer = null;
  try {
    await Promise.race([
      Promise.resolve(resumePromise).catch(() => {}),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function isAudioDestination(node) {
  if (!context || !node) return false;
  if (node === context.destination) return true;
  const Ctor = globalThis.AudioDestinationNode;
  return typeof Ctor === "function" && node instanceof Ctor;
}

function connectNode(node, destination) {
  if (isAudioDestination(destination)) {
    destinationRefusals += 1;
    throw new Error("ZUR silent capture refused a connection to AudioContext.destination");
  }
  return node.connect(destination);
}

function remember(node) {
  liveNodes.push(node);
  return node;
}

function makeAnalyser(audioContext, fftSize) {
  const node = audioContext.createAnalyser();
  node.fftSize = fftSize;
  node.smoothingTimeConstant = 0;
  try {
    node.minDecibels = -120;
    node.maxDecibels = -10;
  } catch {
    // Keep the implementation defaults when the range is rejected.
  }
  return node;
}

function makePerceptualAnalyser(audioContext) {
  const node = audioContext.createAnalyser();
  node.fftSize = PERCEPTUAL_FFT_SIZE;
  node.smoothingTimeConstant = PERCEPTUAL_SMOOTHING;
  try {
    node.minDecibels = -100;
    node.maxDecibels = -10;
  } catch {
    // Keep implementation defaults when range is rejected.
  }
  return node;
}

function attachPerceptualBus(audioContext, sourceNode, channelCount = 2) {
  perceptualChannelCount = Math.max(1, channelCount || 1);
  perceptualAnalyser = remember(makePerceptualAnalyser(audioContext));
  connectNode(sourceNode, perceptualAnalyser);
  if (typeof audioContext.createChannelSplitter === "function") {
    perceptualSplitter = remember(audioContext.createChannelSplitter(2));
    perceptualAnalyserL = remember(makePerceptualAnalyser(audioContext));
    perceptualAnalyserR = remember(makePerceptualAnalyser(audioContext));
    connectNode(sourceNode, perceptualSplitter);
    perceptualSplitter.connect(perceptualAnalyserL, 0);
    perceptualSplitter.connect(perceptualAnalyserR, 1);
  } else {
    perceptualSplitter = null;
    perceptualAnalyserL = null;
    perceptualAnalyserR = null;
  }
  choreographer.configure({ sampleRate: audioContext.sampleRate || 48000 });
}

/**
 * Frame-0 tab-capture video killer: stops every video track and detaches it from the stream so no video frames are
 * encoded or transferred. Idempotent: MediaStreamTrack.stop() is a spec no-op on an ended track, and removed tracks
 * are no longer returned by getVideoTracks(). Returns the number of video tracks found on this call.
 */
export function stopAndRemoveVideoTracks(stream) {
  if (!stream || typeof stream.getVideoTracks !== "function") return 0;
  const found = stream.getVideoTracks().length;
  stream.getVideoTracks().forEach((track) => track.stop());
  if (typeof stream.removeTrack === "function") {
    for (const track of stream.getVideoTracks()) stream.removeTrack(track);
  }
  return found;
}

function allocateBuffers(node, rightNode) {
  analyser = node;
  analyserRight = rightNode;
  frequencyData = new Float32Array(node.frequencyBinCount);
  waveformData = new Float32Array(node.fftSize);
  frequencyRightData = rightNode ? new Float32Array(rightNode.frequencyBinCount) : null;
  waveformRightData = rightNode ? new Float32Array(rightNode.fftSize) : null;
}

function attachAnalyser(audioContext, sourceNode, fftSize, channelCount) {
  attachPerceptualBus(audioContext, sourceNode, channelCount);
  if (channelCount >= 2) {
    const splitter = remember(audioContext.createChannelSplitter(2));
    const left = remember(makeAnalyser(audioContext, fftSize));
    const right = remember(makeAnalyser(audioContext, fftSize));
    connectNode(sourceNode, splitter);
    splitter.connect(left, 0);
    splitter.connect(right, 1);
    allocateBuffers(left, right);
    return left;
  }
  const node = remember(makeAnalyser(audioContext, fftSize));
  connectNode(sourceNode, node);
  allocateBuffers(node, null);
  return node;
}

function releaseVideoSink() {
  if (!videoSink) return;
  videoSink.srcObject = null;
}

async function failStart(nextCapture, nextContext, error) {
  stopDemoBeat();
  monitorDisconnect();
  releaseTrack();
  micStage = "idle";
  const nodes = liveNodes;
  liveNodes = [];
  if (bootContext === nextContext) bootContext = null;
  capture = null;
  context = null;
  source = null;
  analyser = null;
  analyserRight = null;
  perceptualAnalyser = null;
  perceptualAnalyserL = null;
  perceptualAnalyserR = null;
  perceptualSplitter = null;
  choreographer.reset();
  frequencyData = null;
  waveformData = null;
  frequencyRightData = null;
  waveformRightData = null;
  currentMode = "idle";
  for (const node of nodes) {
    try {
      node.stop?.();
    } catch {
      // Oscillators throw if stop() is called twice.
    }
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  releaseVideoSink();
  nextCapture?.getTracks().forEach((track) => track.stop());
  if (nextContext && nextContext.state !== "closed") await nextContext.close();
  throw error;
}

// The only code path allowed to reach AudioContext.destination: a loaded file track with Speaker Monitor checked.
function monitorConnect() {
  if (currentMode !== "file-track" || !source || !context || monitorConnected) return false;
  source.connect(context.destination);
  monitorConnected = true;
  destinationConnections = 1;
  return true;
}

function monitorDisconnect() {
  if (!monitorConnected) return false;
  try {
    source?.disconnect(context.destination);
  } catch {
    // Already disconnected.
  }
  monitorConnected = false;
  destinationConnections = 0;
  return true;
}

function applySpeakerMonitor() {
  if (currentMode === "file-track" && speakerMonitor) monitorConnect();
  else monitorDisconnect();
}

function releaseTrack() {
  if (trackElement) {
    try {
      trackElement.pause();
    } catch {
      // Not playing.
    }
    trackElement.removeAttribute?.("src");
    try {
      trackElement.load?.();
    } catch {
      // Detached element.
    }
  }
  if (trackUrl) URL.revokeObjectURL(trackUrl);
  trackElement = null;
  trackUrl = "";
  trackName = "";
  monitorConnected = false;
  destinationConnections = 0;
}

export function setVideoSink(element) {
  videoSink = element;
}

export function ensureAudioContext() {
  if (context && context.state !== "closed") return context;
  if (bootContext && bootContext.state !== "closed") {
    context = bootContext;
    return context;
  }
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (typeof Ctor === "function") {
    try {
      bootContext = new Ctor({ latencyHint: "interactive" });
    } catch {
      bootContext = new Ctor();
    }
    context = bootContext;
  }
  return context;
}

// Instantiate and expose a valid (even suspended) AudioContext at boot so visualizers never receive null.
ensureAudioContext();

export function getAudioContext() {
  return ensureAudioContext();
}

function stopDemoBeat() {
  if (demoTimer !== null) clearInterval(demoTimer);
  demoTimer = null;
  demoBeat = { running: false, bpm: 0 };
}

export async function stopCapture() {
  session += 1;
  stopDemoBeat();
  monitorDisconnect();
  releaseTrack();
  micStage = "idle";
  const oldCapture = capture;
  const oldContext = context;
  if (bootContext === oldContext) bootContext = null;
  const nodes = liveNodes;
  capture = null;
  context = null;
  source?.disconnect();
  analyser?.disconnect();
  analyserRight?.disconnect();
  perceptualAnalyser?.disconnect();
  perceptualAnalyserL?.disconnect();
  perceptualAnalyserR?.disconnect();
  perceptualSplitter?.disconnect();
  source = null;
  analyser = null;
  analyserRight = null;
  perceptualAnalyser = null;
  perceptualAnalyserL = null;
  perceptualAnalyserR = null;
  perceptualSplitter = null;
  choreographer.reset();
  frequencyData = null;
  waveformData = null;
  frequencyRightData = null;
  waveformRightData = null;
  liveNodes = [];
  currentMode = "idle";
  for (const node of nodes) {
    try {
      node.stop?.();
    } catch {
      // Oscillators throw if stop() is called twice.
    }
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  releaseVideoSink();
  oldCapture?.getTracks().forEach((track) => track.stop());
  if (oldContext && oldContext.state !== "closed") {
    await oldContext.close();
  }
}

export function startTabCapture({
  suppressLocalAudio = false,
  includeSystemAudio = false,
  fftSize = PERCEPTUAL_FFT_SIZE,
} = {}) {
  const nextContext = new AudioContext({ latencyHint: "interactive" });
  const resumePromise = nextContext.resume();
  const capturePromise = navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      suppressLocalAudioPlayback: Boolean(suppressLocalAudio),
    },
    systemAudio: includeSystemAudio ? "include" : "exclude",
  });
  return enqueue(() => finishTabCapture(nextContext, resumePromise, capturePromise, fftSize));
}

async function finishTabCapture(nextContext, resumePromise, capturePromise, fftSize) {
  await stopCapture();
  const token = ++session;
  let nextCapture = null;
  try {
    nextCapture = await capturePromise;
    await settleResume(resumePromise);
    if (token !== session) {
      nextCapture?.getTracks().forEach((track) => track.stop());
      if (nextContext.state !== "closed") await nextContext.close();
      return null;
    }
    const [audioTrack] = nextCapture.getAudioTracks();
    if (!audioTrack) {
      throw new Error("No audio track found. Select the target tab and enable tab-audio sharing.");
    }
    capture = nextCapture;
    context = nextContext;
    const channelCount = audioTrack.getSettings?.().channelCount ?? 2;
    source = context.createMediaStreamSource(new MediaStream([audioTrack]));
    remember(source);
    attachAnalyser(context, source, fftSize, channelCount);
    // ZUR v9.0.1: Keep videoTrack live for the entire session so Windows DWM loopback audio continues pumping;
    // route videoTrack only into muted videoSink (if attached) and stop all tracks in stopCapture().
    const [videoTrack] = nextCapture.getVideoTracks();
    if (videoSink && videoTrack) {
      videoSink.muted = true;
      try {
        videoSink.srcObject = new MediaStream([videoTrack]);
        void videoSink.play?.()?.catch?.(() => {});
      } catch {
        // Non-DOM mock streams in unit tests do not attach to HTMLVideoElement.
      }
    } else {
      releaseVideoSink();
    }
    currentMode = "tab-capture";
    for (const track of nextCapture.getTracks()) {
      track.addEventListener("ended", () => {
        if (token === session) void stopCapture();
      }, { once: true });
    }
    return { context, source, analyser, perceptualAnalyser, audioSettings: audioTrack.getSettings() };
  } catch (error) {
    if (token !== session) throw error;
    return failStart(nextCapture, nextContext, error);
  }
}

export function startMicCapture({ deviceId = null, fftSize = PERCEPTUAL_FFT_SIZE } = {}) {
  const nextContext = new AudioContext({ latencyHint: "interactive" });
  const resumePromise = nextContext.resume();
  const audio = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: { ideal: 2 },
    sampleRate: { ideal: 48000 },
  };
  if (deviceId) audio.deviceId = { exact: deviceId };
  micAttempts = [{ stage: "raw", constraints: { video: false, audio } }];
  const capturePromise = navigator.mediaDevices.getUserMedia({
    video: false,
    audio,
  });
  return enqueue(() => finishMicCapture(nextContext, resumePromise, capturePromise, fftSize));
}

async function finishMicCapture(nextContext, resumePromise, capturePromise, fftSize) {
  await stopCapture();
  const token = ++session;
  let nextCapture = null;
  let stage = "raw";
  try {
    try {
      nextCapture = await capturePromise;
    } catch (rawError) {
      if (token !== session) throw rawError;
      // Stage 2: some Android builds refuse the raw constraint set (or hand the mic to another app): plain { audio: true }.
      try {
        micAttempts.push({ stage: "shared", constraints: { audio: true }, rawError: rawError?.name || String(rawError) });
        nextCapture = await navigator.mediaDevices.getUserMedia({ audio: true });
        stage = "shared";
      } catch {
        if (token !== session) throw rawError;
        await resumePromise;
        if (token !== session) {
          if (nextContext.state !== "closed") await nextContext.close();
          return null;
        }
        return startDemoBeat(nextContext, fftSize);
      }
    }
    await resumePromise;
    if (token !== session) {
      nextCapture?.getTracks().forEach((track) => track.stop());
      if (nextContext.state !== "closed") await nextContext.close();
      return null;
    }
    const [audioTrack] = nextCapture.getAudioTracks();
    if (!audioTrack) throw new Error("No microphone audio track was opened.");
    capture = nextCapture;
    context = nextContext;
    micStage = stage;
    const channelCount = audioTrack.getSettings?.().channelCount ?? 1;
    source = context.createMediaStreamSource(new MediaStream([audioTrack]));
    remember(source);
    attachAnalyser(context, source, fftSize, channelCount);
    currentMode = "microphone";
    for (const track of capture.getTracks()) {
      track.addEventListener("ended", () => {
        if (token === session) void stopCapture();
      }, { once: true });
    }
    return { context, source, analyser, micStage: stage, audioSettings: audioTrack.getSettings() };
  } catch (error) {
    if (token !== session) throw error;
    return failStart(nextCapture, nextContext, error);
  }
}

/**
 * Built-in silent Demo Beat: 124 BPM kick + bass + synth oscillators that feed the analyser only. Nothing here is ever
 * connected to AudioContext.destination (connectNode refuses it), so the beat is analysed but never heard.
 */
export const DEMO_BEAT_PERIOD_MS = Math.round(60000 / DEMO_BEAT_BPM); // 484 ms per beat at 124 BPM
export const DEMO_BEAT_PATTERN_MS = Object.freeze([
  Object.freeze({ kind: "kick", ms: 105 }),
  Object.freeze({ kind: "silence", ms: DEMO_BEAT_PERIOD_MS - 105 }),
  Object.freeze({ kind: "bass-synth", ms: 105 }),
  Object.freeze({ kind: "silence", ms: DEMO_BEAT_PERIOD_MS - 105 }),
]);
export const DEMO_BEAT_LOOP_MS = DEMO_BEAT_PATTERN_MS.reduce((sum, step) => sum + step.ms, 0);

/** Pure: renders one 124 BPM Demo Beat loop with true 0.000 silence troughs between hits (gates to black cleanly). */
export function renderDemoBeat(sampleRate = 48000) {
  const total = Math.round((DEMO_BEAT_LOOP_MS / 1000) * sampleRate);
  const data = new Float32Array(total);
  let offset = 0;
  for (const step of DEMO_BEAT_PATTERN_MS) {
    const n = Math.min(total - offset, Math.round((step.ms / 1000) * sampleRate));
    if (step.kind === "kick") {
      let phase = 0;
      for (let i = 0; i < n; i += 1) {
        const t = i / sampleRate;
        const env = Math.min(1, t / 0.003) * Math.exp(-t / 0.032) * Math.min(1, (n - i) / (sampleRate * 0.004));
        const freq = 46 + 110 * Math.exp(-t / 0.018);
        phase += (2 * Math.PI * freq) / sampleRate;
        data[offset + i] = (0.85 * Math.sin(phase) + 0.15 * Math.sin(phase * 2.0)) * env;
      }
    } else if (step.kind === "bass-synth") {
      const chord = [110, 220, 329.63, 440];
      for (let i = 0; i < n; i += 1) {
        const t = i / sampleRate;
        const env = Math.min(1, t / 0.003) * Math.exp(-t / 0.030) * Math.min(1, (n - i) / (sampleRate * 0.004));
        let sum = 0;
        for (const f of chord) sum += Math.sin(2 * Math.PI * f * t);
        data[offset + i] = (sum / chord.length) * 0.85 * env;
      }
    }
    // "silence" steps remain strictly 0.000 so RMS and all 5 bands drop below the noise gate floor.
    offset += n;
  }
  return data;
}

function startDemoBeat(nextContext, fftSize) {
  context = nextContext;
  const samples = renderDemoBeat(context.sampleRate);
  const buffer = context.createBuffer(1, samples.length, context.sampleRate);
  buffer.copyToChannel(samples, 0);
  const player = remember(context.createBufferSource());
  player.buffer = buffer;
  player.loop = true;
  const master = remember(context.createGain());
  master.gain.value = 0.9;
  master.channelCount = 1;
  master.channelCountMode = "explicit";
  connectNode(player, master);
  player.start();
  demoBeat = { running: true, bpm: DEMO_BEAT_BPM };
  source = master;
  attachAnalyser(context, master, fftSize, 1);
  micStage = "demo";
  currentMode = "demo-beat";
  return {
    context,
    source,
    analyser,
    micStage: "demo",
    label: MIC_STAGE_LABELS.demo,
    audioSettings: { demoBeat: true, bpm: DEMO_BEAT_BPM, loopMs: DEMO_BEAT_LOOP_MS, pattern: DEMO_BEAT_PATTERN_MS },
  };
}

/**
 * ZUR-GH-014 staccato "Test Beat (Silence + Hits)" (replaces the pegged 5-sine Test Oscillator drone). One 800 ms
 * loop at the ticket's 120 BPM label: an 85 ms sub/bass kick, 315 ms of pure 0.000 digital silence, an 80 ms
 * mid/treble snare + arp hit, then 320 ms of pure 0.000 silence. Rendered once into an AudioBuffer (exact zeros in the
 * gaps) and looped into the analyser only: like the old oscillator it is never connected to the speakers.
 */
export const TEST_BEAT_LABEL = "Test Beat (Silence + Hits)";
export const TEST_BEAT_BPM = 120;
export const TEST_BEAT_PATTERN_MS = Object.freeze([
  // ZUR-GH-014 polish: true 120 BPM = one 500 ms beat = 85 ms hit + 415 ms of pure 0.000 silence; hits alternate
  // kick / snare+arp (1000 ms loop = 2 beats).
  Object.freeze({ kind: "kick", ms: 85 }),
  Object.freeze({ kind: "silence", ms: 415 }),
  Object.freeze({ kind: "snare-arp", ms: 85 }),
  Object.freeze({ kind: "silence", ms: 415 }),
]);
export const TEST_BEAT_LOOP_MS = TEST_BEAT_PATTERN_MS.reduce((sum, step) => sum + step.ms, 0);
export const TEST_BEAT_PERIOD_MS = 60000 / TEST_BEAT_BPM;   // 500 ms per hit

/** Pure: renders one loop of the staccato Test Beat as mono Float32 samples (gaps are exactly 0). */
export function renderTestBeat(sampleRate = 48000) {
  const total = Math.round((TEST_BEAT_LOOP_MS / 1000) * sampleRate);
  const data = new Float32Array(total);
  let seed = 0x9e3779b9;
  const noise = () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };
  let offset = 0;
  for (const step of TEST_BEAT_PATTERN_MS) {
    const n = Math.round((step.ms / 1000) * sampleRate);
    if (step.kind === "kick") {
      // 150 -> 45 Hz pitch-swept sine + a 55 Hz sub body, fast attack, clean decay to exactly 0 at the step end
      let phase = 0;
      for (let i = 0; i < n; i += 1) {
        const t = i / sampleRate;
        const f = 45 + 105 * Math.exp(-t * 38);
        phase += (2 * Math.PI * f) / sampleRate;
        const env = Math.min(1, i / (0.002 * sampleRate)) * (1 - i / n) ** 1.5;
        data[offset + i] = (0.85 * Math.sin(phase) + 0.35 * Math.sin(2 * Math.PI * 55 * t)) * env;
      }
    } else if (step.kind === "snare-arp") {
      // band-limited noise snare + 1.32 / 2.64 / 5.28 kHz square arp, decays to exactly 0 at the step end
      let prev = 0;
      const arp = [1320, 2640, 5280];
      for (let i = 0; i < n; i += 1) {
        const t = i / sampleRate;
        const env = Math.min(1, i / (0.0015 * sampleRate)) * (1 - i / n) ** 2;
        const white = noise();
        const high = white - prev;           // one-pole high-pass: snare sizzle above ~1 kHz
        prev = white;
        const note = arp[Math.min(arp.length - 1, Math.floor((i / n) * arp.length))];
        const square = Math.sin(2 * Math.PI * note * t) >= 0 ? 1 : -1;
        const body = Math.sin(2 * Math.PI * 330 * t);
        data[offset + i] = (0.55 * high + 0.30 * square + 0.30 * body) * env;
      }
    }
    // "silence" steps stay at exactly 0.000
    offset += n;
  }
  return data;
}

/** The Test Beat button (kept under its historical startTestOscillator name for the HUD / keyboard wiring). */
export function startTestOscillator({ fftSize = PERCEPTUAL_FFT_SIZE } = {}) {
  const nextContext = new AudioContext({ latencyHint: "interactive" });
  const resumePromise = nextContext.resume();
  return enqueue(() => finishTestBeat(nextContext, resumePromise, { fftSize }));
}
export const startTestBeat = startTestOscillator;

async function finishTestBeat(nextContext, resumePromise, { fftSize }) {
  await stopCapture();
  const token = ++session;
  try {
    await resumePromise;
    if (token !== session) {
      if (nextContext.state !== "closed") await nextContext.close();
      return null;
    }
    if (nextContext.state === "closed") {
      nextContext = new AudioContext({ latencyHint: "interactive" });
      await nextContext.resume();
    } else if (nextContext.state === "suspended") {
      await nextContext.resume();
    }
    context = nextContext;
    const samples = renderTestBeat(context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    const player = remember(context.createBufferSource());
    player.buffer = buffer;
    player.loop = true;
    const master = remember(context.createGain());
    master.gain.value = 0.9;
    master.channelCount = 1;
    master.channelCountMode = "explicit";
    connectNode(player, master);
    player.start();
    source = master;
    attachAnalyser(context, master, fftSize, 1);
    currentMode = "oscillator";
    return {
      context,
      source,
      analyser,
      label: TEST_BEAT_LABEL,
      audioSettings: { testOscillator: true, testBeat: true, bpm: TEST_BEAT_BPM, loopMs: TEST_BEAT_LOOP_MS, pattern: TEST_BEAT_PATTERN_MS },
    };
  } catch (error) {
    if (token !== session) throw error;
    return failStart(null, nextContext, error);
  }
}

/**
 * ZUR-GH-013 "Load Audio Track (WAV/MP3/OGG)": AudioElement -> MediaElementAudioSourceNode -> AnalyserNode.
 * The element's own output is captured by the source node, so the track is silent unless Speaker Monitor is checked.
 */
export function startFileTrack({ file, fftSize = PERCEPTUAL_FFT_SIZE, speakerMonitor: monitor = speakerMonitor } = {}) {
  if (!file) return Promise.reject(new Error("Choose a WAV, MP3 or OGG file first."));
  const nextContext = new AudioContext({ latencyHint: "interactive" });
  const resumePromise = nextContext.resume();
  speakerMonitor = Boolean(monitor);
  return enqueue(() => finishFileTrack(nextContext, resumePromise, file, fftSize));
}

async function finishFileTrack(nextContext, resumePromise, file, fftSize) {
  await stopCapture();
  const token = ++session;
  try {
    await resumePromise;
    if (token !== session) {
      if (nextContext.state !== "closed") await nextContext.close();
      return null;
    }
    context = nextContext;
    trackUrl = URL.createObjectURL(file);
    trackName = file.name || "audio track";
    trackElement = new Audio();
    trackElement.preload = "auto";
    trackElement.loop = true;
    trackElement.src = trackUrl;
    source = remember(context.createMediaElementSource(trackElement));
    attachAnalyser(context, source, fftSize, 1);
    currentMode = "file-track";
    applySpeakerMonitor();
    let playing = true;
    try {
      await trackElement.play();
    } catch {
      playing = false; // autoplay refused: the Play button starts it
    }
    return { context, source, analyser, track: getTrackState(), playing, audioSettings: { fileTrack: true, name: trackName } };
  } catch (error) {
    if (token !== session) throw error;
    return failStart(null, nextContext, error);
  }
}

export async function playPauseTrack() {
  if (!trackElement) return getTrackState();
  if (context?.state === "suspended") await context.resume();
  if (trackElement.paused) {
    try {
      await trackElement.play();
    } catch {
      // Still paused.
    }
  } else {
    trackElement.pause();
  }
  return getTrackState();
}

/** Speaker Monitor checkbox: only a loaded file track is ever routed to the speakers. */
export function setSpeakerMonitor(enabled) {
  speakerMonitor = Boolean(enabled);
  applySpeakerMonitor();
  return getTrackState();
}

export function getTrackState() {
  return {
    loaded: Boolean(trackElement),
    name: trackName,
    playing: Boolean(trackElement && !trackElement.paused),
    currentTime: trackElement?.currentTime ?? 0,
    duration: Number.isFinite(trackElement?.duration) ? trackElement.duration : 0,
    speakerMonitor,
    monitorConnected,
  };
}

export async function setSuppressLocalAudioPlayback(enabled) {
  const track = capture?.getAudioTracks?.()[0];
  if (!track?.applyConstraints) return null;
  try {
    await track.applyConstraints({ suppressLocalAudioPlayback: Boolean(enabled) });
  } catch {
    // Chromium may only honor this constraint when the capture starts.
  }
  return track.getSettings?.() ?? null;
}

export function setFftSize(fftSize) {
  if (!analyser || !context) return false;
  if (![1024, 2048, 4096].includes(fftSize)) return false;
  analyser.fftSize = fftSize;
  if (analyserRight) analyserRight.fftSize = fftSize;
  allocateBuffers(analyser, analyserRight);
  return true;
}

export async function resumeContext() {
  if (context && context.state === "suspended") await context.resume();
  return context?.state ?? "closed";
}

export function readSnapshot() {
  if (!context || !analyser || !frequencyData || !waveformData) return null;
  analyser.getFloatFrequencyData(frequencyData);
  analyser.getFloatTimeDomainData(waveformData);
  if (analyserRight && frequencyRightData && waveformRightData) {
    analyserRight.getFloatFrequencyData(frequencyRightData);
    analyserRight.getFloatTimeDomainData(waveformRightData);
  }
  return {
    timestampSeconds: context.currentTime,
    sampleRate: context.sampleRate,
    fftSize: analyser.fftSize,
    frequencyDb: frequencyData,
    frequencyDbRight: frequencyRightData,
    waveform: waveformData,
    waveformRight: waveformRightData,
  };
}

export function getMicState() {
  return {
    micStage,
    label: MIC_STAGE_LABELS[micStage] || "",
    demoBeat: { ...demoBeat },
    attempts: micAttempts.map((entry) => entry.stage),
  };
}

export function getDiagnostics() {
  const audioTrack = capture?.getAudioTracks?.()[0] ?? null;
  const videoTracks = capture?.getVideoTracks?.() ?? [];
  return {
    mode: currentMode,
    contextState: context?.state ?? "closed",
    sampleRate: context?.sampleRate ?? null,
    fftSize: analyser?.fftSize ?? null,
    perceptualFftSize: perceptualAnalyser?.fftSize ?? PERCEPTUAL_FFT_SIZE,
    silent: destinationConnections === 0,
    destinationConnections,
    destinationRefusals,
    micStage,
    demoBeat: { ...demoBeat },
    track: getTrackState(),
    videoTrackLive: videoTracks.some((track) => track.readyState === "live"),
    audioSettings: audioTrack?.getSettings?.() ?? null,
    trackCount: capture?.getTracks?.().length ?? 0,
  };
}

export function getAnalyser() {
  return analyser;
}

export function getPerceptualAnalyser() {
  return perceptualAnalyser;
}

export function getChoreographer() {
  return choreographer;
}

export function getPerceptualState() {
  return choreographer.state;
}

export function getStereoByteWaveforms() {
  return choreographer.audioLevels;
}

export function getAudioTextureData() {
  return choreographer.audioTextureData;
}

/**
 * Steps `PerceptualAudioChoreographer` for the rendered frame (`dt` seconds) using the dedicated
 * `fftSize = 1024`, `smoothingTimeConstant = 0.0` analyser + stereo `ChannelSplitterNode(2)` L/R feeds.
 */
export function stepPerceptualAudio(dt = 1 / 60, { noiseGateThreshold = 0.015, forceSilent = false } = {}) {
  const active = Boolean(context && perceptualAnalyser && currentMode !== "idle" && !forceSilent);
  return choreographer.sampleAnalysers({
    analyser: active ? perceptualAnalyser : null,
    analyserL: active ? perceptualAnalyserL : null,
    analyserR: active ? perceptualAnalyserR : null,
    channelCount: perceptualChannelCount,
    sampleRate: context?.sampleRate ?? 48000,
    dt,
    noiseGateThreshold,
    forceSilent: !active,
    fallbackFrequencyDb: frequencyData,
    fallbackWaveform: waveformData,
    fallbackWaveformRight: waveformRightData,
  });
}

export function getCurrentMode() {
  return currentMode;
}
