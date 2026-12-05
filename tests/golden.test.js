'use strict';
// Golden tests: the output of the port equals the output of the Python original.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, tmpDir, run, readText } = require('./helpers');
const wavio = require('../src/wavio');
const synth = require('../src/synth');

const golden = (name) => path.join(ROOT, 'golden', name);
const exitOf = (name) => Number(readText(golden(`${name}.exit.txt`)).trim());
const TEMPLATE = 'samples/bell_template.json';

test('golden case 1 (clean): no event, exit 0, JSON report equal', () => {
  const r = run('listen', 'samples/cry_short.wav', 'samples/other_chime.wav', '--template', TEMPLATE, '--format', 'json');
  assert.equal(r.code, exitOf('case1_clean'));
  assert.deepEqual(JSON.parse(r.out), JSON.parse(readText(golden('case1_clean.out.txt'))));
});

test('golden case 2 (planted sounds): cry and doorbell, exit 1, JSON report equal', () => {
  const r = run('listen', 'samples/bell_and_cry.wav', 'samples/bell_twice.wav', '--template', TEMPLATE, '--format', 'json');
  assert.equal(r.code, exitOf('case2_planted'));
  assert.deepEqual(JSON.parse(r.out), JSON.parse(readText(golden('case2_planted.out.txt'))));
});

test('golden case 2: key order of the report is the same as the original', () => {
  const r = run('listen', 'samples/bell_and_cry.wav', '--template', TEMPLATE, '--format', 'json');
  const doc = JSON.parse(r.out);
  assert.deepEqual(Object.keys(doc), ['files']);
  assert.deepEqual(Object.keys(doc.files[0]), ['file', 'events']);
  assert.deepEqual(Object.keys(doc.files[0].events[0]), ['t_s', 'kind', 'name', 'score']);
  assert.ok(r.out.startsWith('{\n  "files": [\n    {\n      "file"')); // indent of 2, as in the original
});

test('golden case 3 (edge, learn refused): LRN002 message, exit 1', () => {
  const dir = tmpDir();
  const r = run('learn', 'samples/learn_1.wav', 'samples/other_chime.wav', '-o', path.join(dir, 't.json'));
  assert.equal(r.code, exitOf('case3_learn_refused'));
  assert.equal(r.err, readText(golden('case3_learn_refused.err.txt')));
  assert.equal(fs.existsSync(path.join(dir, 't.json')), false);
});

test('golden case 4 (learn): same template numbers and same summary line', () => {
  const out = path.join(tmpDir(), 't_learned.json');
  const r = run('learn', 'samples/learn_1.wav', 'samples/learn_2.wav', 'samples/learn_3.wav', '-o', out, '--name', 'front');
  assert.equal(r.code, exitOf('case4_learn'));
  assert.equal(r.out, readText(golden('case4_learn.out.txt')).replace('t_learned.json', out));
  const got = JSON.parse(fs.readFileSync(out, 'utf8'));
  const want = JSON.parse(readText(golden('case4_learn.template.json')));
  assert.deepEqual(Object.keys(got), Object.keys(want));
  assert.equal(got.name, want.name);
  assert.equal(got.n, want.n);
  assert.equal(got.bands.length, 48);
  got.bands.forEach((v, i) => assert.ok(Math.abs(v - want.bands[i]) < 1e-9, `band ${i}`));
  assert.ok(Math.abs(got.dur_min_s - want.dur_min_s) < 1e-9);
  assert.ok(Math.abs(got.dur_max_s - want.dur_max_s) < 1e-9);
});

test('golden case 5 (text report): same text, exit 1', () => {
  const r = run('listen', 'samples/bell_and_cry.wav', 'samples/cry_short.wav', '--template', TEMPLATE);
  assert.equal(r.code, exitOf('case5_listen_text'));
  assert.equal(r.out, readText(golden('case5_listen_text.out.txt')));
});

test('golden case 6 (demo): same 13 lines, exit 0', () => {
  const old = process.cwd();
  process.chdir(tmpDir());
  try {
    const r = run('demo');
    assert.equal(r.code, exitOf('case6_demo'));
    assert.equal(r.out, readText(golden('case6_demo.out.txt')));
  } finally {
    process.chdir(old);
  }
});

test('synthetic generator makes the same WAV samples as the original (seed 1)', () => {
  const dir = tmpDir();
  synth.generate(dir, 1);
  for (const name of fs.readdirSync(path.join(ROOT, 'samples')).filter((n) => n.endsWith('.wav'))) {
    const a = wavio.read(path.join(dir, name));
    const b = wavio.read(path.join(ROOT, 'samples', name));
    assert.equal(a.length, b.length, name);
    let worst = 0;
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    assert.ok(worst <= 1 / 32768 + 1e-12, `${name}: largest sample difference ${worst}`);
  }
});
