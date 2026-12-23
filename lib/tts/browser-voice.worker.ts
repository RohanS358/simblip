// Kokoro-82M in a Web Worker: the app's voice, synthesised ON THE STUDENT'S DEVICE when there is no speech server
// (students have none — only the dev machine runs ai-server/tts). Weights come from Hugging Face once and are kept in
// Cache Storage by transformers.js. WebGPU at fp32 when the browser has a real adapter, q8 on the CPU otherwise.

import { KokoroTTS } from 'kokoro-js'

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX'
let loading: Promise<KokoroTTS> | null = null

function load(device: 'webgpu' | 'wasm', progress: (p: number) => void) {
  loading ??= KokoroTTS.from_pretrained(MODEL, {
    device,
    dtype: device === 'webgpu' ? 'fp32' : 'q8',
    progress_callback: (p: { status: string; file?: string; progress?: number }) => {
      // The total is missing when its size lookup fails (a shaky connection); the model file is nearly all of it anyway.
      if ((p.status === 'progress_total' || (p.status === 'progress' && p.file?.endsWith('.onnx'))) && typeof p.progress === 'number') progress(p.progress / 100)
    },
  } as never)
  loading.catch(() => (loading = null))
  return loading
}

type Job = { id: number; text: string; voice: string; device: 'webgpu' | 'wasm'; cancel?: number }
/** Lines up to this one are no longer wanted (the student cut in). */
let cancelled = 0
/** One at a time, in the order asked. */
let queue: Promise<unknown> = Promise.resolve()

self.onmessage = (e: MessageEvent<Job>) => {
  if (e.data.cancel !== undefined) cancelled = e.data.cancel
  else queue = queue.then(() => speak(e))
}

async function speak(e: MessageEvent<Job>) {
  const { id, text, voice, device } = e.data
  const post = (m: Record<string, unknown>, t?: Transferable[]) => self.postMessage({ id, ...m }, { transfer: t ?? [] })
  // Let a waiting `cancel` in first: queued lines follow one another without ever reaching the message loop, and lines nobody
  // wanted any more were still being made, seconds each, before the new answer.
  await new Promise((r) => setTimeout(r))
  try {
    const tts = await load(device, (p) => post({ type: 'progress', progress: p }))
    if (!text) {
      // Just getting ready. On a GPU the first line also compiles the shaders, seconds of silence: say something nobody hears.
      if (device === 'webgpu') await tts.generate('Hello there.', { voice: voice as never })
      return post({ type: 'done', samples: new Float32Array(0), rate: 24000 })
    }
    if (id <= cancelled) return post({ type: 'error', message: 'cancelled' })
    const out = await tts.generate(text, { voice: voice as never })
    const samples = out.audio as Float32Array
    post({ type: 'done', samples, rate: out.sampling_rate }, [samples.buffer])
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
