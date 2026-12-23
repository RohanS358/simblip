// SimScript generation: one model call, verified before it reaches the canvas.
//
// This replaces the 103-tool function-calling agent that used to live in
// ollama.ts + tools.ts. Measured on an RTX 4060, same prompt for both:
//
//                    SimScript      tool-calling
//   system prompt     1,021 tok      17,981 tok
//   warm round          ~2.2 s          ~11.9 s
//   rounds                   1        up to 24
//
// The tool catalog was re-sent on every step of the loop, and tool-call JSON
// is ~5x more verbose per object than `create("bulb", {R:20});`. SimScript is
// simply a denser encoding of the same scene.
//
// The pipeline is:
//
//   generate ──▶ verify ──▶ ok? ──▶ script
//    (~2.2s)     (<1ms)      │
//                   ▲        └─no─▶ repair (max 2, ~2.2s each)
//                   └─────────────────┘
//
// The economics that make this work: VERIFICATION IS FREE, GENERATION IS NOT.
// The common case pays nothing for safety, and only a genuine failure costs a
// round. See lib/ai/simscript-lint.ts for what "verify" covers.

import { hangFromHinge, unboxCircuit } from '@/lib/scene/fit-box'
import { lintSimScript } from './simscript-lint'
import { autofixSimScript } from './simscript-fix'
import { fewShotMessages } from './few-shot'
import { SIMSCRIPT_SYSTEM_PROMPT } from './simscript-corpus'

/** How many repair attempts before giving up and reporting honestly. A model
 *  that has not converged in two tries is not going to on the third — it just
 *  burns latency. Measured: the worst real failure converged in two. */
const MAX_REPAIRS = 2

export class GeneratorUnavailableError extends Error {}

/**
 * A backend that turns a prompt into SimScript text.
 *
 * Both implementations share the same system prompt and the same output
 * format, which is exactly what makes them interchangeable — the
 * representation choice, not an abstraction layer, is what buys the
 * portability.
 */
export interface SimScriptGenerator {
  readonly name: string
  /** `onToken` is DISPLAY ONLY. It fires as text arrives so the UI can show
   *  the script being written (~2.1s of the ~2.2s is generation, so this is
   *  the whole perceived-speed win). It is never the authoritative output —
   *  only the verified return value is, because a script can only be checked
   *  once it is complete. */
  generate(
    system: string,
    user: string,
    onToken?: (chunk: string) => void,
    /** Worked examples inserted as prior turns, before the real question.
     *  See lib/ai/few-shot.ts for why this is the highest-value lever here. */
    shots?: { role: 'user' | 'assistant'; content: string }[],
    /** Output budget in tokens. Defaults to the SimScript figure — a scene is
     *  short. A prose answer is not: measured, a filters short-note ran 2445
     *  characters and was cut mid-word at the 700-token default, which then
     *  surfaced downstream as an orphaned `**` on a slide. See EXPLAIN_TOKENS. */
    maxTokens?: number,
    /** A JSON Schema the output must satisfy — grammar-constrained decoding (Ollama `format`),
     *  so structured replies are valid by construction. Backends that cannot constrain ignore it;
     *  callers still validate. */
    format?: object
  ): Promise<string>
}
// ── Stream readers ──────────────────────────────────────────────────────────
// Two wire formats, one job: hand each text chunk to `onToken` and return the
// full text at the end. Both must tolerate a chunk boundary landing mid-line,
// which is why the trailing partial line is carried over rather than parsed.

/** Ollama: newline-delimited JSON, one object per token. */
async function readNdjson(
  res: Response,
  pick: (o: unknown) => string | undefined,
  onToken: (chunk: string) => void
): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? '' // last element may be a partial line
    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const piece = pick(JSON.parse(line))
        if (piece) { full += piece; onToken(piece) }
      } catch {
        // A malformed line is not worth failing the whole generation over.
      }
    }
  }
  return full
}

// ── Local: Ollama ───────────────────────────────────────────────────────────

/** ~4 chars/token is the standard rough figure and is plenty here — this only
 *  ever sizes a context window upward, so erring high is free and erring low
 *  is a truncated generation. */
const estimateTokens = (s: string) => Math.ceil(s.length / 4)
/** Ollama is happiest with power-of-two context windows. */
const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)))

/** Output budget for a SimScript scene. A scene is a handful of create()
 *  calls; 700 tokens has always been ample. */
export const SCRIPT_TOKENS = 700

/** Output budget for a prose answer. A derivation or a multi-part short note
 *  is far longer than a scene: measured, "explain high-pass, low-pass,
 *  band-pass and band-stop filters" ran 2445 characters and was still cut
 *  mid-word at 700 tokens, losing the last section outright. Truncation is
 *  silent — the answer simply stops — so this is sized to clear the longest
 *  answers in the course's own question set with headroom. */
