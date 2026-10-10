"""Pixel-graph shortest-path walker (BFS, unweighted). Earlier version
required visiting every pixel in the component (Hamiltonian path) — too
strict: a stroke with a tiny anti-aliasing artifact (a couple of pixels
forming a redundant micro-loop fused onto the main line) has no path
that touches every pixel, even though the real connecting path between
its two ends obviously still exists and is trivial to find. BFS shortest
path over the real pixel-adjacency graph gives that real path — still
100% derived from actual pixel connectivity, just not required to detour
through redundant fuzz."""
from collections import deque


def neighbors8(y, x, pts):
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            p = (y + dy, x + dx)
            if p in pts:
                yield p


def bfs_path(pts, start, target):
    """Shortest path (in pixel-steps) from start to target through pts,
    8-connected. Returns the ordered pixel list, or None if unreachable
    (shouldn't happen within one connected component, but never silently
    guessed)."""
    if start == target:
        return [start]
    prev = {start: None}
    q = deque([start])
    while q:
        cur = q.popleft()
        if cur == target:
            break
        for nb in neighbors8(*cur, pts):
            if nb not in prev:
                prev[nb] = cur
                q.append(nb)
    if target not in prev:
        return None
    path = [target]
    while path[-1] != start:
        path.append(prev[path[-1]])
    path.reverse()
    return path


def walk_all_pixels(pts, start, target):
    """Kept name for drop-in compatibility with existing call sites —
    now backed by BFS shortest-path rather than a full-coverage walk."""
    return bfs_path(pts, start, target)
