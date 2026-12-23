// Is a written answer right? Every number in it is read WITH its unit (1.2 kW, 3.5×10⁻³ A, 40 mm²) and compared with the
// computed results. A value with the wrong prefix is wrong: 1.6 kA is not 1.6 A.
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9, '⁻': '-' }
const PREFIX = { p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, c: 1e-2, k: 1e3, K: 1e3, M: 1e6, G: 1e9 }

/** LaTeX and typography down to plain text the number reader understands. */
export const plain = (md) => md
  .replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (s) => `^${[...s].map((c) => SUP[c]).join('')}`)
  .replace(/\\(?:text|mathrm|mathbf|operatorname|boxed)\s*\{([^{}]*)\}/g, '$1').replace(/\\boxed\{/g, '')
  .replace(/\\(?:,|;|:|!| |quad|qquad|left|right)|~/g, ' ').replace(/\\Omega|Ω|Ω/g, 'ohm').replace(/\\mu\s*|μ|µ/g, 'u').replace(/\\circ|°/g, 'deg').replace(/\\%/g, '%')
  .replace(/\\times|\\cdot|×|·/g, '*').replace(/−|–/g, '-').replace(/\\approx|≈/g, '=').replace(/[$*]{2}|\$/g, ' ').replace(/(\d)[, ](?=\d{3}(?:\D|$))/g, '$1')
  .replace(/(\d)\{,\}(?=\d{3})/g, '$1')

/** Every number, in SI, with whether a unit said so. */
export function numbersIn(md) {
  const t = plain(md), out = []
  for (const m of t.matchAll(/(\d+\.?\d*|\.\d+)(?:\s*\*\s*10\s*\^\s*\{?\s*(-?\s*\d+)\s*\}?|[eE]([+-]?\d+))?/g)) {
    if (/[\w^]$/.test(t.slice(Math.max(0, m.index - 1), m.index)) && !/[\s=(]/.test(t[m.index - 1])) continue
    const v = Number(m[1]) * 10 ** Number((m[2] ?? m[3] ?? '0').replace(/\s/g, ''))
    const unit = /^[\s})]*(p|n|u|m|c|k|K|M|G)?(ohm|V|A|W|F|H|N|J|Pa|Hz|C|T|S|s|m|g|bit|b|B|rad|eV|cal|var|VAR|VA|Wb)\w{0,3}(?:\^\{?(\d)|\b)/.exec(t.slice(m.index + m[0].length, m.index + m[0].length + 24))
    let scale = 1
    if (unit) {
      const whole = unit[0].trim()
      if (unit[1] && !(unit[1] === 'm' && /^m(?:ol|in)/.test(whole))) scale = PREFIX[unit[1]] ** (unit[2] === 'm' ? Number(unit[3] ?? 1) : 1)
      if (/^k?g/.test(whole)) scale = /^kg/.test(whole) ? 1 : 1e-3
      if (/^\s*[})]*\s*k?N\s*(?:\/|per)\s*mm/.test(t.slice(m.index + m[0].length, m.index + m[0].length + 24))) scale *= 1e6
    }
    out.push({ v: v * scale, raw: v, unit: Boolean(unit), pct: /^[\s})]*%/.test(t.slice(m.index + m[0].length)) })
  }
  return out
}

export function scoreAnswer(p, answer) {
  const nums = numbersIn(answer), missed = []
  let hit = 0
  for (const [name, value, tol = 0.02] of p.want ?? []) {
    const near = (x) => Math.abs(Math.abs(x) - Math.abs(value)) <= Math.abs(value) * tol
    // A ratio may be written as a percentage or the other way round (efficiency, slip, power factor).
    const ratio = Math.abs(value) <= 100 && nums.some((n) => !n.unit && Math.abs(value) > 1 && Math.abs(value) <= 100 && /eta|^s$|Mp|pct|reg/.test(name) && near(n.raw * 100))
    if (nums.some((n) => near(n.v) || (n.pct && near(n.raw / 100)) || ((p.rawUnits || !n.unit) && near(n.raw))) || ratio) hit++
    else missed.push(name)
  }
  for (const [i, re] of (p.must ?? []).entries()) if (re.test(answer)) hit++; else missed.push(`#${i + 1}`)
  const of = (p.want?.length ?? 0) + (p.must?.length ?? 0)
  return { hit, of, ok: hit === of, missed }
}
