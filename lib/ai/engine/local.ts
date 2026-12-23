'use client'

// The on-device engine: llama.cpp in WebAssembly (wllama v3), WebGPU when the
// browser has it, CPU otherwise. The model file is fetched once, kept in the
// browser's own storage, and loaded on demand; nothing a student types or
// draws leaves the device.
//
// This is the ONLY file that touches wllama. Everything above it sees
// ChatRequest/ChatReply and the SimScriptGenerator interface the existing
// pipeline already speaks — which is why generate → lint → repair needed no
// change to run here.

import type { SimScriptGenerator } from '@/lib/ai/generate'
import { GeneratorUnavailableError } from '@/lib/ai/generate'
import { MODELS, estimateRamMB, modelUrl, type Tier } from './catalog'
import { probeCapabilities } from './probe'
import { useEngine, useEnginePrefs } from './store'

// ── Minimal shape of wllama we rely on (also what tests fake) ───────────────

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  tool_call_id?: string
}

export interface ToolDef {
  type: 'function'
  function: { name: string; description?: string; parameters: Record<string, unknown> }
}

export interface ChatRequest {
  messages: ChatMessage[]
  tools?: ToolDef[]
  toolChoice?: 'auto' | 'required' | 'none'
  maxTokens?: number
  temperature?: number
  /** DISPLAY ONLY — fires as text arrives; never the authoritative output. */
  onToken?: (chunk: string) => void
  signal?: AbortSignal
  /** Reading ahead (see warm()): not shown as activity, and gives way to a real request. */
  background?: boolean
}

export interface ChatReply {
  content: string
  toolCalls: { id: string; name: string; arguments: string }[]
  tokensPerSec: number | null
  /** Prompt tokens the model had to READ for this reply, and how many it already had. Reading is most of the wait on a laptop. */
  usage?: { read: number; reused: number; readMs: number } | null
}

interface Chunk {
  choices: { delta: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason: string | null }[]
  timings?: { predicted_per_second?: number; prompt_n?: number; cache_n?: number; prompt_ms?: number }
  prompt_progress?: { total: number; processed: number }
}

export interface WllamaLike {
  cacheManager: { list(): Promise<{ name: string; size: number; metadata: { originalURL: string } }[]>; deleteMany(p: (e: { metadata: { originalURL: string } }) => boolean): Promise<void> }
  loadModelFromUrl(url: string, params?: Record<string, unknown>): Promise<void>
  createChatCompletion(params: Record<string, unknown>): Promise<AsyncIterable<Chunk>>
  isMultithread?(): boolean
  getNumThreads?(): number
  isSupportWebGPU?(): boolean
  exit(): Promise<void>
}

const WASM_PATH = '/vendor/wllama/wllama.wasm'

async function realFactory(): Promise<WllamaLike> {
  // Dynamic: the 10 MB runtime must not be in the bundle of anyone who never
  // opens the assistant.
  const { Wllama } = await import('@wllama/wllama/esm/index.js')
  return new Wllama({ default: WASM_PATH }, { allowOffline: true, suppressNativeLog: true }) as unknown as WllamaLike
}

/** Qwen3 may emit an empty think block; never show it. */
const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>\s*/g, '').replace(/^\s*<think>[\s\S]*$/, '')

/** Free memory after this long without a request. Weights stay on disk, so
 *  coming back costs seconds, not a download. */
const IDLE_MS = 10 * 60_000

export class LocalEngine {
  private w: WllamaLike | null = null
  private loaded: Tier | null = null
  private opening: Promise<void> | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private idle: ReturnType<typeof setTimeout> | undefined
  private warming: AbortController | null = null
  private warmed = ''

  constructor(private factory: () => Promise<WllamaLike> = realFactory, private idleMs = IDLE_MS) {}

  private async instance() {
    return (this.w ??= await this.factory())
  }

  /** Tiers whose file is completely in the browser cache. */
  async refreshCached(): Promise<Tier[]> {
    const w = await this.instance()
    const entries = await w.cacheManager.list().catch(() => [])
    const cached = (Object.keys(MODELS) as Tier[]).filter((t) => {
      const m = MODELS[t]
      const url = modelUrl(m)
      return entries.some((e) => e.metadata.originalURL === url && e.size >= m.sizeMB * 1e6 * 0.98)
    })
    useEngine.getState().patch({ cached })
    useEnginePrefs.getState().setDownloaded(cached)
    return cached
  }

