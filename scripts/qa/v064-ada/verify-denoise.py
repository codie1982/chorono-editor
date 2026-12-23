"""Verify identical ray samples and measure repeatability without changing the R3 scorer.

Run from chorono-editor after both matched 384px portraits and all 32 eye
crops have been rendered. Standard deviation is per pixel over seeds, not
over neighbouring pixels. It needs no ground truth and is not an accuracy
score. The independent reference and original split check remain separate.
"""
import contextlib
import io
import json
from pathlib import Path
import runpy
import sys

import numpy as np


PLANES = ['sobol.rgba32f', 'primary.f32', 'directD.f32', 'directG.f32',
          'indirectD.f32', 'indirectG.f32']


def verify_pair(old, new, size, versions):
    """Require exactly the same rays, per-lobe buffers, composition and exposure."""
    for name in PLANES:
        count = size * size * (16 if name == PLANES[0] else 12)
        if (old / name).stat().st_size != count or (old / name).read_bytes() != (new / name).read_bytes():
            raise ValueError('Unmatched raw plane ' + str(new / name))
    if versions['previous'] == versions[4096]:
        raise ValueError('Expected two different binary revisions')
    settings = []
    for folder, key in [(old, 'previous'), (new, 4096)]:
        meta = json.loads((folder / 'measurements.json').read_text())
        result = meta['renders']['filtered']
        job = result['job']
        if meta['versions']['after'] != versions[key] or job['width'] != size or job['height'] != size:
            raise ValueError('Wrong renderer or resolution in ' + str(folder))
        denoise = job['quality']['transport']['denoise']
        if denoise != dict(method='oidnRT', strength=.8, guides='prefilter'):
            raise ValueError('Unexpected denoising controls')
        settings.append((meta['environment'], meta['source'], result['camera'], result['lights'],
                         result['ambient'], job['quality'], job['output']))
    if settings[0] != settings[1]:
        raise ValueError('Changed render settings in ' + str(new))


def spread(stack, mask):
    """Unbiased variance over independent seeds. Report RMS across RGB and pixels."""
    if not np.isfinite(stack).all():
        raise ValueError('Invalid linear samples')
    var = stack.var(axis=0, ddof=1).mean(axis=-1)
    return dict(rms=float(np.sqrt(var[mask].mean())),
                perPixel=np.sqrt(var[mask]).tolist())


def eye_study(root, previous, reference, scorer, score):
    """Measure both fixed masks, keeping the binary identities and glint gates."""
    stats = {}
    for side, cx, centre in [('a', 416, 197), ('b', 622, 295)]:
        x, y, mask = scorer['eye_region'](cx, centre)
        old, new, raw = [], [], []
        for seed in range(1000, 1016):
            left, right = [p / 'Max' / str(seed) / side for p in [previous, root]]
            verify_pair(left, right, 64, score['versions'])
            for series, path in [(old, left / 'filtered'), (new, right / 'filtered'), (raw, right / 'sobol')]:
                series.append(scorer['image'](str(path), 64, 64)[:, :, :3])
        group = score[side]
        summary = group['summary'][4096]
        if summary['meanFilterGain'] < .15 or summary['passed'] != len(new):
            raise ValueError('Denoise or glint target missed for ' + side)
        risk = [spread(np.stack(series), mask) for series in [raw, old, new]]
        if risk[2]['rms'] >= risk[1]['rms'] or summary['filteredRMSE'] >= group['summary']['previous']['filteredRMSE']:
            raise ValueError('Regression in ' + side)
        # Reject a reference mismatch. The reference has independent seeds and
        # sampling settings, so compare the scene/camera, not the pilot budget.
        source = json.loads((right / 'measurements.json').read_text())
        for seed in range(2008, 2016):
            ref = json.loads((reference / 'ref' / side / str(seed) / 'measurements.json').read_text())
            if any(ref[k] != source[k] for k in ['environment', 'source']) or any(
                ref['renders']['reference'][k] != source['renders']['filtered'][k]
                for k in ['camera', 'ambient', 'lights']
            ) or ref['renders']['reference']['job']['quality']['seed'] != seed:
                raise ValueError('Reference mismatch')
        fractions = [sample[4096]['fraction'] for sample in group['samples'].values()]
        stats[side] = dict(pixels=len(x), indices=np.flatnonzero(mask).tolist(),
                           raw=risk[0], previous=risk[1], current=risk[2],
                           reduction=1-risk[2]['rms']/risk[1]['rms'],
                           gainMin=min(fractions), gainMax=max(fractions),
                           aboveTarget=sum(value >= .15 for value in fractions))
    return stats


