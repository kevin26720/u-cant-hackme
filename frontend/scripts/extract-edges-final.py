"""
Unified final pass — supersedes extract-edges-v3.py + pass2. Those ran in
sequence (pass1 resolves clean 2-endpoint components, pass2 re-examines
only the ones pass1 flagged), which left a gap: a component pass1 already
resolved as a simple A-B edge can *also* pass near a third node C (e.g. a
short branch toward C got removed by spur-pruning, leaving no true
degree-1 point there but the stroke still running close to C) — pass2
never looked at it again because it wasn't in pass1's flagged list.

This does one pass over every component, checks every node close enough
to plausibly be one of its endpoints (not just however many true degree-1
points it has), and direction-traces from each such entry — so a
component that really touches 3 nodes yields up to 3 edges, not 1.

Run with: python scripts/extract-edges-final.py
"""
import json
import cv2
import numpy as np
from skimage.morphology import skeletonize
from scipy import ndimage
from prune_spurs import prune_spurs
from trace_direction import trace_direction

SRC = "public/arbol3.png"
NODES_JSON = "public/arbol3-nodes-v3.json"
OUT_JSON = "public/arbol3-final.json"
OUT_OVERLAY = "public/arbol3-final-overlay.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape
_, binary = cv2.threshold(img, 200, 255, cv2.THRESH_BINARY)

nodes = json.load(open(NODES_JSON))["nodes"]

strokes = binary.copy()
for n in nodes:
    cv2.circle(strokes, (int(round(n["x"])), int(round(n["y"]))), int(round(n["r"] * 1.1)), 0, thickness=-1)
skel = prune_spurs(skeletonize(strokes > 0), iterations=8)
labeled, n_components = ndimage.label(skel, structure=np.ones((3, 3)))
print(f"{n_components} skeleton components")

def neighbors8(y, x):
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            yield y + dy, x + dx

edges_out = []
resolved_pairs = set()
unresolved_entries = []

for comp_id in range(1, n_components + 1):
    ys, xs = np.where(labeled == comp_id)
    if len(ys) < 4:
        continue
    pts = set(zip(ys.tolist(), xs.tolist()))

    entries = []
    for n in nodes:
        best_p, best_d = None, 1e18
        for p in pts:
            d = ((n["x"] - p[1]) ** 2 + (n["y"] - p[0]) ** 2) ** 0.5
            if d < best_d:
                best_p, best_d = p, d
        if best_d <= n["r"] * 2.2:
            entries.append((n, best_p, best_d))
    if len(entries) < 2:
        continue
    entries.sort(key=lambda e: e[2])

    comp_found = 0
    for n_a, p_a, d_a in entries:
        vy, vx = p_a[0] - n_a["y"], p_a[1] - n_a["x"]
        vlen = (vy ** 2 + vx ** 2) ** 0.5 or 1
        cands = [q for q in neighbors8(*p_a) if q in pts]
        if not cands:
            continue

        def align(q, p_a=p_a, vy=vy, vx=vx, vlen=vlen):
            dy, dx = q[0] - p_a[0], q[1] - p_a[1]
            n_ = (dy ** 2 + dx ** 2) ** 0.5 or 1e-6
            return -((dy / n_) * (vy / vlen) + (dx / n_) * (vx / vlen))

        first_step = min(cands, key=align)
        path = trace_direction(pts, p_a, first_step)
        end = path[-1]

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
        if pair in resolved_pairs:
            continue

        xy = np.array([[x, y] for (y, x) in path], dtype=np.float32).reshape(-1, 1, 2)
        simplified = cv2.approxPolyDP(xy, epsilon=2.0, closed=False).reshape(-1, 2).tolist()
        svg_path = "M " + " L ".join(f"{p[0]:.1f} {p[1]:.1f}" for p in simplified)
        edges_out.append({
            "from": pair[0], "to": pair[1],
            "points": [[round(p[0], 1), round(p[1], 1)] for p in simplified],
            "svgPath": svg_path,
        })
        resolved_pairs.add(pair)
        comp_found += 1

    if comp_found == 0:
        unresolved_entries.append({"component": comp_id, "size": len(pts), "entries": [e[0]["id"] for e in entries]})

print(f"{len(edges_out)} total edges, {len(unresolved_entries)} components with entries but no resolved edge")
for u in unresolved_entries:
    print("  UNRESOLVED:", u)

touched = set()
for e in edges_out:
    touched.add(e["from"]); touched.add(e["to"])
missing_nodes = [n["id"] for n in nodes if n["id"] not in touched]
print(f"nodes with zero edges: {missing_nodes}")

with open(OUT_JSON, "w") as f:
    json.dump({"width": w, "height": h, "nodes": nodes, "edges": edges_out}, f)

overlay = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
overlay = (overlay.astype(np.float32) * 0.45).astype(np.uint8)
for e in edges_out:
    pts_ = np.array(e["points"], dtype=np.int32).reshape(-1, 1, 2)
    cv2.polylines(overlay, [pts_], False, (60, 220, 60), 3)
for n in nodes:
    cv2.circle(overlay, (int(round(n["x"])), int(round(n["y"]))), int(n["r"]), (0, 140, 255), 2)
    cv2.putText(overlay, str(n["id"]), (int(n["x"]) - 10, int(n["y"]) + 6),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 140, 255), 2)
for u in unresolved_entries:
    comp_mask = (labeled == u["component"])
    overlay[comp_mask] = (255, 0, 255)
cv2.imwrite(OUT_OVERLAY, overlay)
print("done ->", OUT_JSON, OUT_OVERLAY)
