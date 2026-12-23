// Worked solutions whose numbers are computed, not guessed.
//
// A small model picks a sensible formula and then invents the digits: "1/(2π√(0.15·100e-6)) ≈ 13.02 Hz" (it is 41.09). So for a
// calculation it writes only the reasoning, one short line per step, and this file does the arithmetic, the units and the
// typesetting. The student reads: what is given, each step as formula = substitution = result, and the answers. It is also a
// quarter of the text for the model to write, so the answer arrives sooner.
//
//   given R = 20 ohm
//   XL = 2*pi*f*L : inductive reactance : ohm
//   solve 14*I1 - 8*I2 = 24, 12*I2 - 8*I1 = -12 : mesh currents : A
//   say The current lags, because XL is larger than XC.
//   answer XL, I1
//
// Anything wrong (an unknown name, a value the question never gave, an efficiency above 1) becomes a precise fault for one
// repair. Pure: text in, Markdown out.

import { evalExpr, exprTex, type Scope } from '@/lib/formula/engine'
import { sheetFor } from '@/lib/ai/formulas'

// ── Is this a calculation? ──────────────────────────────────────────────────
const ASKS = /\b(?:find|calculate|determine|compute|estimate|evaluate|design|how (?:much|many|long|far|fast|large|big)|what (?:is|are|will be|would be) the)\b/i
/** Worked out by rule or by table, not by formula. */
const NOT_FORMULA = /\b(?:deriv(?:e|ation)|prove|compare|difference between|explain|truth table|karnaugh|k-?map|flip-?flops?|scheduling|round[- ]robin|page (?:replacement|faults?)|write (?:a|the) (?:program|code)|convert\b(?! the (?:energy|power))|simplify\b|shortest path|subnet)/i
export const isCalculation = (q: string): boolean => ASKS.test(q) && !NOT_FORMULA.test(q) && (q.replace(/\b[A-Z]\d\b/g, '').match(/\d+(?:\.\d+)?/g) ?? []).length >= 2

// ── What the model is told ──────────────────────────────────────────────────
export const WORKED_SYSTEM = `You solve engineering problems for a student. A calculator does all the arithmetic: you write only the steps, one per line, and never a computed number.

KINDS OF LINE
given d = 25 mm
s = F/A : stress : MPa
solve Ia + Ib = It, Ia - Ib = dI : branch currents : A
say The stress is below the limit, so the rod does not yield.
answer s, Ia

RULES
- First a "given" line for every value listed under VALUES, with its unit as written, under the name the formula sheet uses for it.
- Then one line per step: the name, the formula, what it is, its unit. Keep the names and formulas of the sheet; leave out what is not asked for.
- "solve" is only for simultaneous equations.
- Formulas in plain text: * / ^ sqrt() exp() log() is natural log, log10() sin() cos() tan() atan() acos() pi. Always write * between names.
- Never convert units: the calculator turns mm into m, degrees into radians and % into a fraction.
- "answer" names everything the problem asked for. Do not make up a value.`

const EXAMPLE: { role: 'user' | 'assistant'; content: string }[] = [
  { role: 'user', content: `FORMULA SHEET
# Elastic bar
A = pi*d^2/4 : area : m2
s = F/A : stress : Pa
dl = F*L/(A*E) : extension : m
U = 0.5*F*dl : strain energy : J
(values: d diameter; F pull; L length; E)

PROBLEM
A steel rod 25 mm in diameter and 1.5 m long carries a pull of 40 kN. E = 210 GPa. Find the stress, the extension and the strain energy, and say whether it yields at 250 MPa.
VALUES: 25 mm (steel rod), 1.5 m (steel rod diameter), 40 kN (long carries pull), 210 GPa (E), 250 MPa (whether yields)` },
  { role: 'assistant', content: `given d = 25 mm
given L = 1.5 m
given F = 40 kN
given E = 210 GPa
given sy = 250 MPa
A = pi*d^2/4 : area : m2
s = F/A : stress : MPa
dl = F*L/(A*E) : extension : mm
U = 0.5*F*dl : strain energy : J
say The stress is well below 250 MPa, so the rod does not yield.
answer s, dl, U` },
]

/** The names a sheet uses without working them out: the values the problem has to supply. */
const needs = (lines: string): string[] => {
  const steps = lines.split('\n').filter((l) => !/^(?:note|if) /.test(l)).map((l) => l.split(' : ')[0])
  const made = new Set(steps.flatMap((l) => (l.startsWith('solve ') ? (l.split(' for ')[1] ?? '').split(', ') : [l.split(' = ')[0]])))
  return [...new Set(steps.flatMap((l) => symbolsIn(l.startsWith('solve ') ? l.slice(6).split(' for ')[0] : l.split(' = ').slice(1).join(' '))))].filter((n) => !made.has(n) && n !== 'pi' && n !== 'g')
}

export function workedPrompt(question: string): { system: string; prior: typeof EXAMPLE; user: string } {
  const sheet = sheetFor(question).map((s) => `# ${s.topic}\n${s.lines.split('\n').filter((l) => !l.startsWith('if ')).join('\n')}${s.uses ? `\n(values: ${s.uses})` : needs(s.lines).length ? `\n(values: ${needs(s.lines).join(', ')})` : ''}`).join('\n')
  const values = valuesIn(question).map((v) => (v.near ? `${v.text} (${v.near})` : v.text)).join(', ')
  return { system: WORKED_SYSTEM, prior: EXAMPLE, user: `${sheet ? `FORMULA SHEET\n${sheet}\n\n` : ''}PROBLEM\n${question}${values ? `\nVALUES: ${values}` : ''}` }
}

export const repairWorked = (ask: string, program: string, faults: string[]): string =>
  `${ask}\n\nA FIRST TRY\n${program.trim()}\n\nWHAT IS WRONG WITH IT\n${faults.slice(0, 6).map((f) => `- ${f}`).join('\n')}\n\nWrite the whole solution to the PROBLEM again, corrected, one line per step.`

