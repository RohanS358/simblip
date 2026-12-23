// The tool-using lane: one small, bounded agent loop.
//
// Bounded on purpose. A 1–2B model does not plan; it picks a tool, reads the
// result, and answers. Four rounds is enough for describe → measure → reply
// and stops a confused model from looping on the user's CPU.

import { z } from 'zod'
import type { AiResponse } from '@/lib/ai/schema'
import { conversation, type AiEvent, type AiRequest, type ToolStep } from '@/lib/ai/run'
import type { ChatMessage, ChatReply, ChatRequest, ToolDef } from '@/lib/ai/engine/local'
import { getTool, runTool, toolSchema } from '@/lib/tools/registry'
import type { ToolContext } from '@/lib/tools/types'
import { routeAct, type ActPlan } from './router'

/** The slice of the engine this lane needs — so tests drive it with a script. */
export interface Chatter {
  chat(req: ChatRequest): Promise<ChatReply>
}

const MAX_ROUNDS = 4
/** Long enough for a started simulation to have something to read. */
const RUN_BEFORE_READING_MS = 800

export const AGENT_SYSTEM = `You are the SIMBLIP assistant. You operate the user's notebook with tools.
- Call a tool whenever you need a number or must do something. Use ids exactly as they appear on the page; never invent an id or a value.
- To read a value, the simulation must have been run. If a tool says there are no samples, tell the user to press Run (or call scene.run) and ask again.
- When you have what you need, answer in one or two plain sentences, with units. Do not repeat the tool output verbatim.`

const toOai = (name: string): ToolDef | null => {
  const t = getTool(name)
  return t ? { type: 'function', function: { name: t.name, description: t.summary, parameters: toolSchema(t) } } : null
}

