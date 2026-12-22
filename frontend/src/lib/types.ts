export interface User {
  id: string;
  email: string;
  role: 'user' | 'moderador' | 'admin';
  is_active: boolean;
  box_credits?: number;
  created_at: string;
  /** Public name ("" when none); only GET /admin/users sends it. */
  nickname?: string;
}

export interface LabTemplate {
  id: string;
  name: string;
  description?: string;
  docker_image: string;
  docker_context?: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'insane';
  /** Lab category: 'web' | 'crypto' | 'forensics' | 'reversing' | 'pwn' | 'misc' | 'network' | 'cloud' */
  category?: string;
  /** Challenge type: 'ctf' for individual challenges, 'machine' for full boot2root */
  challenge_type?: 'ctf' | 'machine';
  /** How the challenge was created */
  generated_by?: 'manual' | 'ai' | 'review';
  delivery_mode?: 'container' | 'download';
  /** One container serves every user solving it (only for stateless labs; see admin Templates). */
  shared?: boolean;
  artifact_manifest?: Array<{ name: string; size: number; content_type: string }>;
  /** OS type for machines (ubuntu, raspberry-pi-os, alpine, etc.) */
  os_type?: string;
  /** CVE references related to this challenge */
  cve_references?: string[];
  max_time_minutes: number;
  cpu_limit: number;
  memory_limit: string;
  ports?: string;
  is_active: boolean;
  flags: Flag[];
  unlocked?: boolean;
  /** Why it is open for the caller (GET /labs/templates/unlocks, Phase 8H). */
  unlock_source?: 'admin' | 'root' | 'tree' | 'box' | 'community' | 'starter' | 'solved' | 'locked';
  /** The caller solved it (GET /labs/templates/unlocks only). */
  solved?: boolean;
  solved_at?: string | null;
  /** What solving it gave, after the hint penalty; null if not solved. */
  points_awarded?: number | null;
  /** Stable public name of the lab (docker image, or the folder of a download). */
  key?: string;
  /** Community challenges: key of the map artwork its author picked ("" = none; see icon-picker.tsx). */
  icon?: string;
  /** Nickname of whoever uploaded it ("anónimo" without one); absent for platform challenges. */
  author?: string;
  /** An admin switched it off (only in GET /admin/templates). */
  admin_disabled?: boolean;
}

/** GET /labs/community: an active community challenge. */
export interface CommunityLab extends LabTemplate {
  published_at?: string | null;
}

/** GET /labs/community/eligibility: whether the signed-in user can upload a challenge now. */
export interface UploadEligibility {
  allowed: boolean;
  reason?: string;
  admin: boolean;
  points: number;
  solved: number;
  min_points: number;
  min_solved: number;
  in_progress: number;
  max_in_progress: number;
  today: number;
  max_per_day: number;
  /** Most points a community challenge may be worth. */
  max_points: number;
  /** Phase 9A: challenges that count towards the per-user quota (in review, published, disabled by an
   *  admin) and the quota (0: no limit). */
  uploaded?: number;
  max_uploaded?: number;
}

/** State of one of the user's own challenges (GET /labs/community/mine). */
export type MyChallengeState = 'en_revision' | 'publicado' | 'deshabilitado' | 'rechazado' | 'fallido' | 'cancelado';

/** One row of GET /labs/community/mine. `deshabilitado` means an admin decided it cannot be deployed. */
export interface MyChallenge {
  /** Template id (publicado / deshabilitado): the id DELETE /labs/community/{id} takes. */
  id?: string;
  /** Review job (en_revision / rechazado / fallido). */
  job_id?: string;
  name: string;
  category: string | null;
  difficulty: string | null;
  points: number | null;
  state: MyChallengeState;
  /** Counts towards the quota. */
  counts: boolean;
  can_delete: boolean;
  progress: number;
  message: string | null;
  published_at: string | null;
  submitted_at: string | null;
}

/** GET /labs/community/mine. */
export interface MyChallenges {
  uploaded: number;
  max_uploaded: number;
  allowed: boolean;
  reason?: string;
  challenges: MyChallenge[];
}

export type ReviewVerdict = 'valid' | 'invalid' | 'insecure';

export interface ReviewFinding {
  severity?: 'critical' | 'high' | 'medium' | 'low' | 'info';
  category?: string;
  message?: string;
  recommendation?: string;
}

/** A review job (POST .../review answers {jobId, review}; GET .../review/{jobId} answers the review). */
export interface TemplateReview {
  id: string;
  job_id: string;
  verdict: ReviewVerdict | null;
  score: number;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  stage: string;
  progress: number;
  message?: string;
  error?: string;
  template_id?: string;
  findings?: Array<ReviewFinding | string>;
  reviewed_at: string;
}

/** DELETE /admin/templates/{id}. */
export interface DeleteTemplateResult {
  template_id: string;
  name: string;
  already_deleted: boolean;
  stopped_instances: number;
  removed_files: string[];
  kept_files?: string[];
}

/** The two mystery chests that exist (same kinds as the Recompensas screen). */
export type CrateType = 'common' | 'special';

