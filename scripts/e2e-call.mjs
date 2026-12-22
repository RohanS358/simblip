// E2E: a hands-free voice call in the REAL app. Chrome's fake microphone plays a recorded question; the call must hear it,
// transcribe it on the device, send it, and speak the answer back.
// Signs in with the local dev operator seed (lib/auth/bootstrap.ts); dev servers only.
//   npm run dev   (other terminal)   node scripts/e2e-call.mjs --audio question.wav [--headed]
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : (process.argv[i + 1] ?? true) }
const AUDIO = resolve(arg('audio', ''))
const OUT = resolve(arg('out', '.cache/e2e-call')); mkdirSync(OUT, { recursive: true })
const BASE = process.env.E2E_BASE ?? 'http://localhost:3000'
const seed = readFileSync(resolve(root, 'lib/auth/bootstrap.ts'), 'utf8')
const EMAIL = /email: '([^']+)'/.exec(seed)[1], PASS = /password: '([^']+)'/.exec(seed)[1]

const ctx = await chromium.launchPersistentContext(resolve(root, '.cache/ai-e2e-profile'), {
  executablePath: '/usr/bin/google-chrome', headless: !arg('headed', false), viewport: { width: 1360, height: 860 },
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${AUDIO}%noloop`],
})
await ctx.grantPermissions(['microphone'], { origin: BASE })
const page = ctx.pages()[0] ?? (await ctx.newPage())
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && !/7437/.test(m.text()) && errors.push(m.text()))
page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.request().method()} ${r.url().slice(0, 120)}`))
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` })

await page.goto(`${BASE}/login`)
await page.waitForURL(/\/notebook/, { timeout: 6000 }).catch(() => {})
if (!/\/notebook/.test(page.url()) && (await page.getByPlaceholder('you@institution.edu').count())) {
  await page.getByPlaceholder('you@institution.edu').fill(EMAIL)
  await page.locator('input[type=password]').fill(PASS)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
await page.waitForURL(/\/notebook/, { timeout: 120_000 })
await page.evaluate(() => {
  const user = localStorage.getItem('simblip-active-user') ?? localStorage.getItem(Object.keys(localStorage).find((k) => /active-user/.test(k)) ?? '')
  localStorage.setItem(`simblip-consent${user ? ':' + user : ''}`, JSON.stringify({ state: { acceptedVersion: '2026-09-27', acceptedAt: new Date().toISOString(), analytics: false, storageNoticeSeen: true }, version: 0 }))
})
await page.reload()
const call = page.getByRole('button', { name: 'Start a voice call' })
await page.waitForTimeout(2000)
if (!(await call.count())) await page.getByRole('button', { name: 'Assistant' }).click()
await call.waitFor({ state: 'visible', timeout: 60_000 })
await call.click()

// Follow the call bar until it has heard, thought and spoken, or give up.
const seen = new Set()
const t0 = Date.now()
let heard = ''
while (Date.now() - t0 < Number(arg('max', 240)) * 1000) {
  const bar = page.getByRole('status').filter({ hasText: /Listening|Hearing|Got it|Thinking|Speaking/ }).first()
  const text = (await bar.textContent({ timeout: 1000 }).catch(() => '')) ?? ''
  const phase = /Speaking/.test(text) ? 'speaking' : /Thinking/.test(text) ? 'thinking' : /Got it/.test(text) ? 'transcribing' : /Hearing/.test(text) ? 'hearing' : /Listening/.test(text) ? 'listening' : ''
  if (phase && !seen.has(phase)) {
    seen.add(phase)
    console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${phase}  ${text.replace(/\s+/g, ' ').slice(0, 140)}`)
    await shot(`${seen.size}-${phase}`)
  }
  if (phase === 'thinking' && !heard) heard = text
  if (seen.has('speaking') && phase === 'listening') break
  await page.waitForTimeout(250)
}
console.log('last turn:', JSON.stringify(await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => /ai-chat/.test(x)); const t = k ? JSON.parse(localStorage.getItem(k)).state?.turns?.at(-1) : null; return t && { prompt: t.prompt?.slice(0, 60), status: t.status, intent: t.intent, message: t.message?.slice(0, 160), answer: t.answer?.slice(0, 160) } })))
console.log(seen.has('speaking') ? '✔ the call heard, answered and spoke' : `✖ phases reached: ${[...seen].join(' → ') || 'none'}`)
if (errors.length) console.log('page errors:\n  ' + errors.slice(0, 8).join('\n  '))
await ctx.close()
process.exit(seen.has('speaking') ? 0 : 1)
