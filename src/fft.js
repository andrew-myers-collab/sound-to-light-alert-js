'use strict';
// Radix-2 FFT, in place, on two Float64Array or Array objects.

const plans = new Map();

function plan(n) {
  let p = plans.get(n);
  if (!p) {
    const bits = Math.log2(n);
    const rev = new Array(n).fill(0).map((_, i) => {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      return r;
    });
    const cs = [];
    const sn = [];
    for (let k = 0; k < n / 2; k++) {
      cs.push(Math.cos((2 * Math.PI * k) / n));
      sn.push(-Math.sin((2 * Math.PI * k) / n));
    }
    p = { rev, cs, sn };
    plans.set(n, p);
  }
  return p;
}

function fft(re, im) {
  const n = re.length;
  if (n & (n - 1)) throw new RangeError('length must be a power of 2');
  const { rev, cs, sn } = plan(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      let k = 0;
      for (let j = start; j < start + half; j++, k += step) {
        const a = j + half;
        const tr = re[a] * cs[k] - im[a] * sn[k];
        const ti = re[a] * sn[k] + im[a] * cs[k];
        re[a] = re[j] - tr;
        im[a] = im[j] - ti;
        re[j] += tr;
        im[j] += ti;
      }
    }
  }
}

module.exports = { fft };
