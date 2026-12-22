// Exact, TO-SCALE scenes for the mechanics questions students actually bring: a block on an incline (optionally held by a
// horizontal force), a body dropped from a height, a ball thrown at an angle. A small scene model gets the geometry wrong
// (a "30° ramp" that is 20°, a block floating beside it, a 60 cm box for a projectile that travels 10 m), and the canvas
// has no unit of its own, so the picture could not be checked. Here every length is metres × PX_PER_M (1 m = 1000 px, the
// same scale the physics runs at) and every scene carries rulers that read true lengths. Anything the text does not state in
// full returns null and is left to the model. Pure: text in, SimScript or null out.

import { PX_PER_M } from '@/lib/scene/units'

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60 }

const clean = (s: string) =>
  s
    .replace(/\\text\s*\{([^}]*)\}/g, '$1')
    .replace(/\^\s*\{?\\circ\}?/g, ' degrees')
    .replace(/\\\(|\\\)|\\\[|\\\]|\$/g, ' ')
    .replace(/\\theta|\\mu|\\cdot/g, (m) => (m === '\\theta' ? 'theta' : m === '\\mu' ? 'mu' : ' '))
    .replace(/m\s*\/\s*s\s*\^\s*\{?2\}?/g, 'm/s2')
    // Spoken questions (Whisper) and plain typing: "four kilogram", "a 4-kilogram block", "35-degree", "2 metres".
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty-five|forty|fifty|sixty)\b/gi, (w) => String(WORDS[w.toLowerCase()]))
    .replace(/(\d)\s*-\s*(?=[a-z])/gi, '$1 ')
    .replace(/\bkilo ?grams?\b/gi, 'kg')
    .replace(/\s+/g, ' ')

const N = String.raw`(\d+(?:\.\d+)?)`
const pick = (t: string, re: RegExp): number | null => {
  const m = re.exec(t)
  return m ? Number(m[1]) : null
}
const r1 = (x: number) => Math.round(x * 10) / 10
const px = (m: number) => Math.round(m * PX_PER_M)

/** A horizontal and a vertical dimension line, both reading true length. */
const hRuler = (name: string, x: number, y: number, len: number) => `var ${name} = create("ruler", { x: ${Math.round(x)}, y: ${Math.round(y)}, length: ${Math.round(len)}, name: "${name}" });`
const vRuler = (name: string, x: number, yTop: number, len: number) =>
  `var ${name} = create("ruler", { x: ${Math.round(x - len / 2)}, y: ${Math.round(yTop + len / 2)}, length: ${Math.round(len)}, rotation: -90, name: "${name}" });`

const gOf = (t: string) => pick(t, new RegExp(String.raw`\bg\s*=\s*${N}`, 'i')) ?? 9.81
const gLine = (g: number) => (Math.abs(g - 9.81) > 0.005 ? `sys.setvar("g", ${g});` : '')

function incline(t: string): string | null {
  if (!/\b(ramp|incline[d]?|slope|wedge)\b/i.test(t)) return null
  const m = pick(t, new RegExp(String.raw`${N}\s*kg\b`, 'i'))
  const theta = pick(t, new RegExp(String.raw`${N}\s*(?:degrees?|deg\b|°)`, 'i')) ?? pick(t, new RegExp(String.raw`theta\s*=\s*${N}`, 'i'))
  if (m === null || theta === null || m <= 0 || theta < 5 || theta > 75) return null
  const g = gOf(t)
  const slippery = /\b(frictionless|smooth|no friction|without friction|friction[- ]free)\b/i.test(t)
  // Textbook convention: friction never mentioned means frictionless. Mentioned without a number ("a rough incline")
  // is not ours to guess.
  const saysFriction = /\b(friction|rough|coefficient|mu)\b|μ/i.test(t)
  const mu = pick(t, new RegExp(String.raw`(?:coefficient of (?:kinetic |static )?friction|friction coefficient|mu)\s*(?:=|of|is)?\s*${N}`, 'i')) ?? (slippery || !saysFriction ? 0 : null)
  if (mu === null) return null
  const held = /\bhorizontal\b[^.?]{0,40}\b(cable|rope|string|force|push|pull)/i.test(t) || /\b(cable|rope|string)\b[^.?]{0,40}\bhorizontal/i.test(t)
  if (held && mu !== 0) return null

  const a = (theta * Math.PI) / 180
  const L = px(1), thick = 16, bw = 110, bh = 80
  const gy = Math.round(120 + L * Math.sin(a)) // top of the ground
  const lx = 150, hx = lx + L * Math.cos(a)
  const cx = (lx + hx) / 2, cy = gy - (L * Math.sin(a)) / 2 - thick / 2
  const u = 0.2 * L
  // d runs up the slope, n is the surface normal pointing up and away from the ramp (screen y is down)
  const dx = Math.cos(a), dy = -Math.sin(a), nx = -Math.sin(a), ny = -Math.cos(a)
  const off = thick / 2 + bh / 2 + 1
  const bx = cx + u * dx + off * nx, by = cy + u * dy + off * ny
  const W = Math.round(hx + 90), H = gy + 125
  const fx = r1(m * g * Math.tan(a))
  return [
    `var sys = create("system", { x: 0, y: 0, domain: "mechanics", width: ${W}, height: ${H} });`,
    gLine(g),
    `var floor = create("ground", { x: 60, y: ${gy}, width: ${W - 120} });`,
    // "ground" is a static body: a beam is a rigid body, and addproperty(staticBody) leaves it one, so it would fall and spin.
    `var ramp = create("ground", { x: ${Math.round(cx - L / 2)}, y: ${Math.round(cy - thick / 2)}, width: ${L}, height: ${thick}, rotation: ${-theta}, friction: ${mu}, name: "Ramp" });`,
    `var block = create("block", { x: ${Math.round(bx - bw / 2)}, y: ${Math.round(by - bh / 2)}, rotation: ${-theta}, mass: ${m}, friction: ${mu}, name: "Block" });`,
    held ? `addproperty(block, "force", { fx: ${fx}, fy: 0 });` : '',
    hRuler('baseLen', lx, gy + 60, hx - lx),
    vRuler('riseLen', hx + 45, gy - L * Math.sin(a), L * Math.sin(a)),
  ]
    .filter(Boolean)
    .join('\n')
}

