'use client'

// A voice call with the assistant, hands-free: listen → (the student stops talking) → transcribe on this device →
// ask → speak the answer sentence by sentence as it is written → listen again. Talking over the assistant stops it
// and it listens. Everything runs in the browser (Whisper + Kokoro in workers); no audio leaves the device.

import { create } from 'zustand'
import { prepareSpeech, SLICE_MS, transcribe } from './speech'
import { prepareVoice, say, stopSpeaking, unlockAudio, upNext } from '@/lib/tts/say'
import { useAiChat } from '@/lib/store/ai-chat'

export type CallPhase = 'off' | 'listening' | 'hearing' | 'transcribing' | 'thinking' | 'speaking'

interface CallState {
  phase: CallPhase
  /** What the student just said, or what the assistant is saying. */
  caption: string
  /** One-time model download progress, shown while > 0 and < 1. */
  loading: number
  set: (p: Partial<CallState>) => void
}
export const useCall = create<CallState>((set) => ({ phase: 'off', caption: '', loading: 0, set }))
const S = () => useCall.getState()

// ── Tuning (real rooms differ; these are the knobs) ─────────────────────────
/** Silence after speech that ends a turn. */
const END_SILENCE_MS = 800
/** Loud-enough sound for this long counts as speech (filters clicks and coughs). */
const SPEECH_MS = 200
/** While the assistant speaks, the bar for "the student is interrupting" is higher: echo cancellation leaves residue. */
const BARGE_FACTOR = 2.5
const MIN_LEVEL = 0.012

/** Split streamed text into finished sentences + the unfinished rest. Pure, exported for the test. */
export function takeSentences(text: string): { done: string[]; rest: string } {
  const out: string[] = []
  // A sentence ends at . ! ? FOLLOWED BY whitespace (so 3.62 and m/s².x stay whole), or at a line break.
  const end = /[.!?]+(?=\s)|\n+/g
  let last = 0
  for (let m = end.exec(text); m; m = end.exec(text)) {
    const s = text.slice(last, end.lastIndex).trim()
    if (s) out.push(s)
    last = end.lastIndex
  }
  return { done: out, rest: text.slice(last) } // exact slice: the caller counts spoken characters from its length
}

