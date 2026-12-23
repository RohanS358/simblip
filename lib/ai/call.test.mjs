// The call speaks an answer sentence by sentence as it streams, so the split must not cut mid-number or speak markup.
import test from 'node:test'
import assert from 'node:assert/strict'
import { takeSentences, forSpeech } from './call.ts'
import { Ear, levelReader } from './mic.ts'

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

// Hearing the student: real speech has gaps, and rooms have fans.
/** Speech as 50 ms loudness readings: syllables with a dip after every four, never 300 ms unbroken. */
const speech = (ms, noise = 0) => Array.from({ length: ms / 50 }, (_, i) => Math.hypot(i % 5 === 4 ? 0.005 : 0.07, noise))
const room = (ms, noise) => Array.from({ length: ms / 50 }, (_, i) => noise * (i % 2 ? 1.1 : 0.9))
const feed = (ear, levels, over) => { let most = 0; for (const v of levels) { ear.hear(v, over); most = Math.max(most, ear.loudFor) } return most }

for (const noise of [0, 0.02, 0.04]) {
  test(`speech is heard, and its end noticed, over room noise of ${noise}`, () => {
    const ear = new Ear()
    assert.ok(feed(ear, room(3000, noise)) < 200, 'the room alone is not speech')
    ear.reset()
    // The loudest room needs a louder voice, as people use in one.
    assert.ok(feed(ear, speech(1500, noise).map((v) => v * (noise > 0.03 ? 1.5 : 1))) >= 200, 'speech is heard')
    feed(ear, room(1000, noise))
    assert.ok(ear.quietFor >= 800, 'the turn ends')
  })
}

test('a fan that starts mid-call does not hold the turn open for ever', () => {
  const ear = new Ear()
  feed(ear, room(3000, 0.001))
  feed(ear, room(4000, 0.05))
  assert.ok(ear.quietFor >= 800)
})

test('ordinary speech cuts in on the assistant; a click and quiet echo do not', () => {
  const ear = new Ear()
  feed(ear, room(2000, 0.001), true)
  assert.ok(feed(ear, [0.3, 0.3, 0.01, 0.01], true) < 300)
  ear.reset()
  assert.ok(feed(ear, room(2000, 0.015), true) < 300)
  ear.reset()
  assert.ok(feed(ear, speech(1500), true) >= 300)
})

test('a noise suppressor that is late, silent or broken leaves the microphone noisy, not deaf', () => {
  let clean = null
  const level = levelReader(() => 0.05, () => clean)
  assert.equal(level(), 0.05, 'not loaded yet')
  clean = 0
  assert.equal(level(), 0.05, 'loaded, no output so far')
  clean = 0.01
  assert.equal(level(), 0.01, 'working')
  clean = 0
  assert.equal(level(), 0, 'it has removed everything: the room is quiet')
  clean = null
  assert.equal(level(), 0.05, 'crashed')
})

test('a turn is traced back to its first word, however late it was noticed', () => {
  const ear = new Ear()
  feed(ear, room(3000, 0.003), true)
  assert.equal(ear.voiceFor, 0)
  // A soft start the assistant's own voice hides, then louder: noticed only at the end of it.
  feed(ear, speech(1300).map((v) => v * 0.35), true)
  assert.ok(ear.loudFor < 300)
  feed(ear, speech(700), true)
  assert.ok(ear.loudFor >= 300 && ear.voiceFor >= 1800, `goes back ${ear.voiceFor} ms`)
  feed(ear, room(800, 0.003), true)
  assert.equal(ear.voiceFor, 0, 'a pause ends it')
})
