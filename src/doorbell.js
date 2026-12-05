'use strict';
// Doorbell template, learn rules LRN001 and LRN002, match rule DBL001.
const C = require('./config');
const { sum, fixed } = require('./pymath');

function cosine(a, b) {
  let dot = 0.0;
  let na = 0.0;
  let nb = 0.0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0.0;
  return dot / Math.sqrt(na * nb);
}

class Template {
  constructor(name, bands, durMinS, durMaxS, n) {
    this.name = name;
    this.bands = bands;
    this.durMinS = durMinS;
    this.durMaxS = durMaxS;
    this.n = n;
  }

  // Keys and key order are the same as in the original template file.
  toObject() {
    return { name: this.name, bands: [...this.bands], dur_min_s: this.durMinS, dur_max_s: this.durMaxS, n: this.n };
  }

  // Throw TypeError or RangeError on bad input. The caller turns it into exit code 2.
  static fromObject(d) {
    if (d === null || typeof d !== 'object' || Array.isArray(d)) throw new TypeError('template is not an object');
    for (const key of ['name', 'bands', 'dur_min_s', 'dur_max_s', 'n']) {
      if (!(key in d)) throw new TypeError(`missing key '${key}'`);
    }
    if (!Array.isArray(d.bands)) throw new TypeError('bands is not a list');
    const bands = d.bands.map(toFloat);
    if (bands.length !== C.BANDS) throw new RangeError(`template needs ${C.BANDS} band values`);
    return new Template(String(d.name), bands, toFloat(d.dur_min_s), toFloat(d.dur_max_s), Math.trunc(toFloat(d.n)));
  }
}

function toFloat(v) {
  if (typeof v !== 'number' && typeof v !== 'string') throw new TypeError('not a number');
  const x = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  if (Number.isNaN(x)) throw new TypeError('not a number');
  return x;
}

// Build a template. Each recording is {vec, durS} for its largest event, or null when it has no event.
// Return {template, reason}. Exactly one of them is null.
function learn(recordings, name) {
  for (let i = 0; i < recordings.length; i++) {
    if (recordings[i] === null) return { template: null, reason: `LRN002: recording ${i + 1} has no event` };
  }
  for (let i = 0; i < recordings.length; i++) {
    for (let j = i + 1; j < recordings.length; j++) {
      const sim = cosine(recordings[i].vec, recordings[j].vec);
      if (sim < C.LEARN_SIM_MIN) {
        return {
          template: null,
          reason: `LRN002: recordings ${i + 1} and ${j + 1} disagree (similarity ${fixed(sim, 2)}, need ${fixed(C.LEARN_SIM_MIN, 2)})`,
        };
      }
    }
  }
  const total = new Array(C.BANDS).fill(0.0);
  for (const { vec } of recordings) for (let k = 0; k < C.BANDS; k++) total[k] += vec[k];
  const norm = Math.sqrt(sum(total.map((v) => v * v)));
  const bands = total.map((v) => v / norm);
  const durs = recordings.map((r) => r.durS);
  const template = new Template(name, bands, 0.8 * Math.min(...durs), 1.2 * Math.max(...durs), recordings.length);
  return { template, reason: null };
}

// DBL001 score. Return null when the duration is outside the template window.
function similarity(template, vec, durS) {
  if (durS < template.durMinS || durS > template.durMaxS) return null;
  return cosine(template.bands, vec);
}

// Match closed events to templates. Allow one doorbell per template every 5 s.
class DoorbellDetector {
  constructor(templates) {
    this.templates = [...templates];
    this.last = new Map();
  }

  // Return {name, score} for the best matching template, or null.
  match(startS, durS, vec) {
    let best = null;
    for (const t of this.templates) {
      const sim = similarity(t, vec, durS);
      if (sim === null || sim < C.SIM_MIN) continue;
      if (this.last.has(t.name) && startS - this.last.get(t.name) < C.HOLD_BELL_S) continue;
      if (best === null || sim > best.score) best = { name: t.name, score: sim };
    }
    if (best !== null) this.last.set(best.name, startS);
    return best;
  }
}

module.exports = { cosine, Template, learn, similarity, DoorbellDetector };
