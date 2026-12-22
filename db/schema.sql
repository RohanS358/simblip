-- ═══════════════════════════════════════════════════════════════════════════
-- SIMBLIP — Enterprise Multi-Tenant Education Platform schema (v3, plain
-- Postgres)
--
-- Runs on ANY hosted or self-hosted PostgreSQL 14+. No Supabase, no RLS, no
-- auth schema: authentication is the app's own /api/auth (scrypt password
-- hashes on simblip_profiles + HS256 JWTs), and tenant isolation is enforced
-- by the /api/pg gateway, which hard-scopes every request to the caller's
-- institution and (for notebooks) to the owning profile.
--
-- Setup:
--   1. createdb simblip && psql simblip -f db/schema.sql
--   2. psql simblip -f db/seed-operator.sql        (platform operator login)
--   3. .env.local:  DATABASE_URL=postgres://…  AUTH_SECRET=<long random>
--                   NEXT_PUBLIC_CLOUD=1
-- Without these the app runs in local demo mode (one seeded institution in
-- the browser) — the cloud is additive, never required for development.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Tenants ─────────────────────────────────────────────────────────────────

create table if not exists simblip_institutions (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  slug          text not null unique,
  logo_url      text,
  accent_color  text,                       -- CSS color used to brand the shell
  settings      jsonb not null default '{}'::jsonb,
  active        boolean not null default true,
  licensed_until date,
  created_at    timestamptz not null default now()
);

-- ── People ──────────────────────────────────────────────────────────────────
-- One profile per account — the profile IS the auth user (password_hash is
-- scrypt, written only by the provisioning routes; the gateway never lets it
-- cross to a client). `board` is a special role: a dedicated account for one
-- physical classroom display, never a person.

