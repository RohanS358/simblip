'use client'

// Ask out loud: click to start, click again to stop. Whisper transcribes on this device (lib/ai/speech.ts): the words so far
// go to `onPartial` while the student speaks, the finished text to `onText`. Nothing is uploaded.

import { useEffect, useRef, useState, type RefObject } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { prepareSpeech, startRecording, transcribe } from '@/lib/ai/speech'

type State = { kind: 'idle' } | { kind: 'recording' } | { kind: 'working'; phase: string }

/** Set while a recording runs, so the box it writes into can end it: Enter finishes and sends, typing takes over. */
export interface Dictation { finish: () => Promise<string>; cancel: () => void }

export function MicButton({ onText, onStart, onStop, onPartial, dictation, disabled, className }: {
  onText: (text: string) => void
  onStart?: () => void
  /** The recording is over, however it ended. */
  onStop?: () => void
  onPartial?: (text: string) => void
  dictation?: RefObject<Dictation | null>
  disabled?: boolean
  className?: string
}) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const rec = useRef<Awaited<ReturnType<typeof startRecording>> | null>(null)
  useEffect(() => () => rec.current?.cancel(), [])
  const progress = (phase: string, p: number) => setState((s) => (s.kind === 'working' ? { kind: 'working', phase: p > 0 && p < 1 ? `${phase} ${Math.round(p * 100)}%` : 'Listening back…' } : s))

  /** End the recording and return everything that was said. `quick`: it is being sent as it stands in the box, so only the
   *  last words are missing and the live model catches those; otherwise the careful model reads it all again. */
  const finish = async (quick = false): Promise<string> => {
    const r = rec.current
    rec.current = null
    if (dictation) dictation.current = null
    if (!r) return ''
    onStop?.()
    setState({ kind: 'working', phase: 'Listening back…' })
    try {
      const text = await transcribe(await r.stop(), progress, quick)
      if (!text) toast.message("I didn't catch that. Try again a little closer to the mic.")
      return text
    } catch (e) {
      toast.error(`Could not understand the recording: ${e instanceof Error ? e.message : String(e)}`)
      return ''
    } finally {
      setState({ kind: 'idle' })
    }
  }

  const click = async () => {
    if (state.kind === 'working') return
    if (state.kind === 'idle') {
      try {
        rec.current = await startRecording(onPartial, progress)
        setState({ kind: 'recording' })
        if (dictation) dictation.current = { finish: () => finish(true), cancel: () => { rec.current?.cancel(); rec.current = null; dictation.current = null; onStop?.(); setState({ kind: 'idle' }) } }
        onStart?.()
      } catch (e) {
        toast.error(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in the browser to ask out loud.' : 'No microphone found.')
      }
      return
    }
    const text = await finish()
    if (text) onText(text)
  }

  const label = state.kind === 'recording' ? 'Stop recording' : state.kind === 'working' ? state.phase : 'Ask out loud'
  return (
    <Button
      type="button"
      size="icon-sm"
      variant={state.kind === 'recording' ? 'destructive' : 'ghost'}
      className={`rounded-full ${state.kind === 'recording' ? 'animate-pulse' : ''} ${className ?? ''}`}
      disabled={disabled && state.kind === 'idle'}
      onPointerEnter={() => void prepareSpeech()}
      onFocus={() => void prepareSpeech()}
      onClick={() => void click()}
      aria-label={label}
      title={label}
    >
      {state.kind === 'recording' ? <Square className="h-3 w-3 fill-current" /> : state.kind === 'working' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
    </Button>
  )
}
