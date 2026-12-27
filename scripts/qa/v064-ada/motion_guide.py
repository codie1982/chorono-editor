"""Shared, top-down pixel registration for offline render comparisons."""
import cv2 as cv


def warp(guide, neighbor, forward, backward, X, Y):
    """Sample the neighbor in guide space with a 0.75 px round-trip veto."""
    H, W = guide.shape
    x, y = X + forward[:, :, 0], Y + forward[:, :, 1]
    def sample(a):
        return cv.remap(a, x, y, cv.INTER_LINEAR)
    error = forward + sample(backward)
    good = (x >= 1) & (x < W-1) & (y >= 1) & (y < H-1)
    good &= error[:, :, 0]**2 + error[:, :, 1]**2 <= .75**2
    good &= cv.absdiff(guide, sample(neighbor[0])) <= 14
    return good, [sample(a) for a in neighbor[1]]
