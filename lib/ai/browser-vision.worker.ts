// Florence-2 in a Web Worker: sees an image, says what is in it and reads its
// text. Off the main thread so the board never stutters while the GPU works.
// Model files are fetched from Hugging Face once and kept in the browser's
// Cache Storage by transformers.js; later images load from disk.

import {
  AutoProcessor,
  Florence2ForConditionalGeneration,
  RawImage,
  type ProgressInfo,
} from '@huggingface/transformers'

const MODEL = 'onnx-community/Florence-2-base-ft'

type Loaded = { model: Florence2ForConditionalGeneration; processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>> }
let loading: Promise<Loaded> | null = null

function load(progress: (p: ProgressInfo) => void): Promise<Loaded> {
  loading ??= Promise.all([
    Florence2ForConditionalGeneration.from_pretrained(MODEL, {
      device: 'webgpu',
      // fp16 for the parts that dominate quality, q4 for the big text halves:
      // ~230 MB total, the mix the model card recommends for WebGPU.
      dtype: { embed_tokens: 'fp16', vision_encoder: 'fp16', encoder_model: 'q4', decoder_model_merged: 'q4' },
      progress_callback: progress,
    }) as Promise<Florence2ForConditionalGeneration>,
    AutoProcessor.from_pretrained(MODEL),
  ]).then(([model, processor]) => ({ model, processor }))
  // A failed load (offline, GPU lost) must not poison every later attempt.
  loading.catch(() => (loading = null))
  return loading
}

async function run(task: string, image: RawImage, { model, processor }: Loaded): Promise<string> {
  const p = processor as unknown as {
    construct_prompts(t: string): string[]
    (image: RawImage, text: string[]): Promise<Record<string, unknown>>
    batch_decode(ids: unknown, o: { skip_special_tokens: boolean }): string[]
    post_process_generation(t: string, task: string, size: [number, number]): Record<string, unknown>
  }
  const inputs = await p(image, p.construct_prompts(task))
  const ids = await model.generate({ ...inputs, max_new_tokens: 256 })
  const raw = p.batch_decode(ids, { skip_special_tokens: false })[0]
  const out = p.post_process_generation(raw, task, image.size)[task]
  return typeof out === 'string' ? out : ''
}

self.onmessage = async (e: MessageEvent<{ id: number; image: Blob }>) => {
  const { id, image } = e.data
  const post = (m: Record<string, unknown>) => self.postMessage({ id, ...m })
  try {
    const loaded = await load((p) => {
      if (p.status === 'progress_total') post({ type: 'progress', phase: 'getting the vision model ready', progress: p.progress / 100 })
    })
    post({ type: 'progress', phase: 'looking at the image', progress: 0 })
    const img = await RawImage.fromBlob(image)
    const caption = await run('<MORE_DETAILED_CAPTION>', img, loaded)
    post({ type: 'progress', phase: 'reading text', progress: 0.5 })
    const text = await run('<OCR>', img, loaded)
    post({ type: 'done', caption, text })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
