'use strict';
// Small helpers that give the same numbers as Python 3.12 or later.

// Python sum() of floats uses Neumaier compensated addition since 3.12.
function sum(values) {
  let total = 0.0;
  let comp = 0.0;
  for (const x of values) {
    const t = total + x;
    if (Math.abs(total) >= Math.abs(x)) comp += (total - t) + x;
    else comp += (x - t) + total;
    total = t;
  }
  if (comp !== 0 && Number.isFinite(comp)) total += comp;
  return total;
}

// Round half to even, like Python round() on an exact tie.
function roundInt(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

// True when x lies exactly half way between two numbers with the given decimal digits.
// toFixed gives the exact decimal expansion of a double, so a tie reads 5 and then only zeros.
function isTie(x, digits) {
  const s = Math.abs(x).toFixed(Math.min(100, digits + 30));
  const tail = s.slice(s.indexOf('.') + 1 + digits);
  return /^50*$/.test(tail);
}

// Python round(x, digits): correct rounding of the exact value, ties to even.
function round(x, digits) {
  return Number(fixed(x, digits));
}

// Python "%.<digits>f" % x.
function fixed(x, digits) {
  const s = x.toFixed(digits);
  if (!isTie(x, digits)) return s;
  // toFixed rounds a tie away from zero. Python rounds it to the even last digit.
  const down = (Math.abs(x) - 0.5 / 10 ** digits).toFixed(digits);
  const lastDigit = Number(s[s.length - 1] === '.' ? 0 : s[s.length - 1]);
  const even = lastDigit % 2 === 0;
  if (even) return s;
  return x < 0 ? `-${down}` : down;
}

module.exports = { sum, roundInt, round, fixed };
