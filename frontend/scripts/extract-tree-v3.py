"""
Programmatic node + edge extraction from public/arbol3.png — no manual
coordinate entry, no hand-approximated curves. Every number in the output
JSON is derived from the image itself:

  1. Binarize (white circles/strokes on black background).
  2. Morphological OPENING with a disc kernel wider than the connector
     stroke but narrower than the smallest real node — erases every thin
     curved stroke while leaving the solid circular node blobs intact
     (this is what Hough was getting wrong: it fired on curved arc
     segments of the connector strokes too, opening can't do that since
     a thin stroke has no interior thick enough to survive erosion).
  3. Contour the survivors -> each is a real node's (x, y, r).
  4. Erase a slightly-enlarged copy of every node circle from the
     original binary mask, leaving just the bare connector strokes.
  5. Skeletonize what's left (skimage) to the connector strokes' true
     centerlines.
  6. Each skeleton connected component is one edge's stroke (nodes cut
     it apart from its neighbors). Walk it pixel-by-pixel from one loose
     end to the other (real graph walk over 8-connected skeleton pixels,
     not curve fitting) to get an ordered point sequence, then figure out
     which two nodes its two ends actually terminate nearest to.
  7. Simplify the ordered pixel sequence into an SVG path.

Run with: python scripts/extract-tree-v3.py
"""
import json
import cv2
import numpy as np
from skimage.morphology import skeletonize
from scipy import ndimage

SRC = "public/arbol3.png"
OUT_JSON = "public/arbol3-extracted.json"
OUT_NODES_DEBUG = "public/arbol3-nodes-debug.png"
OUT_SKEL_DEBUG = "public/arbol3-skeleton-only.png"
OUT_OVERLAY = "public/arbol3-overlay-debug.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape
_, binary = cv2.threshold(img, 127, 255, cv2.THRESH_BINARY)  # 255 = ink (white on black)

# ── 1. Nodes via opening (survives only shapes thicker than the kernel) ──
KERNEL_R = 15
kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (KERNEL_R * 2 + 1, KERNEL_R * 2 + 1))
opened = cv2.morphologyEx(binary, cv2.MORPH_OPEN, kernel)

contours, _ = cv2.findContours(opened, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
nodes = []
for c in contours:
    area = cv2.contourArea(c)
    if area < 200:
        continue
    (cx, cy), r = cv2.minEnclosingCircle(c)
    nodes.append({"x": float(cx), "y": float(cy), "r": float(r), "area": float(area)})

# Sort + id top-to-bottom then left-to-right for stable, human-checkable IDs.
nodes.sort(key=lambda n: (round(n["y"] / 40), n["x"]))
for i, n in enumerate(nodes):
    n["id"] = i

radii = sorted(n["r"] for n in nodes)
print(f"{len(nodes)} nodes detected. radius range {radii[0]:.0f}-{radii[-1]:.0f}")
print("radii:", [round(r) for r in radii])

# Debug: nodes only, drawn on the source.
debug_nodes = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
for n in nodes:
    cv2.circle(debug_nodes, (int(n["x"]), int(n["y"])), int(n["r"]), (0, 255, 0), 2)
    cv2.putText(debug_nodes, str(n["id"]), (int(n["x"]) - 12, int(n["y"]) + 6),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2)
cv2.imwrite(OUT_NODES_DEBUG, debug_nodes)

# ── 2. Erase nodes (enlarged a touch) from the binary mask -> bare strokes ──
strokes = binary.copy()
for n in nodes:
    cv2.circle(strokes, (int(n["x"]), int(n["y"])), int(n["r"] * 1.08), 0, thickness=-1)

# ── 3. Skeletonize the bare strokes ──────────────────────────────────────
skel = skeletonize(strokes > 0)
cv2.imwrite(OUT_SKEL_DEBUG, (skel.astype(np.uint8) * 255))

# ── 4. Each connected skeleton component = one edge stroke ──────────────
labeled, n_components = ndimage.label(skel, structure=np.ones((3, 3)))
print(f"{n_components} skeleton components (candidate edges)")

def neighbors8(y, x):
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            yield y + dy, x + dx

edges_out = []
skipped = 0
for comp_id in range(1, n_components + 1):
    ys, xs = np.where(labeled == comp_id)
    if len(ys) < 4:
        continue
    pts = set(zip(ys.tolist(), xs.tolist()))

    # Degree of each pixel within this component -> endpoints have degree 1.
    endpoints = []
    for (y, x) in pts:
        deg = sum(1 for ny, nx in neighbors8(y, x) if (ny, nx) in pts)
        if deg == 1:
            endpoints.append((y, x))

    if len(endpoints) != 2:
        # A clean single stroke between two nodes has exactly 2 loose ends;
        # anything else (a stray speck, a stroke that touches another) gets
        # flagged instead of silently guessed.
        skipped += 1
        continue

    # Walk the component from one endpoint to the other, one connected
    # pixel at a time (real graph walk, not a fit).
    start, end = endpoints
    path = [start]
    visited = {start}
    current = start
    while current != end:
        nxt = None
        for ny, nx in neighbors8(*current):
            if (ny, nx) in pts and (ny, nx) not in visited:
                nxt = (ny, nx)
                break
        if nxt is None:
            break
        path.append(nxt)
        visited.add(nxt)
        current = nxt

    if current != end or len(path) < 2:
        skipped += 1
        continue

    # Which node is nearest each end of the stroke?
    def nearest_node(py, px):
        best, best_d = None, 1e18
        for n in nodes:
            d = (n["x"] - px) ** 2 + (n["y"] - py) ** 2
            if d < best_d:
                best, best_d = n, d
        return best, best_d ** 0.5

    n_a, d_a = nearest_node(*path[0])
    n_b, d_b = nearest_node(*path[-1])
    if n_a is None or n_b is None or n_a["id"] == n_b["id"]:
        skipped += 1
        continue
    # A real edge's loose ends sit right at the node's rim (~its radius
    # away, give or take the erase margin) — if the nearest node is much
    # further than that, this stroke doesn't actually terminate at a node
    # (e.g. a piece cut off mid-stroke by a crossing) and gets flagged.
    if d_a > n_a["r"] * 2.5 or d_b > n_b["r"] * 2.5:
        skipped += 1
        continue

    xy_path = [[int(x), int(y)] for (y, x) in path]  # -> (x, y) order
    edges_out.append({"from": n_a["id"], "to": n_b["id"], "path": xy_path})

print(f"{len(edges_out)} edges extracted, {skipped} skeleton components skipped/flagged")

with open(OUT_JSON, "w") as f:
    json.dump({"width": w, "height": h, "nodes": nodes, "edges": edges_out}, f)

# ── 5. Overlay debug: original at 50%, extracted nodes+edges drawn in color ──
overlay = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
overlay = (overlay.astype(np.float32) * 0.5).astype(np.uint8)
for e in edges_out:
    pts = np.array(e["path"], dtype=np.int32).reshape(-1, 1, 2)
    cv2.polylines(overlay, [pts], False, (0, 140, 255), 2)
for n in nodes:
    cv2.circle(overlay, (int(n["x"]), int(n["y"])), int(n["r"]), (0, 255, 0), 2)
    cv2.putText(overlay, str(n["id"]), (int(n["x"]) - 12, int(n["y"]) + 6),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 0, 255), 2)
cv2.imwrite(OUT_OVERLAY, overlay)

print("done ->", OUT_JSON, OUT_NODES_DEBUG, OUT_SKEL_DEBUG, OUT_OVERLAY)
