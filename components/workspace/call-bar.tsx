'use client'

// The voice call: a button that starts it, and a short status shown while it runs.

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
  speaking: 'Speaking…',
}

export function CallButton({ send, abort, replay }: { send: (text: string) => void; abort: () => void; replay?: () => void }) {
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
        startCall({ send, abort, replay }).catch((e) =>
          toast.error(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it to start a call.' : 'Could not start the call: no microphone found.')
        )
      }}
    >
      {on ? <PhoneOff className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
    </Button>
  )
}

/** What the call is doing, in a few words beside the buttons. The words themselves are written in the message box. */
export function CallStatus() {
  const phase = useCall((s) => s.phase)
  const loading = useCall((s) => s.loading)
  const voice = useCall((s) => s.voice)
  const sounding = useCall((s) => s.sounding)
  const building = useCall((s) => s.building)
  const waitingFor = useEngine(waitLabel)
  if (phase === 'off') return null
  const live = phase === 'listening' || phase === 'hearing'
  const pct = (p: number) => `${Math.round(p * 100)}%`
  const label = loading > 0 && loading < 1 ? `Mic… ${pct(loading)}`
    // An answer shown without its sound: the voice is being made, or still downloading.
    : phase === 'speaking' && !sounding && building ? 'Building it…'
    : phase === 'speaking' && !sounding ? (voice > 0 ? `Voice… ${pct(voice)}` : 'Voice…')
    : phase === 'thinking' ? waitingFor.replace(/ (the|your) \w+/, '') : LABEL[phase]
  return (
    <span role="status" data-call-phase={phase} title={voice > 0 ? `Downloading the voice, once (${pct(voice)}). Keep talking: answers are written until it is ready.` : phase === 'speaking' ? 'Talk to interrupt' : label} className="flex min-w-0 items-center gap-1.5 text-ui-xs font-medium text-muted-foreground">
      {phase === 'transcribing' || phase === 'thinking'
        ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
        : <span className={`h-2 w-2 shrink-0 rounded-full ${live ? 'animate-pulse bg-emerald-500' : 'bg-primary'}`} />}
      <span className="truncate">{label}</span>
    </span>
  )
}
