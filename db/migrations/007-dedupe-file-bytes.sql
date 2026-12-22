-- 007 · identical files are stored once.
--
-- When 40 students keep the same lecture PDF, simblip_file_blobs held 40
-- copies of its bytes. Bytes now live once per SHA-256 in
-- simblip_file_content; each account's blob row points at it (content_sha)
-- and keeps its own size_bytes, so every account is still charged the full
-- size against its 150 MB quota — dedupe saves disk, not anyone's quota.
--
-- Existing rows keep serving from `data` until
-- scripts/dedupe-file-blobs.mjs moves them over. Self-contained: works whether
-- or not 006 (R2) was run.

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
