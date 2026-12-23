'use client'

// Speech to text in the BROWSER: record from the microphone, then transcribe with Whisper in a worker
// (lib/ai/speech.worker.ts). Students have no server to send audio to, so everything stays on their device.

import { Ear, EAR_TICK_MS, openMic } from './mic'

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
  (device ??= import('./engine/speech-device').then(({ speechDevice }) => speechDevice()).catch((): Device => 'wasm'))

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

let queue: Promise<unknown> = Promise.resolve()
/** Transcribe a recording on this device. Rejects on failure so the caller can say so. One at a time: the model holds one
 *  session, and live transcription asks again while the last pass may still be running. `fromMs` leaves out the start. */
export function transcribe(blob: Blob, onProgress?: SpeechProgress, live = false, fromMs = 0): Promise<string> {
  const p = queue.then(() => transcribeNow(blob, onProgress, live, fromMs))
  queue = p.catch(() => {})
  return p
}

const getWorker = () => (worker ??= new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' }))

/** Load the speech models before they are needed (the pointer is on the mic button), so the first words appear at once. */
export async function prepareSpeech(only?: 'live'): Promise<void> {
  const dev = await pickDevice()
  if (prepared === 'all' || prepared === only) return
  prepared = only ?? 'all'
  getWorker().postMessage({ id: ++seq, device: dev, live: only === 'live' })
}
let prepared: 'live' | 'all' | undefined

async function transcribeNow(blob: Blob, onProgress?: SpeechProgress, live = false, fromMs = 0): Promise<string> {
  const [all, dev] = await Promise.all([toSamples(blob), pickDevice()])
  const audio = fromMs > 0 ? all.slice(Math.round((fromMs / 1000) * RATE)) : all
  const w = getWorker()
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
    w.postMessage({ id, audio, device: dev, live }, [audio.buffer])
  })
  return cleanTranscript(text)
}

/** Recorded audio arrives in pieces this long, so what has been said so far can be transcribed while the student speaks. */
export const SLICE_MS = 400

/** Start recording. Resolves to a stop() that ends the recording and returns the audio. `onPartial` gets the words so far,
 *  again and again as more is said: each pass reads the whole recording, so earlier words are corrected by later ones.
 *  The live words come from the quick model; transcribe() on the finished recording gives the careful version. */
export async function startRecording(onPartial?: (text: string) => void, onProgress?: SpeechProgress): Promise<{ stop: () => Promise<Blob>; cancel: () => void }> {
  const mic = await openMic()
  const rec = new MediaRecorder(mic.stream)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  // Nothing is written down before there is a voice: from noise alone the model makes words up. Only the live words wait for
  // this; the finished recording is always read, so a voice too quiet to be noticed is not lost.
  const ear = new Ear()
  let spoken = false
  const listening = setInterval(() => { ear.hear(mic.level()); spoken ||= ear.loudFor >= 200 }, EAR_TICK_MS)
  const release = () => (clearInterval(listening), mic.close())
  const ended = new Promise<Blob>((resolve) => {
    rec.onstop = () => (release(), resolve(new Blob(chunks, { type: rec.mimeType })))
  })
  rec.start(SLICE_MS)
  if (onPartial) void (async () => {
    let read = 0
    while (rec.state === 'recording') {
      if (!spoken || chunks.length === read) { await new Promise((r) => setTimeout(r, 100)); continue }
      read = chunks.length
      const text = await transcribe(new Blob(chunks, { type: rec.mimeType }), onProgress, true).catch(() => '')
      if (text && rec.state === 'recording') onPartial(text)
    }
  })()
  const cap = setTimeout(() => rec.state === 'recording' && rec.stop(), MAX_RECORD_MS)
  return {
    stop: () => (clearTimeout(cap), rec.state === 'recording' && rec.stop(), ended),
    cancel: () => (clearTimeout(cap), (rec.onstop = release), rec.state === 'recording' && rec.stop()),
  }
}