export const EXPLAIN_TOKENS = 2000

/** Ollama RELOADS a model whenever num_ctx changes (measured: 8.4 s for the 0.6B scene model), so sizing the context
 *  to each prompt reloaded it every time requests alternated between short and long. One fixed size covers a normal
 *  question plus a full answer, matches the warm-up, and fits both lanes' models on an 8 GB card; only a prompt that
 *  genuinely does not fit pays for a bigger one. */
export const BASE_CTX = 4096
export const ctxFor = (need: number) => (need <= BASE_CTX ? BASE_CTX : nextPow2(need))

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? 'http://localhost:11434'
/** Set when OLLAMA_HOST is the separate AI server (ai-server/), which requires a bearer key. */
const ollamaAuth = (): Record<string, string> => (process.env.OLLAMA_API_KEY ? { Authorization: `Bearer ${process.env.OLLAMA_API_KEY}` } : {})
/** The default for both lanes. `simblip-simscript` is not a stock model: it
 *  is built by buildModelfile() (lib/ai/simscript-corpus.ts) with the
 *  SimScript prompt and twelve few-shots baked into its template. */
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'simblip-simscript'

/** Per-lane model overrides.
 *
 *  The two lanes want different things from a model and are separate calls,
 *  so there is no reason they must share one. Writing SimScript is a coding
 *  task — the default is a code-specialised base (qwen2.5-coder) fine-tuned
 *  on the corpus. Writing a derivation is prose and mathematics, where a
 *  larger general model is often better and none of the SimScript tuning
 *  applies.
 *
 *  Falls back to OLLAMA_MODEL, so setting nothing keeps today's behaviour
 *  exactly and setting only OLLAMA_MODEL still moves both lanes together. */
const OLLAMA_SCRIPT_MODEL = process.env.OLLAMA_SCRIPT_MODEL ?? OLLAMA_MODEL
const OLLAMA_EXPLAIN_MODEL = process.env.OLLAMA_EXPLAIN_MODEL ?? OLLAMA_MODEL
/** Per-call ceiling. 60s was sized for a lone SimScript scene (~2.2s warm),
 *  but a "both" request runs the explain lane AND the script lane back to
 *  back on one GPU, and a prose answer now has a 2000-token budget. Measured:
 *  a pendulum "slides + simulation" turn spent long enough on the answer that
 *  the scene call hit 60s and was dropped, surfacing as a deck with no
 *  simulation. The route itself allows 300s (maxDuration), so this was the
 *  binding limit, not a safety one. */
const OLLAMA_TIMEOUT_MS = 120_000

/** Build a generator bound to one Ollama model. Everything below is
 *  model-agnostic — a plain /api/chat call with a system role — so the model
 *  name is the only thing that varies between lanes. */
export function makeOllamaGenerator(model: string): SimScriptGenerator {
  return {
  name: `ollama:${model}`,
  async generate(system, user, onToken, shots, maxTokens, format) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS)
    try {
      const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ollamaAuth() },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            ...(shots ?? []),
            { role: 'user', content: user },
          ],
          stream: !!onToken,
          ...(format ? { format } : {}),
          // Cold start measured at 8.7s — nearly 4x the warm generation
          // itself, and the single largest component of perceived latency.
          // Keeping the weights resident removes it entirely.
          keep_alive: '30m',
          // The prompt is ~1k tokens, so a large context window buys nothing
          // and costs KV cache on an 8GB card. (The old tool path needed
          // 32768 purely to fit its own tool schemas.) num_ctx must still
          // cover prompt + output, so it grows with an enlarged budget —
          // otherwise a longer answer silently pushes the prompt out.
          options: {
            temperature: 0.2,
            num_ctx: ctxFor(estimateTokens(system + (shots ?? []).map((s) => s.content).join('') + user) + (maxTokens ?? SCRIPT_TOKENS) + 512),
            num_predict: maxTokens ?? SCRIPT_TOKENS,
          },
        }),
        signal: controller.signal,
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new Error(`Ollama responded ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`)
      }
      if (!onToken) {
        const json = (await res.json()) as { message?: { content?: string } }
        return json.message?.content ?? ''
      }
      // Ollama streams newline-delimited JSON, one object per token.
      return await readNdjson(res, (o) => (o as { message?: { content?: string } }).message?.content, onToken)
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') {
        throw new GeneratorUnavailableError(`Ollama timed out after ${OLLAMA_TIMEOUT_MS / 1000}s`)
      }
      throw new GeneratorUnavailableError(
        `Couldn't reach Ollama at ${OLLAMA_HOST} (model "${model}"). Run \`ollama serve\`, then try again.`
      )
    } finally {
      clearTimeout(timer)
    }
  },
  }
}

