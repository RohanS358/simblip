-- 005 · indexes for the hottest gateway reads (measured, not guessed).
--
-- Every non-operator GET through /api/pg is AND-ed with
-- `institution_id = <caller's tenant>` (app/api/pg/[table]/route.ts buildWhere),
-- and the classroom polls these tables on a timer. None of them had an index
-- leading with institution_id, so every poll was a sequential scan of the
-- whole table across ALL tenants. Sign-in matches `lower(email)`, which the
-- plain unique index on `email` cannot answer, so every login scanned
-- profiles too. The session-file sweep filters on created_at.
--
-- Additive and idempotent. On a large live database run each statement on its
-- own with CREATE INDEX CONCURRENTLY.

create index if not exists simblip_rooms_institution_idx         on simblip_rooms (institution_id);
create index if not exists simblip_boards_institution_idx        on simblip_boards (institution_id);
create index if not exists simblip_board_sessions_inst_idx       on simblip_board_sessions (institution_id);
create index if not exists simblip_shares_institution_idx        on simblip_shares (institution_id);
create index if not exists simblip_assignments_institution_idx   on simblip_assignments (institution_id);
create index if not exists simblip_submissions_institution_idx   on simblip_submissions (institution_id);
create index if not exists simblip_announcements_institution_idx on simblip_announcements (institution_id);
create index if not exists simblip_profiles_email_lower_idx      on simblip_profiles (lower(email));
create index if not exists simblip_session_files_created_idx     on simblip_session_files (created_at);
