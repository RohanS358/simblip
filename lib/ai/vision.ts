// Reading a photographed question with a LOCAL vision model.
//
// Every scene/explain model here is text-only, so a photo used to go through OCR — which reads printed words and loses the
// figure, and the figure (a ramp, a circuit) is usually the question. Gemma 4 E4B runs in the same Ollama as the other lanes
// (or behind ai-server/, which passes /api/chat through) and can see. It is asked for one small JSON object, constrained by a
// schema, which lib/ai/question-diagram.ts turns into an exact diagram. Server only: it talks to Ollama.

import { readingSchema, TOPICS, type Reading } from '@/lib/ai/question-diagram'
import { prewarm } from '@/lib/ai/generate'

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? 'http://localhost:11434'
const VISION_MODEL = process.env.OLLAMA_VISION_MODEL ?? 'gemma4:e4b'
const TIMEOUT_MS = 120_000

const SYSTEM = `You read photos of students' homework and exam questions. Return ONLY a JSON object:
- question: the question text word for word, with every number and unit.
- figure: what any diagram shows — every part, label, value and how parts connect. "" if there is no diagram.
- topic: one of ${TOPICS.join(', ')}. Use "other" unless the question is clearly one of the named kinds.
- given: the numbers stated, in SI units (kg, m, m/s, degrees, V, ohm). Use only keys that apply:
  mass, angle, friction (coefficient; 0 if frictionless), height, speed, voltage, count (number of resistors),
  resistances (list), horizontalForce (true if a horizontal rope/force holds the body), cost, annual, years, rate (percent), salvage.
  Never invent a number that is not in the photo or the student's note.
- asked: the quantity the question asks for, in a few words.`

const FORMAT = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    figure: { type: 'string' },
    topic: { type: 'string', enum: [...TOPICS] },
    given: { type: 'object' },
    asked: { type: 'string' },
  },
  required: ['question', 'figure', 'topic', 'given', 'asked'],
}

export class VisionUnavailableError extends Error {}

/** Read one photo (base64, no data: prefix). `note` is whatever the student typed with it. */
export async function readPhoto(imageB64: string, note: string): Promise<Reading> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(process.env.OLLAMA_API_KEY ? { Authorization: `Bearer ${process.env.OLLAMA_API_KEY}` } : {}) },
      body: JSON.stringify({
        model: VISION_MODEL,
        stream: false,
        think: false,
        // gemma4:e4b (9.6 GB) is bigger than an 8 GB card: loading it evicts the chat models. Release it as soon as the
        // photo is read, and the chat models are re-warmed below, so the question that follows a photo starts warm.
        keep_alive: 0,
        format: FORMAT,
        options: { temperature: 0 },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: note.trim() ? `Student's note: ${note.trim()}` : 'Read this question.', images: [imageB64] },
        ],
      }),
      signal: controller.signal,
    })
    if (!res.ok) throw new VisionUnavailableError(`vision model returned ${res.status}`)
    const data = (await res.json()) as { message?: { content?: string } }
    const raw = data.message?.content ?? ''
    // Constrained decoding returns bare JSON; a model that ignores the format still usually wraps one object in prose.
    const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
    const parsed = readingSchema.safeParse(JSON.parse(json || '{}'))
    if (!parsed.success || !parsed.data.question.trim()) throw new VisionUnavailableError('the vision model could not read this photo')
    void prewarm()
    return parsed.data
  } catch (e) {
    if (e instanceof VisionUnavailableError) throw e
    throw new VisionUnavailableError(controller.signal.aborted ? `vision model timed out after ${TIMEOUT_MS / 1000}s` : `vision model unreachable: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    clearTimeout(timer)
  }
}
