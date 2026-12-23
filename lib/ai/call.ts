'use client'

// A voice call with the assistant, hands-free: listen → (the student stops talking) → transcribe on this device →
// ask → speak the answer sentence by sentence as it is written → listen again. Talking over the assistant stops it
// and it listens. Everything runs in the browser (Whisper + Kokoro in workers); no audio leaves the device.

import { create } from 'zustand'
import { Ear, EAR_TICK_MS as TICK_MS, openMic, type Mic } from './mic'
import { MAX_RECORD_MS, prepareSpeech, SLICE_MS, transcribe } from './speech'
import { prepareVoice, say, stopSpeaking, unlockAudio, upNext, voiceWithin } from '@/lib/tts/say'
import { forSpeech, speakable, takeSentences } from '@/lib/tts/speakable'
import { useAiChat } from '@/lib/store/ai-chat'

export type CallPhase = 'off' | 'listening' | 'hearing' | 'transcribing' | 'thinking' | 'speaking'

interface CallState {
  phase: CallPhase
  /** What the student just said, or what the assistant is saying. */
  caption: string
  /** One-time download progress of the speech recogniser and of the voice, shown while > 0 and < 1. */
  loading: number
  voice: number
  /** While `speaking`: there is sound. Before it, the answer is shown and the voice is being made. */
  sounding: boolean
  /** The answer has been given and its simulation is on the way. */
  building: boolean
  set: (p: Partial<CallState>) => void
}
export const useCall = create<CallState>((set) => ({ phase: 'off', caption: '', loading: 0, voice: 0, sounding: false, building: false, set }))
const S = () => useCall.getState()

// ── Tuning (real rooms differ; these are the knobs) ─────────────────────────
/** Silence after speech that ends a turn. */
const END_SILENCE_MS = 800
/** Loud-enough sound for this long counts as speech (filters clicks and coughs). */
const SPEECH_MS = 200
/** While the assistant speaks, cutting in takes a longer (and louder, see Ear) sound: echo cancellation leaves residue. */
const BARGE_MS = 300
/** A turn is recorded from where the voice began, plus this much for a soft first sound and the recorder's own delay. */
const LEAD_MS = 700
/** …but no further back than this: over the assistant's own voice, what sounds like one long sentence may be an echo. */
const MAX_LEAD_MS = 4000

/** How long an answer waits for the voice to load. Past that it is read, not heard, and the call goes on. */
const VOICE_WAIT_MS = 6000

// Tested from here; they live with the rest of the speech text.
export { forSpeech, takeSentences }

let mic: Mic | null = null
let rec: MediaRecorder | null = null
let chunks: Blob[] = []
let timer: ReturnType<typeof setInterval> | null = null
interface CallDeps {
  send: (text: string) => void
  abort: () => void
  /** Play the simulation on the page from its beginning. */
  replay?: () => void
}
let deps: CallDeps | null = null
/** How the chat introduces the simulation it has just built. Said aloud like the rest, and the simulation starts as it is. */
export const ON_PAGE = 'On your page: '
let unsub: (() => void) | null = null
let queue: string[] = []
let talking = false
/** This answer is not spoken: the voice is still downloading. */
let silent = false
/** Ends the wait for the voice at once: the student cut in, and the old answer must be out of the way of the new one. */
let stopWaiting: (() => void) | null = null
let ear = new Ear()
/** When this recording began, and how much of its start came before the student's turn. */
let recordedAt = 0
let skipMs = 0
/** Live transcription of the turn being spoken: is a pass under way, and how much of the recording it covers. */
let hearing = false
let read = 0

function record() {
  if (!mic) return
  // Never two recorders at once: a barge-in starts afresh while the one opened during "thinking" is still running.
  if (rec && rec.state === 'recording') (rec.ondataavailable = null), rec.stop()
  chunks = []
  read = 0
  skipMs = 0
  recordedAt = performance.now()
  rec = new MediaRecorder(mic.stream)
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  rec.start(SLICE_MS)
}

/** Write down what has been said so far, while it is being said. The turn is transcribed once more when it ends, for the last words. */
function hearSoFar() {
  if (hearing || !rec || chunks.length === read) return
  read = chunks.length
  const mine = rec
  hearing = true
  void transcribe(new Blob(chunks, { type: rec.mimeType }), (_phase, p) => S().set({ loading: p }), true, skipMs)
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
  ear.reset()
  S().set({ phase: 'listening', caption: '', building: false })
  record()
}

/** The student has started to speak, a moment ago. */
function startTurn() {
  skipMs = Math.max(0, performance.now() - recordedAt - Math.min(MAX_LEAD_MS, ear.voiceFor + LEAD_MS))
  S().set({ phase: 'hearing', caption: '' })
}

/** The student interrupted: stop speaking and thinking, keep what they are saying. */
function bargeIn() {
  // The microphone has been recording since the question was sent, so their first words are already in it.
  stopSpeaking()
  stopWaiting?.()
  deps?.abort()
  queue = []
  unsub?.()
  unsub = null
  talking = false
  ear.reset()
  startTurn()
}

