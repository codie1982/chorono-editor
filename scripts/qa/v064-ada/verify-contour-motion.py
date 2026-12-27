"""Compare WebGL contour alpha in the 312 original poses of Yıldızlı Zarf.

The readback is bottom-up. The independent motion guides are top-down. A
photometric change or an inconsistent round trip vetoes the whole pixel in
both arms. These are defect proxies, not hand-labelled stroke endpoints.
"""
from pathlib import Path
import json
import sys

import cv2 as cv
import numpy as np

if len(sys.argv) not in (3, 4) or sys.argv[3:] not in ([], ["--plush"], ["--fast"], ["--fast1080"]):
    raise SystemExit("Usage: verify-contour-motion.py ROOT REPORT [--plush|--fast|--fast1080]")
ROOT, REPORT = map(Path, sys.argv[1:3])
HD = sys.argv[3:] == ["--fast1080"]
FAST = HD or sys.argv[3:] == ["--fast"]
PLUSH = sys.argv[3:] == ["--plush"] or (FAST and not HD)
CUTS = (0, 22, 63, 102, 137, 186, 219, 244, 312)
GROUPS = ("Before", "After")
if HD:
    CUTS = (0, 39, 88)
H, W = (1080, 1920) if HD else (720, 1280)
Y, X = np.mgrid[:H, :W].astype(np.float32)
cv.setNumThreads(2)
flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_FAST)


def frame(index):
    """Validate the source pose and read the two independent alpha planes."""
    stems = [ROOT / name / "frames" / f"frame_{index:06}.png" for name in GROUPS]
    clean = [p.with_suffix(".png.clean").read_text() for p in stems]
    if len(clean[0]) != 64 or clean[0] != clean[1]:
        raise ValueError(f"Unmatched pre-ink RGBA at {index}")
    gray = np.fromfile(str(stems[0]) + ".gray", np.uint8).reshape(H, W)
    ink = [np.fromfile(str(p) + ".ink", np.uint8).reshape(H, W)[::-1].copy() for p in stems]
    if FAST and index in CUTS[:-1]:
        if not np.array_equal(*ink) or stems[0].read_bytes() != stems[1].read_bytes():
            raise ValueError(f"History leaked into the start of shot {index}")
    # The unoutlined star close-up is a negative control. Verify both the
    # zero coverage and unchanged final PNG instead of scoring it as success.
    if not HD and 22 <= index < 63:
        if any(a.max() for a in ink) or stems[0].read_bytes() != stems[1].read_bytes():
            raise ValueError(f"Unexpected ink in the stars shot at {index}")
    elif not all(a.max() > 0 for a in ink):
        raise ValueError(f"Missing outline pass at {index}")
    return gray, ink


def warp(guide, neighbor, forward, backward):
    """Sample the neighbor in guide space with a 0.75 px round-trip veto."""
    x, y = X + forward[:, :, 0], Y + forward[:, :, 1]
    def sample(a):
        return cv.remap(a, x, y, cv.INTER_LINEAR)
    error = forward + sample(backward)
    good = (x >= 1) & (x < W-1) & (y >= 1) & (y < H-1)
    good &= error[:, :, 0]**2 + error[:, :, 1]**2 <= .75**2
    good &= cv.absdiff(guide, sample(neighbor[0])) <= 14
    return good, [sample(a) for a in neighbor[1]]


def metrics(index, current, prev, nxt, active):
    """Use a shared active mask. Count one-frame losses and positive spikes."""
    row = {"frame": index, "pixels": int(active.sum())}
    for name, a, b, c in zip(GROUPS, prev[1], current[1], nxt[1]):
        e = b[active].astype(float) - .5*(a[active].astype(float) + c[active])
        row[name] = dict(sse=float(np.square(e / 255).sum()),
                         lost=int((active & (a >= 102) & (c >= 102) & (b <= 30)).sum()),
                         flash=int((active & (a <= 30) & (c <= 30) & (b >= 102)).sum()))
    return row


def measure(start, end):
    """Keep a sliding window of three poses. Never estimate flow across cuts."""
    first = frame(start)
    mass = np.array([a.sum(dtype=float) for a in first[1]])
    rows = []
    for i in range(start+1, end):
        second = frame(i)
        mass += [a.sum(dtype=float) for a in second[1]]
        f = flow.calc(first[0], second[0], None)
        r = flow.calc(second[0], first[0], None)
        if i > start+1:
            nxt = warp(first[0], second, f, r)
            active = prev[0] & nxt[0]
            active &= np.maximum.reduce([*prev[1], *first[1], *nxt[1]]) >= 32
            rows.append(metrics(i-1, first, prev, nxt, active))
            # Fixed windows include nearby objects and are not semantic masks.
            for key, (starts, box) in boxes.items():
                if start not in starts:
                    continue
                mask = np.zeros_like(active)
                mask[box] = active[box]
                regions[key].append(metrics(i-1, first, prev, nxt, mask))
        prev = warp(second[0], first, r, f)
        first = second
    return rows, mass / 255


