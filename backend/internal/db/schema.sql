-- Idempotent schema; mirrors the tables TypeORM "synchronize" used to create,
-- so the Go service can run against an existing database or a fresh one.
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$ BEGIN CREATE TYPE users_role_enum AS ENUM ('user','moderador','admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- Phase 13C: databases created before the moderador role only have ('user','admin'); existing 'admin' rows stay the new top level.
ALTER TYPE users_role_enum ADD VALUE IF NOT EXISTS 'moderador' BEFORE 'admin';
DO $$ BEGIN CREATE TYPE lab_templates_difficulty_enum AS ENUM ('easy','medium','hard','insane'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE lab_instances_status_enum AS ENUM ('running','stopped','expired','error'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE user_lab_unlocks_source_enum AS ENUM ('starter','box'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE mock_payments_status_enum AS ENUM ('pending','paid','canceled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE bitacora_entries_entry_type_enum AS ENUM ('note','flag_captured','tool_used','recon','exploit','privesc','custom'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE bitacora_entries_phase_enum AS ENUM ('reconnaissance','scanning','gaining_access','maintaining_access','covering_tracks'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE generation_jobs_status_enum AS ENUM ('pending','researching','generating','validating','building','deployed','failed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE koth_control_events_action_enum AS ENUM ('claim','heartbeat','release','tick'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar NOT NULL UNIQUE,
  password_hash varchar,
  logto_id varchar UNIQUE,
  auth_provider varchar(20) NOT NULL DEFAULT 'local',
  github_id varchar UNIQUE,
  github_username varchar,
  role users_role_enum NOT NULL DEFAULT 'user',
  is_active boolean NOT NULL DEFAULT true,
  box_credits integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);
-- Databases created before Logto auth lack this column, and CREATE TABLE IF
-- NOT EXISTS above won't add it to an existing table.
ALTER TABLE users ADD COLUMN IF NOT EXISTS logto_id varchar UNIQUE;
-- Public display name chosen at sign-up (3-20 chars: ASCII letters, digits, _ and -).
-- NULL for accounts created before it existed; unique ignoring case so two
-- players can't pose as each other.
ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname varchar(20);
CREATE UNIQUE INDEX IF NOT EXISTS users_nickname_lower_key ON users (lower(nickname));

CREATE TABLE IF NOT EXISTS lab_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL,
  description varchar,
  docker_image varchar NOT NULL,
  docker_context varchar,
  difficulty lab_templates_difficulty_enum NOT NULL DEFAULT 'easy',
  max_time_minutes integer NOT NULL DEFAULT 60,
  cpu_limit double precision NOT NULL DEFAULT 0.5,
  memory_limit varchar NOT NULL DEFAULT '256m',
  ports varchar NOT NULL DEFAULT '80',
  is_active boolean NOT NULL DEFAULT true,
  challenge_type varchar NOT NULL DEFAULT 'ctf',
  category varchar NOT NULL DEFAULT 'web',
  generated_by varchar NOT NULL DEFAULT 'manual',
  delivery_mode varchar NOT NULL DEFAULT 'container',
  artifact_prefix varchar,
  artifact_manifest text,
  solution_md text,
  os_type varchar,
  cve_references text,
  hints text
);

CREATE TABLE IF NOT EXISTS flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES lab_templates(id),
  flag_hash varchar NOT NULL,
  points integer NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS user_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  flag_id uuid NOT NULL REFERENCES flags(id),
  submitted_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (user_id, flag_id)
);

CREATE TABLE IF NOT EXISTS lab_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  template_id uuid NOT NULL REFERENCES lab_templates(id),
  container_id varchar,
  network_id varchar,
  vpn_ip varchar,
  host_port integer,
  started_at timestamp NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  status lab_instances_status_enum NOT NULL DEFAULT 'running'
);

-- El terminal web y el contenedor Kali por usuario se eliminaron: el usuario trabaja desde su propia consola por VPN.
ALTER TABLE lab_instances DROP COLUMN IF EXISTS attacker_container_id;
-- Una fila de lab_instances es la "lease" de un usuario; en retos shared varios usuarios comparten contenedor.
ALTER TABLE lab_instances ADD COLUMN IF NOT EXISTS last_activity_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;
-- Container hardening per template (see labs.effectiveProfile / docker.buildSpec).
--   security_profile: 'standard' (writable rootfs) | 'strict' (read-only rootfs); shared labs are always strict.
--   extra_caps:        capabilities added on top of NET_BIND_SERVICE (comma separated, allowlisted in docker.AllowedCaps).
--   no_new_privileges: false only for labs whose exploit is a SUID escalation.
--   tmpfs_paths:       extra writable tmpfs mounts (comma separated absolute paths).
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS security_profile varchar NOT NULL DEFAULT 'standard';
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS extra_caps text;
-- icon: the artwork the author picked for a community challenge's node on the map (one of labs.ChallengeIcons);
-- empty = none chosen (the map then uses its per-category default).
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS icon varchar NOT NULL DEFAULT '';
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS no_new_privileges boolean NOT NULL DEFAULT true;
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS tmpfs_paths text;
-- Per-instance flags (see flags.Generate / labs.StartLab / flags.Submit).
--   flag_mode 'static':  one flag per template (flags.flag_hash), as before.
--   flag_mode 'dynamic': every new container gets flag_base + a random suffix in CTF_FLAG; only its
--                        hash is kept, on each lease (lab_instances.flag_hash).
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS flag_mode varchar NOT NULL DEFAULT 'static';
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS flag_base text;
ALTER TABLE lab_instances ADD COLUMN IF NOT EXISTS flag_hash varchar;
-- Admin state of a template (Phase 8C).
--   admin_disabled: an admin switched it off (PATCH is_active=false); the scanner no longer turns it
--                   back on at boot.
--   deleted_at:     logical delete (DELETE /admin/templates/{id}): files removed, the row, its flags and
--                   every user_flags row are kept so the ranking does not change. Hidden everywhere.
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS admin_disabled boolean NOT NULL DEFAULT false;
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS lab_instances_user_template_idx ON lab_instances (user_id, template_id);

CREATE TABLE IF NOT EXISTS user_lab_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES lab_templates(id) ON DELETE CASCADE,
  source user_lab_unlocks_source_enum NOT NULL DEFAULT 'box',
  box_type varchar,
  created_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (user_id, template_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id),
  action varchar NOT NULL,
  metadata jsonb,
  timestamp timestamp NOT NULL DEFAULT now()
);

-- Audit trail extras (Phase 12C): the actor's role when it happened, the module (retos, eventos, comunidad,
-- recompensas, ajustes, admin) and the HTTP status of the request.
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_role varchar;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS module varchar;
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS status integer;
CREATE INDEX IF NOT EXISTS audit_logs_ts_idx ON audit_logs (timestamp DESC);

