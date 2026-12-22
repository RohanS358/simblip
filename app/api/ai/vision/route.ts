// Photo → structured reading, on the local vision model. The client falls back to in-browser OCR when this fails (no Ollama,
// model not pulled, timeout), so a 503 here is a normal answer, not an outage.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readPhoto, VisionUnavailableError } from '@/lib/ai/vision'

export const maxDuration = 300

// ~1.5 MB of base64 ≈ a 1600px JPEG; the client downsizes before sending, and ai-server/ caps bodies at 2 MB.
const bodySchema = z.object({ image: z.string().min(100).max(1_500_000), note: z.string().max(2000).default('') })

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const image = parsed.data.image.replace(/^data:image\/[a-z+]+;base64,/, '')
  try {
    return NextResponse.json(await readPhoto(image, parsed.data.note))
  } catch (e) {
    const msg = e instanceof VisionUnavailableError ? e.message : 'vision failed'
    return NextResponse.json({ error: msg }, { status: 503 })
  }
}
