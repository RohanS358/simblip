import { NextResponse } from 'next/server'
import { q, pgConfigured } from '@/lib/server/pg'
import { randomUUID } from 'node:crypto'
import { signToken, verifyPassword, verifyToken } from '@/lib/server/auth'

// Token endpoint (replaces GoTrue). Grants:
//   { grant: 'password', email, password }
//   { grant: 'refresh', refresh_token }
//   { grant: 'demo' }  — a throwaway student account in the demo institution
// Response matches the shape the auth store adopted from GoTrue:
//   { access_token, refresh_token, expires_in, user: { id } }

const ACCESS_TTL = 3600 // 1 h
const REFRESH_TTL = 60 * 60 * 24 * 30 // 30 d

// ── Rate limiting ───────────────────────────────────────────────────────────
// Password grants were unlimited, which is both a brute-force hole and a
// cheap CPU-exhaustion DoS: every attempt runs scrypt (deliberately
// expensive) on OUR server, so an attacker spends nothing and we spend a
// core. Counters are per-instance and in-memory — imperfect across a
// horizontally-scaled deployment, but it turns "unlimited" into "a few per
// minute per instance", which is the difference that matters. Redis-backed
// counting is the upgrade if this ever needs to be exact.
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 10

const attempts = new Map<string, { count: number; resetAt: number }>()

function rateLimited(key: string): boolean {
  const now = Date.now()
  const rec = attempts.get(key)
  if (!rec || now > rec.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS })
    // Opportunistic sweep so the map can't grow without bound; cheap because
    // it only runs on a fresh window, not on every request.
    if (attempts.size > 5000) {
      for (const [k, v] of attempts) if (now > v.resetAt) attempts.delete(k)
    }
    return false
  }
  rec.count++
  return rec.count > MAX_ATTEMPTS
}

// Per-IP ceiling across ALL emails, counting FAILURES only. The ip+email key
// alone let one address spray a different email per attempt, every one costing
// a scrypt hash. Successful sign-ins are not counted: a whole classroom logs in
// from one school IP at the start of a lesson.
const IP_MAX_FAILURES = 100
const ipFailures = new Map<string, { count: number; resetAt: number }>()
const ipBlocked = (ip: string): boolean => {
  const rec = ipFailures.get(ip)
  return !!rec && Date.now() <= rec.resetAt && rec.count >= IP_MAX_FAILURES
}
function noteIpFailure(ip: string): void {
  const now = Date.now()
  const rec = ipFailures.get(ip)
  if (!rec || now > rec.resetAt) {
    ipFailures.set(ip, { count: 1, resetAt: now + WINDOW_MS })
    if (ipFailures.size > 5000) for (const [k, v] of ipFailures) if (now > v.resetAt) ipFailures.delete(k)
  } else rec.count++
}

// ── Demo accounts ───────────────────────────────────────────────────────────
// "Try it" for someone with no institution: each visitor gets their OWN student
// profile in the demo institution (so notebooks and sync never mix between
// visitors), with no password — it can only be reached through this grant, and
// only until it is pruned. Creation is rate-limited per IP, but far more
// loosely than password failures: a whole class tries it from one school IP.
const DEMO_SLUG = 'simblip-demo'
const DEMO_MAX_PER_HOUR = 120
const DEMO_KEEP_DAYS = 14
const demoCreates = new Map<string, { count: number; resetAt: number }>()
function demoLimited(ip: string): boolean {
  const now = Date.now()
  const rec = demoCreates.get(ip)
  if (!rec || now > rec.resetAt) {
    demoCreates.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 })
    if (demoCreates.size > 5000) for (const [k, v] of demoCreates) if (now > v.resetAt) demoCreates.delete(k)
    return false
  }
  rec.count++
  return rec.count > DEMO_MAX_PER_HOUR
}

/** Successful login clears the counter, so ordinary users are never locked. */
const clearAttempts = (key: string) => attempts.delete(key)

/** Best-effort client identity for rate limiting. */
const clientIp = (req: Request): string =>
  req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'

function clientKey(req: Request, email: string): string {
  const ip = clientIp(req)
  // Keyed on ip+email: one attacker can't lock out every account from one IP,
  // and one victim's account can't be locked out from many IPs either.
  return `${ip}:${email.toLowerCase()}`
}

interface ProfileAuthRow {
  id: string
  role: string
  institution_id: string | null
  active: boolean
  password_hash: string | null
}

