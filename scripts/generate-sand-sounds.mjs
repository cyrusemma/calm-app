/**
 * Synthesises the sand-tray sound effects into assets/sounds/*.wav.
 *
 * Every sound is built from first principles (filtered noise, tiny resonant
 * "grain" impulses and bubble chirps), so there are no third-party samples to
 * license. Each sand has its own texture so they are easy to tell apart:
 *
 *   silk      airy, almost silent hiss
 *   desert    fine, dense whisper
 *   beach     medium crackle with little shell "tinks"
 *   rose      bright, glassy quartz clicks
 *   volcanic  deep, crunchy gravel
 *
 * Every file is normalised to the same quiet loudness (RMS), so the app can
 * keep volumes low and even. Loops are cross-faded at the seam so they repeat
 * without a click.
 *
 *   node scripts/generate-sand-sounds.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 32000;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');

// Deterministic PRNG so regenerating gives identical files.
let seed = 1234567;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const noise = () => rand() * 2 - 1;
const range = (a, b) => a + rand() * (b - a);

/** RBJ biquad filter. */
function biquad(type, freq, q) {
  const w = (2 * Math.PI * freq) / RATE;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lowpass') [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === 'highpass') [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else [b0, b1, b2] = [alpha, 0, -alpha]; // bandpass, 0 dB peak
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

const seconds = (s) => Math.floor(s * RATE);

/** Sparse random impulses (grain contacts) with heavy-tailed loudness. */
function impulses(n, perSecond, spread = 2.2) {
  const out = new Float32Array(n);
  const p = perSecond / RATE;
  for (let i = 0; i < n; i++) {
    if (rand() < p) out[i] = (rand() < 0.5 ? -1 : 1) * Math.pow(rand(), spread);
  }
  return out;
}

/** Clusters of clicks, like gravel grains knocking into each other. */
function clusters(n, perSecond, minClicks, maxClicks) {
  const out = new Float32Array(n);
  const p = perSecond / RATE;
  for (let i = 0; i < n; i++) {
    if (rand() >= p) continue;
    const count = Math.floor(range(minClicks, maxClicks + 1));
    const amp = Math.pow(rand(), 1.4);
    let at = i;
    for (let k = 0; k < count && at < n; k++) {
      out[at] += (rand() < 0.5 ? -1 : 1) * amp * range(0.4, 1);
      at += Math.floor(range(0.001, 0.007) * RATE);
    }
  }
  return out;
}

/** Short decaying sine pings: shell fragments or quartz grains ringing. */
function pings(n, perSecond, fLow, fHigh, tauLow, tauHigh, gain) {
  const out = new Float32Array(n);
  const count = Math.floor((n / RATE) * perSecond);
  for (let k = 0; k < count; k++) {
    const start = Math.floor(rand() * n);
    const f = range(fLow, fHigh);
    const tau = range(tauLow, tauHigh);
    const amp = gain * Math.pow(rand(), 1.5);
    for (let i = 0; i < tau * 6 * RATE && start + i < n; i++) {
      const t = i / RATE;
      out[start + i] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t / tau) * amp;
    }
  }
  return out;
}

/** Bubble chirps: sine bursts whose pitch rises as they decay, like real bubbles. */
function bubbles(n, perSecond, fLow, fHigh, tauLow, tauHigh) {
  const out = new Float32Array(n);
  const count = Math.floor((n / RATE) * perSecond);
  for (let k = 0; k < count; k++) {
    const start = Math.floor(rand() * n);
    const f0 = range(fLow, fHigh);
    const tau = range(tauLow, tauHigh);
    const amp = range(0.25, 1);
    let phase = 0;
    for (let i = 0; i < tau * 6 * RATE && start + i < n; i++) {
      const t = i / RATE;
      phase += (2 * Math.PI * f0 * (1 + t * 14)) / RATE;
      out[start + i] += Math.sin(phase) * Math.exp(-t / tau) * amp;
    }
  }
  return out;
}

/** Slowly wandering gain, so textures breathe instead of sounding static. */
function wander(n, speed, depth) {
  const out = new Float32Array(n);
  let v = 0.5, target = 0.5;
  for (let i = 0; i < n; i++) {
    if (i % Math.floor(RATE * speed) === 0) target = rand();
    v += (target - v) * (8 / (RATE * speed));
    out[i] = 1 - depth + depth * v;
  }
  return out;
}

function run(signal, ...filters) {
  const out = new Float32Array(signal.length);
  for (let i = 0; i < signal.length; i++) {
    let s = signal[i];
    for (const f of filters) s = f(s);
    out[i] = s;
  }
  return out;
}

function mix(...parts) {
  const out = new Float32Array(parts[0][0].length);
  for (const [sig, gain] of parts) for (let i = 0; i < out.length; i++) out[i] += sig[i] * gain;
  return out;
}

