'use strict';
// Read and write 16 kHz mono 16-bit PCM WAV files.
const fs = require('node:fs');
const C = require('./config');
const { roundInt } = require('./pymath');

class WavError extends Error {}

// Return a Float64Array of samples in -1..1. Throw WavError on any problem.
function read(path) {
  let buf;
  try {
    buf = fs.readFileSync(path);
  } catch (e) {
    throw new WavError(`${path}: ${e.code || e.message}`);
  }
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') {
    throw new WavError(`${path}: file does not start with RIFF id`);
  }
  let fmt = null;
  let data = null;
  let pos = 12;
  while (pos + 8 <= buf.length && data === null) {
    const id = buf.toString('latin1', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const body = buf.subarray(pos + 8, Math.min(pos + 8 + size, buf.length));
    if (id === 'fmt ') {
      if (body.length < 16) throw new WavError(`${path}: fmt chunk too short`);
      fmt = { tag: body.readUInt16LE(0), ch: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) };
    } else if (id === 'data') {
      data = body;
    }
    pos += 8 + size + (size & 1);
  }
  if (fmt === null) throw new WavError(`${path}: fmt chunk missing`);
  if (fmt.tag !== 1) throw new WavError(`${path}: unknown format ${fmt.tag}`);
  if (data === null) throw new WavError(`${path}: data chunk missing`);
  if (fmt.ch !== 1 || fmt.bits !== 16 || fmt.rate !== C.SR) {
    throw new WavError(`${path}: need mono 16-bit ${C.SR} Hz, got ${fmt.ch} channel(s), ${fmt.bits}-bit, ${fmt.rate} Hz`);
  }
  const n = Math.floor(data.length / 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = data.readInt16LE(2 * i) / 32768.0;
  return out;
}

// Write samples as 16-bit mono PCM (44-byte header, same layout as the Python wave module).
function write(path, samples, rate = C.SR) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + 2 * n);
  buf.write('RIFF', 0, 'latin1');
  buf.writeUInt32LE(36 + 2 * n, 4);
  buf.write('WAVEfmt ', 8, 'latin1');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'latin1');
  buf.writeUInt32LE(2 * n, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-32768, Math.min(32767, roundInt(samples[i] * 32767.0)));
    buf.writeInt16LE(v, 44 + 2 * i);
  }
  fs.writeFileSync(path, buf);
}

module.exports = { WavError, read, write };
