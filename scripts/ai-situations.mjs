// The situations of lib/ai/situations.data.mjs, answered by the REAL on-device model: is the reply right, not just the lane?
// The assistant's code and tools run here in Node (scripts/test/situation.mjs); only the model runs in Chrome, on the GPU.
//   npm run dev   (another terminal)
//   node --experimental-strip-types --import ./scripts/test/register.mjs scripts/ai-situations.mjs [--from 1] [--to 100] [--only word] [--show]
// The model must already be in .cache/ai-e2e-profile (scripts/ai-e2e.mjs downloads it).
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SITUATIONS } from '../lib/ai/situations.data.mjs'
import { didIt, runSituation, wants } from './test/situation.mjs'

const root = resolve(import.meta.dirname, '..')
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : (process.argv[i + 1] ?? true) }
const show = process.argv.includes('--show')
const BASE = process.env.E2E_BASE ?? 'http://localhost:3000'
const seed = readFileSync(resolve(root, 'lib/auth/bootstrap.ts'), 'utf8')
const EMAIL = /email: '([^']+)'/.exec(seed)[1], PASS = /password: '([^']+)'/.exec(seed)[1]
const only = arg('only', '')
const chosen = SITUATIONS.map((s, i) => ({ ...s, n: i + 1 })).slice(Number(arg('from', 1)) - 1, Number(arg('to', SITUATIONS.length))).filter((s) => !only || s.say.toLowerCase().includes(String(only).toLowerCase()))

const ctx = await chromium.launchPersistentContext(resolve(root, '.cache/ai-e2e-profile'), {
  executablePath: '/usr/bin/google-chrome', headless: true, viewport: { width: 1280, height: 860 },
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'],
})
let bad = 0
try {
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  page.setDefaultTimeout(20_000)
  await page.goto(`${BASE}/login`)
  await page.waitForURL(/\/notebook/, { timeout: 5000 }).catch(() => {})
  if (!/\/notebook/.test(page.url())) {
    await page.getByPlaceholder('you@institution.edu').fill(EMAIL)
    await page.locator('input[type=password]').fill(PASS)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(/\/notebook/, { timeout: 30_000 })
  }
  await page.waitForTimeout(1500)
  if (!(await page.evaluate(() => !!window.__ai))) await page.getByRole('button', { name: 'Assistant' }).first().click()
  await page.waitForFunction(() => window.__ai)
  const accel = await page.evaluate(async (tier) => { window.__ai.useEnginePrefs.setState({ backend: 'device', tier }); await window.__ai.localEngine.ensure(tier); return window.__ai.useEngine.getState().accel }, arg('tier', 'standard'))
  console.log(`model ready on ${accel}`)
  const chat = (req) => page.evaluate(({ req, tier }) => window.__ai.localEngine.chat(req, tier), { req: { messages: req.messages, tools: req.tools, toolChoice: req.toolChoice, maxTokens: req.maxTokens }, tier: arg('tier', 'standard') })
  for (const s of chosen) {
    const t0 = Date.now()
    const r = await runSituation(s, chat).catch((e) => ({ crash: String(e), tools: [], done: [], reply: '' }))
    const why = r.crash ?? (!didIt(s, r) ? `went to ${r.lane} ${r.tools.map((t) => t.name).join(',')}, not ${wants(s).join('/')}`
      : s.reply && !s.reply.test(r.reply) ? 'the reply does not say it'
      : s.never?.test(r.reply) ? 'the reply has something it must not'
      : wants(s).some((w) => w === 'simulate') && r.lane === 'simulate' && !r.data.script ? 'no simulation came out'
      : r.lane === 'edit' && !r.data.editPlan ? 'no change came out'
      : r.lane === 'act' && !r.tools.some((t) => t.ok) ? 'every tool failed'
      : !(r.reply.trim() || r.tools.length) ? 'empty reply' : null)
    if (why) bad++
    console.log(`${why ? '✖' : '✔'} ${s.n}. ${s.say.slice(0, 76)}  [${r.lane}, ${((Date.now() - t0) / 1000).toFixed(1)}s]${why ? `\n     ${why}` : ''}`)
    if (why || show) console.log(`     ${(r.tools.map((t) => `${t.name}(${JSON.stringify(t.args)}) ${t.ok ? 'ok' : 'failed'}: ${t.summary}`).join(' | ') + ' ' + r.reply + (r.data?.editPlan ? ' PLAN ' + JSON.stringify(r.data.editPlan) : '')).replace(/\s+/g, ' ').slice(0, Number(arg('chars', 420)))}`)
  }
  console.log(`${chosen.length - bad} of ${chosen.length} right`)
} finally {
  await ctx.close()
}
process.exit(bad ? 1 : 0)