def check_portraits(root, versions, scorer):
    """Check raw parity and the signed correction across the full portrait."""
    dirs = [root / 'Portrait' / mode for mode in ('Before', 'After')]
    verify_pair(*dirs, 384, versions)
    for path in dirs:
        raw, final = [scorer['image'](str(path / key), 384, 384) for key in ('sobol', 'filtered')]
        delta = np.fromfile(path / 'denoiseDelta.f32', '<f4').reshape(384, 384, 3)
        if not np.array_equal(raw[:, :, 3], final[:, :, 3]) or not np.allclose(
                raw[:, :, :3]+delta, final[:, :, :3], rtol=1e-5, atol=1e-5):
            raise ValueError('Invalid portrait alpha or signed correction')


def right_reference(reference, scorer):
    """Use the fixed archive and sampling region for every extra right-eye control."""
    region = scorer['eye_region'](622, 295)
    target = np.mean([scorer['image'](str(reference / 'ref/b' / str(n) / 'reference'), 64, 64)[region[2], :3]
                      for n in range(2008, 2016)], axis=0)
    return region, target


def holdout(root, reference, scorer, score):
    """Score additional right-eye seeds separately from the fixed 16-seed set."""
    region, target = right_reference(reference, scorer)
    baseline = json.loads((root / 'Max/1006/b/measurements.json').read_text())
    result = {}
    for n in (3101, 3102):
        path = root / 'Holdout' / str(n) / 'b'
        meta = json.loads((path / 'measurements.json').read_text())
        run = meta['renders']['filtered']
        expected = baseline['renders']['filtered']
        if (meta['versions']['after'] != score['versions'][4096] or
                any(meta[key] != baseline[key] for key in ['environment', 'source']) or
                any(run[key] != expected[key] for key in ['camera', 'lights', 'ambient']) or
                run['job']['quality'] != dict(expected['job']['quality'], seed=n)):
            raise ValueError('Holdout configuration mismatch')
        result[n] = scorer['glossy_frame'](str(path), 64, region, target)
    return result


def budget_controls(root, reference, scorer, score):
    """Test the suggested 1024 floor separately. Do not pool with 4096."""
    region, target = right_reference(reference, scorer)
    results = {}
    for seed in (1006, 3101):
        before, after = [root / 'Budget' / mode / str(seed) / 'b' for mode in ('Before', 'After')]
        verify_pair(before, after, 64, score['versions'])
        config = json.loads((after / 'measurements.json').read_text())['renders']['filtered']['job']['quality']
        if config['seed'] != seed or config['transport']['sampling']['glossyMinSamples'] != 1024:
            raise ValueError('Wrong budget or seed')
        results[seed] = {p: scorer['glossy_frame'](str(path), 64, region, target)
                         for p, path in [('previous', before), ('current', after)]}
    return results


def main():
    root, previous, reference = (Path(p).resolve() for p in sys.argv[1:4])
    with contextlib.redirect_stdout(io.StringIO()):
        scorer = runpy.run_path('../chorono-render/scripts/score-transport.py')
        score = runpy.run_path(str(Path(__file__).with_name('compare-glossy.py')))['paired'](
            root, reference, scorer, previous_max=previous)
    stats = eye_study(root, previous, reference, scorer, score)
    check_portraits(root, score['versions'], scorer)
    extra = holdout(root, reference, scorer, score)
    controls = budget_controls(root, reference, scorer, score)
    for seed, pair in controls.items():
        if pair['current']['filtered']['rmse'] >= pair['previous']['filtered']['rmse']:
            raise ValueError('Regression at the lower sample budget for ' + str(seed))
    for n, result in extra.items():
        if result['fraction'] < .15 or not result['glintWithinLimits']:
            raise ValueError('Additional right-eye check failed for ' + str(n))
        print('additional seed', n, 'gain', result['fraction'], 'glint', result['glintWithinLimits'])
    for name, record in [('paired-score', score), ('spread', stats), ('holdout', extra), ('controls', controls)]:
        (root / (name + '.json')).write_text(json.dumps(record, allow_nan=False, indent=2))
    for side in stats:
        print(side, score[side]['summary'][4096], 'repeatability gain', stats[side]['reduction'],
              'seeds reaching 15%', stats[side]['aboveTarget'])


if __name__ == '__main__':
    main()
