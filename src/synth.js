'use strict';
// Synthetic test sounds. All data is made up. No real recordings are used.
//
// Level convention: a level in dBFS is the peak level of the fundamental, so a full-scale
// sine is 0 dBFS (the same scale as features.levelDb). Noise levels use the same scale.
const fs = require('node:fs');
const path = require('node:path');
const C = require('./config');
const { PyRandom } = require('./pyrandom');
const { sum } = require('./pymath');
const wavio = require('./wavio');

const NOISE_DB = -60.0;
const SOUND_DB = -20.0;
const NOISY_DB = -55.0; // noise level of bell_noisy.wav; see README "Limits"
const TWO_PI = 2 * Math.PI;

// The first three files are learn input.
const LEARN_FILES = ['learn_1.wav', 'learn_2.wav', 'learn_3.wav'];
const TEST_FILES = [
  'bell.wav', 'bell_noisy.wav', 'bell_twice.wav', 'other_chime.wav', 'cry.wav', 'cry_quiet.wav',
  'cry_short.wav', 'speech_like.wav', 'music_like.wav', 'phone_ring.wav', 'bell_and_cry.wav',
];

const amp = (db) => 10 ** (db / 20.0);

function noise(rng, n, db) {
  const sigma = amp(db) / Math.sqrt(2);
  return Array.from({ length: n }, () => rng.gauss(0.0, sigma));
}

// Ding-dong or chime: two decaying notes 0.6 s apart, 2nd harmonic at -10 dB.
function twoNotes(freqs, db, scale) {
  const a = amp(db);
  const h2 = amp(-10);
  const n = Math.trunc(2.5 * C.SR);
  const out = new Array(Math.trunc(3.1 * C.SR)).fill(0.0);
  freqs.forEach((f, k) => {
    const off = Math.trunc(0.6 * k * C.SR);
    const w = (TWO_PI * f * scale) / C.SR;
    for (let i = 0; i < n; i++) {
      const t = i / C.SR;
      const env = Math.exp(-t / 0.4) * Math.min(1.0, t / 0.005);
      out[off + i] += a * env * (Math.sin(w * i) + h2 * Math.sin(2 * w * i));
    }
  });
  return out;
}

// One cry bout: f0 400 -> 550 -> 420 Hz over 1.0 s, 10 harmonics 6 dB apart, 2 % jitter.
function cryBout(rng, db) {
  const a = amp(db);
  const n = C.SR;
  const out = [];
  let phase = 0.0;
  let jit = 1.0;
  const ramp = Math.trunc(0.02 * C.SR);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const f0 = t < 0.5 ? 400 + 300 * t : 550 - 260 * (t - 0.5);
    phase += (TWO_PI * f0 * jit) / C.SR;
    if (phase >= TWO_PI) {
      phase -= TWO_PI;
      jit = 1.0 + rng.uniform(-0.02, 0.02);
    }
    const harmonics = [];
    for (let k = 0; k < 10; k++) harmonics.push(0.5 ** k * Math.sin((k + 1) * phase));
    const env = Math.min(1.0, i / ramp, (n - 1 - i) / ramp);
    out.push(a * env * sum(harmonics));
  }
  return out;
}

function cryParts(rng, db, bouts, start) {
  return Array.from({ length: bouts }, (_, b) => [start + 1.4 * b, cryBout(rng, db)]);
}

// A voiced syllable with 1/k harmonics and a small pitch glide.
function voiced(rng, f0, dur, db, harmonics) {
  const a = amp(db);
  const n = Math.trunc(dur * C.SR);
  const glide = rng.uniform(-0.1, 0.1);
  let phase = 0.0;
  const out = [];
  const ramp = Math.trunc(0.01 * C.SR);
  for (let i = 0; i < n; i++) {
    phase += (TWO_PI * f0 * (1 + (glide * i) / n)) / C.SR;
    const terms = [];
    for (let k = 0; k < harmonics; k++) terms.push(Math.sin((k + 1) * phase) / (k + 1));
    out.push(a * Math.min(1.0, i / ramp, (n - 1 - i) / ramp) * sum(terms));
  }
  return out;
}