const times = (sig, env) => sig.map((s, i) => s * env[i]);
const whiteNoise = (n) => Float32Array.from({ length: n }, noise);

/** Scale a signal so its peak is 1 (used before mixing parts at known ratios). */
function unit(sig) {
  let max = 1e-9;
  for (const s of sig) max = Math.max(max, Math.abs(s));
  return sig.map((s) => s / max);
}

/** Cross-fade the tail onto the head so the loop is seamless. */
function makeLoop(sig, fadeSeconds = 0.4) {
  const fade = seconds(fadeSeconds);
  const len = sig.length - fade;
  const out = sig.slice(0, len);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = sig[i] * Math.sqrt(t) + sig[len + i] * Math.sqrt(1 - t);
  }
  return out;
}

/**
 * Normalise to a target loudness (RMS) so every sound sits at the same quiet
 * level, with a soft limiter so occasional peaks never clip.
 */
function level(sig, rmsTarget, peakLimit = 0.9) {
  let sum = 0;
  for (const s of sig) sum += s * s;
  const rms = Math.sqrt(sum / sig.length) || 1e-9;
  const g = rmsTarget / rms;
  return sig.map((s) => peakLimit * Math.tanh((s * g) / peakLimit));
}

function writeWav(name, sig) {
  const data = Buffer.alloc(sig.length * 2);
  sig.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(join(OUT, `${name}.wav`), Buffer.concat([header, data]));
  console.log(`${name}.wav  ${(sig.length / RATE).toFixed(2)}s`);
}

/** Loops are generated 2.6 s long and lose 0.4 s to the seam cross-fade. */
const LOOP = seconds(2.6);
const LOOP_RMS = 0.11;

mkdirSync(OUT, { recursive: true });

// --- Friction textures, one per sand --------------------------------------

// Silk: airy, almost silent. Mostly soft hiss with a haze of microscopic grains.
{
  const hiss = run(whiteNoise(LOOP), biquad('highpass', 2400, 0.7), biquad('lowpass', 6500, 0.7));
  const haze = run(impulses(LOOP, 6000, 3), biquad('bandpass', 6000, 0.8));
  const sig = times(mix([unit(hiss), 1], [unit(haze), 0.35]), wander(LOOP, 0.25, 0.45));
  writeWav('sand-silk', level(makeLoop(sig), LOOP_RMS * 0.8));
}

// Desert: a fine, dense whisper of tiny grains.
{
  const fine = run(impulses(LOOP, 2600, 2.5), biquad('bandpass', 5200, 1.4));
  const finer = run(impulses(LOOP, 1500, 2.5), biquad('bandpass', 8000, 1.4));
  const bed = run(whiteNoise(LOOP), biquad('highpass', 3000, 0.7), biquad('lowpass', 8000, 0.7));
  const sig = times(mix([unit(fine), 1], [unit(finer), 0.5], [unit(bed), 0.3]), wander(LOOP, 0.18, 0.35));
  writeWav('sand-desert', level(makeLoop(sig), LOOP_RMS));
}

// Beach: medium crackle, a little damp, with shell fragments tinkling.
{
  const crackle = run(impulses(LOOP, 900, 2.1), biquad('bandpass', 3300, 1.8), biquad('lowpass', 8500, 0.7));
  const body = run(whiteNoise(LOOP), biquad('bandpass', 700, 0.8));
  const shells = pings(LOOP, 14, 3500, 6500, 0.006, 0.018, 1);
  const sig = times(mix([unit(crackle), 1], [unit(body), 0.12], [unit(shells), 0.35]), wander(LOOP, 0.2, 0.35));
  writeWav('sand-beach', level(makeLoop(sig), LOOP_RMS));
}

// Rose quartz: bright, glassy clicks that ring briefly.
{
  const clicks = run(impulses(LOOP, 550, 1.9), biquad('bandpass', 4300, 3.2));
  const glass = pings(LOOP, 34, 5200, 9200, 0.004, 0.011, 1);
  const air = run(whiteNoise(LOOP), biquad('highpass', 4000, 0.7));
  const sig = times(mix([unit(clicks), 1], [unit(glass), 0.55], [unit(air), 0.06]), wander(LOOP, 0.2, 0.35));
  writeWav('sand-rose', level(makeLoop(sig), LOOP_RMS * 0.9));
}