/** The numbers a problem gives, with their units. */
export function valuesIn(q: string): { num: number; unit: string; text: string; near: string }[] {
  const t = q.replace(/(\d),(?=\d{3})/g, '$1').replace(/\b(\d+) in (\d{2,})\b/g, (_, a: string, b: string) => String(Number(a) / Number(b))).replace(/\b(second|third|fourth|fifth)(?= (?:bright|dark|order|harmonic|fringe|mode))/gi, (w) => String({ second: 2, third: 3, fourth: 4, fifth: 5 }[w.toLowerCase()])).replace(/(\d(?:\.\d+)?)\s*[×x*]\s*10\s*([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+|\^\{?-?\d+\}?)/g, (_, a: string, e: string) => `${a}e${/^\^/.test(e) ? e.replace(/[\^{}]/g, '') : [...e].map((c) => (c === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))).join('')}`)
  const out: { num: number; unit: string; text: string; near: string }[] = []
  for (const m of t.matchAll(/(?<![\w.])([-−]?\d+(?:\.\d+)?(?:e-?\d+)?)(?:\s*-?\s*(%|°\s?C|°|[A-Za-zΩµμ]+[²³⁴]?(?:\s?[/·⋅*]\s?[A-Za-zΩµμ]+[²³⁴]?)*))?/g)) {
    const word = (m[2] ?? '').replace(/\s/g, ''), long = LONG_UNITS.find(([re]) => re.test(t.slice(m.index)))
    const unit = long ? long[1] : word && unitScale(word) !== null && !/^(?:a|at|in|h|T|C|A|S|K|B|b|g|m|s|l|L|min|bits?|year|years|day|rev)$/.test(word) ? word : /^[smAKTCSg]$/.test(word) && new RegExp(`^\\S+\\s${word}(?![\\w])`).test(t.slice(m.index)) ? word : /^(?:years?|bits?)$/.test(word) ? word : ''
    const num = Number(m[1].replace('−', '-'))
const near = (t.slice(0, m.index).split(/[.;]\s/).at(-1)!.replace(/[-−]?\d[\w.]*/g, ' ').match(/[A-Za-zΑ-Ωα-ω]+/g) ?? []).filter((w) => !DULL.test(w)).slice(-3).join(' ')
    if (Number.isFinite(num) && !out.some((v) => v.num === num && v.unit === unit)) out.push({ num, unit, near, text: `${m[1]}${unit ? (/^[%°]/.test(unit) ? unit : ` ${unit}`) : ''}` })
  }
  return out
}
const DULL = /^(?:an?|the|of|to|is|are|at|has|have|and|with|through|in|on|by|its|it|from|for|between|over|find|taking|take|k|Hz|V|A|W|kW|m|mm|cm|kg|N|kN|s|K|C|Ω|Rs|when)$/i
const LONG_UNITS: [RegExp, string][] = [
  [/^[\d.]+\s*(?:litres?|liters?|l) per second/i, 'l/s'], [/^[\d.]+\s*kilograms?\b/i, 'kg'], [/^[\d.]+\s*seconds?\b/i, 's'], [/^[\d.]+\s*met(?:re|er)s?\b/i, 'm'], [/^[\d.]+\s*degrees?\b/i, 'deg'], [/^[\d.]+\s*million\b/i, 'million'],
]

// ── Units ───────────────────────────────────────────────────────────────────
const PREFIX: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, c: 1e-2, k: 1e3, K: 1e3, M: 1e6, G: 1e9 }
const BASE: Record<string, number> = { million: 1e6, KB: 1024, MB: 1048576, bytes: 1, byte: 1,
  ohm: 1, ohms: 1, V: 1, A: 1, W: 1, F: 1, H: 1, N: 1, J: 1, Pa: 1, Hz: 1, C: 1, T: 1, S: 1, s: 1, m: 1, g: 1e-3, Wb: 1, K: 1, eV: 1, var: 1, VA: 1, VAR: 1, bit: 1, bits: 1, b: 1, B: 1, rad: 1, mol: 1,
  rpm: 1, rev: 1, deg: Math.PI / 180, degree: Math.PI / 180, degrees: Math.PI / 180, '%': 0.01, percent: 0.01, degC: 1, min: 60, h: 3600, hr: 3600, hour: 3600, hours: 3600, day: 86400, ms: 1e-3, sec: 1, seconds: 1,
  l: 1e-3, L: 1e-3, litre: 1e-3, litres: 1e-3, liter: 1e-3, bar: 1e5, atm: 101325, tonne: 1000, ton: 1, tons: 1, year: 1, years: 1, Rs: 1, dB: 1, pu: 1, m2: 1, mm2: 1e-6, cm2: 1e-4, m3: 1, mm3: 1e-9, cm3: 1e-6, m4: 1, mm4: 1e-12, cm4: 1e-8,
}
const tidyUnit = (u: string) => u.trim().replace(/\s*(?:per|\/)\s*(?:years?|annum|months?|phase)\b.*$/i, '').replace(/[Ωω]|Ω/g, 'ohm').replace(/[μµ]/g, 'u').replace(/°\s*C\b/g, 'degC').replace(/°/g, 'deg').replace(/²/g, '2').replace(/³/g, '3').replace(/⁴/g, '4').replace(/⁻¹/g, '-1').replace(/[·×⋅]/g, '*').replace(/\^/g, '').replace(/\bm2K\b/g, 'm2 K').replace(/[()[\]\s]+/g, (m) => (/\s/.test(m) ? ' ' : '')).trim()

