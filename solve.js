// diff-speed entry: a fast, exact drop-in for makefun-diff 1.0.0.
//
// How it works (written from the competition spec and the reference's
// header rule, not from any other entry):
//  1. Cut each text into lines (after every "\n"; a last line without
//     "\n" is a line too) and intern every distinct line to a small
//     integer id, so every later line comparison is one integer compare.
//  2. Trim the common prefix, then the common suffix, of the id arrays.
//  3. Run Myers's greedy search over the middle exactly as the spec
//     states it: on each diagonal keep the path reaching furthest into
//     the old text; on a tie between a deletion and an insertion take
//     the deletion; never step past either text's end; prune no edge
//     diagonal; follow every run of equal lines as far as it goes. The
//     search records one row per edit distance d (the furthest x on
//     each diagonal after its snake) in a single flat Int32Array that
//     grows as needed, then backtracks through those rows with the
//     same tie-break to recover the one script the spec defines.
//  4. Render the patch exactly as the spec states it (header line,
//     hunks with 3 lines of context, runs at most 6 kept lines apart
//     sharing a hunk, deletions before insertions, "%" after a line
//     with no newline).
//
// Nothing is cached from one case to the next: every map, array and
// buffer below is built fresh inside run().

const KEEP = 0;
const DEL = 1;
const INS = 2;
const CONTEXT = 3;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function splitLines(text) {
  const lines = [];
  let start = 0;
  const len = text.length;
  for (;;) {
    const idx = text.indexOf('\n', start);
    if (idx < 0) {
      if (start < len) lines.push(text.slice(start));
      return lines;
    }
    lines.push(text.slice(start, idx + 1));
    start = idx + 1;
  }
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.charCodeAt(line.length - 1) === 10 ? op + line : op + line + '\n%\n';
}

/**
 * The runs of the edit script of A[pa..pa+n) into B[pb..pb+m): [kind, count]
 * triples in order, kind one of KEEP/DEL/INS. Positions below are counts
 * of lines consumed (x old, y new); a diagonal is k = x - y.
 */
function myersRuns(A, pa, n, B, pb, m) {
  // d = 0: the snake from (0, 0).
  let x = 0;
  let y = 0;
  while (x < n && y < m && A[pa + x] === B[pb + y]) { x++; y++; }
  if (x === n && y === m) return [[KEEP, x]];
  // V is one flat Int32Array holding every row: row d starts at d*d and
  // holds 2d+1 entries, V[d*d + k+d] being the x (old lines consumed) the
  // furthest path on diagonal k reaches after its snake at d edits, stored
  // as x+1 (0 when no path reaches that diagonal). It starts small and
  // doubles, so a case only pays for the rows it actually needs.
  let cap = 1 << 20;
  let V = new Int32Array(cap);
  V[0] = x + 1;
  let D = -1;
  const kend = n - m;
  for (let d = 1; d <= n + m; d++) {
    const need = (d + 1) * (d + 1);
    if (need > cap) {
      const NV = new Int32Array(cap * 2);
      NV.set(V);
      V = NV;
      cap *= 2;
    }
    const base = d * d;
    const pbase = (d - 1) * (d - 1);
    const pLast = 2 * d - 2;
    for (let k = -d; k <= d; k += 2) {
      // Deletion candidate: previous diagonal k-1, at index (k-1)+(d-1) = k+d-2.
      // Insertion candidate: previous diagonal k+1, at index (k+1)+(d-1) = k+d.
      const ri = k + d - 2;
      const ai = k + d;
      const remS = ri >= 0 ? V[pbase + ri] : 0;
      const addS = ai <= pLast ? V[pbase + ai] : 0;
      let nx = -1;
      if (remS !== 0 || addS !== 0) {
        const rem = remS - 1;
        const add = addS - 1;
        const canRemove = remS !== 0 && rem < n;
        // The insertion consumes new line add-k-1 (the add path's next new
        // line), so it needs add-k-1 < m.
        const canAdd = addS !== 0 && add - k - 1 < m;
        if (canRemove || canAdd) {
          // Deletion when its resulting x is further, and on a tie.
          nx = canRemove && (!canAdd || rem + 1 >= add) ? rem + 1 : add;
          let ny = nx - k;
          while (nx < n && ny < m && A[pa + nx] === B[pb + ny]) { nx++; ny++; }
        }
      }
      V[base + k + d] = nx + 1;
      if (nx === n && nx - k === m) { D = d; break; }
    }
    if (D >= 0) break;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Backtrack through the rows with the same tie-break, recovering the
  // script the forward search defined. ops collects single steps in
  // reverse order (a KEEP step carries its run length).
  const ops = [];
  x = n;
  y = m;
  let k = kend;
  for (let d = D; d >= 1; d--) {
    const pbase = (d - 1) * (d - 1);
    const pLast = 2 * d - 2;
    const ri = k + d - 2;
    const ai = k + d;
    const remS = ri >= 0 ? V[pbase + ri] : 0;
    const addS = ai <= pLast ? V[pbase + ai] : 0;
    const rem = remS - 1;
    const add = addS - 1;
    const canRemove = remS !== 0 && rem < n;
    const canAdd = addS !== 0 && add - k - 1 < m;
    let xe;
    let ye;
    let del;
    if (canRemove && (!canAdd || rem + 1 >= add)) {
      del = true;
      xe = rem + 1;
    } else if (canAdd) {
      del = false;
      xe = add;
    } else {
      throw new Error('makefun-diff: backtrack found no predecessor');
    }
    ye = xe - k;
    const snake = x - xe;
    if (snake > 0) ops.push([KEEP, snake]);
    if (del) {
      ops.push([DEL, 1]);
      x = xe - 1;
      y = ye;
      k = k - 1;
    } else {
      ops.push([INS, 1]);
      x = xe;
      y = ye - 1;
      k = k + 1;
    }
  }
  if (x > 0) ops.push([KEEP, x]);
  // Reverse into forward order, merging adjacent runs of one kind.
  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === op[0]) last[1] += op[1];
    else runs.push([op[0], op[1]]);
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = splitLines(input.old);
  const bLines = splitLines(input.new);
  const n = aLines.length;
  const m = bLines.length;
  // Intern lines: one id per distinct line, shared by both texts.
  const ids = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let next = 0;
  for (let i = 0; i < n; i++) {
    const s = aLines[i];
    let id = ids.get(s);
    if (id === undefined) { id = next++; ids.set(s, id); }
    A[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const s = bLines[i];
    let id = ids.get(s);
    if (id === undefined) { id = next++; ids.set(s, id); }
    B[i] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  const mid = myersRuns(A, prefix, n - prefix - suffix, B, prefix, m - prefix - suffix);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r[0] === KEEP) {
      o += r[1];
      p += r[1];
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r[0] === DEL) {
      c.dels += r[1];
      o += r[1];
      deleted += r[1];
    } else {
      c.ins += r[1];
      p += r[1];
      inserted += r[1];
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let j = 0; j < c.dels; j++) out.push(written('-', aLines[c.o + j]));
      for (let j = 0; j < c.ins; j++) out.push(written('+', bLines[c.p + j]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}
