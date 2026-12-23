// The scene of every engineering topic is built and run, and its meters read the textbook answer. Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { bundle } from '../../scripts/test/bundle.mjs'

const { TOPIC_SCENES, problemScene, departs, tryScene, unboxCircuit, lintSimScript, SHEETS, useDocStore, executeSimScript, play, stepFrame, stop, readBuffer } = await bundle(
  `export * from '@/lib/ai/problem-scenes'
export { tryScene } from '@/lib/scene/trial'
export { unboxCircuit } from '@/lib/scene/fit-box'
export { lintSimScript } from '@/lib/ai/simscript-lint'
export { SHEETS } from '@/lib/ai/formulas'
export { useDocStore } from '@/lib/store/document'
export { executeSimScript } from '@/lib/scene/simscript'
export { play, stepFrame, stop } from '@/lib/physics/world'
export { readBuffer } from '@/lib/physics/bus'`, 'problem-scenes')
const example = (_n, d) => String(d)

for (const [topic, s] of Object.entries(TOPIC_SCENES)) test(`${topic}: valid, connected, and says what to watch`, () => {
  assert.ok(SHEETS.some((x) => x.topic === topic), 'a scene without a formula sheet is never found')
  const script = s.make(example), lint = lintSimScript(script)
  assert.ok(lint.ok, lint.errors.join('; '))
  assert.deepEqual(tryScene(script).faults, [])
  assert.ok(s.look.length < 170 && !/[$#*=]/.test(s.look), 'said aloud: short, no symbols')
  assert.deepEqual(departs(script, script), [], 'a scene agrees with itself')
})

const reads = (topic, given, ...want) => test(`${topic}: the meters read the worked answer`, () => {
  const { readings } = tryScene(TOPIC_SCENES[topic].make((n, d) => String(given[n] ?? d)))
  for (const v of want) assert.ok(readings.some((x) => Math.abs(x - v) < 0.03 * v), `nothing reads ${v}`)
})
reads('Mesh analysis', { V1: 24, R1: 6, Rs: 8, R2: 4, V2: 12 }, 1.846, 0.2308, 1.615)
reads('Nodal analysis', { V1: 30, V2: 60, R1: 10, R2: 30, R3: 20 }, 27.27, 1.364, 1.091)
reads('Bridge circuit', { V: 10, R1: 100, R2: 200, R3: 150, R4: 250, Rg: 50 }, 6.535, 6.436, 0.00198)
reads('Zener regulator', { Vs: 15, Rs: 330, Vz: 6.8, RL: 1000 }, 0.0248, 0.0068)
// A 50 Hz cycle is 2.4 solver steps long: before circuitPace() this read 2.2 A rms instead of 9.1.
reads('Series ac circuit', { V: 230, f: 50, R: 20, L: 0.15, C: 100e-6 }, 9.135)
reads('Star load', { VL: 400, f: 50, R: 8, X: 6 }, 23.09)
reads('Transformer', { V1: 2200, V2: 220, S: 50000, f: 50 }, 22.73, 227.3)

test('the topic whose values are known wins, and without them nothing is filled in', () => {
  const q = 'A balanced star-connected load of (8 + j6) Ω per phase is on a 400 V, 50 Hz supply. Find the power factor and line current.'
  const v = new Map(Object.entries({ VL: 400, R: 8, X: 6 }).map(([k, value]) => [k, { value }]))
  assert.equal(problemScene(q, v).topic, 'Star load'); assert.ok(problemScene(q, v).filled)
  assert.equal(problemScene(q, new Map()).filled, null)
})
test('a scene with other settings, another kind of part, or payments entered twice is sent back', () => {
  const right = TOPIC_SCENES['Charge in a magnetic field'].make(example)
  assert.match(departs(right.replace('"bfield"', '"efield"').replace('Bz', 'Ex'), right).join(), /no "bfield"/)
  assert.match(departs(right.replace(/vx: [\d.]+/, 'vx: 2000000'), right).join(), /vx: 0\.5/)
  const flow = TOPIC_SCENES['Present worth'].make(example)
  assert.match(departs(flow.replace('discrete: [', 'discrete: [{ t: 1, amount: 60000 }, '), flow).join(), /each payment once/)
})
test('a circuit is not put in a box; a mechanism keeps its box', () => {
  const c = 'var sys = create("system", { x: 0, y: 0, domain: "mechanics", width: 460, height: 360 });\nvar b = create("battery", { V: 9 });'
  assert.equal(unboxCircuit(c), 'var b = create("battery", { V: 9 });')
  const s = c.replace('"battery", { V: 9 }', '"mass", { mass: 1 }'); assert.equal(unboxCircuit(s), s)
})
test('a magnetic field is drawn as one, and turns a charge without speeding it up', () => {
  useDocStore.getState().loadPage('p-b')
  executeSimScript('p-b', TOPIC_SCENES['Charge in a magnetic field'].make(example), { x: 0, y: 0 }, { bounds: { left: 0, top: 0, right: 1200, bottom: 800 }, fixedFrame: false })
  const objs = Object.values(useDocStore.getState().pages['p-b'].objects)
  assert.equal(objs.find((o) => o.behaviors.some((b) => b.type === 'bfield')).metadata.fieldKind, 'b')
  play('p-b'); for (let i = 0; i < 180; i++) stepFrame()
  const s = readBuffer(objs.find((o) => o.behaviors.some((b) => b.type === 'charge')).id).samples.map((x) => x.channels)
  stop()
  const speeds = s.map((c) => c.speed), mid = speeds[2]
  assert.ok(speeds.slice(2).every((v) => Math.abs(v - mid) < 0.02 * mid), `speed ran from ${Math.min(...speeds)} to ${Math.max(...speeds)}`)
  assert.ok(s.some((c) => c.vx < -0.8 * mid), 'it goes round')
})
