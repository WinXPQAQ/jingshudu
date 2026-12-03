import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createGame, transformPuzzle, historyId, peers, edit, undo, complete,
  conflicts, finishedDigits, influence, validateSave, choosePuzzle,
  puzzleId, validateSeen,
} from '../core.mjs';
import { checkSpatialUniformity } from '../tools/verify-corpus.mjs';

const corpus = JSON.parse(fs.readFileSync(new URL('../puzzles.json', import.meta.url)));
const fresh = () => createGame(corpus[0][0], 0);

function solve(input, limit = 2) {
  const board = [...input];
  let count = 0, solution;
  function visit() {
    let at = -1, opts = [];
    for (let i = 0; i < 81; i++) {
      if (!board[i]) {
        const ns = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(n => peers[i].every(j => board[j] !== n));
        if (!ns.length) return;
        if (at < 0 || ns.length < opts.length) { at = i; opts = ns; if (ns.length === 1) break; }
      }
    }
    if (at < 0) { count++; solution = [...board]; return; }
    for (const n of opts) { board[at] = n; visit(); if (count >= limit) break; }
    board[at] = 0;
  }
  visit();
  return { count, solution };
}

test('10,000 boards are globally distinct, spatially uniform, and sampled solutions are unique', () => {
  assert.equal(corpus.length, 5);
  assert.equal(new Set(corpus.flat()).size, 10000);
  const sampleSols = new Set();
  for (const tier of corpus) {
    assert.equal(tier.length, 2000);
    for (const puzzle of tier) assert.match(puzzle, /^[0-9]{81}$/);
    for (const puzzle of tier.slice(0, 10)) {
      const g = createGame(puzzle, 0);
      assert.equal(conflicts(g).size, 0);
      const res = solve(g.givens);
      assert.equal(res.count, 1);
      sampleSols.add(res.solution.join(''));
    }
  }
  assert.equal(sampleSols.size, 50);
  const spatial = checkSpatialUniformity(corpus);
  assert.equal(spatial.length, 5);
});

test('transformPuzzle preserves uniqueness, clue count, and diversifies board orientation/digits', () => {
  const base = corpus[4][0];
  const baseClues = [...base].filter(c => c !== '0').length;
  const variants = new Set();
  for (let k = 0; k < 12; k++) {
    const morphed = transformPuzzle(base);
    assert.match(morphed, /^[0-9]{81}$/);
    assert.equal([...morphed].filter(c => c !== '0').length, baseClues);
    assert.equal(solve([...morphed].map(Number)).count, 1);
    variants.add(morphed);
  }
  assert(variants.size >= 10);
});

test('notes toggle, entering cleans peer notes, undo restores full transaction', () => {
  const g = fresh(), a = g.values.indexOf(0), b = peers[a].find(i => !g.values[i]);
  assert.notEqual(b, undefined);
  edit(g, b, 3, true); edit(g, a, 3, true); edit(g, a, 3, true);
  assert.equal(g.notes[a], 0);
  edit(g, a, 3);
  assert.equal(g.notes[b], 0); assert.equal(g.values[a], 3);
  undo(g);
  assert.equal(g.notes[b], 1 << 3); assert.equal(g.values[a], 0);
});

test('givens immutable, invalid edits ignored, erase notes and undo', () => {
  const g = fresh(), fixed = g.givens.findIndex(Boolean), empty = g.givens.indexOf(0);
  assert.equal(edit(g, fixed, 2), false);
  assert.equal(edit(g, -1, 2), false);
  edit(g, empty, 2, true); edit(g, empty, 0);
  assert.equal(g.notes[empty], 0);
  undo(g);
  assert.equal(g.notes[empty], 4);
});

test('enhanced influence includes every filled matching digit, excludes notes', () => {
  const g = fresh();
  const i = g.values.findIndex(Boolean), n = g.values[i];
  const sources = g.values.flatMap((v, j) => v === n ? [j] : []);
  assert.deepEqual(influence(g, i, true), new Set(sources.flatMap(j => [j, ...peers[j]])));
  assert.deepEqual(influence(g, i, false), new Set([i, ...peers[i]]));
  const blank = g.values.indexOf(0);
  edit(g, blank, n, true);
  assert.deepEqual(influence(g, i, true), new Set(sources.flatMap(j => [j, ...peers[j]])));
  assert.equal(influence(g, -1, true).size, 0);
  assert.deepEqual(influence(g, blank, true), new Set([blank, ...peers[blank]]));
});