/** Markdown/LaTeX that reads badly aloud: headings, bullets, emphasis, display maths and code. Pure. */
export function forSpeech(line: string): string {
  return line
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/^\s*(#{1,6}|[-*+]|\d+\.)\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

let stream: MediaStream | null = null
let analyser: AnalyserNode | null = null
let rec: MediaRecorder | null = null
let chunks: Blob[] = []
let timer: ReturnType<typeof setInterval> | null = null
let deps: { send: (text: string) => void; abort: () => void } | null = null
let unsub: (() => void) | null = null
let queue: string[] = []
let talking = false
let floor = 0.01
let loudFor = 0
let quietFor = 0
/** Live transcription of the turn being spoken: is a pass under way, and how much of the recording it covers. */
let hearing = false
let read = 0

function level(): number {
  if (!analyser) return 0
  const buf = new Float32Array(analyser.fftSize)
  analyser.getFloatTimeDomainData(buf)
  let sum = 0
  for (const v of buf) sum += v * v
  return Math.sqrt(sum / buf.length)
}

function record() {
  if (!stream) return
  // Never two recorders at once: a barge-in starts afresh while the one opened during "thinking" is still running.
  if (rec && rec.state === 'recording') (rec.ondataavailable = null), rec.stop()
  chunks = []
  read = 0
  rec = new MediaRecorder(stream)
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  rec.start(SLICE_MS)
}

/** Write down what has been said so far, while it is being said. The turn is transcribed once more when it ends, for the last words. */
function hearSoFar() {
  if (hearing || !rec || chunks.length === read) return
  read = chunks.length
  const mine = rec
  hearing = true
  void transcribe(new Blob(chunks, { type: rec.mimeType }), (_phase, p) => S().set({ loading: p }), true)
    .then((text) => {
      if (rec === mine && text && S().phase === 'hearing') S().set({ caption: text })
    })
    .catch(() => {})
    .finally(() => { hearing = false })
}

/** End the turn now instead of waiting for silence (Enter). False when nobody is speaking. */
export function finishTurn(): boolean {
  if (S().phase !== 'hearing') return false
  void endOfTurn()
  return true
}

function stopRecording(): Promise<Blob> {
  const r = rec
  rec = null
  if (!r || r.state !== 'recording') return Promise.resolve(new Blob())
  return new Promise((resolve) => {
    r.onstop = () => resolve(new Blob(chunks, { type: r.mimeType }))
    r.stop()
  })
}

function listen() {
  stopSpeaking()
  queue = []
  unsub?.()
  unsub = null
  talking = false
  loudFor = quietFor = 0
  S().set({ phase: 'listening', caption: '' })
  record()
}

/** The student interrupted: stop speaking and thinking, keep what they are saying. */
function bargeIn() {
  stopSpeaking()
  deps?.abort()
  queue = []
  unsub?.()
  unsub = null
  talking = false
  quietFor = 0
  S().set({ phase: 'hearing', caption: '' })
  record()
}

async function endOfTurn() {
  S().set({ phase: 'transcribing' })
  const blob = await stopRecording()
  let text = ''
  try {
    // The quick model: it wrote the words the student has just been reading, and a pause here is a pause in a conversation.
    text = blob.size ? await transcribe(blob, (_phase, p) => S().set({ loading: p }), true) : ''
  } catch {
    text = ''
  }
  S().set({ loading: 0 })
  if (S().phase === 'off') return
  if (!text) return listen()
  ask(text)
}

function ask(text: string) {
  S().set({ phase: 'thinking', caption: text })
  // The new turn is the one whose id was not there before (by POSITION fails: the thread keeps only its last 30 turns).
  const before = new Set(useAiChat.getState().turns.map((t) => t.id))
  let spokenUpTo = 0
  let finished = false
  const pump = (t: { answer?: string; message?: string; status: string }) => {
    // Prose streams into `answer`; a scene-only or tool turn has just a `message` once done.
    const text = t.answer ?? (t.status !== 'streaming' ? t.message ?? '' : '')
    const fresh = text.slice(spokenUpTo)
    const { done, rest } = takeSentences(fresh)
    spokenUpTo = text.length - rest.length
    for (const s of done) {
      const line = forSpeech(s)
      if (line) (queue.push(line), void upNext(line))
    }
    if (t.status !== 'streaming' && !finished) {
      finished = true
      const tail = forSpeech(rest)
      if (tail) (queue.push(tail), void upNext(tail))
      spokenUpTo = text.length
      unsub?.()
      unsub = null
    }
    void drain(() => finished)
  }
  unsub = useAiChat.subscribe((s) => {
    const t = s.turns.find((x) => !before.has(x.id))
    if (t) pump(t)
  })
  record() // keep the mic open so the student can cut in
  deps?.send(text)
}

async function drain(isFinished: () => boolean) {
  if (talking) return
  talking = true
  try {
    while (queue.length && S().phase !== 'off' && S().phase !== 'hearing') {
      const line = queue.shift()!
      S().set({ phase: 'speaking', caption: line })
      await say(line, (p) => S().set({ loading: p < 1 ? p : 0 })).catch(() => {})
    }
  } finally {
    talking = false
  }
  const p = S().phase
  if (isFinished() && !queue.length && (p === 'speaking' || p === 'thinking')) {
    await stopRecording() // whatever was recorded while it spoke was not a question
    listen()
  }
}

function tick() {
  const p = S().phase
  if (p === 'off' || p === 'transcribing') return
  const v = level()
  const busy = p === 'thinking' || p === 'speaking'
  if (!busy && p === 'listening' && v < floor * 2) floor = floor * 0.95 + v * 0.05 // track the room's noise
  const bar = Math.max(MIN_LEVEL, floor * 3) * (busy ? BARGE_FACTOR : 1)
  if (v > bar) {
    loudFor += 50
    quietFor = 0
  } else {
    quietFor += 50
    loudFor = 0
  }
  // Only SPEAKING can be interrupted: a cough while it thinks must not cancel the answer it is about to give.
  if (p === 'speaking' && loudFor >= SPEECH_MS + 100) return bargeIn()
  if (p === 'listening' && loudFor >= SPEECH_MS) S().set({ phase: 'hearing' })
  if (p === 'hearing' && quietFor >= END_SILENCE_MS) void endOfTurn()
  else if (p === 'hearing') hearSoFar()
  // A long quiet spell is not worth transcribing: start the recording afresh so it never grows.
  if (p === 'listening' && quietFor >= 10_000 && rec) {
    quietFor = 0
    void stopRecording().then(() => S().phase === 'listening' && record())
  }
}

/** Start a call. Call from a click: audio output must be unlocked by a user gesture. */
export async function startCall(d: { send: (text: string) => void; abort: () => void }) {
  if (S().phase !== 'off') return
  deps = d
  const ctx = unlockAudio()
  stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
  analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  ctx.createMediaStreamSource(stream).connect(analyser)
  floor = 0.01
  void prepareSpeech('live').then(prepareVoice)
  listen()
  timer = setInterval(tick, 50)
}

export function endCall() {
  if (timer) clearInterval(timer)
  timer = null
  stopSpeaking()
  unsub?.()
  unsub = null
  queue = []
  void stopRecording()
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  analyser = null
  deps = null
  S().set({ phase: 'off', caption: '', loading: 0 })
}
