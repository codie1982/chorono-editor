"""Compare closed-mouth frames with band-energy troughs in decoded speech.
This is an acoustic consistency check, not forced alignment or phoneme truth.
The script never reads synthesis marks. The window is centered on each
maximal closed run after speech starts, including one frame of tolerance.
"""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np


def check(name, first):
    """Use the recorded dialogue stem and private clip keys at 24 fps."""
    source = Path('artifacts/QA64-Depth/Shots') / name / (name+'.chorono.json')
    scene = json.loads(source.read_text())
    actor = next(layer for layer in scene['layers'] if layer['id'] == 'ada')
    tracks = actor['model3d']['animation']['clips'][0]['tracks']
    keys = next(track for track in tracks if track['target'].endswith('viseme.MBP'))['keyframes']
    runs = []
    for key in keys:
        frame = round(key['timeMs']*24/1000)
        if frame < first or key['value'] < 0.99:
            continue
        if not runs or frame > runs[-1][-1]+1:
            runs.append([])
        runs[-1].append(frame)
    audio = Path('artifacts/QA64-Final/Dialogue') / (name+'.mp3')
    raw = subprocess.check_output(['ffmpeg','-v','error','-i',str(audio),'-ar','24000','-ac','1','-f','f32le','-'])
    samples = np.frombuffer(raw, '<f4')
    # A 30 ms Hann window every 5 ms. Exclude low nasal voicing below 533 Hz.
    windows = np.lib.stride_tricks.sliding_window_view(samples,720)[::120]
    magnitude = abs(np.fft.rfft(windows*np.hanning(720)))[:,16:160]
    db = 20*np.log10(1e-7+magnitude.mean(1))
    times = (np.arange(len(db))*.005+.015)*24+first
    rows = []
    for run in runs:
        region = (times >= run[0]-1) & (times <= run[-1]+1)
        adjacent = (times >= run[0]-3) & (times <= run[-1]+3)
        trough = np.argmin(np.where(region,db,np.inf))
        contrast = float(np.percentile(db[adjacent],90) - db[trough])
        distance = max(0,run[0]-times[trough],times[trough]-run[-1])
        rows.append(dict(frames=run, troughFrame=round(float(times[trough]),2),
                         distanceFrames=round(float(distance),2),contrastDb=round(contrast,2)))
        if not (distance <= 1 and contrast >= 6):
            raise ValueError((name, rows))
    if len(rows) != (1 if name == 'P44' else 4):
        raise ValueError('Unexpected closure count')
    return rows


if __name__ == '__main__':
    report = {name:check(name,start) for name,start in [('P44',56),('P94',48)]}
    print(report)
    Path(sys.argv[1]).write_text(json.dumps(report,indent=2))
