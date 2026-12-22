// The call speaks an answer sentence by sentence as it streams, so the split must not cut mid-number or speak markup.
import test from 'node:test'
import assert from 'node:assert/strict'
import { takeSentences, forSpeech } from './call.ts'

test('finished sentences are taken, the unfinished tail is kept for later', () => {
  assert.deepEqual(takeSentences('The block slides. Its acceleration is 3.6 m/s'), { done: ['The block slides.'], rest: ' Its acceleration is 3.6 m/s' })
  assert.deepEqual(takeSentences('a = 3.62 m/s². Done!\nNext'), { done: ['a = 3.62 m/s².', 'Done!'], rest: 'Next' })
})

test('a decimal point is not a sentence end', () => {
  assert.deepEqual(takeSentences('g is 9.81 here').done, [])
})

test('markdown and display maths are not read aloud', () => {
  assert.equal(forSpeech('## Step 1'), 'Step 1')
  assert.equal(forSpeech('- **Normal force** is mg cos θ'), 'Normal force is mg cos θ')
  assert.equal(forSpeech('$$N = mg\\cos\\theta$$'), '')
})