/** The script lane's generator, and the default everything else picks up. */
export const ollamaGenerator: SimScriptGenerator = makeOllamaGenerator(OLLAMA_SCRIPT_MODEL)

/** The explain lane's generator. Identical unless OLLAMA_EXPLAIN_MODEL is set. */
export const ollamaExplainGenerator: SimScriptGenerator =
  OLLAMA_EXPLAIN_MODEL === OLLAMA_SCRIPT_MODEL ? ollamaGenerator : makeOllamaGenerator(OLLAMA_EXPLAIN_MODEL)

/** Which lane is asking. Only affects WHICH local model is chosen. Defaults to 'script'. */
export type Lane = 'script' | 'explain'

/**
 * The server's model: Ollama, when one is reachable (a dev machine, or OLLAMA_HOST pointing at an AI server).
 * There is NO hosted fallback: students run the assistant in their own browser (lib/ai/engine), so a server with no
 * Ollama says so and the panel offers the on-device download instead.
 */
export async function pickGenerator(
  lane: Lane = 'script',
  /** Explicit local model, chosen by the user in the AI panel. Ignored when
   *  no local Ollama is reachable — the hosted fallback is one model. */
  model?: string
): Promise<SimScriptGenerator> {
  const local = model
    ? makeOllamaGenerator(model)
    : lane === 'explain'
      ? ollamaExplainGenerator
      : ollamaGenerator
  if (process.env.AI_BACKEND === 'ollama') return local
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 400)
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: controller.signal, headers: ollamaAuth() })
    clearTimeout(timer)
    if (res.ok) return local
  } catch {
    // no Ollama here
  }
  throw new GeneratorUnavailableError(NO_SERVER_MODEL)
}

/** What a student sees when the server has no model — the deployed case. */
export const NO_SERVER_MODEL =
  'The assistant runs on your own device. Download the on-device model from the card above (one time, then it works offline), and ask again.'

// ── The pipeline ────────────────────────────────────────────────────────────

export interface GenerateResult {
  /** Verified SimScript, ready to execute. */
  script: string
  /** How many model calls it took (1 = clean first pass). */
  attempts: number
  /** Which backend produced it — surfaced for debugging, not to the user. */
  backend: string
  /** Non-fatal notes from the verifier (stripped fences, etc.). */
  warnings: string[]
}

export class GenerationFailedError extends Error {
  constructor(message: string, readonly script: string, readonly errors: string[]) {
    super(message)
  }
}

/**
 * Build the repair prompt.
 *
 * Deliberately narrow: the model is shown its own script and the exact
 * problems, and told to change nothing else. Open-ended "try again" makes a
 * small model rewrite the whole scene and lose the parts that were correct.
 */
function repairPrompt(script: string, errors: string[], ask: string): string {
  return [
    // Without this the fix is made blind: "R3 is not defined" is as easily cured by dropping R3 as by adding it.
    `The student asked for: ${ask.slice(0, 600)}`,
    '',
    'Your previous SimScript had errors. Fix ONLY these problems and return the corrected script.',
    'Keep everything that was already correct — do not redesign the scene, do not add components.',
    '',
    'Errors:',
    ...errors.map((e) => `- ${e}`),
    '',
    'Your previous script:',
    script,
  ].join('\n')
}

/**
 * Generate verified SimScript for a prompt.
 *
 * Throws GenerationFailedError when the model cannot produce a valid script
 * within the repair budget — the caller should surface that honestly rather
 * than pushing a broken scene onto the user's canvas.
 */
