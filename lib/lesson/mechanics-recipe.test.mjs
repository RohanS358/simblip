// Exact to-scale mechanics scenes: the ramp is the angle asked for, the block sits ON it, rulers read true lengths.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mechanicsRecipe } from './mechanics-recipe.ts'
import { lintSimScript } from '../ai/simscript-lint.ts'

const Q = String.raw`A block with a mass of \(m = 5\text{ kg}\) sits still on a frictionless ramp tilted at an angle of \(\theta = 30^\circ\). A horizontal cable pulls on it from the side. (Use \(g = 9.8\text{ m/s}^2\))`
const num = (s, k) => Number(new RegExp(`${k}: (-?[\\d.]+)`).exec(s)[1])

test('the textbook ramp-and-cable question is drawn at 30° with the exact holding force', () => {
  const s = mechanicsRecipe(Q)
  assert.ok(s, 'recognised')
  assert.match(s, /rotation: -30/)
  assert.match(s, /mass: 5,/)
  assert.match(s, /fx: 28\.3/) // m g tan30 = 5 × 9.8 × 0.5774
  assert.match(s, /sys\.setvar\("g", 9\.8\)/)
  const lint = lintSimScript(s)
  assert.ok(lint.ok, lint.errors?.join('; '))
})

test('the ramp is a static body, never a beam (a beam is a rigid body and would fall)', () => {
  const s = mechanicsRecipe(Q)
  assert.match(s, /var ramp = create\("ground"/)
  assert.doesNotMatch(s, /create\("beam"/)
})

test('rulers read the true horizontal run of a 1 m ramp (866 px = 86.6 cm)', () => {
  const s = mechanicsRecipe(Q)
  const base = /create\("ruler", \{[^}]*name: "baseLen"/.exec(s)[0]
  assert.equal(num(base, 'length'), 866)
})

test('friction without a value, or a force with friction, is not guessed', () => {
  assert.equal(mechanicsRecipe('A 2 kg block on a rough ramp at 30 degrees'), null)
  assert.equal(mechanicsRecipe('A 2 kg block on a ramp at 30 degrees, friction coefficient 0.3, a horizontal rope pulls it'), null)
})

test('a throw that cannot fit a screen at true scale is left to the model', () => {
  assert.equal(mechanicsRecipe('A ball is thrown at 20 m/s at 45 degrees'), null)
  assert.ok(mechanicsRecipe('A ball is thrown at 3 m/s at 45 degrees'))
})

test('money questions never get a mechanics scene', () => {
  assert.equal(mechanicsRecipe('Cash flow diagram: pay 5 kg at year 0 on a ramp at 30 degrees, interest rate 8%'), null)
})

test('friction never mentioned is frictionless (textbook convention); mentioned without a value is not guessed', () => {
  const s = mechanicsRecipe('A four kilogram block slides down a 35 degree incline. What is its acceleration?')
  assert.ok(s, 'drawn')
  assert.match(s, /rotation: -35/)
  assert.match(s, /friction: 0,/)
  assert.equal(mechanicsRecipe('A 4 kg block slides down a rough 35 degree incline. Find its acceleration.'), null)
  // how Whisper writes the same question
  assert.match(mechanicsRecipe('A 4-kilogram block slides down a 35-degree incline. What is its acceleration?'), /mass: 4,/)
})