/** How many SI units one of these is; null when it is not a unit we know (then the number stands as written). */
export function unitScale(unit: string): number | null {
  const u = tidyUnit(unit)
  if (!u || u === '-' || /^(?:none|no unit|unitless|dimensionless|ratio)$/i.test(u)) return 1
  let scale = 1, sign = 1
  for (const tok of u.split(/([/* ])/)) {
    if (!tok || tok === ' ' || tok === '*') continue
    if (tok === '/') { sign = -1; continue }
    const one = BASE[tok] ?? (() => {
      const m = /^([pnumckKMG])?([A-Za-z%]+?)(-?\d)?$/.exec(tok)
      if (!m) return /^\d+$/.test(tok) ? 1 : null
      const power = Number(m[3] ?? 1)
      const whole = BASE[`${m[1] ?? ''}${m[2]}`]
      if (whole !== undefined) return whole ** power
      const base = BASE[m[2]]
      return base === undefined || !m[1] ? null : (PREFIX[m[1]] * base) ** power
    })()
    if (one === null || one === undefined) return null
    scale *= one ** sign
  }
  return scale
}

/** Units read well with a prefix: 12800 W is 12.8 kW. */
const PREFIXABLE = /^(?:ohm|V|A|W|F|H|N|J|Pa|Hz|C|S|s|Wb|var|VA|N\*m|J\/kg|W\/m2|bit\/s|N\/m|A\/s|T|J\/K|eV)$/
const digits = (v: number): string => {
  if (v === 0) return '0'
  const a = Math.abs(v)
  if (a >= 1e6 || a < 1e-3) { const [m, e] = v.toExponential(3).split('e'); return `${Number(m)} \\times 10^{${Number(e)}}` }
  return String(Number(a >= 1000 ? v.toFixed(a >= 10000 ? 0 : 1) : v.toPrecision(4)))
}
const texUnit = (u: string) => {
  const t = u.replace(/ohm/g, 'Ω').replace(/^u|(?<=\/)u/g, 'μ').replace(/degC/g, '°C').replace(/deg/g, '°').replace(/\*/g, '·').replace(/([a-z])([234])\b/gi, (_, a: string, n: string) => a + { 2: '²', 3: '³', 4: '⁴' }[n]).replace(/([a-z])2(?=[A-Z])/g, '$1²·')
  return t === '%' ? '\\%' : `\\ \\text{${t}}`
}
/** A value in SI, written in its unit. */
export function showValue(si: number, unit: string): string {
  const u = tidyUnit(unit), scale = unitScale(u)
  if (scale === null) return u && u !== '-' ? `${digits(si)}${/^[\w%/*]+$/.test(u) ? texUnit(u) : ''}` : digits(si)
  let v = si / scale, name = u === '-' || /^(?:none|ratio|unitless|dimensionless)$/i.test(u) ? '' : u
  if (v !== 0 && PREFIXABLE.test(name) && (Math.abs(v) >= 1e4 || Math.abs(v) < 0.1)) {
    const step = [['G', 1e9], ['M', 1e6], ['k', 1e3], ['', 1], ['m', 1e-3], ['u', 1e-6], ['n', 1e-9], ['p', 1e-12]].find(([, k]) => Math.abs(v) >= (k as number)) as [string, number] | undefined
    if (step) { v /= step[1]; name = step[0] + name }
  }
  return `${digits(v)}${name ? texUnit(name) : ''}`
}

// ── Names and formulas ──────────────────────────────────────────────────────
const GREEK = 'alpha|beta|gamma|delta|epsilon|zeta|eta|theta|lambda|mu|nu|rho|sigma|tau|phi|omega|Delta|Phi|Omega'
export const texName = (n: string): string => {
  if (n === 'pi') return '\\pi'
  const word = /^(th|lam)([\w]*)$/.exec(n)
  if (word) return `\\${word[1] === 'th' ? 'theta' : 'lambda'}${word[2] ? `_{${word[2]}}` : ''}`
  if (/^(?:pf|LMTD|COP|CPI|MIPS|NPV|SWR|BW|KE)$/.test(n)) return `\\text{${n}}`
  const m = new RegExp(`^(${GREEK}|[A-Za-z]|[α-ωΑ-Ω])_?(.*)$`).exec(n)
  if (!m) return n
  const head = m[1].length > 1 ? `\\${m[1]}` : /^(?:wn|wd|w0)$/.test(n) ? '\\omega' : m[1]
  return m[2] ? `${head}_{${m[2].replace(/_/g, '')}}` : head
}
/** What a model writes, as the calculator reads it. */
const formula = (s: string): string => s.replace(/\$/g, '').replace(/\\(?:left|right)/g, '').replace(/\\(?:times|cdot)|[×·⋅]/g, '*').replace(/\\pi|π/g, ' pi ').replace(/−|–/g, '-').replace(/²/g, '^2').replace(/³/g, '^3').replace(/√\s*\(/g, 'sqrt(').replace(/√\s*(\w+)/g, 'sqrt($1)').replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)').replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))').replace(/\bln\(/g, 'log(').replace(/\b(?:arctan|tan\^-1)\(/g, 'atan(').replace(/\barccos\(/g, 'acos(').replace(/\barcsin\(/g, 'asin(').replace(/\*\*/g, '^').replace(/[{}]/g, '').trim()
const NAME = /^[A-Za-zα-ωΑ-Ω][\wα-ωΑ-Ω]*$/
const cleanName = (s: string) => formula(s).replace(/['′]/g, 'p').replace(/\s+/g, '').replace(/\\/g, '')
const symbolsIn = (expr: string): string[] => [...new Set(expr.replace(/\b\d+(?:\.\d+)?[eE][-+]?\d+\b/g, ' ').match(/[A-Za-zα-ωΑ-Ω][\wα-ωΑ-Ω]*(?!\w*\s*\()/g) ?? [])]

/** Newton's method on a set of equations, from a few starting points. Linear sets land in one step. */
export function solveEquations(eqs: string[], unknowns: string[], known: Scope, good: (v: Scope) => boolean = () => true): Scope | null {
  const f = eqs.map((e) => { const [l, r] = e.split('='); return `(${l}) - (${r})` })
  const at = (x: number[]) => { const scope: Scope = { ...known }; unknowns.forEach((u, i) => (scope[u] = x[i])); return f.map((e) => { const r = evalExpr(e, scope); return r.error ? NaN : r.value }) }
  let found: Scope | null = null
  // Small first: of the two roots of a bias equation, the smaller is the one with the device conducting.
  for (const start of [1e-4, 0.01, 1, 10, 100, -1, 1000]) {
    let x = unknowns.map((_, i) => start * (1 + i * 0.1))
    for (let it = 0; it < 60; it++) {
      const y = at(x)
      if (y.some((v) => !Number.isFinite(v))) break
      const J = unknowns.map((_, j) => { const h = Math.max(1e-9, Math.abs(x[j]) * 1e-6), x2 = [...x]; x2[j] += h; return at(x2).map((v, i) => (v - y[i]) / h) })
      const dx = gauss(f.map((_, i) => unknowns.map((_, j) => J[j][i])), y.map((v) => -v))
      if (!dx || dx.some((v) => !Number.isFinite(v))) break
      x = x.map((v, i) => v + dx[i])
      if (dx.every((v, i) => Math.abs(v) <= Math.abs(x[i]) * 1e-10 + 1e-15)) {
        const out = Object.fromEntries(unknowns.map((u, i) => [u, Math.abs(x[i]) < 1e-14 ? 0 : x[i]]))
        found ??= out
        if (good(out)) return out
        break
      }
    }
  }
  return found
}
function gauss(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    const p = M.reduce((best, r, i) => (i >= c && Math.abs(r[c]) > Math.abs(M[best]?.[c] ?? 0) ? i : best), c)
    if (!M[p] || Math.abs(M[p][c]) < 1e-300) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j] }
  }
  return M.map((r, i) => r[n] / r[i])
}

// ── The working, line by line ───────────────────────────────────────────────
export interface WorkedValue { name: string; value: number; unit: string; what: string; given: boolean }
const CONSTANTS = /^(?:g|c0|qe|me|mp|kB|eps0|epsilon0|e0|mu0|u0|rhow|gammaw|rg|VBE|Vbe|VD|VT|Sm|ga|gamma|n1|mr|mur)$/
/** Constants whose letter also names an ordinary quantity: only their own value is excused. */
const CONSTANT_VALUES = new Set([287, 0.287, 8.314, 3e8, 1.6e-19, 1.67e-27, 9.11e-31, 6.626e-34, 1000, 9810, 4200, 4180, 0.7])

/** The name of a step, without the hints the sheet gives the model after a comma or in brackets. */
const title = (w: string) => { const t = w.trim().split(/[,(;]/)[0].trim(); return t ? t[0].toUpperCase() + t.slice(1) : '' }
interface Line { name: string; expr: string; what: string; unit: string }
/** Do two short descriptions talk about the same quantity? One without words does not object. */
const sameThing = (a: string, b: string): boolean => {
  const words = (t: string) => t.toLowerCase().match(/[a-z]{4,}/g) ?? []
  const mine = new Set(words(b))
  return !mine.size || words(a).some((x) => mine.has(x))
}

/** Volts are not ohms, though 12 of either is 12. Only simple units are told apart; a compound one may be written many ways. */
const clash = (a: string, b: string): boolean => {
  const kind = (u: string) => /^(?:[pnumckMG])?(ohm|V|A|W|F|H|Hz|N|J|Pa|T|K|kg|g|m|s)$/.exec(tidyUnit(u))?.[1]?.replace('kg', 'g')
  const x = kind(a), y = kind(b)
  return Boolean(x && y && x !== y)
}
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b))
/** What a name can stand for, by its first letter, for a value the model forgot to name. */
const KINDS: [RegExp, RegExp][] = [
  [/^(?:t|tau)\w?$/, /^(?:u|m)?s$|^min$/], [/^f\w?$/, /^[kMG]?Hz$/], [/^(?:h|s|L|d|D|x|H|r|y|a|b)\w{0,2}$/, /^(?:m|c|k)?m$/], [/^m\d?$/, /^k?g$/], [/^[vV]\w{0,3}$/, /^(?:m|k)?V$|^k?m\/s$/], [/^R\w{0,2}$/, /^(?:k|M)?ohm$/],
  [/^I\w{0,2}$/, /^(?:m|u)?A$/], [/^N$/, /^rpm$/], [/^P\w{0,3}$/, /^(?:m|k|M)?W$/], [/^T\d?$/, /^(?:K|degC)$/], [/^th\w?$/, /^deg$/], [/^(?:pf\d?|mu|eta|n|p|x|k|e)$/, /^$/],
]

export class Working {
  values = new Map<string, WorkedValue>()
  faults: string[] = []
  steps = 0
  private asked: string[] = []
  private heads = new Set<string>()
  /** Lines that use a name nobody has defined yet: they wait for it, so the order of the steps does not matter. */
  private waiting: Line[] = []
  /** The formula sheet by name: what a name means when the model uses it without defining it, and what its formula should be. */
  private sheet = new Map<string, Line>()
  private solved = new Map<string, Line>()
  constructor(private question: string) {
    for (const s of sheetFor(question)) for (const l of s.lines.split('\n')) {
      if (l.startsWith('if ')) { this.tests.push(l.slice(3).split(' | ') as [string, string, string]); continue }
      const eq = /^solve .+? for ([\w, ]+) : ([^:]+?)(?: : (.+))?$/.exec(l)
      if (eq) for (const name of eq[1].split(', ')) this.solved.set(name, { name, expr: '', what: eq[2].split(/[,(]/)[0].trim(), unit: (eq[3] ?? '').trim() })
      const m = /^(\w+) = (.+?) : ([^:]+?)(?: : (.+))?$/.exec(l)
      if (m && !this.sheet.has(m[1])) this.sheet.set(m[1], { name: m[1], expr: m[2], what: m[3].split(/[,(]/)[0].trim(), unit: (m[4] ?? '').trim() })
    }
  }
  private get scope(): Scope { return Object.fromEntries([...this.values].map(([k, v]) => [k, v.value])) }

  /** One line of the model's, as Markdown to show ('' when there is nothing to show). */
  add(raw: string): string {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/`/g, '').trim()
    if (!line || /^(?:```|#|problem\b|formula sheet\b)/i.test(line)) return ''
    const say = /^(?:say|note)\b[:\s]+(.+)$/i.exec(line)
    // Written before a single number was known: a conclusion comes from the results (verdicts, or concludeWorked), not from here.
    if (say) return ''
    const ans = /^answers?\b[:\s]+(.+)$/i.exec(line)
    if (ans) { this.asked.push(...ans[1].split(/[,;]|\band\b/).map((s) => cleanName(s.split(/[=:]/)[0])).filter(Boolean)); return '' }
    const given = /^given\b[:\s]+(.+)$/i.exec(line)
    if (given) return given[1].split(/[,;]\s*(?=[A-Za-z]\w*\s*=)/).map((g) => this.give(g)).join('')
    const solve = /^solve\b[:\s]+(?:equations?\b\s*)?(.+)$/i.exec(line)
    if (solve) return this.isStep(solve[1]) ? this.step(solve[1]) : this.solve(solve[1])
    if (/^[^:]*[A-Za-zα-ωΑ-Ω]\w*\s*=/.test(line)) return this.step(line)
    return ''
  }

  private head(name: string): string { if (this.heads.has(name)) return ''; this.heads.add(name); return `## ${name}\n\n` }

  private give(text: string): string {
    const m = /^\s*([^=]+?)\s*=\s*([-+]?[\d.][\d.,]*(?:\s*(?:[eE]|(?:\*|x|×)\s*10\s*\^?)\s*\(?[-+−]?\d+\)?)?)\s*([^:]*?)\s*(?::.*)?$/.exec(text.replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+(?=\s|$)/g, (s) => (/⁻/.test(s) || s.length > 1 ? `^${[...s].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).map((i) => (i < 0 ? '-' : i)).join('')}` : s)))
    const name = m && cleanName(m[1])
    if (!m || !name || !NAME.test(name) || /^[*/^+(-]/.test(m[3]) || (unitScale(m[3]) === null && /^[A-Za-z]\w*\s*(?:[-+*/^]|$)/.test(m[3]))) {
      // "given x = 0.6*Q" is a step in the wrong clothes.
      return /=/.test(text) && /[A-Za-z]/.test(text.split('=')[1] ?? '') ? this.step(text) : ''
    }
    const num = Number(m[2].replace(/,/g, '').replace(/\s+/g, '').replace(/(?:\*|x|×)10\^?\(?/, 'e').replace(/\)/, '').replace('−', '-'))
    if (!Number.isFinite(num)) return ''
    const unit = m[3].trim(), scale = unitScale(unit)
    // The one thing a student must never be handed: a number nobody gave, or 12 Ω where the problem says 12 V.
    const wrong = this.values.has(name) || CONSTANTS.test(name) || CONSTANT_VALUES.has(num) ? '' : this.notGiven(num, unit, name)
    if (wrong) this.faults.push(`given ${name} = ${m[2]} ${unit}: ${wrong}`)
    this.values.set(name, { name, value: num * (scale ?? 1), unit: scale === null ? '' : unit, what: '', given: true })
    const u = tidyUnit(unit)
    return `${this.head('Given')}- $${texName(name)} = ${digits(num)}${u ? texUnit(u) : ''}$\n${this.wake()}`
  }

  private told = valuesIn(this.question)
  private used = new Set<number>()
  /** Every step in the order it was worked out, so it can be worked out again with one value changed. */
  private trail: ({ name: string; expr: string } | { eqs: string[]; unknowns: string[] })[] = []
  private tests: [string, string, string][] = []
  /** The conclusions the numbers decide. */
  verdicts(): string[] { return this.tests.filter(([t]) => !this.missing(t).length).map(([t, yes, no]) => (evalExpr(`(${t})*1`, this.scope).value ? yes : no)) }
  private twice: { name: string; text: string }[] = []
  /** Why this value cannot come from the problem, or '' when it does. */
  private notGiven(num: number, unit: string, name: string): string {
    const si = num * (unitScale(unit) ?? 1)
    const same = (v: { num: number; unit: string }) => !clash(v.unit, unit) && (close(v.num * (unitScale(v.unit) ?? 1), si) || close(v.num, num) && (!v.unit || !unit))
    const at = this.told.findIndex((v, i) => !this.used.has(i) && same(v))
    if (at >= 0) { this.used.add(at); return '' }
    const again = this.told.find(same)
    if (again) { this.twice.push({ name, text: again.text }); return '' }
    if (num === 0 || Math.abs(num) === 1 || !this.told.length) return ''
    const other = this.told.find((v) => close(v.num, num))
    if (other) return `the problem says ${other.text}.`
    return /\b(?:half|double|twice|two|three|four|five|six|third|quarter|unity)\b/i.test(this.question) ? '' : 'the problem does not give this number. Work it out, or leave it out.'
  }

  /** A name still missing at the end, when exactly one value of the problem is left over that fits it. */
  private bind(name: string): string {
    if (this.values.has(name)) return ''
    if (name === 'g') return this.give('g = 9.81 m/s2')
    const kind = KINDS.find(([re]) => re.test(name))?.[1]
    if (!kind) return ''
    const free = this.told.filter((v, i) => !this.used.has(i) && kind.test(tidyUnit(v.unit)))
    return free.length === 1 ? this.give(`${name} = ${free[0].num} ${free[0].unit}`) : ''
  }

  private step(text: string): string {
    const [body, ...rest] = text.split(/\s+:\s*|:\s+/)
    const [lhs, ...rhs] = body.split('=')
    const name = cleanName(lhs), what = (rest[0] ?? '').trim(), unit = (rest[1] ?? '').trim()
    // "I = V/Z = 9.13": the formula is what was asked for; a number after it is a guess.
    const expr = formula(rhs.find((r) => /[A-Za-z(*/+]/.test(r)) ?? rhs[0] ?? '').replace(/(\d)(?=[A-Za-df-zα-ω]\w*)(?![eE][-+]?\d)/g, (d, _x, at: number, all: string) => (/[A-Za-z_α-ω]\d*$/.test(all.slice(0, at)) ? d : `${d}*`))
    // A second line for a name that is only a number is the model doing the sum itself.
    if (this.values.has(name) && (!this.values.get(name)!.given || !symbolsIn(expr).length)) return ''
    if (!NAME.test(name) || !expr) { this.faults.push(`"${text.slice(0, 80)}" is not NAME = formula.`); return '' }
    return this.settle({ name, expr, what, unit }) + this.wake()
  }

  /** "solve I1 = S/V1" is one step, not simultaneous equations. */
  private isStep(text: string): boolean {
    const body = text.split(/\s+:\s*|:\s+/)[0]
    const [l, r, more] = body.split('=')
    return more === undefined && r !== undefined && NAME.test(cleanName(l)) && !symbolsIn(formula(r)).includes(cleanName(l)) && !/,(?![^(]*\))/.test(body)
  }
  private missing(expr: string): string[] { return symbolsIn(expr).filter((x) => x !== 'pi' && !this.values.has(x)) }

  /** Work a line out, or keep it until the names it needs are there. */
  private settle(line: Line): string {
    if (/\bg\b/.test(line.expr) && !this.values.has('g')) return this.give('g = 9.81 m/s2') + this.settle(line)
    let l = line
    const need = this.missing(l.expr)
    if (need.length) {
      // A name from the sheet that the model did not write out is taken from there, when it can be worked out.
      const extra = need.map((n) => this.fromSheet(n, new Set([l.name]))).join('')
      if (!this.missing(l.expr).length) return extra + this.settle(l)
      this.waiting.push(l)
      return extra
    }
    // A small model remembers the sheet's formula wrongly far more often than it has a reason to change it.
    const ref = this.sheet.get(l.name)
    if (ref && sameThing(ref.what, l.what) && !this.missing(ref.expr).length) {
      const a = evalExpr(l.expr, this.scope), b = evalExpr(ref.expr, this.scope)
      if (!b.error && (a.error || Math.abs(a.value - b.value) > 1e-3 * Math.abs(b.value))) l = { ...l, expr: ref.expr }
    }
    const unit = l.unit || ref?.unit || ''
    const { value, error } = evalExpr(l.expr, this.scope)
    if (error) {
      this.faults.push(/finite/.test(error) ? `${l.name} = ${l.expr}: this gives no real number. Check the formula and the values.` : `${l.name} = ${l.expr}: cannot be read as a formula.`)
      return ''
    }
    const eq = this.tex(l.name, l.expr)
    this.trail.push({ name: l.name, expr: l.expr })
    this.keep(l.name, value, unit, l.what, l.expr)
    const label = l.what ? `**${title(l.what)}**\n\n` : ''
    return `${this.head('Working')}${label}$${eq} = ${showValue(value, unit)}$\n\n`
  }

  /** The lines that were waiting and can now be worked out. */
  private wake(): string {
    let out = ''
    for (;;) {
      const next = this.waiting.find((l) => !this.missing(l.expr).length)
      if (!next) return out
      this.waiting = this.waiting.filter((l) => l !== next)
      if (!this.values.has(next.name)) out += this.settle(next)
    }
  }

  /** Work a name out from the sheet, with whatever it needs in turn. */
  private fromSheet(name: string, busy: Set<string>): string {
    const ref = this.sheet.get(name)
    if (!ref || busy.has(name) || this.values.has(name)) return ''
    busy.add(name)
    const before = this.missing(ref.expr).map((n) => this.fromSheet(n, busy)).join('')
    return this.missing(ref.expr).length ? before : before + this.settle(ref)
  }

  /** What never found its names: equations that belong together are solved together, the rest are faults. */
  finish(): string {
    let out = ''
    for (const a of this.asked) if (!this.values.has(a) && !this.waiting.some((l) => l.name === a)) out += this.fromSheet(a, new Set())
    for (const n of new Set(this.waiting.flatMap((l) => this.missing(l.expr)))) out += this.fromSheet(n, new Set()) || this.bind(n)
    // One name missing and one value left over: they belong together.
    const lost = [...new Set(this.waiting.flatMap((l) => this.missing(l.expr)))].filter((n) => !this.waiting.some((l) => l.name === n)), over = this.told.filter((v, i) => !this.used.has(i) && v.unit)
    if (lost.length === 1 && over.length === 1) out += this.give(`${lost[0]} = ${over[0].num} ${over[0].unit}`)
    out += this.wake()
    // Asked for, on the sheet, and forgotten by the model: worked out here.
    for (const phrase of askedFor(this.question)) {
      const w = (t: string) => t.toLowerCase().match(/[a-z]{4,}/g)?.filter((x) => !/^(?:the|each|total|when|with|that|from|value|both|their)$/.test(x)) ?? []
      const want = w(phrase)
      const fit = (what: string) => w(what).filter((x) => want.includes(x)).length
      const best = Math.max(0, ...[...this.values.values()].filter((v) => !v.given).map((v) => fit(v.what)))
      const line = [...this.sheet.values()].filter((l) => !this.values.has(l.name) && fit(l.what) > best && fit(l.what) >= Math.min(2, want.length)).sort((a, b) => fit(b.what) - fit(a.what))[0]
      if (line) { out += this.fromSheet(line.name, new Set()); if (this.values.has(line.name) && this.asked.length) this.asked.push(line.name) }
    }
    const left = this.waiting
    this.waiting = []
    if (!left.length) return out
    const unknown = new Set(left.flatMap((l) => [l.name, ...this.missing(l.expr)]).filter((x) => !this.values.has(x)))
    if (unknown.size === left.length) return out + this.solve(`${left.map((l) => `${l.name} = ${l.expr}`).join(', ')} : ${left[0].what} : ${left[0].unit}`)
    const spare = this.told.filter((_, i) => !this.used.has(i)).map((v) => v.text)
    for (const l of left) this.faults.push(`${l.name} = ${l.expr}: ${this.missing(l.expr).join(' and ')} is not defined.${spare.length ? ` Values not used yet: ${spare.join(', ')}.` : ''}`)
    return out
  }

  private tex(name: string, expr: string): string {
    const shown = Object.fromEntries([...this.values].filter(([k]) => k !== name).map(([k, v]) => [k, v.value < 0 ? `\\left(${digits(v.value)}\\right)` : digits(v.value)]))
    try {
      const sym = exprTex(expr, texName), sub = exprTex(expr, texName, shown)
      return sub === sym ? `${texName(name)} = ${sym}` : `${texName(name)} = ${sym} = ${sub}`
    } catch { return texName(name) }
  }

  private solve(text: string): string {
    const [eqText, what0 = '', unit0 = ''] = text.split(/\s+:\s*|:\s+/)
    const known = [...this.solved.values()].find((l) => new RegExp(`\\b${l.name}\\b`).test(eqText))
    const what = what0.trim() || known?.what || '', unit = unit0.trim() || known?.unit || ''
    const wanted = (/\s+for\s+([\w\s,]+)$/i.exec(eqText)?.[1] ?? '').split(/[,\s]+/).filter((n) => n && n !== 'and')
    for (const n of wanted) if (this.values.get(n)?.given) { this.faults.push(`${n} is what has to be found, so it cannot be a given value.`); this.values.delete(n) }
    const eqs = eqText.replace(/\s+for\s+[\w\s,]+$/i, '').split(/[,;]|\band\b/).map(formula).filter((e) => e.split('=').length === 2)
    const scope = this.scope
    const unknowns = [...new Set(eqs.flatMap((e) => symbolsIn(e)))].filter((s) => !(s in scope) && s !== 'pi')
    if (!eqs.length || eqs.length !== unknowns.length) {
      this.faults.push(`solve ${eqText.trim()}: ${eqs.length} equation(s) for ${unknowns.length} unknown(s)${unknowns.length ? ` (${unknowns.join(', ')})` : ''}. There must be one equation for each.`)
      return ''
    }
    const got = solveEquations(eqs, unknowns, scope, (v) => Object.values(v).every((x) => x >= 0))
    if (!got) { this.faults.push(`solve ${eqText.trim()}: these equations have no single solution. Check them.`); return '' }
    this.trail.push({ eqs, unknowns })
    const eqTex = eqs.map((e) => e.split('=').map((side) => { try { return exprTex(side, texName) } catch { return side } }).join(' = '))
    for (const u of unknowns) this.keep(u, got[u], unit, what.trim(), '')
    const label = what.trim() ? `**${title(what)}**\n\n` : ''
    return `${this.head('Working')}${label}${eqTex.map((e) => `$${e}$`).join('\n\n')}\n\nSolving ${unknowns.length > 1 ? 'these together' : 'this'}: ${unknowns.map((u) => `$${texName(u)} = ${showValue(got[u], unit)}$`).join(', ')}\n\n${this.wake()}`
  }

  /** All the results again, with one given value changed. */
  private again(given: string, value: number): Scope | null {
    const scope: Scope = Object.fromEntries([...this.values].filter(([, v]) => v.given).map(([k, v]) => [k, v.value]))
    scope[given] = value
    for (const s of this.trail) {
      if ('eqs' in s) { const got = solveEquations(s.eqs, s.unknowns, scope, (v) => Object.values(v).every((x) => x >= 0)); if (!got) return null; Object.assign(scope, got) }
      else { const r = evalExpr(s.expr, scope); if (r.error) return null; scope[s.name] = r.value }
    }
    return scope
  }

  /** What a given name stands for, from the sheet's list of values ("r compression ratio; T1 temperature …"). */
  meaning(name: string): string {
    for (const s of sheetFor(this.question)) for (const part of s.uses.split(/[;.]\s*/)) {
      const m = /^(\w+)\s+(?!and\b)(?:the |a |an )?([a-z][^,(]*)/.exec(part)
      if (m && m[1] === name) return m[2].trim()
    }
    return name
  }

  /** What was asked for, first to last. */
  results(): WorkedValue[] {
    const asked = [...new Set(this.asked)].map((a) => this.values.get(a)).filter((v): v is WorkedValue => Boolean(v && !v.given))
    return asked.length ? asked : [...this.values.values()].filter((v) => !v.given)
  }

  /**
   * How the last thing asked for changes with one of the given values: a graph for the problems no engine here can simulate (a
   * heat exchanger, a beam, a pump). Computed by the same formulas as the answer. Null when nothing given moves it.
   */
  sweep(): { given: WorkedValue; result: WorkedValue; x: number[]; y: number[] } | null {
    const N = 11
    let best: { given: WorkedValue; result: WorkedValue; x: number[]; y: number[]; bend: number } | null = null
    for (const result of this.results().slice().reverse()) {
      for (const given of [...this.values.values()].filter((v) => v.given && v.value !== 0 && !CONSTANTS.test(v.name))) {
        const x = Array.from({ length: N }, (_, i) => given.value * (0.5 + i * 0.1)), runs = x.map((v) => this.again(given.name, v))
        if (runs.some((r) => !r || !Number.isFinite(r[result.name]))) continue
        const y = runs.map((r) => r![result.name]), size = Math.max(...y.map(Math.abs)), move = Math.max(...y) - Math.min(...y)
        if (!size || move < 0.05 * size) continue
        // A curve says more than a straight line through the origin, which only repeats "proportional".
        const bend = Math.abs(y[5] - (y[0] + y[10]) / 2) / move
        if (!best || bend > best.bend) best = { given, result, x, y, bend }
      }
      if (best) return best
    }
    return null
  }

  private keep(name: string, value: number, unit: string, what: string, expr: string) {
    this.steps++
    const words = `${what} ${name}`
    if (/\befficien|power factor/i.test(what) && (value > 1.0001 || value < 0)) this.faults.push(`${name}${expr ? ` = ${expr}` : ''}: ${what} came out as ${value.toPrecision(3)}, but it must lie between 0 and 1.`)
    else if (value < 0 && /\b(?:resistance|impedance|capacitance|inductance|time constant|frequency|area|diameter|mass|period|density)\b/i.test(words)) this.faults.push(`${name}${expr ? ` = ${expr}` : ''}: ${what || name} came out negative.`)
    this.values.set(name, { name, value, unit, what, given: false })
  }

  /** The last section: what was asked for, with its value. */
  end(): string {
    const results = [...this.values.values()].filter((v) => !v.given)
    const listed = this.asked.map((a) => this.values.get(a)).filter((v): v is WorkedValue => Boolean(v))
    const show = listed.length ? [...new Set(listed)] : results
    const missing = this.asked.filter((a) => !this.values.has(a))
    if (missing.length) this.faults.push(`answer: ${missing.join(', ')} ${missing.length > 1 ? 'were' : 'was'} never worked out.`)
    const left = this.told.filter((v, i) => !this.used.has(i) && v.unit).map((v) => v.text)
    for (const t of this.twice) if (left.length) this.faults.push(`${t.text} was given to a second name, ${t.name}, while ${left.join(', ')} of the problem is not used at all.`)
    const n = askedFor(this.question).length
    if (results.length < n) this.faults.push(`The problem asks for ${n} things (${askedFor(this.question).join('; ')}) but only ${results.length} ${results.length === 1 ? 'was' : 'were'} worked out. Add a line for each.`)
    if (!show.length) return ''
    return `## Answer\n\n${show.map((v) => `- ${v.what ? `${title(v.what)}: ` : ''}$${texName(v.name)} = ${showValue(v.value, v.unit)}$`).join('\n')}${this.verdicts().map((v) => `\n\n${v}`).join('')}`
  }
}

/** The things a problem asks for, from "find a, b and c". */
export function askedFor(q: string): string[] {
  return [...q.matchAll(/\b(?:find|calculate|determine|compute)\b\s+([^.?]+(?:\.\d[^.?]*)*)/gi)].flatMap((m) =>
    m[1].split(/,\s*(?:and\s+)?|\s+and\s+(?=(?:the|its|both|each|that|whether|say|name|how)\b)/).map((s) => s.trim()).filter((s) => s.length > 2 && !/^(?:say|state|saying|name|whether|decide|taking|then$)/i.test(s)))
}

/** A whole program at once. */
export function work(program: string, question: string): { markdown: string; working: Working } {
  const w = new Working(question)
  const body = program.split('\n').map((l) => w.add(l)).join('') + w.finish()
  return { markdown: tidy(body + '\n' + w.end()), working: w }
}
const tidy = (s: string) => s.replace(/(\n- [^\n]*\n)(?=[^-\n])/g, '$1\n').replace(/\n{3,}/g, '\n\n').trim()

/** The answer in words, for a voice call: only what was asked, nothing to pronounce wrongly. */
export const workedInWords = (w: Working): string => {
  const end = w.end().split('\n').filter((l) => l.startsWith('- ')).slice(0, 5)
  return end.map((l) => { const m = /^- (?:(.+?): )?\$(.+?) = (.+)\$$/.exec(l); return m ? `The ${(m[1] ?? m[2]).toLowerCase()} is ${m[3].replace(/\\ \\text\{([^}]*)\}/g, ' $1').replace(/\\%/g, '%')}.` : '' }).filter(Boolean).join(' ')
}

// ── Asking the model ────────────────────────────────────────────────────────
import type { SimScriptGenerator } from '@/lib/ai/generate'

const TALK = /\b(?:say|state|decide|explain|comment|name the|whether|which (?:one|of|is)|why|what (?:happens|does this)|recommend|describe)\b/i
const CONCLUDE = 'You finish a worked engineering problem. The results are correct: use them, do not calculate anything new. Reply with one or two plain sentences that answer what is asked and give the reason, quoting the result it rests on.'
const plainValue = (v: WorkedValue) => showValue(v.value, v.unit).replace(/\\ \\text\{([^}]*)\}/g, ' $1').replace(/\\%/g, '%').replace(/ \\times 10\^\{(-?\d+)\}/g, 'e$1')
/** Steps are short; anything longer is a model going round in circles. */
const WORKED_TOKENS = 800

/**
 * A calculation answered with computed numbers. The working appears line by line as it is written; if it has faults it is asked
 * for once more and the better of the two is returned. Null when nothing usable came out, and the ordinary answer takes over.
 */
export async function answerWorked(question: string, opts: { generator: SimScriptGenerator; onToken?: (s: string) => void; context?: string }): Promise<{ markdown: string; working: Working } | null> {
  const { system, prior, user } = workedPrompt(question)
  const told = `${opts.context ?? ''} ${question}`
  const live = new Working(told)
  let line = ''
  const feed = (c: string) => {
    line += c
    const lines = line.split('\n')
    line = lines.pop() ?? ''
    for (const l of lines) { const md = live.add(l); if (md) opts.onToken?.(md) }
  }
  /** "…and say whether it is safe": answered from the finished results, when no formula has settled it. */
  const conclude = async (r: { markdown: string; working: Working }) => {
    const asks = question.split(/(?<=[.?])\s+|,\s*(?=and\b|say\b)/).filter((x) => TALK.test(x)).map((x) => x.replace(/^and\s+/, '').trim())
    if (!asks.length || r.working.verdicts().length) return r
    const results = [...r.working.values.values()].map((v) => `${v.what || v.name} ${v.name} = ${plainValue(v)}`).join('\n')
    const said = (await opts.generator.generate(CONCLUDE, `PROBLEM\n${question}\n\nRESULTS\n${results}\n\nAnswer only this: ${asks.join(' ')}`, undefined, undefined, 160)).trim()
    return said ? { ...r, markdown: `${r.markdown}\n\n${said}` } : r
  }
  const ask = opts.context ? `EARLIER\n${opts.context}\n\n${user}` : user
  const program = await opts.generator.generate(system, ask, feed, prior, WORKED_TOKENS)
  const first = work(program, told)
  if (!first.working.faults.length) return first.working.steps ? conclude(first) : null
  // Without the examples: next to a list of faults, a small model copies an example out instead of mending its own lines.
  const again = await opts.generator.generate(system, repairWorked(ask, program, first.working.faults), undefined, undefined, WORKED_TOKENS)
  const second = work(again, told)
  const best = second.working.steps && (second.working.faults.length < first.working.faults.length || (second.working.faults.length === first.working.faults.length && second.working.steps > first.working.steps)) ? second : first
  return best.working.steps ? conclude(best) : null
}

// ── What goes on the page with it ───────────────────────────────────────────
const words = (v: WorkedValue) => title(v.what) || v.name
/** A unit to put on an axis whose largest value is `top`, and what to divide by. */
const bare = (v: WorkedValue, top: number): [number, string] => { let u = tidyUnit(v.unit), k = unitScale(u) ?? 1; const step = PREFIXABLE.test(u) && [['G', 1e9], ['M', 1e6], ['k', 1e3], ['', 1], ['m', 1e-3], ['u', 1e-6], ['n', 1e-9], ['p', 1e-12]].find(([, x]) => top / k >= (x as number)) as [string, number] | false | undefined; if (step) { u = step[0] + u; k *= step[1] } return [k, texUnit(u).replace(/^\\ \\text\{(.*)\}$/, '$1').replace('\\%', '%').replace(/^-$/, '')] }

/** The results, as a card to stand beside the scene. */
export function resultsCard(w: Working): string {
  const rows = w.results().slice(0, 6).map((v) => `- ${words(v)}: $${texName(v.name)} = ${showValue(v.value, v.unit)}$`)
  return `var results = create("text", { width: 400, text: ${JSON.stringify(`### Worked results\n${rows.join('\n')}`)} });`
}

/** The graph of a sweep, as a scene. */
export function sweepScene(w: Working): { script: string; look: string } | null {
  const s = w.sweep()
  if (!s) return null
  const top = (xs: number[]) => Math.max(...xs.map(Math.abs)), [kx, ux] = bare(s.given, top(s.x)), [ky, uy] = bare(s.result, top(s.y)), r = (v: number) => Number(v.toPrecision(4))
  const given = w.meaning(s.given.name)
  const xName = `${title(given)}${ux ? ` (${ux})` : ''}`, yName = `${words(s.result)}${uy ? ` (${uy})` : ''}`
  const up = s.y[10] > s.y[0], steady = s.y.every((v, i) => !i || (up ? v >= s.y[i - 1] : v <= s.y[i - 1]))
  return {
    script: [`var heading = create("text", { width: 520, text: ${JSON.stringify(`### ${yName} against ${xName}`)} });`, `var chart = create("chart", { type: "line", width: 520, height: 320, labels: ${JSON.stringify(s.x.map((v) => String(r(v / kx))))}, series: { ${JSON.stringify(yName)}: ${JSON.stringify(s.y.map((v) => r(v / ky)))} } });`, resultsCard(w)].join('\n'),
    look: steady ? `The graph shows how the ${words(s.result).toLowerCase()} ${up ? 'rises' : 'falls'} as the ${given} is made larger. Your value is in the middle.` : `The graph shows how the ${words(s.result).toLowerCase()} changes with the ${given}. Your value is in the middle.`,
  }
}