/** Chests the player holds (earned with a full-points solve) and not opened yet, by kind. */
export interface CrateStatus {
  common: number;
  special: number;
  opened: number;
  lockedLabs: number;
  /** Points the player can still spend redeeming chests (earned minus spent; the ranking is unaffected). */
  points: number;
  /** Points each kind of chest costs. */
  costs: Record<CrateType, number>;
}

/** Cosmetic categories as the backend names them (GET /cosmetics/me). */
export type CosmeticCategory = 'banner' | 'badge' | 'avatar' | 'nickname';

/** What a player owns and wears of the cosmetic catalog. */
export interface CosmeticsState {
  /** Ids of the cosmetics the player owns (the defaults, the Creador badge while it applies, what chests gave). */
  owned: string[];
  /** Id worn per category; a category with nothing worn is absent. */
  equipped: Partial<Record<CosmeticCategory, string>>;
}

/** Rarity of a catalog item: it only weighs the draw inside a category (common is the most likely). */
export type CosmeticRarity = 'common' | 'rare' | 'epic' | 'legendary';

/** The cosmetic a chest gave, drawn by the server (see backend cosmetics.Reward). */
export interface CrateReward {
  /** Catalog id ("av-m01"): the one GET /cosmetics/me lists in `owned`. */
  id: string;
  category: CosmeticCategory;
  /** Name in sentence case. */
  name: string;
  rarity: CosmeticRarity;
  /** Public path of the artwork; empty for an apodo. */
  asset: string;
  /** Text of an apodo ("BÚHO"); empty for the other categories. */
  label: string;
}

/**
 * What opening a chest answers. The server draws the reward: a cosmetic (`reward`) or an extra
 * challenge (`unlocked`), never both. Both are null when the chest was kept because nothing was left
 * to give (`message` says so).
 */
export interface CrateOpenResult {
  message: string;
  reward: CrateReward | null;
  unlocked: null | {
    id: string;
    name: string;
    difficulty: LabTemplate['difficulty'];
    category?: string;
  };
  status: CrateStatus;
}

export interface LabInstance {
  id: string;
  user_id: string;
  template_id: string;
  container_id: string;
  network_id: string;
  vpn_ip: string;
  /** Always null: labs are reachable only through the VPN (vpn_ip). */
  host_port: number | null;
  started_at: string;
  expires_at: string;
  status: 'running' | 'stopped' | 'expired' | 'error';
  template?: LabTemplate;
}

export interface Flag {
  id: string;
  template_id: string;
  flag_hash: string;
  points: number;
}

export interface EventItem {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  starts_at: string;
  ends_at: string | null;
  is_active: boolean;
  /** Id of the calendar artwork (see components/events/event-banners.ts); null = the classic one. */
  banner?: string | null;
  /** The 3 tasks of the event (older servers: absent). */
  tasks?: EventTaskConfig[];
  created_at: string;
}

/** What a task asks for: "solve `required` challenges of `category` from `source`", and what it pays. */
export interface EventTaskConfig {
  kind: 'solve_challenges';
  category: 'web' | 'forensics' | 'crypto';
  source: 'official' | 'community' | 'any';
  required: number;
  points: number;
  /** mystery = 80 % common chest / 20 % special chest. */
  reward: 'mystery' | 'common' | 'special';
}

/** One task for the signed-in player (GET /events/{id}/progress). */
export interface EventTaskProgress extends EventTaskConfig {
  index: number;
  solved: number;
  completed: boolean;
  claimed: boolean;
  /** The chest the claim gave. */
  chest?: CrateType;
}

export interface EventProgress {
  eventId: string;
  live: boolean;
  tasks: EventTaskProgress[];
  completed: number;
  claimed: number;
  total: number;
  allClaimed: boolean;
  pointsClaimed: number;
}

export interface EventClaimResult {
  points: number;
  chests: CrateType[];
  claimed: number[];
  /** This call collected the last pending reward: the event is complete. */
  eventCompleted: boolean;
  progress: EventProgress;
}

export interface UserProgress {
  totalPoints: number;
  solvedCount: number;
  submissions: {
    flagId: string;
    templateId: string;
    templateName: string;
    points: number;
    submittedAt: string;
  }[];
}

/** One row of GET /ranking. The ranking orders by `monthlyPoints` (points earned this month, Quito time:
 *  challenges + event tasks); `totalPoints` is the lifetime total. Neither is ever reduced when chests are
 *  redeemed: that only lowers the redeemable balance of /recompensas (CrateStatus.points). */
export interface RankingEntry {
  userId: string;
  nickname: string;
  totalPoints: number;
  monthlyPoints: number;
  solvedCount: number;
  /** Ids of the cosmetics the player wears (null = nothing worn in that category). */
  avatar: string | null;
  banner: string | null;
  badge: string | null;
  apodo: string | null;
}

export interface AuditLogEntry {
  id: string;
  user_id: string;
  action: string;
  metadata: Record<string, unknown>;
  timestamp: string;
  user?: User;
}

