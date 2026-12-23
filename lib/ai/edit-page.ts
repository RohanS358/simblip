// A page as the EDIT lane needs it: every object with the values that can be changed, under a name a small model can copy.
//
// The account of the page the other lanes read (brief/page-brief.ts) is prose — "a spring" — and says neither that its
// stiffness is 30 nor what that setting is called, so "set the spring constant to 50" could only be guessed at. And real ids
// ("mxzpzoqewkhcmm") do not survive being copied by a 1.7B model. Here the spring is `spring: spring, k=30, …`, the model
// writes "spring", and `refs` turns that back into the id. Pure.

import type { PageDoc, SceneObject } from '@/lib/scene/types'
import { bm25 } from '@/lib/ai/brief/lexical'

export interface EditPage {
  listing: string
  /** name in the listing → real object id */
  refs: Record<string, string>
}

/** Characters the listing may take: with the instructions and room for the reply, what the on-device model can hold. On a page
 *  that does not fit, what is selected comes first and then what the request names, so neither is the part that is cut. */
const MAX_CHARS = 7_000
const MAX_TEXT = 160
/** Settings that point at other objects or hold working data: not something a person asks to change in words. */
const HIDDEN = /^(series|plot_style|sourceId|targetObjectId|targetType|spec|src|cache|samples?)$/

/** What a person would call it. */
function wordFor(o: SceneObject): string {
  const g = o.geometry as { kind: string; symbol?: string }
  const render = o.metadata.render
  if (render === 'system') return 'box'
  if (typeof render === 'string') return render
  if (g.kind === 'symbol' && g.symbol) return g.symbol
  if (o.behaviors.some((b) => b.type === 'rigidBody')) return g.kind === 'rect' ? 'block' : 'mass'
  return g.kind
}

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')

export function editPage(doc: PageDoc | undefined, selectedIds: string[] = [], request = ''): EditPage {
  const refs: Record<string, string> = {}
  if (!doc) return { listing: '', refs }
  const sel = new Set(selectedIds)
  const all = Object.values(doc.objects)
  const named = bm25(request, all.map((o) => `${wordFor(o)} ${o.name ?? ''} ${Object.values(o.parameters).map((p) => (p.kind === 'string' ? p.value.slice(0, MAX_TEXT) : '')).join(' ')}`))
  const rank = new Map(all.map((o, i) => [o.id, sel.has(o.id) ? Infinity : named[i]]))
  const describe = (list: SceneObject[]) => list.map((o) => {
    const word = wordFor(o)
    let ref = clean(word) || 'object'
    for (let n = 2; refs[ref]; n++) ref = `${clean(word)}${n}`
    refs[ref] = o.id
    const settings: string[] = []
    const add = (name: string, p: { kind: string; expr?: string; value: unknown }) => {
      const v = String((p.kind === 'number' ? p.expr || p.value : p.value) ?? '')
      if (!HIDDEN.test(name)) settings.push(`${name}=${p.kind === 'string' ? JSON.stringify(v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v) : v}`)
    }
    for (const [name, p] of Object.entries(o.parameters)) add(name, p)
    for (const b of o.behaviors) for (const [name, p] of Object.entries(b.params ?? {})) add(name, p)
    return `${ref}: ${word}${o.name && clean(o.name) !== ref ? ` named "${o.name}"` : ''}${settings.length ? `, ${settings.join(', ')}` : ''}, position x=${Math.round(o.position.x)} y=${Math.round(o.position.y)}, size w=${Math.round(o.size.w)} h=${Math.round(o.size.h)}${sel.has(o.id) ? ' <SELECTED>' : ''}`
  })
  const bySelection = [...all].sort((a, b) => Number(sel.has(b.id)) - Number(sel.has(a.id)))
  let objects = bySelection
  let lines = describe(objects)
  if (lines.join('\n').length > MAX_CHARS) {
    for (const k of Object.keys(refs)) delete refs[k]
    objects = bySelection.sort((a, b) => (rank.get(a.id) === rank.get(b.id) ? 0 : rank.get(b.id)! - rank.get(a.id)!))
    lines = describe(objects)
    let used = 0
    const fits = lines.findIndex((l) => (used += l.length + 1) > MAX_CHARS)
    objects = objects.slice(0, Math.max(1, fits))
    lines = lines.slice(0, objects.length)
    const kept = new Set(objects.map((o) => o.id))
    for (const k of Object.keys(refs)) if (!kept.has(refs[k])) delete refs[k]
  }
  // The name shown on the page works as well, unless two things share it.
  for (const o of objects) {
    const name = o.name?.trim().toLowerCase()
    if (name && !refs[name] && objects.filter((x) => x.name?.trim().toLowerCase() === name).length === 1) refs[name] = o.id
  }
  if (doc.variables.length) lines.unshift(`Variables: ${doc.variables.map((v) => `${v.name}=${v.expr}`).join(', ')}`)
  if (all.length > objects.length) lines.push(`(${all.length - objects.length} more not listed)`)
  return { listing: lines.join('\n'), refs }
}

const OP_NAMES: Record<string, string> = { delete: 'remove', set: 'setParam', setparam: 'setParam', setparameter: 'setParam', move: 'update', resize: 'update', rename: 'update', recolor: 'update', recolour: 'update', color: 'update', setvariable: 'setVariable', removevariable: 'removeVariable', addbehavior: 'addBehavior', create: 'add' }

/** What a model meant, in the exact shape an edit has: names back to ids, and the slips that carry no doubt about the intent
 *  (no summary, a bare list, `delete` for `remove`, a colour set as if it were a setting). Anything else is left for
 *  verifyPlan to reject. Pure. */
export function normalisePlan(raw: unknown, refs: Record<string, string> = {}): unknown {
  const body = (Array.isArray(raw) ? { ops: raw } : raw) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return raw
  const list = Array.isArray(body.ops) ? body.ops : body.op ? [body] : null
  if (!list) return raw
  const lower = Object.fromEntries(Object.entries(refs).map(([k, v]) => [k.toLowerCase(), v]))
  const id = (v: unknown) => (typeof v === 'string' ? lower[v.trim().toLowerCase().replace(/^[[<"']+|[\]>"']+$/g, '')] ?? v : v)
  const ops = list.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry
    const op = { ...(entry as Record<string, unknown>) }
    const verb = String(op.op ?? '')
    op.op = OP_NAMES[verb.toLowerCase()] ?? verb
    if (op.id !== undefined) op.id = id(op.id)
    if (op.op === 'remove') op.ids = (Array.isArray(op.ids) ? op.ids : [op.ids ?? op.id]).map(id)
    if (op.op === 'setParam' && typeof op.name === 'string') {
      if (/^(colou?r|fill|stroke|fillcolor|strokecolor)$/i.test(op.name)) return { op: 'update', id: op.id, color: String(op.value ?? '') }
      if (/^name$/i.test(op.name)) return { op: 'update', id: op.id, name: String(op.value ?? '') }
    }
    if (op.op === 'setVariable') {
      op.expr = String(op.expr ?? op.value ?? '')
      if (op.system === null || op.system === '') delete op.system
      else if (op.system !== undefined) op.system = id(op.system)
    }
    if (op.op === 'add' && !op.position) op.position = { x: 0, y: 0 }
    return op
  })
  return { ops, summary: typeof body.summary === 'string' && body.summary.trim() ? body.summary : 'Here is the change:' }
}
