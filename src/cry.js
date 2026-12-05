'use strict';
// Pitch (decimated autocorrelation) and cry rules CRY001 to CRY003.
const C = require('./config');

// RBJ low-pass biquad. State starts at zero.
function lowpass(x, fc = C.LOWPASS_HZ, fs = C.SR, q = 0.7071) {
  const w0 = (2 * Math.PI * fc) / fs;
  const alpha = Math.sin(w0) / (2 * q);
  const cw = Math.cos(w0);
  const a0 = 1 + alpha;
  const b0 = (1 - cw) / 2 / a0;
  const b1 = (1 - cw) / a0;
  const a1 = (-2 * cw) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0.0;
  let x2 = 0.0;
  let y1 = 0.0;
  let y2 = 0.0;
  const out = new Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

// Low-pass the frame, then keep every second sample.
function decimate(frame) {
  return lowpass(frame).filter((_, i) => i % 2 === 0);
}

// Normalized autocorrelation of x at one lag.
function nacf(x, lag) {
  const m = x.length - lag;
  let num = 0.0;
  let e0 = 0.0;
  let e1 = 0.0;
  for (let n = 0; n < m; n++) {
    const a = x[n];
    const b = x[n + lag];
    num += a * b;
    e0 += a * a;
    e1 += b * b;
  }
  if (e0 === 0 || e1 === 0) return 0.0;
  return num / Math.sqrt(e0 * e1);
}

// Return {best, f0}: best NACF and f0 in Hz for lags LAG_MIN..LAG_MAX at 8000 Hz.
function pitch(x) {
  const vals = [];
  for (let lag = C.LAG_MIN; lag <= C.LAG_MAX; lag++) vals.push(nacf(x, lag));
  let i = 0;
  for (let k = 1; k < vals.length; k++) if (vals[k] > vals[i]) i = k; // first maximum wins
  let lag = C.LAG_MIN + i;
  if (i > 0 && i < vals.length - 1) {
    const [y0, y1, y2] = [vals[i - 1], vals[i], vals[i + 1]];
    const den = y0 - 2 * y1 + y2;
    if (den !== 0) lag += (0.5 * (y0 - y2)) / den;
  }
  return { best: vals[i], f0: C.PITCH_SR / lag };
}

// CRY001 voiced frame.
function isVoiced(bestNacf, f0, loud) {
  return loud && bestNacf >= C.VOICED_NACF && f0 >= C.F0_LO && f0 <= C.F0_HI;
}

const frameTime = (idx) => idx * C.HOP_S;

// CRY002 segments and CRY003 alerts from a stream of voiced flags.
class CryDetector {
  constructor() {
    this.runStart = null;
    this.runLast = null;
    this.starts = []; // start frame of each past segment
    this.voiced = []; // frame number of each recent voiced frame
    this.alertEnd = null;
  }

  // Return a list of {kind, t, score}. Kinds: segment, cry.
  update(idx, voiced) {
    let out = [];
    if (voiced) {
      if (this.runStart !== null && idx - this.runLast > 2) out = out.concat(this.close());
      if (this.runStart === null) this.runStart = idx;
      this.runLast = idx;
      this.voiced.push(idx);
      while (this.voiced[0] <= idx - C.BOUT_WIN_FRAMES - 3) this.voiced.shift();
    } else if (this.runStart !== null && idx - this.runLast >= 2) {
      out = out.concat(this.close());
    }
    return out;
  }

  flush() {
    return this.runStart !== null ? this.close() : [];
  }

  close() {
    const start = this.runStart;
    const last = this.runLast;
    this.runStart = null;
    this.runLast = null;
    const n = last - start + 1;
    if (n < C.SEG_MIN_FRAMES || n > C.SEG_MAX_FRAMES) return [];
    const endS = frameTime(last) + C.FRAME_S;
    const out = [{ kind: 'segment', t: endS, score: 1.0 }];
    const floorIdx = last - C.BOUT_WIN_FRAMES;
    this.starts.push(start);
    this.starts = this.starts.filter((s) => s > floorIdx);
    this.voiced = this.voiced.filter((v) => v > floorIdx);
    const frac = this.voiced.length / C.BOUT_WIN_FRAMES;
    if (this.starts.length >= C.BOUT_N && frac >= C.VOICED_FRAC) {
      if (this.alertEnd === null || endS - this.alertEnd >= C.HOLD_CRY_S) {
        this.alertEnd = endS;
        out.push({ kind: 'cry', t: endS, score: frac });
      }
    }
    return out;
  }
}

module.exports = { lowpass, decimate, nacf, pitch, isVoiced, frameTime, CryDetector };
