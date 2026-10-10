"""Shared spur-pruning helper: standard morphological skeleton pruning —
repeatedly strip degree-1 (endpoint) pixels for K iterations. A short
spur (antialiasing/quantization noise off a real stroke, a handful of
px) disappears completely; a real stroke between two nodes (hundreds of
px) just retreats K px from each end, which is harmless since node
association already matches "nearest node within a margin", not an
exact pixel."""
import numpy as np


def neighbors8(y, x):
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            yield y + dy, x + dx


def prune_spurs(skel_bool, iterations=8):
    skel = skel_bool.copy()
    for _ in range(iterations):
        ys, xs = np.where(skel)
        pts = set(zip(ys.tolist(), xs.tolist()))
        if not pts:
            break
        remove = [p for p in pts if sum(1 for q in neighbors8(*p) if q in pts) <= 1]
        if not remove:
            break
        for (y, x) in remove:
            skel[y, x] = False
    return skel
