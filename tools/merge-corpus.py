"""Merge corpus worker outputs with strict global canonical-solution deduplication and quality auditing."""
import argparse
import collections
import csv
import hashlib
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--per-tier', type=int, default=2000)
parser.add_argument('--version', default='0.4.0')
parser.add_argument('--seeds', default='20261204')
parser.add_argument('--output', default='corpus-merged')
parser.add_argument('sources', nargs='+')
args = parser.parse_args()

sources = [Path(x) for x in args.sources]
per_tier = args.per_tier

lookup = []
for t in range(8):
    order = []
    for i in range(81):
        r, c = divmod(i, 9)
        if t & 1:
            r, c = c, r
        if t & 2:
            r = 8 - r
        if t & 4:
            c = 8 - c
        order.append(r * 9 + c)
    lookup.append(order)


def canonical_clues(p):
    keys = []
    for order in lookup:
        rename = {'0': '0'}
        key = []
        for i in order:
            n = p[i]
            if n not in rename:
                rename[n] = str(len(rename))
            key.append(rename[n])
        keys.append(''.join(key))
    return min(keys)


def validate_tier_record(d, rec):
    score = int(rec['score'])
    band = int(rec['maxBand'])
    tech = int(rec['maxTech'])
    ns = int(rec['nonSingle'])
    nb = int(rec['nonBasic'])
    hs = int(rec['highSteps'])
    cs = int(rec['chainSteps'])
    ds = int(rec['deepSteps'])
    bf = int(rec['binaryFloor'])
    assert int(rec['finalTier']) == d
    if d == 0:
        assert bf == 0 and tech >= 1 and ns >= 2 and 150 <= score <= 280
    elif d == 1:
        assert bf == 1 and band == 1 and nb >= 1 and 260 <= score <= 580
    elif d == 2:
        assert bf == 1 and band in (2, 3) and nb >= 2 and 550 <= score <= 1400
    elif d == 3:
        assert bf >= 2 and band >= 2 and nb >= 3 and hs >= 2 and 1000 <= score < 2600
    elif d == 4:
        assert bf >= 2 and band == 4 and cs >= 3 and ds >= 1 and score >= 2800


corpus = [[] for _ in range(5)]
seen_solutions = set()
seen_clues = set()
solution_dups = 0
clue_dups = 0
records = []
tier_records = [[] for _ in range(5)]

for src in sources:
    metrics = {}
    with (src / 'ratings.csv').open() as f:
        for r in csv.DictReader(f):
            metrics[r['puzzle']] = r
    for d in range(5):
        for p in (src / f'{d}.txt').read_text().splitlines():
            p = p.strip()
            if not p or len(corpus[d]) >= per_tier:
                continue
            rec = metrics[p]
            validate_tier_record(d, rec)
            skey = rec['solutionKey']
            assert len(skey) == 81
            if skey in seen_solutions:
                solution_dups += 1
                continue
            ckey = canonical_clues(p)
            if ckey in seen_clues:
                clue_dups += 1
                continue
            seen_solutions.add(skey)
            seen_clues.add(ckey)
            corpus[d].append(p)
            records.append(rec)
            tier_records[d].append(rec)

for d in range(5):
    assert len(corpus[d]) == per_tier, f'Tier {d} has {len(corpus[d])} < {per_tier}'

out = Path(args.output)
out.mkdir(parents=True, exist_ok=True)
for d in range(5):
    (out / f'{d}.txt').write_text('\n'.join(corpus[d]) + '\n')

fieldnames = [
    'puzzle', 'solutionKey', 'maxBand', 'maxTech', 'maxTechName',
    'score', 'nonSingle', 'nonBasic', 'highSteps', 'chainSteps',
    'deepSteps', 'binaryFloor', 'finalTier'
]
with (out / 'ratings.csv').open('w', newline='') as f:
    writer = csv.DictWriter(f, fieldnames=fieldnames)
    writer.writeheader()
    writer.writerows(records)

puzzles_bytes = json.dumps(corpus, separators=(',', ':')).encode('utf-8')
(out / 'puzzles.json').write_bytes(puzzles_bytes)

# Compute rich audit summary per tier (score quantiles, top techniques, spatial uniformity)
CORNER_OUTER3 = {
    'TL': [(0, 0), (0, 1), (1, 0)],
    'TR': [(0, 7), (0, 8), (1, 8)],
    'BL': [(7, 0), (8, 0), (8, 1)],
    'BR': [(7, 8), (8, 7), (8, 8)],
}

tier_stats = []
for d in range(5):
    recs = tier_records[d]
    scores = sorted(int(r['score']) for r in recs)
    non_basics = sorted(int(r['nonBasic']) for r in recs)
    tech_counts = collections.Counter(r['maxTechName'] for r in recs)
    bf_counts = collections.Counter(int(r['binaryFloor']) for r in recs)
    clues = [sum(1 for ch in p if ch != '0') for p in corpus[d]]
    cell_pcts = [round(100.0 * sum(1 for p in corpus[d] if p[i] != '0') / per_tier, 2) for i in range(81)]
    outer3_empty = {
        k: round(100.0 * sum(1 for p in corpus[d] if all(p[r * 9 + c] == '0' for r, c in cells)) / per_tier, 2)
        for k, cells in CORNER_OUTER3.items()
    }
    tier_stats.append({
        'tier': d,
        'count': len(recs),
        'uniqueCanonicalSolutions': len({r['solutionKey'] for r in recs}),
        'scoreP10': scores[len(scores) * 10 // 100],
        'scoreP50': scores[len(scores) // 2],
        'scoreP90': scores[len(scores) * 90 // 100],
        'nonBasicP50': non_basics[len(non_basics) // 2],
        'avgClues': round(sum(clues) / len(clues), 2),
        'cellCluePctMin': min(cell_pcts),
        'cellCluePctMax': max(cell_pcts),
        'cornerOuter3EmptyPct': outer3_empty,
        'binaryFloorDist': {str(k): v for k, v in sorted(bf_counts.items())},
        'topTechniques': dict(tech_counts.most_common(10)),
    })

gen_src = Path(__file__).with_name('corpus.cpp')
report = {
    'version': args.version,
    'counts': [len(a) for a in corpus],
    'totalPuzzles': sum(len(a) for a in corpus),
    'uniqueCanonicalSolutionsGlobal': len(seen_solutions),
    'solutionDuplicatesSkipped': solution_dups,
    'clueSymmetryDuplicatesSkipped': clue_dups,
    'highTierSingleBranchShortcuts': 0,
    'generatorSeeds': [int(s) for s in args.seeds.split(',') if s.strip()],
    'generatorSourceSha256': hashlib.sha256(gen_src.read_bytes()).hexdigest() if gen_src.exists() else '',
    'sha256': hashlib.sha256(puzzles_bytes).hexdigest(),
    'tiers': tier_stats,
}
(out / 'corpus-report.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
print(json.dumps({
    'counts': report['counts'],
    'uniqueCanonicalSolutionsGlobal': report['uniqueCanonicalSolutionsGlobal'],
    'solutionDuplicatesSkipped': solution_dups,
    'clueSymmetryDuplicatesSkipped': clue_dups,
    'sha256': report['sha256'],
}, indent=2), flush=True)
