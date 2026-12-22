// Cloudflare R2 (S3-compatible) object storage for file bytes, so they stop
// living as bytea in Postgres. No SDK: every call is a presigned URL (AWS
// Signature V4, query-string form) fetched with plain fetch(). The same
// presign() hands browsers short-lived GET links, so downloads go straight
// to R2 instead of streaming through a function and the database.
//
// Configured by R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and
// R2_BUCKET. R2_ENDPOINT overrides the endpoint (any S3-compatible store,
// e.g. a local MinIO for testing). Unset: everything stays in Postgres.

import { createHash, createHmac } from 'node:crypto'

export const r2Configured = Boolean(
  process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET &&
    (process.env.R2_ACCOUNT_ID || process.env.R2_ENDPOINT)
)

export interface SignParams {
  method: string
  /** host[:port], exactly as sent */
  host: string
  /** absolute path, each key segment already URI-encoded */
  path: string
  region: string
  accessKeyId: string
  secretAccessKey: string
  expiresSeconds: number
  date: Date
  /** Extra signed query parameters (e.g. response-content-disposition). */
  extra?: Record<string, string>
}

const enc = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest()
const sha256hex = (data: string) => createHash('sha256').update(data).digest('hex')

/** The SigV4 query string for a presigned request (UNSIGNED-PAYLOAD, host the
 *  only signed header). Pure, so it is checked against AWS's published
 *  example in r2.test.mjs. */
export function presignQuery(p: SignParams): string {
  const amzDate = p.date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const scope = `${day}/${p.region}/s3/aws4_request`
  const query: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${p.accessKeyId}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(p.expiresSeconds)],
    ['X-Amz-SignedHeaders', 'host'],
    ...Object.entries(p.extra ?? {}),
  ]
  const canonicalQuery = query
    .map(([k, v]) => `${enc(k)}=${enc(v)}`)
    .sort()
    .join('&')
  const canonicalRequest = [p.method, p.path, canonicalQuery, `host:${p.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n')
  const kDate = hmac(`AWS4${p.secretAccessKey}`, day)
  const kSigning = hmac(hmac(hmac(kDate, p.region), 's3'), 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(toSign).digest('hex')
  return `${canonicalQuery}&X-Amz-Signature=${signature}`
}

function endpoint(): URL {
  return new URL(process.env.R2_ENDPOINT || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`)
}

/** A presigned URL for one object (path-style: /<bucket>/<key>). */
export function presign(
  method: 'GET' | 'PUT' | 'DELETE',
  key: string,
  expiresSeconds = 300,
  extra?: Record<string, string>
): string {
  const base = endpoint()
  const path = `/${enc(process.env.R2_BUCKET!)}/${key.split('/').map(enc).join('/')}`
  const q = presignQuery({
    method,
    host: base.host,
    path,
    region: process.env.R2_REGION || 'auto',
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    expiresSeconds,
    date: new Date(),
    extra,
  })
  return `${base.origin}${path}?${q}`
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const res = await fetch(presign('PUT', key), {
    method: 'PUT',
    body: new Uint8Array(body),
    headers: { 'Content-Type': contentType },
  })
  if (!res.ok) throw new Error(`R2 PUT ${res.status}: ${(await res.text()).slice(0, 200)}`)
}

/** Best-effort: a missing object is already the goal state. */
export async function deleteObjects(keys: string[]): Promise<void> {
  await Promise.all(
    keys.filter(Boolean).map((k) =>
      fetch(presign('DELETE', k), { method: 'DELETE' })
        .then((r) => {
          if (!r.ok && r.status !== 404) console.error(`[r2] DELETE ${k} → ${r.status}`)
        })
        .catch((err) => console.error(`[r2] DELETE ${k} failed:`, err))
    )
  )
}

/** Object key for an account's durable file. Owner-prefixed so one account's
 *  objects can be listed or wiped together. */
export const fileKey = (ownerId: string, fileId: string) => `files/${ownerId}/${fileId}`
