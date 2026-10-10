"""One-off: vectorize the arbol2.png reference into an SVG we can hand-tune
and pull path data out of, instead of embedding it as a raster image.
Run with: python scripts/trace-tree.py
"""
import vtracer

vtracer.convert_image_to_svg_py(
    "public/arbol2.png",
    "public/arbol2-traced.svg",
    # binary lost the connector lines (too thin/light to pass its fixed
    # threshold) — back to color mode, but with very few buckets so it
    # still collapses to ~3 clean tones (paper / line / node-fill) instead
    # of chasing every antialiased gradient pixel.
    colormode="color",
    hierarchical="stacked",
    mode="spline",
    filter_speckle=8,
    color_precision=3,
    corner_threshold=90,
    length_threshold=5.0,
    max_iterations=10,
    splice_threshold=45,
    path_precision=2,
)
print("done -> public/arbol2-traced.svg")
