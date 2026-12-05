'use strict';
// Input tests, exit codes, report format and the README warning.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const cli = require('../src/cli');
const synth = require('../src/synth');
const h = require('./helpers');

const learnFiles = () => [1, 2, 3].map((i) => h.sample(`learn_${i}.wav`));

test('learn: exit 0 when written, 1 when refused (LRN002)', () => {
  const out = path.join(h.tmpDir(), 't.json');
  assert.equal(h.run('learn', ...learnFiles(), '-o', out).code, 0);
  assert.ok(fs.existsSync(out));
  assert.equal(h.run('learn', h.sample('learn_1.wav'), h.sample('cry.wav'), '-o', out).code, 1);
});

test('learn: exit 2 for one file, six files, a missing file or a missing -o', () => {
  const d = h.tmpDir();
  const out = path.join(d, 't.json');
  assert.equal(h.run('learn', h.sample('learn_1.wav'), '-o', out).code, 2);
  assert.equal(h.run('learn', ...learnFiles(), ...learnFiles(), '-o', out).code, 2);
  assert.equal(h.run('learn', h.sample('learn_1.wav'), path.join(d, 'missing.wav'), '-o', out).code, 2);
  const r = h.run('learn', ...learnFiles());
  assert.equal(r.code, 2);
  assert.match(r.err, /required/);
});

test('listen: exit 0 for no event, 1 for an event', () => {
  const tpl = h.sample('bell_template.json');
  assert.equal(h.run('listen', h.sample('other_chime.wav'), '--template', tpl).code, 0);
  assert.equal(h.run('listen', h.sample('bell.wav'), '--template', tpl).code, 1);
});

test('listen: a missing WAV file gives exit 2', () => {
  const r = h.run('listen', path.join(h.tmpDir(), 'missing.wav'));
  assert.equal(r.code, 2);
  assert.match(r.err, /^error: /);
});

test('listen: an empty file gives exit 2', () => {
  const empty = path.join(h.tmpDir(), 'empty.wav');
  fs.writeFileSync(empty, '');
  assert.equal(h.run('listen', empty).code, 2);
});

test('listen: a file that is not a WAV file gives exit 2', () => {
  const bad = path.join(h.tmpDir(), 'bad.wav');
  fs.writeFileSync(bad, 'this is not a wav file at all');
  assert.equal(h.run('listen', bad).code, 2);
});

test('listen: a WAV file at 8000 Hz gives exit 2 and names 16000', () => {
  const wavio = require('../src/wavio');
  const bad = path.join(h.tmpDir(), 'rate8k.wav');
  wavio.write(bad, new Float64Array(8000), 8000);
  const r = h.run('listen', bad);
  assert.equal(r.code, 2);
  assert.match(r.err, /16000/);
});

test('listen: a missing or a broken template gives exit 2', () => {
  const d = h.tmpDir();
  const bell = h.sample('bell.wav');
  assert.equal(h.run('listen', bell, '--template', path.join(d, 'no.json')).code, 2);
  const notJson = path.join(d, 'a.json');
  fs.writeFileSync(notJson, '{not json');
  assert.equal(h.run('listen', bell, '--template', notJson).code, 2);
  const shortBands = path.join(d, 'b.json');
  fs.writeFileSync(shortBands, JSON.stringify({ name: 'x', bands: [1, 2], dur_min_s: 1, dur_max_s: 2, n: 3 }));
  assert.equal(h.run('listen', bell, '--template', shortBands).code, 2);
  const noKey = path.join(d, 'c.json');
  fs.writeFileSync(noKey, JSON.stringify({ name: 'x' }));
  assert.equal(h.run('listen', bell, '--template', noKey).code, 2);
});

test('wrong option or bad value gives exit 2', () => {
  const bell = h.sample('bell.wav');
  assert.equal(h.run('listen', bell, '--format', 'xml').code, 2);
  assert.equal(h.run('listen', bell, '--bogus').code, 2);
  assert.equal(h.run('generate', h.tmpDir(), '--seed', 'abc').code, 2);
  assert.equal(h.run('listen', bell, '--template').code, 2);
  assert.equal(h.run('listen').code, 2);
  assert.equal(h.run('generate').code, 2);
  assert.equal(h.run('nonsense').code, 2);
  assert.equal(h.run().code, 2);
});

test('options may use --name=value, a unique prefix and -oFILE', () => {
  const a = cli.parseArgs(['listen', 'x.wav', '--format=json', '--templ', 't.json', '-oout.txt']);
  assert.equal(a.format, 'json');
  assert.deepEqual(a.template, ['t.json']);
  assert.equal(a.output, 'out.txt');
});

