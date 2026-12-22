'use client'

// The voice call: a button that starts it, and a bar that shows what the call is doing while it runs.

import { Loader2, Phone, PhoneOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useEngine, waitLabel } from '@/lib/ai/engine/store'
import { endCall, startCall, useCall, type CallPhase } from '@/lib/ai/call'

const LABEL: Record<CallPhase, string> = {
  off: '',
  listening: 'Listening…',
  hearing: 'Hearing you…',
  transcribing: 'Got it…',
  thinking: 'Thinking…',
  speaking: 'Speaking — talk to interrupt',
}

export function CallButton({ send, abort }: { send: (text: string) => void; abort: () => void }) {
  const phase = useCall((s) => s.phase)
  const on = phase !== 'off'
  return (
    <Button
      type="button"
      size="icon-sm"
      variant={on ? 'destructive' : 'ghost'}
      className="rounded-full"
      aria-label={on ? 'End call' : 'Start a voice call'}
      title={on ? 'End call' : 'Talk it through — a hands-free voice call'}
      onClick={() => {
        if (on) return endCall()
        startCall({ send, abort }).catch((e) =>
          toast.error(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it to start a call.' : 'Could not start the call: no microphone found.')
        )
      }}
    >
      {on ? <PhoneOff className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
    </Button>
  )
}

export function CallBar() {
  const { phase, caption, loading } = useCall()
  const waitingFor = useEngine(waitLabel)
  if (phase === 'off') return null
  const live = phase === 'listening' || phase === 'hearing'
  return (
    <div className="mb-2 flex items-start gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2" role="status" aria-live="polite">
      <span className="relative mt-1 flex h-2.5 w-2.5 shrink-0">
        {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500/60" />}
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${live ? 'bg-emerald-500' : phase === 'speaking' ? 'bg-primary' : 'bg-muted-foreground'}`} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-ui-xs font-medium">
          {(phase === 'transcribing' || phase === 'thinking') && <Loader2 className="h-3 w-3 animate-spin" />}
          {phase === 'thinking' ? waitingFor : LABEL[phase]}
          {loading > 0 && loading < 1 && <span className="text-muted-foreground">· getting the voice ready {Math.round(loading * 100)}%</span>}
        </div>
        {caption && <p className="mt-0.5 line-clamp-3 text-ui-xs text-muted-foreground">{caption}</p>}
      </div>
      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-ui-xs" onClick={endCall}>
        Hang up
      </Button>
    </div>
  )
}
