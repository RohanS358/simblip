// On-device vision: who gets it, and what reaches the prompt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canSee, describe } from './browser-vision.ts'

test('vision only on a real GPU with enough memory', () => {
  assert.equal(canSee({ webgpu: true, memGB: 8 }), true)
  assert.equal(canSee({ webgpu: true, memGB: null }), true) // Safari/Firefox report no memory
  assert.equal(canSee({ webgpu: true, memGB: 2 }), false)
  assert.equal(canSee({ webgpu: false, memGB: 16 }), false)
})

test('caption and OCR fold into one labelled block', () => {
  assert.equal(
    describe('A circuit with a battery and two resistors.', ' R1 = 10Ω\n R2 = 5Ω '),
    '[image shows] A circuit with a battery and two resistors.\n[text in image] R1 = 10Ω R2 = 5Ω'
  )
  assert.equal(describe('A graph.', 'a'), '[image shows] A graph.') // noise OCR dropped
  assert.equal(describe('', ''), '') // empty → caller falls back to OCR
})
