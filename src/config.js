'use strict';
// Shared constants. The values are the same as in the Python original.

const SR = 16000; // sample rate in Hz
const N = 512; // frame length in samples (32 ms)
const HOP = 256; // hop in samples (16 ms)
const HOP_S = HOP / SR;
const FRAME_S = N / SR;
const LN10 = Math.log(10.0);

// Round a duration to whole frames. The 1e-9 guard stops float noise.
const ceilFrames = (seconds) => Math.ceil(seconds / HOP_S - 1e-9);
const floorFrames = (seconds) => Math.floor(seconds / HOP_S + 1e-9);

const EVENT_MIN_S = 0.1;
const EVENT_GAP_S = 0.15;
const SEG_MIN_S = 0.3;
const SEG_MAX_S = 2.0;
const BOUT_WIN_S = 6.0;

module.exports = Object.freeze({
  SR,
  N,
  HOP,
  FRAME_S,
  HOP_S,
  LN10,
  BANDS: 48, // log-spaced bands for the doorbell spectrum
  BAND_LO: 200.0,
  BAND_HI: 6000.0,
  EVENT_DB: 15, // level above the noise floor that counts as sound
  SIM_MIN: 0.85, // minimum doorbell similarity
  LEARN_SIM_MIN: 0.8, // recordings must agree at least this much
  VOICED_NACF: 0.6,
  F0_LO: 250,
  F0_HI: 700,
  SEG_MIN_S,
  SEG_MAX_S,
  BOUT_N: 3,
  BOUT_WIN_S,
  VOICED_FRAC: 0.4,
  EVENT_MIN_S,
  EVENT_GAP_S,
  HOLD_BELL_S: 5.0,
  HOLD_CRY_S: 30.0,
  FLOOR_RATE: 0.01,
  PITCH_SR: 8000, // rate after decimation by 2
  LOWPASS_HZ: 3500,
  LAG_MIN: 11,
  LAG_MAX: 32,
  // Durations in frames. A run of n frames lasts n * HOP_S seconds.
  EVENT_MIN_FRAMES: ceilFrames(EVENT_MIN_S),
  EVENT_GAP_FRAMES: floorFrames(EVENT_GAP_S),
  SEG_MIN_FRAMES: ceilFrames(SEG_MIN_S),
  SEG_MAX_FRAMES: floorFrames(SEG_MAX_S),
  BOUT_WIN_FRAMES: floorFrames(BOUT_WIN_S),
});
