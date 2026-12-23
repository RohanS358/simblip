'use client'

// How fast should a simulation play so that a person can follow it? A metre is about the width of the page, so a 10 N push on
// 2 kg — or any fall — is over in a fraction of a second, long before anyone has finished saying what to look at. This runs the
// scene once, sees when the action ends (something leaves its box, or everything has come to rest), and slows the box's time so
// the action lasts a few seconds. The physics and every reading stay true; only the playback is slower.

import { useDocStore } from '@/lib/store/document'
import { readBuffer } from '@/lib/physics/bus'
import { pause, play, stop, useRuntimeStore } from '@/lib/physics/world'
import { growBox } from '@/lib/scene/fit-box'

/** Long enough to watch, short enough not to drag. */
const WATCH_S = 4
/** How long the trial run lasts, in real time. */
const TRIAL_MS = 1200
/** Beyond this a swing is not one a page can show. */
const MAX_SWING = 1600

/** When the action ends, in simulated seconds, from the positions and speeds of what moves; null when it goes on. Pure.
 *  Positions are in cm from the page's corner (10 px each), as the graphs show them. */
export function endOfAction(bodies: { t: number; dx: number; dy: number; speed: number }[][], room: { left: number; right: number; up: number; down: number }[]): number | null {
  let left = Infinity
  bodies.forEach((samples, i) => {
    const out = samples.find((s) => s.dx * 10 > room[i].right || -s.dx * 10 > room[i].left || s.dy * 10 > room[i].up || -s.dy * 10 > room[i].down)
    if (out) left = Math.min(left, out.t)
  })
  if (left < Infinity) return left
  // At rest: the last moment anything was still going at a tenth of its best speed.
  let last = 0
  for (const samples of bodies) {
    const best = Math.max(0, ...samples.map((s) => s.speed))
    if (best < 1) continue
    for (const s of samples) if (s.speed > best / 10) last = Math.max(last, s.t)
  }
  const end = Math.max(0, ...bodies.map((s) => s.at(-1)?.t ?? 0))
  return last > 0 && last < end * 0.8 ? last : null
}

/** How a scene should be played: from which box, and for how long before everything has left (null: it goes on by itself). */
export interface Pace { slow: boolean; stopAfterMs: number | null }

/**
 * Try a scene out, make its box big enough for the motion, and set the speed it plays at. Leaves it stopped, at its beginning.
 * What hangs or bounces stays, so the box grows to its whole swing. What is thrown or pushed leaves in the end: the scene is
 * slowed to be watched, and stopped as it reaches the edge rather than left running with nothing in it.
 */
export async function paceScene(pageId: string, ids: string[]): Promise<Pace> {
  const objects = () => useDocStore.getState().pages[pageId]?.objects ?? {}
  const made = ids.map((id) => objects()[id]).filter(Boolean)
  const box = made.find((o) => o.metadata.render === 'system')
  const bodies = made.filter((o) => o.behaviors.some((b) => b.enabled && b.type === 'rigidBody'))
  if (!box || !bodies.length) return { slow: false, stopAfterMs: null }
  const held = made.some((o) => o.behaviors.some((b) => b.enabled && ['spring', 'rope', 'rod', 'damper'].includes(b.type)))
  const size = (position: { x: number; y: number }, s: { w: number; h: number }) => useDocStore.getState().updateObject(pageId, box.id, { position, size: s }, { history: false })
  // A box's edges are walls while it plays, so nothing would ever be seen to need more room or to leave: try it with room to spare.
  // In the box, not on the open page: its own gravity and air belong to what happens.
  size({ x: box.position.x - MAX_SWING, y: box.position.y - MAX_SWING }, { w: box.size.w + 2 * MAX_SWING, h: box.size.h + 2 * MAX_SWING })
  play(pageId, box.id)
  await new Promise((r) => setTimeout(r, TRIAL_MS))
  const runs = bodies.map((o) => {
    const all = readBuffer(o.id)?.samples ?? []
    const first = all[0]?.channels
    return all.map((s) => ({ t: s.t, dx: s.channels.x - (first?.x ?? 0), dy: s.channels.y - (first?.y ?? 0), speed: Math.abs(s.channels.speed ?? 0) }))
  })
  stop()
  size(box.position, box.size)

  let frame = box
  if (held) {
    const swept = bodies.flatMap((o, i) => runs[i].map((s) => ({ x: o.position.x + s.dx * 10, y: o.position.y - s.dy * 10, w: o.size.w, h: o.size.h })))
      .filter((r) => Math.abs(r.x - box.position.x) < MAX_SWING && Math.abs(r.y - box.position.y) < MAX_SWING)
    frame = growBox(box, swept)
    size(frame.position, frame.size)
    if (frame !== box) {
      const doc = useDocStore.getState()
      // Whatever stood beside the box moves out of its way.
      for (const o of made) {
        if (o.geometry.kind !== 'graph' && o.geometry.kind !== 'note') continue
        const clear = o.position.x >= frame.position.x + frame.size.w || o.position.x + o.size.w <= frame.position.x || o.position.y >= frame.position.y + frame.size.h || o.position.y + o.size.h <= frame.position.y
        if (!clear) doc.updateObject(pageId, o.id, { position: { x: frame.position.x + frame.size.w + 40, y: o.position.y } }, { history: false })
      }
    }
  }

  const room = bodies.map((o) => ({
    left: o.position.x - frame.position.x,
    right: frame.position.x + frame.size.w - o.position.x - o.size.w,
    up: o.position.y - frame.position.y,
    down: frame.position.y + frame.size.h - o.position.y - o.size.h,
  }))
  const end = held ? null : endOfAction(runs, room)
  if (end === null) return { slow: false, stopAfterMs: null }
  const speed = end < WATCH_S * 0.75 ? Math.max(0.02, Number((end / WATCH_S).toPrecision(2))) : 1
  if (speed < 1) useDocStore.getState().upsertSystemVariable(pageId, box.id, 'timeScale', String(speed))
  return { slow: speed < 1, stopAfterMs: (end / speed) * 1000 }
}

let ending: ReturnType<typeof setTimeout> | undefined

/** Play a scene from its beginning: inside its own box when it has one, so the box's speed counts. */
export function playScene(pageId: string, ids: string[], pace: Pace | null = null) {
  clearTimeout(ending)
  stop()
  const objects = useDocStore.getState().pages[pageId]?.objects ?? {}
  const box = ids.filter((id) => objects[id]?.metadata.render === 'system')
  const scope = box.length === 1 ? box[0] : null
  play(pageId, scope)
  // Paused, not stopped: the last moment stays in view with its graph. Not if something else is being played by then.
  if (pace?.stopAfterMs) ending = setTimeout(() => { const rt = useRuntimeStore.getState(); if (rt.mode === 'running' && rt.scopeId === scope) pause() }, pace.stopAfterMs)
}
