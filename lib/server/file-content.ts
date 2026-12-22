// Deduplicated file bytes (migration 007): one simblip_file_content row per
// SHA-256, pointed at by every account's simblip_file_blobs row that holds
// those bytes. Each blob row keeps its own size_bytes, so quotas are
// unchanged; only the disk copy is shared.
//
// The server only ever links a blob row to content after receiving and
// hashing the full upload, so knowing a hash is never enough to obtain a
// file, and no response says whether a copy already existed.

import { q } from './pg'

let ready = false
let checkedAt = 0

/** Whether migration 007 has run. Code deploys before migrations, so until
 *  it has, every path keeps the old per-row `data` layout. A "yes" is cached
 *  for good; a "no" is rechecked every minute so the switch happens on its own. */
export async function dedupeReady(): Promise<boolean> {
  if (ready || Date.now() - checkedAt < 60_000) return ready
  checkedAt = Date.now()
  const rows = await q(
    `select 1 from information_schema.columns
      where table_name = 'simblip_file_blobs' and column_name = 'content_sha'`
  ).catch(() => [])
  ready = rows.length > 0
  return ready
}

/**
 * Drop content nobody points at any more. Best-effort and never throws: a
 * content row that a concurrent upload has just linked fails the foreign-key
 * check and is simply kept, and an orphan that slips past is caught by the
 * next sweep. With no hashes, sweeps the whole table (deleted accounts
 * cascade their blob rows away without passing through here).
 */
export async function sweepContent(shas?: (string | null | undefined)[]): Promise<void> {
  const list = shas?.filter((s): s is string => !!s)
  if (shas && list!.length === 0) return
  await q(
    `delete from simblip_file_content c
      where ${list ? 'c.sha256 = any($1::text[]) and ' : ''}not exists
            (select 1 from simblip_file_blobs b where b.content_sha = c.sha256)`,
    list ? [list] : []
  ).catch((err) => {
    if ((err as { code?: string }).code !== '23503') console.error('[file-content] sweep failed:', err)
  })
}
