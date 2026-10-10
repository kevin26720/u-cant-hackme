"""
Edge extraction for arbol3.png, built on the already-confirmed node
centroids/radii in public/arbol3-nodes-v3.json (no re-detection, no
re-guessing — those are locked in).

  1. Erase each confirmed node blob (real centroid + radius, enlarged a
     touch) from the binarized mask -> only connector strokes remain.
  2. Skeletonize what's left (skimage) -> 1px-wide centerlines that
     follow the actual drawn curve, not a smoothed/straightened guess.
  3. Build an 8-connected pixel graph over the skeleton. Each connected
     component is one stroke; its degree-1 pixels are its two loose
     ends (where it meets a node).
  4. Match each loose end to the nearest confirmed node (within that
     node's radius + margin) -> gives the (from, to) pair.
  5. Walk the component's actual skeleton pixels from one end to the
     other (real graph walk) to get the ordered point sequence — this
     IS the curve, not a fit to it.
  6. Light Douglas-Peucker simplification (epsilon=2px) only to collapse
     redundant near-collinear pixel noise — not smoothing, not
     straightening; an S-curve stays an S-curve.
  7. Output points + a polyline SVG path (max fidelity, no curve
     fitting) per edge, plus a verification overlay.

Run with: python scripts/extract-edges-v3.py
"""
import json
import cv2
import numpy as np
from skimage.morphology import skeletonize
from scipy import ndimage
from prune_spurs import prune_spurs
from walk_path import walk_all_pixels

SRC = "public/arbol3.png"
NODES_JSON = "public/arbol3-nodes-v3.json"
OUT_JSON = "public/arbol3-edges-v3.json"
OUT_OVERLAY = "public/arbol3-edges-overlay.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape
_, binary = cv2.threshold(img, 200, 255, cv2.THRESH_BINARY)

with open(NODES_JSON) as f:
    node_data = json.load(f)
nodes = node_data["nodes"]

# ── 1. Erase confirmed node blobs, leaving bare connector strokes ────────
strokes = binary.copy()
for n in nodes:
    cv2.circle(strokes, (int(round(n["x"])), int(round(n["y"]))), int(round(n["r"] * 1.1)), 0, thickness=-1)

# ── 2. Skeletonize, then prune short spurs (skeletonize antialiasing
#       artifacts, not real strokes — a real stroke runs for hundreds of
#       px between two nodes, a spur is a handful) ───────────────────────
skel_raw = skeletonize(strokes > 0)
skel = prune_spurs(skel_raw, iterations=8)
print(f"pruned {int(skel_raw.sum() - skel.sum())} spur pixels")

# ── 3. Connected components of the skeleton = candidate strokes ─────────
labeled, n_components = ndimage.label(skel, structure=np.ones((3, 3)))
print(f"{n_components} skeleton components")

def neighbors8(y, x):
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            yield y + dy, x + dx

def nearest_node(py, px):
    best, best_d = None, 1e18
    for n in nodes:
        d = ((n["x"] - px) ** 2 + (n["y"] - py) ** 2) ** 0.5
        if d < best_d:
            best, best_d = n, d
    return best, best_d

edges_out = []
flagged = []