test('listen: JSON keys and text format', () => {
  const tpl = h.sample('bell_template.json');
  const r = h.run('listen', h.sample('bell.wav'), h.sample('cry_short.wav'), '--template', tpl, '--format', 'json');
  assert.equal(r.code, 1);
  const doc = JSON.parse(r.out);
  assert.deepEqual(Object.keys(doc), ['files']);
  const [first, second] = doc.files;
  assert.deepEqual(Object.keys(first).sort(), ['events', 'file']);
  assert.deepEqual(Object.keys(first.events[0]).sort(), ['kind', 'name', 'score', 't_s']);
  assert.equal(first.events[0].kind, 'doorbell');
  assert.equal(first.events[0].name, 'front');
  assert.deepEqual(second.events, []);
  const text = h.run('listen', h.sample('bell.wav'), '--template', tpl).out;
  assert.match(text, /bell\.wav: DOORBELL front at \d+\.\d\d s \(sim \d\.\d\d\)/);
});

test('listen: -o writes the report to a file and prints nothing', () => {
  const out = path.join(h.tmpDir(), 'r.json');
  const r = h.run('listen', h.sample('cry_short.wav'), '--format', 'json', '-o', out);
  assert.equal(r.code, 0);
  assert.equal(r.out, '');
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), { files: [{ file: h.sample('cry_short.wav'), events: [] }] });
});

test('generate: same seed gives the same files, another seed gives other files', () => {
  const [a, b, c] = [h.tmpDir(), h.tmpDir(), h.tmpDir()];
  const r = h.run('generate', a, '--seed', '7');
  assert.equal(r.code, 0);
  assert.match(r.out, /^wrote 14 WAV files and bell_template\.json to /);
  synth.generate(b, 7);
  synth.generate(c, 8);
  for (const name of ['bell.wav', 'cry_short.wav', 'speech_like.wav']) {
    const [x, y, z] = [a, b, c].map((d) => fs.readFileSync(path.join(d, name)));
    assert.ok(x.equals(y), name);
    assert.ok(!x.equals(z), name);
  }
});

test('demo: prints 11 OK and exits 0', () => {
  const old = process.cwd();
  process.chdir(h.tmpDir());
  try {
    const r = h.run('demo');
    assert.equal(r.code, 0);
    const lines = r.out.trim().split('\n');
    assert.ok(lines[0].startsWith('template front: 3 recordings, duration '));
    assert.ok(lines.includes('bell.wav  DOORBELL  expected DOORBELL  OK'));
    assert.equal(lines[lines.length - 1], '11 file(s): 11 OK, 0 mismatch');
  } finally {
    process.chdir(old);
  }
});

test('demo: a mismatch gives exit 1', () => {
  const old = process.cwd();
  process.chdir(h.tmpDir());
  try {
    const code = cli.main(['demo'], { out: () => {}, err: () => {} }, { ...require('../src/expected'), 'bell.wav': [] });
    assert.equal(code, 1);
  } finally {
    process.chdir(old);
  }
});

test('command line program: demo from a new process exits 0', () => {
  const r = spawnSync(process.execPath, [path.join(h.ROOT, 'bin', 'cli.js'), 'demo'], { cwd: h.tmpDir(), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /11 file\(s\): 11 OK, 0 mismatch/);
});

test('command line program: bad option from a new process exits 2', () => {
  const r = spawnSync(process.execPath, [path.join(h.ROOT, 'bin', 'cli.js'), 'listen', '--bogus'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^error: /);
});

test('README starts with the warning line and makes no safety claim', () => {
  const WARNING = '> **WARNING:** This is a hobby aid. It is not a baby monitor and not a smoke or CO alarm. It can miss a sound or flash for the wrong sound. Never leave a child without the care you would give without it. Keep listed smoke and CO alarms, with visible or tactile signals where needed.';
  const text = fs.readFileSync(path.join(h.ROOT, 'README.md'), 'utf8');
  const norm = text.replace(/\s+/g, ' ').trim();
  assert.ok(norm.startsWith(WARNING), norm.slice(0, 80));
  const rest = norm.slice(WARNING.length).toLowerCase();
  for (const phrase of ['monitors your baby', 'certified', 'guaranteed', 'never misses']) assert.ok(!rest.includes(phrase), phrase);
  assert.match(text, /^All data is synthetic\.$/m);
  assert.match(text, /## Differences from the original/);
});
