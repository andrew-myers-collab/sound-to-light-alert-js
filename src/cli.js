'use strict';
// Command line: learn, listen, generate, demo.
const fs = require('node:fs');
const path = require('node:path');
const C = require('./config');
const doorbell = require('./doorbell');
const { Listener } = require('./engine');
const EXPECTED = require('./expected');
const synth = require('./synth');
const wavio = require('./wavio');
const { round, fixed } = require('./pymath');

class Usage extends Error {}

// Run the engine over a whole recording. Return all event objects.
function analyze(samples, templates = []) {
  const lis = new Listener(templates);
  let events = [];
  for (let i = 0; i + C.HOP <= samples.length; i += C.HOP) events = events.concat(lis.feed(samples.subarray(i, i + C.HOP)));
  return events.concat(lis.finish());
}

function loadTemplate(file) {
  try {
    return doorbell.Template.fromObject(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    throw new wavio.WavError(`template ${file}: ${e.code || e.message}`);
  }
}

// Return {template, reason}. The reason is set when the template is refused.
function learnTemplate(files, name) {
  const recs = files.map((f) => {
    const sounds = analyze(wavio.read(f)).filter((e) => e.kind === 'sound');
    if (sounds.length === 0) return null;
    let big = sounds[0];
    for (const s of sounds) if (s.dur_s > big.dur_s) big = s; // first longest wins
    return { vec: big.vec, durS: big.dur_s };
  });
  return doorbell.learn(recs, name);
}

// Doorbell and cry events of one file, in time order.
function eventsOf(file, templates) {
  return analyze(wavio.read(file), templates)
    .filter((e) => e.kind === 'doorbell' || e.kind === 'cry')
    .sort((a, b) => a.t_s - b.t_s);
}

function formatText(file, events) {
  if (events.length === 0) return `${file}: no event`;
  const parts = events.map((e) =>
    e.kind === 'doorbell'
      ? `DOORBELL ${e.name} at ${fixed(e.t_s, 2)} s (sim ${fixed(e.score, 2)})`
      : `CRY at ${fixed(e.t_s, 2)} s`);
  return `${file}: ${parts.join('; ')}`;
}

function writeFile(file, text) {
  try {
    fs.writeFileSync(file, text);
  } catch (e) {
    throw new Usage(`cannot write ${file}: ${e.code || e.message}`);
  }
}

function cmdLearn(a, io) {
  if (a.wav.length < 2 || a.wav.length > 5) throw new Usage('learn needs 2 to 5 recordings');
  const { template, reason } = learnTemplate(a.wav, a.name);
  if (template === null) {
    io.err(`${reason}\n`);
    return 1;
  }
  writeFile(a.output, JSON.stringify(template.toObject()));
  io.out(`wrote ${a.output}: template ${template.name}, ${template.n} recordings, duration ${fixed(template.durMinS, 2)} to ${fixed(template.durMaxS, 2)} s\n`);
  return 0;
}

function cmdListen(a, io) {
  const templates = a.template.map(loadTemplate);
  const results = a.wav.map((f) => [f, eventsOf(f, templates)]);
  let text;
  if (a.format === 'json') {
    const files = results.map(([file, ev]) => ({
      file,
      events: ev.map((e) => ({ t_s: round(e.t_s, 2), kind: e.kind, name: e.name, score: round(e.score, 3) })),
    }));
    text = JSON.stringify({ files }, null, 2);
  } else {
    text = results.map(([f, ev]) => formatText(f, ev)).join('\n');
  }
  if (a.output) writeFile(a.output, `${text}\n`);
  else io.out(`${text}\n`);
  return results.some(([, ev]) => ev.length > 0) ? 1 : 0;
}

// Write the sample files and bell_template.json. Return the template.
function makeSet(folder, seed) {
  synth.generate(folder, seed);
  const { template, reason } = learnTemplate(synth.LEARN_FILES.map((n) => path.join(folder, n)), 'front');
  if (template === null) throw new Usage(`synthetic learn files were refused: ${reason}`);
  fs.writeFileSync(path.join(folder, 'bell_template.json'), JSON.stringify(template.toObject()));
  return template;
}

function cmdGenerate(a, io) {
  makeSet(a.dir, a.seed);
  io.out(`wrote ${synth.LEARN_FILES.length + synth.TEST_FILES.length} WAV files and bell_template.json to ${a.dir}\n`);
  return 0;
}

const label = (kinds) => (kinds.length ? kinds.map((k) => k.toUpperCase()).join(' ') : 'no event');

function cmdDemo(a, io) {
  const folder = 'demo-out';
  const tpl = makeSet(folder, 1);
  io.out(`template ${tpl.name}: ${tpl.n} recordings, duration ${fixed(tpl.durMinS, 2)} to ${fixed(tpl.durMaxS, 2)} s\n`);
  let bad = 0;
  for (const name of synth.TEST_FILES) {
    const got = eventsOf(path.join(folder, name), [tpl]).map((e) => e.kind);
    const want = a.expected[name];
    const ok = got.length === want.length && got.every((k, i) => k === want[i]);
    if (!ok) bad += 1;
    io.out(`${name}  ${label(got)}  expected ${label(want)}  ${ok ? 'OK' : 'MISMATCH'}\n`);
  }
  const n = synth.TEST_FILES.length;
  io.out(`${n} file(s): ${n - bad} OK, ${bad} mismatch\n`);
  return bad ? 1 : 0;
}

// ---- argument parsing (same options and exit code 2 on error as the original) ----

const COMMANDS = {
  learn: {
    help: 'build a doorbell template from 2 to 5 recordings',
    positional: 'wav',
    options: { '-o': 'output', '--output': 'output', '--name': 'name' },
    required: ['output'],
    defaults: { name: 'front' },
    run: cmdLearn,
  },
  listen: {
    help: 'detect doorbell and cry events',
    positional: 'wav',
    options: { '-o': 'output', '--output': 'output', '--template': 'template', '--format': 'format' },
    defaults: { format: 'text', output: null },
    choices: { format: ['text', 'json'] },
    run: cmdListen,
  },
  generate: {
    help: 'write the synthetic sample files',
    positional: 'dir',
    options: { '--seed': 'seed' },
    defaults: { seed: 1 },
    run: cmdGenerate,
  },
  demo: { help: 'generate, listen to every file and compare with the expected result', options: {}, run: cmdDemo },
};

const USAGE = `usage: soundlight {${Object.keys(COMMANDS).join(',')}} ...`;

// Find the dest name of an option, allow --opt=value and a unique long prefix.
function matchOption(spec, arg) {
  if (spec.options[arg]) return [spec.options[arg], null];
  if (arg.startsWith('--')) {
    const eq = arg.indexOf('=');
    const key = eq < 0 ? arg : arg.slice(0, eq);
    const value = eq < 0 ? null : arg.slice(eq + 1);
    if (spec.options[key]) return [spec.options[key], value];
    const hits = Object.keys(spec.options).filter((o) => o.startsWith('--') && o.startsWith(key));
    const dests = new Set(hits.map((h) => spec.options[h]));
    if (dests.size === 1) return [spec.options[hits[0]], value];
    if (dests.size > 1) throw new Usage(`ambiguous option: ${key}`);
  } else if (arg.length > 2 && spec.options[arg.slice(0, 2)]) {
    return [spec.options[arg.slice(0, 2)], arg.slice(2)];
  }
  return null;
}

function parseArgs(argv) {
  if (argv.length === 0) throw new Usage('the following arguments are required: cmd');
  const cmd = argv[0];
  if (cmd === '-h' || cmd === '--help') return { help: true };
  const spec = COMMANDS[cmd];
  if (!spec) throw new Usage(`invalid choice: '${cmd}' (choose from ${Object.keys(COMMANDS).join(', ')})`);
  const a = { cmd, ...spec.defaults };
  if (cmd === 'listen') a.template = [];
  const positional = [];
  let rest = false;
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (rest || arg === '-' || !arg.startsWith('-') || /^-\d/.test(arg)) {
      positional.push(arg);
    } else if (arg === '--') {
      rest = true;
    } else if (arg === '-h' || arg === '--help') {
      return { help: true };
    } else {
      const m = matchOption(spec, arg);
      if (!m) throw new Usage(`unrecognized arguments: ${arg}`);
      const [dest, inline] = m;
      let value = inline;
      if (value === null) {
        i += 1;
        if (i >= argv.length) throw new Usage(`argument ${arg}: expected one argument`);
        value = argv[i];
      }
      if (dest === 'template') a.template.push(value);
      else if (dest === 'seed') {
        if (!/^\s*[+-]?\d+\s*$/.test(value)) throw new Usage(`argument --seed: invalid int value: '${value}'`);
        a.seed = parseInt(value, 10);
      } else a[dest] = value;
    }
  }
  for (const [dest, list] of Object.entries(spec.choices || {})) {
    if (!list.includes(a[dest])) throw new Usage(`argument --${dest}: invalid choice: '${a[dest]}'`);
  }
  for (const dest of spec.required || []) if (a[dest] === undefined) throw new Usage(`the following arguments are required: ${dest}`);
  if (spec.positional === 'wav') {
    if (positional.length === 0) throw new Usage('the following arguments are required: wav');
    a.wav = positional;
  } else if (spec.positional === 'dir') {
    if (positional.length !== 1) throw new Usage(positional.length ? `unrecognized arguments: ${positional.slice(1).join(' ')}` : 'the following arguments are required: dir');
    a.dir = positional[0];
  } else if (positional.length) {
    throw new Usage(`unrecognized arguments: ${positional.join(' ')}`);
  }
  return a;
}

// Run one command line. Return the exit code. io = {out, err} take a string.
function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }, expected = EXPECTED) {
  try {
    const a = parseArgs(argv);
    if (a.help) {
      io.out(`${USAGE}\n\nDoorbell and cry sound to light alert.\n\n${Object.entries(COMMANDS).map(([k, v]) => `  ${k}  ${v.help}`).join('\n')}\n`);
      return 0;
    }
    a.expected = expected;
    return COMMANDS[a.cmd].run(a, io);
  } catch (e) {
    if (e instanceof Usage || e instanceof wavio.WavError) {
      io.err(`error: ${e.message}\n`);
      return 2;
    }
    throw e;
  }
}

module.exports = { analyze, learnTemplate, eventsOf, formatText, makeSet, main, parseArgs };
