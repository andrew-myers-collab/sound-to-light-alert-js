'use strict';
// Rule tests: EVT001, DBL001, LRN001, LRN002, CRY001 to CRY003, LGT001.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/config');
const cry = require('../src/cry');
const doorbell = require('../src/doorbell');
const features = require('../src/features');
const { fft } = require('../src/fft');
const lights = require('../src/lights');
const cli = require('../src/cli');
const synth = require('../src/synth');
const wavio = require('../src/wavio');
const { PyRandom } = require('../src/pyrandom');
const { sum, round, fixed } = require('../src/pymath');
const h = require('./helpers');

const near = (a, b, d, msg) => assert.ok(Math.abs(a - b) <= d, `${msg || ''} ${a} vs ${b}`);
const sine = (f, n = 256, fs_ = C.PITCH_SR) => Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * f * i) / fs_));
const unit = (i) => Object.assign(new Array(C.BANDS).fill(0.0), { [i]: 1.0 });

// ---- features: level, floor, EVT001, bands, FFT ----

test('config: frame counts of the durations', () => {
  assert.deepEqual(
    [C.EVENT_MIN_FRAMES, C.EVENT_GAP_FRAMES, C.SEG_MIN_FRAMES, C.SEG_MAX_FRAMES, C.BOUT_WIN_FRAMES],
    [7, 9, 19, 125, 375],
  );
});

test('FFT equals a direct DFT', () => {
  const rng = new PyRandom(3);
  for (const n of [8, 64]) {
    const x = Array.from({ length: n }, () => rng.uniform(-1, 1));
    const re = Float64Array.from(x);
    const im = new Float64Array(n);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let dr = 0;
      let di = 0;
      for (let t = 0; t < n; t++) {
        dr += x[t] * Math.cos((2 * Math.PI * k * t) / n);
        di -= x[t] * Math.sin((2 * Math.PI * k * t) / n);
      }
      near(re[k], dr, 1e-9, `re ${k}`);
      near(im[k], di, 1e-9, `im ${k}`);
    }
  }
});

test('band edges are log spaced from 200 to 6000 Hz', () => {
  const e = features.bandEdges();
  assert.equal(e.length, C.BANDS + 1);
  near(e[0], 200, 1e-9);
  near(e[e.length - 1], 6000, 1e-6);
  const ratios = e.slice(1).map((v, i) => v / e[i]);
  near(Math.max(...ratios), Math.min(...ratios), 1e-9);
});

test('band vector has unit length and zero mean', () => {
  const rng = new PyRandom(5);
  const power = Array.from({ length: C.N / 2 + 1 }, () => rng.uniform(0.001, 1.0));
  const v = features.bandVector(power);
  assert.equal(v.length, 48);
  near(Math.sqrt(sum(v.map((a) => a * a))), 1.0, 1e-9);
  near(sum(v), 0.0, 1e-9);
});

test('noise floor falls at once, rises 1 % of the gap, stays on a loud frame', () => {
  const f = new features.NoiseFloor();
  assert.equal(f.update(-60.0), false);
  assert.equal(f.floor, -60.0);
  f.update(-70.0);
  assert.equal(f.floor, -70.0);
  f.update(-60.0);
  near(f.floor, -70.0 + 0.01 * 10.0, 1e-12);
  const before = f.floor;
  assert.equal(f.update(before + 15.0), true);
  assert.equal(f.floor, before);
});

test('EVT001: gaps up to 0.144 s are bridged, 0.160 s splits', () => {
  const run = (pattern) => {
    const finder = new features.EventFinder();
    const found = [];
    pattern.forEach((loud, i) => {
      const ev = finder.update(i, loud);
      if (ev) found.push(ev);
    });
    const ev = finder.flush();
    if (ev) found.push(ev);
    return found;
  };
  const quiet = (n) => new Array(n).fill(false);
  const loud = (n) => new Array(n).fill(true);
  assert.equal(run([...loud(10), ...quiet(9), ...loud(10)]).length, 1);
  assert.equal(run([...loud(10), ...quiet(10), ...loud(10)]).length, 2);
});

test('EVT001: 0.096 s is too short, 0.112 s is long enough', () => {
  const run = (pattern) => {
    const finder = new features.EventFinder();
    const found = [];
    pattern.forEach((loud, i) => {
      const ev = finder.update(i, loud);
      if (ev) found.push(ev);
    });
    return found;
  };
  assert.deepEqual(run([...new Array(6).fill(true), ...new Array(20).fill(false)]), []);
  assert.deepEqual(run([...new Array(7).fill(true), ...new Array(20).fill(false)]), [[0, 6]]);
});

