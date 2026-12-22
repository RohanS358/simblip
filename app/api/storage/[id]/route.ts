import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { pgConfigured, q, tx } from '@/lib/server/pg'
import { bearerClaims } from '@/lib/server/auth'
import { cacheInvalidate, redisConfigured } from '@/lib/server/redis'
import { QuotaExceededError, assertFits, lockOwner } from '@/lib/server/quota'
import { PROJECT_QUOTA_BYTES } from '@/lib/storage/quota'
import { deleteObjects, fileKey, presign, putObject, r2Configured } from '@/lib/server/r2'
import { dedupeReady, sweepContent } from '@/lib/server/file-content'

// Durable file storage — bytes live in R2 when it is configured (lib/server/r2.ts),
// otherwise in Postgres (simblip_file_blobs). Either way scoped
// to the caller's own manifest row, counted against the account's 150 MB
// project quota (lib/server/quota.ts). A file only gets here when the user
// opted it into cloud sync; everything else stays in the device's OPFS.
// PUT/GET/DELETE proxy bytes through this function directly (Vercel
// Functions accept up to 100 MB request bodies).

type Params = { params: Promise<{ id: string }> }

const ID_RE = /^[A-Za-z0-9_-]{1,100}$/

// Types a browser would EXECUTE if served inline from our origin. They are
// stored as-is but only ever handed back as a download.
const ACTIVE_TYPES = /^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|text\/javascript|application\/javascript)/i

