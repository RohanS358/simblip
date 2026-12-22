// A structured reading of a photographed question becomes the exact recipe diagram — every canonical sentence must be one its
// recipe accepts, or a photo silently falls back to a model-written scene.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readingSchema, diagramFor, canonical } from './question-diagram.ts'
import { lintSimScript } from './simscript-lint.ts'

const read = (topic, given, question = '') => readingSchema.parse({ question, topic, given })
const ok = (s) => {
  assert.ok(s, 'a diagram was drawn')
  const lint = lintSimScript(s)
  assert.ok(lint.ok, lint.errors?.join('; '))
  return s
}

test('incline with friction', () => {
  const s = ok(diagramFor(read('incline', { mass: 5, angle: 30, friction: 0.2 })))
  assert.match(s, /rotation: -30/)
  assert.match(s, /friction: 0\.2/)
})

test('frictionless incline held by a horizontal rope carries the holding force', () => {
  assert.match(ok(diagramFor(read('incline', { mass: 5, angle: 30, horizontalForce: true }))), /fx: 28\.3/)
})

test('free fall and projectile', () => {
  ok(diagramFor(read('free_fall', { height: 2, mass: 3 })))
  ok(diagramFor(read('projectile', { speed: 4, angle: 45 })))
})

test('series and parallel circuits keep the given values', () => {
  const s = ok(diagramFor(read('series_circuit', { count: 3, voltage: 12, resistances: [2, 4, 6] })))
  assert.match(s, /V: 12/)
  assert.match(s, /R: 4,/)
  assert.match(ok(diagramFor(read('parallel_circuit', { resistances: [10, 20] }))), /var a2 = create\("ammeter"/)
})

test('cash flow', () => {
  assert.match(ok(diagramFor(read('cashflow', { cost: 10000, annual: 3000, years: 5, rate: 8, salvage: 500 }))), /"marr":8/)
})

test('missing numbers draw nothing rather than a guessed diagram', () => {
  assert.equal(canonical(read('incline', { mass: 5 })), null)
  assert.equal(diagramFor(read('other', {}, 'Explain entropy.')), null)
})

test('a reading the model got the topic wrong on still matches from its own words', () => {
  ok(diagramFor(read('other', {}, 'Two resistors of 4 ohm and 6 ohm are connected in series across a 10 V battery.')))
})

test('a junk topic from the model is tolerated', () => {
  assert.equal(readingSchema.parse({ question: 'q', topic: 'banana' }).topic, 'other')
})
