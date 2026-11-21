'use client';

import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '@/lib/reduced-motion';

/**
 * PantherMatrix
 * ---------------------------------------------------------------------------
 * Same technique Cloudflare uses in its login-page globe: instead of
 * projecting a topojson world, an image is used as a shape mask.
 *
 * Pipeline:
 *  1. Load the source image (`src`) once — ideally a cutout PNG with a real
 *     transparent background, so the alpha channel itself is the silhouette.
 *  2. Draw it into a hidden low-res canvas (downscaled to the character
 *     grid) and read each cell's alpha (inside/outside) and luminance
 *     (how densely it should fill). A per-cell noise threshold decides
 *     once, permanently, whether that cell is part of the dot pattern at
 *     all — that's what produces the dithered-dot look (the actual
 *     Cloudflare globe technique), not a "matrix code" grid.
 *  3. Cells build from the bottom row upward — that direction is the
 *     dominant term in each cell's appear-delay — but a smaller per-cell
 *     random offset is layered on top, so the leading edge is a ragged,
 *     organic line (a leg or the tail catching a beat early or late)
 *     instead of a dead-straight scanline. Each cell fades in
 *     individually over its own short window once its delay elapses.
 *  4. Once every cell has arrived, the silhouette is frozen — rendered
 *     once to an offscreen canvas and just blitted every frame (a single
 *     drawImage(), not a per-cell recompute). Three small effects layer on
 *     top of that static base, and all three share one clock — a single
 *     ~1.4s heartbeat — so the mark reads as one thing pulsing, not a
 *     field of independently-flickering cells: a rotating subset of the
 *     main body breathes 40%-100% opacity with it; cells out in the
 *     sparse particle-tail zone flash the full 0%-100% on the same beat,
 *     like data flickering at the edge of detection; and a handful of
 *     short streaks ("risers") brighten and dim with it too while they
 *     drift straight up through the shape forever, wrapping to the bottom
 *     when they exit the top — checked against the actual dot pattern
 *     each step, so a riser only ever moves through the silhouette
 *     itself, never through the empty background around it. Each cell
 *     keeps a small phase offset from the shared beat so it isn't
 *     perfectly robotic, but the rate everything pulses at is the same.
 *     None of it re-evaluates every cell every frame — each effect only
 *     ever touches its own small precomputed subset.
 *
 * `prefers-reduced-motion` skips the assembly animation, the twinkle, and
 * the risers, and settles on one static frame, matching how the rest of
 * the app gates motion.
 */

type PantherMatrixProps = {
  /** Source image — profile view, strong contrast against its background. */
  src: string;
  className?: string;
  /** Character color, default matrix green. */
  color?: string;
  background?: string;
  /** Grid cell size in px — smaller = more detail, more cost. */
  cellSize?: number;
  /** Flip which side of the luminance threshold counts as "inside". */
  invert?: boolean;
  /** Overall animation speed. 1 = normal. */
  speed?: number;
  /**
   * Minimum alpha (0..1) for a source pixel to count as "inside" the
   * subject at all. Works best fed a real cutout PNG (transparent
   * background) — that's what actually separates subject from background
   * cleanly, rather than guessing off luminance. Only matters at the edge
   * antialiasing band; a flat-background photo is ~1.0 alpha everywhere
   * inside its drawn rect, so this has little effect on those.
   */
  alphaCutoff?: number;
  /** Gamma applied to normalized luminance — <1 brightens midtones so the
   *  subject's shadow detail still reads instead of only its highlights. */
  gamma?: number;
  /**
   * Fraction (0..1) of the contain-fit box the image is actually drawn at.
   * A tall container (near-square or taller than the source photo) makes
   * "contain" blow the subject up to fill the full height, which reads as
   * stretched/oversized. Scaling down and re-centering leaves breathing
   * room on every side instead.
   */
  scale?: number;
};

type MaskCell = {
  col: number;
  row: number;
  sx: number;
  sy: number;
  alpha: number;
  glow: boolean;
  /** Seconds after mount before this cell starts its own fade-in. */
  delay: number;
  /** Small offset (radians) from the shared heartbeat phase. */
  twinklePhase: number;
  isTwinkle: boolean;
  isSpark: boolean;
};

