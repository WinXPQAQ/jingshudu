import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformPuzzle } from '../core.mjs';
import { solutions, hasOneBranchShortcut, binaryFloorJS, isSinglesOnly } from '../tools/verify-corpus.mjs';

const fixtures = JSON.parse(fs.readFileSync(new URL('./rating-fixtures.json', import.meta.url)));

for (const f of fixtures) {
  test(`rating threshold & invariance regression: ${f.label}`, () => {
    assert.equal(solutions(f.puzzle), 1);
    assert.equal(binaryFloorJS(f.puzzle), f.binaryFloor);
    assert.equal(hasOneBranchShortcut(f.puzzle), f.binaryFloor < 2);
    if (f.label === 'rejected-singles-only') {
      assert.equal(f.finalTier, -1);
      assert.equal(isSinglesOnly(f.puzzle), true);
    } else if (f.finalTier === 0) {
      assert.equal(isSinglesOnly(f.puzzle), false);
      assert.equal(binaryFloorJS(f.puzzle), 0);
    } else if (f.finalTier === 1 || f.finalTier === 2) {
      assert.equal(binaryFloorJS(f.puzzle), 1);
    } else if (f.finalTier >= 3) {
      assert.equal(binaryFloorJS(f.puzzle), 2);
      assert.equal(hasOneBranchShortcut(f.puzzle), false);
    }
    // Verify runtime isomorphism transform preserves uniqueness & binary floor
    const morphed = transformPuzzle(f.puzzle);
    assert.equal(solutions(morphed), 1);
    assert.equal(binaryFloorJS(morphed), f.binaryFloor);
  });
}
