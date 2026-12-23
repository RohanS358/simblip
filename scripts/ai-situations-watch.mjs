// WATCH the situations of lib/ai/situations.data.mjs being tried: a visible Playwright browser opens the app, types each one
// into the real message box, waits for the real on-device model, applies the change it proposes, and checks the result.
//   npm run dev   (another terminal)
//   node --experimental-strip-types --import ./scripts/test/register.mjs scripts/ai-situations-watch.mjs [--from 1] [--to 100] [--n 27,28] [--headless]
import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SITUATIONS, THREADS } from '../lib/ai/situations.data.mjs'
import { PAGES, wants } from './test/situation.mjs'

const root = resolve(import.meta.dirname, '..')
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : (process.argv[i + 1] ?? true) }
const BASE = process.env.E2E_BASE ?? 'http://localhost:3000'
const OUT = resolve(root, '.cache/ai-situations'); mkdirSync(OUT, { recursive: true })
const seed = readFileSync(resolve(root, 'lib/auth/bootstrap.ts'), 'utf8')
const EMAIL = /email: '([^']+)'/.exec(seed)[1], PASS = /password: '([^']+)'/.exec(seed)[1]
const picked = String(arg('n', '')).split(',').filter(Boolean).map(Number)
const chosen = SITUATIONS.map((s, i) => ({ ...s, n: i + 1 })).filter((s) => (picked.length ? picked.includes(s.n) : s.n >= Number(arg('from', 1)) && s.n <= Number(arg('to', 1e9))))

const ctx = await chromium.launchPersistentContext(resolve(root, '.cache/ai-e2e-profile'), {
  executablePath: '/usr/bin/google-chrome', headless: process.argv.includes('--headless'), viewport: null,
  args: ['--no-sandbox', '--start-maximized', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'],
})
const page = ctx.pages()[0] ?? (await ctx.newPage())
page.setDefaultTimeout(20_000)
let home = ''
const box = page.locator('textarea').last()

async function open() {
  await page.goto(`${BASE}/login`)
  await page.waitForURL(/\/notebook/, { timeout: 4000 }).catch(() => {})
  if (!/\/notebook/.test(page.url())) {
    await page.getByPlaceholder('you@institution.edu').fill(EMAIL)
    await page.locator('input[type=password]').fill(PASS)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(/\/notebook/, { timeout: 30_000 })
  }
  await page.waitForTimeout(1500)
  if (!(await page.evaluate(() => !!window.__ai))) await page.getByRole('button', { name: 'Assistant' }).first().click()
  await page.waitForFunction(() => window.__ai?.useAiChat)
  home = await page.evaluate(async (home) => {
    const { runTool, activeContext, useEnginePrefs, localEngine } = window.__ai
    useEnginePrefs.setState({ backend: 'device', tier: 'standard' })
    if (home) await runTool('page.open', { id: home }, activeContext())
    if (activeContext().pageId !== home) await runTool('page.create', { name: 'AI situations' }, activeContext())
    await localEngine.ensure('standard')
    if (!window.__wrote) {
      // Everything the model writes, so a failure can be explained.
      const chat = localEngine.chat.bind(localEngine)
      window.__wrote = []
      localEngine.chat = async (req, t) => { const out = await chat(req, t); if (!req.background) window.__wrote.push(out.content || JSON.stringify(out.toolCalls)); return out }
    }
    return activeContext().pageId
  }, home)
}

let bad = 0
try {
  await open()
  console.log(`model on ${await page.evaluate(() => window.__ai.useEngine.getState().accel)}; ${chosen.length} situations`)
  for (const s of chosen) {
    const t0 = Date.now()
    let why = '', r = null
    try {
      const ready = await page.evaluate(async ({ s, script, thread, home }) => {
        const { runTool, activeContext, useAiChat, useDocStore, useCall } = window.__ai
        if (activeContext().pageId !== home) await runTool('page.open', { id: home }, activeContext())
        const st = useDocStore.getState()
        useDocStore.setState({ selection: [] })
        await runTool('scene.reset', {}, activeContext())
        st.removeObjects(home, Object.keys(st.pages[home]?.objects ?? {}))
        useAiChat.setState({ turns: thread.map((t, i) => ({ id: `before-${i}`, status: 'ok', script: '', ...t })) })
        if (script) { const b = await runTool('scene.script', { script }, activeContext()); if (!b.ok) return b.summary }
        const objects = Object.values(useDocStore.getState().pages[home].objects)
        // The mass (or, in the circuit, the resistor): what a student would click, rather than the box around it.
        const hit = objects.find((o) => o.behaviors.some((b) => b.type === 'rigidBody')) ?? objects.at(-1)
        useDocStore.setState({ selection: s.select && hit ? [hit.id] : [] })
        useCall.setState({ phase: s.voice ? 'thinking' : 'off' })
        window.__wrote.length = 0
        window.__before = JSON.stringify([useDocStore.getState().pages[home].objects, useDocStore.getState().pages[home].variables])
        return ''
      }, { s: { select: s.select, voice: s.voice }, script: s.page === null ? '' : PAGES[s.page ?? 'spring'], thread: s.after ? THREADS[s.after] : [], home })
      if (ready) throw new Error(`setting up the page: ${ready}`)
      await box.click()
      await box.fill('')
      await box.pressSequentially(s.say, { delay: 12 })
      await page.keyboard.press('Enter')
      const before = s.after ? THREADS[s.after].length : 0
      await page.waitForFunction((n) => { const t = window.__ai.useAiChat.getState().turns; return t.length > n && t.at(-1).status !== 'streaming' }, before, { timeout: 150_000, polling: 150 })
      const apply = page.getByRole('button', { name: 'Apply', exact: true })
      if (await apply.count()) { await apply.last().click(); await page.waitForTimeout(350) }
      r = await page.evaluate((home) => {
        const t = window.__ai.useAiChat.getState().turns.at(-1)
        const p = window.__ai.useDocStore.getState().pages[home]
        return { intent: t.intent, status: t.status, tools: t.toolSteps ?? [], script: t.script, plan: t.editPlan, reply: [t.answer, t.message].filter(Boolean).join('\n'), changed: window.__before !== JSON.stringify([p.objects, p.variables]) }
      }, home)
      // An instant reply is shown as an answer; it never started the model.
      const lane = r.intent
      const right = wants(s).some((w) => (w.includes('.') ? r.tools.some((t) => t.name === w) : w === 'chat' ? lane === 'explain' : lane === w || (w === 'explain' && lane === 'both')))
      why = !right ? `went to ${lane} ${r.tools.map((t) => t.name).join(',')}, not ${wants(s).join('/')}`
        : lane === 'edit' && !r.changed ? 'nothing changed on the page'
        : s.changes && !(await page.evaluate(({ home, src }) => new RegExp(src).test(JSON.stringify(window.__ai.useDocStore.getState().pages[home])), { home, src: s.changes.source })) ? 'the page did not change in the way asked'
        : lane === 'simulate' && !r.script ? 'no simulation came out'
        : r.tools.length && !r.tools.some((t) => t.ok) ? 'every tool failed'
        : s.reply && !s.reply.test(r.reply) ? 'the reply does not say it'
        : s.never?.test(r.reply) ? 'the reply has something it must not'
        : r.status === 'error' ? 'it ended in an error' : ''
    } catch (e) { why = String(e).split('\n')[0] }
    if (why) { bad++; await page.screenshot({ path: `${OUT}/${s.n}.png` }).catch(() => {}) }
    console.log(`${why ? '✖' : '✔'} ${s.n}. ${s.say.slice(0, 74)}  [${r?.intent ?? '-'}, ${((Date.now() - t0) / 1000).toFixed(1)}s]${why ? `\n     ${why}` : ''}`)
    if (r) console.log(`     ${[r.tools.map((t) => `${t.name}(${JSON.stringify(t.args)}) ${t.ok ? 'ok' : 'failed'}: ${t.summary}`).join(' | '), r.plan ? `PLAN ${JSON.stringify(r.plan.ops)}` : '', r.reply].filter(Boolean).join(' ~ ').replace(/\s+/g, ' ').slice(0, 330)}`)
    if (why) console.log(`     model wrote: ${(await page.evaluate(() => window.__wrote).catch(() => [])).map((w) => w.replace(/\s+/g, ' ').slice(0, 400)).join('\n                  ')}`)
    await page.waitForTimeout(500)
    // These leave the page (a new one opens, a lesson starts playing): come back fresh.
    if (why.includes('Timeout') || wants(s).some((w) => /page\.create|teach\./.test(w))) await open()
  }
  console.log(`${chosen.length - bad} of ${chosen.length} right`)
} finally {
  await page.evaluate(() => window.__ai?.useCall.setState({ phase: 'off' })).catch(() => {})
  await ctx.close()
}
process.exit(bad ? 1 : 0)
