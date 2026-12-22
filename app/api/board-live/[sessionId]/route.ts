import { experimental_upgradeWebSocket } from '@vercel/functions'
import type { WebSocket, WebSocketData } from '@vercel/functions'
import { verifyToken } from '@/lib/server/auth'
import { q } from '@/lib/server/pg'
import { authorizeBoardSession } from '@/lib/server/board-session-auth'
import { registerSocket, publish, ensureBoardLiveListener, type LocalSocket } from '@/lib/server/board-live-bus'
import type { BoardLiveClientMsg, BoardLiveRole, BoardLiveServerMsg } from '@/lib/data/board-live-types'

// Realtime push for a single board session: teacher, board and students all
// read/write the same simblip_board_sessions row live. See
// docs — this replaces the 4s/1.1s polls in app/board/page.tsx with a push
// channel, degrading back to those polls automatically when disconnected.
//
// Browsers can't set custom headers on a WS handshake, so auth travels as
// ?token=<access_token> instead — verified with the same verifyToken() the
// REST gateway uses. No change to token format.

type Params = { params: Promise<{ sessionId: string }> }

export async function GET(req: Request, { params }: Params) {
  const { sessionId } = await params
  const url = new URL(req.url)
  const token = url.searchParams.get('token')
  const claims = token ? verifyToken(token, 'access') : null
  if (!claims) return new Response('Unauthorized', { status: 401 })

  const wantDesktop = url.searchParams.get('role') === 'desktop'
  const auth = await authorizeBoardSession(sessionId, claims, wantDesktop ? 'desktop' : undefined)
  if (!auth) return new Response('Forbidden', { status: 403 })
  if (auth.session.status !== 'live') return new Response('Session is not live', { status: 409 })

  await ensureBoardLiveListener()

  return experimental_upgradeWebSocket((ws: WebSocket) => {
    const local: LocalSocket = { sessionId, send: (data) => ws.send(data) }
    const unregister = registerSocket(local)

    ws.on('message', (data: WebSocketData) => {
      // (A per-message timing log used to sit here: cursor and drag messages
      // arrive many times a second, so it was a log line per frame.)
      void handleMessage(sessionId, auth.as, local, data)
        .catch((err) => {
          console.error('board-live message error', err)
        })
    })
    const bye = () => {
      unregister()
      void flushPatches(sessionId)
    }
    ws.on('close', bye)
    ws.on('error', bye)
  })
}

// ── Coalesced persistence for object patches ───────────────────────────────
// Peers get every patch instantly over the bus; the DATABASE copy only has to
// be right for late joiners and reloads. A drag emits a patch per frame, and
// each one was its own UPDATE rewriting the session's whole `edited` jsonb.
// Patches now collect per session and land as ONE update every FLUSH_MS, last
// write per object winning — the same end state, a fraction of the writes.
// ponytail: per-instance buffer; a crash loses at most FLUSH_MS of persisted
// drag (peers already have it), fine for a live board.
const FLUSH_MS = 300
const pending = new Map<string, Map<string, unknown>>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

function queuePatch(sessionId: string, objectId: string, obj: unknown): void {
  let m = pending.get(sessionId)
  if (!m) pending.set(sessionId, (m = new Map()))
  m.set(objectId, obj)
  if (!timers.has(sessionId)) timers.set(sessionId, setTimeout(() => void flushPatches(sessionId), FLUSH_MS))
}

async function flushPatches(sessionId: string): Promise<void> {
  const t = timers.get(sessionId)
  if (t) clearTimeout(t)
  timers.delete(sessionId)
  const m = pending.get(sessionId)
  pending.delete(sessionId)
  if (!m || m.size === 0) return
  const removed: string[] = []
  const set: Record<string, unknown> = {}
  for (const [id, obj] of m) {
    if (obj === null) removed.push(id)
    else set[id] = obj
  }
  await q(
    `update simblip_board_sessions s
        set edited = jsonb_set(x.b, '{objects}', (coalesce(x.b->'objects', '{}'::jsonb) - $2::text[]) || $3::jsonb, true)
       from (select id, coalesce(edited, snapshot, '{"objects":{},"variables":[]}'::jsonb) as b
               from simblip_board_sessions where id = $1) x
      where s.id = x.id and s.status = 'live'`,
    [sessionId, removed, JSON.stringify(set)]
  ).catch((err) => console.error('board-live obj-patch persist error', err))
}