async function endOfTurn() {
  S().set({ phase: 'transcribing' })
  const blob = await stopRecording()
  let text = ''
  try {
    // The careful model has the last word. The quick one heard "pendulum work" as "pen jewel and work", and the assistant then
    // explained pen jewels; three quarters of a second more is a small price for answering the question that was asked.
    text = blob.size ? await transcribe(blob, (_phase, p) => S().set({ loading: p }), false, skipMs) : ''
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
  silent = false
  const pump = (t: { answer?: string; message?: string; status: string; sceneComing?: boolean }) => {
    // Prose streams into `answer`; a scene-only or tool turn has just a `message` once done.
    const text = t.answer ?? (t.status !== 'streaming' ? t.message ?? '' : '')
    const fresh = text.slice(spokenUpTo)
    const { done, rest } = takeSentences(fresh)
    spokenUpTo = text.length - rest.length
    for (const s of done) {
      const line = forSpeech(s)
      if (line) (queue.push(line), void upNext(line))
    }
    // Only what is in the chat is ever spoken. The answer is complete once it stops streaming; what its simulation shows is
    // written underneath when that has been built, and then said as well.
    if (t.status !== 'streaming' && !finished) {
      const tail = forSpeech(rest)
      if (tail) (queue.push(tail), void upNext(tail))
      spokenUpTo = text.length
      S().set({ building: Boolean(t.sceneComing) })
      if (!t.sceneComing) {
        finished = true
        unsub?.()
        unsub = null
      }
    }
    void drain(() => finished)
  }
  unsub = useAiChat.subscribe((s) => {
    const t = s.turns.find((x) => !before.has(x.id))
    if (t) pump(t)
  })
  record() // keep the mic open so the student can cut in
  deps?.send(text)
  // Not taken (the assistant was busy with something else): listen again rather than think for ever.
  if (!useAiChat.getState().turns.some((t) => !before.has(t.id))) listen()
}

async function drain(isFinished: () => boolean) {
  if (talking) return
  talking = true
  try {
    while (queue.length && S().phase !== 'off' && S().phase !== 'hearing') {
      const line = queue.shift()!
      if (silent) continue
      // The answer is shown at once; its sound follows.
      if (S().phase === 'thinking') {
        S().set({ phase: 'speaking', sounding: false, caption: speakable(line) })
        silent = !(await Promise.race([voiceWithin(VOICE_WAIT_MS), new Promise<boolean>((r) => { stopWaiting = () => r(false) })]))
        if (silent || S().phase !== 'speaking') continue
      }
      await say(line, () => {
        S().set({ sounding: true, caption: speakable(line) })
        if (line.startsWith(ON_PAGE.trim())) deps?.replay?.()
      }).catch(() => {})
    }
  } finally {
    talking = false
  }
  const p = S().phase
  if (!isFinished() && !queue.length && p === 'speaking') S().set({ sounding: false })
  if (isFinished() && !queue.length && (p === 'speaking' || p === 'thinking')) {
    await stopRecording() // whatever was recorded while it spoke was not a question
    listen()
  }
}

function tick() {
  const p = S().phase
  if (!mic || p === 'off' || p === 'transcribing') return
  ear.hear(mic.level(), p === 'thinking' || p === 'speaking')
  // Only SPEAKING can be interrupted: a cough while it thinks must not cancel the answer it is about to give.
  if (p === 'speaking' && ear.loudFor >= BARGE_MS) return bargeIn()
  if (p === 'listening' && ear.loudFor >= SPEECH_MS) startTurn()
  if (p === 'hearing' && (ear.quietFor >= END_SILENCE_MS || performance.now() - recordedAt - skipMs >= MAX_RECORD_MS)) void endOfTurn()
  else if (p === 'hearing') hearSoFar()
  // A long quiet spell is not worth transcribing: start the recording afresh so it never grows.
  if (p === 'listening' && ear.quietFor >= 10_000 && rec) {
    ear.reset()
    void stopRecording().then(() => S().phase === 'listening' && record())
  }
}

/** Start a call. Call from a click: audio output must be unlocked by a user gesture. */
export async function startCall(d: CallDeps) {
  if (S().phase !== 'off') return
  deps = d
  unlockAudio()
  mic = await openMic()
  ear = new Ear()
  void prepareSpeech().then(() => prepareVoice((p) => S().set({ voice: p < 1 ? p : 0 })))
  listen()
  timer = setInterval(tick, TICK_MS)
}

export function endCall() {
  if (timer) clearInterval(timer)
  timer = null
  stopSpeaking()
  unsub?.()
  unsub = null
  queue = []
  void stopRecording()
  mic?.close()
  mic = null
  deps = null
  S().set({ phase: 'off', caption: '', loading: 0 })
}