const issue = (p: ProfileAuthRow) =>
  NextResponse.json({
    access_token: signToken({ sub: p.id, role: p.role, inst: p.institution_id, typ: 'access' }, ACCESS_TTL),
    refresh_token: signToken({ sub: p.id, role: p.role, inst: p.institution_id, typ: 'refresh' }, REFRESH_TTL),
    expires_in: ACCESS_TTL,
    user: { id: p.id },
  })

export async function POST(req: Request) {
  if (!pgConfigured) {
    return NextResponse.json({ msg: 'DATABASE_URL is not configured.' }, { status: 500 })
  }
  const body = (await req.json().catch(() => null)) as Record<string, string> | null
  if (!body) return NextResponse.json({ msg: 'Bad request' }, { status: 400 })

  try {
    if (body.grant === 'password') {
      const email = String(body.email ?? '').trim()
      const key = clientKey(req, email)
      if (rateLimited(key) || ipBlocked(clientIp(req))) {
        return NextResponse.json(
          { msg: 'Too many sign-in attempts. Try again in a few minutes.' },
          { status: 429, headers: { 'Retry-After': String(WINDOW_MS / 1000) } }
        )
      }

      const rows = await q<ProfileAuthRow>(
        `select id, role, institution_id, active, password_hash
           from simblip_profiles where lower(email) = lower($1)`,
        [email]
      )
      const p = rows[0]
      // SECURITY: a deactivated account used to answer 403 "This account has
      // been deactivated" while an unknown one answered 400 — which confirmed
      // to an attacker that the address exists. Wrong password, unknown
      // address and disabled account are now indistinguishable from outside.
      // The distinction is kept in the server log for support.
      // verifyPassword runs FIRST and unconditionally when a row exists, so a
      // deactivated account costs the same scrypt time as an active one —
      // short-circuiting on `active` would leak the account's existence
      // through response timing instead of through the status code.
      const passwordOk = p ? await verifyPassword(String(body.password ?? ''), p.password_hash) : false
      if (!p || !passwordOk || !p.active) {
        if (p && passwordOk && !p.active) {
          console.warn(`[auth] sign-in refused: profile ${p.id} is deactivated`)
        }
        noteIpFailure(clientIp(req))
        return NextResponse.json({ msg: 'Invalid email or password.' }, { status: 400 })
      }
      clearAttempts(key)
      return issue(p)
    }

    if (body.grant === 'demo') {
      if (demoLimited(clientIp(req))) {
        return NextResponse.json(
          { msg: 'Too many demo sessions from this network. Try again in a little while.' },
          { status: 429, headers: { 'Retry-After': '3600' } }
        )
      }
      const inst = await q<{ id: string }>(
        `select id from simblip_institutions where slug = $1 and active`,
        [DEMO_SLUG]
      )
      if (!inst[0]) {
        return NextResponse.json({ msg: 'The demo is not set up on this server.' }, { status: 404 })
      }
      // Demo accounts are disposable: drop the stale ones as new ones arrive.
      // Cascades remove their notebooks and synced pages with them.
      await q(
        `delete from simblip_profiles
          where institution_id = $1 and department = 'demo'
            and created_at < now() - make_interval(days => $2)`,
        [inst[0].id, DEMO_KEEP_DAYS]
      )
      const made = await q<ProfileAuthRow>(
        `insert into simblip_profiles (institution_id, role, full_name, email, department)
         values ($1, 'student', 'Explorer', $2, 'demo')
         returning id, role, institution_id, active, password_hash`,
        [inst[0].id, `demo-${randomUUID()}@demo.simblip.invalid`]
      )
      return issue(made[0])
    }

    if (body.grant === 'refresh') {
      const claims = verifyToken(String(body.refresh_token ?? ''), 'refresh')
      if (!claims) return NextResponse.json({ msg: 'Invalid refresh token.' }, { status: 401 })
      // Re-read the profile so role changes and deactivation take effect.
      const rows = await q<ProfileAuthRow>(
        `select id, role, institution_id, active, password_hash
           from simblip_profiles where id = $1`,
        [claims.sub]
      )
      const p = rows[0]
      if (!p || !p.active) return NextResponse.json({ msg: 'Account unavailable.' }, { status: 401 })
      return issue(p)
    }

    return NextResponse.json({ msg: 'Unknown grant.' }, { status: 400 })
  } catch (err) {
    // The driver's message can name columns, hosts or constraints.
    console.error('[auth] failed:', err)
    return NextResponse.json({ msg: 'Sign-in is unavailable right now. Try again shortly.' }, { status: 500 })
  }
}
