// Independent JavaScript corpus verifier:
// - Verifies unique solution for every puzzle
// - Verifies global solution uniqueness across all 5 tiers (0 shared solutions)
// - Verifies Tier 0 is basic-solvable (bf=0) yet NOT solvable by pure singles alone
// - Verifies Tiers 1-2 require non-basic logic and have binaryFloor === 1
// - Verifies Tiers 3-4 have NO zero- or one-branch bivalue shortcut (checking BOTH branches)
// - Verifies spatial clue uniformity (guards against corner/position bias regressions)
import fs from 'node:fs';
import { peers } from '../core.mjs';

const units = [];
for (let r = 0; r < 9; r++) units.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) units.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
for (let b = 0; b < 9; b++) units.push(Array.from({ length: 9 }, (_, j) => (Math.floor(b / 3) * 3 + Math.floor(j / 3)) * 9 + (b % 3) * 3 + (j % 3)));

const bits = new Uint8Array(1024);
for (let i = 1; i < 1024; i++) bits[i] = bits[i >> 1] + (i & 1);
const bx = i => Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3);

function solveInternal(puzzle, limit = 2) {
  const v = Uint8Array.from(puzzle, Number);
  const row = new Uint16Array(9), col = new Uint16Array(9), box = new Uint16Array(9);
  for (let i = 0; i < 81; i++) {
    if (v[i]) {
      const bit = 1 << v[i];
      const r = Math.floor(i / 9), c = i % 9, b = bx(i);
      if ((row[r] | col[c] | box[b]) & bit) return { count: 0, solution: null };
      row[r] |= bit; col[c] |= bit; box[b] |= bit;
    }
  }
  let solution = null;
  function dfs() {
    let at = -1, mask = 0, best = 10;
    for (let i = 0; i < 81; i++) {
      if (!v[i]) {
        const m = 1022 & ~(row[Math.floor(i / 9)] | col[i % 9] | box[bx(i)]);
        const size = bits[m];
        if (!size) return 0;
        if (size < best) { at = i; mask = m; best = size; if (size === 1) break; }
      }
    }
    if (at < 0) {
      if (!solution) solution = Array.from(v).join('');
      return 1;
    }
    let total = 0;
    const r = Math.floor(at / 9), c = at % 9, b = bx(at);
    while (mask) {
      const m = mask & -mask;
      mask ^= m;
      v[at] = 31 - Math.clz32(m);
      row[r] |= m; col[c] |= m; box[b] |= m;
      total += dfs();
      row[r] ^= m; col[c] ^= m; box[b] ^= m;
      if (total >= limit) break;
    }
    v[at] = 0;
    return Math.min(total, limit);
  }
  return { count: dfs(), solution };
}

export function solutions(puzzle, limit = 2) {
  return solveInternal(puzzle, limit).count;
}

export function solveUnique(puzzle) {
  const res = solveInternal(puzzle, 2);
  return res.count === 1 ? res.solution : null;
}

export function state(puzzle) {
  const v = Uint8Array.from(puzzle, Number);
  const m = new Uint16Array(81);
  for (let i = 0; i < 81; i++) {
    if (!v[i]) {
      m[i] = 1022;
      for (const j of peers[i]) m[i] &= ~(1 << v[j]);
    }
  }
  return { v, m };
}

function put(s, i, d) {
  s.v[i] = d;
  s.m[i] = 0;
  for (const j of peers[i]) s.m[j] &= ~(1 << d);
}

export function propagateSinglesOnly(s) {
  const { v, m } = s;
  for (;;) {
    let progressed = false;
    for (let i = 0; i < 81; i++) {
      if (!v[i]) {
        if (!m[i]) return -1;
        if (bits[m[i]] === 1) { put(s, i, 31 - Math.clz32(m[i])); progressed = true; }
      }
    }
    if (progressed) continue;
    for (const u of units) {
      let occupied = 0;
      for (const i of u) {
        if (v[i]) {
          if (occupied & (1 << v[i])) return -1;
          occupied |= 1 << v[i];
        }
      }
      for (let d = 1; d <= 9; d++) {
        if (!(occupied & (1 << d))) {
          let n = 0, at = -1;
          for (const i of u) if (m[i] & (1 << d)) { n++; at = i; }
          if (!n) return -1;
          if (n === 1) { put(s, at, d); progressed = true; break; }
        }
      }
      if (progressed) break;
    }
    if (progressed) continue;
    return v.every(Boolean) ? 1 : 0;
  }
}