type Riser = {
  col: number;
  /** Fixed horizontal position, aligned to the cell grid it came from. */
  sx: number;
  startSy: number;
  /** Pixels per second, upward. */
  speed: number;
};

type Mask = {
  cols: number;
  rows: number;
  cells: MaskCell[];
  /** Small subset of `cells` that get the idle brightness twinkle. */
  twinkleCells: MaskCell[];
  /** Cells out in the sparse particle-tail zone that flash fully in and
   *  out, more noticeably than the general twinkle. */
  sparkCells: MaskCell[];
  /** Small streaks that keep drifting upward through the settled shape,
   *  wrapping back to the bottom — the "little worms" of rising activity. */
  risers: Riser[];
  /** Pixel height risers wrap within (rows * cellSize). */
  totalHeight: number;
  /** 1 where a cell exists in the dot pattern, 0 elsewhere — lets risers
   *  check "is there actually a dot here?" before drawing, so they only
   *  ever appear inside the silhouette, never drifting through the empty
   *  background around it. */
  occupied: Uint8Array;
};

// Brightness is quantized into this many buckets (×2 for glow/no-glow) so a
// frame does a handful of ctx.fill() calls instead of one per visible cell.
// Canvas2D's per-call overhead — not the rect math itself — is what made
// thousands of individual fill() calls per frame the actual bottleneck.
const ALPHA_BUCKETS = 10;

// The dominant driver of when a cell arrives: bottom rows go first, top
// rows last, spread across this many seconds — the shape visibly builds
// itself upward. This is intentionally the *largest* term below so the
// bottom-to-top direction is unmistakable at a glance.
const ROW_BIAS_SECONDS = 1.3;
// Independent per-cell randomness layered on top of the row bias — this
// is what keeps the leading edge ragged and organic (a leg or the tail
// catching a beat early or late) instead of a dead-straight scanline,
// without hiding the overall upward direction the way equal weighting did.
const RANDOM_SPREAD_SECONDS = 0.45;
// How long a single cell's own fade-in takes once its delay elapses.
const FADE_IN_DURATION = 0.5;
// Total time before every possible cell (max delay + its fade window) has
// definitely arrived and the idle twinkle loop takes over.
const TOTAL_CONSTRUCT = ROW_BIAS_SECONDS + RANDOM_SPREAD_SECONDS + FADE_IN_DURATION;
// Instantaneous fade alpha is quantized into this many buckets per frame
// during construction, for the same batched-fill reason as ALPHA_BUCKETS.
const FADE_ALPHA_BUCKETS = 12;

// Every idle effect (twinkle, sparks, and the riser brightness) shares
// this one pulse so the whole mark reads as a single synchronized
// heartbeat instead of a field of independently-flickering cells. Each
// cell keeps a small phase jitter on top so it isn't perfectly robotic,
// but the beat itself — the rate everything pulses at — is shared.
const HEARTBEAT_PERIOD_SECONDS = 1.4;
const HEARTBEAT_FREQ = (2 * Math.PI) / HEARTBEAT_PERIOD_SECONDS;
const HEARTBEAT_PHASE_JITTER = 0.3; // radians

// Fraction of body cells that keep gently "breathing" in time with the
// heartbeat — a shared opacity pulse between 40% and 100%.
const TWINKLE_FRACTION = 0.07;
const TWINKLE_MIN_MUL = 0.4;
const TWINKLE_ALPHA_BUCKETS = 8;

// Cells out past this normalized distance from the silhouette's center of
// mass count as the sparse "particle tail" zone (the burst of dots off the
// nose) rather than the main body — they get the more dramatic spark
// treatment below instead of the calmer body twinkle.
const SPARK_ZONE_THRESHOLD = 0.62;
// Fraction *of that outer zone* that actually sparks — same shared beat,
// but swinging the full 0%-100% for a more dramatic pulse.
const SPARK_FRACTION = 0.3;
const SPARK_ALPHA_BUCKETS = 8;

