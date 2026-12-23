// Real engineering problems (engineering.data.mjs) put to the assistant's own pipeline (runAi: router, answer, scene, checks) and
// scored: are the numbers right, and does the simulation run and show this problem?
//
//   node --experimental-strip-types --import ./scripts/test/register.mjs scripts/ai/eval/engineering.mjs --label base --split tune [--only circuits,power] [--n 12] [--jobs 4]
//   … --rescore base          score a saved run again without asking the model
//
// --backend ollama (default): the same GGUF the browser runs, behind OLLAMA_HOST (EVAL_MODEL). Fast, for tuning.
// --backend browser: the real engine (lib/ai/engine/local.ts, wllama in Chrome), one question at a time. For the scores that are reported.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PROBLEMS } from './engineering.data.mjs'
import { bundle } from '../../test/bundle.mjs'
import { scoreAnswer } from './score-answer.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1] ?? true }
const label = arg('rescore', arg('label', 'run')), split = arg('split', 'tune'), only = String(arg('only', '')).split(',').filter(Boolean), backend = arg('backend', 'ollama')
const out = `.cache/eval/${label}.jsonl`
mkdirSync('.cache/eval', { recursive: true })
const quiet = (log) => (...a) => { if (!/durable page write/.test(String(a[0]))) log(...a) }
console.warn = quiet(console.warn); console.error = quiet(console.error)

const m = await bundle(
  `export { runAi } from '@/lib/ai/run'
export { makeAct, tryDirect } from '@/lib/ai/tutor/act'
export { buildPanelContext, buildPageContext } from '@/lib/ai/panel-context'
import '@/lib/tools'
export { demoFor } from '@/lib/ai/demos'
export { useDocStore } from '@/lib/store/document'
export { executeSimScript } from '@/lib/scene/simscript'
export * as extra from '@/lib/scene/trial'
export { verifyScene } from '@/lib/scene/verify-scene'
export { play, stepFrame, stop } from '@/lib/physics/world'
export { readBuffer } from '@/lib/physics/bus'`,
  `eval-${label}`
)
globalThis.fetch = ((real) => async (u, o) => (/^https?:/.test(String(u)) ? real(u, o) : { ok: true, json: async () => ({ courses: [] }) }))(globalThis.fetch)

