// Whisper invents stock phrases on silence; those must never be sent as a question.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanTranscript } from './speech.ts'

test('silence hallucinations are dropped, real questions kept', () => {
  for (const s of ['[BLANK_AUDIO]', ' (silence) ', 'Thank you.', 'you', '[Music]']) assert.equal(cleanTranscript(s), '', s)
  assert.equal(cleanTranscript(' Why does the block slide down? [noise] '), 'Why does the block slide down?')
})