// Volcanic: deep, crunchy gravel; grains knock together in little clusters.
{
  const gravel = clusters(LOOP, 85, 3, 7);
  const crunch = mix(
    [run(gravel, biquad('bandpass', 1500, 2.2)), 1],
    [run(gravel, biquad('bandpass', 2600, 2)), 0.6],
  );
  const rumble = run(whiteNoise(LOOP), biquad('bandpass', 280, 0.7));
  const sig = times(mix([unit(crunch), 1], [unit(rumble), 0.08]), wander(LOOP, 0.22, 0.4));
  writeWav('sand-volcanic', level(makeLoop(sig), LOOP_RMS * 1.05));
}

// Wet sand: muffled squelch with little suction pops.
{
  const squelch = run(impulses(LOOP, 450, 1.6), biquad('bandpass', 520, 2.2));
  const mud = run(whiteNoise(LOOP), biquad('lowpass', 800, 0.7));
  const pops = bubbles(LOOP, 5, 160, 320, 0.02, 0.04);
  const sig = times(mix([unit(squelch), 1], [unit(mud), 0.1], [unit(pops), 0.4]), wander(LOOP, 0.12, 0.55));
  writeWav('sand-wet', level(makeLoop(sig), LOOP_RMS * 0.9));
}

// --- Pouring --------------------------------------------------------------

// A stream of poured sand: dense, steady, fluttering, soft at the top end.
{
  const stream = run(impulses(LOOP, 9000, 2.4), biquad('bandpass', 4600, 0.9), biquad('lowpass', 6500, 0.7));
  const rush = run(whiteNoise(LOOP), biquad('highpass', 1600, 0.7), biquad('lowpass', 5500, 0.7));
  const sig = times(mix([unit(stream), 1], [unit(rush), 0.25]), wander(LOOP, 0.07, 0.4));
  writeWav('sand-pour', level(makeLoop(sig), LOOP_RMS));
}

// A thin trickle of water: light bubbles over a soft wash.
{
  const n = seconds(3.2);
  const bub = bubbles(n, 34, 420, 1500, 0.012, 0.035);
  const wash = run(whiteNoise(n), biquad('bandpass', 1500, 0.6));
  const sig = times(mix([unit(bub), 1], [unit(wash), 0.18]), wander(n, 0.1, 0.5));
  writeWav('water-trickle', level(makeLoop(sig, 0.5), LOOP_RMS));
}

// A heavy pour of water: a full, low gush with lots of deeper bubbles.
{
  const n = seconds(3.2);
  const bub = bubbles(n, 95, 220, 900, 0.015, 0.05);
  const gush = run(whiteNoise(n), biquad('bandpass', 850, 0.5));
  const low = run(whiteNoise(n), biquad('lowpass', 260, 0.7));
  const sig = times(mix([unit(bub), 0.8], [unit(gush), 0.6], [unit(low), 0.25]), wander(n, 0.08, 0.35));
  writeWav('water-pour', level(makeLoop(sig, 0.5), LOOP_RMS * 1.1));
}

// --- One-shots ------------------------------------------------------------

// Something landing in sand: soft thump, then grains settling.
{
  const n = seconds(0.55);
  const sig = new Float32Array(n);
  const lp = biquad('lowpass', 1400, 0.7);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * (95 - 40 * Math.min(1, t * 10))) / RATE;
    sig[i] = Math.sin(phase) * Math.exp(-t / 0.05) * 0.9 + lp(noise()) * Math.exp(-t / 0.03) * 1.2;
  }
  const settle = run(impulses(n, 900, 2), biquad('bandpass', 4000, 1.5));
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    sig[i] += settle[i] * Math.exp(-t / 0.12) * Math.min(1, t * 40) * 0.5;
  }
  writeWav('thud', level(sig, 0.16));
}

// A stone dropping into water: a "bloop", a splash, then droplets falling back.
{
  const n = seconds(0.9);
  const sig = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * (280 + 900 * Math.min(1, t / 0.07))) / RATE;
    sig[i] = Math.sin(phase) * Math.exp(-t / 0.045);
  }
  const splash = run(whiteNoise(n), biquad('highpass', 1800, 0.7), biquad('lowpass', 7000, 0.7));
  const drops = bubbles(n, 22, 900, 2600, 0.006, 0.02);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    sig[i] += splash[i] * Math.exp(-t / 0.07) * 0.5 + drops[i] * 0.4 * Math.min(1, t / 0.08) * Math.exp(-t / 0.3);
  }
  writeWav('plop', level(sig, 0.14));
}

// A bucket or hand scooping into sand: a short, crunchy swish.
{
  const n = seconds(0.45);
  const grit = run(impulses(n, 3000, 2), biquad('bandpass', 3000, 1.2));
  const swish = run(whiteNoise(n), biquad('bandpass', 1800, 0.6));
  const sig = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / 0.04) * Math.exp(-t / 0.14);
    sig[i] = (grit[i] * 1.2 + swish[i] * 0.5) * env;
  }
  writeWav('scoop', level(sig, 0.13));
}