CREATE TABLE IF NOT EXISTS mock_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id varchar NOT NULL,
  amount_usd numeric(10,2) NOT NULL,
  credits integer NOT NULL,
  status mock_payments_status_enum NOT NULL DEFAULT 'pending',
  provider varchar NOT NULL DEFAULT 'mockpay',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bitacora_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lab_template_id uuid REFERENCES lab_templates(id) ON DELETE SET NULL,
  lab_instance_id varchar,
  entry_type bitacora_entries_entry_type_enum NOT NULL DEFAULT 'note',
  title varchar NOT NULL,
  content text NOT NULL,
  tools_used text,
  commands_executed text,
  phase bitacora_entries_phase_enum NOT NULL DEFAULT 'reconnaissance',
  screenshots text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title varchar NOT NULL,
  content text NOT NULL,
  is_pinned boolean NOT NULL DEFAULT false,
  views_count integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS community_posts_author_idx ON community_posts (author_id);
-- Optional picture of a post (PNG/JPEG/WEBP, validated by content and size in the API).
CREATE TABLE IF NOT EXISTS community_post_images (
  post_id uuid PRIMARY KEY REFERENCES community_posts(id) ON DELETE CASCADE,
  mime varchar NOT NULL,
  data bytea NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
-- Presence signal: refreshed by POST /community/presence; "active" admins are those seen in the last minutes.
CREATE TABLE IF NOT EXISTS user_presence (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL UNIQUE,
  slug varchar NOT NULL UNIQUE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community_post_tags (
  post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES community_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);

CREATE TABLE IF NOT EXISTS community_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (post_id, user_id)
);

-- Extra reactions of a post besides the like ("me gusta"): kind is 'meh' or 'laugh' (checked by the API).
CREATE TABLE IF NOT EXISTS community_reactions (
  post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(16) NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id, kind)
);

CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar NOT NULL,
  description text,
  category varchar,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now()
);
-- Banner that represents the event on the calendar (an id the frontend knows: clasico, radar, bandera...).
-- NULL = the classic one, so events created before this column keep looking the same.
ALTER TABLE events ADD COLUMN IF NOT EXISTS banner varchar(32);

-- Phase 10C: event tasks. Every event carries exactly 3 tasks (events.tasks, a JSON array; each one:
-- kind, category, source, required, points, reward; see models.EventTask). Events made before this
-- column get the default three (web, forensics, crypto; 1 challenge, 100 points, mystery chest).
ALTER TABLE events ADD COLUMN IF NOT EXISTS tasks jsonb NOT NULL DEFAULT '[]';
UPDATE events SET tasks = '[{"kind":"solve_challenges","category":"web","source":"any","required":1,"points":100,"reward":"mystery"},{"kind":"solve_challenges","category":"forensics","source":"any","required":1,"points":100,"reward":"mystery"},{"kind":"solve_challenges","category":"crypto","source":"any","required":1,"points":100,"reward":"mystery"}]'::jsonb
  WHERE tasks = '[]'::jsonb;
-- event_task_progress: TEMPORARY and BOUNDED. One row per challenge a player solved while the event was
-- live and that counts for one of its tasks (never more rows than the tasks ask for; a challenge counts
-- for one task only). It is deleted as soon as the event ends or is switched off (events.CleanupEnded),
-- and with the event or the user. Nothing here changes how the map or the ranking work.
CREATE TABLE IF NOT EXISTS event_task_progress (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES lab_templates(id) ON DELETE CASCADE,
  task_idx smallint NOT NULL,
  solved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id, template_id)
);
CREATE INDEX IF NOT EXISTS event_task_progress_user_idx ON event_task_progress (event_id, user_id);
-- The chest kind type is created here (before its first use); the later declaration is a harmless no-op.
DO $$ BEGIN CREATE TYPE chest_kind_enum AS ENUM ('common','special'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- event_task_claims: PERMANENT. The reward a player collected for a task: the UNIQUE makes a double claim
-- impossible. Its points count for the ranking and for the redeemable balance (they are never taken
-- back when chests are redeemed); the chest it granted is a row of user_chests (source 'event').
-- event_id becomes NULL if the event is deleted, so the points stay.
CREATE TABLE IF NOT EXISTS event_task_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid REFERENCES events(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_idx smallint NOT NULL,
  points integer NOT NULL CHECK (points >= 0),
  chest chest_kind_enum,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id, task_idx)
);
CREATE INDEX IF NOT EXISTS event_task_claims_user_idx ON event_task_claims (user_id);

CREATE TABLE IF NOT EXISTS generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category varchar NOT NULL DEFAULT 'web',
  challenge_type varchar NOT NULL DEFAULT 'ctf',
  difficulty varchar NOT NULL DEFAULT 'easy',
  status generation_jobs_status_enum NOT NULL DEFAULT 'pending',
  generated_slug varchar,
  llm_prompt text,
  llm_response text,
  cve_context text,
  error text,
  retry_count integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS koth_arenas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL,
  template_id varchar,
  is_active boolean NOT NULL DEFAULT true,
  score_interval_seconds integer NOT NULL DEFAULT 60,
  points_per_interval integer NOT NULL DEFAULT 10,
  current_controller_user_id varchar,
  controller_since timestamptz,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS koth_control_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  arena_id varchar NOT NULL,
  user_id varchar,
  action koth_control_events_action_enum NOT NULL DEFAULT 'heartbeat',
  points_awarded integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS koth_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  arena_id varchar NOT NULL,
  user_id varchar NOT NULL,
  flag_verified_at timestamptz,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (arena_id, user_id)
);

CREATE TABLE IF NOT EXISTS koth_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  arena_id varchar NOT NULL,
  user_id varchar NOT NULL,
  total_points integer NOT NULL DEFAULT 0,
  hold_seconds integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (arena_id, user_id)
);

