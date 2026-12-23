'use client'

// Say one line out loud, wherever a voice is available: the local Kokoro server when it answers (dev machine,
// lib/tts/neural.ts), otherwise the same Kokoro model running in the browser (browser-voice.worker.ts). Used by the
// voice call; resolves when the line has finished playing, or at once after stopSpeaking().

import { neuralAvailable, prefetch, speakNeural, stopNeural, useVoicePrefs } from './neural'
import { speakable } from './speakable'

let worker: Worker | null = null
let seq = 0
let device: Promise<'webgpu' | 'wasm'> | null = null
let ctx: AudioContext | null = null
let playing: AudioBufferSourceNode | null = null
let release: (() => void) | null = null

const pickDevice = (): Promise<'webgpu' | 'wasm'> =>
  (device ??= import('@/lib/ai/engine/probe').then(({ probeCapabilities }) => probeCapabilities()).then((c): 'webgpu' | 'wasm' => (c.webgpu ? 'webgpu' : 'wasm')).catch((): 'webgpu' | 'wasm' => 'wasm'))

/** Must be called from a click (autoplay rules): the call's start button does it. */
export function unlockAudio(): AudioContext {
  ctx ??= new AudioContext()
  void ctx.resume()
  return ctx
}

/** Hears how much of the voice has been downloaded (0–1), whichever line happened to start the download. */
let onLoad: ((p: number) => void) | undefined

async function synthInBrowser(text: string): Promise<{ samples: Float32Array; rate: number }> {
  worker ??= new Worker(new URL('./browser-voice.worker.ts', import.meta.url), { type: 'module' })
  const w = worker
  const id = ++seq
  const dev = await pickDevice()
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data
      if (m.id !== id) return
      if (m.type === 'progress') return onLoad?.(m.progress)
      w.removeEventListener('message', onMsg)
      if (m.type === 'done') resolve({ samples: m.samples, rate: m.rate })
      else reject(new Error(m.message))
    }
    w.addEventListener('message', onMsg)
    w.postMessage({ id, text, voice: useVoicePrefs.getState().voice, device: dev })
  })
}

let ready: Promise<boolean> | null = null
/** Load the voice before the first line is due (a call has started); true once it can speak. A failed download is tried again
 *  the next time this is asked. Nothing to do when a speech server answers. */
export function prepareVoice(progress?: (p: number) => void): Promise<boolean> {
  if (progress) onLoad = progress
  return (ready ??= (async () => {
    try {
      if (!(await neuralAvailable())) await synthInBrowser('')
      return true
    } catch {
      ready = null
      return false
    } finally {
      onLoad?.(1)
    }
  })())
}

/** Can the voice speak within `ms`? It is a big download the first time, and a conversation cannot wait minutes for it. */
export const voiceWithin = (ms: number): Promise<boolean> =>
  Promise.race([prepareVoice(), new Promise<boolean>((r) => setTimeout(() => r(false), ms))])

/** Phrases short enough to be spoken soon. On a CPU the voice takes about as long to make as to play, so a long sentence made
 *  whole is that many seconds of silence first. Cut at a comma or, failing that, before a joining word. Pure. */
export function phrases(line: string, max = 60): string[] {
  const out: string[] = []
  let rest = line.trim()
  while (rest.length > max) {
    const head = rest.slice(0, max)
    const comma = Math.max(...[', ', '; ', ': '].map((c) => head.lastIndexOf(c)))
    const joint = Math.max(...[' and ', ' but ', ' so ', ' because ', ' which ', ' when ', ' while ', ' that ', ' then '].map((w) => head.lastIndexOf(w)))
    const at = comma >= 12 ? comma + 1 : joint >= 12 ? joint : head.lastIndexOf(' ')
    if (at <= 0) break
    out.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) out.push(rest)
  return out
}

type Clip = { samples: Float32Array; rate: number }
/** Speech being made, by phrase, so a line queued behind another is ready when its turn comes. */
const clips = new Map<string, Promise<Clip>>()
/** Goes up when speech is stopped: whatever was on its way out must not be heard afterwards. */
let stops = 0

async function make(line: string): Promise<Promise<Clip>[]> {
  const parts = (await pickDevice()) === 'wasm' ? phrases(line) : [line]
  return parts.map((p) => {
    let c = clips.get(p)
    if (!c) {
      clips.set(p, (c = synthInBrowser(p)))
      c.catch(() => clips.delete(p))
    }
    return c
  })
}

/** Start making a line that will be spoken soon. */
export async function upNext(text: string): Promise<void> {
  const line = speakable(text)
  if (!line) return
  if (await neuralAvailable()) return prefetch([text])
  await make(line)
}

function play(samples: Float32Array, rate: number): Promise<void> {
  const c = unlockAudio()
  const buf = c.createBuffer(1, samples.length, rate)
  buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
  const src = c.createBufferSource()
  src.buffer = buf
  src.connect(c.destination)
  playing = src
  return new Promise<void>((resolve) => {
    release = resolve
    src.onended = () => resolve()
    src.start()
  }).then(() => {
    if (playing === src) playing = null
    release = null
  })
}

/** Speak a line; `onStart` is the moment there is sound to hear. */
export async function say(text: string, onStart?: () => void): Promise<void> {
  const line = speakable(text)
  if (!line) return
  const at = stops
  let started = false
  const begin = () => { if (!started) (started = true), onStart?.() }
  if (await neuralAvailable()) {
    if (stops !== at) return
    try {
      return await speakNeural(text, 1, begin)
    } catch {
      // server voice failed mid-call: fall through to the browser voice
    }
  }
  for (const clip of await make(line)) {
    const { samples, rate } = await clip
    if (stops !== at) return
    begin()
    await play(samples, rate)
  }
}

/** Stop whatever is being said, now. */
export function stopSpeaking() {
  stopNeural()
  stops++
  clips.clear()
  worker?.postMessage({ cancel: seq })
  try {
    playing?.stop()
  } catch {
    // already stopped
  }
  playing = null
  release?.()
  release = null
}