const MAX_WS_MESSAGE_BYTES = 5 * 1024 * 1024
const rawSize = (data: WebSocketData): number =>
  typeof data === 'string' ? Buffer.byteLength(data) : (data as { byteLength: number }).byteLength

async function handleMessage(
  sessionId: string,
  role: BoardLiveRole,
  socket: LocalSocket,
  data: WebSocketData
): Promise<void> {
  // A single message can carry a whole page bundle, but nothing legitimate is
  // this large, and it is parsed, persisted and fanned out to every socket.
  if (rawSize(data) > MAX_WS_MESSAGE_BYTES) return
  let msg: BoardLiveClientMsg
  try {
    msg = JSON.parse(data.toString()) as BoardLiveClientMsg
  } catch {
    return
  }

  // SECURITY: any connected role used to be able to rewrite the presented
  // board — a student following along could delete or replace objects for the
  // whole class. Only the presenter's screens edit; followers are read-only.
  const canEdit = role === 'teacher' || role === 'desktop' || role === 'board'
  if ((msg.type === 'obj-patch' || msg.type === 'bundle') && !canEdit) return

  if (msg.type === 'obj-patch') {
    if (typeof msg.objectId !== 'string' || msg.objectId.length === 0 || msg.objectId.length > 128) return
    // Any of teacher/board/student may edit board-kind canvas objects —
    // this is the whole point of the feature.
    //
    // Broadcast first, persist after: live latency must not depend on
    // Postgres round-trip time. The DB write still happens, just off the
    // critical path — a lost write on crash is an acceptable tradeoff for
    // an ephemeral live session (snapshot/edited is periodically resynced
    // anyway on reconnect).
    const evt: BoardLiveServerMsg = { type: 'obj-patch', objectId: msg.objectId, obj: msg.obj, origin: role }
    await publish(sessionId, evt, socket)
    queuePatch(sessionId, msg.objectId, msg.obj ?? null)
    return
  }

  if (msg.type === 'remote') {
    // 'desktop' is the presenting teacher's own screen (same identity check
    // as 'teacher' in authorizeBoardSession) — board/student sending
    // themselves a command is meaningless, desktop driving the board is not.
    if (role !== 'teacher' && role !== 'desktop') return
    const seq = Date.now()
    const cmd = { ...msg.cmd, seq }
    const evt: BoardLiveServerMsg = { type: 'remote', cmd }
    await publish(sessionId, evt, socket)
    q(
      `update simblip_board_sessions set remote = $2::jsonb where id = $1 and status = 'live'`,
      [sessionId, JSON.stringify(cmd)]
    ).catch((err) => console.error('board-live remote persist error', err))
    return
  }

  if (msg.type === 'bundle') {
    // A bundle is the whole board: patches queued before it are superseded.
    pending.delete(sessionId)
    const evt: BoardLiveServerMsg = { type: 'bundle', bundle: msg.bundle, origin: role }
    await publish(sessionId, evt, socket)
    q(
      `update simblip_board_sessions set edited = $2::jsonb where id = $1 and status = 'live'`,
      [sessionId, JSON.stringify(msg.bundle)]
    ).catch((err) => console.error('board-live bundle persist error', err))
    return
  }

  if (msg.type === 'cursor') {
    // Only desktop and board drive a pointer worth showing (students never
    // send this). Never touches Postgres — pure ephemeral fan-out, same
    // path obj-patch uses minus the DB write.
    if (role !== 'desktop' && role !== 'board') return
    const evt: BoardLiveServerMsg = { type: 'cursor', x: msg.x, y: msg.y, pageId: msg.pageId, origin: role }
    await publish(sessionId, evt, socket)
    return
  }

  if (msg.type === 'viewport') {
    // Desktop drives, board follows — one-way, board never sends this.
    if (role !== 'desktop') return
    const evt: BoardLiveServerMsg = { type: 'viewport', x: msg.x, y: msg.y, zoom: msg.zoom, origin: role }
    await publish(sessionId, evt, socket)
  }
}
