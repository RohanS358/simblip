-- Copies shared bytes back into each row first, so nothing is lost.
update simblip_file_blobs b set data = c.data
  from simblip_file_content c where b.content_sha = c.sha256 and b.data is null;
drop index if exists simblip_file_blobs_content_idx;
alter table simblip_file_blobs drop column if exists content_sha;
drop table if exists simblip_file_content;