// ── The model ───────────────────────────────────────────────────────────────
const ollama = async (req) => {
  const r = await fetch(`http://${process.env.EVAL_HOST ?? '127.0.0.1:11535'}/api/chat`, {
    method: 'POST', signal: req.signal,
    body: JSON.stringify({ model: process.env.EVAL_MODEL ?? 'simblip17', stream: false, think: false, messages: req.messages.map((x) => ({ role: x.role, content: x.content })), tools: req.tools, keep_alive: '10m',
      options: { temperature: 0.2, top_k: 40, top_p: 0.9, seed: Number(arg('seed', 7)), num_ctx: 6144, num_predict: req.maxTokens ?? 700 } }),
  })
  const j = await r.json()
  if (j.error) throw new Error(j.error)
  return { content: (j.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim(), toolCalls: (j.message?.tool_calls ?? []).map((c, i) => ({ id: `c${i}`, name: c.function.name, arguments: JSON.stringify(c.function.arguments) })), tokens: j.eval_count, ms: (j.eval_duration + j.prompt_eval_duration) / 1e6 }
}
const engine = backend === 'browser' ? await (await import('./browser-engine.mjs')).browserEngine(arg('tier', 'standard')) : { chat: ollama, close() {} }

// ── One problem ─────────────────────────────────────────────────────────────
async function ask(p) {
  const id = `p-eval-${p.id}`
  m.useDocStore.getState().loadPage(id)
  const { stats: _s, ...panel } = m.buildPanelContext(id, 'board', p.q) ?? {}
  const req = { prompt: p.q, ...panel, history: [], pageContext: m.buildPageContext(id), sceneAfter: true }
  const events = [], calls = [], t0 = Date.now()
  const at = {}
  const emit = (e) => { events.push(e); if (e.event === 'done') at.answer = Date.now() - t0; if (e.event === 'scene') at.scene = Date.now() - t0 }
  const chat = async (r) => { const t = Date.now(), a = await engine.chat(r); calls.push({ ms: Date.now() - t, tokens: a.tokens, out: a.content }); return a }
  const generator = (signal) => ({ name: 'eval', generate: async (system, user, onToken, shots = [], max) => { const { content } = await chat({ messages: [{ role: 'system', content: system }, ...shots, { role: 'user', content: user }], maxTokens: max, signal: backend === 'browser' ? signal : undefined }); onToken?.(content); return content } })
  const ctx = { pageId: id }
  if (!(await m.tryDirect(req, ctx, emit)))
    await m.runAi(req, { script: async (s) => { if (process.argv.includes('--answers')) throw new Error('answers only'); return generator(s) }, explain: async () => generator(), trial: m.extra?.tryScene, emit, streaming: true, compact: true, act: m.makeAct({ engine: { chat }, ctx: () => ctx, emit }) })
  const done = events.filter((e) => e.event === 'done').at(-1)?.data ?? {}, scene = events.find((e) => e.event === 'scene')?.data
  const script = scene?.script ?? done.script ?? null
  return { id: p.id, lane: events.filter((e) => e.event === 'intent').at(-1)?.data, answer: done.answer ?? done.message ?? '', script, look: scene?.look, note: scene?.message, by: scene?.by, ready: Boolean(script && m.demoFor(p.q)?.script === script), at, calls }
}

// ── The scene, run ──────────────────────────────────────────────────────────
let n = 0
function scoreScene(p, r) {
  if (!p.sim) return null
  if (!r.script) return { ok: false, why: 'no scene' }
  const page = `p-score-${++n}`, st = m.useDocStore.getState()
  st.loadPage(page)
  const s = { ready: r.ready }
  try {
    m.executeSimScript(page, r.script, { x: 200, y: 100 }, { bounds: { left: 0, top: 0, right: 1200, bottom: 800 }, fixedFrame: false })
    const objs = Object.values(m.useDocStore.getState().pages[page].objects)
    const bad = m.verifyScene(objs).issues.filter((i) => i.level === 'error').map((i) => i.message)
    s.valid = !bad.length && objs.length > 0
    const kinds = [...r.script.matchAll(/create\(\s*["']([\w-]+)["']/g)].map((x) => x[1]).concat(/graph\.plot/.test(r.script) ? 'graph' : [])
    s.missing = p.sim.has.filter((h) => !kinds.some((k) => new RegExp(`^(?:${h})$`).test(k)))
    const said = [...r.script.matchAll(/-?\d+\.?\d*(?:e[+-]?\d+)?/gi)].map((x) => Math.abs(Number(x[0])))
    s.nums = p.sim.nums.length ? p.sim.nums.filter((v) => said.some((x) => [v, v * Math.SQRT2, v / Math.sqrt(3), v / 100].some((k) => Math.abs(x - k) <= k * 0.001))).length / p.sim.nums.length : 1
    m.play(page)
    for (let i = 0; i < 150; i++) m.stepFrame()
    const readings = []
    let moves = false, wild = false, box = objs.find((o) => o.metadata.render === 'system'), gone = null
    for (const o of objs) {
      const samples = m.readBuffer(o.id)?.samples ?? []
      if (samples.length < 3) continue
      for (const ch of Object.keys(samples.at(-1).channels)) {
        const vs = samples.map((x) => x.channels[ch])
        if (vs.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e9)) wild = true
        const lo = Math.min(...vs), hi = Math.max(...vs)
        if (hi - lo > 1e-9 || (/^[VIPED]$/.test(ch) && Math.abs(vs.at(-1)) > 1e-9)) moves = true
        const rms = Math.sqrt(vs.slice(-75).reduce((a, v) => a + v * v, 0) / Math.min(75, vs.length))
        for (const v of [vs.at(-1), lo, hi, rms]) if (Math.abs(v) > 1e-12) readings.push(Math.abs(v))
      }
      if (box && samples[0].channels.x !== undefined) {
        const x0 = samples[0].channels.x, y0 = samples[0].channels.y
        const leave = samples.find((q) => Math.abs(q.channels.x - x0) * 10 > box.size.w || Math.abs(q.channels.y - y0) * 10 > box.size.h)
        if (leave) gone = Math.min(gone ?? Infinity, leave.t)
      }
    }
    m.stop()
    const still = /create\(\s*["'](?:steplab|cashflow|truthtable|light-source|dsa)/.test(r.script)
    Object.assign(s, { moves: moves || still, wild, gone, graph: /graph\.plot|create\(\s*["'](?:steplab|cashflow|graph)/.test(r.script), slider: /create\(\s*["']slider/.test(r.script), agrees: (p.want ?? []).filter(([, v, t = 0.03]) => readings.some((x) => Math.abs(x - Math.abs(v)) <= Math.abs(v) * Math.max(t, 0.03))).length })
    s.ok = s.valid && !s.missing.length && s.nums >= 0.7 && s.moves && !wild
    s.why = [bad[0], s.missing.length && `lacks ${s.missing.join()}`, s.nums < 0.7 && `numbers ${Math.round(s.nums * 100)}%`, !s.moves && 'nothing happens', wild && 'unstable'].filter(Boolean).join('; ')
  } catch (e) { try { m.stop() } catch {}; Object.assign(s, { ok: false, valid: false, why: `threw: ${String(e?.message ?? e).slice(0, 100)}` }) }
  return s
}

// ── Run, save, score ────────────────────────────────────────────────────────
let rows
if (arg('rescore', null)) rows = readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
else {
  const chosen = PROBLEMS.filter((p) => (split === 'all' || p.split === split) && (!only.length || only.some((o) => p.id === o || p.area === o))).slice(0, Number(arg('n', 999)))
  const queue = [...chosen]
  rows = []
  await Promise.all(Array.from({ length: backend === 'browser' ? 1 : Number(arg('jobs', 4)) }, async () => {
    for (let p; (p = queue.shift()); ) { rows.push(await ask(p).catch((e) => ({ id: p.id, answer: '', script: null, crash: String(e?.stack ?? e).slice(0, 300) }))); writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n')) }
  }))
}
engine.close?.()
const by = new Map(PROBLEMS.map((p, i) => [p.id, { p, i }]))
rows.sort((a, b) => by.get(a.id).i - by.get(b.id).i)
const all = rows.filter((r) => by.has(r.id)).map((r) => ({ r, p: by.get(r.id).p, a: scoreAnswer(by.get(r.id).p, r.answer), s: scoreScene(by.get(r.id).p, r) }))
// Held-back problems are scored, not read: details would leak into the tuning.
for (const { r, p, a, s } of all)
  if (p.split === 'tune' || process.argv.includes('--reveal')) console.log(`${a.ok ? '✔' : '✖'}${s ? (s.ok ? '▣' : '□') : ' '} ${p.id.padEnd(14)} ${`${a.hit}/${a.of}`.padEnd(5)} ${s ? (r.by ?? (s.ready ? 'ready' : 'model')).padEnd(8) : '      '}${Math.round((r.at?.answer ?? 0) / 100) / 10}s ${r.crash ? `CRASH ${r.crash.slice(0, 90)}` : a.missed.length ? `missed ${a.missed.join(', ')}` : ''}${s && !s.ok ? `  | scene: ${s.why}` : ''}`)
const pct = (x, y) => (y ? `${x}/${y} (${Math.round((100 * x) / y)}%)` : '-')
const sims = all.filter((x) => x.s)
const summary = {
  solved: pct(all.filter((x) => x.a.ok).length, all.length), results: pct(all.reduce((t, x) => t + x.a.hit, 0), all.reduce((t, x) => t + x.a.of, 0)),
  sceneGood: pct(sims.filter((x) => x.s.ok).length, sims.length), sceneByModel: pct(sims.filter((x) => x.r.script && (x.r.by ? x.r.by === 'model' : !x.s.ready)).length, sims.length),
  sceneNumbers: `${Math.round((100 * sims.reduce((t, x) => t + (x.s.nums ?? 0), 0)) / Math.max(1, sims.length))}%`, sceneAgrees: pct(sims.filter((x) => x.s.agrees).length, sims.filter((x) => x.p.want).length),
  graph: pct(sims.filter((x) => x.s.graph).length, sims.length), slider: pct(sims.filter((x) => x.s.slider).length, sims.length),
}
console.log(`\n${label}:`, summary)
process.exit(0)
