// How long a student waits, measured in the REAL app with the REAL on-device model.
//   npm run dev   (another terminal, local mode)
//   node scripts/ai-speed.mjs [--tier lite|standard] [--gpu] [--threads 4] [--think 6] [--json] [--only explain|scene] [--limit s]
//
// Reports, per question: send → first word, send → done, prompt tokens actually read vs reused,
// and how long the page's main thread was blocked while the answer streamed.
// The model must already be in .cache/ai-e2e-profile (scripts/ai-e2e.mjs downloads it).

import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const has = (n) => process.argv.includes(`--${n}`)
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1] }
const BASE = process.env.E2E_BASE ?? 'http://localhost:3000'
const TIER = arg('tier', 'lite')
const THREADS = Number(arg('threads', 4)) // a student laptop, not a 24-core workstation
const THINK = Number(arg('think', 6)) // seconds spent typing the first question
const T0 = Date.now()
const step = (m) => { if (!has('json')) return; console.error(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${m}`) }
const seed = readFileSync(resolve(root, 'lib/auth/bootstrap.ts'), 'utf8')
const EMAIL = /email: '([^']+)'/.exec(seed)[1]
const PASS = /password: '([^']+)'/.exec(seed)[1]

const ctx = await chromium.launchPersistentContext(resolve(root, '.cache/ai-e2e-profile'), {
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  viewport: { width: 1280, height: 860 },
  args: ['--no-sandbox', ...(has('gpu') ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'] : [])],
})
try {
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  page.setDefaultTimeout(15_000)
  step('browser up')
  await page.addInitScript(({ threads, gpu }) => { window.__aiOpts = gpu ? {} : { nThreads: threads } }, { threads: THREADS, gpu: has('gpu') })
  await page.goto(`${BASE}/login`)
  await page.waitForTimeout(1500)
  if (await page.getByPlaceholder('you@institution.edu').count()) {
    await page.getByPlaceholder('you@institution.edu').fill(EMAIL)
    await page.locator('input[type=password]').fill(PASS)
    await page.getByRole('button', { name: 'Sign in' }).click()
  }
  await page.waitForURL(/\/notebook/, { timeout: 60_000 })
  step('signed in')
  await page.evaluate(() => {
    const user = localStorage.getItem(Object.keys(localStorage).find((k) => /active-user/.test(k)) ?? '')
    localStorage.setItem(`simblip-consent${user ? ':' + user : ''}`, JSON.stringify({ state: { acceptedVersion: '2026-09-27', acceptedAt: new Date().toISOString(), analytics: false, storageNoticeSeen: true }, version: 0 }))
  })
  await page.reload()
  await page.getByText('Welcome', { exact: true }).first().click({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  if (await page.getByRole('button', { name: 'Expand sidebar' }).count()) await page.getByRole('button', { name: 'Expand sidebar' }).click()
  step('page open')
  await page.waitForTimeout(500)
  const box = page.locator('textarea').last()
  if (!(await page.evaluate(() => !!window.__ai))) await page.getByRole('button', { name: 'Assistant' }).first().click()
  await page.waitForFunction(() => window.__ai, null, { timeout: 30_000 })
  await box.waitFor({ state: 'visible', timeout: 30_000 })
  if (await page.getByRole('button', { name: 'Clear conversation' }).count()) await page.getByRole('button', { name: 'Clear conversation' }).click()

  await page.evaluate((tier) => {
    const { localEngine, useEnginePrefs } = window.__ai
    useEnginePrefs.setState({ backend: 'device', tier })
    const log = (window.__speed = { calls: [], long: 0 })
    new PerformanceObserver((l) => { for (const e of l.getEntries()) log.long += e.duration }).observe({ type: 'longtask' })
    const chat = localEngine.chat.bind(localEngine)
    localEngine.chat = async (req, t) => {
      const c = { start: performance.now(), chars: req.messages.reduce((n, m) => n + m.content.length, 0), warm: req.maxTokens === 1 }
      log.calls.push(c)
      const r = await chat({ ...req, onToken: (x) => { c.first ??= performance.now(); req.onToken?.(x) } }, t)
      c.end = performance.now(); c.out = r.content.length; c.tps = r.tokensPerSec; c.usage = r.usage ?? null
      return r
    }
  }, TIER)

  step('panel ready')
  const rows = []
  const ask = async (label, text, think) => {
    await box.click()
    await box.pressSequentially(text, { delay: Math.max(5, (think * 1000) / text.length) })
    const n = await page.evaluate(() => { window.__speed.long = 0; return window.__speed.calls.filter((c) => !c.warm).length })
    const t0 = await page.evaluate(() => performance.now())
    await page.keyboard.press('Enter')
    await page.waitForFunction((n) => { const c = window.__speed.calls.filter((c) => !c.warm)[n]; return c?.end }, n, { timeout: Number(arg('limit', 60)) * 1000, polling: 100 }).catch(async (e) => {
      console.error(await page.evaluate(() => { const { caps, patch, ...st } = window.__ai.useEngine.getState(); return JSON.stringify({ st, prefs: window.__ai.useEnginePrefs.getState(), calls: window.__speed.calls }) }))
      console.error((await page.locator('body').innerText()).slice(-700))
      throw e
    })
    const r = await page.evaluate((n) => ({ c: window.__speed.calls.filter((c) => !c.warm)[n], long: window.__speed.long, accel: window.__ai.useEngine.getState().accel }), n)
    rows.push({ label, firstWord: +((r.c.first - t0) / 1000).toFixed(2), done: +((r.c.end - t0) / 1000).toFixed(2), promptChars: r.c.chars, outChars: r.c.out, tps: r.c.tps && +r.c.tps.toFixed(1), usage: r.c.usage, blockedMs: Math.round(r.long), accel: r.accel })
    step(JSON.stringify(rows.at(-1)))
    await page.waitForTimeout(700)
  }
  const only = arg('only', 'explain')
  if (only === 'explain') await ask('first question (cold)', "In two sentences, what is Ohm's law?", THINK)
  if (only === 'explain') await ask('second question', 'In two sentences, define electrical power.', 2)
  if (only === 'scene') await ask('scene', 'Simulate a mass on a damped spring with a graph of its position', 2)
  if (has('json')) console.log(JSON.stringify(rows))
  else console.table(rows.map(({ usage, ...r }) => ({ ...r, read: usage?.read, reused: usage?.reused })))
} finally {
  await ctx.close()
}
