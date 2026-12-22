'use client'

// Speech to text in the BROWSER: record from the microphone, then transcribe with Whisper in a worker
// (lib/ai/speech.worker.ts). Students have no server to send audio to, so everything stays on their device.

/** Whisper is trained on 16 kHz mono. */
const RATE = 16_000
/** A cold first run downloads ~150 MB of weights; a warm one takes a second or two. */
const TIMEOUT_MS = 180_000
/** Long enough for a real question, short enough that a forgotten mic does not record a lecture. */
export const MAX_RECORD_MS = 30_000

export type SpeechProgress = (phase: string, progress: number) => void

/** Whisper hallucinates stock phrases on silence or noise; those are not questions. */
const NOISE = /^\s*[[(]?\s*(blank_audio|silence|music|inaudible|no speech|you|thank you\.?|thanks for watching!?)\s*[\])]?\s*\.?\s*$/i

export function cleanTranscript(t: string): string {
  const s = t.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  return NOISE.test(s) ? '' : s
}

let worker: Worker | null = null
let seq = 0
type Device = 'webgpu' | 'wasm'
let device: Promise<Device> | null = null

const pickDevice = (): Promise<Device> =>
  (device ??= import('./engine/probe')
    .then(({ probeCapabilities }) => probeCapabilities())
    .then((c): Device => (c.webgpu ? 'webgpu' : 'wasm'))
    .catch((): Device => 'wasm'))

/** Recorded audio → 16 kHz mono samples. The browser's decoder resamples for us. */
async function toSamples(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: RATE })
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (buf.numberOfChannels === 1) return buf.getChannelData(0)
    const a = buf.getChannelData(0), b = buf.getChannelData(1), out = new Float32Array(a.length)
    for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2
    return out
  } finally {
    void ctx.close()
  }
}

/** Transcribe a recording on this device. Rejects on failure so the caller can say so. */
export async function transcribe(blob: Blob, onProgress?: SpeechProgress): Promise<string> {
  const [audio, dev] = await Promise.all([toSamples(blob), pickDevice()])
  worker ??= new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' })
  const w = worker
  const id = ++seq
  const text = await new Promise<string>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      w.removeEventListener('message', onMsg)
    }
    const timer = setTimeout(() => (done(), reject(new Error(`speech recognition timed out after ${TIMEOUT_MS / 1000}s`))), TIMEOUT_MS)
    const onMsg = (e: MessageEvent) => {
      const m = e.data
      if (m.id !== id) return
      if (m.type === 'progress') onProgress?.(m.phase, m.progress)
      else if (m.type === 'done') (done(), resolve(m.text))
      else if (m.type === 'error') (done(), reject(new Error(m.message)))
    }
    w.addEventListener('message', onMsg)
    w.postMessage({ id, audio, device: dev }, [audio.buffer])
  })
  return cleanTranscript(text)
}

/** Start recording. Resolves to a stop() that ends the recording and returns the audio. */
export async function startRecording(): Promise<{ stop: () => Promise<Blob>; cancel: () => void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
  const rec = new MediaRecorder(stream)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const release = () => stream.getTracks().forEach((t) => t.stop())
  const ended = new Promise<Blob>((resolve) => {
    rec.onstop = () => (release(), resolve(new Blob(chunks, { type: rec.mimeType })))
  })
  rec.start()
  const cap = setTimeout(() => rec.state === 'recording' && rec.stop(), MAX_RECORD_MS)
  return {
    stop: () => (clearTimeout(cap), rec.state === 'recording' && rec.stop(), ended),
    cancel: () => (clearTimeout(cap), (rec.onstop = release), rec.state === 'recording' && rec.stop()),
  }
}
