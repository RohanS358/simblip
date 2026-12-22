'use client'

import { probeCapabilities } from './probe'
import { useEngine, useEnginePrefs } from './store'

/** Where speech recognition (Whisper) runs. Off the GPU when the assistant itself is on it: three models on one 8 GB card
 *  stalled the whole browser for 30 s in a voice call, and Whisper is quick enough on the CPU (0.6–1.3 s). The VOICE does use
 *  the GPU when there is one (lib/tts/say.ts): on a CPU it takes as long to make as to play, on a GPU a tenth of that. */
export async function speechDevice(): Promise<'webgpu' | 'wasm'> {
  const { backend, downloaded } = useEnginePrefs.getState()
  if (backend !== 'server' && (downloaded.length > 0 || useEngine.getState().cached.length > 0)) return 'wasm'
  return probeCapabilities().then((c) => (c.webgpu ? 'webgpu' as const : 'wasm' as const)).catch(() => 'wasm' as const)
}
