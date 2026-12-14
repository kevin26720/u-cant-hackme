import type { Branch, SkillNode } from './types';
import { BRANCH_INFO } from './data';

/**
 * Where the community challenges sit on their map. They have no sequence or prerequisites, so there are
 * no edges: each one is an independent node. The map keeps the platform's horizontal order by category
 * (forense left, cripto centre, web right) and spreads the nodes inside their zone in a controlled
 * disorder that can never overlap:
 *
 *  - every zone is a grid of cells, each cell big enough for one node plus its label (CELL_W × CELL_H);
 *  - a node only takes ONE cell, and its jitter stays inside the margin its cell leaves around the node
 *    footprint, so two nodes (or labels) can never touch and none leaves its zone;
 *  - there are more cells than nodes and the cells used are picked by a hash of the node's id, so
 *    empty cells are scattered between the nodes instead of filling rows in order;
 *  - odd rows shift half a cell, so the columns do not line up in a straight grid either.
 *
 * Everything depends only on the node ids, so a node keeps its place when others are filtered out,
 * added or removed elsewhere in its zone (only its own zone's cell count changes when it grows).
 */

/** Branch order, left to right. */
export const COMMUNITY_ZONES: Branch[] = ['forense', 'cripto', 'web'];

const NODE_SIZE = 64;
/** A cell holds the node disc, its label (max-w 150) and the orbit ring of the selected node. */
export const CELL_W = 200;
export const CELL_H = 170;
/** Free space a cell leaves around the node's footprint: the jitter range on each side. */
const FOOTPRINT_W = 160;
const FOOTPRINT_H = 125;
const JITTER_X = (CELL_W - FOOTPRINT_W) / 2;
const JITTER_Y = (CELL_H - FOOTPRINT_H) / 2;

const COLUMNS = 3;
const ZONE_W = CELL_W * COLUMNS + CELL_W / 2; // + the half-cell shift of odd rows
const HEADER_H = 70; // zone title
/** A zone gets this many cells per node, so some cells stay empty. */
const SPARE = 1.4;
const MIN_ROWS = 3;

export interface CommunityZone {
  branch: Branch;
  label: string;
  color: string;
  /** Left edge and width in canvas units. */
  x: number;
  width: number;
}

export interface CommunityLayout {
  nodes: SkillNode[];
  zones: CommunityZone[];
  width: number;
  height: number;
}

/** Small deterministic string hash (FNV-1a) → [0, 1). */
function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 100000) / 100000;
}

export function layoutCommunity(input: SkillNode[]): CommunityLayout {
  const zones: CommunityZone[] = COMMUNITY_ZONES.map((branch, i) => ({
    branch,
    label: BRANCH_INFO[branch].label,
    color: BRANCH_INFO[branch].color,
    x: i * ZONE_W,
    width: ZONE_W,
  }));

  const placed: SkillNode[] = [];
  let maxRows = MIN_ROWS;

  zones.forEach((zone) => {
    // Sorted by id: the same set of nodes always lands the same way, whatever order the server lists it in.
    const inZone = input.filter((n) => n.branch === zone.branch).sort((a, b) => a.id.localeCompare(b.id));
    const rows = Math.max(MIN_ROWS, Math.ceil((inZone.length * SPARE) / COLUMNS));
    maxRows = Math.max(maxRows, rows);

    // The cells of the zone, ordered by a hash of the cell's index + the node it would go to: each node
    // goes to its own preferred free cell (linear probing), which scatters them over the zone.
    const taken = new Set<number>();
    const total = rows * COLUMNS;
    inZone.forEach((node) => {
      let cell = Math.floor(hash01(node.id) * total);
      while (taken.has(cell)) cell = (cell + 1) % total;
      taken.add(cell);

      const row = Math.floor(cell / COLUMNS);
      const col = cell % COLUMNS;
      const shift = row % 2 === 1 ? CELL_W / 2 : 0;
      // Two more independent hashes give the jitter inside the cell's free margin.
      const jx = (hash01(`${node.id}:x`) * 2 - 1) * JITTER_X;
      const jy = (hash01(`${node.id}:y`) * 2 - 1) * JITTER_Y;
      placed.push({
        ...node,
        x: Math.round(zone.x + shift + col * CELL_W + CELL_W / 2 + jx),
        // The disc is the top of the footprint: the label hangs below it, so centre the disc in the upper part.
        y: Math.round(HEADER_H + row * CELL_H + NODE_SIZE / 2 + 24 + jy),
      });
    });
  });

  return {
    nodes: placed,
    zones,
    width: ZONE_W * COMMUNITY_ZONES.length,
    height: HEADER_H + maxRows * CELL_H + 20,
  };
}
