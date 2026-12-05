'use strict';
// Frame level, noise floor, event finder and band vector.
const C = require('./config');
const { fft } = require('./fft');
const { sum } = require('./pymath');

let windowCache = null;
let binBandCache = null;

function hann(n = C.N) {
  return Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
}

// Frame level in dB. A full-scale sine reads 0 dB.
function levelDb(frame) {
  let total = 0.0;
  for (const x of frame) total += x * x;
  return (10 * Math.log(total / frame.length + 1e-12)) / C.LN10 + 3.01;
}

// Slow noise floor. It falls at once and rises 1 % of the gap per frame.
class NoiseFloor {
  constructor() {
    this.floor = null;
  }

  // Return true when the frame is loud. Update the floor on quiet frames.
  update(level) {
    if (this.floor === null) {
      this.floor = level;
      return false;
    }
    if (level >= this.floor + C.EVENT_DB) return true;
    if (level < this.floor) this.floor = level;
    else this.floor += C.FLOOR_RATE * (level - this.floor);
    return false;
  }
}

// EVT001: find runs of loud frames and bridge gaps of up to EVENT_GAP_FRAMES.
class EventFinder {
  constructor() {
    this.start = null;
    this.last = null;
  }

  // Return [first, last] frame numbers when an event ends, else null.
  update(idx, loud) {
    if (loud) {
      if (this.start === null) this.start = idx;
      this.last = idx;
      return null;
    }
    if (this.start !== null && idx - this.last > C.EVENT_GAP_FRAMES) return this.flush();
    return null;
  }

  // Close the open run. Return it only when it is long enough.
  flush() {
    let found = null;
    if (this.start !== null) {
      if (this.last - this.start + 1 >= C.EVENT_MIN_FRAMES) found = [this.start, this.last];
      this.start = null;
      this.last = null;
    }
    return found;
  }
}

function bandEdges() {
  const ratio = C.BAND_HI / C.BAND_LO;
  return Array.from({ length: C.BANDS + 1 }, (_, i) => C.BAND_LO * ratio ** (i / C.BANDS));
}

// For each FFT bin, the band number whose range holds the bin center, or -1.
function binBands() {
  if (!binBandCache) {
    const edges = bandEdges();
    binBandCache = Array.from({ length: C.N / 2 + 1 }, (_, k) => {
      const f = (k * C.SR) / C.N;
      for (let b = 0; b < C.BANDS; b++) if (edges[b] <= f && f < edges[b + 1]) return b;
      return -1;
    });
  }
  return binBandCache;
}

// 48-band log spectrum, mean removed, scaled to unit length.
function bandVector(power) {
  const sums = new Array(C.BANDS).fill(0.0);
  binBands().forEach((b, k) => {
    if (b >= 0) sums[b] += power[k];
  });
  let logs = sums.map((s) => Math.log(1e-9 + s) / C.LN10);
  const mean = sum(logs) / C.BANDS;
  logs = logs.map((v) => v - mean);
  const norm = Math.sqrt(sum(logs.map((v) => v * v)));
  return norm === 0 ? logs : logs.map((v) => v / norm);
}

// Power of bins 0..N/2 of the Hann-windowed frame, divided by the window energy.
function powerSpectrum(frame) {
  if (!windowCache) windowCache = hann();
  const w = windowCache;
  const re = new Float64Array(C.N);
  const im = new Float64Array(C.N);
  for (let i = 0; i < C.N; i++) re[i] = frame[i] * w[i];
  fft(re, im);
  const wss = sum(w.map((v) => v * v));
  const out = new Array(C.N / 2 + 1);
  for (let k = 0; k < out.length; k++) out[k] = (re[k] * re[k] + im[k] * im[k]) / wss;
  return out;
}

module.exports = { hann, levelDb, NoiseFloor, EventFinder, bandEdges, binBands, bandVector, powerSpectrum };
