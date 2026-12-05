> **WARNING:** This is a hobby aid. It is not a baby monitor and not a smoke or CO alarm. It can miss a sound or flash for the wrong sound. Never leave a child without the care you would give without it. Keep listed smoke and CO alarms, with visible or tactile signals where needed.

# sound-to-light-alert-js

[![ci](https://github.com/andrew-myers-collab/sound-to-light-alert-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/sound-to-light-alert-js/actions/workflows/ci.yml)

## Problem

A deaf or hard-of-hearing person can miss the doorbell, or a baby who cries in the next room. `soundlight` listens for a doorbell that it has learned and for the repeated pitched bursts of a baby cry. It then flashes a light, with a different pattern for each sound. It stores no audio. This repository is the JavaScript version (Node, no dependencies) of the Python project `sound-to-light-alert`. It uses the same rules and gives the same results on the same synthetic data, so that you can compare the two implementations.

## Quick start

Node 20 or later (tested on Node 22). No install step.

```
node bin/cli.js demo
```

This writes synthetic WAV files to `demo-out/`, listens to each file and compares the result with the expected result (`src/expected.js`). Run the tests with:

```
node --test
```

## Commands

```
node bin/cli.js learn d1.wav d2.wav d3.wav -o bell.json --name front
node bin/cli.js listen room.wav --template bell.json [--format text|json] [-o FILE]
node bin/cli.js generate DIR [--seed N]
node bin/cli.js demo
```

Record the doorbell 2 to 5 times as 16 kHz, mono, 16-bit WAV files, with the doorbell as the loudest sound, and run `learn`. `learn` refuses to write a template (exit code 1, rule `LRN002`) when two recordings differ too much or when a recording has no event. Exit codes: `learn` 0 written, 1 refused, 2 usage or WAV error. `listen` 0 no event, 1 event found, 2 usage, WAV or template error. `demo` 0 all match, 1 any mismatch. These are the same as in the original.

## Sample output

Real output of `node bin/cli.js demo` (seed 1). It is the same text as the output of the original:

```
template front: 3 recordings, duration 1.46 to 2.21 s
bell.wav  DOORBELL  expected DOORBELL  OK
bell_noisy.wav  DOORBELL  expected DOORBELL  OK
bell_twice.wav  DOORBELL  expected DOORBELL  OK
other_chime.wav  no event  expected no event  OK
cry.wav  CRY  expected CRY  OK
cry_quiet.wav  CRY  expected CRY  OK
cry_short.wav  no event  expected no event  OK
speech_like.wav  no event  expected no event  OK
music_like.wav  no event  expected no event  OK
phone_ring.wav  no event  expected no event  OK
bell_and_cry.wav  CRY DOORBELL  expected CRY DOORBELL  OK
11 file(s): 11 OK, 0 mismatch
```

Real output of `listen`:

```
$ node bin/cli.js listen samples/bell_and_cry.wav samples/cry_short.wav --template samples/bell_template.json
samples/bell_and_cry.wav: CRY at 4.82 s; DOORBELL front at 8.98 s (sim 1.00)
samples/cry_short.wav: no event
```

A doorbell time is the start of the event. A cry time is the end of the third segment. Times are frame times, so they can be up to 32 ms earlier than the sound.

## Rules

| Rule | What it does |
|---|---|
| `EVT001` | Event: frames 15 dB above the floor, run of 0.1 s or more, gaps up to 0.15 s bridged. |
| `DBL001` | Doorbell: event length inside the template window and cosine similarity of 0.85 or more. One doorbell per template every 5 s. |
| `LRN001` | Learn: largest event of each recording, template is the normalized mean, length window is 0.8 x shortest to 1.2 x longest. |
| `LRN002` | Learn refusal: any pair of recordings with similarity below 0.80, or a recording with no event. |
| `CRY001` | Voiced frame: best NACF of 0.6 or more, f0 from 250 to 700 Hz, and the event level condition. |
| `CRY002` | Cry segment: voiced run of 0.3 to 2.0 s, a gap of 1 frame is bridged. |
| `CRY003` | Cry alert: 3 segments start in 6 s and voiced frames are 40 % or more of the 6 s window. No new alert for 30 s. |
| `LGT001` | Lights: white 3 flashes (0.3 s on, 0.7 s off); amber 0.1 s on, 0.4 s off for 30 s after the last segment. |
| `PRV001` | Privacy: no audio is written by `listen` or `learn`, and no network module is imported (checked by a test). |

All constants are in `src/config.js`.

## Design notes

- The structure follows the original: a front end (16 kHz mono, 32 ms frames, 16 ms hop, slow noise floor), a doorbell detector (48-band log spectrum, cosine similarity) and a cry detector (low-pass, decimation to 8 kHz, autocorrelation pitch). `src/engine.js` joins them and works on one hop at a time.
- The code uses JavaScript classes, destructuring and `Float64Array` where the Python code uses lists and tuples. It is not a line-by-line translation.
- Same numbers as Python. Python 3.12 or later adds floats with compensated (Neumaier) summation in `sum()`. `src/pymath.js` does the same, so the band vectors and the template match the original. `src/pyrandom.js` is a Mersenne Twister with the seeding, `random()`, `uniform()` and `gauss()` of Python `random.Random`. Because of this, `generate --seed 1` writes WAV files that are byte for byte equal to the files of the original on the build machine. The test for this allows a difference of 1 sample step, because the maths library of another platform can differ in the last bit.
- Python rounding (`round()` and `%.2f`) rounds an exact tie to the even digit. `pymath.round` and `pymath.fixed` do the same.
- The golden files in `golden/` come from running the original. See `golden/README.md`.

## Differences from the original

- Not ported: the CircuitPython firmware (`firmware/code.py`), the wiring text, the learn mode on the device, and the engine's replaceable `spectrum` function that the firmware uses. The port is a PC command line tool only.
- Not ported: the `python -m soundlight` entry. The entry is `node bin/cli.js`.
- Not ported: the Python-only tests (the `ast` import check and the firmware compile check). A test of the same idea checks that no source file imports a network or process module (`PRV001`).
- The JSON files that this port writes use JSON.stringify. Numbers that are whole in Python (for example `1.0`) print without the decimal point (`1`). The `listen --format json` report has the same keys, the same key order and the same numbers after the same rounding. The template file has no spaces after `:` and `,`.
- JSON report text is not escaped to ASCII. Python escapes non-ASCII file names as `\uXXXX`.
- Argument parsing is a small hand-written parser, not `argparse`. It accepts `--opt value`, `--opt=value`, `-oFILE` and a unique prefix of a long option. It does not print the full `argparse` help or usage text. It accepts options and positional files in any order.
- If `-o` points to a file that cannot be written, this port prints `error: ...` and exits with 2. The original stops with a Python error trace.
- Error message text for a bad WAV or template file is not the same as the Python message, but it starts with `error:` and, for a wrong sample rate, names the required `16000` Hz.
- No new rules, options or features were added.

## Privacy

- The tools read a WAV file you name and keep nothing except the result text. `generate` and `demo` write synthetic WAV files.
- The template holds 48 numbers and two durations (and a name and a recording count). You cannot rebuild a sound from it.
- No source file imports `net`, `http`, `https`, `dgram`, `dns`, `tls` or `child_process`. A test checks this.

## Human verification status

Not done. A person must do these before the repository goes public:

- [ ] Learn two real doorbells. Ring each 20 times from the far room. Record hits and misses.
- [ ] Play 10 public-domain or consented infant cry recordings from a speaker at 3 m. Record detections. Never record a child without the consent of the parent. Do not commit any recording.
- [ ] Record 8 h of normal home sound (TV, talk, music, kitchen). Count false flashes of each kind.
- [ ] Lights are visible across the room in daylight and are not glaring at night (dim setting).

## Limits

- The test sounds are synthetic. The result on real doorbells and real cries is not known.
- This port has no light output. It prints the events. `src/lights.js` holds the light patterns (`LGT001`) and its tests, but no hardware is driven.
- The match uses the event length and a coarse spectrum. A loud room shortens the event and can cause a miss. A different sound with the same length and spectrum can cause a false flash.
- Any pitched sound of 0.3 to 2.0 s counts as a cry segment, including a doorbell, a chime or a phone. Three of them in 6 s can raise a false cry alert.
- The noise floor falls at once and rises slowly (1 % of the gap per frame) and only on quiet frames. A sound that stays 15 dB over the floor for a long time keeps the floor low.
- The pitch search finds lags for 250 to 727 Hz. A higher pitched sound can appear as a lower pitch at twice the lag.
- The `bell_noisy.wav` sample uses noise at -55 dBFS. Noise at -45 dBFS or -50 dBFS shortens the event so that the bell is not matched. The doorbell match fails in loud rooms.
- This tool does not detect smoke or CO alarms. It makes no safety claim, and no listing standard applies to it.
- The tests ran on Node 22 on one computer. The workflow also runs Node 20 on Linux and Windows. That was not run before this commit.

All data is synthetic.

## License

MIT. See `LICENSE`.

## References

1. W3C Audio EQ Cookbook (Working Group Note, 8 June 2021): the 3500 Hz low-pass biquad.
2. W3C WCAG 2.2 (Recommendation, October 2023), success criterion 2.3.1 Three Flashes or Below Threshold: the flash limit.
3. LaGasse, Neal, Lester, "Assessment of infant cry: acoustic cry analysis and parental perception", Ment. Retard. Dev. Disabil. Res. Rev. 11(1), 2005: typical cry f0 of about 400 to 600 Hz.

The original marks the date of reference 2 and all of reference 3 as written from memory. A person must check them.

The original project is named `sound-to-light-alert`.
