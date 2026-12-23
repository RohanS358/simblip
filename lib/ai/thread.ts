// The conversation, made small enough to send with every question.
//
// The last few turns go whole; anything older is folded into one-line notes, so "use the resistance from before" still means
// something ten questions later. The fold moves in steps of KEEP, not on every turn: a window that slides each time changes
// the START of what the model reads, and the on-device model then reads the whole thread again (lib/ai/run.ts conversation()).
// Pure, and no model call: a note is the question plus the result line the tutor always ends on.

import { clip } from '@/lib/ai/brief/lexical'

export interface PastTurn {
  prompt: string
  answer?: string
  script?: string
  /** What was done, when the turn was an action and not an answer: a tool's result, an edit. */
  did?: string
}

/** At least this many turns go whole, and at most 2 * KEEP - 1. */
const KEEP = 3
const NOTES = 6

function noteOf(t: PastTurn): string {
  const result = /\*\*(?:Answer|Result):?\*\*:?\s*(.+)/.exec(t.answer ?? '')?.[1]
  const said = result ?? t.answer ?? t.did ?? (t.script ? 'built a simulation' : '')
  return `- ${clip(t.prompt, 100)}${said ? ` → ${clip(said.replace(/[*#`]/g, ''), 120)}` : ''}`
}

export function compactThread(turns: PastTurn[]): { history: PastTurn[]; earlier?: string } {
  const cut = Math.max(0, Math.floor((turns.length - KEEP) / KEEP)) * KEEP
  const notes = turns.slice(Math.max(0, cut - NOTES), cut).map(noteOf)
  return { history: turns.slice(cut), ...(notes.length ? { earlier: notes.join('\n') } : {}) }
}
