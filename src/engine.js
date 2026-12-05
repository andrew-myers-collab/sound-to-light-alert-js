'use strict';
// Stream engine used by the CLI. It joins the front end, the doorbell detector and the cry detector.
const C = require('./config');
const cry = require('./cry');
const doorbell = require('./doorbell');
const features = require('./features');

const zeros = () => new Array(C.N / 2 + 1).fill(0.0);

// Feed it one hop (256 samples, floats in -1..1) at a time.
// Each call returns a list of events {kind, name, t_s, score}.
// Kinds: doorbell, cry, segment (cry segment) and sound (closed event; has dur_s and vec).
class Listener {
  constructor(templates = []) {
    this.bell = new doorbell.DoorbellDetector(templates);
    this.cry = new cry.CryDetector();
    this.floor = new features.NoiseFloor();
    this.finder = new features.EventFinder();
    this.prev = null;
    this.idx = -1;
    this.acc = zeros();
    this.count = 0;
  }

  feed(hop) {
    const prev = this.prev;
    this.prev = Array.from(hop);
    if (prev === null) return [];
    this.idx += 1;
    return this.frame(prev.concat(this.prev));
  }

  // Close open runs at the end of a recording.
  finish() {
    const openRun = this.finder.start !== null;
    const out = this.ended(openRun, this.finder.flush());
    for (const c of this.cry.flush()) out.push(this.cryEvent(c));
    return out;
  }

  frame(frame) {
    const loud = this.floor.update(features.levelDb(frame));
    let voiced = false;
    if (loud) {
      const p = features.powerSpectrum(frame);
      for (let k = 0; k < p.length; k++) this.acc[k] += p[k];
      this.count += 1;
      const { best, f0 } = cry.pitch(cry.decimate(frame));
      voiced = cry.isVoiced(best, f0, true);
    }
    const openRun = this.finder.start !== null;
    const out = this.ended(openRun, this.finder.update(this.idx, loud));
    for (const c of this.cry.update(this.idx, voiced)) out.push(this.cryEvent(c));
    return out;
  }

  // Run after the event finder. Reset the spectrum sum when a run ended without an event.
  ended(openRun, ev) {
    if (ev) return this.closed(ev);
    if (openRun && this.finder.start === null) this.resetSum();
    return [];
  }

  resetSum() {
    this.acc = zeros();
    this.count = 0;
  }

  // Handle a finished event: report it and test it as a doorbell.
  closed([first, last]) {
    const startS = cry.frameTime(first);
    const durS = (last - first + 1) * C.HOP_S;
    const vec = features.bandVector(this.acc.map((v) => v / this.count));
    this.resetSum();
    const out = [{ kind: 'sound', name: '', t_s: startS, score: 0.0, dur_s: durS, vec }];
    const hit = this.bell.match(startS, durS, vec);
    if (hit) out.push({ kind: 'doorbell', name: hit.name, t_s: startS, score: hit.score });
    return out;
  }

  cryEvent({ kind, t, score }) {
    return { kind, name: kind === 'cry' ? 'cry' : '', t_s: t, score };
  }
}

module.exports = { Listener };
