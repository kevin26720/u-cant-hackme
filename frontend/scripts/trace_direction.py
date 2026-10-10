"""Direction-continuation tracer for skeleton pixels at junctions.

A plain BFS/graph walk has no notion of "straight through" — at a pixel
where two strokes cross (degree 4) or where anti-aliasing left a small
spur fused onto the real line (degree 3), it can just as easily turn
onto the wrong branch. A person tracing the mask by eye at a crossing
follows whichever continuation keeps going the same direction, not the
one that happens to turn sharply. This does that: at each step, among
the still-unvisited-in-this-walk candidate neighbors, it picks the one
whose direction from the current pixel is closest (smallest angle) to
the walk's recent heading — a local, principled rule, not a curve fit.
"""
import math


def neighbors8(y, x, pts):
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            p = (y + dy, x + dx)
            if p in pts:
                yield p


def _heading(path, window=6):
    """Average direction vector over the last `window` steps of path."""
    if len(path) < 2:
        return None
    tail = path[-window:]
    (y0, x0), (y1, x1) = tail[0], tail[-1]
    dy, dx = y1 - y0, x1 - x0
    n = math.hypot(dy, dx)
    if n < 1e-6:
        return None
    return dy / n, dx / n


def trace_direction(pts, start, first_step, max_len=None):
    """Walk from `start`, first moving toward `first_step`, then at every
    subsequent pixel continuing in whichever direction best matches the
    recent heading. Stops when it reaches a dead end (no unvisited
    neighbor) or a true endpoint (degree 1 in the full component) after
    the first step. Returns the ordered path."""
    if max_len is None:
        max_len = len(pts) + 5
    path = [start, first_step]
    visited = {start, first_step}
    current = first_step

    while len(path) < max_len:
        cand = [q for q in neighbors8(*current, pts) if q not in visited]
        if not cand:
            break
        # A true endpoint (degree 1 within the *whole* stroke network) —
        # nothing to continue onto, stop here; this is a real terminus.
        deg_here = sum(1 for _ in neighbors8(*current, pts))
        if deg_here == 1 and current != first_step:
            break
        if len(cand) == 1:
            nxt = cand[0]
        else:
            heading = _heading(path)
            if heading is None:
                nxt = cand[0]
            else:
                hy, hx = heading
                cy, cx = current
                def angle_cost(q):
                    qy, qx = q
                    dy, dx = qy - cy, qx - cx
                    n = math.hypot(dy, dx) or 1e-6
                    dot = (dy / n) * hy + (dx / n) * hx
                    return -dot  # smaller cost = more aligned with heading
                nxt = min(cand, key=angle_cost)
        path.append(nxt)
        visited.add(nxt)
        current = nxt

    return path