def aggregate(rows, mass=None):
    """Pool squared errors by eligible pixel, not by frame or shot."""
    n = sum(r["pixels"] for r in rows)
    values = {"triplets": len(rows), "pixels": n}
    if n == 0:
        return dict(values, reduction={})
    for i, name in enumerate(GROUPS):
        totals = {k: sum(row[name][k] for row in rows) for k in ("sse", "lost", "flash")}
        values[name] = dict(rms=(totals.pop("sse")/n)**.5, **totals)
        if mass is not None:
            values[name]["mass"] = float(mass[i])
    values["reduction"] = {k: round(100*(1-values["After"][k]/v), 3) if v else None
                           for k, v in values["Before"].items()}
    return values


boxes = {"portrait": ((63, 137), np.s_[65:590, 50:600]),
         "lamp": ((63, 137), np.s_[0:450, 765:1180])}
if PLUSH:
    boxes.update(bear=((219,), np.s_[142:560, 670:976]),
                 rabbit=((219,), np.s_[115:610, 195:659]),
                 forehead=((219,), np.s_[213:309, 700:893]))
if FAST:
    # Deliberately overlap the nape and hood where they occlude each other.
    boxes.update(crown=((63, 137), np.s_[60:280, 130:534]),
                 nape=((63, 137), np.s_[352:552, 65:360]),
                 shoulder=((63, 137), np.s_[478:684, 210:518]),
                 face=((63, 137), np.s_[252:450, 355:546]))
if HD:
    # Capture ordinals 0..38 and 39..87 refer to source 63..101 and 137..185.
    boxes = {key: ((0, 39), tuple(slice(s.start*3//2, s.stop*3//2) for s in box))
             for key, (_, box) in boxes.items()}
regions = {key: [] for key in boxes}
frames, shots = [], {}
total = np.zeros(2)
for start, stop in zip(CUTS, CUTS[1:]):
    rows, mass = measure(start, stop)
    frames.extend(rows)
    total += mass
    shots[start] = aggregate(rows, mass)
    print(start, shots[start]["reduction"], flush=True)
summary = aggregate(frames, total)
detail = {key: aggregate(rows) for key, rows in regions.items()}
print(summary)
print(detail)
report = dict(summary=summary, shots=shots, detail=detail, frames=frames)
if FAST:
    report["resolution"] = [W, H]
    report["sourceRangesInclusive"] = [[63, 101], [137, 185]] if HD else [[0, 311]]
    report["matchedShotStarts"] = len(CUTS) - 1
    report["matchedPreInkFrames"] = CUTS[-1]
if PLUSH or FAST:
    # Include the cold first pose in total time. Measure the median of all
    # per-frame timings and of the plush shot separately, excluding IPC.
    report["timingsMs"] = {}
    for name in GROUPS:
        gpu = json.loads((ROOT / name / "frames/gpu-backend.json").read_text())
        times = gpu["frameTimingsMs"]["captureMs"]
        device = {k: gpu[k] for k in ("engine", "renderer", "version")}
        if report.setdefault("device", device) != device:
            raise ValueError("Capture devices differ")
        if (not gpu["hardware"] or len(times) != CUTS[-1] or
                not all(np.isfinite(t) and t > 0 for t in times)):
            raise ValueError("Incomplete hardware timing run")
        report["timingsMs"][name] = dict(total=sum(times), median=float(np.median(times)),
                                        **({} if HD else {"plushMedian": float(np.median(times[219:244]))}),
                                        p95=float(np.percentile(times, 95)))
    print(report["timingsMs"])
REPORT.write_text(json.dumps(report, indent=2))

# Keep the full report for investigation even when an active shot regresses.
for key, row in [*shots.items(), *detail.items(), ("full", summary)]:
    if not row["pixels"]:
        if key != 22:
            raise ValueError(f"No comparable pixels in {key}")
        continue
    if FAST:
        if "mass" in row["Before"] and abs(row["reduction"]["mass"]) > 2:
            raise ValueError(f"Ink area drift in {key}")
        if row["After"]["rms"] > row["Before"]["rms"]:
            raise ValueError(f"Increased flicker in {key}")
        if key not in ("full", "portrait", "crown", "nape", "shoulder"):
            continue
    for metric in ("lost", "flash", "rms"):
        if row["After"][metric] >= row["Before"][metric]:
            raise ValueError(f"No improvement in {key} for {metric}")
