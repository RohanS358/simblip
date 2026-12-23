// Runs one situation (lib/ai/situations.data.mjs) through the REAL assistant: context builder, router, lanes, tools and page
// store. Only `chat` — the model — is passed in: a stand-in for the fast tests, the on-device model for the real run.
import { bundle } from './bundle.mjs'
import { THREADS } from '../../lib/ai/situations.data.mjs'

const m = await bundle(
  `
export { runAi } from '@/lib/ai/run'
export { makeAct, tryDirect } from '@/lib/ai/tutor/act'
export { buildPanelContext, buildPageContext } from '@/lib/ai/panel-context'
export { runTool } from '@/lib/tools/registry'
import '@/lib/tools'
export { useDocStore } from '@/lib/store/document'
export { stop } from '@/lib/physics/world'
`,
  'situation'
)
export const PAGES = {
  spring: 'var h = create("hinge", {x: 300, y: 80});\nvar m = create("mass", {x: 300, y: 320, mass: 2});\nvar s = create("spring", {length: 220, k: 30});\nconnect(s.a, h.centre);\nconnect(s.b, m.centre);\ngraph.plot(m.y);',
  circuit: 'var b = create("battery", {V: 9, x: 100, y: 100});\nvar r = create("resistor", {R: 100, x: 300, y: 100});\nconnect(b.positive, r.a);\nconnect(r.b, b.negative);',
}
let n = 0
// No course server here: a lesson is then built on demand, which is what a topic outside the courses does.
if (process.env.NODE_TEST_CONTEXT) globalThis.fetch = async () => ({ ok: true, json: async () => ({ courses: [] }) })
// There is no browser storage here; the store says so on every page.
const quiet = (log) => (...a) => { if (!/durable page write/.test(String(a[0]))) log(...a) }
console.warn = quiet(console.warn)
console.error = quiet(console.error)

export async function runSituation(s, chat) {
  const id = `p-sit-${++n}`
  const { runAi, makeAct, tryDirect, buildPanelContext, buildPageContext, runTool, useDocStore, stop } = m
  useDocStore.getState().loadPage(id)
  const ctx = { pageId: id }
  const page = s.page === undefined ? 'spring' : s.page
  if (page) {
    const r = await runTool('scene.script', { script: PAGES[page] }, ctx)
    if (!r.ok) throw new Error(`test page: ${r.summary}`)
  }
  const ids = Object.keys(useDocStore.getState().pages[id].objects)
  useDocStore.setState({ selection: s.select ? [ids[0]] : [] })
  const { stats: _s, ...panel } = buildPanelContext(id, 'board', s.say) ?? {}
  const req = { prompt: s.say, ...panel, history: s.after ? THREADS[s.after] : [], pageContext: buildPageContext(id), ...(s.voice ? { voice: true } : {}), sceneAfter: true, ...s.request, shots: 2 }
  const events = []
  const emit = (e) => events.push(e)
  let asked = 0
  const ask = (r) => (asked++, chat(r))
  const generator = {
    name: 'situation',
    generate: async (system, user, onToken, shots = [], max) =>
      (await ask({ messages: [{ role: 'system', content: system }, ...shots, { role: 'user', content: user }], maxTokens: max })).content,
  }
  if (!(await tryDirect(req, ctx, emit)))
    await runAi(req, { script: async () => generator, explain: async () => generator, emit, streaming: true, compact: true, act: makeAct({ engine: { chat: ask }, ctx: () => ctx, emit }) })
  stop()
  const done = events.filter((e) => e.event === 'done')
  const tools = events.filter((e) => e.event === 'tool').map((e) => e.data)
  const lane = events.filter((e) => e.event === 'intent').at(-1)?.data
  const d = done.at(-1)?.data ?? {}
  return { lane: asked === 0 && lane === 'explain' ? 'chat' : lane, tools, done, reply: [d.answer, d.message].filter(Boolean).join('\n'), data: d, asked, events, offered: [] }
}

export const wants = (s) => [s.does].flat()
/** Did the right thing happen? */
export const didIt = (s, r) => wants(s).some((w) => (w.includes('.') ? r.lane === 'act' && r.tools.some((t) => t.name === w) : r.lane === w || (w === 'explain' && r.lane === 'both')))
