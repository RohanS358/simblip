'use client'

import { probeCapabilities } from './probe'
import { useEngine, useEnginePrefs } from './store'

/** Where the speech models (Whisper, Kokoro) run. When the assistant itself is on this device's GPU they stay on the CPU:
 *  three models on one GPU stalled the whole browser for 30 s in a voice call (measured, 8 GB card), and both are quick
 *  enough on the CPU. It is also a 92 MB voice instead of 326 MB. */
export async function speechDevice(): Promise<'webgpu' | 'wasm'> {
  const { backend, downloaded } = useEnginePrefs.getState()
  if (backend !== 'server' && (downloaded.length > 0 || useEngine.getState().cached.length > 0)) return 'wasm'
  return probeCapabilities().then((c) => (c.webgpu ? 'webgpu' as const : 'wasm' as const)).catch(() => 'wasm' as const)
}
