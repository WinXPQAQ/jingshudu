import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  createGame, edit, undo, clearColor, promoteColor, colorCount, validateSave,
} from '../core.mjs';

const corpus = JSON.parse(fs.readFileSync(new URL('../puzzles.json', import.meta.url)));
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('branch colors: edit, recolor, clearColor, promoteColor, and full undo support', () => {
  const g = createGame(corpus[3][0], 3);
  const blanks = [];
  for (let i = 0; i < 81 && blanks.length < 4; i++) if (!g.givens[i]) blanks.push(i);
  const [a, b, c, d] = blanks;

  // Fill confirmed (0), blue (1), blue (1), orange (2)
  assert.equal(edit(g, a, 1, false, 0), true);
  assert.equal(edit(g, b, 2, false, 1), true);
  assert.equal(edit(g, c, 3, false, 1), true);
  assert.equal(edit(g, d, 4, false, 2), true);
  assert.equal(colorCount(g, 1), 2);
  assert.equal(colorCount(g, 2), 1);
  assert.equal(colorCount(g, 3), 0);

  // Recoloring an already filled cell with same digit but different color succeeds
  assert.equal(edit(g, a, 1, false, 1), true);
  assert.equal(g.marks[a], 1);
  assert.equal(edit(g, a, 1, false, 1), false); // same digit + same color is no-op
  undo(g);
  assert.equal(g.marks[a], 0);

  // clearColor clears only blue (1) and is undoable
  assert.equal(clearColor(g, 1), 2);
  assert.equal(g.values[a], 1);
  assert.equal(g.values[b], 0);
  assert.equal(g.marks[b], 0);
  assert.equal(g.values[c], 0);
  assert.equal(g.marks[c], 0);
  assert.equal(g.values[d], 4);
  assert.equal(g.marks[d], 2);
  assert.equal(clearColor(g, 1), 0);

  undo(g);
  assert.equal(g.values[b], 2);
  assert.equal(g.marks[b], 1);
  assert.equal(g.values[c], 3);
  assert.equal(g.marks[c], 1);

  // promoteColor turns blue (1) to default confirmed (0), keeps orange (2), and is undoable
  assert.equal(promoteColor(g, 1), 2);
  assert.equal(g.values[b], 2);
  assert.equal(g.marks[b], 0);
  assert.equal(g.values[c], 3);
  assert.equal(g.marks[c], 0);
  assert.equal(g.marks[d], 2);
  assert.equal(colorCount(g, 1), 0);

  undo(g);
  assert.equal(g.marks[b], 1);
  assert.equal(g.marks[c], 1);
});

test('validateSave accepts legacy saves without marks and rejects invalid marks', () => {
  const g = createGame(corpus[4][0], 4);
  const blank = g.givens.indexOf(0);
  const fixed = g.givens.findIndex(Boolean);
  edit(g, blank, 5, false, 2);

  // Strip marks from root, history, and checkpoint to simulate legacy v0.4.0/0.3.x save
  const legacy = JSON.parse(JSON.stringify(g));
  delete legacy.marks;
  legacy.history.forEach(s => delete s.marks);
  legacy.checkpoint = { values: [...legacy.values], notes: [...legacy.notes] };
  const loaded = validateSave(legacy);
  assert.deepEqual(loaded.marks, Array(81).fill(0));
  assert.deepEqual(loaded.checkpoint.marks, Array(81).fill(0));

  // Invalid marks rejected: out-of-range, on given cell, on empty cell
  const badRange = JSON.parse(JSON.stringify(g));
  badRange.marks[blank] = 9;
  assert.throws(() => validateSave(badRange));

  const badGiven = JSON.parse(JSON.stringify(g));
  badGiven.marks[fixed] = 1;
  assert.throws(() => validateSave(badGiven));

  const empty2 = g.givens.findIndex((v, i) => !v && i !== blank);
  const badEmpty = JSON.parse(JSON.stringify(g));
  badEmpty.marks[empty2] = 1;
  assert.throws(() => validateSave(badEmpty));
});

test('DOM color bar: swatch selection, mark rendering, clearColor + undo, promoteColor, and reload', async () => {
  const dom = new JSDOM(html, { url: 'https://sudoku.test/' });
  for (const key of ['window', 'document', 'localStorage', 'navigator']) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
  }
  globalThis.fetch = async () => ({ ok: true, json: async () => corpus });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

  await import('../app.mjs?coloring-test=1');
  await new Promise(r => setTimeout(r, 30));

  const $ = id => document.getElementById(id);
  const saved = () => JSON.parse(localStorage.getItem('jingsudoku-web-v1'));
  const cell = i => document.querySelector(`[data-index="${i}"]`);
  const key = n => document.querySelector(`[aria-label="输入 ${n}"]`);
  const swatch = c => document.querySelector(`[data-color="${c}"]`);

  // Default pen is 0: promote/clear hidden
  assert.equal($('keypad').dataset.pen, '0');
  assert.equal($('promote-color').hidden, true);
  assert.equal($('clear-color').hidden, true);

  // Switch to Indigo (1)
  swatch(1).click();
  assert.equal($('keypad').dataset.pen, '1');
  assert.equal($('promote-color').hidden, false);
  assert.equal($('clear-color').hidden, false);
  assert.equal($('clear-color').disabled, true);

  const g0 = saved();
  const blanks = [];
  for (let i = 0; i < 81 && blanks.length < 3; i++) if (!g0.givens[i]) blanks.push(i);
  const [a, b, c] = blanks;

  // Fill 2 cells in Indigo (1) and 1 cell in Ochre (2)
  cell(a).click(); key(1).click();
  cell(b).click(); key(2).click();
  assert(cell(a).classList.contains('mark-1'));
  assert(cell(b).classList.contains('mark-1'));
  assert.equal($('clear-color').disabled, false);
  assert.equal($('clear-color').textContent, '清此色 (2)');

  swatch(2).click();
  cell(c).click(); key(3).click();
  assert(cell(c).classList.contains('mark-2'));

  // Clear Indigo (1): clears a & b, preserves c (Ochre), undo brings back a & b
  swatch(1).click();
  $('clear-color').click();
  assert.equal(saved().values[a], 0);
  assert.equal(saved().values[b], 0);
  assert.equal(saved().values[c], 3);
  assert.equal(saved().marks[c], 2);

  $('undo').click();
  assert.equal(saved().values[a], 1);
  assert.equal(saved().marks[a], 1);
  assert.equal(saved().values[b], 2);
  assert.equal(saved().marks[b], 1);

  // Promote Indigo (1) to default confirmed (0)
  $('promote-color').click();
  assert.equal(saved().values[a], 1);
  assert.equal(saved().marks[a], 0);
  assert(!cell(a).classList.contains('mark-1'));
  assert.equal(saved().marks[c], 2);

  // Starting a new game resets pen back to default (0)
  $('new-game').click();
  document.querySelector('[data-level="3"]').click();
  assert.equal($('keypad').dataset.pen, '0');
  assert.equal($('clear-color').hidden, true);

  dom.window.close();
});