export function propagate(s) {
  const { v, m } = s;
  for (;;) {
    let progressed = false;
    for (let i = 0; i < 81; i++) {
      if (!v[i]) {
        if (!m[i]) return -1;
        if (bits[m[i]] === 1) { put(s, i, 31 - Math.clz32(m[i])); progressed = true; }
      }
    }
    if (progressed) continue;
    for (const u of units) {
      let occupied = 0;
      for (const i of u) {
        if (v[i]) {
          if (occupied & (1 << v[i])) return -1;
          occupied |= 1 << v[i];
        }
      }
      for (let d = 1; d <= 9; d++) {
        if (!(occupied & (1 << d))) {
          let n = 0, at = -1;
          for (const i of u) if (m[i] & (1 << d)) { n++; at = i; }
          if (!n) return -1;
          if (n === 1) { put(s, at, d); progressed = true; break; }
        }
      }
      if (progressed) break;
    }
    if (progressed) continue;
    if (v.every(Boolean)) return 1;
    // Apply one pair elimination then revisit singles (independent operation order vs C++).
    for (const u of units) {
      const pairs = new Map();
      for (const i of u) {
        if (bits[m[i]] === 2) {
          if (!pairs.has(m[i])) pairs.set(m[i], []);
          pairs.get(m[i]).push(i);
        }
      }
      for (const [mask, cells] of pairs) {
        if (cells.length === 2) {
          for (const i of u) {
            if (!cells.includes(i)) {
              const next = m[i] & ~mask;
              if (next !== m[i]) { m[i] = next; progressed = true; }
            }
          }
          if (progressed) break;
        }
      }
      if (progressed) break;
      for (let a = 1; a <= 9 && !progressed; a++) {
        for (let b = a + 1; b <= 9 && !progressed; b++) {
          const mask = (1 << a) | (1 << b);
          const cs = u.filter(i => m[i] & mask);
          if (cs.length === 2 && cs.some(i => m[i] & (1 << a)) && cs.some(i => m[i] & (1 << b))) {
            for (const i of cs) {
              const next = m[i] & mask;
              if (next !== m[i]) { m[i] = next; progressed = true; }
            }
          }
        }
      }
      if (progressed) break;
    }
    if (progressed) continue;
    for (const u of units) {
      for (let d = 1; d <= 9; d++) {
        const cs = u.filter(i => m[i] & (1 << d));
        if (cs.length < 2) continue;
        const targets = peers[cs[0]].filter(i => !u.includes(i) && cs.every(c => peers[c].includes(i)));
        for (const i of targets) {
          if (m[i] & (1 << d)) { m[i] &= ~(1 << d); progressed = true; }
        }
        if (progressed) break;
      }
      if (progressed) break;
    }
    if (!progressed) return 0;
  }
}

export function isSinglesOnly(puzzle) {
  return propagateSinglesOnly(state(puzzle)) === 1;
}

export function hasOneBranchShortcut(puzzle) {
  const base = state(puzzle);
  const status = propagate(base);
  if (status === 1) return true;
  if (status < 0) throw Error('Invalid basic state');
  for (let i = 0; i < 81; i++) {
    if (bits[base.m[i]] === 2) {
      for (let d = 1; d <= 9; d++) {
        if (base.m[i] & (1 << d)) {
          const next = { v: base.v.slice(), m: base.m.slice() };
          put(next, i, d);
          if (propagate(next) === 1) return true;
        }
      }
    }
  }
  return false;
}

