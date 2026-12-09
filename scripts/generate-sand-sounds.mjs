/**
 * Synthesises the sand-tray sound effects into assets/sounds/*.wav.
 *
 * Every sound is built from first principles (filtered noise and tiny
 * resonant "grain" impulses), so there are no third-party samples to license.
 * Loops are cross-faded at the seam so they repeat without a click.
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

/** Sparse random impulses (grain contacts) with heavy-tailed loudness. */
function impulses(n, perSecond, spread = 2.2) {
  const out = new Float32Array(n);
  const p = perSecond / RATE;
  for (let i = 0; i < n; i++) {
    if (rand() < p) out[i] = (rand() < 0.5 ? -1 : 1) * Math.pow(rand(), spread);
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

const mix = (...parts) => {
  const out = new Float32Array(parts[0][0].length);
  for (const [sig, gain] of parts) for (let i = 0; i < out.length; i++) out[i] += sig[i] * gain;
  return out;
};

const whiteNoise = (n) => Float32Array.from({ length: n }, noise);

/** Cross-fade the tail onto the head so the loop is seamless. */
function makeLoop(sig, fadeSeconds) {
  const fade = Math.floor(fadeSeconds * RATE);
  const len = sig.length - fade;
  const out = sig.slice(0, len);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = sig[i] * Math.sqrt(t) + sig[len + i] * Math.sqrt(1 - t);
  }
  return out;
}

function normalize(sig, peak) {
  let max = 0;
  for (const s of sig) max = Math.max(max, Math.abs(s));
  return sig.map((s) => (s / max) * peak);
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

/** A grainy friction loop: many tiny resonant clicks over a hiss bed. */
function grainLoop({ rate, center, q, bed, bedCut, low = 0, spread }) {
  const n = Math.floor(2.6 * RATE);
  const clicks = run(impulses(n, rate, spread), biquad('bandpass', center, q));
  const clicks2 = run(impulses(n, rate * 0.6, spread), biquad('bandpass', center * 1.6, q));
  const hiss = run(whiteNoise(n), biquad('highpass', bedCut, 0.7), biquad('lowpass', 9000, 0.7));
  const body = run(whiteNoise(n), biquad('bandpass', 700, 0.8));
  const w = wander(n, 0.18, 0.35);
  const sig = mix([clicks, 1], [clicks2, 0.6], [hiss, bed], [body, low]).map((s, i) => s * w[i]);
  return normalize(makeLoop(sig, 0.4), 0.8);
}

mkdirSync(OUT, { recursive: true });

// Fine, silky sand: a soft, dense hiss.
writeWav('sand-fine', grainLoop({ rate: 3200, center: 6200, q: 1.4, bed: 0.08, bedCut: 3000, spread: 2.6 }));
// Medium beach sand: a mixture of hiss and audible grains.
writeWav('sand-medium', grainLoop({ rate: 1200, center: 3800, q: 1.8, bed: 0.04, bedCut: 2200, low: 0.02, spread: 2.2 }));
// Coarse grains: sparse, crunchy and lower.
writeWav('sand-coarse', grainLoop({ rate: 380, center: 2200, q: 2.4, bed: 0.015, bedCut: 1500, low: 0.04, spread: 1.7 }));

// Wet sand: muffled, low squelch.
{
  const n = Math.floor(2.6 * RATE);
  const squelch = run(impulses(n, 500, 1.6), biquad('bandpass', 520, 2.2));
  const mud = run(whiteNoise(n), biquad('lowpass', 900, 0.7));
  const w = wander(n, 0.12, 0.6);
  writeWav('sand-wet', normalize(makeLoop(mix([squelch, 1], [mud, 0.05]).map((s, i) => s * w[i]), 0.4), 0.75));
}

// A stream of poured sand: dense, steady, fluttering.
{
  const n = Math.floor(2.6 * RATE);
  const stream = run(impulses(n, 9000, 2.4), biquad('bandpass', 5200, 0.9));
  const rush = run(whiteNoise(n), biquad('highpass', 1800, 0.7), biquad('lowpass', 7000, 0.7));
  const w = wander(n, 0.07, 0.4);
  writeWav('sand-pour', normalize(makeLoop(mix([stream, 1], [rush, 0.12]).map((s, i) => s * w[i]), 0.4), 0.75));
}

// Trickling water: little bubble chirps over a soft wash.
{
  const n = Math.floor(3.2 * RATE);
  const sig = new Float32Array(n);
  for (let k = 0; k < 3.2 * 34; k++) {
    const start = Math.floor(rand() * n);
    const f0 = 380 + rand() * 1100;
    const tau = 0.012 + rand() * 0.04;
    const amp = 0.25 + rand() * 0.75;
    let phase = 0;
    for (let i = 0; i < tau * 6 * RATE && start + i < n; i++) {
      const t = i / RATE;
      phase += (2 * Math.PI * f0 * (1 + t * 14)) / RATE; // rising pitch, like a real bubble
      sig[start + i] += Math.sin(phase) * Math.exp(-t / tau) * amp;
    }
  }
  const wash = run(whiteNoise(n), biquad('bandpass', 1400, 0.6));
  const w = wander(n, 0.1, 0.5);
  writeWav('water', normalize(makeLoop(mix([sig, 1], [wash, 0.18]).map((s, i) => s * w[i]), 0.5), 0.7));
}

// Something landing in sand: soft thump, then grains settling.
{
  const n = Math.floor(0.55 * RATE);
  const sig = new Float32Array(n);
  const lp = biquad('lowpass', 1600, 0.7);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * (95 - 40 * Math.min(1, t * 10))) / RATE;
    sig[i] = Math.sin(phase) * Math.exp(-t / 0.05) * 0.9 + lp(noise()) * Math.exp(-t / 0.03) * 1.4;
  }
  const settle = run(impulses(n, 900, 2), biquad('bandpass', 4200, 1.5));
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    sig[i] += settle[i] * Math.exp(-t / 0.12) * Math.min(1, t * 40) * 0.5;
  }
  writeWav('thud', normalize(sig, 0.85));
}