test('frame level of a full-scale sine is 0 dB, silence is -116.99 dB', () => {
  const x = Array.from({ length: C.N }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / C.SR));
  near(features.levelDb(x), 0.0, 0.01);
  near(features.levelDb(new Array(C.N).fill(0.0)), -116.99, 0.01);
});

// ---- CRY001 to CRY003 ----

function feedPattern(det, pattern) {
  let out = [];
  let i = 0;
  for (const [voiced, n] of pattern) for (let k = 0; k < n; k++) out = out.concat(det.update(i++, voiced));
  for (let k = 0; k < 3; k++) out = out.concat(det.update(i++, false));
  return out.concat(det.flush());
}
const bouts = (sizes, gap) => sizes.flatMap((s) => [[true, s], [false, gap]]);
const kinds = (events, kind) => events.filter((e) => e.kind === kind);

test('pitch: NACF of a 400 Hz sine picks lag 20', () => {
  const x = sine(400);
  let best = C.LAG_MIN;
  for (let lag = C.LAG_MIN; lag <= C.LAG_MAX; lag++) if (cry.nacf(x, lag) > cry.nacf(x, best)) best = lag;
  assert.equal(best, 20);
  assert.ok(cry.nacf(x, 20) > 0.99);
});

test('pitch: parabolic interpolation is within 5 Hz', () => {
  for (const f of [300, 350, 430, 480]) near(cry.pitch(sine(f)).f0, f, 5, String(f));
});

test('low-pass biquad: -3 dB at 3500 Hz, flat at 500 Hz', () => {
  const gain = (f) => {
    const x = Array.from({ length: 4000 }, (_, i) => Math.sin((2 * Math.PI * f * i) / C.SR));
    const y = cry.lowpass(x);
    const rms = (v) => Math.sqrt(sum(v.map((a) => a * a)) / v.length);
    return rms(y.slice(2000)) / rms(x.slice(2000));
  };
  near(gain(3500), 10 ** (-3.01 / 20), 0.02);
  assert.ok(gain(500) > 0.98);
});

test('CRY001: f0 limits are 250 and 700 Hz', () => {
  assert.equal(cry.isVoiced(0.9, 249.9, true), false);
  assert.equal(cry.isVoiced(0.9, 250.0, true), true);
  assert.equal(cry.isVoiced(0.9, 700.0, true), true);
  assert.equal(cry.isVoiced(0.9, 700.1, true), false);
});

test('CRY001: NACF threshold 0.6 and the loud condition', () => {
  assert.equal(cry.isVoiced(0.599, 400.0, true), false);
  assert.equal(cry.isVoiced(0.6, 400.0, true), true);
  assert.equal(cry.isVoiced(0.9, 400.0, false), false);
});

test('CRY002: a segment lasts 19 to 125 frames', () => {
  for (const [frames, ok] of [[18, false], [19, true], [125, true], [126, false]]) {
    const ev = feedPattern(new cry.CryDetector(), [[true, frames], [false, 5]]);
    assert.equal(kinds(ev, 'segment').length === 1, ok, String(frames));
  }
});

test('CRY002: a gap of 1 frame is bridged, a gap of 2 frames splits', () => {
  assert.equal(kinds(feedPattern(new cry.CryDetector(), [[true, 10], [false, 1], [true, 10]]), 'segment').length, 1);
  assert.deepEqual(kinds(feedPattern(new cry.CryDetector(), [[true, 10], [false, 2], [true, 10]]), 'segment'), []);
});

test('CRY003: three segments inside 6 s alert, spread over more than 6 s do not', () => {
  assert.equal(kinds(feedPattern(new cry.CryDetector(), bouts([63, 63, 63], 25)), 'cry').length, 1);
  assert.deepEqual(kinds(feedPattern(new cry.CryDetector(), bouts([63, 63, 63], 150)), 'cry'), []);
});

test('CRY003: voiced fraction of 0.400 alerts, 0.397 does not', () => {
  assert.equal(kinds(feedPattern(new cry.CryDetector(), bouts([50, 50, 50], 10)), 'cry').length, 1);
  assert.deepEqual(kinds(feedPattern(new cry.CryDetector(), bouts([50, 50, 49], 10)), 'cry'), []);
});

test('CRY003: no new alert for 30 s', () => {
  const ev = kinds(feedPattern(new cry.CryDetector(), bouts(new Array(30).fill(63), 25)), 'cry');
  assert.equal(ev.length, 2);
  assert.ok(ev[1].t - ev[0].t >= C.HOLD_CRY_S);
});

