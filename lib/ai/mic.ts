// The microphone, for voice calls and for dictation. Two views of the same sound:
//   stream   what is recorded and transcribed: only the browser's own light clean-up
//   level()  how loud the VOICE is, measured after a neural noise suppressor (GTCRN, WebAssembly, on this device)
// They differ on purpose. Whisper copes with noise by itself and reads denoised speech WORSE (light chatter: 5% of words
// wrong as recorded, 18% denoised; typing 1% → 4%). But telling when someone starts and stops talking needs the noise gone:
// over typing, a turn was never seen to end from the raw sound (0 of 8), and always was from the denoised one (8 of 8).

const TICK_MS = 50
const MIN_LEVEL = 0.012
/** While the assistant speaks, cutting in takes a louder sound: echo cancellation leaves residue. */
const BARGE_LEVEL = 0.03
/** The room's noise is the quietest moment of the last two seconds: speech always has gaps, a fan has none. */
const FLOOR_TICKS = 40
/** Longer than the gaps within a sentence, shorter than the pause before one. */
const WORD_GAP_MS = 600
/** GTCRN runs at this rate only. */
const RATE = 48_000

/** Is someone speaking? Fed one loudness reading per tick. Pure, exported for the test. */
export class Ear {
  loudFor = 0
  quietFor = 0
  /** How long ago the voice now heard began, gaps between words included; 0 when nobody is speaking. Counted from the first
   *  faint sound, so it reaches back before the moment speech was certain. */
  voiceFor = 0
  private hush = 0
  private recent: number[] = []
  hear(v: number, overAssistant = false) {
    this.recent.push(v)
    if (this.recent.length > FLOOR_TICKS) this.recent.shift()
    const floor = Math.min(...this.recent)
    this.hush = v > Math.max(MIN_LEVEL * 0.7, floor * 1.7) ? 0 : this.hush + TICK_MS
    this.voiceFor = this.hush >= WORD_GAP_MS || (this.hush && !this.voiceFor) ? 0 : this.voiceFor + TICK_MS
    if (v > (overAssistant ? Math.max(BARGE_LEVEL, floor * 2.5) : Math.max(MIN_LEVEL, floor * 2))) {
      this.loudFor += TICK_MS
      this.quietFor = 0
    } else {
      // Counted down, not cleared: words have gaps, and no sentence is 300 ms of unbroken sound.
      this.loudFor = Math.max(0, this.loudFor - TICK_MS)
      this.quietFor += TICK_MS
    }
  }
  reset() { this.loudFor = this.quietFor = 0 }
}
export { TICK_MS as EAR_TICK_MS }

/** Reads the denoised level, or the raw one while there is no denoiser or it has yet to make a sound: a suppressor that
 *  loads slowly or fails must leave the microphone noisy, never deaf. Pure. */
export function levelReader(raw: () => number, clean: () => number | null): () => number {
  let works = false
  return () => {
    const v = clean()
    if (v === null) return raw()
    works ||= v > 0
    return works ? v : raw()
  }
}

export interface Mic {
  stream: MediaStream
  level: () => number
  close: () => void
}

function meter(ctx: AudioContext, from: AudioNode): () => number {
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  from.connect(analyser)
  const buf = new Float32Array(analyser.fftSize)
  return () => {
    analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += v * v
    return Math.sqrt(sum / buf.length)
  }
}

/** Files copied from the package by scripts/copy-wllama.mjs. */
async function suppressor(ctx: AudioContext): Promise<AudioWorkletNode> {
  // Imported here: the package extends AudioWorkletNode as it loads, which a server does not have.
  const [{ GtcrnWorkletNode, loadGtcrn }] = await Promise.all([
    import('@sapphi-red/web-noise-suppressor'),
    ctx.audioWorklet.addModule('/vendor/noise/gtcrn-worklet.js'),
  ])
  return new GtcrnWorkletNode(ctx, { maxChannels: 1, wasmBinary: await loadGtcrn({ url: '/vendor/noise/gtcrn.wasm' }) })
}

/** Open the microphone. Call from a click, before any await: Safari starts audio only then. */
export async function openMic(): Promise<Mic> {
  let ctx = new AudioContext({ sampleRate: RATE })
  void ctx.resume()
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
  } catch (e) {
    void ctx.close()
    throw e
  }
  let source: MediaStreamAudioSourceNode
  try {
    source = ctx.createMediaStreamSource(stream)
  } catch {
    // Firefox will not resample a microphone that runs at another rate: do without the suppressor.
    void ctx.close()
    ctx = new AudioContext()
    source = ctx.createMediaStreamSource(stream)
  }
  let clean: (() => number) | null = null
  // Not waited for: the microphone is usable at once, and quieter a moment later.
  void suppressor(ctx).then((node) => {
    node.onprocessorerror = () => { clean = null }
    source.connect(node)
    clean = meter(ctx, node)
  }).catch((e) => ctx.state !== 'closed' && console.warn('noise suppression is off:', e))
  return {
    stream,
    level: levelReader(meter(ctx, source), () => clean?.() ?? null),
    close: () => {
      stream.getTracks().forEach((t) => t.stop())
      if (ctx.state !== 'closed') void ctx.close()
    },
  }
}
