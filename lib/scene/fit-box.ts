// A simulation's box ("system") must hold what is in it. Its size is a guess written before anything is placed, so floors stuck
// out of its side, and a part whose middle fell outside was silently left out of the run. Boxes only ever grow here. Pure.

import type { SceneObject } from '@/lib/scene/types'

const PAD = 24
const isBox = (o: SceneObject) => o.metadata.render === 'system'
const TETHERS = new Set(['spring', 'rope', 'rod', 'damper'])

type Rect = { x: number; y: number; w: number; h: number }
const rectOf = (o: SceneObject): Rect => ({ x: o.position.x, y: o.position.y, w: o.size.w, h: o.size.h })

/** The box, grown to take these rectangles in. The same object when they already fit. */
export function growBox(box: SceneObject, things: Rect[], pad = PAD): SceneObject {
  const b = rectOf(box)
  const l = Math.min(b.x, ...things.map((r) => r.x - pad))
  const t = Math.min(b.y, ...things.map((r) => r.y - pad))
  const r = Math.max(b.x + b.w, ...things.map((q) => q.x + q.w + pad))
  const d = Math.max(b.y + b.h, ...things.map((q) => q.y + q.h + pad))
  if (l === b.x && t === b.y && r === b.x + b.w && d === b.y + b.h) return box
  return { ...box, position: { x: l, y: t }, size: { w: r - l, h: d - t } }
}

/** What one script made, with its box fitted round the parts that take part in the simulation. Graphs, sliders and notes stand
 *  beside it. Only when there is a single box: with two, which one a stray part belongs to is not ours to say. */
export function fitBox(made: SceneObject[]): SceneObject | null {
  const boxes = made.filter(isBox)
  if (boxes.length !== 1) return null
  const parts = made.filter((o) => !isBox(o) && o.behaviors.some((b) => b.enabled && b.type !== 'wire') && o.geometry.kind !== 'graph')
  const grown = growBox(boxes[0], parts.map(rectOf))
  return grown === boxes[0] ? null : grown
}

/**
 * Things hang from a pivot, not from a floor. `create("ground", …)` is 480 px wide and is held by its middle, so a ball hung
 * from one ended up beside it with the spring lying on its side. A ground that is only ever tied to becomes a hinge at the
 * place the script gave. Text in, text out.
 */
export function hangFromHinge(script: string): string {
  const kinds = new Map([...script.matchAll(/\bvar\s+(\w+)\s*=\s*create\(\s*"([\w-]+)"/g)].map((m) => [m[1], m[2]]))
  const tied = new Set<string>()
  for (const m of script.matchAll(/connect\(\s*(\w+)\.\w+\s*,\s*(\w+)\.\w+\s*(?:,\s*"(\w+)")?/g)) {
    const [, a, b, type] = m
    const tether = TETHERS.has(type ?? '') || TETHERS.has(kinds.get(a) ?? '') || TETHERS.has(kinds.get(b) ?? '')
    if (tether) for (const v of [a, b]) if (kinds.get(v) === 'ground') tied.add(v)
  }
  let out = script
  for (const v of tied) {
    out = out.replace(new RegExp(`(\\bvar\\s+${v}\\s*=\\s*create\\(\\s*)"ground"\\s*(,\\s*\\{[^}]*\\})?`), (_m, head: string, props?: string) => {
      const x = /\bx:\s*(-?[\d.]+)/.exec(props ?? '')?.[1], y = /\by:\s*(-?[\d.]+)/.exec(props ?? '')?.[1], w = /\bwidth:\s*([\d.]+)/.exec(props ?? '')?.[1]
      // A width was given on purpose, so its middle is meant; without one, x is where the script thinks the support is.
      return `${head}"hinge", { x: ${Number(x ?? 0) + (w ? Number(w) / 2 : 0)}, y: ${y ?? 0} }`
    })
  }
  return out
}

const STAGED = /create\(\s*"(?:mass|block|wheel|ground|hinge|spring|rope|rod|damper|beam|motor|charge|efield|bfield|dielectric|heat-block|torsion-pendulum|light-source|thin-lens|optical-mirror|optical-screen|slit|prism|glass-block|wave-source|wave-boundary|transmission-line|quantum-well|tunnel-barrier|rect|circle|polygon)"/

/** A circuit needs no stage: it lays itself out. A box drawn round one was mostly empty, said "mechanics", and pushed it off the page. */
export function unboxCircuit(script: string): string {
  if (STAGED.test(script)) return script
  const box = /^[ \t]*(?:var|let|const)\s+(\w+)\s*=\s*create\(\s*"system"[^\n]*\n?/m.exec(script)
  if (!box) return script
  const rest = script.replace(box[0], '').replace(new RegExp(`^[ \\t]*${box[1]}\\.setvar\\([^\\n]*\\n?`, 'gm'), '')
  return new RegExp(`\\b${box[1]}\\b`).test(rest.replace(/"[^"\n]*"/g, '')) ? script : rest
}
