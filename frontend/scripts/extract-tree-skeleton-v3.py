"""
Same node-detection approach as extract-tree-skeleton.py, adapted for the
new arbol3.png reference: white ink on a black background (arbol2.png was
the opposite — dark ink on white paper), and roughly 4x the resolution.
Detects every circle (node) via Hough transform; outputs JSON (positions)
plus a debug PNG with node IDs drawn on top, for visual cross-checking
against the source before anything gets hand-transcribed.

Run with: python scripts/extract-tree-skeleton-v3.py
"""
import json
import cv2
import numpy as np

SRC = "public/arbol3.png"
OUT_JSON = "public/arbol3-skeleton.json"
OUT_DEBUG = "public/arbol3-skeleton-debug.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape

blurred = cv2.medianBlur(img, 5)
circles = cv2.HoughCircles(
    blurred, cv2.HOUGH_GRADIENT, dp=1, minDist=60,
    param1=80, param2=25, minRadius=32, maxRadius=110,
)
if circles is None:
    raise SystemExit("no circles detected — tune HoughCircles params")

circles = np.round(circles[0]).astype(int)
nodes = []
for x, y, r in circles:
    if any(np.hypot(x - n["x"], y - n["y"]) < max(r, n["r"]) * 0.6 for n in nodes):
        continue
    nodes.append({"id": len(nodes), "x": int(x), "y": int(y), "r": int(r)})

# Sort top-to-bottom, left-to-right-ish for easier by-eye correlation.
nodes.sort(key=lambda n: (n["y"], n["x"]))
for i, n in enumerate(nodes):
    n["id"] = i

SCALE = 1  # already high-res; keep debug image at native size, just annotate
debug = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
for n in nodes:
    cx, cy, r = n["x"], n["y"], n["r"]
    cv2.circle(debug, (cx, cy), r, (0, 255, 0), 2)
    cv2.putText(debug, str(n["id"]), (cx - 14, cy + 8), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 255), 2)
cv2.imwrite(OUT_DEBUG, debug)

with open(OUT_JSON, "w") as f:
    json.dump({"width": w, "height": h, "nodes": nodes}, f, indent=2)

print(f"{len(nodes)} nodes -> {OUT_JSON}, {OUT_DEBUG}")
