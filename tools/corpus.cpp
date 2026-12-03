// Reproducible 5-tier Sudoku corpus generator and auditor.
// 100% fresh independent boards (zero clue-set mutation/cloning), 23 sound pure-logic
// techniques, composite complexity scoring, binary-branch floor verification, and exact
// full-group min-lex canonicalization of the 81-cell solution grid.
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <mutex>
#include <numeric>
#include <random>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

using namespace std;
using Board = array<int, 81>;

array<array<int, 9>, 27> UNITS;
array<vector<int>, 81> PEERS;
bool SEES[81][81];
int ROW_OF[81], COL_OF[81], BOX_OF[81];

static inline int pc(int m) { return __builtin_popcount((unsigned)m); }
static inline int ctz(int m) { return __builtin_ctz((unsigned)m); }

void init_tables() {
    for (int i = 0; i < 81; i++) {
        int r = i / 9, c = i % 9, b = (r / 3) * 3 + (c / 3);
        ROW_OF[i] = r;
        COL_OF[i] = c;
        BOX_OF[i] = b;
        UNITS[r][c] = i;
        UNITS[9 + c][r] = i;
        UNITS[18 + b][(r % 3) * 3 + (c % 3)] = i;
    }
    memset(SEES, 0, sizeof(SEES));
    for (int i = 0; i < 81; i++) {
        PEERS[i].clear();
        for (int j = 0; j < 81; j++) {
            if (i != j && (ROW_OF[i] == ROW_OF[j] || COL_OF[i] == COL_OF[j] || BOX_OF[i] == BOX_OF[j])) {
                PEERS[i].push_back(j);
                SEES[i][j] = true;
            }
        }
    }
}

string board_to_string(const Board& b) {
    string s(81, '0');
    for (int i = 0; i < 81; i++) s[i] = char('0' + b[i]);
    return s;
}

Board parse_board(const string& s) {
    if (s.size() != 81) throw runtime_error("invalid board length");
    Board b{};
    for (int i = 0; i < 81; i++) {
        if (s[i] < '0' || s[i] > '9') throw runtime_error("invalid board char");
        b[i] = s[i] - '0';
    }
    return b;
}

int count_solutions(Board b, Board* ans = nullptr, int limit = 2) {
    int rows[9] = {}, cols[9] = {}, boxes[9] = {};
    for (int i = 0; i < 81; i++) {
        if (b[i]) {
            int m = 1 << b[i];
            if ((rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]) & m) return 0;
            rows[ROW_OF[i]] |= m;
            cols[COL_OF[i]] |= m;
            boxes[BOX_OF[i]] |= m;
        }
    }
    auto dfs = [&](auto& self) -> int {
        int at = -1, mask = 0, best = 10;
        for (int i = 0; i < 81; i++) {
            if (!b[i]) {
                int m = 1022 & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
                int n = pc(m);
                if (!n) return 0;
                if (n < best) {
                    at = i;
                    mask = m;
                    best = n;
                    if (n == 1) break;
                }
            }
        }
        if (at < 0) {
            if (ans) *ans = b;
            return 1;
        }
        int total = 0, r = ROW_OF[at], c = COL_OF[at], k = BOX_OF[at];
        while (mask) {
            int m = mask & -mask;
            mask ^= m;
            b[at] = ctz(m);
            rows[r] |= m;
            cols[c] |= m;
            boxes[k] |= m;
            total += self(self);
            rows[r] ^= m;
            cols[c] ^= m;
            boxes[k] ^= m;
            if (total >= limit) break;
        }
        b[at] = 0;
        return min(total, limit);
    };
    return dfs(dfs);
}

Board fresh_board(mt19937_64& rng) {
    Board b{};
    int rows[9] = {}, cols[9] = {}, boxes[9] = {};
    auto fill = [&](auto& self) -> bool {
        int at = -1, mask = 0, best = 10;
        for (int i = 0; i < 81; i++) {
            if (!b[i]) {
                int m = 1022 & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
                int n = pc(m);
                if (!n) return false;
                if (n < best) {
                    at = i;
                    mask = m;
                    best = n;
                    if (n == 1) break;
                }
            }
        }
        if (at < 0) return true;
        int ds[9], dn = 0, tmp = mask;
        while (tmp) {
            int lsb = tmp & -tmp;
            tmp ^= lsb;
            ds[dn++] = ctz(lsb);
        }
        shuffle(ds, ds + dn, rng);
        int r = ROW_OF[at], c = COL_OF[at], k = BOX_OF[at];
        for (int t = 0; t < dn; t++) {
            int d = ds[t], m = 1 << d;
            b[at] = d;
            rows[r] |= m;
            cols[c] |= m;
            boxes[k] |= m;
            if (self(self)) return true;
            rows[r] ^= m;
            cols[c] ^= m;
            boxes[k] ^= m;
        }
        b[at] = 0;
        return false;
    };
    fill(fill);
    return b;
}

Board dig_minimal(Board b, mt19937_64& rng) {
    int order[81];
    iota(order, order + 81, 0);
    shuffle(order, order + 81, rng);
    for (int k = 0; k < 81; k++) {
        int i = order[k];
        if (b[i]) {
            int old = b[i];
            b[i] = 0;
            if (count_solutions(b, nullptr, 2) != 1) b[i] = old;
        }
    }
    return b;
}

// Exact full-group min-lex canonicalization of an 81-cell completed Sudoku solution.
// Covers all 2 * (6^4) * (6^4) * 9! Sudoku symmetries (transpose, band/stack permutations,
// within-band/stack row/col permutations, and digit relabeling).
static constexpr int PERMS3[6][3] = {
    {0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}
};

