// The properties that make the on-device assistant fast. Each is easy to break without anything looking wrong: the answer
// is the same, it just takes half a minute longer. Real timings: node scripts/ai-speed.mjs
// Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bundle } from '../../scripts/test/bundle.mjs'

const { runAi, warmPrompt, sceneCard, FULL, LocalEngine, useEngine, useEnginePrefs, waitLabel, speechDevice, MODELS, modelUrl } = await bundle(
  `export { runAi, warmPrompt } from '@/lib/ai/run'
export { sceneCard, SIMSCRIPT_SYSTEM_PROMPT as FULL } from '@/lib/ai/simscript-corpus'
export { LocalEngine } from '@/lib/ai/engine/local'
export { speechDevice } from '@/lib/ai/engine/speech-device'
export { useEngine, useEnginePrefs, waitLabel } from '@/lib/ai/engine/store'
export { MODELS, modelUrl } from '@/lib/ai/engine/catalog'`,
  'speed'
)

/** The exact messages a request puts in front of the model on the device. */
async function sent(req) {
  let messages
  const g = { name: 'spy', generate: async (system, user, _t, shots) => { messages ??= [{ role: 'system', content: system }, ...(shots ?? []), { role: 'user', content: user }]; return 'var b = create("battery", {V: 9});' } }
  await runAi(req, { compact: true, streaming: true, emit: () => {}, script: async () => g, explain: async () => g })
  return messages
}
const page = { pageDigest: 'Page: “Ohm”. A battery and a resistor.', pageLabel: 'Ohm' }
const q1 = { prompt: 'What is resistance?', answer: 'Opposition to current.' }

test('what is read ahead is exactly what is sent, or the reading is wasted', async () => {
  for (const req of [
    { prompt: 'Explain what resistance is', ...page, history: [q1] },
    { prompt: 'Explain what resistance is' },
    { prompt: 'Simulate a 3 kg mass on a damped spring with a length slider', shots: 2, ...page, pageContext: { variables: [{ name: 'k', expr: '25' }], objectCount: 3 } },
  ]) assert.deepEqual(warmPrompt(req), await sent(req))
})

test('a follow-up only adds to the end of the previous prompt', async () => {
  const first = await sent({ prompt: q1.prompt, ...page })
  const second = await sent({ prompt: 'and what is its unit?', ...page, history: [q1] })
  assert.deepEqual(second.slice(0, first.length), first)
  assert.deepEqual(second.slice(first.length).map((m) => m.content), [q1.answer, 'and what is its unit?'])
})

test('nothing is read ahead when no model will be asked', () => {
  assert.equal(warmPrompt({ prompt: 'hello' }), null)
})

test('the scene card is trimmed only for plainly physical requests', () => {
  const circuit = sceneCard('Simulate a voltage divider with two resistors')
  assert.ok(circuit.length < FULL.length / 2)
  for (const kept of ['OUTPUT RULES', 'KINDS (create)', 'ANCHORS (connect)', 'CHANNELS for graph.plot']) assert.ok(circuit.includes(kept), kept)
  assert.equal(sceneCard('show me something interesting about history'), FULL)
  assert.ok(sceneCard('simulate a mass on a spring').includes('MAKING A SCENE ACTUALLY MOVE'))
  assert.ok(sceneCard('RC circuit as a block diagram').includes('BLOCK DIAGRAMS'))
  assert.ok(sceneCard('a ball falling with moon gravity').includes('\nVARIABLES'))
  assert.ok(sceneCard('current worth of an investment').includes('CASH FLOW'))
  assert.ok(sceneCard('sort a queue of blocks').includes('DSA LAB'))
})

/** A wllama that reads slowly, one progress chunk at a time, and honours abort between them. */
function slow({ loadMs = 0 } = {}) {
  const log = []
  const w = {
    cacheManager: { list: async () => [{ size: MODELS.lite.sizeMB * 1e6, metadata: { originalURL: modelUrl(MODELS.lite) } }] },
    async loadModelFromUrl(_u, p) { await new Promise((r) => setTimeout(r, loadMs)); if (p.signal?.aborted) throw new Error('load aborted') },
    async createChatCompletion(p) {
      const c = { text: p.messages.at(-1).content, end: 'running' }
      log.push(c)
      return (async function* () {
        for (let i = 1; i <= 20; i++) {
          await new Promise((r) => setTimeout(r, p.max_tokens === 1 ? 10 : 0))
          if (p.abortSignal?.aborted) { c.end = 'aborted'; throw new Error('aborted') }
          yield { choices: [], prompt_progress: { total: 20, processed: i } }
        }
        c.end = 'done'
        yield { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }
      })()
    },
    async exit() {},
  }
  return { log, engine: new LocalEngine(async () => w) }
}
const ask = (content) => [{ role: 'user', content }]