create table if not exists simblip_profiles (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  role           text not null default 'student'
                 check (role in ('super_admin', 'admin', 'teacher', 'student', 'board')),
  full_name      text not null,
  email          text not null unique,
  password_hash  text,
  avatar_url     text,
  department     text,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create index if not exists simblip_profiles_institution_idx
  on simblip_profiles (institution_id);

-- ── Rooms (physical classrooms) ─────────────────────────────────────────────

create table if not exists simblip_rooms (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  name           text not null,              -- "Room 201"
  department     text,
  created_at     timestamptz not null default now()
);

create table if not exists simblip_room_members (
  room_id    uuid not null references simblip_rooms (id) on delete cascade,
  profile_id uuid not null references simblip_profiles (id) on delete cascade,
  member_role text not null default 'student' check (member_role in ('teacher', 'student')),
  primary key (room_id, profile_id)
);

-- A student belongs to exactly ONE room (teachers are independent and may
-- appear in several).
create unique index if not exists simblip_one_room_per_student
  on simblip_room_members (profile_id) where member_role = 'student';

-- One virtual board per room. The board signs in with its own credentials
-- (a `board`-role profile) and shows a rotating pairing code as a QR.

create table if not exists simblip_boards (
  id               uuid primary key default gen_random_uuid(),
  institution_id   uuid not null references simblip_institutions (id) on delete cascade,
  room_id          uuid not null references simblip_rooms (id) on delete cascade unique,
  profile_id       uuid not null references simblip_profiles (id) on delete cascade,
  pairing_code     text not null,
  pairing_rotated_at timestamptz not null default now()
);

-- A presentation session: teacher scans the QR, picks a page, presses
-- Present. The board edits a TEMPORARY snapshot; the original notebook is
-- only touched if the teacher explicitly merges afterwards.

create table if not exists simblip_board_sessions (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  board_id       uuid not null references simblip_boards (id) on delete cascade,
  teacher_id     uuid not null references simblip_profiles (id) on delete cascade,
  page_id        text not null,              -- teacher's page the snapshot came from
  page_name      text not null,
  snapshot       jsonb not null,             -- content at present-time (frozen)
  edited         jsonb,                      -- board's live working copy
  status         text not null default 'live'
                 check (status in ('live', 'ended', 'merged', 'discarded')),
  started_at     timestamptz not null default now(),
  ended_at       timestamptz,
  remote         jsonb                       -- last remote-control command from the teacher's phone
);

create index if not exists simblip_board_sessions_board_idx
  on simblip_board_sessions (board_id, status);

-- ── Notebooks (per-user workspaces) ─────────────────────────────────────────
-- The offline-first stores sync here. One workspace row per profile; the
-- gateway pins workspace access to its owner.

create table if not exists simblip_workspaces (
  id             uuid primary key references simblip_profiles (id) on delete cascade,
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  notebooks      jsonb not null default '[]'::jsonb,
  updated_at     timestamptz not null default now()
);

create table if not exists simblip_pages (
  id             text primary key,
  workspace_id   uuid not null references simblip_workspaces (id) on delete cascade,
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  content        jsonb not null,
  viewport       jsonb,
  updated_at     timestamptz not null default now()
);

create index if not exists simblip_pages_workspace_idx
  on simblip_pages (workspace_id);

-- ── Sharing (clone-on-share, Google-Classroom-style) ────────────────────────
-- A share is a frozen copy of a page. Recipients import it into their own
-- notebook and own the copy; the sender's original is never exposed.

create table if not exists simblip_shares (
  id                uuid primary key default gen_random_uuid(),
  institution_id    uuid not null references simblip_institutions (id) on delete cascade,
  sender_id         uuid not null references simblip_profiles (id) on delete cascade,
  sender_name       text not null,
  title             text not null,
  content           jsonb not null,           -- PageDoc snapshot
  target_room_id    uuid references simblip_rooms (id) on delete cascade,
  target_profile_id uuid references simblip_profiles (id) on delete cascade,
  created_at        timestamptz not null default now(),
  check (target_room_id is not null or target_profile_id is not null)
);

create index if not exists simblip_shares_room_idx on simblip_shares (target_room_id);
create index if not exists simblip_shares_profile_idx on simblip_shares (target_profile_id);

-- ── Institution Library ─────────────────────────────────────────────────────
-- Reusable teaching assets: simulations, circuit templates, lesson pages…
-- Teachers and admins publish; students browse approved assets read-only.

create table if not exists simblip_library_assets (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  uploader_id    uuid not null references simblip_profiles (id) on delete cascade,
  uploader_name  text not null,
  title          text not null,
  description    text,
  category       text not null default 'general',
  tags           text[] not null default '{}',
  kind           text not null default 'page' check (kind in ('page', 'objects')),
  content        jsonb not null,            -- PageDoc (kind=page) or SceneObject[] (kind=objects)
  approved       boolean not null default false, -- admin gate for student visibility
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists simblip_library_institution_idx
  on simblip_library_assets (institution_id, category);

create table if not exists simblip_library_favorites (
  asset_id   uuid not null references simblip_library_assets (id) on delete cascade,
  profile_id uuid not null references simblip_profiles (id) on delete cascade,
  primary key (asset_id, profile_id)
);

-- ── Assignments ─────────────────────────────────────────────────────────────

create table if not exists simblip_assignments (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  teacher_id     uuid not null references simblip_profiles (id) on delete cascade,
  teacher_name   text not null,
  title          text not null,
  description    text,
  instructions   text,
  content        jsonb not null,            -- starter PageDoc cloned to each student
  room_ids       uuid[] not null default '{}',
  profile_ids    uuid[] not null default '{}', -- individual targets
  due_at         timestamptz,
  created_at     timestamptz not null default now()
);

create table if not exists simblip_submissions (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  assignment_id  uuid not null references simblip_assignments (id) on delete cascade,
  student_id     uuid not null references simblip_profiles (id) on delete cascade,
  student_name   text not null,
  status         text not null default 'opened'
                 check (status in ('opened', 'in_progress', 'submitted', 'late', 'reviewed')),
  content        jsonb,                      -- student's PageDoc at submission
  feedback       text,
  submitted_at   timestamptz,
  reviewed_at    timestamptz,
  updated_at     timestamptz not null default now(),
  unique (assignment_id, student_id)
);

-- ── Announcements ───────────────────────────────────────────────────────────

create table if not exists simblip_announcements (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  room_id        uuid references simblip_rooms (id) on delete cascade,
  author_id      uuid not null references simblip_profiles (id) on delete cascade,
  author_name    text not null,
  body           text not null,
  created_at     timestamptz not null default now()
);

-- ── Sketch training templates (crowd-sourced) ───────────────────────────────
-- /train examples: normalized point clouds that teach sketch recognition.
-- Deliberately GLOBAL and cross-tenant — anyone's training improves
-- recognition for every user, and no tenant data is exposed (rows are just
-- anonymous symbol shapes + a component id).

create table if not exists simblip_sketch_templates (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  component_id text not null,
  cloud        jsonb not null,              -- 32-point normalized cloud
  strokes      jsonb,                       -- normalized raw strokes
  contributor  text,
  created_at   timestamptz not null default now()
);

-- ── Presentation session files ──────────────────────────────────────────────
-- Documents attached to a presented page, served by /api/files so the board
-- and class followers can render them. Ephemeral by design: the teacher's
-- device deletes them when the presentation resolves, and every upload
-- sweeps rows older than 3 hours.

create table if not exists simblip_session_files (
  path       text primary key,              -- <sessionId>/<objectId>
  mime       text not null default 'application/octet-stream',
  data       bytea not null,
  created_at timestamptz not null default now()
);

-- ── File manifest (Vercel Blob metadata) ────────────────────────────────────
-- Durable storage moved off Postgres bytea (see simblip_session_files above,
-- and docs/deployment-cost-plan.md) to Vercel Blob. This table is the
-- server-side mirror of each device's local manifest (lib/storage/manifest.ts)
-- — "cloud stores metadata first, files second": a second device can list a
-- user's files here and pull bytes from blob_url on demand, without ever
-- routing file bytes through Postgres. NOT a sync queue and NOT a device
-- registry (phase 2+) — just enough server-side truth for cross-device file
-- discovery in sync-by-default mode.

create table if not exists simblip_file_manifest (
  id             text primary key,           -- = client manifest id (lib/storage/manifest-types.ts)
  owner_id       uuid not null references simblip_profiles (id) on delete cascade,
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  name           text not null,
  mime           text not null,
  size           bigint not null,
  sha256         text not null,
  blob_url       text,                       -- legacy Vercel Blob URL; unused since the Postgres-backed storage below replaced it
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Existing installs still have blob_url as not-null from before the move
-- off Vercel Blob; harmless no-op on a fresh database.
alter table simblip_file_manifest alter column blob_url drop not null;

create index if not exists simblip_file_manifest_owner_idx
  on simblip_file_manifest (owner_id);

-- File bytes, self-hosted. Moved off Vercel Blob after a concurrency bug
-- (fixed in lib/storage/manager.ts/device-file-sync.ts) let simultaneous
-- device-sync pushes re-upload the same file repeatedly, each creating a
-- new Blob object and blowing a single account's quota. Kept as its own
-- table — NOT in the /api/pg gateway's TABLES map and NOT in
-- CACHEABLE_TABLES — so raw file bytes never transit the generic REST
-- gateway or land in the Redis row cache; only app/api/storage/[id]/route.ts
-- touches this table, via lib/server/pg.ts's q() directly.
create table if not exists simblip_file_blobs (
  id   text primary key references simblip_file_manifest (id) on delete cascade,
  data bytea not null
);

-- Device presence — lets the cloud icon show a user's OTHER currently-open
-- browsers to sync files with (lib/sync/devices.ts). Each device upserts its
-- own row roughly every 60s while the app is open; a row older than a few
-- minutes reads as "offline" and is filtered out client-side (the /api/pg
-- gateway only supports eq./is. filters, not gt., so freshness is judged by
-- the caller, not the query). Not a sync queue — only presence.

create table if not exists simblip_devices (
  id             text primary key,           -- random id, minted once per browser (localStorage)
  owner_id       uuid not null references simblip_profiles (id) on delete cascade,
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  label          text not null,              -- "Chrome on Mac", etc — see lib/sync/devices.ts
  last_seen_at   timestamptz not null default now(),
  -- File ids another device has uploaded to Blob (via simblip_file_manifest)
  -- for THIS device to pull, set by the sender right after upload and
  -- cleared by this device once every listed file is confirmed pulled and
  -- deleted from Blob. See lib/sync/device-file-sync.ts.
  pending_pull   jsonb not null default '[]'::jsonb
);

create index if not exists simblip_devices_owner_idx
  on simblip_devices (owner_id);

-- ── Bug reports ────────────────────────────────────────────────────────────
-- User-submitted reports, read on /dev. Deliberately NOT tenant-scoped the
-- way content tables are: a bug report is about the software, and the dev
-- console needs to see every institution's. institution_id is kept for
-- context (which deployment hit it), not for isolation.

create table if not exists simblip_bug_reports (
  id             uuid primary key default gen_random_uuid(),
  reporter_id    uuid references simblip_profiles (id) on delete set null,
  institution_id uuid references simblip_institutions (id) on delete set null,
  title          text not null,
  body           text not null default '',
  -- Browser/OS/viewport + the route it was filed from: the context that
  -- otherwise dies in the reporter's head and makes a report unreproducible.
  context        jsonb not null default '{}'::jsonb,
  status         text not null default 'open',   -- open | closed
  created_at     timestamptz not null default now()
);

create index if not exists simblip_bug_reports_created_idx
  on simblip_bug_reports (created_at desc);

-- ── Course Mode ─────────────────────────────────────────────────────────────
-- Prebuilt interactive lessons (docs/course-mode.md). Three tiers:
--   dev    authors and publishes a course + its lessons
--   admin  grants a course to a room or a profile
--   user   sees what they were granted, as a semester-grouped syllabus tree
--
-- Deliberately NOT simblip_library_assets: that holds teacher-published
-- reusable assets behind an `approved` flag. A course is dev-published,
-- versioned, ORDERED, and granted rather than browsed — overloading the
-- library would conflate "an asset a teacher shared" with "a curriculum a
-- student is enrolled in".
--
-- Courses are cross-tenant (published once, granted to many institutions), so
-- there is no institution_id here — the GRANT carries the tenancy.

create table if not exists simblip_courses (
  id          text primary key,               -- 'enex-101', stable across versions
  code        text not null,                  -- 'ENEX 101'
  title       text not null,
  subject     text not null default 'general',
  semester    integer,                        -- null = not tied to one
  description text,
  -- Bumped whenever lessons change, so a client can tell its cache is stale.
  version     integer not null default 1,
  published   boolean not null default false, -- unpublished = dev-visible only
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists simblip_courses_semester_idx
  on simblip_courses (semester, code);

-- One lesson. `path` is the syllabus position that builds the tree —
-- 'DC Circuits/Ohm''s law', parent units separated by '/'. Storing the path
-- rather than a parent_id keeps a lesson movable by editing one field, and the
-- tree is derived at read time.
create table if not exists simblip_course_lessons (
  id         text primary key,                -- 'enex-101/ohms-law'
  course_id  text not null references simblip_courses (id) on delete cascade,
  path       text not null default '',        -- '' = top level
  title      text not null,
  ord        integer not null default 0,      -- sibling order within `path`
  -- The CourseDoc (lib/store/course.ts), exactly as the reader consumes it.
  doc        jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists simblip_course_lessons_course_idx
  on simblip_course_lessons (course_id, path, ord);

-- Who may open a course. Mirrors simblip_shares: exactly one target, either a
-- whole room (a class) or one profile (an individual).
create table if not exists simblip_course_grants (
  id                uuid primary key default gen_random_uuid(),
  course_id         text not null references simblip_courses (id) on delete cascade,
  institution_id    uuid not null references simblip_institutions (id) on delete cascade,
  target_room_id    uuid references simblip_rooms (id) on delete cascade,
  target_profile_id uuid references simblip_profiles (id) on delete cascade,
  granted_by        uuid not null references simblip_profiles (id) on delete cascade,
  granted_at        timestamptz not null default now(),
  check (target_room_id is not null or target_profile_id is not null)
);

create index if not exists simblip_course_grants_room_idx
  on simblip_course_grants (target_room_id);
create index if not exists simblip_course_grants_profile_idx
  on simblip_course_grants (target_profile_id);
create index if not exists simblip_course_grants_inst_idx
  on simblip_course_grants (institution_id, course_id);

-- A grant is a fact about (course, target) — granting twice is not two grants.
create unique index if not exists simblip_course_grants_room_uniq
  on simblip_course_grants (course_id, target_room_id) where target_room_id is not null;
create unique index if not exists simblip_course_grants_profile_uniq
  on simblip_course_grants (course_id, target_profile_id) where target_profile_id is not null;

-- Which INSTITUTIONS a course is licensed to. The tier above a grant: the
-- platform operator decides where a course may be used at all (/dev), and the
-- institution's own admin then decides who inside it gets it. `all_members`
-- skips that second step for a course everyone there should simply have.
create table if not exists simblip_course_allowances (
  id             uuid primary key default gen_random_uuid(),
  course_id      text not null references simblip_courses (id) on delete cascade,
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  all_members    boolean not null default false,
  allowed_by     uuid not null references simblip_profiles (id) on delete cascade,
  allowed_at     timestamptz not null default now()
);

create unique index if not exists simblip_course_allowances_uniq
  on simblip_course_allowances (course_id, institution_id);
create index if not exists simblip_course_allowances_inst_idx
  on simblip_course_allowances (institution_id);

-- ── Sync revisions + 150 MB project quota (migration 003) ─────────────────
-- See db/migrations/003-sync-storage-quota.sql for the rationale.
alter table simblip_workspaces add column if not exists rev bigint not null default 0;
alter table simblip_workspaces add column if not exists size_bytes bigint not null default 0;

alter table simblip_pages add column if not exists rev bigint not null default 0;
alter table simblip_pages add column if not exists size_bytes bigint not null default 0;

alter table simblip_file_blobs add column if not exists size_bytes bigint not null default 0;

-- Account-level small data that isn't a page: calendar events, to-dos,
-- sticky notes. One row per (owner, key); `value` is small JSON.
create table if not exists simblip_user_kv (
  owner_id       uuid not null references simblip_profiles (id) on delete cascade,
  institution_id uuid not null references simblip_institutions (id) on delete cascade,
  key            text not null check (length(key) between 1 and 100),
  value          jsonb not null,
  rev            bigint not null default 0,
  size_bytes     bigint not null default 0,
  updated_at     timestamptz not null default now(),
  primary key (owner_id, key)
);

-- Incremental pulls filter on (workspace, updated_at); dedup looks up
-- (owner, sha256).
create index if not exists simblip_pages_workspace_updated_idx
  on simblip_pages (workspace_id, updated_at);
create index if not exists simblip_file_manifest_owner_sha_idx
  on simblip_file_manifest (owner_id, sha256);

-- Backfill. octet_length(jsonb::text) matches what the server measures for
-- new writes (UTF-8 bytes of the JSON text) closely enough for accounting.
update simblip_workspaces set size_bytes = octet_length(notebooks::text) where size_bytes = 0;
update simblip_pages      set size_bytes = octet_length(content::text) + coalesce(octet_length(viewport::text), 0)
 where size_bytes = 0;
update simblip_file_blobs set size_bytes = octet_length(data) where size_bytes = 0;

-- ═══════════════════════════════════════════════════════════════════════════
-- Migrating FROM a Supabase deployment (schema v2)?
--   • RLS policies and the auth schema are gone — the /api/pg gateway
--     replaces them; just copy table data across (same shapes).
--   • simblip_profiles.id no longer references auth.users: reuse the same
--     uuids, then set password_hash per account (GoTrue bcrypt hashes are
--     not portable — reset passwords via the admin console).
--   • The `simblip-session` storage bucket becomes simblip_session_files
--     (ephemeral; safe to start empty).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 004 · policy indexes (see db/migrations/004-policy-indexes.sql) ────────
create index if not exists simblip_room_members_profile_idx
  on simblip_room_members (profile_id);

create index if not exists simblip_submissions_student_idx
  on simblip_submissions (student_id);
create index if not exists simblip_submissions_assignment_idx
  on simblip_submissions (assignment_id);

create index if not exists simblip_assignments_teacher_idx
  on simblip_assignments (teacher_id);
create index if not exists simblip_board_sessions_teacher_idx
  on simblip_board_sessions (teacher_id);
create index if not exists simblip_shares_sender_idx
  on simblip_shares (sender_id);

-- ── 005 · hot-path indexes (see db/migrations/005-hot-path-indexes.sql) ───
create index if not exists simblip_rooms_institution_idx         on simblip_rooms (institution_id);
create index if not exists simblip_boards_institution_idx        on simblip_boards (institution_id);
create index if not exists simblip_board_sessions_inst_idx       on simblip_board_sessions (institution_id);
create index if not exists simblip_shares_institution_idx        on simblip_shares (institution_id);
create index if not exists simblip_assignments_institution_idx   on simblip_assignments (institution_id);
create index if not exists simblip_submissions_institution_idx   on simblip_submissions (institution_id);
create index if not exists simblip_announcements_institution_idx on simblip_announcements (institution_id);
create index if not exists simblip_profiles_email_lower_idx      on simblip_profiles (lower(email));
create index if not exists simblip_session_files_created_idx     on simblip_session_files (created_at);

-- ── 006 · R2 file bytes (see db/migrations/006-r2-file-bytes.sql) ────────
alter table simblip_file_blobs add column if not exists r2_key text;
alter table simblip_file_blobs alter column data drop not null;
do $$ begin
  alter table simblip_file_blobs
    add constraint simblip_file_blobs_has_bytes check (data is not null or r2_key is not null);
exception when duplicate_object then null; end $$;

-- ── 007 · deduplicated file bytes (see db/migrations/007-dedupe-file-bytes.sql) ──
create table if not exists simblip_file_content (
  sha256     text primary key,
  data       bytea not null,
  size_bytes bigint not null,
  created_at timestamptz not null default now()
);

alter table simblip_file_blobs add column if not exists content_sha text
  references simblip_file_content (sha256);
alter table simblip_file_blobs add column if not exists r2_key text;
alter table simblip_file_blobs alter column data drop not null;
alter table simblip_file_blobs drop constraint if exists simblip_file_blobs_has_bytes;
alter table simblip_file_blobs
  add constraint simblip_file_blobs_has_bytes
  check (data is not null or r2_key is not null or content_sha is not null);

-- Orphan sweeps look up "does anyone still point at this content?"
create index if not exists simblip_file_blobs_content_idx on simblip_file_blobs (content_sha);