CREATE TABLE IF NOT EXISTS prompt_injection_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id varchar NOT NULL UNIQUE,
  current_level integer NOT NULL DEFAULT 1,
  completed_levels text NOT NULL DEFAULT '',
  score integer NOT NULL DEFAULT 0,
  total_attempts integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS template_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id varchar NOT NULL UNIQUE,
  template_id varchar,
  filename varchar NOT NULL,
  status varchar NOT NULL DEFAULT 'queued',
  stage varchar NOT NULL DEFAULT 'queued',
  progress integer NOT NULL DEFAULT 0,
  message varchar,
  error varchar,
  verdict varchar,
  score integer NOT NULL DEFAULT 0,
  findings jsonb,
  reviewed_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

-- Community uploads (Phase 8D).
--   lab_templates.author_id:      who uploaded the challenge (shown as users.nickname, never the email).
--   template_reviews.submitted_by: who submitted the review (limits per user, job ownership).
--   template_reviews.request:      the submitted metadata, WITHOUT the flag.
ALTER TABLE lab_templates ADD COLUMN IF NOT EXISTS author_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE template_reviews ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE template_reviews ADD COLUMN IF NOT EXISTS request jsonb;
CREATE INDEX IF NOT EXISTS template_reviews_submitted_by_idx ON template_reviews (submitted_by, reviewed_at);

-- Hints and solutions (Phase 8G).
--   user_hint_reveals:          which hints each user opened, in order (hint_index 0..N-1). UNIQUE makes a
--                               double click on "next hint" a no-op. Cascades: deleting a user or a
--                               template (e2e cleanup, failed review publication) removes its reveals.
--   user_flags.points_awarded:  points credited after the hint penalty; NULL for older submissions
--                               (every sum is COALESCE(uf.points_awarded, f.points)).
--   lab_templates.hints:        written as a JSON array since 8G (older rows: comma-separated text).
CREATE TABLE IF NOT EXISTS user_hint_reveals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES lab_templates(id) ON DELETE CASCADE,
  hint_index integer NOT NULL CHECK (hint_index >= 0),
  revealed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, template_id, hint_index)
);
ALTER TABLE user_flags ADD COLUMN IF NOT EXISTS points_awarded integer;

-- Phase 9A.
--   users.box_credits:   new accounts start with 0 bonus crate credits (finding F7; it was 400). Existing
--                        accounts keep theirs.
--   users.reduce_motion: the "menos animaciones" setting (PATCH /auth/me/settings), kept in the account.
ALTER TABLE users ALTER COLUMN box_credits SET DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reduce_motion boolean NOT NULL DEFAULT false;

-- Phase 9D: the mystery chests. Only two kinds exist, "common" and "special". A chest is earned by
-- solving a challenge with its FULL points (never with a hint penalty); one per user and challenge, so
-- a replay cannot earn a second one. Opening one (POST /labs/crates/open) unlocks a lab.
DO $$ BEGIN CREATE TYPE chest_kind_enum AS ENUM ('common','special'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE IF NOT EXISTS user_chests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES lab_templates(id) ON DELETE CASCADE,
  kind chest_kind_enum NOT NULL,
  earned_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  UNIQUE (user_id, template_id)
);
-- user_lab_unlocks.box_type used to hold bronze / silver / elite crates; map them onto the two kinds.
UPDATE user_lab_unlocks SET box_type = CASE box_type WHEN 'bronze' THEN 'common' ELSE 'special' END
  WHERE box_type IN ('bronze','silver','elite');

-- Phase 9D (redeeming): a chest has two sources. "challenge": earned by solving a challenge with its
-- full points (template_id set, one per user and challenge). "redeem": bought with points
-- (template_id NULL, cost = the points it took). Spent points leave the redeemable balance only; the
-- ranking keeps counting every point earned.
ALTER TABLE user_chests ALTER COLUMN template_id DROP NOT NULL;
ALTER TABLE user_chests ADD COLUMN IF NOT EXISTS source varchar NOT NULL DEFAULT 'challenge';
ALTER TABLE user_chests ADD COLUMN IF NOT EXISTS cost integer NOT NULL DEFAULT 0;

