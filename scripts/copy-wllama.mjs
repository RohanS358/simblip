// The on-device model runtime ships as one WebAssembly file inside
// @wllama/wllama. The browser fetches it by URL, so it has to be served from
// public/ — copied rather than committed (8.7 MB of binary the lockfile
// already pins). The microphone's noise suppressor (lib/ai/mic.ts) is served the same way.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'

const src = 'node_modules/@wllama/wllama/esm/wasm/wllama.wasm'
const dest = 'public/vendor/wllama/wllama.wasm'
if (!existsSync(src)) {
  console.warn('copy-wllama: @wllama/wllama is not installed — skipping')
} else {
  mkdirSync('public/vendor/wllama', { recursive: true })
  copyFileSync(src, dest)
  console.log('copy-wllama: ->', dest)
}

const noise = 'node_modules/@sapphi-red/web-noise-suppressor/dist'
if (existsSync(noise)) {
  mkdirSync('public/vendor/noise', { recursive: true })
  copyFileSync(`${noise}/gtcrn/workletProcessor.js`, 'public/vendor/noise/gtcrn-worklet.js')
  copyFileSync(`${noise}/gtcrn.wasm`, 'public/vendor/noise/gtcrn.wasm')
  console.log('copy-wllama: -> public/vendor/noise')
}
