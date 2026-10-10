"""
Node detection ONLY, per spec: no Hough (it hallucinates/fits an ideal
circle instead of measuring the real blob, and misbehaves where blobs
touch at forks). Connected-components on an eroded copy of the binary
mask instead.

  1. Binarize: pure white (>200) = ink, everything else = background.
  2. Erode with a disc kernel wide enough to sever every thin connector
     stroke, so only the thick node cores survive as isolated blobs.
  3. cv2.connectedComponentsWithStats on the eroded image -> one
     component per real node, with its measured centroid + area.
  4. Radius = sqrt(area/pi) on the eroded blob, PLUS the erosion kernel's
     radius added back (erosion by radius K shrinks a disc's radius by
     exactly K, so this recovers the true original radius instead of
     reporting the shrunken one) — a measured correction, not a guess.
  5. Verification image: original mask, with a small red dot at each
     centroid — nothing else — for visual confirmation before any
     edge/JSON work happens.

Run with: python scripts/extract-nodes-v3.py
"""
import json
import cv2
import numpy as np

SRC = "public/arbol3.png"
OUT_JSON = "public/arbol3-nodes-v3.json"
OUT_VERIFY = "public/arbol3-nodes-verify.png"

img = cv2.imread(SRC, cv2.IMREAD_GRAYSCALE)
h, w = img.shape

# ── 1. Binarize: only near-pure white counts as ink ──────────────────────
_, binary = cv2.threshold(img, 200, 255, cv2.THRESH_BINARY)

# ── 2. Erode to sever thin connector strokes, isolating node cores ───────
ERODE_R = 15
kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ERODE_R * 2 + 1, ERODE_R * 2 + 1))
eroded = cv2.erode(binary, kernel)

# ── 3. Connected components on the eroded image ───────────────────────────
n_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(eroded, connectivity=8)

nodes = []
MIN_AREA = 30  # eroded-blob area floor to reject erosion dust/specks
for label in range(1, n_labels):  # 0 = background
    area = stats[label, cv2.CC_STAT_AREA]
    if area < MIN_AREA:
        continue
    cx, cy = centroids[label]
    # ── 4. Radius from measured area, correcting for the erosion shrink ──
    r_eroded = (area / np.pi) ** 0.5
    r_true = r_eroded + ERODE_R
    nodes.append({"x": float(cx), "y": float(cy), "r": float(r_true), "eroded_area": int(area)})

nodes.sort(key=lambda n: (round(n["y"] / 40), n["x"]))
for i, n in enumerate(nodes):
    n["id"] = i

print(f"{len(nodes)} nodes detected (eroded-blob area >= {MIN_AREA}px)")
print("eroded areas:", sorted(n["eroded_area"] for n in nodes))
print("recovered radii:", sorted(round(n["r"]) for n in nodes))

with open(OUT_JSON, "w") as f:
    json.dump({"width": w, "height": h, "erode_r": ERODE_R, "nodes": nodes}, f, indent=2)

# ── 5. Verification image: original mask + a small red dot per centroid ──
verify = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
for n in nodes:
    cv2.circle(verify, (int(round(n["x"])), int(round(n["y"]))), 5, (0, 0, 255), -1)
    cv2.putText(verify, str(n["id"]), (int(n["x"]) + 8, int(n["y"]) - 8),
                cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)
cv2.imwrite(OUT_VERIFY, verify)

print("done ->", OUT_JSON, OUT_VERIFY)
