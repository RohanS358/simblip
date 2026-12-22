// Whisper in a Web Worker: turns a spoken question into text ON THE STUDENT'S DEVICE. No server hears the audio.
// WebGPU when the browser has a real adapter, WebAssembly on the CPU otherwise. The model is fetched from Hugging Face
// once and kept in Cache Storage by transformers.js, so later questions load from disk.

import { pipeline, type AutomaticSpeechRecognitionPipeline, type ProgressInfo } from '@huggingface/transformers'

const MODEL = 'onnx-community/whisper-base.en'

let loading: Promise<AutomaticSpeechRecognitionPipeline> | null = null

function load(device: 'webgpu' | 'wasm', progress: (p: ProgressInfo) => void) {
  loading ??= pipeline('automatic-speech-recognition', MODEL, {
    device,
    // fp32 encoder (q4 encoders garble words), q4 decoder: the mix transformers.js's own Whisper WebGPU demo uses.
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
    progress_callback: progress,
  }) as Promise<AutomaticSpeechRecognitionPipeline>
  // A failed load (offline, GPU lost) must not poison every later attempt.
  loading.catch(() => (loading = null))
  return loading
}

self.onmessage = async (e: MessageEvent<{ id: number; audio: Float32Array; device: 'webgpu' | 'wasm' }>) => {
  const { id, audio, device } = e.data
  const post = (m: Record<string, unknown>) => self.postMessage({ id, ...m })
  try {
    const asr = await load(device, (p) => {
      if (p.status === 'progress_total') post({ type: 'progress', phase: 'getting the speech model ready', progress: p.progress / 100 })
    })
    post({ type: 'progress', phase: 'listening back', progress: 0 })
    const out = (await asr(audio, { chunk_length_s: 30 })) as { text?: string } | { text?: string }[]
    const text = (Array.isArray(out) ? out.map((o) => o.text ?? '').join(' ') : out.text ?? '').trim()
    post({ type: 'done', text })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
