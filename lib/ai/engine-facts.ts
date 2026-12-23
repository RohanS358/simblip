// Problems solved by a rule, not a formula: scheduling, page replacement, disk arms, Karnaugh maps, subnets. A small model
// cannot carry a schedule in its head, but the app has an engine for each (lib/steplab). The question's own data is read out of
// its words, the engine solves it, and the model is handed the exact results to explain. The same run is the scene: one step at
// a time, with the reason for each. Anything not stated in full returns null. Pure.

import { ENGINES } from '@/lib/steplab/registry'

export interface EngineFacts { facts: string[]; script: string; look: string }

/** The numbers of "8, 4, 9 and 5" that follow a word. */
const listAfter = (q: string, word: RegExp): number[] => {
  const at = word.exec(q)
  const m = at && /\d+(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s+)\d+)+/.exec(q.slice(at.index + at[0].length))
  return m ? m[0].match(/\d+/g)!.map(Number) : []
}
const run = (id: string, params: Record<string, string | number>) => {
  const summary = ENGINES.find((e) => e.id === id)!.run(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)]))).summary as Record<string, string>
  return { summary, script: `var lab = create("steplab", ${JSON.stringify({ engine: id, ...params })});` }
}

function schedule(q: string): EngineFacts | null {
  const algo = /shortest remaining|\bsrtf?\b|preemptive (?:sjf|shortest)/i.test(q) ? 'srt' : /round[- ]robin|\brr\b/i.test(q) ? 'rr' : /shortest job|\bsjf\b/i.test(q) ? 'sjf' : /\bfcfs\b|first[- ]come/i.test(q) ? 'fcfs' : null
  const names = [...new Set(q.match(/\bP\d\b/g) ?? [])]
  const arrive = listAfter(q, /arriv\w*/i), burst = listAfter(q, /burst\w*/i), quantum = Number(/quantum (?:of |is |= ?)?(\d+)/i.exec(q)?.[1] ?? /(\d+)[- ]?(?:ms|units?)?[- ](?:time )?quantum/i.exec(q)?.[1])
  if (!algo || names.length < 2 || burst.length !== names.length || (arrive.length !== names.length && !/all (?:arrive )?at (?:time )?(?:0|zero)|same time/i.test(q)) || (algo === 'rr' && !quantum)) return null
  const { summary: s, script } = run('sched', { algo, ...(algo === 'rr' ? { quantum } : {}), procs: names.map((n, i) => `${n},${arrive[i] ?? 0},${burst[i]}`).join(';') })
  // Who finishes when, from the order the processor was given out.
  return { script, look: 'Step through it: the chart fills in as each process gets the processor, with the reason for every switch.',
    facts: [`The processor runs, in this order: ${s.order}.`, ...finish(names, arrive, burst, algo, quantum).map(([n, c, i]) => `${n} completes at ${c} ms, so its turnaround time is ${c - (arrive[i] ?? 0)} ms and its waiting time is ${c - (arrive[i] ?? 0) - burst[i]} ms.`), `The average turnaround time is ${s.avgTAT} ms and the average waiting time is ${s.avgWT} ms.`] }
}
function finish(names: string[], arrive: number[], burst: number[], algo: string, quantum: number): [string, number, number][] {
  const left = [...burst], done: number[] = [], queue: number[] = [], seen = new Set<number>()
  let t = 0
  const admit = () => names.forEach((_, i) => { if (!seen.has(i) && (arrive[i] ?? 0) <= t) { seen.add(i); queue.push(i) } })
  admit()
  while (done.filter((x) => x !== undefined).length < names.length) {
    if (!queue.length) { t++; admit(); continue }
    if (algo === 'sjf' || algo === 'srt') queue.sort((a, b) => left[a] - left[b] || (arrive[a] ?? 0) - (arrive[b] ?? 0))
    const i = queue.shift()!, slice = algo === 'rr' ? Math.min(quantum, left[i]) : algo === 'srt' ? 1 : left[i]
    for (let k = 0; k < slice; k++) { t++; admit() }
    left[i] -= slice
    if (left[i]) queue.push(i); else done[i] = t
  }
  return names.map((n, i) => [n, done[i], i])
}

function paging(q: string): EngineFacts | null {
  const refs = listAfter(q, /reference (?:string|sequence)|page references?/i), frames = Number(/(\d+|three|four|five) (?:page )?frames?/i.exec(q)?.[1]?.replace(/three/i, '3').replace(/four/i, '4').replace(/five/i, '5'))
  const algos = (['fifo', 'lru', 'optimal'] as const).filter((a) => new RegExp(`\\b${a}\\b|${a === 'lru' ? 'least recently' : a === 'fifo' ? 'first[- ]in' : 'optimal'}`, 'i').test(q))
  if (refs.length < 5 || !frames || !algos.length) return null
  const runs = algos.map((a) => ({ a, ...run('paging', { algo: a === 'optimal' ? 'opt' : a, frames, refs: refs.join(' ') }) }))
  return { script: runs[0].script, look: 'Step through it to see which page is thrown out at every fault.', facts: runs.map((r) => `${r.a.toUpperCase()} with ${frames} frames: ${r.summary.faults} page faults and ${r.summary.hits} hits, a hit ratio of ${r.summary.hitRatio}%.`) }
}