// ── New types added for missing features ────────────────────────────────────

/** A single log line from a running container (Actividad B-12). */
export interface ContainerLog {
  line: string;
  timestamp?: string;
  stream?: 'stdout' | 'stderr';
}

/** A single step in an interactive lab walkthrough (Actividad C-7). */
export interface WalkthroughStep {
  id: string;
  order: number;
  title: string;
  content: string;
  hint?: string;
  /** Optional terminal command the user should run */
  command?: string;
  /** Optional expected output pattern (regex) to auto-advance */
  expectedOutput?: string;
}

/** A full interactive walkthrough for a lab template (Actividad C-7). */
export interface Walkthrough {
  id: string;
  templateId: string;
  title: string;
  description: string;
  steps: WalkthroughStep[];
}

/** Form data for the user scenario creation wizard (Actividad C-9). */
export interface ScenarioWizardForm {
  // Step 1: Metadata
  name: string;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'insane';
  category: string;
  // Step 2: Image
  dockerImage: string;
  ports: string;
  cpuLimit: number;
  memoryLimit: string;
  timeLimitMinutes: number;
  // Step 3: Flags
  flags: { flag: string; points: number; hint?: string }[];
}

// ── Bitácora (Pentesting Logbook) ───────────────────────────────────────────

export type PentestPhase =
  | 'reconnaissance'
  | 'scanning'
  | 'gaining_access'
  | 'maintaining_access'
  | 'covering_tracks';

export type BitacoraEntryType =
  | 'note'
  | 'flag_captured'
  | 'tool_used'
  | 'recon'
  | 'exploit'
  | 'privesc'
  | 'custom';

export interface BitacoraEntry {
  id: string;
  user_id: string;
  lab_template_id?: string;
  lab_instance_id?: string;
  entry_type: BitacoraEntryType;
  title: string;
  content: string;
  tools_used?: string[];
  commands_executed?: string[];
  phase: PentestPhase;
  screenshots?: string[];
  created_at: string;
  updated_at: string;
  lab_template?: LabTemplate;
}

// ── Generator (AI Challenge Generation) ─────────────────────────────────────

export type GenerationStatus =
  | 'pending'
  | 'researching'
  | 'generating'
  | 'validating'
  | 'building'
  | 'deployed'
  | 'failed';

export interface GenerationJob {
  id: string;
  category: string;
  challenge_type: string;
  difficulty: string;
  status: GenerationStatus;
  generated_slug?: string;
  error?: string;
  retry_count: number;
  created_at: string;
  updated_at: string;
}

export interface CveEntry {
  id: string;
  description: string;
  severity: string;
  score: number;
  publishedDate: string;
  references: string[];
  cweId?: string;
  attackVector?: string;
}

export interface CommunityTag {
  id: string;
  name: string;
  slug: string;
}

export interface CommunityPost {
  id: string;
  author_id: string;
  title: string;
  content: string;
  views_count: number;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
  author?: { id: string; email: string };
  tags?: CommunityTag[];
  likesCount?: number;
  likedByMe?: boolean;
}

export interface CommunityPostsResponse {
  items: CommunityPost[];
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface CyberNewsItem {
  id: string;
  source: 'NVD' | 'CISA';
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  severity?: string;
}

export interface KothArena {
  id: string;
  name: string;
  template_id?: string;
  is_active: boolean;
  score_interval_seconds: number;
  points_per_interval: number;
  current_controller_user_id?: string;
  controller_since?: string;
  created_at: string;
  updated_at: string;
}

export interface KothLeaderboardEntry {
  rank: number;
  userId: string;
  totalPoints: number;
  holdSeconds: number;
  updatedAt: string;
}

export interface KothMyArenaStatus {
  arenaId: string;
  isController: boolean;
  isVerified: boolean;
  canScore: boolean;
  verifiedAt?: string;
  currentControllerUserId?: string;
}

/**
 * GET /labs/templates/{id}/hints (Phase 8G). Hints and the writeup are never part of a template:
 * hints are revealed one by one, the writeup is served only after solving.
 */
export interface HintState {
  /** Number of hints the challenge has. */
  total: number;
  /** Texts of the hints this user has revealed, in order. */
  revealed: string[];
  /** Full points of the challenge. */
  points: number;
  /** Points solving it now would give (after solving: the points it gave). */
  points_now: number;
  /** Points after revealing one more hint (= points_now when none is left or already solved). */
  points_next: number;
  solved: boolean;
}

/** GET /labs/templates/{id}/solution. */
export interface SolutionResponse {
  solution_md: string;
}

/** A row of "USUARIOS DESTACADOS" of the Foro (GET /community/top-creators): who uploaded most challenges. */
export interface CommunityCreatorStat {
  id: string;
  nickname: string;
  challengesCount: number;
  avatar: string | null;
  badge: string | null;
}

/** A row of "MODERADORES ACTIVOS" (GET /community/active-admins). */
export interface CommunityAdminStat {
  id: string;
  nickname: string;
  avatar: string | null;
  badge: string | null;
}
