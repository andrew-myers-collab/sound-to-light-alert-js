'use strict';
// Shared fixtures for the tests. This file is not a test file.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cli = require('../src/cli');
const wavio = require('../src/wavio');

const ROOT = path.resolve(__dirname, '..');
process.chdir(ROOT); // the golden cases use paths that are relative to the project folder

const cache = {};

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'soundlight-test-'));
}

// Run the CLI in process. Return {code, out, err}.
function run(...args) {
  let out = '';
  let err = '';
  const code = cli.main(args, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

// Folder with the 14 synthetic WAV files and bell_template.json (seed 1).
function folder() {
  if (!cache.dir) {
    cache.dir = tmpDir();
    cache.tpl = cli.makeSet(cache.dir, 1);
  }
  return cache.dir;
}

function template() {
  folder();
  return cache.tpl;
}

function sample(name) {
  return path.join(folder(), name);
}

// All engine events of one sample file, with the learned template loaded.
function allEvents(name) {
  const key = `ev:${name}`;
  if (!cache[key]) cache[key] = cli.analyze(wavio.read(sample(name)), [template()]);
  return cache[key];
}

function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

module.exports = { ROOT, tmpDir, run, folder, template, sample, allEvents, readText };
