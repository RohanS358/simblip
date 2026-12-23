// Worked solutions: the model writes steps, the calculator does the numbers. Each test is a fault once seen from the real model.
// Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { bundle } from '../../scripts/test/bundle.mjs'
import { PROBLEMS } from '../../scripts/ai/eval/engineering.data.mjs'

const m = await bundle(
  `export * from '@/lib/ai/worked'
export { SHEETS, sheetFor } from '@/lib/ai/formulas'
export { engineFacts } from '@/lib/ai/engine-facts'
export { evalExpr } from '@/lib/formula/engine'`, 'worked')
const { work, valuesIn, unitScale, isCalculation, SHEETS, sheetFor, engineFacts, evalExpr, showValue, sweepScene, answerWorked, askedFor } = m
const near = (a, b, tol = 0.002) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${a} is not ${b}`)
const value = (r, n) => r.working.values.get(n)?.value

const RLC = 'A series RLC circuit with R = 20 Ω, L = 0.15 H and C = 100 µF is connected to a 230 V, 50 Hz supply. Find the impedance and the current.'
const GIVEN = 'given R = 20 ohm\ngiven L = 0.15 H\ngiven C = 100 µF\ngiven V = 230 V\ngiven f = 50 Hz\n'

test('every line of every formula sheet can be worked out', () => {
  for (const s of SHEETS) for (const l of s.lines.split('\n')) {
    if (/^note /.test(l)) continue
    const parts = l.startsWith('if ') ? [l.slice(3).split(' | ')[0]] : l.replace(/^solve /, '').split(' : ')[0].split(' for ')[0].split(/,(?![^(]*\))/).map((e) => e.split('=').at(-1))
    for (const e of parts) {
      const scope = Object.fromEntries((e.match(/[A-Za-z]\w*(?!\w*\()/g) ?? []).filter((x) => x !== 'pi').map((x, i) => [x, 0.3 + i * 0.05]))
      const { error } = evalExpr(l.startsWith('if ') ? `(${e})*1` : e, scope)
      assert.ok(!error || /finite/.test(error), `${s.topic}: ${l}: ${error}`)
    }
  }
})
test('the digits are computed, whatever the model guessed', () => {
  const r = work(`${GIVEN}XL = 2*pi*f*L = 15 : inductive reactance : ohm\nXC = 1/(2*pi*f*C) : capacitive reactance : ohm\nZ = sqrt(R^2 + (XL - XC)^2) : impedance : ohm\nI = V/Z : current : A\nanswer Z, I`, RLC)
  near(value(r, 'XL'), 47.12); near(value(r, 'Z'), 25.18); near(value(r, 'I'), 9.135)
  assert.deepEqual(r.working.faults, [])
  assert.match(r.markdown, /## Answer[\s\S]*25\.18[\s\S]*9\.135/)
})
test('steps may come in any order, and a name the sheet knows need not be written out', () => {
  const r = work(`${GIVEN}I = V/Z : current : A\nZ = sqrt(R^2 + (XL - XC)^2) : impedance : ohm\nanswer Z, I`, RLC)
  near(value(r, 'I'), 9.135)
})
test('simultaneous equations are solved together; of two roots the conducting one is taken', () => {
  const r = work('given V1 = 24 V\ngiven V2 = 12 V\nsolve 6*I1 + 8*(I1 - I2) = V1, 4*I2 + 8*(I2 - I1) = -V2 for I1, I2 : mesh currents : A', 'Find both mesh currents with 24 V and 12 V.')
  near(value(r, 'I1'), 1.846); near(value(r, 'I2'), 0.2308)
  near(m.solveEquations(['ID = 0.0005*(10/3 - ID*1000 - 1)^2'], ['ID'], {}).ID, 0.000953)
})
test('a value the problem never gave, or gave in another unit, is a fault', () => {
  assert.match(work('given R = 47 ohm', RLC).working.faults.join(), /does not give this number/)
  assert.match(work('given R1 = 12 ohm\ngiven V = 12 V', 'A 12 V battery feeds 4 ohm. Find the current and power.').working.faults.join(), /the problem says 12 V/)
})
test('a forgotten value is filled in when only one fits', () => {
  const r = work('given C = 47 µF\ngiven V = 12 V\ngiven R = 10 kΩ\ntau = R*C : time constant : s\nv = V*(1 - exp(-t/tau)) : voltage : V', 'A 47 µF capacitor is charged from 12 V through 10 kΩ. Find the time constant and the voltage after 0.5 s.')
  near(value(r, 'v'), 7.858)
})
test('an efficiency above one, or a step that needs an unknown name, is a fault', () => {
  assert.match(work('given P = 5 W\ngiven Q = 4 W\neta = P/Q : efficiency : %', 'P = 5 W, Q = 4 W. Find the efficiency.').working.faults.join(), /between 0 and 1/)
  assert.match(work('given P = 5 W\nx = P*zz : thing : W', 'P = 5 W. Find x.').working.faults.join(), /zz is not defined/)
})
test('units: read, converted and written back', () => {
  for (const [u, k] of [['kJ/kg', 1e3], ['W/m2K', 1], ['W/m·K', 1], ['N/mm2', 1e6], ['mA/V2', 1e-3], ['kN/m³', 1e3], ['kΩ', 1e3], ['l/s', 1e-3], ['%', 0.01], ['% per year', 0.01], ['cm²', 1e-4]]) near(unitScale(u), k)
  assert.match(showValue(12800, 'W'), /12\.8.*kW/); assert.match(showValue(1.286e-3, 'A'), /1\.286.*mA/)
})
test('the values of a problem are read with their units, slopes and powers of ten included', () => {
  assert.deepEqual(valuesIn('a slope of 1 in 1000 and n = 0.015').map((v) => v.num), [0.001, 0.015])
  assert.deepEqual(valuesIn('m = 1.67×10⁻²⁷ kg at 5 litres per second').map((v) => [v.num, v.unit]), [[1.67e-27, 'kg'], [5, 'l/s']])
  assert.equal(askedFor('Find the torque, the slip and the efficiency.').length, 3)
})
test('conclusions follow from the numbers, not from what the model said first', () => {
  const q = 'A series RLC circuit has R = 400 Ω, L = 1 H and C = 100 µF on a 50 V dc source switched at t = 0. Find the damping coefficient, and state the type of response.'
  const r = work('given R = 400 ohm\ngiven L = 1 H\ngiven C = 100 µF\ngiven V = 50 V\nsay It is underdamped.\nalpha = R/(2*L) : damping coefficient : rad/s\nw0 = 1/sqrt(L*C) : natural frequency : rad/s\nanswer alpha', q)
  assert.match(r.markdown, /overdamped/); assert.doesNotMatch(r.markdown, /underdamped/)
})
test('a repair is asked for once, without the examples, and the better try is kept', async () => {
  const asked = []
  const generator = { name: 't', generate: async (_s, user, _t, shots) => { asked.push({ user, shots }); return asked.length === 1 ? 'given Q = 9 l/s\nZ = Q*nope : impedance : ohm' : `${GIVEN}Z = sqrt(R^2 + (XL - XC)^2) : impedance : ohm\nI = V/Z : current : A\nanswer Z, I` } }
  const r = await answerWorked(RLC, { generator })
  assert.equal(asked.length, 2); assert.equal(asked[1].shots, undefined); assert.match(asked[1].user, /WHAT IS WRONG/)
  near(value(r, 'I'), 9.135)
})
test('a derivation or a comparison is not a calculation', () => {
  for (const q of ['Derive the torque equation of a 3 phase motor with 4 poles.', 'Compare the BJT and the MOSFET at 20 kHz and 100 V.']) assert.ok(!isCalculation(q), q)
  assert.ok(isCalculation('Design a buck converter from 48 V to 12 V at 5 A. Find the duty ratio.'))
})
test('what no engine can simulate gets the graph of its result, by the same formulas', () => {
  const q = 'An air-standard Otto cycle has a compression ratio of 8 and starts at 300 K. 1800 kJ/kg of heat is added. With cv = 0.718 kJ/kg·K and γ = 1.4, find the thermal efficiency.'
  const r = work('given r = 8\ngiven T1 = 300 K\ngiven q = 1800 kJ/kg\ngiven ga = 1.4\neta = 1 - r^(1 - ga) : thermal efficiency : %\nanswer eta', q), g = sweepScene(r.working)
  assert.match(g.script, /Thermal efficiency \(%\) against Compression ratio/); assert.match(g.script, /56\.47/)
})
test('scheduling, paging, Karnaugh maps and subnets are solved by the step engines', () => {
  assert.match(engineFacts('Processes P1, P2, P3 and P4 arrive at 0, 1, 2 and 3 ms with CPU bursts of 8, 4, 9 and 5 ms. Use shortest remaining time first.').facts.join(), /P3 completes at 26 ms[\s\S]*turnaround time is 13 ms and the average waiting time is 6\.5/)
  assert.match(engineFacts('Simplify F(A,B,C,D) = Σm(0,1,2,5,8,9,10)').facts.join(), /B'D' \+ A'C'D \+ B'C'/)
  assert.match(engineFacts('Divide 10.0.0.0/24 into 4 subnets').facts.join(), /\/26[\s\S]*255\.255\.255\.192/)
  assert.equal(engineFacts('What is a process?'), null)
})
test('the evaluation answer key is finite and its problems find a sheet or are written answers', () => {
  for (const p of PROBLEMS) for (const [n, v] of p.want ?? []) assert.ok(Number.isFinite(v), `${p.id} ${n}`)
  const without = PROBLEMS.filter((p) => p.split === 'tune' && p.want && isCalculation(p.q) && !sheetFor(p.q).length)
  assert.deepEqual(without.map((p) => p.id), [])
})