test('a real question interrupts reading ahead, and reading ahead shows no activity', async () => {
  const { log, engine } = slow()
  await engine.ensure('lite')
  const warm = engine.warm(ask('draft'), 'lite')
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(useEngine.getState().state, 'ready')
  assert.equal(useEngine.getState().prefill, null)
  assert.equal((await engine.chat({ messages: ask('real') }, 'lite')).content, 'ok')
  assert.equal(await warm, false)
  assert.deepEqual(log.map((c) => c.end), ['aborted', 'done'])
  await engine.release()
})

test('a question that arrives while the model is still loading does not cancel the load', async () => {
  const { engine } = slow({ loadMs: 40 })
  const warm = engine.warm(ask('draft'), 'lite')
  await new Promise((r) => setTimeout(r, 10))
  assert.equal((await engine.chat({ messages: ask('real') }, 'lite')).content, 'ok')
  await warm
  await engine.release()
})

test('the same prompt is not read ahead twice, until the model is unloaded', async () => {
  const { log, engine } = slow()
  assert.equal(await engine.warm(ask('draft'), 'lite'), true)
  assert.equal(await engine.warm(ask('draft'), 'lite'), true)
  assert.equal(log.length, 1)
  await engine.release()
  await engine.warm(ask('draft'), 'lite')
  assert.equal(log.length, 2)
  await engine.release()
})

test('the service worker leaves the downloaded AI models alone', async () => {
  const on = {}, deleted = []
  const names = ['simblip-v0', 'simblip-v1', 'simblip-static-v1', 'transformers-cache', 'kokoro-voices', 'wllama']
  const caches = { keys: async () => names, delete: async (k) => deleted.push(k) }
  const self = { addEventListener: (n, f) => (on[n] = f), clients: { claim() {} }, skipWaiting() {} }
  new Function('self', 'caches', readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'))(self, caches)
  let work
  on.activate({ waitUntil: (p) => (work = p) })
  await work
  assert.deepEqual(deleted, ['simblip-v0'])
})

test('the speech models leave the GPU to the assistant', async () => {
  useEnginePrefs.setState({ backend: 'auto', downloaded: ['standard'] })
  assert.equal(await speechDevice(), 'wasm')
})

test('waiting always says what for', () => {
  assert.equal(waitLabel({ state: 'loading', prefill: null }), 'Loading the model…')
  assert.equal(waitLabel({ state: 'generating', prefill: 0.42 }), 'Reading your request… 42%')
  assert.equal(waitLabel({ state: 'generating', prefill: null }), 'Thinking…')
})

test('live words come from the quick speech model, one pass at a time', async () => {
  const src = readFileSync(new URL('./speech.ts', import.meta.url), 'utf8')
  const worker = readFileSync(new URL('./speech.worker.ts', import.meta.url), 'utf8')
  assert.match(src, /rec\.start\(SLICE_MS\)/, 'without slices there is no audio to read until the recording ends')
  assert.match(src, /onProgress, true\)\.catch/, 'live passes must ask for the quick model')
  assert.match(src, /queue\.then\(\(\) => transcribeNow/, 'the worker holds one session: overlapping passes corrupt each other')
  assert.match(worker, /live: \{ id: 'onnx-community\/whisper-tiny\.en'/)
})

test('a call reads only what the question needs, and answers without building a scene', async () => {
  const long = { prompt: 'Explain resistance', answer: 'R '.repeat(400) }
  const req = { prompt: 'and what about resistance in series?', voice: true, ...page, history: [long, long, long] }
  const m = await sent(req)
  assert.ok(m.reduce((n, x) => n + x.content.length, 0) < 1600, 'reading is silence on the line')
  assert.ok(!JSON.stringify(m).includes(page.pageDigest))
  assert.ok(JSON.stringify(await sent({ ...req, prompt: 'what does this circuit do?' })).includes('A battery and a resistor'))
  assert.deepEqual(warmPrompt(req), m)
})
