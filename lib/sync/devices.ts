'use client'

// Device presence — powers the cloud icon's "sync with another device" list
// (components/workspace/sync-status.tsx). Backed by Redis TTL keys
// (app/api/devices/route.ts): a device is "online" purely because its key
// hasn't expired yet, no timestamp filtering needed on read. Each open tab
// re-touches its key on a timer so it expires within a couple of minutes of
// the tab closing, no explicit sign-off needed.
//
// touch() ALSO upserts a minimal simblip_devices Postgres row (id/owner/
// institution only — no last_seen_at write, Redis owns that). That row
// isn't presence, it's the anchor lib/sync/device-file-sync.ts's
// pending_pull queue lives on: a real, must-survive-until-consumed queue of
// file ids, not ephemeral state, so it stays in Postgres rather than a
// TTL'd Redis key that could expire mid-transfer.

import { create } from 'zustand'
import { getAccessToken, useAuthStore } from '@/lib/auth/store'
import * as db from '@/lib/data/db'

const DEVICE_ID_KEY = 'simblip-device-id'
const HIDDEN_BEAT_MS = 60_000
const HEARTBEAT_MS = 15_000 // 15 seconds for fast presence responsiveness
export const FRESH_WINDOW_MS = 3 * 60_000 // 3 minutes online window

export interface DeviceRow {
  id: string
  owner_id: string
  label: string
  last_seen_at: string
}

export function deviceId(): string {
  if (typeof window === 'undefined') return 'server'
  let id = localStorage.getItem(DEVICE_ID_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(DEVICE_ID_KEY, id)
  }
  return id
}

/** Best-effort "Chrome on Mac"-style label — cosmetic only, never parsed. */
function deviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser'
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

async function touch(ownerId: string, institutionId: string) {
  const instId = institutionId || 'inst-platform'
  const token = getAccessToken()
  try {
    const res = await fetch('/api/devices', {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: deviceId(),
        label: deviceLabel(),
        last_seen_at: new Date().toISOString(),
      }),
    })
    if (!res.ok) throw new Error(`Touch failed ${res.status}`)

    // Upsert-only, never overwrites an existing row's pending_pull — this
    // just makes sure the row EXISTS for device-file-sync.ts's queue to
    // live on; merge-duplicates leaves other columns alone on conflict.
    await fetch('/api/pg/simblip_devices', {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify([{ id: deviceId(), owner_id: ownerId, institution_id: instId, label: deviceLabel() }]),
    }).catch(() => {})
  } catch (err) {
    // Fallback to local table in demo / offline mode
    await db.insert<db.Row>('devices', {
      id: deviceId(),
      owner_id: ownerId,
      institution_id: instId,
      label: deviceLabel(),
      last_seen_at: new Date().toISOString(),
    }).catch(() => {})
  }
}

interface DevicesState {
  others: DeviceRow[]
  lastRefreshedAt: number | null
}

export const useDevicesStore = create<DevicesState>(() => ({ others: [], lastRefreshedAt: null }))

export async function refreshDevices(explicitOwnerId?: string) {
  const profile = useAuthStore.getState().profile
  const ownerId = explicitOwnerId ?? profile?.id
  if (!ownerId) return

  try {
    let rows: DeviceRow[] = []
    const token = getAccessToken()
    const res = await fetch(`/api/devices?owner_id=${ownerId}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (res.ok) {
      rows = (await res.json()) as DeviceRow[]
    } else {
      rows = (await db.list<db.Row>('devices', { owner_id: ownerId })) as unknown as DeviceRow[]
    }

    // Redis keys are already TTL'd (a row only exists while fresh), but the
    // local-mode fallback table has no expiry — keep the client-side cutoff
    // so that path still degrades correctly.
    const cutoff = Date.now() - FRESH_WINDOW_MS
    const self = deviceId()
    const nextOthers = rows.filter((r) => r.id !== self && Date.parse(r.last_seen_at) >= cutoff)

    // A device that just came online (wasn't in the previous `others` list)
    // missed any push that already fired while it was offline — catch it up
    // now instead of waiting for the next unrelated file change.
    const prevIds = new Set(useDevicesStore.getState().others.map((r) => r.id))
    const newlyOnline = nextOthers.filter((r) => !prevIds.has(r.id))

    useDevicesStore.setState({ others: nextOthers, lastRefreshedAt: Date.now() })

    if (newlyOnline.length > 0) {
      const { pushFilesToDevice } = await import('@/lib/sync/device-file-sync')
      newlyOnline.forEach((device) => {
        pushFilesToDevice(device).catch((err) => {
          console.warn('[devices] catch-up push failed:', err)
        })
      })
    }
  } catch (err) {
    console.warn('[devices] Presence refresh failed:', err)
  }
}

export async function performHeartbeat() {
  const profile = useAuthStore.getState().profile
  if (!profile || profile.role === 'board') return
  try {
    // Independent reads/writes: one round trip of latency per tick, not three.
    await Promise.all([
      touch(profile.id, profile.institution_id),
      refreshDevices(profile.id),
      import('@/lib/sync/device-file-sync').then((m) => m.pullPendingFiles()),
    ])
  } catch (err) {
    console.warn('[devices] Heartbeat tick failed:', err)
  }
}

let started = false

/** Start the heartbeat + presence poll. Idempotent, follows sign-in state. */
export function startDevicePresence() {
  if (started || typeof window === 'undefined') return
  started = true

  let timer: ReturnType<typeof setInterval> | null = null

  const follow = () => {
    const profile = useAuthStore.getState().profile
    if (profile && profile.role !== 'board') {
      if (!timer) {
        void performHeartbeat()
        // A hidden tab beats every HIDDEN_BEAT_MS instead of every 15 s: still
        // well inside the server's 180 s presence TTL, so the device stays
        // "online" for pushes, at a quarter of the requests.
        let last = Date.now()
        timer = setInterval(() => {
          if (document.visibilityState === 'hidden' && Date.now() - last < HIDDEN_BEAT_MS) return
          last = Date.now()
          void performHeartbeat()
        }, HEARTBEAT_MS)
      }
    } else if (timer) {
      clearInterval(timer)
      timer = null
      useDevicesStore.setState({ others: [], lastRefreshedAt: null })
    }
  }

  follow()
  useAuthStore.subscribe(follow)
}

