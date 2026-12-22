'use client'

// Ask out loud: click to start, click again to stop. The recording is transcribed by Whisper on this device
// (lib/ai/speech.ts) and handed to `onText`. Nothing is uploaded.

import { useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { startRecording, transcribe } from '@/lib/ai/speech'

type State = { kind: 'idle' } | { kind: 'recording' } | { kind: 'working'; phase: string }

export function MicButton({ onText, disabled, className }: { onText: (text: string) => void; disabled?: boolean; className?: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const rec = useRef<Awaited<ReturnType<typeof startRecording>> | null>(null)
  useEffect(() => () => rec.current?.cancel(), [])

  const click = async () => {
    if (state.kind === 'working') return
    if (state.kind === 'idle') {
      try {
        rec.current = await startRecording()
        setState({ kind: 'recording' })
      } catch (e) {
        toast.error(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in the browser to ask out loud.' : 'No microphone found.')
      }
      return
    }
    const r = rec.current
    rec.current = null
    if (!r) return setState({ kind: 'idle' })
    setState({ kind: 'working', phase: 'Listening back…' })
    try {
      const text = await transcribe(await r.stop(), (phase, p) => setState({ kind: 'working', phase: p > 0 ? `${phase} ${Math.round(p * 100)}%` : phase }))
      if (text) onText(text)
      else toast.message("I didn't catch that. Try again a little closer to the mic.")
    } catch (e) {
      toast.error(`Could not understand the recording: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setState({ kind: 'idle' })
    }
  }

  const label = state.kind === 'recording' ? 'Stop and ask' : state.kind === 'working' ? state.phase : 'Ask out loud'
  return (
    <Button
      type="button"
      size="icon-sm"
      variant={state.kind === 'recording' ? 'destructive' : 'ghost'}
      className={`rounded-full ${state.kind === 'recording' ? 'animate-pulse' : ''} ${className ?? ''}`}
      disabled={disabled && state.kind === 'idle'}
      onClick={() => void click()}
      aria-label={label}
      title={label}
    >
      {state.kind === 'recording' ? <Square className="h-3 w-3 fill-current" /> : state.kind === 'working' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
    </Button>
  )
}
