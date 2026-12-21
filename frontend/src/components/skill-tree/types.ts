/** Per user, from GET /labs/templates/unlocks (Phase 8H): solved → completed, unlocked → available. */
export type NodeStatus = 'locked' | 'available' | 'completed';

export type Branch = 'forense' | 'web' | 'cripto';

export interface SkillNode {
  id: string;
  branch: Branch;
  /** Each branch's own accent color, resolved once at data-build time. */
  color: string;
  x: number; // graph coordinates (SVG viewBox units), not screen px
  y: number;
  /** Disc diameter in px. Branches traced from the reference mask carry the
   *  node's original relative size (circle radius, scaled); hand-authored
   *  branches omit it and fall back to the isFinal/regular default. */
  size?: number;
  icon: string; // key into ICONS in skill-node.tsx
  /** When set, the node renders this image (clipped to a circle) instead
   *  of the flat icon+fill disc — for the branch "portrait" nodes that
   *  have real artwork instead of a generic Lucide icon. */
  image?: string;
  title: string;
  /** SHORT description: one paragraph that sums up what the challenge offers and its general focus. It is what the
   *  terminal of the side panel types when the node is clicked on the map. */
  description: string;
  /** LONGER introduction shown inside the challenge view: context plus a clear statement of the objective and where to
   *  start (paragraphs separated by a blank line). Never hints, payloads, commands or exact routes. Official challenges
   *  get it from challenge-intros.ts; a community challenge has none and the view falls back to `description`. */
  introDescription?: string;
  status: NodeStatus;
  isRoot?: boolean;
  isFinal?: boolean;
  /** A secret "reto extra" (data.ts EXTRA_NODE_IDS): hidden from the tree until a chest gives it to the
   *  player. `prerequisiteIds` still names the challenge it used to follow, now only a recommendation. */
  isExtra?: boolean;
  /** Extras only: the player owns it (from a chest, or solved it before it became an extra). Set per user
   *  by resolve-templates.ts; an extra that is not owned is not drawn. */
  extraOwned?: boolean;
  prerequisiteIds: string[];
  /** Real backend lab template id (see backend GET /labs/templates) — only
   *  set for the handful of nodes that actually have a matching real
   *  challenge; most map nodes are still fixture-only (no backend model
   *  for the skill tree itself yet). Undefined means "not connected". */
  templateId?: string;
  /** Stable key of the real lab this node opens: the template's `docker_image`
   *  (e.g. "idor-user-vault"). Resolved to `templateId` at runtime from
   *  GET /labs/templates, so the map keeps working on any database — template
   *  UUIDs are generated per install and must never be written in this file. */
  templateSlug?: string;
  /** Community challenges only (see community.ts): who uploaded it. */
  author?: string;
  /** Real data of the node's lab, filled from its template (resolve-templates.ts for the map,
   *  community.ts for community challenges). Undefined while the lab is not loaded: the helpers in
   *  data.ts then fall back to illustrative values. */
  points?: number;
  /** What solving it gave this user (after the hint penalty); only on completed nodes (Phase 8H). */
  pointsAwarded?: number;
  level?: ChallengeLevel;
  durationMinutes?: number;
}

export type ChallengeLevel = 'básico' | 'intermedio' | 'avanzado' | 'experto';

export interface SkillEdge {
  from: string;
  to: string;
}

export interface BranchInfo {
  id: Branch;
  label: string;
  color: string;
}

export interface TrunkLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The branch this spoke leads to — tints the tapered shape so the
   *  green spoke reads as forense's, the cyan one as web's, etc. */
  color: string;
  branch: Branch;
}
