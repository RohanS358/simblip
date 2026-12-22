// Small talk is answered without a model (it used to come back as a read-out of the page); real questions never are.
import test from 'node:test'
import assert from 'node:assert/strict'
import { smallTalk } from './small-talk.ts'

test('greetings, thanks and acknowledgements get an instant reply', () => {
  for (const s of ['Hey, how are you?', 'Hello, how are you?', 'hi', 'Oh', 'ok', 'Thanks!', 'thank you so much', 'bye']) assert.ok(smallTalk(s), s)
  assert.match(smallTalk('Hey, how are you?'), /doing well/)
})

test('real requests are left to the model', () => {
  for (const s of ['Hi, what is the acceleration of a 4 kg block on a 35 degree ramp?', 'how does a transistor work', 'explain ohms law', 'no friction on the ramp please', 'ok now add a graph']) assert.equal(smallTalk(s), null, s)
})
