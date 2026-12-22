// Photo/question → the exact diagram it asks about.
//
// A small model writing a whole scene from scratch gets the geometry wrong too often to trust. So the model's only job is
// to READ the question into a small structured form (lib/ai/vision.ts does that for photos); drawing is done here by the
// recipes, which are exact and to scale. Each structured reading is phrased as one canonical sentence the matching recipe
// is tested to accept, so the recipes keep a single text entry point. Anything no recipe covers returns null and the
// ordinary scene lane takes it. Pure: no store, no network.

import { z } from 'zod'
import { circuitRecipe } from '@/lib/lesson/recipes'
import { cashflowRecipe } from '@/lib/lesson/cashflow-recipe'
import { mechanicsRecipe } from '@/lib/lesson/mechanics-recipe'

export const TOPICS = ['incline', 'free_fall', 'projectile', 'series_circuit', 'parallel_circuit', 'cashflow', 'other'] as const

const num = z.number().finite().nullable().optional()

/** What the vision model returns for a photographed question. Every number is in SI units (kg, m, s, degrees, V, ohm). */
export const readingSchema = z.object({
  /** The question as written, word for word, with every number. */
  question: z.string().max(4000),
  /** What the figure shows: parts, labels, values, how they connect. Empty when there is no figure. */
  figure: z.string().max(2000).default(''),
  topic: z.enum(TOPICS).catch('other'),
  given: z
    .object({
      mass: num,
      angle: num,
      friction: num,
      height: num,
      speed: num,
      voltage: num,
      count: num,
      resistances: z.array(z.number().finite()).max(6).nullable().optional(),
      horizontalForce: z.boolean().nullable().optional(),
      cost: num,
      annual: num,
      years: num,
      rate: num,
      salvage: num,
    })
    .partial()
    .default({}),
  /** The quantity the question asks for, in a few words ("acceleration of the block"). */
  asked: z.string().max(200).default(''),
})

export type Reading = z.infer<typeof readingSchema>

/** The recipe chain, same order as the lesson director: a circuit or a cash flow is unambiguous, mechanics last. */
export const recipeFor = (text: string): string | null => circuitRecipe(text) ?? cashflowRecipe(text) ?? mechanicsRecipe(text)

const has = (...xs: (number | null | undefined)[]) => xs.every((x) => typeof x === 'number' && Number.isFinite(x))

/** The one sentence a recipe is tested to accept for this reading, or null when the reading lacks what it needs. */
export function canonical(r: Reading): string | null {
  const g = r.given
  switch (r.topic) {
    case 'incline': {
      if (!has(g.mass, g.angle)) return null
      const mu = g.friction ?? 0
      return `A ${g.mass} kg block on a ${g.angle} degree incline, ${mu === 0 ? 'frictionless' : `coefficient of friction ${mu}`}${g.horizontalForce ? ', held by a horizontal rope' : ''}.`
    }
    case 'free_fall':
      return has(g.height) ? `A ${g.mass ?? 1} kg ball dropped from a height of ${g.height} m.` : null
    case 'projectile':
      return has(g.speed, g.angle) ? `A ball thrown at ${g.speed} m/s at ${g.angle} degrees.` : null
    case 'series_circuit':
    case 'parallel_circuit': {
      const rs = g.resistances ?? []
      const n = g.count ?? (rs.length || null)
      if (!has(n) || n! < 2 || n! > 6) return null
      const arrangement = r.topic === 'series_circuit' ? 'series' : 'parallel'
      return `${n} resistors in ${arrangement}${has(g.voltage) ? `, ${g.voltage} V` : ''}${rs.length ? `, ${rs.map((x) => `${x} ohm`).join(', ')}` : ''}.`
    }
    case 'cashflow':
      if (!has(g.cost, g.annual, g.years)) return null
      return `Pay ${g.cost} now and receive ${g.annual} each year for ${g.years} years at ${g.rate ?? 10}% interest${has(g.salvage) ? `, salvage ${g.salvage}` : ''}.`
    default:
      return null
  }
}

/** The exact diagram for a reading: its structured form first, then the transcribed words themselves. */
export function diagramFor(r: Reading): string | null {
  const c = canonical(r)
  return (c ? recipeFor(c) : null) ?? recipeFor(`${r.question} ${r.figure}`)
}

/** Text the model reads in place of the photo. */
export function readingText(r: Reading): string {
  return [
    `Question: ${r.question}`,
    r.figure ? `Figure: ${r.figure}` : '',
    r.asked ? `Asked: ${r.asked}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}