-- Phase 11C: cosmetics (estandarte, insignia, avatar, apodo). The catalog lives in code
-- (internal/cosmetics); these tables only hold what a player has and what they wear.
-- user_cosmetics: cosmetics OBTAINED (from chests, later). The defaults ("Pantera" apodo) and the
-- Creador badge are not stored: they are derived (always / while the player has the status).
CREATE TABLE IF NOT EXISTS user_cosmetics (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cosmetic_id varchar(40) NOT NULL,
  source varchar(20) NOT NULL DEFAULT 'chest',
  obtained_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cosmetic_id)
);
-- user_equipped_cosmetics: at most one worn cosmetic per category; unequipping deletes the row.
CREATE TABLE IF NOT EXISTS user_equipped_cosmetics (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category varchar(10) NOT NULL CHECK (category IN ('banner','badge','avatar','nickname')),
  cosmetic_id varchar(40) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category)
);

-- Phase 12F: support tickets. A player files one from a "reportar" point (module + optional challenge/event);
-- admins triage them (priority, assignee, open/closed), answer them and keep internal notes that the player
-- never sees. `number` is the short code shown in lists ("Ticket 12").
CREATE TABLE IF NOT EXISTS tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number serial NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module varchar(20) NOT NULL,
  ref_id varchar(100),
  ref_label varchar(200),
  category varchar(30) NOT NULL,
  subject varchar(100) NOT NULL,
  description text NOT NULL,
  path varchar(200) NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  priority varchar(10) NOT NULL DEFAULT 'media' CHECK (priority IN ('alta','media','baja')),
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS tickets_user_idx ON tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tickets_updated_idx ON tickets (updated_at DESC);
-- Admin answers (the conversation under the player's description). An answer may carry one picture.
CREATE TABLE IF NOT EXISTS ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL,
  image_mime varchar,
  image_data bytea,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_messages_ticket_idx ON ticket_messages (ticket_id, created_at);
-- Internal notes between admins; no endpoint outside /admin ever returns them.
CREATE TABLE IF NOT EXISTS ticket_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_notes_ticket_idx ON ticket_notes (ticket_id, created_at);
-- Phase 12G: when the player last read the answers of their ticket. An answer newer than this is "unread"
-- (the red "!" on AJUSTES); NULL = never read.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS user_seen_at timestamptz;

-- Phase 13A: quick access with Google / GitHub. The OAuth handshake is run by the backend; this keeps the
-- one-time state (CSRF + PKCE) between the redirect out and the callback, and which provider account
-- belongs to which Logto identity. logto_id (not users.id) because a first sign-in may be waiting for its
-- nickname, before the local row exists.
CREATE TABLE IF NOT EXISTS social_states (
  state varchar(64) PRIMARY KEY,
  provider varchar(20) NOT NULL,
  verifier varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS user_identities (
  provider varchar(20) NOT NULL,
  provider_user_id varchar(128) NOT NULL,
  logto_id varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS user_identities_logto_idx ON user_identities (logto_id);

-- Phase 13B: password recovery WITHOUT e-mail. One row per Logto identity:
--   password_known = false for accounts created by Google/GitHub (nobody knows their password),
--   recovery_hash  = HMAC of the one-time recovery code shown at sign-up (never the code itself).
CREATE TABLE IF NOT EXISTS account_security (
  logto_id varchar(64) PRIMARY KEY,
  password_known boolean NOT NULL DEFAULT true,
  recovery_hash varchar(128),
  recovery_created_at timestamptz
);

-- "Link a provider from Settings": the state remembers WHO is linking (NULL = a normal sign-in).
ALTER TABLE social_states ADD COLUMN IF NOT EXISTS link_logto_id varchar(64);

-- Deleting a user removes what they did: these two did not cascade; the audit trail keeps its rows (the
-- user column is emptied) so "who deleted whom" survives.
ALTER TABLE user_flags DROP CONSTRAINT IF EXISTS user_flags_user_id_fkey;
ALTER TABLE user_flags ADD CONSTRAINT user_flags_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE lab_instances DROP CONSTRAINT IF EXISTS lab_instances_user_id_fkey;
ALTER TABLE lab_instances ADD CONSTRAINT lab_instances_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_user_id_fkey;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

-- Login-problem reports (Phase 13B): filed WITHOUT a session (from the "an account with your e-mail already
-- exists" notice or the forgot-password page) and read only by admins.
CREATE TABLE IF NOT EXISTS access_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind varchar(32) NOT NULL,
  affected_email varchar(254) NOT NULL,
  provider varchar(20),
  description text NOT NULL,
  contact_email varchar(254),
  contact_phone varchar(32),
  status varchar(16) NOT NULL DEFAULT 'pending',
  admin_note text,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS access_reports_status_idx ON access_reports (status, created_at DESC);

-- Post-challenge satisfaction survey (Phase 14), OFFICIAL challenges only. One row per player and challenge; a
-- skip is a row too (skipped = true, answers NULL) so the participation rate is measurable and nobody is asked
-- twice. hints_revealed is the number of hints the player had opened when answering. Deleting the player or the
-- challenge deletes its rows; no read exposes who answered.
CREATE TABLE IF NOT EXISTS challenge_surveys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES lab_templates(id) ON DELETE CASCADE,
  skipped boolean NOT NULL DEFAULT false,
  satisfaction smallint CHECK (satisfaction BETWEEN 1 AND 5),
  difficulty_felt varchar CHECK (difficulty_felt IN ('easier','as_stated','harder')),
  hints_usefulness varchar CHECK (hints_usefulness IN ('none','useful','partial','not_useful')),
  time_felt varchar CHECK (time_felt IN ('less','as_stated','more')),
  comment varchar(500),
  hints_revealed integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, template_id)
);
CREATE INDEX IF NOT EXISTS challenge_surveys_template_idx ON challenge_surveys (template_id);

-- Foro (Phase 15A). community_posts becomes the Foro feed:
--   kind 'official'        an admin's announcement (category: news, fix, event, reward, update);
--   kind 'auto_challenge'  the automatic notice of an uploaded challenge (template_id; its author is the creator);
--   kind 'user'            the free posts that existed before; they stay readable.
-- One automatic post per challenge. user_forum_seen holds when each player last opened the Foro: official and
-- automatic posts newer than that (and not their own) light the red "!" on the sidebar.
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS kind varchar NOT NULL DEFAULT 'user' CHECK (kind IN ('user','official','auto_challenge'));
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS category varchar CHECK (category IS NULL OR category IN ('news','fix','event','reward','update'));
ALTER TABLE community_posts ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES lab_templates(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS community_posts_auto_template_idx ON community_posts (template_id) WHERE kind = 'auto_challenge';
CREATE INDEX IF NOT EXISTS community_posts_kind_created_idx ON community_posts (kind, created_at);
CREATE TABLE IF NOT EXISTS user_forum_seen (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  seen_at timestamp NOT NULL DEFAULT now()
);

-- Reward catalog and server-side chest draw.
-- cosmetic_catalog: every wearable a chest can give, by category (avatar, banner, badge, nickname). The code
-- is the source of truth (cosmetics.SeedItems): cosmetics.SeedCatalog writes it idempotently at startup and
-- switches off what is no longer in the code. It never turns is_active back on; there is no admin screen for
-- it yet, so an item is switched off with SQL. "Retos extra" are not here: the draw takes them from the labs.
--   asset:     public path of the artwork ('' for apodos).
--   meta:      {"label":"BUHO"} for an apodo; {"label":"CREADOR","sublabel":".."} for the Creador badge.
--   droppable: false for what a chest never gives (the Pantera apodo, the Creador badge).
CREATE TABLE IF NOT EXISTS cosmetic_catalog (
  slug varchar(60) PRIMARY KEY,
  category varchar(20) NOT NULL CHECK (category IN ('avatar','banner','badge','nickname')),
  name varchar(80) NOT NULL,
  rarity varchar(10) NOT NULL DEFAULT 'common' CHECK (rarity IN ('common','rare','epic','legendary')),
  asset varchar(200) NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  droppable boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cosmetic_catalog_category_idx ON cosmetic_catalog (category);
-- What an opened chest gave (kept for the audit trail): the category and the item id (a catalog slug, or
-- the id of the unlocked lab for an extra challenge).
ALTER TABLE user_chests ADD COLUMN IF NOT EXISTS reward_category varchar(20);
ALTER TABLE user_chests ADD COLUMN IF NOT EXISTS reward_id varchar(60);
