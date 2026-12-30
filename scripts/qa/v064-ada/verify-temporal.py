"""Check matched P44 renders on untouched scene-linear planes before MP4 encoding."""
from collections import deque
from hashlib import sha256
from pathlib import Path
import gzip
import json
import struct
import sys
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

root = Path(sys.argv[1])
poses = json.loads((root / 'poses/poses.json').read_text())['hashes']
size = (252, 448)
y_weights = np.array([.2126, .7152, .0722], dtype=np.float64)


def read_pair(folders, i, entries):
    """Verify immutable inputs and return log-luminance, stable IDs and eye visibility."""
    a, b = entries
    for key in ('index', 'capture', 'source', 'raw'):
        assert a[key] == b[key], (i, key)
    assert a['index'] == i
    if not i:
        assert a['linear'] == b['linear'] and a['png'] == b['png']
    colors, tags = [], []
    for folder, meta in zip(folders, entries):
        plane = (folder / f'{i}.rgba32f').read_bytes()
        assert sha256(plane).hexdigest() == meta['linear']
        assert sha256((folder / f'{i}.png').read_bytes()).hexdigest() == meta['png']
        colors.append(np.frombuffer(plane, '<f4').reshape(*size, 4))
        tags.append(np.fromfile(folder / f'{i}.materialId.u32', '<u4').reshape(size))
    assert np.array_equal(*tags) and np.array_equal(*(c[..., 3] for c in colors))
    colors = np.stack(colors)
    assert np.isfinite(colors).all()
    ids = tags[0]
    stable = np.where(colors[0, ..., 3] == 1, ids, 0)
    y = colors[..., :3] @ y_weights
    return np.log1p(y), stable, y


def joints(frame):
    """Read the exported eyes, jaw and camera, independent of the measured lighting."""
    with gzip.open(root / f'poses/{frame}.glb.gz', 'rb') as stream:
        length, = struct.unpack('<I', stream.read(20)[12:16])
        scene = json.loads(stream.read(length))
    camera, = [n['matrix'] for n in scene['nodes'] if 'camera' in n]
    bones = {n.get('name'): n.get('matrix') for n in scene['nodes']}
    return {'eyes': [camera, bones['Ada_EyeL'], bones['Ada_EyeR']],
            'head': [camera, bones['Ada_Jaw']]}


def compare(control):
    """RMS of deviation from temporal interpolation over three opaque frames.
    Erode each surface by one pixel and require all 27 labels to agree.
    Authored motion contributes to the animation residual. Only the second,
    independent-seed constant pose isolates pure sampling noise.
    """
    prefix = 'Control' if control else ''
    dirs = [root / (prefix + name) for name in ('Before', 'After')]
    runs = [json.loads((f / 'frames.json').read_text()) for f in dirs]
    first, second = runs
    assert second['settings']['transport'].pop('temporal') is True
    for key in ('settings', 'environment', 'source', 'fps'):
        assert first[key] == second[key], key
    ids = json.loads((dirs[0] / '0.identities.json').read_text())
    ids = {v[1]: int(k) for k, v in ids.items() if len(v) == 3}
    groups = {'head': [ids['n66']], 'eyes': [ids['n71'],ids['n73']],
              'leftEye': [ids['n71']], 'rightEye': [ids['n73']]}
    count = 12 if control else 144
    assert all(len(r['frames']) == count for r in runs)
    assert len(set(m['raw'] for m in first['frames'])) > 1
    window = deque(maxlen=3)
    total = {key: np.zeros(3) for key in groups}
    # A change in the iris position is real signal. Report it in the full
    # series and separately aggregate all windows of verified still gaze.
    if not control:
        motion = [joints(i) for i in range(count)]
        total['fixedJawHead'] = np.zeros(3)
        total['movingJawHead'] = np.zeros(3)
        total['fixedGazeEyes'] = np.zeros(3)
        total['movingGazeEyes'] = np.zeros(3)
    energy = np.zeros(2)
    peaks = []
    blink = [[], []]
    for i, pair in enumerate(zip(first['frames'], second['frames'])):
        for m in pair:
            assert m['capture'] == poses[24 if control else i]
            if control:
                assert m['seed'] == 1000+i
        log_y, tags, y = read_pair(dirs, i, pair)
        energy += y.sum(axis=(1,2))
        eyes = np.isin(tags, groups['eyes'])
        if eyes.any():
            peaks.append(y[:,eyes].max(axis=1))
        for j, eye in enumerate(groups['eyes']):
            if not np.any(tags == eye):
                blink[j].append(i)
        blocks = sliding_window_view(tags, (3,3))
        inside = tags[1:-1,1:-1]
        valid = (blocks == inside[...,None,None]).all(axis=(2,3))
        window.append((log_y[:,1:-1,1:-1], np.where(valid, inside, 0)))
        if len(window) < 3:
            continue
        (a, ia), (b, ib), (c, ic) = window
        stable = (ia == ib) & (ib == ic)
        error = np.square(b - .5*(a+c))
        for group, values in groups.items():
            mask = stable & np.isin(ib, values)
            contribution = np.array([*error[:,mask].sum(axis=1), mask.sum()])
            total[group] += contribution
            if group in ('eyes','head') and not control:
                fixed = motion[i-2][group] == motion[i-1][group] == motion[i][group]
                part = 'GazeEyes' if group == 'eyes' else 'JawHead'
                total[('fixed' if fixed else 'moving') + part] += contribution
    report = {'frames':count, 'meanEnergyChangePercent':100*(energy[1]/energy[0]-1),
              'medianEyePeakY':np.median(peaks,axis=0).tolist(), 'noVisibleEyeInterior':blink}
    for group, (a, b, samples) in total.items():
        assert a>0 and samples>0
        report[group] = dict(beforeRMS=np.sqrt(a/samples), afterRMS=np.sqrt(b/samples),
                             reductionPercent=100*(1-np.sqrt(b/a)), samples=int(samples))
    return report


if __name__ == '__main__':
    results = {'animation':compare(False), 'staticControl':compare(True)}
    text = json.dumps(results, indent=2, allow_nan=False)
    print(text)
    (root / 'metrics.json').write_text(text + '\n')
    for run in results.values():
        for group in ('eyes','head'):
            assert run[group]['afterRMS'] < run[group]['beforeRMS']