  /** What this device can run. Cheap: does NOT load the runtime (the cache is
   *  only inspected on demand, see refreshCached). */
  async probe() {
    const caps = await probeCapabilities()
    const st = useEngine.getState()
    const hint = useEnginePrefs.getState().downloaded
    st.patch({ caps, cached: st.cached.length ? st.cached : hint, state: st.state === 'unknown' ? 'absent' : st.state })
    return caps
  }

  /**
   * Make `tier` ready: load into memory, and — only when `allowDownload` is
   * set, i.e. the user pressed Download — fetch it first. A model is 0.4–1.1 GB;
   * nothing may start that download as a side effect of a chat message, even
   * if the cache was cleared behind our back.
   */
  async ensure(tier: Tier, signal?: AbortSignal, allowDownload = false): Promise<void> {
    this.touch()
    if (this.loaded === tier && this.w) return
    if (this.opening) {
      await this.opening
      if (this.loaded === tier) return
    }
    this.opening = this.open(tier, signal, allowDownload).finally(() => {
      this.opening = null
    })
    return this.opening
  }

  private async open(tier: Tier, signal: AbortSignal | undefined, allowDownload: boolean) {
    const store = useEngine.getState()
    const m = MODELS[tier]
    try {
      if (this.loaded && this.loaded !== tier) await this.release()
      let w = await this.instance()
      const wasCached = (await this.refreshCached()).includes(tier)
      if (!wasCached && !allowDownload) {
        throw new GeneratorUnavailableError(`The ${m.label} on-device model is not downloaded (${m.sizeMB} MB). Download it in the assistant, or switch to the server.`)
      }
      store.patch({ state: wasCached ? 'loading' : 'downloading', tier, progress: 0, error: null })
      const caps = useEngine.getState().caps ?? (await this.probe())
      const base = {
        n_ctx: m.nCtx,
        // Without jinja the chat template is applied WITHOUT the tool definitions: the
        // model never sees its tools and just talks (measured: a measurement question
        // got an invented "2.25 m/s" with tool_choice 'required' set).
        jinja: true,
        useCache: true,
        signal,
        progressCallback: ({ loaded, total }: { loaded: number; total: number }) =>
          useEngine.getState().patch({ progress: total ? loaded / total : 0 }),
        // Threads need cross-origin isolation (SharedArrayBuffer). Leave a core for the
        // page: the simulation runs on the main thread at up to 120 Hz.
        ...(caps.isolated ? { n_threads: Math.max(2, Math.min(8, caps.cores - 1)) } : {}),
        // No REAL GPU → say so: otherwise llama.cpp offloads to whatever adapter
        // exists, including a software one that is slower than the CPU build.
        // And read the prompt in small batches: a read can only be interrupted between batches, and at ~40 tok/s the
        // default 512 holds the next question up for 13 s. 64 costs ~7% of reading speed (measured).
        ...(caps.webgpu ? { n_batch: 256, n_ubatch: 256 } : { n_gpu_layers: 0, n_batch: 64, n_ubatch: 64 }),
      }
      // Dev knobs (window.__aiOpts) so speed can be MEASURED per configuration.
      const dev = (globalThis as { __aiOpts?: { quantKV?: boolean; nCtx?: number; nGpuLayers?: number; nThreads?: number; nBatch?: number; nUbatch?: number } }).__aiOpts ?? {}
      const tuned = { ...base, ...(dev.nCtx ? { n_ctx: dev.nCtx } : {}), ...(dev.nGpuLayers !== undefined ? { n_gpu_layers: dev.nGpuLayers } : {}), ...(dev.nThreads ? { n_threads: dev.nThreads } : {}), ...(dev.nBatch ? { n_batch: dev.nBatch } : {}), ...(dev.nUbatch ? { n_ubatch: dev.nUbatch } : {}) }
      try {
        // 8-bit KV cache halves the second-biggest memory cost.
        if (dev.quantKV === false) throw new Error('quantised KV disabled')
        await w.loadModelFromUrl(modelUrl(m), { ...tuned, flash_attn: true, cache_type_k: 'q8_0', cache_type_v: 'q8_0' })
      } catch (e) {
        if (signal?.aborted) throw e
        // Some backends (older GPUs) lack quantised-KV kernels: retry plain. On a fresh engine: one that failed part-way refuses
        // to start again ("Module is already initialized"), which hid the first error and made this retry useless.
        w = await this.renew()
        await w.loadModelFromUrl(modelUrl(m), tuned)
      }
      this.loaded = tier
      const downloaded = Array.from(new Set([...useEngine.getState().cached, tier]))
      useEnginePrefs.getState().setDownloaded(downloaded)
      useEngine.getState().patch({
        state: 'ready',
        progress: 1,
        // The API existing is not an adapter existing: report the GPU only when
        // the probe found a real one, or the UI would claim acceleration it lacks.
        accel: caps.webgpu && w.isSupportWebGPU?.() ? 'webgpu' : 'cpu',
        threads: w.getNumThreads?.() ?? null,
        cached: downloaded,
      })
    } catch (e) {
      this.loaded = null
      // Never keep an engine whose load failed: every later question would fail with it until the page was reloaded.
      await this.discard()
      const aborted = signal?.aborted
      // Not downloaded is a state to act on, not a fault to report.
      const missing = e instanceof GeneratorUnavailableError
      useEngine.getState().patch({
        state: aborted || missing ? 'absent' : 'error',
        error: aborted || missing ? null : e instanceof Error ? e.message : String(e),
        progress: 0,
      })
      if (aborted) throw new GeneratorUnavailableError('Download cancelled.')
      if (missing) throw e
      throw new GeneratorUnavailableError(`Could not load the on-device model: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  private async discard() {
    const w = this.w
    this.w = null
    await w?.exit().catch(() => {})
  }

  private async renew() {
    await this.discard()
    return this.instance()
  }

  private touch() {
    clearTimeout(this.idle)
    this.idle = setTimeout(() => void this.release(), this.idleMs)
  }

  /** Free the model's memory. The downloaded file stays. */
  async release() {
    clearTimeout(this.idle)
    const w = this.w
    this.loaded = null
    this.warmed = ''
    if (w) await w.exit().catch(() => {})
    this.w = null // wllama instances are single-use after exit()
    const st = useEngine.getState()
    if (st.state === 'ready' || st.state === 'generating') st.patch({ state: 'unloaded', progress: 0 })
  }

  /** Delete a tier's file from the browser cache. */
  async remove(tier: Tier) {
    if (this.loaded === tier) await this.release()
    const w = await this.instance()
    const url = modelUrl(MODELS[tier])
    await w.cacheManager.deleteMany((e) => e.metadata.originalURL === url)
    await this.refreshCached()
    const st = useEngine.getState()
    if (st.tier === tier) st.patch({ state: 'absent', tier: null })
  }

  isReady() {
    return this.loaded !== null
  }

  /**
   * Read a prompt before it is asked, so the answer starts at once. The engine keeps what it has read and a real request
   * that begins the same way continues from there. A real request interrupts it, losing nothing already read.
   * False when it was interrupted or could not run; a warm-up never fails out loud.
   */
  async warm(messages: ChatMessage[], tier: Tier): Promise<boolean> {
    const key = tier + JSON.stringify(messages)
    if (key === this.warmed) return true
    this.warming?.abort()
    const ctl = (this.warming = new AbortController())
    try {
      await this.chat({ messages, maxTokens: 1, background: true, signal: ctl.signal }, tier)
      this.warmed = key
      return true
    } catch {
      return false
    } finally {
      if (this.warming === ctl) this.warming = null
    }
  }

  /** Stop reading ahead, so something more urgent (live dictation) gets the processor. What was read is kept. */
  stopWarming() {
    this.warming?.abort()
  }

  /** One chat completion. Requests are serialised: one model, one request. */
  chat(req: ChatRequest, tier?: Tier): Promise<ChatReply> {
    if (!req.background) this.warming?.abort()
    const run = async () => {
      const t = tier ?? this.loaded ?? useEngine.getState().tier
      if (!t) throw new GeneratorUnavailableError('The on-device model is not downloaded yet.')
      // An interrupted warm-up must not cancel the model LOAD: the real request needs it.
      await this.ensure(t, req.background ? undefined : req.signal)
      if (req.background && req.signal?.aborted) throw new Error('superseded')
      const w = await this.instance()
      const patch: ReturnType<typeof useEngine.getState>['patch'] = req.background ? () => {} : (p) => useEngine.getState().patch(p)
      patch({ state: 'generating' })
      try {
        const stream = await w.createChatCompletion({
          messages: req.messages,
          tools: req.tools,
          tool_choice: req.tools ? req.toolChoice ?? 'auto' : undefined,
          max_tokens: req.maxTokens ?? 700,
          temperature: req.temperature ?? 0.2,
          top_k: 40,
          top_p: 0.9,
          stream: true,
          cache_prompt: true,
          return_progress: true,
          // Qwen3 reasons at length by default; a tutor that thinks for 800
          // tokens before every answer is a tutor on a 4-core laptop nobody
          // waits for.
          chat_template_kwargs: { enable_thinking: false },
          abortSignal: req.signal,
        })
        let content = ''
        let shown = ''
        let tps: number | null = null
        let usage: ChatReply['usage'] = null
        const calls = new Map<number, { id: string; name: string; arguments: string }>()
        patch({ prefill: 0 })
        for await (const chunk of stream) {
          if (chunk.prompt_progress?.total) patch({ prefill: chunk.prompt_progress.processed / chunk.prompt_progress.total })
          const delta = chunk.choices[0]?.delta
          if (delta?.content || delta?.tool_calls) {
            if (useEngine.getState().prefill !== null) patch({ prefill: null })
          }
          if (delta?.content) {
            content += delta.content
            // Hide think blocks from the live preview too.
            const clean = stripThink(content)
            if (clean.length > shown.length) {
              req.onToken?.(clean.slice(shown.length))
              shown = clean
            }
          }
          for (const tc of delta?.tool_calls ?? []) {
            const cur = calls.get(tc.index) ?? { id: tc.id ?? `call_${tc.index}`, name: '', arguments: '' }
            if (tc.id) cur.id = tc.id
            if (tc.function?.name) cur.name += tc.function.name
            if (tc.function?.arguments) cur.arguments += tc.function.arguments
            calls.set(tc.index, cur)
          }
          if (chunk.timings?.predicted_per_second) tps = chunk.timings.predicted_per_second
          if (chunk.timings?.prompt_n !== undefined) usage = { read: chunk.timings.prompt_n, reused: chunk.timings.cache_n ?? 0, readMs: Math.round(chunk.timings.prompt_ms ?? 0) }
        }
        patch({ tps })
        return { content: stripThink(content).trim(), toolCalls: [...calls.values()].filter((c) => c.name), tokensPerSec: tps, usage }
      } catch (e) {
        if (req.signal?.aborted) throw e
        const msg = e instanceof Error ? e.message : String(e)
        // llama.cpp's own wording is accurate and useless to a student.
        if (/exceeds the available context|kv_cache_full/.test(msg)) {
          throw new GeneratorUnavailableError('That is too much for the on-device model to read at once. Try a shorter message, or detach the page (the @ chip above the message box).')
        }
        throw new GeneratorUnavailableError(`On-device generation failed: ${msg}`)
      } finally {
        this.touch()
        patch({ prefill: null, ...(useEngine.getState().state === 'generating' ? { state: 'ready' as const } : {}) })
      }
    }
    // Serialise, and keep the chain alive after a failure.
    const p = this.chain.then(run, run)
    this.chain = p.catch(() => {})
    return p
  }

  /** The existing pipeline's generator interface, backed by this engine. */
  generator(signal?: AbortSignal): SimScriptGenerator {
    return {
      name: 'on-device',
      generate: async (system, user, onToken, shots, maxTokens) => {
        // Dev only (scripts/ai-e2e.mjs): a canned reply, so the panel's scene flow can be
        // tested end to end without waiting minutes on a CPU for a small model.
        const fake = (globalThis as { __aiOpts?: { fakeReply?: string } }).__aiOpts?.fakeReply
        if (fake && process.env.NODE_ENV !== 'production') {
          for (const ch of fake.match(/[\s\S]{1,12}/g) ?? []) onToken?.(ch)
          return fake
        }
        const reply = await this.chat({
          messages: [{ role: 'system', content: system }, ...(shots ?? []), { role: 'user', content: user }],
          maxTokens,
          onToken,
          signal,
        })
        return reply.content
      },
    }
  }
}

export const localEngine = new LocalEngine()
export { estimateRamMB }
