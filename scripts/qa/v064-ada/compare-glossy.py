"""Compare paired glossy minima using the sibling Render repository's linear-pixel scorer.

Run from the Editor tree, passing QA64-Final then QA64-R3. Only the cropped
eyes are comparable. Wall times under concurrent workloads are descriptive.
"""
import contextlib
import io
import json
from pathlib import Path
import runpy
import sys

import numpy as np


def paired(working, baseline, scorer, partial=False, previous_max=None):
    """Read all expected seeds, reject unmatched transport jobs and report split noise separately."""
    result = {}
    versions = {}
    both = set(range(1000, 1016))
    for side, cx, centre in [('a', 416, 197), ('b', 622, 295)]:
        region = scorer['eye_region'](cx, centre)
        x, y, mask = region
        refs = np.stack([scorer['image'](str(baseline / 'ref' / side / str(n) / 'reference'), 64, 64)[mask, :3]
                         for n in range(2008, 2016)])
        split = scorer['measure'](refs[:4].mean(axis=0), refs[4:].mean(axis=0), x, y)
        samples = {}
        for n in range(1000, 1016):
            folder = working / 'Max' / str(n) / side
            if partial and not (folder / 'measurements.json').exists():
                continue
            old = baseline / 'Trials' / str(n) / 'detail' / side
            pair = {}
            if previous_max:
                old = previous_max / 'Max' / str(n) / side
            for path, minimum in [(old, 4096 if previous_max else 1024), (folder, 4096)]:
                meta = json.loads((path / 'measurements.json').read_text())
                name = 'previous' if previous_max and path == old else minimum
                binary = meta['versions']['after']
                if versions.setdefault(name, binary) != binary:
                    raise ValueError('Mixed renderer binaries for ' + str(name))
                record = meta['renders']['filtered']
                job = record['job']['quality']
                sampling = job['transport']['sampling']
                if (job['seed'] != n or job['spp'] != 8 or sampling.get('adaptive') != 'pilot-v1'
                        or sampling.pop('glossyMinSamples') != minimum):
                    raise ValueError('Unexpected sampling in ' + str(path))
                config = (job, record['lights'], record['camera'], record['ambient'], meta['environment'], meta['source'])
                if path == old:
                    previous = config
                elif previous != config:
                    raise ValueError('Mismatched jobs for ' + str(path))
                data = scorer['glossy_frame'](str(path), 64, region, refs.mean(axis=0))
                data.update(seconds=record['seconds'], referenceResolved=bool(split['rmse'] <= data['gain'] * .1))
                pair[name] = data
            samples[n] = pair
        summary = {}
        for budget in ('previous' if previous_max else 1024, 4096):
            group = [pair[budget] for pair in samples.values()]
            if not group:
                continue
            summary[budget] = dict(passed=sum(s['glintWithinLimits'] for s in group),
                worstDrift=max(s['filtered']['deltaPx'] for s in group),
                worstEnergy=max(abs(s['filtered']['deltaEnergy']) for s in group),
                filteredRMSE=np.mean([s['filtered']['rmse'] for s in group]),
                rawRMSE=np.mean([s['raw']['rmse'] for s in group]),
                meanFilterGain=np.mean([s['fraction'] for s in group]),
                resolved=sum(s['referenceResolved'] for s in group),
                medianSeconds=np.median([s['seconds'] for s in group]))
        both &= {n for n, s in samples.items() if s[4096]['glintWithinLimits']}
        result[side] = dict(samples=samples, summary=summary, referenceSplit=split)
        print(side, len(samples), json.dumps(summary))
    result['versions'] = versions
    result['both'] = sorted(both)
    print('both', len(both))
    return result


if __name__ == '__main__':
    root, old = (Path(p).resolve() for p in sys.argv[1:3])
    with contextlib.redirect_stdout(io.StringIO()):
        metrics = runpy.run_path('../chorono-render/scripts/score-transport.py')
    preview = '--partial' in sys.argv
    previous = Path(sys.argv[sys.argv.index('--previous')+1]).resolve() if '--previous' in sys.argv else None
    output = paired(root, old, metrics, preview, previous)
    if not preview:
        filename = 'paired-score.json' if previous else 'max-score.json'
        (root / filename).write_text(json.dumps(output, indent=2, allow_nan=False))
