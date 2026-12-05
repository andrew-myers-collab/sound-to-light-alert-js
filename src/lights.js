'use strict';
// Light patterns (LGT001). Times are in seconds.

const BELL_FLASHES = 3;
const BELL_ON_S = 0.3;
const BELL_PERIOD_S = 1.0; // 0.3 s on, 0.7 s off
const CRY_ON_S = 0.1;
const CRY_PERIOD_S = 0.5; // 0.1 s on, 0.4 s off
const CRY_HOLD_S = 30.0;

// White light: list of [on, off] times.
function doorbellPattern(t0) {
  return Array.from({ length: BELL_FLASHES }, (_, i) => [t0 + i * BELL_PERIOD_S, t0 + i * BELL_PERIOD_S + BELL_ON_S]);
}

// Amber light: flashes from t0 until t0 + holdS.
function cryPattern(t0, holdS = CRY_HOLD_S) {
  const out = [];
  for (let i = 0; i * CRY_PERIOD_S < holdS; i++) {
    const on = t0 + i * CRY_PERIOD_S;
    out.push([on, on + CRY_ON_S]);
  }
  return out;
}

// Python modulo: the result has the sign of the divisor.
const mod = (a, b) => ((a % b) + b) % b;

// Tell which light is on at time t. Call doorbell() and cry() when events occur.
class Lights {
  constructor() {
    this.bellFrom = null;
    this.cryFrom = null;
    this.cryUntil = -1.0;
  }

  doorbell(t) {
    this.bellFrom = t;
  }

  // Start amber flashes, or extend them to 30 s after t.
  cry(t) {
    if (t >= this.cryUntil) this.cryFrom = t;
    this.cryUntil = t + CRY_HOLD_S;
  }

  cryActive(t) {
    return this.cryFrom !== null && t < this.cryUntil;
  }

  // Return [whiteOn, amberOn].
  state(t) {
    let white = false;
    if (this.bellFrom !== null) {
      const d = t - this.bellFrom;
      white = d >= 0 && d < BELL_FLASHES * BELL_PERIOD_S && mod(d, BELL_PERIOD_S) < BELL_ON_S;
    }
    let amber = false;
    if (this.cryActive(t)) {
      const d = t - this.cryFrom;
      amber = d >= 0 && mod(d, CRY_PERIOD_S) < CRY_ON_S;
    }
    return [white, amber];
  }
}

module.exports = { doorbellPattern, cryPattern, Lights };
