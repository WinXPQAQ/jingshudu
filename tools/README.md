# 10,000-puzzle independent corpus generation and verification (v0.4.0)

## Reproducible algorithm

Compile `tools/corpus.cpp` (portable C++17, zero external dependencies):

```sh
# Linux
g++ -std=c++17 -O3 -pthread tools/corpus.cpp -o /tmp/corpus
# macOS (if default SDK conflicts with CLT linker, add -isysroot /Library/Developer/CommandLineTools/SDKs/MacOSX.sdk)
g++ -std=c++17 -O3 -pthread -isysroot /Library/Developer/CommandLineTools/SDKs/MacOSX.sdk tools/corpus.cpp -o /tmp/corpus
```

Self-test full-group solution canonicalization invariance:

```sh
/tmp/corpus selftest
```

Generate a fresh corpus with zero seed files and zero clue-set mutation/cloning:

```sh
/tmp/corpus generate 2000 20261204 12 /tmp/jingshudu-raw
python3 tools/merge-corpus.py --per-tier 2000 --version 0.4.0 --seeds 20261204 --output /tmp/jingshudu-merged /tmp/jingshudu-raw
node tools/verify-corpus.mjs /tmp/jingshudu-merged/puzzles.json 0 1 /tmp/jingshudu-merged/independent-verification.json
```

### Zero-cloning & exact canonical solution deduplication

- Every candidate puzzle is created from an independent random terminal board (`fresh_board`) followed by uniform random-order uniqueness-preserving minimal clue removal (`dig_minimal`).
- Every accepted puzzle's 81-cell unique solution is reduced to its **exact min-lex canonical form** over the full Sudoku symmetry group (`2 × 6^4 × 6^4 × 9!`: transpose, band/stack permutations, within-band/stack row/col permutations, and digit relabeling).
- Global deduplication across all 5 tiers enforces `uniqueCanonicalSolutionsGlobal === totalPuzzles` (no two puzzles in the entire bank share an isomorphic solution).

### 23 pure-logic techniques & 5-tier joint rating

The solver checks every deduction against the independently enumerated unique solution (`sound == true`, zero uniqueness-rectangle assumptions):

- **Band 0 (Basic)**: Naked/Hidden Single (weight 2), Locked Candidates (15), Naked Pair (25), Hidden Pair (35)
- **Band 1 (Intermediate)**: Naked/Hidden Triple (55/70), Naked/Hidden Quad (90/110), X-Wing (120), Skyscraper (120), 2-String Kite (130), Empty Rectangle (140)
- **Band 2 (Wings & Fish)**: W-Wing (170), XY-Wing (180), XYZ-Wing (200), Finned X-Wing (190), Swordfish (240)
- **Band 3 (Short/Medium Chains)**: X-Chain 3–6 strong links (260), XY-Chain len 4–5 (280), General AIC 2–3 strong links Type 1/2 (300), Jellyfish (340)
- **Band 4 (Deep Chains)**: XY-Chain len 6–12 (420), General AIC 4–7 strong links Type 1/2 (460)

Combined with `binaryFloor` (0 = solved by basic alone; 1 = some single correct bivalue branch finishes under basic; 2 = no 0/1-branch shortcut):

- **Tier 0 (难)**: `binaryFloor == 0`, requires at least Locked/Pair (rejects pure singles), `nonSingle >= 2`, `score ∈ [150, 280]`
- **Tier 1 (很难)**: `binaryFloor == 1`, `maxBand == 1`, `nonBasic >= 1`, `score ∈ [260, 580]`
- **Tier 2 (非常难)**: `binaryFloor == 1`, `maxBand ∈ {2, 3}`, `nonBasic >= 2`, `score ∈ [550, 1400]`
- **Tier 3 (超级难)**: `binaryFloor >= 2`, `maxBand >= 2`, `nonBasic >= 3`, `highSteps >= 2`, `score ∈ [1000, 2600)`
- **Tier 4 (无敌难)**: `binaryFloor >= 2`, `maxBand == 4`, `chainSteps >= 3`, `deepSteps >= 1`, `score >= 2800`

## Independent verification

`tools/verify-corpus.mjs` independently checks:
1. Unique solution for all 10,000 puzzles and global uniqueness of all 10,000 solutions.
2. Tier 0 is basic-solvable yet NOT solvable by pure singles alone.
3. Tiers 1–2 have `binaryFloor === 1`; Tiers 3–4 have `binaryFloor === 2` (testing BOTH branches of every bivalue cell at the basic fixed point).
4. Spatial uniformity: every cell clue rate in every tier lies in `[15%, 45%]`, and corner outer-3-empty spread across `TL/TR/BL/BR` is `<= 10%`.
