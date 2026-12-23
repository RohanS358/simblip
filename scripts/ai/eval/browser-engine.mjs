// The app's real on-device engine (lib/ai/engine/local.ts: wllama, WebGPU) in Chrome, without the app around it: a small page on
// a port of its own that loads the same model file from disk. No login, no shared browser profile, nothing downloaded.
//   EVAL_MODELS   folder with the GGUF files named in lib/ai/engine/catalog.ts (default .cache/models)
import { execFileSync } from 'node:child_process'
import { createReadStream, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const root = resolve(import.meta.dirname, '../../..')

export async function browserEngine(tier = 'standard') {
  const models = process.env.EVAL_MODELS ?? join(root, '.cache/models'), dir = join(root, 'node_modules/.cache/simblip-tests')
  mkdirSync(dir, { recursive: true })
  const src = join(dir, `engine-page-${process.pid}.ts`), out = src.replace('.ts', '.js')
  writeFileSync(src, `import { localEngine } from '@/lib/ai/engine/local'\nimport { useEngine } from '@/lib/ai/engine/store'\nObject.assign(window, { localEngine, useEngine })`)
  execFileSync('npx', ['esbuild', src, '--bundle', '--format=esm', `--outfile=${out}`, `--alias:@=${root}`, '--define:process.env.NODE_ENV="production"', '--log-level=error'], { cwd: root, stdio: 'pipe' })
  const code = readFileSync(out, 'utf8').replaceAll('https://huggingface.co/', '/models/').replace(/return `\/models\//, 'return `${location.origin}/models/').replace(/`\/models\/\$/g, '`${location.origin}/models/$')
  const server = createServer((req, res) => {
    const head = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' }
    const send = (type, body) => (res.writeHead(200, { ...head, 'Content-Type': type }), res.end(body))
    const path = req.url.split('?')[0]
    if (path === '/') return send('text/html', '<!doctype html><script>globalThis.process = { env: {} }</script><script type="module" src="/engine.js"></script>')
    if (path === '/engine.js') return send('text/javascript', code)
    const file = path.startsWith('/models/') ? join(models, basename(path)) : path.startsWith('/vendor/') && !path.includes('..') ? join(root, 'public', path) : null
    let size
    try { size = statSync(file).size } catch { return void (res.writeHead(404, head), res.end()) }
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? ''), a = range ? Number(range[1]) : 0, b = range?.[2] ? Number(range[2]) : size - 1
    res.writeHead(range ? 206 : 200, { ...head, 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream', 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', ...(range ? { 'Content-Range': `bytes ${a}-${b}/${size}` } : {}) })
    if (req.method === 'HEAD') return void res.end()
    createReadStream(file, { start: a, end: b }).pipe(res)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'simblip-eval-')), { executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'] })
  const page = ctx.pages()[0]
  page.setDefaultTimeout(180_000)
  await page.goto(`http://localhost:${server.address().port}/`)
  await page.waitForFunction(() => window.localEngine)
  const accel = await page.evaluate(async (t) => { await window.localEngine.ensure(t, undefined, true); return window.useEngine.getState().accel }, tier)
  console.log(`on-device model ready on ${accel}`)
  return {
    accel,
    async chat(req) {
      const id = Math.random().toString(36).slice(2), stop = () => void page.evaluate((k) => window[k]?.abort(), id).catch(() => {})
      req.signal?.addEventListener('abort', stop)
      try {
        return await page.evaluate(async ({ id, req, tier }) => { const ctl = (window[id] = new AbortController()); try { const r = await window.localEngine.chat({ ...req, signal: ctl.signal }, tier); return { ...r, tokens: null } } finally { delete window[id] } }, { id, tier, req: { messages: req.messages, tools: req.tools, toolChoice: req.toolChoice, maxTokens: req.maxTokens } })
      } finally { req.signal?.removeEventListener('abort', stop) }
    },
    close: () => { void ctx.close(); server.close() },
  }
}