function freeFall(t: string): string | null {
  if (!/\b(drop(?:ped|s)?|fall(?:s|ing)?|released|let go|free[- ]fall)\b/i.test(t) || /\b(ramp|incline|slope|angle|degrees?|thrown|launch)/i.test(t)) return null
  const h = pick(t, new RegExp(String.raw`(?:from|at)(?: a)?(?: height of| height)?\s*${N}\s*m(?:etres?|eters?)?\b(?!\s*/)`, 'i')) ?? pick(t, new RegExp(String.raw`${N}\s*m(?:etres?|eters?)?\s*(?:high|tall|above)`, 'i'))
  if (h === null || h < 0.3 || h > 5) return null
  const m = pick(t, new RegExp(String.raw`${N}\s*kg\b`, 'i')) ?? 1
  const g = gOf(t)
  const gy = 120 + px(h) + 40
  return [
    `var sys = create("system", { x: 0, y: 0, domain: "mechanics", width: 700, height: ${gy + 150} });`,
    gLine(g),
    `var floor = create("ground", { x: 60, y: ${gy}, width: 580 });`,
    `var ball = create("mass", { x: 300, y: ${gy - px(h) - 70}, mass: ${m}, name: "Ball" });`,
    vRuler('dropLen', 180, gy - px(h), px(h)),
    `graph.plot(ball.speed);`,
  ].join('\n')
}

function projectile(t: string): string | null {
  if (!/\b(projectile|thrown|throw|launch(?:ed)?|kicked|fired|shot)\b/i.test(t)) return null
  const v = pick(t, new RegExp(String.raw`${N}\s*m\s*/\s*s(?!\s*2)\b`, 'i'))
  const ang = pick(t, new RegExp(String.raw`${N}\s*(?:degrees?|deg\b|°)`, 'i'))
  if (v === null || ang === null || ang < 5 || ang > 85) return null
  const g = gOf(t)
  const a = (ang * Math.PI) / 180
  const range = (v * v * Math.sin(2 * a)) / g, top = (v * Math.sin(a)) ** 2 / (2 * g)
  // At true scale a longer flight would not fit a screen: leave it to the model rather than draw it wrongly.
  if (range > 2.6 || top > 1.6) return null
  const gy = 120 + px(top) + 120
  const x0 = 120
  return [
    `var sys = create("system", { x: 0, y: 0, domain: "mechanics", width: ${x0 + px(range) + 260}, height: ${gy + 150} });`,
    gLine(g),
    `var floor = create("ground", { x: 60, y: ${gy}, width: ${x0 + px(range) + 140} });`,
    `var ball = create("mass", { x: ${x0 - 35}, y: ${gy - 70}, mass: 1, vx: ${r1(v * Math.cos(a))}, vy: ${r1(-v * Math.sin(a))}, showTrail: 1, name: "Ball" });`,
    hRuler('rangeLen', x0, gy + 70, px(range)),
    vRuler('peakLen', x0 + px(range) / 2, gy - 35 - px(top), px(top)),
  ].join('\n')
}

export function mechanicsRecipe(request: string): string | null {
  const t = clean(request)
  if (/\b(cash ?flow|npv|interest rate|annuity)\b/i.test(t)) return null
  return incline(t) ?? projectile(t) ?? freeFall(t)
}
