-- Only safe once every row has its bytes back in `data`
-- (no row with data is null).
alter table simblip_file_blobs drop constraint if exists simblip_file_blobs_has_bytes;
alter table simblip_file_blobs alter column data set not null;
alter table simblip_file_blobs drop column if exists r2_key;
