// Whisper in a Web Worker: turns a spoken question into text ON THE STUDENT'S DEVICE. No server hears the audio.
// WebGPU when the browser has a real adapter, WebAssembly on the CPU otherwise. The model is fetched from Hugging Face
// once and kept in Cache Storage by transformers.js, so later questions load from disk.

import { pipeline, type AutomaticSpeechRecognitionPipeline, type ProgressInfo } from '@huggingface/transformers'

/** Two sizes. `live` writes words down while they are spoken, so speed is what matters: 0.6 s a pass on a CPU, against
 *  1.3 s for `final`, which reads the finished recording and gets the harder words right (measured, 4 threads). */
const MODELS = {
  live: { id: 'onnx-community/whisper-tiny.en', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } },
  // fp32 encoder (q4 encoders garble words), q4 decoder: the mix transformers.js's own Whisper WebGPU demo uses.
  final: { id: 'onnx-community/whisper-base.en', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } },
} as const
type Kind = keyof typeof MODELS

const loading: Partial<Record<Kind, Promise<AutomaticSpeechRecognitionPipeline>>> = {}

function load(kind: Kind, device: 'webgpu' | 'wasm', progress: (p: ProgressInfo) => void) {
  const p = (loading[kind] ??= pipeline('automatic-speech-recognition', MODELS[kind].id, {
    // 8-bit weights are a CPU format.
    device: kind === 'live' ? 'wasm' : device,
    dtype: MODELS[kind].dtype,
    progress_callback: progress,
  }) as Promise<AutomaticSpeechRecognitionPipeline>)
  // A failed load (offline, GPU lost) must not poison every later attempt.
  p.catch(() => { delete loading[kind] })
  return p
}

self.onmessage = async (e: MessageEvent<{ id: number; audio?: Float32Array; device: 'webgpu' | 'wasm'; live?: boolean }>) => {
  const { id, audio, device, live } = e.data
  const post = (m: Record<string, unknown>) => self.postMessage({ id, ...m })
  try {
    // No audio: just get ready, the live model first.
    if (!audio) { await load('live', device, () => {}); if (!live) await load('final', device, () => {}); return post({ type: 'done', text: '' }) }
    const asr = await load(live ? 'live' : 'final', device, (p) => {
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