export function binaryFloorJS(puzzle) {
  const base = state(puzzle);
  const status = propagate(base);
  if (status < 0) throw Error('Invalid basic state');
  if (status === 1) return 0;
  for (let i = 0; i < 81; i++) {
    if (bits[base.m[i]] === 2) {
      for (let d = 1; d <= 9; d++) {
        if (base.m[i] & (1 << d)) {
          const next = { v: base.v.slice(), m: base.m.slice() };
          put(next, i, d);
          if (propagate(next) === 1) return 1;
        }
      }
    }
  }
  return 2;
}

const CORNER_OUTER3 = {
  TL: [0, 1, 9],
  TR: [7, 8, 17],
  BL: [63, 72, 73],
  BR: [71, 79, 80],
};

export function checkSpatialUniformity(corpus) {
  const summary = [];
  for (let d = 0; d < corpus.length; d++) {
    const arr = corpus[d];
    const n = arr.length;
    const cellCounts = new Uint32Array(81);
    for (const p of arr) for (let i = 0; i < 81; i++) if (p[i] !== '0') cellCounts[i]++;
    const pcts = Array.from(cellCounts, c => +(100 * c / n).toFixed(2));
    const minPct = Math.min(...pcts), maxPct = Math.max(...pcts);
    const corners = {};
    for (const [name, idxs] of Object.entries(CORNER_OUTER3)) {
      const cnt = arr.filter(p => idxs.every(i => p[i] === '0')).length;
      corners[name] = +(100 * cnt / n).toFixed(2);
    }
    const cVals = Object.values(corners);
    const cornerSpread = +(Math.max(...cVals) - Math.min(...cVals)).toFixed(2);
    if (n >= 500) {
      if (minPct < 15 || maxPct > 45) throw Error(`Spatial clue skew in tier ${d}: [${minPct}%, ${maxPct}%]`);
      if (cornerSpread > 10) throw Error(`Corner outer-3 skew in tier ${d}: ${JSON.stringify(corners)}`);
    }
    summary.push({ tier: d, minCellCluePct: minPct, maxCellCluePct: maxPct, cornerOuter3EmptyPct: corners, cornerSpreadPct: cornerSpread });
  }
  return summary;
}

if (process.argv[1]?.endsWith('verify-corpus.mjs')) {
  const file = process.argv[2] || 'puzzles.json';
  const shard = Number(process.argv[3] || 0);
  const shards = Number(process.argv[4] || 1);
  const reportOut = process.argv[5] || '';
  const corpus = JSON.parse(fs.readFileSync(file, 'utf8'));
  let checked = 0, high = 0;
  const seenSolutions = new Set();
  const tierFloorCounts = Array.from({ length: 5 }, () => ({ 0: 0, 1: 0, 2: 0 }));

  for (let d = 0; d < 5; d++) {
    for (let i = shard; i < corpus[d].length; i += shards) {
      const p = corpus[d][i];
      const sol = solveUnique(p);
      if (!sol) throw Error(`Nonunique ${d}:${i}`);
      if (seenSolutions.has(sol)) throw Error(`Duplicate solution ${d}:${i}`);
      seenSolutions.add(sol);
      const bf = binaryFloorJS(p);
      tierFloorCounts[d][bf]++;
      if (d === 0) {
        if (bf !== 0) throw Error(`Tier 0 not basic-solvable ${d}:${i}`);
        if (isSinglesOnly(p)) throw Error(`Tier 0 solved by pure singles ${d}:${i}`);
      } else if (d === 1 || d === 2) {
        if (bf !== 1) throw Error(`Tier ${d} expected binaryFloor=1 got ${bf} at ${d}:${i}`);
      } else {
        if (bf !== 2) throw Error(`High-tier shortcut (${bf}) at ${d}:${i} ${p}`);
        high++;
      }
      checked++;
      if (checked % 2000 === 0) console.error(JSON.stringify({ shard, checked, high, uniqueSolutions: seenSolutions.size }));
    }
  }

  const spatial = shards === 1 ? checkSpatialUniformity(corpus) : null;
  const result = {
    totalChecked: checked,
    uniqueSolutionsVerified: seenSolutions.size,
    highTierChecked: high,
    tierBinaryFloors: tierFloorCounts,
    spatialUniformity: spatial,
    status: 'passed',
  };
  if (reportOut) fs.writeFileSync(reportOut, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
}