// ---- LRN001, LRN002, DBL001 ----

test('LRN001: template is the normalized mean, window is 0.8 x shortest to 1.2 x longest', () => {
  const base0 = Array.from({ length: C.BANDS }, (_, i) => Math.sin(i));
  const n0 = Math.sqrt(sum(base0.map((a) => a * a)));
  const base = base0.map((a) => a / n0);
  const noisy = (seed) => {
    const rng = new PyRandom(seed);
    const v = base.map((a) => a + rng.uniform(-0.01, 0.01));
    const n = Math.sqrt(sum(v.map((a) => a * a)));
    return v.map((a) => a / n);
  };
  const recs = [[1, 1.5], [2, 1.8], [3, 1.6]].map(([s, d]) => ({ vec: noisy(s), durS: d }));
  const { template, reason } = doorbell.learn(recs, 'front');
  assert.equal(reason, null);
  assert.equal(template.n, 3);
  near(template.durMinS, 0.8 * 1.5, 1e-12);
  near(template.durMaxS, 1.2 * 1.8, 1e-12);
  near(Math.sqrt(sum(template.bands.map((a) => a * a))), 1.0, 1e-12);
  assert.ok(doorbell.cosine(template.bands, base) > 0.99);
});

test('LRN002: disagreeing recordings are refused, also the real bell against a cry', () => {
  const r = doorbell.learn([{ vec: unit(3), durS: 1.5 }, { vec: unit(20), durS: 1.5 }, { vec: unit(3), durS: 1.5 }], 'x');
  assert.equal(r.template, null);
  assert.ok(r.reason.startsWith('LRN002'));
  const r2 = cli.learnTemplate([h.sample('learn_1.wav'), h.sample('cry.wav')], 'x');
  assert.equal(r2.template, null);
  assert.ok(r2.reason.startsWith('LRN002'));
});

test('LRN002: a recording with no event is refused', () => {
  const r = doorbell.learn([{ vec: unit(3), durS: 1.5 }, null], 'x');
  assert.equal(r.template, null);
  assert.match(r.reason, /no event/);
  const quiet = path.join(h.tmpDir(), 'quiet.wav');
  wavio.write(quiet, synth.noise(new PyRandom(1), 3 * C.SR, synth.NOISE_DB));
  const r2 = cli.learnTemplate([h.sample('learn_1.wav'), quiet], 'x');
  assert.equal(r2.template, null);
  assert.ok(r2.reason.startsWith('LRN002'));
});

test('DBL001: similarity edge at 0.85', () => {
  const tpl = new doorbell.Template('t', unit(0), 1.0, 2.0, 3);
  const vec = (c) => Object.assign(unit(0), { 0: c, 1: Math.sqrt(1 - c * c) });
  assert.notEqual(new doorbell.DoorbellDetector([tpl]).match(0.0, 1.5, vec(C.SIM_MIN + 1e-6)), null);
  assert.equal(new doorbell.DoorbellDetector([tpl]).match(0.0, 1.5, vec(C.SIM_MIN - 1e-6)), null);
});

test('DBL001: duration window edges', () => {
  const tpl = new doorbell.Template('t', unit(0), 1.0, 2.0, 3);
  for (const [dur, ok] of [[0.99, false], [1.0, true], [2.0, true], [2.01, false]]) {
    assert.equal(new doorbell.DoorbellDetector([tpl]).match(0.0, dur, unit(0)) !== null, ok, String(dur));
  }
});

test('DBL001: one doorbell per template every 5 s, also on the real file', () => {
  const det = new doorbell.DoorbellDetector([new doorbell.Template('t', unit(0), 1.0, 2.0, 3)]);
  assert.notEqual(det.match(10.0, 1.5, unit(0)), null);
  assert.equal(det.match(14.9, 1.5, unit(0)), null);
  assert.notEqual(det.match(15.0, 1.5, unit(0)), null);
  assert.equal(h.allEvents('bell_twice.wav').filter((e) => e.kind === 'doorbell').length, 1);
});

test('template JSON round trip keeps keys and numbers', () => {
  const tpl = h.template();
  const d = JSON.parse(JSON.stringify(tpl.toObject()));
  assert.deepEqual(Object.keys(d), ['name', 'bands', 'dur_min_s', 'dur_max_s', 'n']);
  assert.equal(d.bands.length, 48);
  const back = doorbell.Template.fromObject(d);
  assert.deepEqual(back.bands, tpl.bands);
  assert.equal(back.name, 'front');
  assert.equal(back.n, 3);
  assert.equal(back.durMinS, tpl.durMinS);
});