for comp_id in range(1, n_components + 1):
    ys, xs = np.where(labeled == comp_id)
    if len(ys) < 4:
        continue
    pts = set(zip(ys.tolist(), xs.tolist()))

    endpoints = [(y, x) for (y, x) in pts if sum(1 for ny, nx in neighbors8(y, x) if (ny, nx) in pts) == 1]

    # ── Closed loop (a "capsule"/hollow-outline connector between two
    #    nodes skeletonizes to a ring, not a 2-endpoint line) — find the
    #    two nodes nearest the ring, split it at those two closest points,
    #    and keep the shorter arc as that pair's edge path. ──────────────
    if len(endpoints) == 0 and len(pts) >= 10:
        # Try every pixel as the cut point until one has exactly the 2
        # ring-neighbors a clean loop pixel should — a few points may sit
        # on a slightly-thicker (3-neighbor) anti-aliasing bump.
        ring = None
        for loop_start in pts:
            loop_nbrs = [q for q in neighbors8(*loop_start) if q in pts]
            if len(loop_nbrs) != 2:
                continue
            half = walk_all_pixels(pts - {loop_start}, loop_nbrs[0], loop_nbrs[1])
            if half is not None and len(half) + 1 >= len(pts) * 0.9:
                ring = [loop_start] + half
                break
        if ring is None:
            flagged.append({"component": comp_id, "reason": "loop walk incomplete", "size": len(pts)})
            continue
        # nearest node + its closest ring-index, for every node close enough
        # to plausibly be one of this loop's two endpoints.
        candidates = []
        for n in nodes:
            best_i, best_d = None, 1e18
            for i, (py, px) in enumerate(ring):
                d = ((n["x"] - px) ** 2 + (n["y"] - py) ** 2) ** 0.5
                if d < best_d:
                    best_i, best_d = i, d
            if best_d <= n["r"] * 2.5:
                candidates.append((best_d, best_i, n))
        candidates.sort(key=lambda c: c[0])
        # de-dupe by node id, keep the 2 closest distinct nodes
        seen_ids, top = set(), []
        for d, i, n in candidates:
            if n["id"] in seen_ids:
                continue
            seen_ids.add(n["id"])
            top.append((d, i, n))
            if len(top) == 2:
                break
        if len(top) != 2:
            flagged.append({"component": comp_id, "reason": f"loop near {len(top)} distinct nodes (need 2)", "size": len(pts)})
            continue
        (d_a, i_a, n_a), (d_b, i_b, n_b) = top
        lo, hi = sorted([i_a, i_b])
        arc1 = ring[lo:hi + 1]
        arc2 = ring[hi:] + ring[:lo + 1]
        arc = arc1 if len(arc1) <= len(arc2) else arc2
        xy = np.array([[x, y] for (y, x) in arc], dtype=np.float32).reshape(-1, 1, 2)
        simplified = cv2.approxPolyDP(xy, epsilon=2.0, closed=False).reshape(-1, 2).tolist()
        svg_path = "M " + " L ".join(f"{p[0]:.1f} {p[1]:.1f}" for p in simplified)
        edges_out.append({
            "from": n_a["id"], "to": n_b["id"],
            "points": [[round(p[0], 1), round(p[1], 1)] for p in simplified],
            "svgPath": svg_path,
            "wasLoop": True,
        })
        continue

    if len(endpoints) != 2:
        flagged.append({"component": comp_id, "reason": f"{len(endpoints)} endpoints (expected 2)", "size": len(pts)})
        continue

    start, end = endpoints
    # ── 4/5. Walk the real skeleton pixels from start to end ────────────
    path = walk_all_pixels(pts, start, end)
    if path is None:
        flagged.append({"component": comp_id, "reason": "walk did not reach both ends", "size": len(pts)})
        continue

    n_a, d_a = nearest_node(*start)
    n_b, d_b = nearest_node(*end)
    if n_a is None or n_b is None or n_a["id"] == n_b["id"]:
        flagged.append({"component": comp_id, "reason": "endpoints nearest the same node", "size": len(pts)})
        continue
    if d_a > n_a["r"] * 2.5 or d_b > n_b["r"] * 2.5:
        flagged.append({"component": comp_id, "reason": f"endpoint too far from any node (d={d_a:.0f}/{d_b:.0f})", "size": len(pts)})
        continue

    # ── 6. Light Douglas-Peucker (2px) — denoise, not reshape ───────────
    xy = np.array([[x, y] for (y, x) in path], dtype=np.float32).reshape(-1, 1, 2)
    simplified = cv2.approxPolyDP(xy, epsilon=2.0, closed=False).reshape(-1, 2).tolist()

    svg_path = "M " + " L ".join(f"{p[0]:.1f} {p[1]:.1f}" for p in simplified)
    edges_out.append({
        "from": n_a["id"], "to": n_b["id"],
        "points": [[round(p[0], 1), round(p[1], 1)] for p in simplified],
        "svgPath": svg_path,
    })

print(f"{len(edges_out)} edges extracted, {len(flagged)} components flagged (not auto-resolved)")
for f_ in flagged:
    print("  FLAGGED:", f_)

with open(OUT_JSON, "w") as f:
    json.dump({"width": w, "height": h, "edges": edges_out, "flagged": flagged}, f)

# ── 7. Verification overlay: original mask + extracted edges in color ───
overlay = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
overlay = (overlay.astype(np.float32) * 0.55).astype(np.uint8)
rng = np.random.default_rng(3)
for e in edges_out:
    color = tuple(int(c) for c in rng.integers(80, 255, size=3))
    pts = np.array(e["points"], dtype=np.int32).reshape(-1, 1, 2)
    cv2.polylines(overlay, [pts], False, color, 2)
for n in nodes:
    cv2.circle(overlay, (int(round(n["x"])), int(round(n["y"]))), 4, (0, 0, 255), -1)
    cv2.putText(overlay, str(n["id"]), (int(n["x"]) + 6, int(n["y"]) - 6),
                cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 255), 1)
# Draw flagged components in solid magenta so they're easy to spot.
for f_ in flagged:
    comp_mask = (labeled == f_["component"])
    overlay[comp_mask] = (255, 0, 255)
cv2.imwrite(OUT_OVERLAY, overlay)

print("done ->", OUT_JSON, OUT_OVERLAY)