// Fraction of cells that seed a "riser" — a short streak that keeps
// drifting straight up through the settled shape forever, wrapping back
// to the bottom when it exits the top. This is the "keeps moving, like
// little worms crawling up" motion layered on top of the otherwise-frozen
// silhouette. Their brightness also pulses with the shared heartbeat;
// their upward drift stays continuous and independent of it.
const RISER_FRACTION = 0.018;
const RISER_TRAIL_LENGTH = 3;
const RISER_MIN_SPEED = 10; // px/s
const RISER_MAX_SPEED = 24; // px/s
const RISER_ALPHAS = [0.9, 0.5, 0.22];
const RISER_BEAT_MIN_MUL = 0.5;

// Construction is a short, chunky "assembling" burst rather than fluid
// motion, and the idle twinkle only ever touches a handful of cells — so
// neither phase needs a full 60fps. Capping both keeps the "still alive"
// effect cheap.
const CONSTRUCT_FRAME_INTERVAL_MS = 1000 / 30;
const IDLE_FRAME_INTERVAL_MS = 1000 / 24;

export function PantherMatrix({
  src,
  className,
  color = '#9BE801',
  background = '#0B1220',
  cellSize = 6,
  invert = false,
  speed = 1,
  alphaCutoff = 0.08,
  gamma = 0.6,
  scale = 0.82,
}: PantherMatrixProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let rafId = 0;
    let t0 = 0;
    let lastDraw = 0;

    const reduceMotion =
      typeof window !== 'undefined' &&
      prefersReducedMotion();

    // Deterministic per-cell pseudo-random hash — same idea as the sine hash
    // Cloudflare uses for its globe dither. Used both for the fixed dot
    // pattern and to derive each cell's (fixed, but scattered-looking)
    // delay/twinkle parameters below.
    const hash = (x: number, y: number) => {
      const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };

    const gap = 0.5;
    const squareSize = Math.max(1, cellSize - gap * 2);

    // The mask (which cells exist, how bright each is, and when it should
    // appear) only depends on the source image and the grid size — it does
    // NOT depend on the animation clock, so it's built once here and only
    // rebuilt when the canvas is actually resized.
    let mask: Mask | null = null;
    let maskW = -1;
    let maskH = -1;
    let maskDpr = -1;

    // The fully-assembled silhouette, pre-rendered once per mask so the
    // idle loop can just blit it (one drawImage call) instead of
    // re-walking every cell every frame.
    let settledCanvas: HTMLCanvasElement | null = null;

    const buildMask = (img: HTMLImageElement, width: number, height: number): Mask | null => {
      const cols = Math.ceil(width / cellSize);
      const rows = Math.ceil(height / cellSize);

      const off = document.createElement('canvas');
      off.width = cols;
      off.height = rows;
      const offCtx = off.getContext('2d', { willReadFrequently: true });
      if (!offCtx) return null;

      offCtx.clearRect(0, 0, cols, rows);

      // Width-priority fit: the subject always spans the full container
      // width (scaled by `scale`), height follows from its aspect ratio.
      // A plain "contain" fit picks whichever dimension is more
      // restrictive, which on a container taller/narrower than the photo
      // leaves the sides empty — exactly the "doesn't fill the width"
      // complaint. This trades that for possible vertical crop instead,
      // which reads better for a portrait cutout in a portrait panel.
      const imgRatio = img.width / img.height;
      const drawW = cols * scale;
      const drawH = drawW / imgRatio;
      const dx = (cols - drawW) / 2;
      const dy = (rows - drawH) / 2;
      offCtx.drawImage(img, dx, dy, drawW, drawH);

      const { data } = offCtx.getImageData(0, 0, cols, rows);

      // Auto-levels: a photo that's dark subject on dark background (a
      // black panther on a near-black backdrop) has almost no raw dynamic
      // range — every pixel clusters near 0. Stretch whatever range is
      // actually present in this image to fill 0..1 before thresholding,
      // so the subject reads as a full silhouette instead of a faint
      // rim-lit ghost.
      let lumMin = 1;
      let lumMax = 0;
      for (let p = 0; p < data.length; p += 4) {
        if (data[p + 3] === 0) continue;
        const l = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
        if (l < lumMin) lumMin = l;
        if (l > lumMax) lumMax = l;
      }
      const lumRange = Math.max(lumMax - lumMin, 0.05);

      const alphaCutoffPx = alphaCutoff * 255;
      const cells: MaskCell[] = [];
      const occupied = new Uint8Array(cols * rows);

      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const i = (row * cols + col) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          // A real cutout PNG's alpha channel *is* the subject silhouette —
          // no luminance guesswork needed to separate it from background.
          if (a < alphaCutoffPx) continue;

          const rawLum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          let normLum = Math.min(1, Math.max(0, (rawLum - lumMin) / lumRange));
          if (invert) normLum = 1 - normLum;

          // Gamma lift so shadowed fur still shows texture instead of only
          // the brightest rim-light reading as "full".
          const lum = Math.pow(normLum, gamma);

          // Antialiased cutout edges (partial alpha) fade in smoothly
          // rather than popping straight to full density.
          const edgeFade = Math.min(1, (a - alphaCutoffPx) / (255 - alphaCutoffPx) + 0.4);

          // Brighter/darker regions of the subject fill more densely — more
          // "matter" there. Floor high enough that the shape reads as a
          // panther first and a dither texture second.
          const density = (0.58 + lum * 0.42) * edgeFade;

          // Decided once, permanently: is this cell part of the dot
          // pattern at all? (This used to be re-rolled every frame, which
          // is what made the old version read as flickering static.)
          if (hash(col, row) > density) continue;

          const glow = lum > 0.85;
          const alpha = Math.min(1, (0.42 + lum * 0.5) * edgeFade);

          occupied[row * cols + col] = 1;
          cells.push({
            col, row,
            sx: col * cellSize + gap,
            sy: row * cellSize + gap,
            alpha,
            glow,
            // filled in below, once the center of mass is known:
            delay: 0, twinklePhase: 0, isTwinkle: false, isSpark: false,
          });
        }
      }

      // Center of mass of the surviving cells — the point the assembly
      // "condenses toward". Using the dot pattern itself (not the raw
      // image) means the bias naturally follows wherever the silhouette
      // is actually densest.
      let cx = 0;
      let cy = 0;
      for (const cell of cells) { cx += cell.sx; cy += cell.sy; }
      if (cells.length > 0) { cx /= cells.length; cy /= cells.length; }
      let maxDist = 0;
      for (const cell of cells) {
        const d = Math.hypot(cell.sx - cx, cell.sy - cy);
        if (d > maxDist) maxDist = d;
      }

      const twinkleCells: MaskCell[] = [];
      const sparkCells: MaskCell[] = [];
      const risers: Riser[] = [];
      const totalHeight = rows * cellSize;
      for (const cell of cells) {
        const centroidNorm = maxDist > 0 ? Math.hypot(cell.sx - cx, cell.sy - cy) / maxDist : 0;
        // Bottom row (rows-1) → 0 (goes first); top row (0) → 1 (goes last).
        const rowNorm = rows > 1 ? 1 - cell.row / (rows - 1) : 0;
        const randomJitter = hash(cell.col * 5.1 + 3, cell.row * 9.3 + 7);
        cell.delay = rowNorm * ROW_BIAS_SECONDS + randomJitter * RANDOM_SPREAD_SECONDS;
        // A small nudge off the shared heartbeat phase — enough that cells
        // don't look perfectly identical, not enough to break the sense
        // that they're all beating together.
        cell.twinklePhase = (hash(cell.col * 1.7 + 17, cell.row * 2.9 + 19) * 2 - 1) * HEARTBEAT_PHASE_JITTER;

        // The sparse particle-tail zone gets the more dramatic "sparks
        // flickering in and out" treatment; the main body gets the calmer
        // breathing twinkle. Mutually exclusive by zone, so they never
        // compete for the same cell. Both share the same heartbeat clock.
        if (centroidNorm > SPARK_ZONE_THRESHOLD) {
          cell.isSpark = hash(cell.col * 7.7 + 67, cell.row * 9.9 + 71) < SPARK_FRACTION;
          if (cell.isSpark) sparkCells.push(cell);
        } else {
          cell.isTwinkle = hash(cell.col * 4.4 + 23, cell.row * 6.6 + 29) < TWINKLE_FRACTION;
          if (cell.isTwinkle) twinkleCells.push(cell);
        }

        if (hash(cell.col * 6.6 + 41, cell.row * 8.8 + 43) < RISER_FRACTION) {
          const startSy = hash(cell.col * 3.3 + 47, cell.row * 5.5 + 53) * totalHeight;
          const speed =
            RISER_MIN_SPEED + hash(cell.col * 2.2 + 59, cell.row * 4.4 + 61) * (RISER_MAX_SPEED - RISER_MIN_SPEED);
          risers.push({ col: cell.col, sx: cell.sx, startSy, speed });
        }
      }

      return { cols, rows, cells, twinkleCells, sparkCells, risers, totalHeight, occupied };
    };

    // Renders every cell at its final target alpha (fully assembled, no
    // construction/twinkle state) into an offscreen canvas sized to match
    // the visible canvas's device pixels exactly, so the idle loop can
    // composite it with a single drawImage() instead of re-walking every
    // cell every frame.
    const buildSettledCanvas = (m: Mask, width: number, height: number, dpr: number) => {
      const off = settledCanvas ?? document.createElement('canvas');
      off.width = Math.round(width * dpr);
      off.height = Math.round(height * dpr);
      const sctx = off.getContext('2d');
      if (!sctx) return null;
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.clearRect(0, 0, width, height);
      sctx.fillStyle = background;
      sctx.fillRect(0, 0, width, height);
      sctx.fillStyle = color;

      const buckets: Path2D[] = Array.from({ length: ALPHA_BUCKETS * 2 }, () => new Path2D());
      const hasAny = new Array(ALPHA_BUCKETS * 2).fill(false);
      for (const cell of m.cells) {
        const bIdx = Math.min(ALPHA_BUCKETS - 1, Math.floor(cell.alpha * ALPHA_BUCKETS));
        const key = bIdx * 2 + (cell.glow ? 1 : 0);
        buckets[key].rect(cell.sx, cell.sy, squareSize, squareSize);
        hasAny[key] = true;
      }
      for (let key = 0; key < buckets.length; key++) {
        if (!hasAny[key]) continue;
        const bIdx = Math.floor(key / 2);
        const glow = key % 2 === 1;
        sctx.globalAlpha = (bIdx + 0.5) / ALPHA_BUCKETS;
        if (glow) {
          sctx.shadowColor = color;
          sctx.shadowBlur = 3;
        } else {
          sctx.shadowBlur = 0;
        }
        sctx.fill(buckets[key]);
      }
      sctx.globalAlpha = 1;
      sctx.shadowBlur = 0;
      return off;
    };

    (async () => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = src;
      await img.decode().catch(() => {});
      if (cancelled) return;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      // Draws one frame. During construction this walks every cell (each
      // one is independently timing its own fade-in); once settled it
      // blits the cached silhouette and only walks the small twinkle
      // subset.
      const draw = (elapsed: number) => {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));
        if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
          canvas.width = width * dpr;
          canvas.height = height * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        if (!mask || width !== maskW || height !== maskH || dpr !== maskDpr) {
          mask = buildMask(img, width, height);
          maskW = width;
          maskH = height;
          maskDpr = dpr;
          settledCanvas = mask ? buildSettledCanvas(mask, width, height, dpr) : null;
        }
        if (!mask) return;

        if (elapsed < TOTAL_CONSTRUCT) {
          ctx.clearRect(0, 0, width, height);
          ctx.fillStyle = background;
          ctx.fillRect(0, 0, width, height);
          ctx.fillStyle = color;

          // Bucket every cell by its *current* (mid-fade) alpha so a frame
          // still costs a handful of fill() calls, not one per cell — the
          // buckets just get rebuilt fresh each frame since, unlike the
          // settled pattern, the values keep changing while cells arrive.
          const buckets: Path2D[] = Array.from({ length: FADE_ALPHA_BUCKETS * 2 }, () => new Path2D());
          const hasAny = new Array(FADE_ALPHA_BUCKETS * 2).fill(false);

          for (const cell of mask.cells) {
            const fadeT = elapsed - cell.delay;
            if (fadeT <= 0) continue; // hasn't started arriving yet
            const progress = Math.min(1, fadeT / FADE_IN_DURATION);
            const currentAlpha = progress * cell.alpha;
            if (currentAlpha < 0.02) continue;

            const bIdx = Math.min(FADE_ALPHA_BUCKETS - 1, Math.floor(currentAlpha * FADE_ALPHA_BUCKETS));
            const key = bIdx * 2 + (cell.glow ? 1 : 0);
            buckets[key].rect(cell.sx, cell.sy, squareSize, squareSize);
            hasAny[key] = true;
          }

          for (let key = 0; key < buckets.length; key++) {
            if (!hasAny[key]) continue;
            const bIdx = Math.floor(key / 2);
            const glow = key % 2 === 1;
            ctx.globalAlpha = (bIdx + 0.5) / FADE_ALPHA_BUCKETS;
            if (glow) {
              ctx.shadowColor = color;
              ctx.shadowBlur = 3;
            } else {
              ctx.shadowBlur = 0;
            }
            ctx.fill(buckets[key]);
          }
          ctx.globalAlpha = 1;
          ctx.shadowBlur = 0;
          return;
        }

        // Idle: blit the pre-rendered silhouette (cheap — one drawImage)
        // instead of re-walking every cell, then refresh just the small
        // twinkle subset on top with its own gently oscillating alpha.
        if (settledCanvas) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(settledCanvas, 0, 0);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        if (mask.twinkleCells.length > 0) {
          // Reset the twinkle cells to background first — they're baked
          // into the blitted image at full alpha, so dimming them means
          // painting over with background before redrawing at the lower
          // alpha.
          const erase = new Path2D();
          for (const cell of mask.twinkleCells) erase.rect(cell.sx, cell.sy, squareSize, squareSize);
          ctx.globalAlpha = 1;
          ctx.shadowBlur = 0;
          ctx.fillStyle = background;
          ctx.fill(erase);

          const t = elapsed - TOTAL_CONSTRUCT;
          const buckets: Path2D[] = Array.from({ length: TWINKLE_ALPHA_BUCKETS * 2 }, () => new Path2D());
          const hasAny = new Array(TWINKLE_ALPHA_BUCKETS * 2).fill(false);
          for (const cell of mask.twinkleCells) {
            const s = Math.sin(t * HEARTBEAT_FREQ + cell.twinklePhase);
            const mul = TWINKLE_MIN_MUL + (1 - TWINKLE_MIN_MUL) * (0.5 + 0.5 * s);
            const currentAlpha = Math.min(1, cell.alpha * mul);
            const bIdx = Math.min(TWINKLE_ALPHA_BUCKETS - 1, Math.floor(currentAlpha * TWINKLE_ALPHA_BUCKETS));
            const key = bIdx * 2 + (cell.glow ? 1 : 0);
            buckets[key].rect(cell.sx, cell.sy, squareSize, squareSize);
            hasAny[key] = true;
          }

          ctx.fillStyle = color;
          for (let key = 0; key < buckets.length; key++) {
            if (!hasAny[key]) continue;
            const bIdx = Math.floor(key / 2);
            const glow = key % 2 === 1;
            ctx.globalAlpha = (bIdx + 0.5) / TWINKLE_ALPHA_BUCKETS;
            if (glow) {
              ctx.shadowColor = color;
              ctx.shadowBlur = 3;
            } else {
              ctx.shadowBlur = 0;
            }
            ctx.fill(buckets[key]);
          }
          ctx.globalAlpha = 1;
          ctx.shadowBlur = 0;
        }

        if (mask.sparkCells.length > 0) {
          // Same erase-then-redraw idea as the twinkle cells, but this
          // zone swings all the way to fully off — "sparks" of data
          // flickering in and out, not a gentle breathing dim.
          const erase = new Path2D();
          for (const cell of mask.sparkCells) erase.rect(cell.sx, cell.sy, squareSize, squareSize);
          ctx.globalAlpha = 1;
          ctx.shadowBlur = 0;
          ctx.fillStyle = background;
          ctx.fill(erase);

          const t = elapsed - TOTAL_CONSTRUCT;
          const buckets: Path2D[] = Array.from({ length: SPARK_ALPHA_BUCKETS * 2 }, () => new Path2D());
          const hasAny = new Array(SPARK_ALPHA_BUCKETS * 2).fill(false);
          for (const cell of mask.sparkCells) {
            const s = Math.sin(t * HEARTBEAT_FREQ + cell.twinklePhase);
            const mul = 0.5 + 0.5 * s;
            const currentAlpha = Math.min(1, cell.alpha * mul);
            if (currentAlpha < 0.02) continue;
            const bIdx = Math.min(SPARK_ALPHA_BUCKETS - 1, Math.floor(currentAlpha * SPARK_ALPHA_BUCKETS));
            const key = bIdx * 2 + (cell.glow ? 1 : 0);
            buckets[key].rect(cell.sx, cell.sy, squareSize, squareSize);
            hasAny[key] = true;
          }

          ctx.fillStyle = color;
          for (let key = 0; key < buckets.length; key++) {
            if (!hasAny[key]) continue;
            const bIdx = Math.floor(key / 2);
            const glow = key % 2 === 1;
            ctx.globalAlpha = (bIdx + 0.5) / SPARK_ALPHA_BUCKETS;
            if (glow) {
              ctx.shadowColor = color;
              ctx.shadowBlur = 4;
            } else {
              ctx.shadowBlur = 0;
            }
            ctx.fill(buckets[key]);
          }
          ctx.globalAlpha = 1;
          ctx.shadowBlur = 0;
        }

        // Risers drift to a brand-new position every frame rather than
        // toggling one in place, so — unlike the twinkle cells above —
        // there's nothing to erase first: the settledCanvas blit already
        // cleared last frame's trail. Each segment only actually draws
        // where the dot pattern already has a cell, via `occupied` — so a
        // riser only ever appears to move through the silhouette itself,
        // never through the empty background around it.
        if (mask.risers.length > 0) {
          const t = elapsed - TOTAL_CONSTRUCT;
          const totalHeight = mask.totalHeight;
          const { cols, rows, occupied } = mask;
          const beat = 0.5 + 0.5 * Math.sin(t * HEARTBEAT_FREQ);
          const beatMul = RISER_BEAT_MIN_MUL + (1 - RISER_BEAT_MIN_MUL) * beat;
          const trailBuckets: Path2D[] = Array.from({ length: RISER_TRAIL_LENGTH }, () => new Path2D());
          for (const riser of mask.risers) {
            const head = ((riser.startSy - t * riser.speed) % totalHeight + totalHeight) % totalHeight;
            for (let k = 0; k < RISER_TRAIL_LENGTH; k++) {
              const ty = (head + k * squareSize * 1.4) % totalHeight;
              const rowIdx = Math.min(rows - 1, Math.max(0, Math.round((ty - gap) / cellSize)));
              if (!occupied[rowIdx * cols + riser.col]) continue;
              trailBuckets[k].rect(riser.sx, rowIdx * cellSize + gap, squareSize, squareSize);
            }
          }
          ctx.fillStyle = color;
          for (let k = 0; k < RISER_TRAIL_LENGTH; k++) {
            ctx.globalAlpha = RISER_ALPHAS[k] * beatMul;
            if (k === 0) {
              ctx.shadowColor = color;
              ctx.shadowBlur = 4;
            } else {
              ctx.shadowBlur = 0;
            }
            ctx.fill(trailBuckets[k]);
          }
          ctx.globalAlpha = 1;
          ctx.shadowBlur = 0;
        }
      };

      const run = (time: number) => {
        if (cancelled) return;
        if (!t0) t0 = time;
        // Reduced motion: settle immediately and never animate again.
        const elapsed = reduceMotion ? TOTAL_CONSTRUCT : (time - t0) * 0.001 * speed;

        if (reduceMotion) {
          draw(elapsed);
          return;
        }

        // Cap the redraw rate in both phases — see CONSTRUCT_FRAME_INTERVAL_MS
        // / IDLE_FRAME_INTERVAL_MS above for why neither needs 60fps.
        const interval = elapsed < TOTAL_CONSTRUCT ? CONSTRUCT_FRAME_INTERVAL_MS : IDLE_FRAME_INTERVAL_MS;
        if (time - lastDraw >= interval) {
          lastDraw = time;
          draw(elapsed);
        }

        rafId = requestAnimationFrame(run);
      };

      rafId = requestAnimationFrame(run);
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [src, color, background, cellSize, invert, speed, alphaCutoff, gamma, scale]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ display: 'block', width: '100%', height: '100%', background }}
      aria-hidden="true"
    />
  );
}