export async function GET(req: Request, { params }: Params) {
  if (!pgConfigured) return NextResponse.json({ error: 'DATABASE_URL not configured' }, { status: 500 })
  const claims = bearerClaims(req)
  if (!claims) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  if (!ID_RE.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // A client that already holds these bytes asks with If-None-Match: answer
  // from the manifest alone and never pull the blob (up to 50 MB of bytea) out
  // of Postgres just to throw it away.
  const inm = req.headers.get('if-none-match')
  if (inm) {
    const [m] = await q<{ sha256: string }>(
      'select sha256 from simblip_file_manifest where id = $1 and owner_id = $2',
      [id, claims.sub]
    )
    if (m?.sha256 && inm === `"${m.sha256}"`) {
      return new NextResponse(null, { status: 304, headers: { ETag: inm, 'Cache-Control': 'private, no-cache' } })
    }
  }
  // r2_key is only read once R2 is configured (migration 006 must run first).
  // Shared bytes (migration 007) are read through content_sha; rows from
  // before the move still carry their own `data`.
  const shared = await dedupeReady()
  const rows = await q<{ data: Buffer | null; mime: string; name: string; sha256: string; r2_key?: string | null }>(
    `select ${shared ? 'coalesce(b.data, c.data) as data' : 'b.data'}, m.mime, m.name, m.sha256${r2Configured ? ', b.r2_key' : ''}
       from simblip_file_blobs b join simblip_file_manifest m on m.id = b.id
       ${shared ? 'left join simblip_file_content c on c.sha256 = b.content_sha' : ''}
      where b.id = $1 and m.owner_id = $2`,
    [id, claims.sub]
  )
  if (!rows[0]) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { mime, name, sha256 } = rows[0]
  const active = ACTIVE_TYPES.test(mime)
  const disposition = `${active ? 'attachment' : 'inline'}; filename="${encodeURIComponent(name)}"`
  // Bytes in R2: hand out a 5-minute signed link instead of streaming them
  // through this function. The disposition/type are signed into the link, so
  // an active type still only ever downloads. lib/storage/manager.ts asks for
  // the link as JSON (X-Want-Url) and fetches it without our Authorization
  // header — R2 refuses a request carrying two kinds of auth. Anything else
  // gets a plain redirect.
  if (rows[0].r2_key) {
    const link = presign('GET', rows[0].r2_key, 300, {
      'response-content-type': active ? 'application/octet-stream' : mime || 'application/octet-stream',
      'response-content-disposition': disposition,
    })
    const h = { 'Cache-Control': 'private, no-store', ...(sha256 ? { ETag: `"${sha256}"` } : {}) }
    if (req.headers.get('x-want-url')) return NextResponse.json({ url: link }, { headers: { ...h, 'X-Storage-Url': '1' } })
    return NextResponse.redirect(link, { status: 302, headers: h })
  }
  if (!rows[0].data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return new NextResponse(new Uint8Array(rows[0].data), {
    headers: {
      'Content-Type': active ? 'application/octet-stream' : mime || 'application/octet-stream',
      'Content-Disposition': disposition,
      // Never sniff a stored upload into something executable, and if it is
      // ever opened directly, give it no scripts and no origin.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      // Content-addressed by sha256, so the browser may keep a copy and
      // revalidate it (304 above) instead of downloading it again every time.
      'Cache-Control': 'private, no-cache',
      ...(sha256 ? { ETag: `"${sha256}"` } : {}),
    },
  })
}

/** Upload/overwrite a file's bytes. Metadata (name/mime/sha256) travels as
 *  query params since the body is the raw file. Size and hash are measured
 *  here from the bytes actually received; the client's sha256 is only used to
 *  detect a corrupted or truncated upload. */
export async function PUT(req: Request, { params }: Params) {
  if (!pgConfigured) return NextResponse.json({ error: 'DATABASE_URL not configured' }, { status: 500 })
  const claims = bearerClaims(req)
  if (!claims) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!claims.inst) return NextResponse.json({ error: 'No institution' }, { status: 400 })
  const { id } = await params
  if (!ID_RE.test(id)) return NextResponse.json({ error: 'Bad file id' }, { status: 400 })
  const url = new URL(req.url)
  const name = (url.searchParams.get('name') ?? id).slice(0, 255)
  const mime = (url.searchParams.get('mime') ?? 'application/octet-stream').slice(0, 127)
  const claimedSha = url.searchParams.get('sha256') ?? ''

  // Refuse obviously-too-large bodies before buffering them.
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > PROJECT_QUOTA_BYTES) {
    return NextResponse.json(new QuotaExceededError(0, declared).body(), { status: 413 })
  }
  const buf = Buffer.from(await req.arrayBuffer())
  const sha256 = createHash('sha256').update(buf).digest('hex')
  if (claimedSha && claimedSha !== sha256) {
    return NextResponse.json({ error: 'integrity_mismatch', expected: claimedSha, got: sha256 }, { status: 422 })
  }

  try {
    const shared = !r2Configured && (await dedupeReady())
    let replacedSha: string | null = null
    const out = await tx(async (query) => {
      await lockOwner(query, claims.sub)
      const [existing] = await query<{ owner_id: string; sha256: string; size_bytes: string | null; content_sha?: string | null }>(
        `select m.owner_id, m.sha256, b.size_bytes${shared ? ', b.content_sha' : ''}
           from simblip_file_manifest m left join simblip_file_blobs b on b.id = m.id
          where m.id = $1 for update of m`,
        [id]
      )
      // Someone else's file id: never overwrite their bytes. (This route used
      // to skip only the manifest update and still replace the blob.)
      if (existing && existing.owner_id !== claims.sub) return { forbidden: true as const }
      // Same bytes already stored: a retried or duplicate upload costs nothing.
      if (existing && existing.sha256 === sha256 && existing.size_bytes !== null) {
        return { ok: true, size: buf.byteLength, deduped: true }
      }
      await assertFits(query, claims.sub, buf.byteLength - Number(existing?.size_bytes ?? 0))
      await query(
        `insert into simblip_file_manifest (id, owner_id, institution_id, name, mime, size, sha256, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, now())
         on conflict (id) do update set
           name = excluded.name, mime = excluded.mime, size = excluded.size,
           sha256 = excluded.sha256, updated_at = now()
         where simblip_file_manifest.owner_id = $2`,
        [id, claims.sub, claims.inst, name, mime, buf.byteLength, sha256]
      )
      if (r2Configured) {
        // Inside the transaction, after the quota check: a failed upload rolls
        // the manifest back with it. The key is owner-prefixed, so a known id
        // can never reach another account's object.
        // ponytail: an R2 write followed by a failed COMMIT leaves an orphan
        // object; sweep files/<owner>/ against the manifest if that ever matters.
        const key = fileKey(claims.sub, id)
        await putObject(key, buf, mime)
        await query(
          `insert into simblip_file_blobs (id, data, r2_key, size_bytes) values ($1, null, $2, $3)
           on conflict (id) do update set data = null, r2_key = excluded.r2_key, size_bytes = excluded.size_bytes`,
          [id, key, buf.byteLength]
        )
      } else if (shared) {
        // One copy of these bytes for everyone who has them: only the first
        // uploader's bytes are written; later ones just point at them.
        const [have] = await query('select 1 from simblip_file_content where sha256 = $1', [sha256])
        if (!have) {
          await query(
            `insert into simblip_file_content (sha256, data, size_bytes) values ($1, $2, $3)
             on conflict (sha256) do nothing`,
            [sha256, buf, buf.byteLength]
          )
        }
        await query(
          `insert into simblip_file_blobs (id, data, content_sha, size_bytes) values ($1, null, $2, $3)
           on conflict (id) do update set data = null, content_sha = excluded.content_sha, size_bytes = excluded.size_bytes`,
          [id, sha256, buf.byteLength]
        )
        if (existing?.content_sha && existing.content_sha !== sha256) replacedSha = existing.content_sha
      } else {
        await query(
          `insert into simblip_file_blobs (id, data, size_bytes) values ($1, $2, $3)
           on conflict (id) do update set data = excluded.data, size_bytes = excluded.size_bytes`,
          [id, buf, buf.byteLength]
        )
      }
      return { ok: true, size: buf.byteLength, deduped: false }
    })
    if ('forbidden' in out) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    // After commit: the bytes this file used to point at may now be unshared.
    // Now and then, also sweep content left by deleted accounts.
    if (shared) await sweepContent(Math.random() < 0.05 ? undefined : [replacedSha])
    if (redisConfigured) await cacheInvalidate('file_manifest', claims.sub, claims.inst).catch(() => {})
    return NextResponse.json({ ...out, sha256 })
  } catch (err) {
    if (err instanceof QuotaExceededError) return NextResponse.json(err.body(), { status: 413 })
    throw err
  }
}

/** Remove the CLOUD copy (manifest row + bytes). The device's local copy is
 *  not affected — that lives in OPFS and is the client's business. */
export async function DELETE(req: Request, { params }: Params) {
  if (!pgConfigured) return NextResponse.json({ error: 'DATABASE_URL not configured' }, { status: 500 })
  const claims = bearerClaims(req)
  if (!claims) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const shared = await dedupeReady()
  const gone = await q<{ content_sha: string | null }>(
    shared
      ? `select b.content_sha from simblip_file_blobs b join simblip_file_manifest m on m.id = b.id
          where m.id = $1 and m.owner_id = $2`
      : 'select null as content_sha where false',
    shared ? [id, claims.sub] : []
  )
  await q('delete from simblip_file_manifest where id = $1 and owner_id = $2', [id, claims.sub])
  if (shared) await sweepContent(gone.map((g) => g.content_sha))
  if (r2Configured) await deleteObjects([fileKey(claims.sub, id)])
  if (redisConfigured) await cacheInvalidate('file_manifest', claims.sub, claims.inst).catch(() => {})
  return NextResponse.json({ ok: true }) // idempotent — cascades to simblip_file_blobs
}
