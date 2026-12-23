// WATCH the hundred of lib/ai/calls.data.mjs: a visible Playwright browser opens the app and starts a real voice call. Each
// question is spoken into the microphone path, heard by the real speech recogniser, answered by the real on-device model, read
// aloud, and shown as a running simulation; the next question cuts in once the answer is there, as a student would.
// Then the typed ones go into the message box. Judged on what was said and what is on the page.
//   npm run dev  (another terminal)   npm run ai-tts is not needed: the questions are voiced once into .cache/ai-calls
//   node --experimental-strip-types --import ./scripts/test/register.mjs scripts/ai-calls.mjs [--from 1] [--to 100] [--n 3,4] [--headless]
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CALLS, TYPED } from '../lib/ai/calls.data.mjs'
import { PAGES } from './test/situation.mjs'
import { bundle } from './test/bundle.mjs'
const { demoFor } = await bundle("export { demoFor } from '@/lib/ai/demos'", 'watch-demos')

const root = resolve(import.meta.dirname, '..')
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : (process.argv[i + 1] ?? true) }
const BASE = process.env.E2E_BASE ?? 'http://localhost:3000'
const OUT = resolve(root, '.cache/ai-calls'); mkdirSync(`${OUT}/voice`, { recursive: true })
const seed = readFileSync(resolve(root, 'lib/auth/bootstrap.ts'), 'utf8')
const EMAIL = /email: '([^']+)'/.exec(seed)[1], PASS = /password: '([^']+)'/.exec(seed)[1]
const picked = String(arg('n', '')).split(',').filter(Boolean).map(Number)
const all = [...CALLS.map((s) => ({ ...s, voice: true })), ...TYPED].map((s, i) => ({ ...s, n: i + 1 }))
const chosen = all.filter((s) => (picked.length ? picked.includes(s.n) : s.n >= Number(arg('from', 1)) && s.n <= Number(arg('to', 100))))

// Voice the questions, in a few different voices, with the dev machine's Kokoro.
const clip = (s) => `${OUT}/voice/${s.n}.wav`
const missing = chosen.filter((s) => s.voice && !existsSync(clip(s)))
if (missing.length) {
  writeFileSync(`${OUT}/say.py`, `import json,sys,soundfile as sf
from kokoro_onnx import Kokoro
k=Kokoro(sys.argv[1]+'/kokoro-v1.0.onnx',sys.argv[1]+'/voices-v1.0.bin')
V=['am_michael','af_sarah','bm_george','bf_emma','am_adam']
for n,t in json.load(sys.stdin):
    a,sr=k.create(t,voice=V[n%5]); sf.write(f'{sys.argv[2]}/{n}.wav',a,sr,subtype='PCM_16')
`)
  execFileSync(resolve(root, '.cache/tts-venv/bin/python'), ['-I', `${OUT}/say.py`, resolve(root, '.cache/tts'), `${OUT}/voice`], { input: JSON.stringify(missing.map((s) => [s.n, s.say])) })
}

const ctx = await chromium.launchPersistentContext(resolve(root, '.cache/ai-e2e-profile'), {
  executablePath: '/usr/bin/google-chrome', headless: process.argv.includes('--headless'), viewport: null,
  args: ['--no-sandbox', '--start-maximized', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'],
})
const page = ctx.pages()[0] ?? (await ctx.newPage())
page.setDefaultTimeout(20_000)
// The microphone: a quiet room, into which questions are played.
await page.addInitScript(() => {
  let ac, out
  navigator.mediaDevices.getUserMedia = async () => {
    ac = new AudioContext(); await ac.resume(); out = ac.createMediaStreamDestination()
    const room = ac.createBufferSource(), b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() - 0.5) * 0.004
    room.buffer = b; room.loop = true; room.connect(out); room.start()
    return out.stream
  }
  window.__speak = async (b64) => {
    const buf = await ac.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer)
    const s = ac.createBufferSource(); s.buffer = buf; s.connect(out); s.start()
    await new Promise((r) => (s.onended = r))
  }
})
const errors = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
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
    // The same page every time, rather than one more tab per run.
    const there = await runTool('page.open', home ? { id: home } : { name: 'AI calls' }, activeContext())
    if (!there.ok) await runTool('page.create', { name: 'AI calls' }, activeContext())
    await localEngine.ensure('standard')
    return activeContext().pageId
  }, home)
}
/** A clean page (or the spring), and an empty conversation. */
const fresh = (script = '') => page.evaluate(async ({ home, script }) => {
  const { runTool, activeContext, useAiChat, useDocStore } = window.__ai
  await runTool('scene.reset', {}, activeContext())
  const st = useDocStore.getState()
  st.removeObjects(home, Object.keys(st.pages[home]?.objects ?? {}))
  useAiChat.setState({ turns: [] })
  if (script) await runTool('scene.script', { script }, activeContext())
}, { home, script })
const phase = () => page.evaluate(() => window.__ai.useCall.getState().phase)
const pageJson = () => page.evaluate((home) => JSON.stringify(window.__ai.useDocStore.getState().pages[home]), home)