function karnaugh(q: string): EngineFacts | null {
  const m = /(?:Σ|∑|\\sum|sigma)\s*_?\{?\s*m?\s*\}?\s*\(([\d,\s]+)\)/i.exec(q)
  if (!m) return null
  const min: string[] = m[1].match(/\d+/g) ?? [], dc: string[] = /[+\s]d\s*\(([\d,\s]+)\)/i.exec(q)?.[1].match(/\d+/g) ?? [], vars = (/F\s*\(([A-Z](?:\s*,\s*[A-Z])+)\)/i.exec(q)?.[1].split(',').length) ?? (Math.max(...min.map(Number)) > 7 ? 4 : 3)
  if (vars > 4) return null
  const zeros = Array.from({ length: 2 ** vars }, (_, i) => String(i)).filter((i) => !min.includes(i) && !dc.includes(i))
  const own = run('kmap', { vars, minterms: min.join(' '), ...(dc.length ? { dontcares: dc.join(' ') } : {}) }), inv = run('kmap', { vars, minterms: zeros.join(' '), ...(dc.length ? { dontcares: dc.join(' ') } : {}) })
  // De Morgan on F' gives F as a product of sums.
  const pos = inv.summary.sop.split(' + ').map((t) => `(${(t.match(/[A-Z]'?/g) ?? []).map((l) => (l.endsWith("'") ? l[0] : `${l}'`)).join(' + ')})`).join('')
  return { script: own.script, look: 'Step through it to see how neighbouring ones are grouped, and which variable drops out of each group.', facts: [`The minimal sum of products is F = ${own.summary.sop}, with ${own.summary.terms} terms.`, `The minimal product of sums is F = ${pos}.`, `Built from NAND gates only, it needs one NAND for each of the ${own.summary.terms} terms and one to combine them, besides inverters.`] }
}

const ip = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.')
function subnets(q: string): EngineFacts | null {
  const net = /(\d+)\.(\d+)\.(\d+)\.(\d+)\s*\/\s*(\d+)/.exec(q), want = Number(/(\d+)\s+(?:equal\s+)?(?:sub-?nets|networks|departments)/i.exec(q)?.[1] ?? 0), hosts = Number(/(\d+)\s+hosts/i.exec(q)?.[1] ?? 0)
  if (!net || (!want && !hosts)) return null
  const p0 = Number(net[5]), base = ((Number(net[1]) << 24) | (Number(net[2]) << 16) | (Number(net[3]) << 8) | Number(net[4])) >>> 0
  const prefix = want ? p0 + Math.ceil(Math.log2(want)) : 32 - Math.ceil(Math.log2(hosts + 2))
  if (prefix > 30 || prefix <= p0) return null
  const size = 2 ** (32 - prefix), count = 2 ** (prefix - p0), start = (base & ~(2 ** (32 - p0) - 1)) >>> 0
  const { script } = run('subnet', { address: `${net[1]}.${net[2]}.${net[3]}.${net[4]}/${p0}`, hosts: Array.from({ length: Math.min(want || count, 8) }, () => size - 2).join(' ') })
  return { script, look: 'It splits the address block into equal subnets, one after another.', facts: [`The new prefix is /${prefix}, because ${prefix - p0} bits are borrowed; the subnet mask is ${ip((0xffffffff << (32 - prefix)) >>> 0)}.`, `That gives ${count} subnets with ${size - 2} usable hosts each${hosts ? (size - 2 >= hosts ? `, enough for ${hosts}` : `, NOT enough for ${hosts}`) : ''}.`,
    ...Array.from({ length: Math.min(count, 8) }, (_, i) => { const a = start + i * size; return `Subnet ${i + 1}: network ${ip(a)}, first host ${ip(a + 1)}, last host ${ip(a + size - 2)}, broadcast ${ip(a + size - 1)}.` })] }
}

export function engineFacts(question: string): EngineFacts | null {
  for (const solve of [schedule, paging, karnaugh, subnets]) try { const f = solve(question); if (f) return f } catch { /* not in a form the engine takes */ }
  return null
}

/** The question with its exact results in front of it. */
export const withFacts = (question: string, f: EngineFacts): string =>
  `${question}\n\nEXACT RESULTS, already computed. Give every one of them that is asked for, word for word, and explain how each is found. Do not compute anything else.\n${f.facts.map((x) => `- ${x}`).join('\n')}`
