"""Compare CPU HDR sampling revisions on matched Ada portraits in linear RGB.

Run from the Editor checkout with the three directories documented in README.md.
The fixed eye cutouts are checked separately using the R3 reference and scorer.
"""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import runpy
import sys

import numpy as np


SEEDS = (1006, 3101, 3102)
LUMA = np.array([.2126, .7152, .0722])
PHASES = ('Before', 'After')


def read(path, size, seed, engine, fixed=False):
    """Validate provenance and reconstruct the unclamped native output from its AOVs."""
    meta = json.loads((path / 'measurements.json').read_text())
    result = meta['renders']['filtered']
    job = result['job']
    q = job['quality']
    transport = q['transport']
    sampling = transport['sampling']
    if (job['width'] != size or job['height'] != size or job['device'] != 'cpu'
            or q['seed'] != seed or q['spp'] != (128 if fixed else 8)
            or meta['versions']['after'] != engine
            or transport['denoise'] != dict(method='oidnRT', strength=.8, guides='prefilter')
            or sampling.get('adaptive') != (None if fixed else 'pilot-v1')
            or sampling.get('glossyMinSamples') != (None if fixed else 4096 if size == 384 else 1024)):
        raise ValueError('Wrong profile or executable in ' + str(path))
    for key, file in [('raw', 'filtered.rgba32f'), ('png', 'filtered.png')]:
        if hashlib.sha256((path / file).read_bytes()).hexdigest() != result[key]:
            raise ValueError('Image digest mismatch in ' + str(path))

    def plane(name, channels=3):
        values = np.fromfile(path / name, '<f4').reshape(size, size, channels)
        if not np.isfinite(values).all():
            raise ValueError('Non-finite values in ' + str(path / name))
        return values

    raw = plane('sobol.rgba32f', 4)
    final = plane('filtered.rgba32f', 4)
    delta = plane('denoiseDelta.f32')
    if not np.array_equal(raw[:, :, 3], final[:, :, 3]):
        raise ValueError('Denoised coverage mismatch')
    layers = sum(plane(k + '.f32') for k in ('primary', 'directD', 'directG', 'indirectD', 'indirectG'))
    for a, b in [(raw[:, :, :3], layers), (final[:, :, :3], raw[:, :, :3] + delta)]:
        if np.any(np.abs(a - b) > 1e-5 * np.maximum(1., np.abs(a))):
            raise ValueError('Invalid layer sum in ' + str(path))
    # Only the seed, resolution and budgets differ between controls. Job
    # UUIDs and generated scene hashes are independent of the asset digests.
    for field in ('spp', 'seed'):
        del q[field]
    for field in ('adaptive', 'glossyMinSamples'):
        sampling.pop(field, None)
    config = [meta[k] for k in ('source', 'litCopy', 'environment')]
    config.extend(result[k] for k in ('camera', 'ambient', 'lights'))
    config.extend([q, job['output'], job['display'], job['threads']])
    return config, (raw, final)


def regions(planes):
    """Restrict the common footprint to opaque 3×3 windows. Exclude both eye boxes."""
    size = planes[0].shape[0]
    y, x = np.indices((size, size)) * 384 / size
    opaque = np.logical_and.reduce([p[:, :, 3] >= 1 - 1e-6 for p in planes])
    inside = np.pad(np.lib.stride_tricks.sliding_window_view(opaque, (3, 3)).all(axis=(-1, -2)), 1)
    eyes = ((np.abs(x - 142) < 22) | (np.abs(x - 227) < 24)) & (y >= 151) & (y < 207)
    head = inside & (y >= 14) & (y < 272) & ~eyes
    face = (x >= 111) & (x < 269) & (y >= 134) & (y < 261)
    return dict(head=head, face=head & face, hair=head & ~face)


def assess(image, masks, reference):
    """Count isolated bright peaks over eight neighbours at several contrasts."""
    rgb = image[:, :, :3]
    y = rgb @ LUMA
    windows = np.lib.stride_tricks.sliding_window_view(y, (3, 3)).reshape(len(y)-2, len(y)-2, 9)
    peak = np.pad(np.delete(windows, 4, axis=2).max(axis=2), 1)
    scores = {}
    for name, mask in masks.items():
        counts = {limit: int((mask & (y > .05) & (y > (1 + limit / 100) * peak)).sum())
                  for limit in (10, 20, 25, 50)}
        stats = dict(counts=counts, meanY=y[mask].mean())
        if reference is not None:
            stats['rmse'] = np.sqrt(np.mean((rgb[mask] - reference[mask]) ** 2))
        scores[name] = stats
    return scores