const argsOf = (raw: string): unknown => {
  if (!raw.trim()) return {}
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

export interface ActDeps {
  engine: Chatter
  ctx: () => ToolContext
  emit: (e: AiEvent) => void
  signal?: AbortSignal
}

/** With the teacher switched on every question becomes a lesson about the open page, unless it already names a lesson
 *  ("teach me …") or is a one-word command ("run it"). */
export function planFor(req: Pick<AiRequest, 'prompt' | 'pageDigest' | 'teacher'>): ActPlan | null {
  const routed = routeAct(req.prompt, Boolean(req.pageDigest))
  if (routed?.kind === 'direct' || routed?.kind === 'quick' || !req.teacher || !req.prompt.trim()) return routed
  return { kind: 'direct', tool: 'teach.ask', args: { question: req.prompt.trim().slice(0, 600) } }
}

/** Direct requests ("teach me Ohm's law") need no model, so they run in the browser
 *  whichever backend would have answered. True when handled (a `done` was emitted). */
export async function tryDirect(req: AiRequest, ctx: ToolContext, emit: (e: AiEvent) => void): Promise<boolean> {
  if (req.tool) {
    // The user named the tool, so a failure is shown as the answer (in words), never swallowed into a guess.
    const res = await runTool(req.tool.name, req.tool.args, ctx)
    const step: ToolStep = { name: req.tool.name, args: req.tool.args, ok: res.ok, summary: res.summary }
    emit({ event: 'intent', data: 'act' })
    emit({ event: 'tool', data: step })
    emit({ event: 'done', data: { message: res.summary, toolSteps: [step] } })
    return true
  }
  const plan = planFor(req)
  if (plan?.kind !== 'direct') return false
  const res = await runTool(plan.tool, plan.args, ctx)
  if (!res.ok) return false
  const step: ToolStep = { name: plan.tool, args: plan.args, ok: true, summary: res.summary }
  emit({ event: 'intent', data: 'act' })
  emit({ event: 'tool', data: step })
  emit({ event: 'done', data: { message: res.summary, toolSteps: [step] } })
  return true
}

/** Build the `act` hook runAi() takes. Returns null for requests that are not
 *  tool requests, so the ordinary lanes handle them. */
export function makeAct({ engine, ctx, emit, signal }: ActDeps) {
  return async (req: AiRequest, _userPrompt: string): Promise<AiResponse | null> => {
    const plan = routeAct(req.prompt, Boolean(req.pageDigest))
    if (!plan) return null
    const steps: ToolStep[] = []
    const step = async (name: string, args: unknown) => {
      const res = await runTool(name, args, ctx())
      const s: ToolStep = { name, args, ok: res.ok, summary: res.summary }
      steps.push(s)
      emit({ event: 'tool', data: s })
      return res
    }

    if (plan.kind === 'direct') {
      // A miss (no lesson for this topic) falls through to the ordinary lanes
      // instead of showing a failed chip for something the user never asked by name.
      const res = await runTool(plan.tool, plan.args, ctx())
      if (!res.ok) return null
      emit({ event: 'tool', data: { name: plan.tool, args: plan.args, ok: true, summary: res.summary } })
      return { message: res.summary, toolSteps: [{ name: plan.tool, args: plan.args, ok: true, summary: res.summary }] }
    }

    if (plan.kind === 'quick') {
      await step(plan.tool, {})
      // The chip already says what happened; repeating it as a sentence under
      // the chip is noise.
      return { message: '', toolSteps: steps }
    }

    const tools = plan.tools.map(toOai).filter((t): t is ToolDef => t !== null)
    const messages: ChatMessage[] = [
      { role: 'system', content: AGENT_SYSTEM },
      // The page and the thread, as the answer lane has them: "how fast is it now?" is about something said before.
      ...conversation(req),
      { role: 'user', content: req.prompt },
    ]
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const reply = await engine.chat({
        messages,
        tools,
        // First round MUST call a tool. Left on 'auto', a small model answers a
        // measurement question from imagination ("the mass is moving at 9.81 m/s")
        // without ever looking at the simulation — measured on Qwen3-0.6B.
        toolChoice: round === 0 ? 'required' : 'auto',
        maxTokens: 400,
        signal,
        onToken: (c) => emit({ event: 'token', data: c }),
      })
      if (reply.toolCalls.length === 0) {
        return { message: reply.content || steps.at(-1)?.summary || 'I could not work that out from the page. Try naming the object, for example \u201chow fast is the ball?\u201d.', toolSteps: steps }
      }
      messages.push({
        role: 'assistant',
        content: reply.content,
        tool_calls: reply.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })),
      })
      for (const call of reply.toolCalls) {
        const args = argsOf(call.arguments)
        const allowed = plan.tools.includes(call.name)
        const res = !allowed
          ? { ok: false, summary: `Tool ${call.name} is not available here. Use: ${plan.tools.join(', ')}` }
          : args === undefined
            ? { ok: false, summary: 'Arguments were not valid JSON.' }
            : await step(call.name, args)
        if (!allowed || args === undefined) {
          const s: ToolStep = { name: call.name, args: call.arguments, ok: false, summary: res.summary }
          steps.push(s)
          emit({ event: 'tool', data: s })
        }
        // "How fast is it moving?" with nothing running: run it for a moment and read again, rather than tell the student to.
        let told = res
        if (call.name === 'scene.measure' && allowed && args !== undefined && !res.ok && /no samples/i.test(res.summary) && plan.tools.includes('scene.run')) {
          if ((await step('scene.run', {})).ok) {
            await new Promise((r) => setTimeout(r, RUN_BEFORE_READING_MS))
            told = await step(call.name, args)
            const channels = /Available: ([^,\s]+)/.exec(told.summary)
            if (!told.ok && channels) told = await step(call.name, { ...(args as object), channel: channels[1] })
          }
        }
        messages.push({ role: 'tool', tool_call_id: call.id, content: told.summary })
      }
    }
    return { message: steps.at(-1)?.summary ?? 'I could not finish that.', toolSteps: steps }
  }
}

export const toolStepSchema = z.object({ name: z.string(), args: z.unknown(), ok: z.boolean(), summary: z.string() })
