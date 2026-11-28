# Fast Diff

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/feriyansyahlubis/diff-speed-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/feriyansyahlubis/diff-speed-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own **makefun-diff 1.0.0** — it returns exactly
makefun-diff's patch (the `makefun-diff/1` grammar) for every `{old, new}` pair
of texts, in less CPU time.

Entry for the [make.fun bounty "Diff two texts faster, 27 November 2026"](https://make.fun/bounty/diff-speed-01-run-20261126)
($100 USDC, 10 paid places).

## What it does

`solve.js` exports `run(input)`, where `input` is `{old, new}`, two strings. It
returns makefun-diff 1.0.0's patch of the two texts as one JSON string,
following the reference rule exactly:

- a text is cut after every `\n` (the only separator; a `\r` is part of its
  line), and a last line with no `\n` is a line too;
- the common prefix of lines is kept, then the common suffix of the lines
  left;
- between them, Myers's greedy search from the first lines, which keeps on
  each diagonal the path reaching furthest into the old text and, when a
  deletion and an insertion reach the same point, the deletion's; it never
  moves past either text's end, prunes no edge diagonal, and follows every
  run of lines equal in both as far as it goes;
- the patch lists each run of changes with its deletions before its
  insertions, shows up to 3 kept lines before and after each run, and shares
  a hunk between two runs at most 6 kept lines apart; a line that ends its
  text with no newline is written with one and followed by a line `%`.

## How it is fast

- Every distinct line is interned to a small integer id once, so every later
  line comparison is one integer compare.
- The Myers forward search runs in WebAssembly (compiled from the WAT source
  kept with the build notes): it records one row per edit distance in a
  single flat array and grows its own memory as rows need it, with each
  diagonal's deletion candidate carried forward from the previous step
  instead of loaded twice.
- The backtrack through those rows, with the same tie-break, runs in
  JavaScript and recovers the one script the spec defines.
- If WebAssembly is ever unavailable, or its search reports it cannot run,
  a JavaScript forward search with the same rule takes over, so the answer
  never depends on which engine ran.
- Nothing is cached from one case to the next: every map, array and buffer
  is built fresh inside `run()`, and each case gets a fresh WebAssembly
  instance with fresh memory.

`main.ts` is the harness driver: it reads every case from `/input/cases.json`,
answers each one alone with `run()` from `solve.js`, and writes
`/output/answers.json`.

## License

MIT — see [LICENSE](LICENSE).
