-- 006 · file bytes can live in Cloudflare R2 (lib/server/r2.ts).
--
-- A blob row now holds EITHER its bytes (`data`, the original layout) OR the
-- R2 object key that holds them (`r2_key`). size_bytes keeps counting toward
-- the 150 MB quota either way. Existing rows are untouched and keep being
-- served from Postgres; scripts/migrate-blobs-to-r2.mjs moves them over.
--
-- Run this BEFORE setting the R2_* environment variables: the storage route
-- only reads r2_key once R2 is configured.

alter table simblip_file_blobs add column if not exists r2_key text;
alter table simblip_file_blobs alter column data drop not null;
do $$ begin
  alter table simblip_file_blobs
    add constraint simblip_file_blobs_has_bytes check (data is not null or r2_key is not null);
exception when duplicate_object then null; end $$;