def portraits(root, size, engines, expected):
    """Compare identical profiles across engines and pool counts only at like resolution."""
    large = size == 768
    runs = {}
    for n in (SEEDS[:1] if large else SEEDS):
        pair = {}
        for phase in PHASES:
            path = root / 'Large' / phase if large else root / phase / str(n)
            config, pair[phase] = read(path, size, n, engines[phase])
            if expected != config:
                raise ValueError('Changed camera, lighting, asset or sampling in ' + str(path))
        runs[n] = pair
    controls = []
    if not large:
        for n, phase in [(4040, 'After'), (4041, 'Before')]:
            config, (raw, _) = read(root / 'Control' / str(n), size, n, engines[phase], fixed=True)
            if expected != config:
                raise ValueError('Mismatched control')
            controls.append(raw)
    reference = np.mean([p[:, :, :3] for p in controls], axis=0, dtype='float64') if controls else None
    masks = regions(controls + [r[0] for pair in runs.values() for r in pair.values()])
    counts = {k: int(m.sum()) for k, m in masks.items()}
    if counts['head'] < size * size / 3:
        raise ValueError('Insufficient common coverage')
    samples = {}
    for n, pair in runs.items():
        before, after = [pair[key][0][:, :, 3] for key in PHASES]
        sample = dict(alphaChanges=int((before != after).sum()))
        for phase, (raw, final) in pair.items():
            sample[phase] = dict(raw=assess(raw, masks, reference), final=assess(final, masks, reference))
        samples[n] = sample
    for region in masks:
        for output in ('raw', 'final'):
            old, new = [[s[p][output][region] for s in samples.values()] for p in PHASES]
            peaks = [sum(row['counts'][25] for row in group) for group in [old, new]]
            energy = sum(row['meanY'] for row in new) / sum(row['meanY'] for row in old) - 1
            print(size, region, output, peaks, 'mean change', round(energy, 6))
            if peaks[1] >= peaks[0] or abs(energy) > .02:
                raise ValueError('Peak count or average lighting regression')
    if controls:
        for s in samples.values():
            if s['After']['final']['head']['rmse'] >= s['Before']['final']['head']['rmse']:
                raise ValueError('Error increased against fixed-budget controls')
    return dict(pixels=counts, samples=samples)


def main():
    """Reuse R3's fixed glint masks and separate the crop check from full frames."""
    root, previous, reference = (Path(p).resolve() for p in sys.argv[1:4])
    with contextlib.redirect_stdout(io.StringIO()):
        scorer = runpy.run_path('../chorono-render/scripts/score-transport.py')
        paired = runpy.run_path(str(Path(__file__).with_name('compare-glossy.py')))['paired']
        eyes = paired(root, reference, scorer, partial=True, previous_max=previous)
    if any(set(eyes[side]['samples']) != {1006} for side in 'ab') or eyes['both'] != [1006]:
        raise ValueError('Missing or invalid 1006 glint checks')
    engines = dict(Before=eyes['versions']['previous'], After=eyes['versions'][4096])
    if len(set(engines.values())) != 2:
        raise ValueError('Expected distinct binaries')
    expected, _ = read(root / 'Before/1006', 384, 1006, engines['Before'])
    # A camera crop uses a different framing. Verify each historical
    # source separately rather than treating it as a full portrait.
    for side in 'ab':
        for seed in range(2008, 2016):
            path = reference / 'ref' / side / str(seed) / 'measurements.json'
            ref = json.loads(path.read_text())
            job = ref['renders']['reference']['job']
            if ([ref[k] for k in ('source', 'litCopy', 'environment')] != expected[:3]
                    or job['quality']['seed'] != seed or job['quality']['spp'] != 1024):
                raise ValueError('Wrong eye reference in ' + str(path))
    scores = {s: portraits(root, s, engines, expected) for s in (384, 768)}
    scores.update(engines=engines, eyes=eyes)
    (root / 'firefly.json').write_text(json.dumps(scores, allow_nan=False, indent=2))


if __name__ == '__main__':
    main()
