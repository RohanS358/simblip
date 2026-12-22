// Moves existing file bytes into the shared simblip_file_content table
// (migration 007), so identical files already uploaded by many accounts end
// up stored once. Run once, after migration 007:
//
//   DATABASE_URL=… node scripts/dedupe-file-blobs.mjs
//
// Each batch is ONE statement (insert the content, repoint the rows, clear
// their own copies), so a reader always finds the bytes one way or the
// other. Safe to stop and re-run. Afterwards run
// `VACUUM FULL simblip_file_blobs;` at a quiet moment to give the freed space
// back to the disk (it locks the table while it runs).

import pg from 'pg'

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL.')
  process.exit(1)
}
const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
})

const before = (await db.query(`select pg_total_relation_size('simblip_file_blobs') as n`)).rows[0].n
let rows = 0
for (;;) {
  // Small batches: rows can be tens of MB each.
  const res = await db.query(`
    with batch as (
      select id, data, encode(sha256(data), 'hex') as sha
        from simblip_file_blobs
       where data is not null and content_sha is null
       limit 10
         for update skip locked
    ), content as (
      insert into simblip_file_content (sha256, data, size_bytes)
      select distinct on (sha) sha, data, octet_length(data) from batch
      on conflict (sha256) do nothing
    )
    update simblip_file_blobs b
       set content_sha = batch.sha, data = null
      from batch
     where b.id = batch.id`)
  if (res.rowCount === 0) break
  rows += res.rowCount
  console.log(`moved ${rows} rows`)
}
const { rows: [s] } = await db.query(`
  select (select count(*) from simblip_file_content) as unique_files,
         (select count(*) from simblip_file_blobs where content_sha is not null) as rows_pointing,
         pg_size_pretty(pg_total_relation_size('simblip_file_content')) as content_size`)
console.log(
  `done: ${rows} rows moved; ${s.rows_pointing} files now share ${s.unique_files} stored copies (${s.content_size}).` +
    ` simblip_file_blobs was ${(before / 1048576).toFixed(1)} MB; run VACUUM FULL simblip_file_blobs to reclaim it.`
)
await db.end()
