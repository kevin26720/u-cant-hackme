"""
Second pass: resolve the components extract-edges-v3.py couldn't (loops
with internal junctions, lollipops, multi-way crossing webs) using
direction-continuation tracing instead of plain BFS — see
trace_direction.py for why. Starts from every skeleton pixel close to a
node's rim, initial heading pointing away from that node's center, and
follows the stroke through any crossings until it lands near a different
node. Reuses the exact same node data and erased/skeletonized/pruned
stroke image as pass 1, so results are directly comparable/mergeable.

Run with: python scripts/extract-edges-v3-pass2.py
"""
import json
import cv2
import numpy as np
from skimage.morphology import skeletonize
from scipy import ndimage
from prune_spurs import prune_spurs
from trace_direction import trace_direction, neighbors8 as nbrs8_pts

SRC = "public/arbol3.png"
NODES_JSON = "public/arbol3-nodes-v3.json"
PASS1_JSON = "public/arbol3-edges-v3.json"
OUT_JSON = "public/arbol3-edges-pass2.json"
OUT_OVERLAY = "public/arbol3-edges-pass2-overlay.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape
_, binary = cv2.threshold(img, 200, 255, cv2.THRESH_BINARY)

nodes = json.load(open(NODES_JSON))["nodes"]
pass1 = json.load(open(PASS1_JSON))
resolved_pairs = {tuple(sorted((e["from"], e["to"]))) for e in pass1["edges"]}
flagged_ids = {f["component"] for f in pass1["flagged"]}

strokes = binary.copy()
for n in nodes:
    cv2.circle(strokes, (int(round(n["x"])), int(round(n["y"]))), int(round(n["r"] * 1.1)), 0, thickness=-1)
skel = prune_spurs(skeletonize(strokes > 0), iterations=8)
labeled, n_components = ndimage.label(skel, structure=np.ones((3, 3)))

def neighbors8(y, x):
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            yield y + dy, x + dx

new_edges = []
still_flagged = []

for comp_id in sorted(flagged_ids):
    ys, xs = np.where(labeled == comp_id)
    if len(ys) < 4:
        continue
    pts = set(zip(ys.tolist(), xs.tolist()))

    # Every point in this component within reach of a node's rim is a
    # candidate entry — not just true degree-1 pixels, since a stroke
    # that continues past a junction might not present a clean endpoint.
    entries = []  # (node, entry_pixel)
    for n in nodes:
        best_p, best_d = None, 1e18
        for p in pts:
            d = ((n["x"] - p[1]) ** 2 + (n["y"] - p[0]) ** 2) ** 0.5
            if d < best_d:
                best_p, best_d = p, d
        if best_d <= n["r"] * 2.2:
            entries.append((n, best_p, best_d))
    entries.sort(key=lambda e: e[2])

    found_this_comp = []
    tried = set()
    for n_a, p_a, d_a in entries:
        # Initial heading: away from the node center, through p_a.
        vy, vx = p_a[0] - n_a["y"], p_a[1] - n_a["x"]
        vlen = (vy ** 2 + vx ** 2) ** 0.5 or 1
        # pick the neighbor of p_a most aligned with that outward direction
        cands = [q for q in neighbors8(*p_a) if q in pts]
        if not cands:
            continue
        def align(q):
            dy, dx = q[0] - p_a[0], q[1] - p_a[1]
            n_ = (dy ** 2 + dx ** 2) ** 0.5 or 1e-6
            return -((dy / n_) * (vy / vlen) + (dx / n_) * (vx / vlen))
        first_step = min(cands, key=align)

        path = trace_direction(pts, p_a, first_step)
        end = path[-1]
        # Which node did we land near?
        best_n, best_d2 = None, 1e18
        for n2 in nodes:
            if n2["id"] == n_a["id"]:
                continue
            d2 = ((n2["x"] - end[1]) ** 2 + (n2["y"] - end[0]) ** 2) ** 0.5
            if d2 < best_d2:
                best_n, best_d2 = n2, d2
        if best_n is None or best_d2 > best_n["r"] * 2.2:
            continue
        pair = tuple(sorted((n_a["id"], best_n["id"])))
        if pair in tried or pair in resolved_pairs:
            continue
        tried.add(pair)

        xy = np.array([[x, y] for (y, x) in path], dtype=np.float32).reshape(-1, 1, 2)
        simplified = cv2.approxPolyDP(xy, epsilon=2.0, closed=False).reshape(-1, 2).tolist()
        svg_path = "M " + " L ".join(f"{p[0]:.1f} {p[1]:.1f}" for p in simplified)
        edge = {
            "from": pair[0], "to": pair[1],
            "points": [[round(p[0], 1), round(p[1], 1)] for p in simplified],
            "svgPath": svg_path,
            "component": comp_id,
        }
        new_edges.append(edge)
        found_this_comp.append(edge)
        resolved_pairs.add(pair)

    if not found_this_comp:
        still_flagged.append({"component": comp_id, "size": len(pts), "n_entries": len(entries)})

print(f"pass 2: {len(new_edges)} new edges, {len(still_flagged)} components still unresolved")
for f_ in still_flagged:
    print("  STILL FLAGGED:", f_)

with open(OUT_JSON, "w") as f:
    json.dump({"edges": new_edges, "still_flagged": still_flagged}, f)

# Overlay: pass-1 edges in green, pass-2 edges in orange, still-flagged in magenta.
overlay = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
overlay = (overlay.astype(np.float32) * 0.5).astype(np.uint8)
for e in pass1["edges"]:
    pts_ = np.array(e["points"], dtype=np.int32).reshape(-1, 1, 2)
    cv2.polylines(overlay, [pts_], False, (120, 255, 120), 2)
for e in new_edges:
    pts_ = np.array(e["points"], dtype=np.int32).reshape(-1, 1, 2)
    cv2.polylines(overlay, [pts_], False, (0, 165, 255), 2)
for f_ in still_flagged:
    comp_mask = (labeled == f_["component"])
    overlay[comp_mask] = (255, 0, 255)
for n in nodes:
    cv2.circle(overlay, (int(round(n["x"])), int(round(n["y"]))), 4, (0, 0, 255), -1)
    cv2.putText(overlay, str(n["id"]), (int(n["x"]) + 6, int(n["y"]) - 6),
                cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 255), 1)
cv2.imwrite(OUT_OVERLAY, overlay)
print("done ->", OUT_JSON, OUT_OVERLAY)
