// Speech helpers: what gets said, how fast, and how a caption tracks the voice. Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bundle } from '../../scripts/test/bundle.mjs'

const m = await bundle(`
export { speakable, spokenStream, numbersFromSpeech } from '@/lib/tts/speakable'
export { charsAt, rateFor } from '@/lib/tts/neural'
export { phrases } from '@/lib/tts/say'
export { upcomingLines } from '@/lib/lesson/lines'
`, 'tts')
const { speakable, spokenStream, numbersFromSpeech, charsAt, rateFor, upcomingLines, phrases } = m

test('units and symbols are spelled out the way a teacher says them', () => {
  assert.equal(speakable('With these values, the am\'s current settles at 27.3 mA.'), "With these values, the am's current settles at 27.3 milliamps.")
  assert.equal(speakable('A 330 Ω resistor across 9 V'), 'A 330 ohms resistor across 9 volts')
  assert.equal(speakable('1.5 kΩ'), '1.5 kilo-ohms')
  assert.equal(speakable('I = V / R'), 'I equals V over R')
  assert.equal(speakable('range ≈ 45° and 5 m/s²'), 'range is approximately 45 degrees and 5 metres per second squared')
  assert.equal(speakable('area is $\\pi r^2$'), 'area is pi r squared')
})

test('the caption keeps pace with the audio clock and is complete when the clip ends', () => {
  assert.equal(charsAt(100, 0, 5), 1)
  assert.ok(charsAt(100, 2.5, 5) > 50 && charsAt(100, 2.5, 5) < 60)
  assert.equal(charsAt(100, 5, 5), 100)
  assert.equal(charsAt(100, 1, 0), 0, 'unknown duration: wait, do not guess')
})

test('the speed control maps onto a natural playback rate range', () => {
  assert.equal(rateFor(0.75), 0.95)
  assert.ok(rateFor(0.1) >= 0.8 && rateFor(9) <= 1.7)
  assert.ok(rateFor(1.5) > rateFor(1) && rateFor(1) > rateFor(0.75))
})

test('prefetch targets exactly the lines that will be spoken next, including answers to a prediction', () => {
  const sb = { title: 't', beats: [
    { t: 'say', text: 'one' }, { t: 'scene', script: 's', clear: true }, { t: 'say', text: 'two' },
    { t: 'predict', id: 'p', prompt: 'ask', choices: ['a', 'b'], correct: 0, responses: ['ra', 'rb'] }, { t: 'say', text: 'three' },
  ] }
  assert.deepEqual(upcomingLines(sb, 0, 3), ['one', 'two', 'ask', 'ra', 'rb'].slice(0, 3 + 4))
  assert.deepEqual(upcomingLines(sb, 4, 3), ['three'])
})

test('a long sentence is spoken in phrases, losing nothing', () => {
  const line = 'Voltage is the push that drives electric charge around a circuit, and current is how much charge flows each second.'
  const parts = phrases(line)
  assert.ok(parts.length >= 2 && parts.every((p) => p.length <= 60), JSON.stringify(parts))
  assert.equal(parts.join(' '), line)
  assert.deepEqual(phrases('Voltage is like pressure.'), ['Voltage is like pressure.'])
  assert.deepEqual(phrases('x'.repeat(90)), ['x'.repeat(90)], 'nowhere to cut: say it whole')
  assert.deepEqual(phrases(''), [])
})

test('a fraction is read as one', () => {
  assert.equal(speakable('$ a = \\frac{F}{m} $'), 'a equals F over m')
})

test('cancelled lines are skipped: the voice worker reads its messages between lines', () => {
  const src = readFileSync(new URL('./browser-voice.worker.ts', import.meta.url), 'utf8')
  assert.ok(src.indexOf('setTimeout(r)') > 0 && src.indexOf('setTimeout(r)') < src.indexOf('id <= cancelled'))
})

test('an answer in a call is written and said in words, whichever pieces it arrives in', () => {
  const answer = 'The period is $ T = 2\\pi \\sqrt{\\frac{L}{g}} $. Energy is $E = mc^2$, **always**.\n\nThat is all'
  const whole = spokenStream(), bits = spokenStream()
  const a = whole.add(answer) + whole.end()
  const b = [...answer].map((c) => bits.add(c)).join('') + bits.end()
  assert.equal(a, b)
  assert.equal(a.trim(), 'The period is T equals 2 pi square root of L over g. Energy is E equals mc squared, always. That is all')
})

test('numbers heard as words become digits; words that only look like numbers do not', () => {
  const n = numbersFromSpeech
  assert.equal(n('A force of ten newtons acts on a two kilogram block'), 'A force of 10 newtons acts on a 2 kilogram block')
  assert.equal(n('two hundred and twenty volts and forty-five degrees'), '220 volts and 45 degrees')
  assert.equal(n('nine point eight one, three thousand five hundred'), '9.81, 3500')
  assert.equal(n("Which one is Newton's second law?"), "Which one is Newton's second law?")
  assert.equal(n('three and a half'), '3 and a half')
})