test('DBL001: other_chime.wav has one event below the similarity minimum', () => {
  const sounds = h.allEvents('other_chime.wav').filter((e) => e.kind === 'sound');
  assert.equal(sounds.length, 1);
  assert.ok(doorbell.cosine(h.template().bands, sounds[0].vec) < C.SIM_MIN);
});

test('all 11 synthetic files give the expected events', () => {
  const EXPECTED = require('../src/expected');
  assert.equal(Object.keys(EXPECTED).length, 11);
  for (const [name, want] of Object.entries(EXPECTED)) {
    const got = h.allEvents(name).filter((e) => e.kind === 'doorbell' || e.kind === 'cry').sort((a, b) => a.t_s - b.t_s).map((e) => e.kind);
    assert.deepEqual(got, want, name);
  }
});

// ---- LGT001 ----

const starts = (p) => p.map(([on]) => on);
const maxInOneSecond = (times) => Math.max(...times.map((s) => times.filter((t) => s <= t && t < s + 1.0).length));

test('LGT001: white light gives 3 flashes of 0.3 s every 1 s', () => {
  const p = lights.doorbellPattern(10.0);
  assert.deepEqual(p, [[10.0, 10.3], [11.0, 11.3], [12.0, 12.3]]);
  const lt = new lights.Lights();
  lt.doorbell(10.0);
  assert.deepEqual(lt.state(10.1), [true, false]);
  assert.deepEqual(lt.state(10.5), [false, false]);
  assert.deepEqual(lt.state(12.1), [true, false]);
  assert.deepEqual(lt.state(13.1), [false, false]);
});

test('LGT001: amber light flashes 0.1 s every 0.5 s for 30 s and extends', () => {
  const p = lights.cryPattern(0.0);
  assert.equal(p.length, 60);
  assert.deepEqual(p[0], [0.0, 0.1]);
  assert.deepEqual(p[1], [0.5, 0.6]);
  assert.ok(p[p.length - 1][0] < 30.0);
  const lt = new lights.Lights();
  lt.cry(0.0);
  assert.deepEqual(lt.state(0.05), [false, true]);
  assert.deepEqual(lt.state(0.3), [false, false]);
  lt.cry(20.0);
  assert.equal(lt.cryActive(49.9), true);
  assert.equal(lt.cryActive(50.0), false);
});

test('LGT001: at most 3 flashes in any 1 s, also for both lights together', () => {
  const bell = starts(lights.doorbellPattern(0.0));
  const amber = starts(lights.cryPattern(0.0));
  assert.ok(maxInOneSecond(bell) <= 3);
  assert.ok(maxInOneSecond(amber) <= 3);
  assert.ok(maxInOneSecond([...bell, ...amber].sort((a, b) => a - b)) <= 3);
});

// ---- helpers that copy Python numbers ----

test('PyRandom gives the same numbers as Python random.Random', () => {
  const a = new PyRandom(1000);
  assert.equal(a.random(), 0.7773566427005639);
  assert.equal(a.random(), 0.6698255595592497);
  const b = new PyRandom(1001);
  assert.equal(b.gauss(0.0, 1.0), 0.10043640453653589);
  assert.equal(b.gauss(0.0, 1.0), -0.3327800486865927);
  assert.equal(b.uniform(-0.02, 0.02), 0.010409590958963627);
  assert.equal(new PyRandom(2 ** 40 + 5).random(), 0.5043802970418443);
});

test('pymath: compensated sum and Python rounding', () => {
  assert.equal(sum(new Array(10).fill(0.1)), 1.0);
  assert.equal(round(0.125, 2), 0.12);
  assert.equal(round(2.675, 2), 2.67);
  assert.equal(fixed(0.125, 2), '0.12');
  assert.equal(fixed(0.375, 2), '0.38');
  assert.equal(fixed(1.0, 2), '1.00');
});

test('sources import no network or process module (PRV001)', () => {
  const banned = ['net', 'http', 'https', 'http2', 'dgram', 'dns', 'tls', 'child_process', 'worker_threads', 'cluster'];
  const files = [...fs.readdirSync(path.join(h.ROOT, 'src')).map((f) => path.join(h.ROOT, 'src', f)), path.join(h.ROOT, 'bin', 'cli.js')];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)|from\s+['"]([^'"]+)['"]/g)) {
      const name = (m[1] || m[2]).replace(/^node:/, '');
      assert.ok(!banned.includes(name), `${file} imports ${name}`);
    }
  }
});