function speechLike(rng, seconds) {
  const parts = [];
  let t = 1.0;
  while (t < seconds - 1.0) {
    const dur = rng.uniform(0.15, 0.3);
    parts.push([t, voiced(rng, rng.uniform(120, 220), dur, SOUND_DB, 25)]);
    t += dur;
    const burst = rng.uniform(0.04, 0.1);
    parts.push([t, noise(rng, Math.trunc(burst * C.SR), -30.0)]);
    t += burst + rng.uniform(0.0, 0.15);
  }
  return parts;
}

function musicLike() {
  const parts = [];
  let t = 1.0;
  const notes = [[262, 2.5], [330, 3.0], [392, 4.0], [523, 2.2], [440, 3.5]];
  for (const [f, dur] of notes) {
    const a = amp(SOUND_DB);
    const n = Math.trunc(dur * C.SR);
    const ramp = Math.trunc(0.03 * C.SR);
    const w = (TWO_PI * f) / C.SR;
    const note = [];
    for (let i = 0; i < n; i++) {
      note.push(a * Math.min(1.0, i / ramp, (n - 1 - i) / ramp) * (Math.sin(w * i) + 0.5 * Math.sin(2 * w * i) + 0.25 * Math.sin(3 * w * i)));
    }
    parts.push([t, note]);
    t += dur;
  }
  return parts;
}

function phoneRing() {
  const a = amp(SOUND_DB);
  const n = 2 * C.SR;
  const ramp = Math.trunc(0.01 * C.SR);
  const ring = [];
  for (let i = 0; i < n; i++) {
    ring.push(a * Math.min(1.0, i / ramp, (n - 1 - i) / ramp) * (Math.sin((TWO_PI * 440 * i) / C.SR) + Math.sin((TWO_PI * 480 * i) / C.SR)));
  }
  return [0, 1, 2].map((k) => [1.0 + 6.0 * k, ring]);
}

// Add the parts to a noise bed of the given length.
function mix(rng, seconds, parts, noiseDb = NOISE_DB) {
  const n = Math.trunc(seconds * C.SR);
  const x = noise(rng, n, noiseDb);
  for (const [start, s] of parts) {
    const i0 = Math.trunc(start * C.SR);
    for (let i = 0; i < s.length && i0 + i < n; i++) x[i0 + i] += s[i];
  }
  return x;
}

// Return the samples of one named file.
function build(name, rng) {
  const scale = 1.0 + rng.uniform(-0.01, 0.01);
  const bell = () => twoNotes([659, 523], SOUND_DB, scale);
  if (LEARN_FILES.includes(name)) return mix(rng, 5.0, [[1.0, bell()]]);
  switch (name) {
    case 'bell.wav': return mix(rng, 8.0, [[3.0, bell()]]);
    case 'bell_noisy.wav': return mix(rng, 8.0, [[3.0, bell()]], NOISY_DB);
    case 'bell_twice.wav': return mix(rng, 9.0, [[2.0, bell()], [5.0, bell()]]);
    case 'other_chime.wav': return mix(rng, 8.0, [[3.0, twoNotes([1046, 880], SOUND_DB, 1.0)]]);
    case 'cry.wav': return mix(rng, 13.0, cryParts(rng, SOUND_DB, 8, 1.0));
    case 'cry_quiet.wav': return mix(rng, 13.0, cryParts(rng, -45.0, 8, 1.0));
    case 'cry_short.wav': return mix(rng, 6.0, cryParts(rng, SOUND_DB, 2, 1.0));
    case 'speech_like.wav': return mix(rng, 12.0, speechLike(rng, 12.0));
    case 'music_like.wav': return mix(rng, 17.0, musicLike());
    case 'phone_ring.wav': return mix(rng, 16.0, phoneRing());
    case 'bell_and_cry.wav': return mix(rng, 13.0, cryParts(rng, SOUND_DB, 5, 1.0).concat([[9.0, bell()]]));
    default: throw new RangeError(`unknown file ${name}`);
  }
}

// Write all WAV files into folder. The same seed gives the same files.
function generate(folder, seed = 1) {
  fs.mkdirSync(folder, { recursive: true });
  return LEARN_FILES.concat(TEST_FILES).map((name, i) => {
    const file = path.join(folder, name);
    wavio.write(file, build(name, new PyRandom(seed * 1000 + i)));
    return file;
  });
}

module.exports = { NOISE_DB, SOUND_DB, LEARN_FILES, TEST_FILES, noise, build, generate };
