"""C12 and C14 motion-compensated shadow error against independently sampled poses.
Inputs are top-down pre-ink 8-bit luma, PNG and untouched contour bytes.
The same guide, reprojection validity and mask are used for every candidate.
"""
import json
from pathlib import Path
import sys

import cv2 as cv
import numpy as np
from motion_guide import warp

if len(sys.argv) != 4 or sys.argv[3] not in ("film", "portrait", "lamp"):
    raise SystemExit("Usage: verify-shadow-motion.py ROOT OUTPUT film|portrait|lamp")
ROOT, OUTPUT = map(Path, sys.argv[1:3])
FILM = sys.argv[3] == "film"
LAMP = sys.argv[3] == "lamp"
RUNS = (["film/Before", "film/After"] if FILM or LAMP else
        ["key/Before", "equal/Before", "tight/After"])
REFERENCE = "studio/Before" if FILM else "ref/Before"
CUTS = [0, 22, 63, 102, 137, 186, 219, 244, 312] if FILM else [0, 39, 88]
if LAMP:
    CUTS = [0, 35, 84, 152]  # film 102–136, 137–185, 244–311
# The window spans both turns. Bright skin-like pixels exclude the background,
# irises and dark hair. This is a diagnostic window, not a semantic face ID.
ROI = np.s_[:, :] if FILM else np.s_[115:510, 255:719] if LAMP else np.s_[220:495, 290:675]
Y, X = np.mgrid[:720, :1280].astype(np.float32)[:, ROI[0], ROI[1]].copy()
X -= X[0, 0].item()
Y -= Y[0, 0].item()
cv.setNumThreads(2)
flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_FAST)


def path(run, index):
    """Resolve capture ordinals, not source film time."""
    return ROOT / run / "frames" / f"frame_{index:06d}.png"


def gray(run, index):
    """Load pre-ink luma, rejecting any other resolution."""
    return np.fromfile(str(path(run, index)) + ".gray", np.uint8).reshape(720, 1280)[ROI].copy()


def frame(i):
    """Store one signed residual per candidate. Reject any contour change."""
    ink = path(RUNS[0], i).with_suffix(".png.ink").read_bytes()
    if len(ink) != 720*1280:
        raise ValueError("Wrong ink size")
    for run in RUNS[1:] + [REFERENCE]:
        if ink != path(run, i).with_suffix(".png.ink").read_bytes():
            raise ValueError(f"Changed contours {run} at {i}")
    ref = gray(REFERENCE, i)
    residuals = [gray(run, i).astype(np.float32) - ref for run in RUNS]
    if FILM:
        return ref, residuals, np.ones(ref.shape, bool), None
    guide = gray("off/Before", i)
    if not LAMP and path("off/Before", i).read_bytes() != path("off/After", i).read_bytes():
        raise ValueError(f"Changed no-shadow control at {i}")
    b, g, r = cv.split(cv.imread(str(path("off/Before", i)))[ROI])
    skin = (r > 180) & (g > 92) & (b > 65) & (r.astype(int) > g + 20.)
    if LAMP:
        # Saturated red channel is valid on the lamp side. Use the same
        # no-shadow support on all arms. These are face windows, not labels.
        skin = (r > 135) & (g > 63) & (b > 45) & (r.astype(int) > g + 20)
    attenuation = guide.astype(np.float32) - ref
    edge = (cv.dilate(attenuation, None) - cv.erode(attenuation, None)) >= 12
    return guide, residuals, skin & edge, attenuation


def shot(start, stop):
    """Accumulate cover, single-frame residuals and registered second differences.
    Motion is estimated once per direction from the common control. Exclude
    both endpoints and never extrapolate over shot boundaries.
    """
    sums = np.zeros((len(RUNS), 6))
    valid = pixels = 0
    first = frame(start)
    for i in range(start, stop):
        if i > start:
            second = frame(i)
            f = flow.calc(first[0], second[0], None)
            b = flow.calc(second[0], first[0], None)
            if i > start+1:
                nxt = warp(first[0], second, f, b, X, Y)
                good = prev[0] & nxt[0] & first[2]
                valid += int(good.sum())
                for j, (a, error, c) in enumerate(zip(prev[1], first[1], nxt[1])):
                    high = (error - .5*(a+c))[good]
                    sums[j, 2] += np.square(high).sum(dtype=float)
                    sums[j, 3] += (np.abs(high) >= 8).sum()
            prev = warp(second[0], first, b, f, X, Y)
            first = second
        active = first[2]
        pixels += int(active.sum())
        for j, error in enumerate(first[1]):
            samples = error[active]
            sums[j, 0] += np.square(samples).sum(dtype=float)
            sums[j, 1] += np.abs(samples).sum(dtype=float)
            if not FILM:
                ref = first[3][active]
                # Signed attenuation in display levels. The same 16-level
                # boundary on both images isolates coverage mismatches.
                sums[j, 4] += ((ref >= 16) != (ref-samples >= 16)).sum()
                sums[j, 5] += samples.sum(dtype=float)
    if not valid or not pixels:
        raise ValueError("No measurable coverage")
    return sums, valid, pixels


def summary(sums, valid, pixels):
    """Pool errors by the number of qualifying pixels in each measurement."""
    scores = {}
    for run, row in zip(RUNS, sums):
        scores[run] = dict(rmse=float(np.sqrt(row[0]/pixels)), mae=float(row[1]/pixels),
                           flickerRms=float(np.sqrt(row[2]/valid)), spikes=int(row[3]))
        if not FILM:
            scores[run].update(boundaryDisagreements=int(row[4]), bias=float(row[5]/pixels))
    return dict(registeredPixels=valid, samples=pixels, scores=scores)


rows = []
for start, stop in zip(CUTS, CUTS[1:]):
    rows.append(shot(start, stop))
    print(start, summary(*rows[-1]), flush=True)
total = summary(*(sum(values) for values in zip(*rows)))
print("Total", total)
result = dict(count=CUTS[-1], cuts=CUTS, reference=REFERENCE, inkEqual=True,
              shots=[summary(*row) for row in rows], total=total)
OUTPUT.write_text(json.dumps(result, indent=2)+"\n")
# Fail on a per-shot regression even if a longer, easier shot dominates.
for row in result["shots"]:
    scores = row["scores"]
    for other in RUNS[:-1]:
        if scores[RUNS[-1]]["flickerRms"] > scores[other]["flickerRms"]:
            raise ValueError(f"More flicker than {other}")
for other in RUNS[:-1]:
    terms = ["rmse", "flickerRms", "spikes"]
    if not FILM:
        terms.append("boundaryDisagreements")
    for key in terms:
        if total["scores"][RUNS[-1]][key] >= total["scores"][other][key]:
            raise ValueError(f"No improvement in {key} relative to {other}")
