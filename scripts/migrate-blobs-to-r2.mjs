// Moves stored file bytes from Postgres (simblip_file_blobs.data) to R2.
// Run once, after migration 006 and with the R2_* variables set:
//
//   DATABASE_URL=… R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=… \
//     node --experimental-strip-types --import ./scripts/test/register.mjs scripts/migrate-blobs-to-r2.mjs [--dry-run]
//
// Safe to stop and re-run: each row is uploaded first, then switched over in
// one UPDATE that only matches while its bytes are still the ones uploaded,
// so a file replaced mid-run is simply picked up on the next pass. Readers
// never see a gap: until the UPDATE lands, the row is still served from
// Postgres. Run VACUUM FULL simblip_file_blobs afterwards to hand the freed
// space back to the disk (it takes an exclusive lock; pick a quiet moment).

import pg from 'pg'

const { fileKey, putObject, r2Configured } = await import('../lib/server/r2.ts')
if (!process.env.DATABASE_URL || !r2Configured) {
  console.error('Set DATABASE_URL and R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET.')
  process.exit(1)
}
const dry = process.argv.includes('--dry-run')
const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 2,
  ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
})

let moved = 0
let bytes = 0
for (;;) {
  // Small batches: rows can be tens of MB each.
  const { rows } = await db.query(
    `select b.id, b.data, m.owner_id, m.mime, md5(b.data) as sum
       from simblip_file_blobs b join simblip_file_manifest m on m.id = b.id
      where b.data is not null and b.r2_key is null
      order by b.id limit 10`
  )
  if (rows.length === 0) break
  for (const r of rows) {
    const key = fileKey(r.owner_id, r.id)
    if (dry) {
      console.log(`would move ${r.id} (${r.data.length} bytes) → ${key}`)
      continue
    }
    await putObject(key, r.data, r.mime || 'application/octet-stream')
    const res = await db.query(
      `update simblip_file_blobs set r2_key = $2, data = null
        where id = $1 and data is not null and md5(data) = $3`,
      [r.id, key, r.sum]
    )
    if (res.rowCount === 1) {
      moved++
      bytes += r.data.length
    }
  }
  if (dry) break
  console.log(`moved ${moved} files, ${(bytes / 1048576).toFixed(1)} MB`)
}
console.log(dry ? 'dry run done' : `done: ${moved} files, ${(bytes / 1048576).toFixed(1)} MB now in R2`)
await db.end()
