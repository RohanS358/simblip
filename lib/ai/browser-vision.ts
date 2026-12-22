'use client'

// On-device vision for attachments, in the BROWSER. Our chat models are
// text-only, so an image has to become words before it reaches them.
// Tesseract only reads printed text; Florence-2 also says WHAT is in the
// picture (a circuit, a graph, a ray diagram). Nothing leaves the device.
// (lib/ai/vision.ts is the separate SERVER path: Gemma via Ollama.)
//
// Runs only where it is fast: a real WebGPU adapter (probe.ts already rules out
// software renderers) and enough memory. Everywhere else the caller keeps
// using Tesseract, so no device gets worse than it was.

import type { ProgressFn } from './attachments'

/** Florence-2 needs ~230 MB of weights plus working memory. */
const MIN_MEM_GB = 4
/** Cold first run downloads the model; a warm one takes a few seconds. */
const TIMEOUT_MS = 180_000

export function canSee(c: { webgpu: boolean; memGB: number | null }): boolean {
  return c.webgpu && (c.memGB === null || c.memGB >= MIN_MEM_GB)
}

/** Fold the model's two outputs into one block for the prompt. OCR that just
 *  repeats a caption word or two adds nothing, so very short text is dropped. */
export function describe(caption: string, text: string): string {
  const c = caption.trim()
  const t = text.replace(/\s+/g, ' ').trim()
  const parts: string[] = []
  if (c) parts.push(`[image shows] ${c}`)
  if (t.length >= 3) parts.push(`[text in image] ${t}`)
  return parts.join('\n')
}

let worker: Worker | null = null
let seq = 0
let eligible: Promise<boolean> | null = null

/** Decided once per session: the GPU probe requests an adapter, which is not free. */
export function visionAvailable(): Promise<boolean> {
  eligible ??= import('./engine/probe')
    .then(({ probeCapabilities }) => probeCapabilities())
    .then(canSee)
    .catch(() => false)
  return eligible
}

/** Describe an image on this device. Rejects on any failure so the caller can
 *  fall back to OCR. */
export function seeImage(image: Blob, onProgress?: ProgressFn): Promise<string> {
  worker ??= new Worker(new URL('./browser-vision.worker.ts', import.meta.url), { type: 'module' })
  const w = worker
  const id = ++seq
  return new Promise<string>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      w.removeEventListener('message', onMsg)
    }
    const timer = setTimeout(() => {
      done()
      reject(new Error(`vision timed out after ${TIMEOUT_MS / 1000}s`))
    }, TIMEOUT_MS)
    const onMsg = (e: MessageEvent) => {
      const m = e.data
      if (m.id !== id) return
      if (m.type === 'progress') onProgress?.(m.phase, m.progress)
      else if (m.type === 'done') {
        done()
        resolve(describe(m.caption, m.text))
      } else if (m.type === 'error') {
        done()
        reject(new Error(m.message))
      }
    }
    w.addEventListener('message', onMsg)
    w.postMessage({ id, image })
  })
}
