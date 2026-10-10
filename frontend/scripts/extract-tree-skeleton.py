"""
Extract a precise node/edge skeleton from arbol2.png: detect every circle
(node) via Hough transform, then determine which pairs are actually
connected by testing curved-line ink coverage between them. Outputs JSON
(exact positions + connections) plus a debug PNG with node IDs and detected
edges drawn on top, so the graph can be visually checked against the source
before it's hand-transcribed into data.ts — this script only extracts
geometry, it makes no styling/design decisions.

Run with: python scripts/extract-tree-skeleton.py
"""
import json
import cv2
import numpy as np

SRC = "public/arbol2.png"
OUT_JSON = "public/arbol2-skeleton.json"
OUT_DEBUG = "public/arbol2-skeleton-debug.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape

# ── 1. Detect circles (nodes) ────────────────────────────────────────────
blurred = cv2.medianBlur(img, 5)
circles = cv2.HoughCircles(
    blurred, cv2.HOUGH_GRADIENT, dp=1, minDist=18,
    param1=80, param2=22, minRadius=6, maxRadius=45,
)
if circles is None:
    raise SystemExit("no circles detected — tune HoughCircles params")

circles = np.round(circles[0]).astype(int)
# De-dupe near-identical detections (Hough sometimes fires twice per node).
nodes = []
for x, y, r in circles:
    if any(np.hypot(x - n["x"], y - n["y"]) < max(r, n["r"]) * 0.6 for n in nodes):
        continue
    nodes.append({"id": len(nodes), "x": int(x), "y": int(y), "r": int(r)})

# ── 2. Ink mask, with node interiors punched out ─────────────────────────
_, ink = cv2.threshold(img, 235, 255, cv2.THRESH_BINARY_INV)  # 255 = ink
line_only = ink.copy()
for n in nodes:
    cv2.circle(line_only, (n["x"], n["y"]), int(n["r"] * 1.12), 0, thickness=-1)

# ── 3. Connectivity: try a handful of candidate curves per node pair,
#       keep the pair if the best one is mostly ink. ─────────────────────
def curve_points(ax, ay, bx, by, bow, n=40):
    mx, my = (ax + bx) / 2, (ay + by) / 2
    dx, dy = bx - ax, by - ay
    dist = max(np.hypot(dx, dy), 1)
    cx = mx - (dy / dist) * bow
    cy = my + (dx / dist) * bow
    pts = []
    for t in np.linspace(0, 1, n):
        x = (1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t ** 2 * bx
        y = (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t ** 2 * by
        pts.append((x, y))
    return pts

def ink_coverage(ax, ay, bx, by, bow):
    hits, total = 0, 0
    for x, y in curve_points(ax, ay, bx, by, bow):
        xi, yi = int(round(x)), int(round(y))
        if 0 <= xi < w and 0 <= yi < h:
            # small window tolerance for antialiasing / off-by-a-few-px curve
            window = line_only[max(0, yi - 2):yi + 3, max(0, xi - 2):xi + 3]
            if window.size and window.max() > 0:
                hits += 1
        total += 1
    return hits / total if total else 0

# The curve-sampling connectivity heuristic below turned out unreliable —
# in a diagram this dense, almost every candidate curve between two nearby
# nodes grazes *some* unrelated ink, so it over-connects massively (455
# "edges" on a 45-node tree that should have ~44). Rather than ship a
# guessed topology, this script now only extracts node positions (which
# Hough circle detection nails reliably) at 3x scale for legibility, and
# edges get traced by eye against this debug image and hand-encoded —
# more reliable than a heuristic here, and the whole point was fidelity.
SCALE = 3
debug = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
debug = cv2.resize(debug, (w * SCALE, h * SCALE), interpolation=cv2.INTER_NEAREST)
for n in nodes:
    cx, cy, r = n["x"] * SCALE, n["y"] * SCALE, n["r"] * SCALE
    cv2.circle(debug, (cx, cy), r, (0, 255, 0), 1)
    cv2.putText(debug, str(n["id"]), (cx - 10, cy + 6), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 255), 2)
cv2.imwrite(OUT_DEBUG, debug)

with open(OUT_JSON, "w") as f:
    json.dump({"width": w, "height": h, "nodes": nodes}, f, indent=2)

print(f"{len(nodes)} nodes -> {OUT_JSON}, {OUT_DEBUG}")