/** Whose simulation is it? */
const made = (s, r) => (demoFor(s.say)?.script === r.script || demoFor(r.heard)?.script === r.script ? ' (same as the example)' : ' (own)')
const words = (t) => t.trim().split(/\s+/).length
const took = []
let bad = 0
try {
  await open()
  console.log(`model on ${await page.evaluate(() => window.__ai.useEngine.getState().accel)}; ${chosen.length} to try`)
  for (const s of chosen) {
    const t0 = Date.now()
    let why = '', heard = '', r = null, waited = 0, built = 0
    try {
      if (!s.voice) {
        if ((await phase()) !== 'off') await page.getByRole('button', { name: 'End call' }).click()
        await fresh(s.page ? PAGES[s.page] : '')
        await box.click(); await box.fill('')
        await box.pressSequentially(s.say, { delay: 8 })
        await page.keyboard.press('Enter')
        await page.waitForFunction(() => { const t = window.__ai.useAiChat.getState().turns; return t.length > 0 && t.at(-1).status !== 'streaming' && !t.at(-1).sceneComing }, null, { timeout: 90_000, polling: 100 })
        const apply = page.getByRole('button', { name: 'Apply', exact: true })
        if (await apply.count()) { await apply.last().click(); await page.waitForTimeout(300) }
      } else {
        if ((await phase()) === 'off') { await page.getByRole('button', { name: 'Start a voice call' }).click(); await page.waitForFunction(() => window.__ai.useCall.getState().phase === 'listening') }
        if (!s.then) await fresh()
        const turns = await page.evaluate(() => window.__ai.useAiChat.getState().turns.length)
        await page.waitForTimeout(400)
        await page.evaluate((b) => window.__speak(b), readFileSync(clip(s)).toString('base64'))
        const asked = Date.now()
        await page.waitForFunction((n) => { const t = window.__ai.useAiChat.getState().turns; return t.length > n && t.at(-1).status !== 'streaming' }, turns, { timeout: 45_000, polling: 60 })
        // Heard: the answer starts to sound (a plain tool turn may say nothing), and is left to play for a moment.
        await page.waitForFunction(() => { const c = window.__ai.useCall.getState(); return (c.phase === 'speaking' && c.sounding) || c.phase === 'listening' }, null, { timeout: 25_000, polling: 60 })
        waited = (Date.now() - asked) / 1000
        // With a simulation, listen until it is pointed at: that is the moment it must be worth looking at.
        await page.waitForFunction(() => { const c = window.__ai.useCall.getState(); return !window.__ai.useAiChat.getState().turns.at(-1).sceneComing || c.phase === 'off' }, null, { timeout: 40_000, polling: 80 })
        built = (Date.now() - asked) / 1000
        if (await page.evaluate(() => /On your page:/.test(window.__ai.useAiChat.getState().turns.at(-1).answer ?? ''))) await page.waitForFunction(() => { const c = window.__ai.useCall.getState(); return /^On your page:/.test(c.caption) || c.phase === 'listening' }, null, { timeout: 45_000, polling: 80 })
        await page.waitForTimeout(1800)
      }
      r = await page.evaluate(() => { const t = window.__ai.useAiChat.getState().turns.at(-1); return { heard: t.prompt, intent: t.intent, status: t.status, script: t.script ?? '', tools: t.toolSteps ?? [], reply: t.answer || t.message || '' } })
      heard = r.heard
      const now = await pageJson()
      const objects = Object.keys(JSON.parse(now).objects).length
      why = r.status === 'error' ? `it ended in an error: ${r.reply.slice(0, 120)}`
        : s.reply && !s.reply.test(r.reply) ? 'the answer does not say it'
        : s.voice && /[$\\]|\*\*|^#|\bGiven:/m.test(r.reply) ? 'the answer has symbols that cannot be spoken'
        : s.voice && words(r.reply) > 110 ? `too long to listen to: ${words(r.reply)} words`
        : s.shows && !s.shows.test(r.script) ? 'the wrong simulation, or none'
        : s.shows === false && r.script ? 'a simulation nobody needs'
        : s.voice && s.shows && !s.then && !objects ? 'the simulation is not on the page'
        : s.changes && !s.changes.test(now) ? 'the page did not change as asked'
        : s.gone?.test(now) ? 'it is still there'
        : s.tool && !r.tools.some((t) => t.name === s.tool && t.ok) ? `did not do it (${r.tools.map((t) => t.name).join() || r.intent})` : ''
    } catch (e) { why = `${String(e).split('\n')[0]} (${JSON.stringify(await page.evaluate(() => { const { set, ...c } = window.__ai.useCall.getState(); return { ...c, turns: window.__ai.useAiChat.getState().turns.map((t) => [t.prompt, t.status, t.sceneComing]) } }).catch(() => 'gone'))})` }
    // The browser is gone (closed, or out of memory): say so once, rather than fail everything after it.
    if (page.isClosed() || !ctx.browser()?.isConnected() && ctx.pages().length === 0) { console.log(`STOPPED at ${s.n}: the browser closed`); process.exit(2) }
    if (why) bad++
    if (waited) took.push(waited)
    await page.screenshot({ path: `${OUT}/${s.n}.png` }).catch(() => {})
    console.log(`${why ? '✖' : '✔'} ${s.n}. ${s.say.slice(0, 80)}  [${waited ? `${waited.toFixed(1)}s to the first word${built && r?.script ? `, simulation at ${built.toFixed(1)}s${made(s, r)}` : ''}` : `${((Date.now() - t0) / 1000).toFixed(1)}s`}]${why ? `\n     ${why}` : ''}`)
    if (heard && heard.toLowerCase().replace(/[^a-z0-9]/g, '') !== s.say.toLowerCase().replace(/[^a-z0-9]/g, '')) console.log(`     heard: ${heard}`)
    if (r) console.log(`     ${r.reply.replace(/\s+/g, ' ').slice(0, Number(arg('chars', 420)))}`)
    if (r?.script) writeFileSync(`${OUT}/${s.n}.js`, r.script)
    if (why.includes('Timeout')) await open()
  }
  took.sort((a, b) => a - b)
  console.log(`${chosen.length - bad} of ${chosen.length} right${took.length ? `; first word after ${took[took.length >> 1].toFixed(1)} s (median), ${took.at(-1).toFixed(1)} s at worst` : ''}`)
  if (errors.length) console.log(`page errors: ${[...new Set(errors)].slice(0, 5).join(' | ')}`)
} finally {
  if ((await phase().catch(() => 'off')) !== 'off') await page.getByRole('button', { name: 'End call' }).click().catch(() => {})
  await ctx.close()
}
process.exit(bad ? 1 : 0)