export async function generateSimScript(
  userPrompt: string,
  opts: {
    generator?: SimScriptGenerator
    systemPrompt?: string
    /** Display-only token callback; see SimScriptGenerator.generate. Fires on
     *  the FIRST attempt only — streaming a repair would show the user the
     *  script being rewritten, which reads as a glitch rather than progress. */
    onToken?: (chunk: string) => void
    /** How many worked examples to put in front of the question. Left unset
     *  this is the measured default; scripts/ai-sweep.mjs varies it, because
     *  the examples ARE the prompt — a scene is ~300 output tokens against a
     *  system prompt plus k full scripts of input, so k is the single biggest
     *  compute dial in the pipeline and it should be measured, not assumed. */
    shots?: number
    /** Repair rounds after the first attempt. Defaults to MAX_REPAIRS; a scene that only ACCOMPANIES an answer gets
     *  fewer, because each round is a full generation the student waits through. */
    repairs?: number
    /** The closest working scene, as the ONLY example: a small model follows one near one better than several far ones. */
    example?: { role: 'user' | 'assistant'; content: string }[]
    /** The request in the student's own words, when `userPrompt` has the page and the thread around it. */
    ask?: string
    /** Faults the linter does not look for. */
    check?: (script: string) => string[]
  } = {}
): Promise<GenerateResult> {
  const generator = opts.generator ?? (await pickGenerator())
  const system = opts.systemPrompt ?? SIMSCRIPT_SYSTEM_PROMPT

  // Worked examples closest to this request. The corpus built these all
  // along and nothing ever sent them to the model; retrieving four lifted
  // lint-clean output from 7/15 to 12/15 on held-out course prompts.
  const shots = opts.example ?? fewShotMessages(userPrompt, opts.shots)

  let prompt = userPrompt
  let lastScript = ''
  let lastErrors: string[] = []

  for (let attempt = 1; attempt <= (opts.repairs ?? MAX_REPAIRS) + 1; attempt++) {
    // Examples go only to the first attempt. A repair turn already carries
    // the script being fixed, and re-showing four unrelated scenes invites
    // the model to redesign rather than repair.
    const raw = await generator.generate(
      system,
      prompt,
      attempt === 1 ? opts.onToken : undefined,
      attempt === 1 ? shots : undefined
    )
    // Verify, then try to repair WITHOUT the model before spending a round on
    // it. Most first-pass failures are mechanical — an invented channel name,
    // a reserved word, a missing system wrapper — and lib/ai/simscript-fix.ts
    // fixes those from the registries for free. Only what survives that is
    // worth ~2.2s of GPU. Both passes are microseconds, and the fix pass runs
    // only on a failure, so a clean generation pays nothing for any of it.
    let result = lintSimScript(unboxCircuit(hangFromHinge(raw)))
    if (!result.ok) {
      const fixed = autofixSimScript(result.cleaned)
      if (fixed.notes.length > 0) {
        const relinted = lintSimScript(fixed.code)
        // The notes ride along as warnings: a habit the model repeats every
        // time is a corpus problem, and silently patching it would hide that.
        result = { ...relinted, warnings: [...relinted.warnings, ...fixed.notes] }
      }
    }
    const faults = result.ok ? opts.check?.(result.cleaned) ?? [] : []
    if (faults.length) result = { ...result, ok: false, errors: faults }
    lastScript = result.cleaned
    lastErrors = result.errors

    if (result.ok) {
      return {
        script: result.cleaned,
        attempts: attempt,
        backend: generator.name,
        warnings: result.warnings,
      }
    }
    prompt = repairPrompt(result.cleaned, result.errors, opts.ask ?? userPrompt)
  }

  throw new GenerationFailedError(
    "The model couldn't produce a valid simulation for that request. Try rephrasing it.",
    lastScript,
    lastErrors
  )
}

/**
 * Load the local model's weights without doing any real work.
 *
 * Cold start is 8.7s on an RTX 4060 — nearly 4x the warm generation. Calling
 * this once at server start means the first real user request pays only the
 * ~2.2s generation, not 11s. Failure is deliberately silent: this is an
 * optimisation, and a machine with no Ollama is a supported configuration.
 */
export async function prewarm(): Promise<void> {
  // Both lanes, when they differ: a "both" request runs them back to back, so
  // leaving the second model cold just moves the 8.7s cold start onto the
  // first user who asks a question that needs it. Deduped, so the common
  // single-model setup still fires exactly one warmup.
  const models = [...new Set([OLLAMA_SCRIPT_MODEL, OLLAMA_EXPLAIN_MODEL])]
  await Promise.all(models.map((m) => warmOne(m)))
}

async function warmOne(model: string): Promise<void> {
  try {
    await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ollamaAuth() },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'hi' }],
        stream: false,
        keep_alive: '30m',
        options: { num_predict: 1, num_ctx: BASE_CTX },
      }),
    })
  } catch {
    // No local model here — the hosted backend needs no warming.
  }
}

/** What the panel's model picker may offer: the models a reachable Ollama has pulled, or none (on-device only). */
export async function listModels(): Promise<{ backend: 'ollama' | 'device'; models: string[]; default: string }> {
  const local = await ollamaTags()
  return local ? { backend: 'ollama', models: local, default: OLLAMA_SCRIPT_MODEL } : { backend: 'device', models: [], default: '' }
}

/** Model names Ollama has pulled, or null when no local server answered. */
async function ollamaTags(): Promise<string[] | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 800)
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: controller.signal, headers: ollamaAuth() })
    clearTimeout(timer)
    if (!res.ok) return null
    const json = (await res.json()) as { models?: { name?: string }[] }
    return (json.models ?? []).map((m) => m.name).filter((n): n is string => !!n).sort()
  } catch {
    return null
  }
}
