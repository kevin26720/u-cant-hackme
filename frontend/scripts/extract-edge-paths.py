"""
For every known edge (node A -> node B, positions already hand-verified —
see extract-tree-skeleton.py / data.ts), trace the ACTUAL connecting stroke
from public/arbol2.png instead of inventing a generic bezier bow. Endpoints
are known, so this is a constrained shortest-path-through-ink search
(skimage.graph.route_through_array), not blind edge detection — the
earlier blind heuristic over-connected badly, but "find the ink path
between these two specific points" is a much easier, reliable problem.

Output: public/arbol2-edge-paths.json — one simplified polyline (in
original 666x375 image-pixel space) per edge, ready to be scaled by the
same ×3 +60,+80 transform used for every node position.

Run with: python scripts/extract-edge-paths.py
"""
import json
import numpy as np
import cv2
from skimage.graph import route_through_array

SRC = "public/arbol2.png"
OUT_JSON = "public/arbol2-edge-paths.json"
OUT_DEBUG = "public/arbol2-edge-paths-debug.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape

# Ink cost field: cheap on ink, expensive off it, so the shortest path
# hugs the actual drawn stroke instead of cutting straight through blank
# space.
_, ink = cv2.threshold(img, 235, 255, cv2.THRESH_BINARY_INV)
# Dilate slightly so thin/antialiased stroke gaps don't break the path.
ink = cv2.dilate(ink, np.ones((3, 3), np.uint8), iterations=1)
cost = np.where(ink > 0, 1.0, 1000.0).astype(np.float64)

NODES = {
    # forense
    3: (48, 118), 4: (188, 200), 5: (148, 270), 6: (284, 318), 13: (214, 308),
    17: (188, 292), 20: (8, 188), 25: (222, 234), 28: (112, 202), 30: (130, 168),
    33: (106, 154), 34: (220, 266), 37: (92, 236), 39: (64, 220), 44: (86, 186),
    # cripto
    1: (358, 40), 2: (306, 182), 7: (360, 180), 8: (304, 40), 11: (332, 290),
    14: (384, 208), 15: (280, 96), 16: (384, 96), 18: (386, 238), 19: (384, 124),
    23: (334, 124), 24: (278, 206), 26: (332, 96), 40: (278, 124), 41: (280, 236),
}

EDGES = [
    # forense (prereq -> unlocks, from the root outward)
    (20, 3), (44, 20), (20, 39), (33, 3), (30, 33), (4, 30), (28, 44), (4, 28),
    (5, 28), (5, 37), (25, 4), (34, 25), (6, 34), (6, 13), (13, 17), (17, 5),
    # cripto
    (15, 8), (26, 8), (26, 1), (16, 1), (40, 15), (23, 26), (19, 16), (2, 40),
    (2, 23), (7, 23), (7, 19), (24, 2), (41, 24), (11, 41), (14, 7), (18, 14),
    (11, 18),
]


def simplify(points, epsilon=1.5):
    """Douglas-Peucker via cv2, on an (N,2) array of (x,y) points."""
    arr = np.array(points, dtype=np.float32).reshape(-1, 1, 2)
    approx = cv2.approxPolyDP(arr, epsilon, closed=False)
    return approx.reshape(-1, 2).tolist()


results = {}
debug = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
rng = np.random.default_rng(7)
MARGIN = 55  # local search window around each edge's two endpoints

for a, b in EDGES:
    ax, ay = NODES[a]
    bx, by = NODES[b]

    # Search only a local window around the two endpoints — in a dense
    # graph with lots of crossing strokes, a global shortest-path-through-
    # ink search will happily "cheat" through a nearby unrelated stroke if
    # that's shorter, even though it's not the one actually connecting A
    # and B. Restricting the search area keeps it honest.
    x0 = max(0, min(ax, bx) - MARGIN)
    x1 = min(w, max(ax, bx) + MARGIN)
    y0 = max(0, min(ay, by) - MARGIN)
    y1 = min(h, max(ay, by) + MARGIN)
    local_cost = cost[y0:y1, x0:x1]

    indices, total_cost = route_through_array(
        local_cost, (ay - y0, ax - x0), (by - y0, bx - x0), fully_connected=True
    )
    pts_yx = np.array(indices)
    pts_xy = pts_yx[:, ::-1] + np.array([x0, y0])  # -> (x, y), back to full-image space
    simplified = simplify(pts_xy, epsilon=3.0)
    results[f"{a}-{b}"] = simplified

    # A path that's genuinely tracking ink the whole way costs ~1/step;
    # one that got forced through blank space anywhere costs much more.
    # Flag those instead of silently shipping a guessed straight line.
    avg_cost = total_cost / max(len(pts_yx), 1)
    if avg_cost > 3:
        print(f"  SUSPECT {a}-{b}: avg step cost {avg_cost:.1f} (window {x1-x0}x{y1-y0})")

    color = tuple(int(c) for c in rng.integers(60, 255, size=3))
    for i in range(len(simplified) - 1):
        cv2.line(debug, tuple(map(int, simplified[i])), tuple(map(int, simplified[i + 1])), color, 1)

with open(OUT_JSON, "w") as f:
    json.dump(results, f)
cv2.imwrite(OUT_DEBUG, cv2.resize(debug, (w * 3, h * 3), interpolation=cv2.INTER_NEAREST))

print(f"{len(results)} edge paths -> {OUT_JSON}, {OUT_DEBUG}")