test('completion, finished key, undo and conflict behavior', () => {
  const g = fresh(), solution = solve(g.values).solution;
  for (let i = 0; i < 81; i++) if (!g.givens[i]) edit(g, i, solution[i]);
  assert(complete(g));
  assert.equal(finishedDigits(g).length, 9);
  assert.equal(edit(g, g.givens.indexOf(0), 0), false);
  undo(g);
  assert(!complete(g));
  assert.equal(finishedDigits(g).length, 8);
  const a = g.values.indexOf(0), wrong = g.values[peers[a].find(i => g.values[i])];
  edit(g, a, wrong);
  assert(conflicts(g).has(a));
  assert(!finishedDigits(g).includes(wrong));
});

test('save validates notes/history/sourceId, roundtrips and rejects damaged data', () => {
  const g = fresh(), i = g.values.indexOf(0);
  edit(g, i, 7, true);
  const restored = validateSave(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(restored, g);
  assert.equal(historyId(restored), puzzleId(corpus[0][0]));
  undo(restored);
  assert.equal(restored.notes[i], 0);
  const sid = puzzleId(corpus[0][1]);
  const morphedGame = createGame(transformPuzzle(corpus[0][1]), 0, sid);
  assert.deepEqual(validateSave(JSON.parse(JSON.stringify(morphedGame))), morphedGame);
  assert.equal(historyId(morphedGame), sid);
  assert.throws(() => validateSave({ ...morphedGame, sourceId: 'bad-id' }));
  assert.throws(() => validateSave({ ...g, level: 9 }));
  assert.throws(() => validateSave({ ...g, notes: Array(81).fill(1) }));
  assert.throws(() => validateSave({ ...g, values: Array(81).fill(0) }));
  assert.throws(() => validateSave({ ...g, history: [{}] }));
  assert.throws(() => validateSave(null));
});

test('new game avoids current puzzle by raw string or sourceId in every tier', () => {
  for (let d = 0; d < 5; d++) {
    const p = choosePuzzle(corpus, d, corpus[d][0]);
    assert.notEqual(p, corpus[d][0]);
    assert(corpus[d].includes(p));
    assert.equal(createGame(p, d).level, d);
    const p2 = choosePuzzle([corpus[d].slice(0, 2)], 0, puzzleId(corpus[d][0]));
    assert.equal(p2, corpus[d][1]);
  }
});

test('undo history remains bounded and exportable', () => {
  const g = fresh(), i = g.values.indexOf(0);
  for (let k = 0; k < 320; k++) edit(g, i, 1, true);
  assert.equal(g.history.length, 300);
  assert.deepEqual(validateSave(g), g);
});

test('offline cache references existing local resources and manifest icons exist', () => {
  const root = new URL('../', import.meta.url), sw = fs.readFileSync(new URL('sw.js', root), 'utf8');
  for (const p of [...sw.matchAll(/'\.\/([^']*)'/g)].map(m => m[1])) assert(fs.existsSync(new URL(p || 'index.html', root)), p);
  const manifest = JSON.parse(fs.readFileSync(new URL('manifest.webmanifest', root)));
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) assert(fs.existsSync(new URL(icon.src, root)));
});

test('played IDs never repeat and exhausted tier returns null', () => {
  const mini = [[...corpus[0].slice(0, 3)]];
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const p = choosePuzzle(mini, 0, null, seen);
    assert(p);
    assert(!seen.has(puzzleId(p)));
    seen.add(puzzleId(p));
  }
  assert.equal(choosePuzzle(mini, 0, null, seen), null);
  assert.deepEqual(validateSeen(JSON.parse(JSON.stringify([...seen]))), seen);
  assert.throws(() => validateSeen(['bad']));
});

test('stable history identifiers are collision-free across the complete corpus', () => {
  const all = corpus.flat();
  assert.equal(new Set(all.map(puzzleId)).size, new Set(all).size);
});
