# Golden files

The files were made by running the Python original (`python -m soundlight ...`) on its synthetic sample data (seed 1). Line ends are LF.
The input files are in `../samples/`. Paths in the commands are relative to the project folder.

| Case | Command (after `node bin/cli.js`) | Files | Exit |
|---|---|---|---|
| 1 clean | `listen samples/cry_short.wav samples/other_chime.wav --template samples/bell_template.json --format json` | `case1_clean.out.txt` | 0 |
| 2 planted sounds | `listen samples/bell_and_cry.wav samples/bell_twice.wav --template samples/bell_template.json --format json` | `case2_planted.out.txt` | 1 |
| 3 edge (learn refused) | `learn samples/learn_1.wav samples/other_chime.wav -o t.json` | `case3_learn_refused.err.txt` | 1 |
| 4 learn | `learn samples/learn_1.wav samples/learn_2.wav samples/learn_3.wav -o t.json --name front` | `case4_learn.out.txt`, `case4_learn.template.json` | 0 |
| 5 text report | `listen samples/bell_and_cry.wav samples/cry_short.wav --template samples/bell_template.json` | `case5_listen_text.out.txt` | 1 |
| 6 demo | `demo` | `case6_demo.out.txt` | 0 |

The `*.exit.txt` files hold the exit code of the original. `*.err.txt` is standard error.
The tests compare parsed JSON and numbers, and the text files exactly (after LF normalization). The template numbers match within 1e-9.
`samples/bell_template.json` was written by the original, so it is the template that the sample files need.
