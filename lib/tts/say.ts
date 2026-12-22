'use client'

// Say one line out loud, wherever a voice is available: the local Kokoro server when it answers (dev machine,
// lib/tts/neural.ts), otherwise the same Kokoro model running in the browser (browser-voice.worker.ts). Used by the
// voice call; resolves when the line has finished playing, or at once after stopSpeaking().

import { neuralAvailable, speakNeural, stopNeural, useVoicePrefs } from './neural'
import { speakable } from './speakable'

let worker: Worker | null = null
let seq = 0
let device: Promise<'webgpu' | 'wasm'> | null = null
let ctx: AudioContext | null = null
let playing: AudioBufferSourceNode | null = null
let release: (() => void) | null = null

const pickDevice = (): Promise<'webgpu' | 'wasm'> =>
  (device ??= import('@/lib/ai/engine/probe')
    .then(({ probeCapabilities }) => probeCapabilities())
    .then((c): 'webgpu' | 'wasm' => (c.webgpu ? 'webgpu' : 'wasm'))
    .catch((): 'webgpu' | 'wasm' => 'wasm'))

/** Must be called from a click (autoplay rules): the call's start button does it. */
export function unlockAudio(): AudioContext {
  ctx ??= new AudioContext()
  void ctx.resume()
  return ctx
}

async function synthInBrowser(text: string, onLoad?: (p: number) => void): Promise<{ samples: Float32Array; rate: number }> {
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

/** Speak a line; `onLoad` reports the one-time voice download (0–1). */
export async function say(text: string, onLoad?: (p: number) => void): Promise<void> {
  const line = speakable(text)
  if (!line) return
  if (await neuralAvailable()) {
    try {
      return await speakNeural(text, 1)
    } catch {
      // server voice failed mid-call: fall through to the browser voice
    }
  }
  const { samples, rate } = await synthInBrowser(line, onLoad)
  return play(samples, rate)
}

/** Stop whatever is being said, now. */
export function stopSpeaking() {
  stopNeural()
  try {
    playing?.stop()
  } catch {
    // already stopped
  }
  playing = null
  release?.()
  release = null
}