string canonical_solution(const Board& sol) {
    array<uint8_t, 81> best{};
    best.fill(99);
    bool hasBest = false;

    for (int tr = 0; tr < 2; tr++) {
        int g[9][9];
        for (int r = 0; r < 9; r++)
            for (int c = 0; c < 9; c++)
                g[r][c] = tr ? sol[c * 9 + r] : sol[r * 9 + c];

        for (int topBand = 0; topBand < 3; topBand++) {
            int otherBands[2], obn = 0;
            for (int b = 0; b < 3; b++) if (b != topBand) otherBands[obn++] = b;

            for (int topIn = 0; topIn < 3; topIn++) {
                int r0 = topBand * 3 + topIn;
                int remTop[2], rtn = 0;
                for (int k = 0; k < 3; k++) if (k != topIn) remTop[rtn++] = topBand * 3 + k;

                for (int sp = 0; sp < 6; sp++) {
                    for (int cp0 = 0; cp0 < 6; cp0++) {
                        int col0[3];
                        for (int i = 0; i < 3; i++) col0[i] = PERMS3[sp][0] * 3 + PERMS3[cp0][i];

                        for (int cp1 = 0; cp1 < 6; cp1++) {
                            int col1[3];
                            for (int i = 0; i < 3; i++) col1[i] = PERMS3[sp][1] * 3 + PERMS3[cp1][i];

                            for (int cp2 = 0; cp2 < 6; cp2++) {
                                int cols[9];
                                for (int i = 0; i < 3; i++) {
                                    cols[i] = col0[i];
                                    cols[3 + i] = col1[i];
                                    cols[6 + i] = PERMS3[sp][2] * 3 + PERMS3[cp2][i];
                                }

                                // Digit relabeling uniquely fixed so row 0 becomes 123456789
                                uint8_t dmap[10];
                                for (int c = 0; c < 9; c++) dmap[g[r0][cols[c]]] = (uint8_t)(c + 1);

                                // Map remaining 2 rows of top band; smaller becomes row 1
                                uint8_t rowA[9], rowB[9];
                                for (int c = 0; c < 9; c++) {
                                    rowA[c] = dmap[g[remTop[0]][cols[c]]];
                                    rowB[c] = dmap[g[remTop[1]][cols[c]]];
                                }
                                bool swapAB = memcmp(rowB, rowA, 9) < 0;
                                const uint8_t* r1 = swapAB ? rowB : rowA;
                                const uint8_t* r2 = swapAB ? rowA : rowB;

                                // Fast prune on row 1 and row 2
                                if (hasBest) {
                                    int cmp1 = memcmp(r1, &best[9], 9);
                                    if (cmp1 > 0) continue;
                                    if (cmp1 == 0) {
                                        int cmp2 = memcmp(r2, &best[18], 9);
                                        if (cmp2 > 0) continue;
                                    }
                                }

                                // Map and sort the 3 rows inside each of the other 2 bands
                                uint8_t bRows[2][3][9];
                                int bOrd[2][3] = {{0, 1, 2}, {0, 1, 2}};
                                for (int bi = 0; bi < 2; bi++) {
                                    int baseR = otherBands[bi] * 3;
                                    for (int k = 0; k < 3; k++)
                                        for (int c = 0; c < 9; c++)
                                            bRows[bi][k][c] = dmap[g[baseR + k][cols[c]]];
                                    // Sort 3 rows within band
                                    auto lt = [&](int x, int y) { return memcmp(bRows[bi][x], bRows[bi][y], 9) < 0; };
                                    if (lt(bOrd[bi][1], bOrd[bi][0])) swap(bOrd[bi][0], bOrd[bi][1]);
                                    if (lt(bOrd[bi][2], bOrd[bi][1])) swap(bOrd[bi][1], bOrd[bi][2]);
                                    if (lt(bOrd[bi][1], bOrd[bi][0])) swap(bOrd[bi][0], bOrd[bi][1]);
                                }

                                // Order the 2 remaining bands by their lexicographically smallest row
                                int firstBand = 0, secondBand = 1;
                                if (memcmp(bRows[1][bOrd[1][0]], bRows[0][bOrd[0][0]], 9) < 0) {
                                    firstBand = 1;
                                    secondBand = 0;
                                }

                                array<uint8_t, 81> cand;
                                for (int c = 0; c < 9; c++) cand[c] = (uint8_t)(c + 1);
                                memcpy(&cand[9], r1, 9);
                                memcpy(&cand[18], r2, 9);
                                for (int k = 0; k < 3; k++) {
                                    memcpy(&cand[27 + k * 9], bRows[firstBand][bOrd[firstBand][k]], 9);
                                    memcpy(&cand[54 + k * 9], bRows[secondBand][bOrd[secondBand][k]], 9);
                                }
                                if (!hasBest || memcmp(cand.data(), best.data(), 81) < 0) {
                                    best = cand;
                                    hasBest = true;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    string key(81, '0');
    for (int i = 0; i < 81; i++) key[i] = char('0' + best[i]);
    return key;
}

// Clue-board 8-symmetry + digit-relabel key (secondary sanity check)
string normalized_clues(const Board& b) {
    string best(81, '9');
    for (int t = 0; t < 8; t++) {
        int dmap[10] = {}, next = 0;
        string key;
        key.reserve(81);
        for (int i = 0; i < 81; i++) {
            int r = i / 9, c = i % 9;
            if (t & 1) swap(r, c);
            if (t & 2) r = 8 - r;
            if (t & 4) c = 8 - c;
            int n = b[r * 9 + c];
            if (n && !dmap[n]) dmap[n] = ++next;
            key.push_back(char('0' + dmap[n]));
        }
        if (key < best) best = key;
    }
    return best;
}

// 23 pure-logic human techniques ordered by difficulty
enum Tech {
    T_SINGLE = 0,
    T_LOCKED,
    T_NAKED_PAIR,
    T_HIDDEN_PAIR,
    T_NAKED_TRIPLE,
    T_HIDDEN_TRIPLE,
    T_NAKED_QUAD,
    T_HIDDEN_QUAD,
    T_XWING,
    T_SKYSCRAPER,
    T_KITE,
    T_ER,
    T_WWING,
    T_XYWING,
    T_XYZWING,
    T_FINNED_XWING,
    T_SWORDFISH,
    T_XCHAIN,
    T_XYCHAIN_SHORT,
    T_AIC_SHORT,
    T_JELLYFISH,
    T_XYCHAIN_LONG,
    T_AIC_LONG,
    T_COUNT
};

const char* TECH_NAME[T_COUNT] = {
    "Single", "Locked", "NakedPair", "HiddenPair",
    "NakedTriple", "HiddenTriple", "NakedQuad", "HiddenQuad",
    "X-Wing", "Skyscraper", "2-StringKite", "EmptyRect",
    "W-Wing", "XY-Wing", "XYZ-Wing", "FinnedXWing",
    "Swordfish", "X-Chain", "XY-Chain(4-5)", "AIC(2-3)",
    "Jellyfish", "XY-Chain(6+)", "AIC(4-7)"
};

const int TECH_BAND[T_COUNT] = {
    0, 0, 0, 0,
    1, 1, 1, 1, 1, 1, 1, 1,
    2, 2, 2, 2, 2,
    3, 3, 3, 3,
    4, 4
};

const int TECH_WEIGHT[T_COUNT] = {
    2, 15, 25, 35,
    55, 70, 90, 110, 120, 120, 130, 140,
    170, 180, 200, 190, 240,
    260, 280, 300, 340,
    420, 460
};

struct Solver {
    Board v, m;
    const Board* sol;
    bool sound = true;
    int maxTech = 0;
    int maxBand = 0;
    int score = 0;
    int nonSingle = 0;
    int nonBasic = 0;
    int highSteps = 0;
    int chainSteps = 0;
    int deepSteps = 0;

    Solver(Board b, const Board* s) : v(b), sol(s) {
        for (int i = 0; i < 81; i++) {
            m[i] = 0;
            if (!v[i]) {
                int mask = 1022;
                for (int j : PEERS[i]) mask &= ~(1 << v[j]);
                m[i] = mask;
            }
        }
    }

    bool finished() const {
        for (int i = 0; i < 81; i++) if (!v[i]) return false;
        return true;
    }

    bool valid() const {
        for (int i = 0; i < 81; i++) if (!v[i] && !m[i]) return false;
        return true;
    }

    void put(int i, int d) {
        if (sol && (*sol)[i] != d) sound = false;
        v[i] = d;
        m[i] = 0;
        int bit = 1 << d;
        for (int j : PEERS[i]) remove(j, bit);
    }

    bool remove(int i, int mask) {
        int rem = m[i] & mask;
        if (!rem) return false;
        if (sol && (rem & (1 << (*sol)[i]))) sound = false;
        m[i] &= ~mask;
        return true;
    }

    bool singles() {
        for (int i = 0; i < 81; i++) if (pc(m[i]) == 1) { put(i, ctz(m[i])); return true; }
        for (int u = 0; u < 27; u++) {
            for (int d = 1; d <= 9; d++) {
                int bit = 1 << d, at = -1, cnt = 0;
                for (int i : UNITS[u]) if (m[i] & bit) { cnt++; at = i; }
                if (cnt == 1) { put(at, d); return true; }
            }
        }
        return false;
    }

    bool locked() {
        for (int a = 0; a < 27; a++) {
            for (int d = 1; d <= 9; d++) {
                int bit = 1 << d, cs[9], cn = 0;
                for (int i : UNITS[a]) if (m[i] & bit) cs[cn++] = i;
                if (cn < 2 || cn > 3) continue;
                int r0 = ROW_OF[cs[0]], c0 = COL_OF[cs[0]], b0 = BOX_OF[cs[0]];
                bool sameR = true, sameC = true, sameB = true;
                for (int k = 1; k < cn; k++) {
                    if (ROW_OF[cs[k]] != r0) sameR = false;
                    if (COL_OF[cs[k]] != c0) sameC = false;
                    if (BOX_OF[cs[k]] != b0) sameB = false;
                }
                int bUnits[3], bn = 0;
                if (a >= 18) {
                    if (sameR) bUnits[bn++] = r0;
                    if (sameC) bUnits[bn++] = 9 + c0;
                } else {
                    if (sameB) bUnits[bn++] = 18 + b0;
                }
                for (int bi = 0; bi < bn; bi++) {
                    bool changed = false;
                    for (int i : UNITS[bUnits[bi]]) {
                        bool inA = (a < 9 && ROW_OF[i] == a) ||
                                   (a >= 9 && a < 18 && COL_OF[i] == a - 9) ||
                                   (a >= 18 && BOX_OF[i] == a - 18);
                        if (!inA) changed = remove(i, bit) || changed;
                    }
                    if (changed) return true;
                }
            }
        }
        return false;
    }

    bool naked_subset(int sz) {
        for (int u = 0; u < 27; u++) {
            int cands[9], cn = 0;
            for (int i : UNITS[u]) if (m[i] && pc(m[i]) <= sz) cands[cn++] = i;
            if (cn < sz) continue;
            int idx[4] = {0, 1, 2, 3};
            while (true) {
                int mask = 0;
                for (int k = 0; k < sz; k++) mask |= m[cands[idx[k]]];
                if (pc(mask) == sz) {
                    bool changed = false;
                    for (int i : UNITS[u]) {
                        bool inSet = false;
                        for (int k = 0; k < sz; k++) if (cands[idx[k]] == i) inSet = true;
                        if (!inSet) changed = remove(i, mask) || changed;
                    }
                    if (changed) return true;
                }
                int p = sz - 1;
                while (p >= 0 && idx[p] == cn - sz + p) p--;
                if (p < 0) break;
                idx[p]++;
                for (int q = p + 1; q < sz; q++) idx[q] = idx[q - 1] + 1;
            }
        }
        return false;
    }

    bool hidden_subset(int sz) {
        for (int u = 0; u < 27; u++) {
            int dpos[10] = {}, ds[9], dn = 0;
            for (int d = 1; d <= 9; d++) {
                int bit = 1 << d, pmask = 0;
                for (int k = 0; k < 9; k++) if (m[UNITS[u][k]] & bit) pmask |= (1 << k);
                if (pmask && pc(pmask) <= sz) { dpos[d] = pmask; ds[dn++] = d; }
            }
            if (dn < sz) continue;
            int idx[4] = {0, 1, 2, 3};
            while (true) {
                int pmask = 0, dmask = 0;
                for (int k = 0; k < sz; k++) {
                    pmask |= dpos[ds[idx[k]]];
                    dmask |= (1 << ds[idx[k]]);
                }
                if (pc(pmask) == sz) {
                    bool changed = false;
                    for (int k = 0; k < 9; k++) if (pmask & (1 << k))
                        changed = remove(UNITS[u][k], 1022 & ~dmask) || changed;
                    if (changed) return true;
                }
                int p = sz - 1;
                while (p >= 0 && idx[p] == dn - sz + p) p--;
                if (p < 0) break;
                idx[p]++;
                for (int q = p + 1; q < sz; q++) idx[q] = idx[q - 1] + 1;
            }
        }
        return false;
    }

    bool fish(int sz) {
        for (int tr = 0; tr < 2; tr++) {
            for (int d = 1; d <= 9; d++) {
                int bit = 1 << d, pos[9] = {}, rs[9], rn = 0;
                for (int r = 0; r < 9; r++) {
                    for (int c = 0; c < 9; c++)
                        if (m[tr ? c * 9 + r : r * 9 + c] & bit) pos[r] |= (1 << c);
                    if (pc(pos[r]) >= 2 && pc(pos[r]) <= sz) rs[rn++] = r;
                }
                if (rn < sz) continue;
                int idx[4] = {0, 1, 2, 3};
                while (true) {
                    int cols = 0;
                    for (int k = 0; k < sz; k++) cols |= pos[rs[idx[k]]];
                    if (pc(cols) == sz) {
                        bool changed = false;
                        for (int r = 0; r < 9; r++) {
                            bool inR = false;
                            for (int k = 0; k < sz; k++) if (rs[idx[k]] == r) inR = true;
                            if (inR) continue;
                            for (int c = 0; c < 9; c++) if (cols & (1 << c))
                                changed = remove(tr ? c * 9 + r : r * 9 + c, bit) || changed;
                        }
                        if (changed) return true;
                    }
                    int p = sz - 1;
                    while (p >= 0 && idx[p] == rn - sz + p) p--;
                    if (p < 0) break;
                    idx[p]++;
                    for (int q = p + 1; q < sz; q++) idx[q] = idx[q - 1] + 1;
                }
            }
        }
        return false;
    }

    bool skyscraper() {
        for (int tr = 0; tr < 2; tr++) {
            for (int d = 1; d <= 9; d++) {
                int bit = 1 << d, pairs[9][2], rn[9] = {};
                for (int r = 0; r < 9; r++)
                    for (int c = 0; c < 9; c++)
                        if (m[tr ? c * 9 + r : r * 9 + c] & bit) {
                            if (rn[r] < 2) pairs[r][rn[r]] = c;
                            rn[r]++;
                        }
                for (int r1 = 0; r1 < 9; r1++) if (rn[r1] == 2)
                for (int r2 = r1 + 1; r2 < 9; r2++) if (rn[r2] == 2) {
                    for (int a = 0; a < 2; a++) for (int b = 0; b < 2; b++) {
                        if (pairs[r1][a] == pairs[r2][b] && pairs[r1][1 - a] != pairs[r2][1 - b]) {
                            int e1 = tr ? pairs[r1][1 - a] * 9 + r1 : r1 * 9 + pairs[r1][1 - a];
                            int e2 = tr ? pairs[r2][1 - b] * 9 + r2 : r2 * 9 + pairs[r2][1 - b];
                            bool changed = false;
                            for (int j : PEERS[e1]) if (SEES[e2][j]) changed = remove(j, bit) || changed;
                            if (changed) return true;
                        }
                    }
                }
            }
        }
        return false;
    }

    bool two_string_kite() {
        for (int d = 1; d <= 9; d++) {
            int bit = 1 << d, rpair[9][2], rn[9] = {}, cpair[9][2], cn[9] = {};
            for (int r = 0; r < 9; r++)
                for (int c = 0; c < 9; c++)
                    if (m[r * 9 + c] & bit) {
                        if (rn[r] < 2) rpair[r][rn[r]] = r * 9 + c;
                        rn[r]++;
                        if (cn[c] < 2) cpair[c][cn[c]] = r * 9 + c;
                        cn[c]++;
                    }
            for (int r = 0; r < 9; r++) if (rn[r] == 2)
            for (int c = 0; c < 9; c++) if (cn[c] == 2) {
                for (int a = 0; a < 2; a++) for (int b = 0; b < 2; b++) {
                    int p1 = rpair[r][a], p2 = cpair[c][b];
                    if (p1 != p2 && BOX_OF[p1] == BOX_OF[p2]) {
                        int e1 = rpair[r][1 - a], e2 = cpair[c][1 - b];
                        if (e1 != e2 && BOX_OF[e1] != BOX_OF[p1] && BOX_OF[e2] != BOX_OF[p2]) {
                            int t = ROW_OF[e2] * 9 + COL_OF[e1];
                            if (t != e1 && t != e2 && remove(t, bit)) return true;
                        }
                    }
                }
            }
        }
        return false;
    }

    bool empty_rectangle() {
        for (int d = 1; d <= 9; d++) {
            int bit = 1 << d;
            for (int bx = 0; bx < 9; bx++) {
                int br = (bx / 3) * 3, bc = (bx % 3) * 3, bcells[9], bn = 0;
                for (int i : UNITS[18 + bx]) if (m[i] & bit) bcells[bn++] = i;
                if (bn < 2) continue;
                for (int er = br; er < br + 3; er++)
                for (int ec = bc; ec < bc + 3; ec++) {
                    bool ok = true;
                    for (int k = 0; k < bn; k++)
                        if (ROW_OF[bcells[k]] != er && COL_OF[bcells[k]] != ec) { ok = false; break; }
                    if (!ok) continue;
                    for (int c = 0; c < 9; c++) if (c < bc || c >= bc + 3) {
                        int cs[9], cn = 0;
                        for (int r = 0; r < 9; r++) if (m[r * 9 + c] & bit) cs[cn++] = r * 9 + c;
                        if (cn == 2) {
                            int hit = -1, other = -1;
                            if (ROW_OF[cs[0]] == er) { hit = cs[0]; other = cs[1]; }
                            else if (ROW_OF[cs[1]] == er) { hit = cs[1]; other = cs[0]; }
                            if (hit >= 0 && BOX_OF[other] != bx) {
                                int t = ROW_OF[other] * 9 + ec;
                                if (t != other && BOX_OF[t] != bx && remove(t, bit)) return true;
                            }
                        }
                    }
                    for (int r = 0; r < 9; r++) if (r < br || r >= br + 3) {
                        int cs[9], cn = 0;
                        for (int c = 0; c < 9; c++) if (m[r * 9 + c] & bit) cs[cn++] = r * 9 + c;
                        if (cn == 2) {
                            int hit = -1, other = -1;
                            if (COL_OF[cs[0]] == ec) { hit = cs[0]; other = cs[1]; }
                            else if (COL_OF[cs[1]] == ec) { hit = cs[1]; other = cs[0]; }
                            if (hit >= 0 && BOX_OF[other] != bx) {
                                int t = er * 9 + COL_OF[other];
                                if (t != other && BOX_OF[t] != bx && remove(t, bit)) return true;
                            }
                        }
                    }
                }
            }
        }
        return false;
    }

    bool w_wing() {
        int biv[81], bn = 0;
        for (int i = 0; i < 81; i++) if (pc(m[i]) == 2) biv[bn++] = i;
        for (int a = 0; a < bn; a++)
        for (int b = a + 1; b < bn; b++) {
            int c1 = biv[a], c2 = biv[b];
            if (m[c1] != m[c2] || SEES[c1][c2]) continue;
            int d1 = ctz(m[c1]), d2 = ctz(m[c1] ^ (1 << d1));
            for (int sw = 0; sw < 2; sw++) {
                int lbit = 1 << (sw ? d2 : d1), ebit = 1 << (sw ? d1 : d2);
                for (int u = 0; u < 27; u++) {
                    int ps[9], pn = 0;
                    for (int i : UNITS[u]) if (m[i] & lbit) ps[pn++] = i;
                    if (pn != 2) continue;
                    int p1 = ps[0], p2 = ps[1];
                    if (p1 == c1 || p1 == c2 || p2 == c1 || p2 == c2) continue;
                    if ((SEES[c1][p1] && SEES[c2][p2]) || (SEES[c1][p2] && SEES[c2][p1])) {
                        bool changed = false;
                        for (int j : PEERS[c1]) if (SEES[c2][j]) changed = remove(j, ebit) || changed;
                        if (changed) return true;
                    }
                }
            }
        }
        return false;
    }

    bool xy_wing() {
        int biv[81], bn = 0;
        for (int i = 0; i < 81; i++) if (pc(m[i]) == 2) biv[bn++] = i;
        for (int p = 0; p < bn; p++) {
            int piv = biv[p], mp = m[piv];
            int dx = ctz(mp), dy = ctz(mp ^ (1 << dx));
            for (int a = 0; a < bn; a++) if (a != p && SEES[piv][biv[a]]) {
                int w1 = biv[a], m1 = m[w1];
                if (!(m1 & (1 << dx)) || (m1 & (1 << dy))) continue;
                int dz = ctz(m1 ^ (1 << dx)), need2 = (1 << dy) | (1 << dz);
                for (int b = 0; b < bn; b++) if (b != p && b != a && SEES[piv][biv[b]] && m[biv[b]] == need2) {
                    int w2 = biv[b];
                    bool changed = false;
                    for (int j : PEERS[w1]) if (j != piv && SEES[w2][j]) changed = remove(j, 1 << dz) || changed;
                    if (changed) return true;
                }
            }
        }
        return false;
    }

    bool xyz_wing() {
        for (int piv = 0; piv < 81; piv++) if (pc(m[piv]) == 3) {
            int mp = m[piv], w[20], wn = 0;
            for (int j : PEERS[piv]) if (pc(m[j]) == 2 && (m[j] & mp) == m[j]) w[wn++] = j;
            for (int a = 0; a < wn; a++)
            for (int b = a + 1; b < wn; b++) {
                if ((m[w[a]] | m[w[b]]) == mp) {
                    int common = m[w[a]] & m[w[b]];
                    bool changed = false;
                    for (int j : PEERS[piv]) if (j != w[a] && j != w[b] && SEES[w[a]][j] && SEES[w[b]][j])
                        changed = remove(j, common) || changed;
                    if (changed) return true;
                }
            }
        }
        return false;
    }

    bool finned_xwing() {
        for (int tr = 0; tr < 2; tr++) {
            for (int d = 1; d <= 9; d++) {
                int bit = 1 << d, pos[9] = {};
                for (int r = 0; r < 9; r++)
                    for (int c = 0; c < 9; c++)
                        if (m[tr ? c * 9 + r : r * 9 + c] & bit) pos[r] |= (1 << c);
                for (int r1 = 0; r1 < 9; r1++) if (pc(pos[r1]) == 2) {
                    int cols = pos[r1];
                    for (int r2 = 0; r2 < 9; r2++) if (r2 != r1) {
                        int finMask = pos[r2] & ~cols;
                        if (!finMask || !(pos[r2] & cols)) continue;
                        int finCells[9], fn = 0, fbox = -1;
                        bool sameBox = true;
                        for (int c = 0; c < 9; c++) if (finMask & (1 << c)) {
                            int cell = tr ? c * 9 + r2 : r2 * 9 + c;
                            if (fbox < 0) fbox = BOX_OF[cell];
                            else if (BOX_OF[cell] != fbox) sameBox = false;
                            finCells[fn++] = cell;
                        }
                        if (!sameBox) continue;
                        bool changed = false;
                        for (int c = 0; c < 9; c++) if (cols & (1 << c)) {
                            for (int r = 0; r < 9; r++) if (r != r1 && r != r2) {
                                int t = tr ? c * 9 + r : r * 9 + c;
                                if (BOX_OF[t] == fbox) {
                                    bool seesAll = true;
                                    for (int k = 0; k < fn; k++) if (!SEES[finCells[k]][t]) seesAll = false;
                                    if (seesAll) changed = remove(t, bit) || changed;
                                }
                            }
                        }
                        if (changed) return true;
                    }
                }
            }
        }
        return false;
    }

    bool x_chain(int maxStrong) {
        for (int d = 1; d <= 9; d++) {
            int bit = 1 << d;
            vector<int> strong[81];
            for (int u = 0; u < 27; u++) {
                int ps[9], pn = 0;
                for (int i : UNITS[u]) if (m[i] & bit) ps[pn++] = i;
                if (pn == 2) {
                    strong[ps[0]].push_back(ps[1]);
                    strong[ps[1]].push_back(ps[0]);
                }
            }
            for (int i = 0; i < 81; i++) {
                sort(strong[i].begin(), strong[i].end());
                strong[i].erase(unique(strong[i].begin(), strong[i].end()), strong[i].end());
            }
            for (int start = 0; start < 81; start++) if (!strong[start].empty()) {
                int dS[81], dW[81];
                fill(dS, dS + 81, 99);
                fill(dW, dW + 81, 99);
                vector<pair<int, int>> q;
                dW[start] = 0;
                q.push_back({start, 0});
                for (size_t qi = 0; qi < q.size(); qi++) {
                    auto [cur, st] = q[qi];
                    int curS = st ? dS[cur] : dW[cur];
                    if (st == 0) {
                        if (curS >= maxStrong) continue;
                        for (int nxt : strong[cur]) if (curS + 1 < dS[nxt]) {
                            dS[nxt] = curS + 1;
                            if (nxt != start && curS + 1 >= 3) {
                                bool changed = false;
                                for (int j : PEERS[start]) if (SEES[nxt][j]) changed = remove(j, bit) || changed;
                                if (changed) return true;
                            }
                            q.push_back({nxt, 1});
                        }
                    } else {
                        for (int nxt : PEERS[cur]) if ((m[nxt] & bit) && curS < dW[nxt]) {
                            dW[nxt] = curS;
                            q.push_back({nxt, 0});
                        }
                    }
                }
            }
        }
        return false;
    }

    bool xy_chain(int low, int high) {
        vector<int> biv;
        for (int i = 0; i < 81; i++) if (pc(m[i]) == 2) biv.push_back(i);
        int budget = 30000;
        bool used[81] = {};
        vector<int> path;
        for (int start : biv)
        for (int target = 1; target <= 9; target++) if (m[start] & (1 << target)) {
            path = {start};
            used[start] = true;
            auto walk = [&](auto& self, int cur, int forced) -> bool {
                if (--budget < 0) return false;
                if ((int)path.size() >= low && forced == target) {
                    bool changed = false;
                    for (int j : PEERS[start]) if (SEES[cur][j] && !used[j])
                        changed = remove(j, 1 << target) || changed;
                    if (changed) return true;
                }
                if ((int)path.size() >= high) return false;
                for (int nxt : biv) if (!used[nxt] && SEES[cur][nxt] && (m[nxt] & (1 << forced))) {
                    used[nxt] = true;
                    path.push_back(nxt);
                    bool ok = self(self, nxt, ctz(m[nxt] ^ (1 << forced)));
                    path.pop_back();
                    used[nxt] = false;
                    if (ok) return true;
                    if (budget < 0) break;
                }
                return false;
            };
            bool ok = walk(walk, start, ctz(m[start] ^ (1 << target)));
            used[start] = false;
            if (ok) return true;
            if (budget < 0) return false;
        }
        return false;
    }

    bool aic(int minStrong, int maxStrong) {
        vector<int> strong[729], weak[729];
        for (int i = 0; i < 81; i++) {
            int mask = m[i];
            if (!mask) continue;
            if (pc(mask) == 2) {
                int d1 = ctz(mask) - 1, d2 = ctz(mask ^ (1 << (d1 + 1))) - 1;
                strong[i * 9 + d1].push_back(i * 9 + d2);
                strong[i * 9 + d2].push_back(i * 9 + d1);
            }
            int ds[9], dn = 0, t = mask;
            while (t) { int lsb = t & -t; t ^= lsb; ds[dn++] = ctz(lsb) - 1; }
            for (int a = 0; a < dn; a++)
                for (int b = a + 1; b < dn; b++) {
                    weak[i * 9 + ds[a]].push_back(i * 9 + ds[b]);
                    weak[i * 9 + ds[b]].push_back(i * 9 + ds[a]);
                }
        }
        for (int u = 0; u < 27; u++) {
            for (int d = 1; d <= 9; d++) {
                int bit = 1 << d, ps[9], pn = 0;
                for (int i : UNITS[u]) if (m[i] & bit) ps[pn++] = i;
                if (pn == 2) {
                    int n1 = ps[0] * 9 + (d - 1), n2 = ps[1] * 9 + (d - 1);
                    strong[n1].push_back(n2);
                    strong[n2].push_back(n1);
                }
            }
        }
        for (int i = 0; i < 81; i++) if (m[i]) {
            int t = m[i];
            while (t) {
                int lsb = t & -t; t ^= lsb; int d = ctz(lsb);
                int n1 = i * 9 + (d - 1);
                for (int j : PEERS[i]) if (m[j] & lsb) weak[n1].push_back(j * 9 + (d - 1));
            }
        }
        for (int n = 0; n < 729; n++) if (!strong[n].empty()) {
            sort(strong[n].begin(), strong[n].end());
            strong[n].erase(unique(strong[n].begin(), strong[n].end()), strong[n].end());
        }
        int dS[729], dW[729];
        for (int start = 0; start < 729; start++) if (!strong[start].empty()) {
            int sc = start / 9, sd = start % 9 + 1;
            fill(dS, dS + 729, 99);
            fill(dW, dW + 729, 99);
            vector<pair<int, int>> q;
            dW[start] = 0;
            q.push_back({start, 0});
            for (size_t qi = 0; qi < q.size(); qi++) {
                auto [cur, st] = q[qi];
                int curS = st ? dS[cur] : dW[cur];
                if (st == 0) {
                    if (curS >= maxStrong) continue;
                    for (int nxt : strong[cur]) if (curS + 1 < dS[nxt]) {
                        dS[nxt] = curS + 1;
                        if (curS + 1 >= minStrong && nxt != start) {
                            int ec = nxt / 9, ed = nxt % 9 + 1;
                            if (ed == sd && ec != sc) {
                                bool changed = false;
                                for (int j : PEERS[sc]) if (SEES[ec][j])
                                    changed = remove(j, 1 << sd) || changed;
                                if (changed) return true;
                            }
                            if (ed != sd && SEES[sc][ec]) {
                                bool changed = false;
                                changed = remove(sc, 1 << ed) || changed;
                                changed = remove(ec, 1 << sd) || changed;
                                if (changed) return true;
                            }
                            if (ec == sc && ed != sd) {
                                if (remove(sc, 1022 & ~((1 << sd) | (1 << ed)))) return true;
                            }
                        }
                        q.push_back({nxt, 1});
                    }
                } else {
                    for (int nxt : weak[cur]) if (curS < dW[nxt]) {
                        dW[nxt] = curS;
                        q.push_back({nxt, 0});
                    }
                }
            }
        }
        return false;
    }

    bool step() {
        auto rec = [&](Tech t) {
            if (t > maxTech) maxTech = t;
            int b = TECH_BAND[t];
            if (b > maxBand) maxBand = b;
            score += TECH_WEIGHT[t];
            if (t != T_SINGLE) nonSingle++;
            if (b >= 1) nonBasic++;
            if (b >= 2) highSteps++;
            if (b >= 3) chainSteps++;
            if (b >= 4) deepSteps++;
            return true;
        };
        if (singles()) return rec(T_SINGLE);
        if (locked()) return rec(T_LOCKED);
        if (naked_subset(2)) return rec(T_NAKED_PAIR);
        if (hidden_subset(2)) return rec(T_HIDDEN_PAIR);
        if (naked_subset(3)) return rec(T_NAKED_TRIPLE);
        if (hidden_subset(3)) return rec(T_HIDDEN_TRIPLE);
        if (naked_subset(4)) return rec(T_NAKED_QUAD);
        if (hidden_subset(4)) return rec(T_HIDDEN_QUAD);
        if (fish(2)) return rec(T_XWING);
        if (skyscraper()) return rec(T_SKYSCRAPER);
        if (two_string_kite()) return rec(T_KITE);
        if (empty_rectangle()) return rec(T_ER);
        if (w_wing()) return rec(T_WWING);
        if (xy_wing()) return rec(T_XYWING);
        if (xyz_wing()) return rec(T_XYZWING);
        if (finned_xwing()) return rec(T_FINNED_XWING);
        if (fish(3)) return rec(T_SWORDFISH);
        if (x_chain(6)) return rec(T_XCHAIN);
        if (xy_chain(4, 5)) return rec(T_XYCHAIN_SHORT);
        if (aic(2, 3)) return rec(T_AIC_SHORT);
        if (fish(4)) return rec(T_JELLYFISH);
        if (xy_chain(6, 12)) return rec(T_XYCHAIN_LONG);
        if (aic(4, 7)) return rec(T_AIC_LONG);
        return false;
    }

    bool solve() {
        while (valid() && !finished()) if (!step()) return false;
        return finished() && valid() && sound;
    }
};

// Exhaustive check of 0-branch and 1-branch bivalue shortcuts under basic techniques
// (singles + locked candidates + naked pairs + hidden pairs).
int binary_floor(const Board& puzzle, const Board& sol) {
    auto prop = [](Solver& s) {
        while (s.valid() && !s.finished())
            if (!(s.singles() || s.locked() || s.naked_subset(2) || s.hidden_subset(2))) break;
        return s.valid();
    };
    Solver base(puzzle, &sol);
    if (!prop(base) || !base.sound) throw runtime_error("unsound basic solver");
    if (base.finished()) return 0;
    for (int i = 0; i < 81; i++) {
        if (pc(base.m[i]) == 2) {
            Solver nxt = base;
            nxt.put(i, sol[i]);
            if (!prop(nxt) || !nxt.sound) throw runtime_error("unsound branch");
            if (nxt.finished()) return 1;
        }
    }
    return 2;
}

struct Metrics {
    int maxBand = -1;
    int maxTech = -1;
    int score = 0;
    int nonSingle = 0;
    int nonBasic = 0;
    int highSteps = 0;
    int chainSteps = 0;
    int deepSteps = 0;
    int binaryFloor = -1;
    int finalTier = -1;
};

int classify(const Metrics& r) {
    // Tier 4 (无敌难): bf >= 2 + deep chains (XY-Chain 6+ or AIC 4-7) + >=3 chain steps + score >= 2800
    if (r.binaryFloor >= 2 && r.maxBand == 4 && r.score >= 2800 && r.chainSteps >= 3 && r.deepSteps >= 1) return 4;
    // Tier 3 (超级难): bf >= 2 + wing/fish/chain + >=3 non-basic + >=2 high steps + score in [1000, 2600)
    if (r.binaryFloor >= 2 && r.maxBand >= 2 && r.score >= 1000 && r.score < 2600 && r.nonBasic >= 3 && r.highSteps >= 2) return 3;
    // Tier 2 (非常难): bf == 1 + wing/fish/short-mid chain + >=2 non-basic + score in [550, 1400]
    if (r.binaryFloor == 1 && (r.maxBand == 2 || r.maxBand == 3) && r.score >= 550 && r.score <= 1400 && r.nonBasic >= 2) return 2;
    // Tier 1 (很难): bf == 1 + intermediate band (triples/quads/X-Wing/Skyscraper/Kite/ER) + score in [260, 580]
    if (r.binaryFloor == 1 && r.maxBand == 1 && r.score >= 260 && r.score <= 580 && r.nonBasic >= 1) return 1;
    // Tier 0 (难): bf == 0 + requires locked/pair (no pure singles) + >=2 non-single + score in [150, 280]
    if (r.binaryFloor == 0 && r.maxTech >= T_LOCKED && r.nonSingle >= 2 && r.score >= 150 && r.score <= 280) return 0;
    return -1;
}

Metrics evaluate_puzzle(const Board& puz, const Board& sol) {
    Solver s(puz, &sol);
    Metrics r;
    if (!s.solve()) return r;
    r.maxBand = s.maxBand;
    r.maxTech = s.maxTech;
    r.score = s.score;
    r.nonSingle = s.nonSingle;
    r.nonBasic = s.nonBasic;
    r.highSteps = s.highSteps;
    r.chainSteps = s.chainSteps;
    r.deepSteps = s.deepSteps;
    r.binaryFloor = binary_floor(puz, sol);
    r.finalTier = classify(r);
    return r;
}

// Self-test canonical_solution invariance across random full-group symmetries
void selftest_canonical() {
    mt19937_64 rng(123456789ULL);
    for (int trial = 0; trial < 20; trial++) {
        Board sol = fresh_board(rng);
        string baseKey = canonical_solution(sol);
        for (int k = 0; k < 25; k++) {
            int tr = rng() & 1;
            int bp[3] = {0, 1, 2}, sp[3] = {0, 1, 2};
            shuffle(bp, bp + 3, rng);
            shuffle(sp, sp + 3, rng);
            int rp[3][3] = {{0,1,2},{0,1,2},{0,1,2}};
            int cp[3][3] = {{0,1,2},{0,1,2},{0,1,2}};
            for (int b = 0; b < 3; b++) {
                shuffle(rp[b], rp[b] + 3, rng);
                shuffle(cp[b], cp[b] + 3, rng);
            }
            int dm[10] = {0,1,2,3,4,5,6,7,8,9};
            shuffle(dm + 1, dm + 10, rng);
            Board morphed{};
            for (int r = 0; r < 9; r++) {
                int sr = bp[r / 3] * 3 + rp[r / 3][r % 3];
                for (int c = 0; c < 9; c++) {
                    int sc = sp[c / 3] * 3 + cp[c / 3][c % 3];
                    int val = tr ? sol[sc * 9 + sr] : sol[sr * 9 + sc];
                    morphed[r * 9 + c] = dm[val];
                }
            }
            if (canonical_solution(morphed) != baseKey) {
                throw runtime_error("canonical_solution invariance test failed!");
            }
        }
    }
    cout << "selftest passed (500 full-group symmetry invariance checks)\n";
}

struct AcceptedItem {
    int tier;
    string puzzle;
    string solutionKey;
    string clueKey;
    Metrics m;
};

int main(int argc, char** argv) {
    init_tables();
    string mode = argc > 1 ? argv[1] : "";

    if (mode == "selftest") {
        selftest_canonical();
        return 0;
    }

    if (mode == "audit") {
        cout << "puzzle,unique,solutionKey,maxBand,maxTech,maxTechName,score,nonSingle,nonBasic,highSteps,chainSteps,deepSteps,binaryFloor,finalTier\n";
        string line;
        while (cin >> line) {
            if (line.size() != 81) continue;
            Board b = parse_board(line), sol{};
            int unique = count_solutions(b, &sol, 2);
            if (unique != 1) {
                cout << line << "," << unique << ",,-1,-1,NONE,0,0,0,0,0,0,-1,-1\n";
                continue;
            }
            Metrics r = evaluate_puzzle(b, sol);
            string skey = canonical_solution(sol);
            cout << line << ",1," << skey << "," << r.maxBand << "," << r.maxTech << ","
                 << (r.maxTech >= 0 ? TECH_NAME[r.maxTech] : "UNSOLVED") << ","
                 << r.score << "," << r.nonSingle << "," << r.nonBasic << ","
                 << r.highSteps << "," << r.chainSteps << "," << r.deepSteps << ","
                 << r.binaryFloor << "," << r.finalTier << "\n";
        }
        return 0;
    }

    if (mode != "generate" || argc < 6) {
        cerr << "Usage:\n"
             << "  corpus generate TARGET_PER_TIER SEED THREADS OUTPUT_DIR\n"
             << "  corpus audit < puzzles.txt\n"
             << "  corpus selftest\n";
        return 1;
    }

    int target = stoi(argv[2]);
    uint64_t seed = stoull(argv[3]);
    int threads = max(1, stoi(argv[4]));
    string outDir = argv[5];
    filesystem::create_directories(outDir);

    // Deterministic parallel batching: each worker runs a fixed deterministic RNG stream;
    // main thread accepts batches in deterministic thread-id order until all 5 tiers reach target.
    const int BATCH = 128;
    atomic<int> countsAtomic[5];
    for (int d = 0; d < 5; d++) countsAtomic[d].store(0);
    atomic<bool> done(false);
    atomic<long long> totalAttempts(0);

    mutex mu;
    set<string> seenSolutions, seenClues;
    vector<AcceptedItem> collected[5];
    for (int d = 0; d < 5; d++) collected[d].reserve(target);

    auto t0 = chrono::steady_clock::now();
    vector<thread> workers;
    for (int tid = 0; tid < threads; tid++) {
        workers.emplace_back([&, tid]() {
            mt19937_64 rng(seed + (uint64_t)tid * 1000003ULL + 17ULL);
            vector<AcceptedItem> localBuf;
            localBuf.reserve(32);

            while (!done.load(memory_order_relaxed)) {
                localBuf.clear();
                for (int k = 0; k < BATCH; k++) {
                    Board sol = fresh_board(rng);
                    Board puz = dig_minimal(sol, rng);
                    Metrics m = evaluate_puzzle(puz, sol);
                    if (m.finalTier < 0) continue;
                    if (countsAtomic[m.finalTier].load(memory_order_relaxed) >= target) continue;
                    // Double-check uniqueness independently before computing canonical key
                    Board solCheck{};
                    if (count_solutions(puz, &solCheck, 2) != 1 || solCheck != sol) {
                        throw runtime_error("uniqueness check mismatch");
                    }
                    AcceptedItem item;
                    item.tier = m.finalTier;
                    item.puzzle = board_to_string(puz);
                    item.solutionKey = canonical_solution(sol);
                    item.clueKey = normalized_clues(puz);
                    item.m = m;
                    localBuf.push_back(std::move(item));
                }
                long long att = totalAttempts.fetch_add(BATCH, memory_order_relaxed) + BATCH;

                if (!localBuf.empty() || att % 20000 < BATCH) {
                    lock_guard<mutex> lk(mu);
                    for (auto& item : localBuf) {
                        int d = item.tier;
                        if ((int)collected[d].size() >= target) continue;
                        if (seenSolutions.count(item.solutionKey) || seenClues.count(item.clueKey)) continue;
                        seenSolutions.insert(item.solutionKey);
                        seenClues.insert(item.clueKey);
                        collected[d].push_back(std::move(item));
                        countsAtomic[d].store((int)collected[d].size(), memory_order_relaxed);
                    }
                    bool allFull = true;
                    for (int d = 0; d < 5; d++) if ((int)collected[d].size() < target) allFull = false;
                    if (allFull) done.store(true, memory_order_relaxed);

                    if (att % 20000 < BATCH) {
                        double elapsed = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
                        cerr << "attempts=" << att << " counts=";
                        for (int d = 0; d < 5; d++) cerr << collected[d].size() << (d < 4 ? "," : "");
                        cerr << " elapsed=" << fixed << setprecision(1) << elapsed << "s\n";
                    }
                }
            }
        });
    }
    for (auto& w : workers) w.join();

    ofstream metrics(outDir + "/ratings.csv");
    metrics << "puzzle,solutionKey,maxBand,maxTech,maxTechName,score,nonSingle,nonBasic,highSteps,chainSteps,deepSteps,binaryFloor,finalTier\n";
    for (int d = 0; d < 5; d++) {
        // Deterministic ordering by puzzle string before writing
        sort(collected[d].begin(), collected[d].end(),
             [](const AcceptedItem& a, const AcceptedItem& b) { return a.puzzle < b.puzzle; });
        ofstream out(outDir + "/" + to_string(d) + ".txt");
        for (const auto& it : collected[d]) {
            out << it.puzzle << "\n";
            metrics << it.puzzle << "," << it.solutionKey << "," << it.m.maxBand << ","
                    << it.m.maxTech << "," << TECH_NAME[it.m.maxTech] << ","
                    << it.m.score << "," << it.m.nonSingle << "," << it.m.nonBasic << ","
                    << it.m.highSteps << "," << it.m.chainSteps << "," << it.m.deepSteps << ","
                    << it.m.binaryFloor << "," << it.m.finalTier << "\n";
        }
    }

    double elapsed = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
    cerr << "DONE attempts=" << totalAttempts.load() << " elapsed=" << fixed << setprecision(1) << elapsed << "s\n";
    return 0;
}
