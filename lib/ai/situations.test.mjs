// What students actually type (situations.data.mjs), through the real assistant with a stand-in for the model: is each one
// understood as what it is? The replies themselves are checked with the real model by scripts/ai-situations.mjs.
// Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { SITUATIONS } from './situations.data.mjs'
import { didIt, runSituation, wants } from '../../scripts/test/situation.mjs'

// The suite is run with --test-force-exit, which can cut off the last results — once hiding a failure. Let them be written.
test.after(() => new Promise((r) => setTimeout(r, 400)))

/** Enough of a model to finish any lane: calls the tool it is told to, writes a valid scene, plan or answer. */
const standIn = (s) => {
  let called = false
  return async (req) => {
    const tool = wants(s).find((w) => w.includes('.'))
    if (req.tools && !called) {
      called = true
      const name = req.tools.some((t) => t.function.name === tool) ? tool : req.tools[0].function.name
      return { content: '', toolCalls: [{ id: 'c1', name, arguments: JSON.stringify(s.args ?? {}) }], tokensPerSec: null }
    }
    return { content: 'The result follows from $F = ma$.', toolCalls: [], tokensPerSec: null }
  }
}

for (const s of SITUATIONS)
  test(`${s.voice ? 'in a call: ' : ''}"${s.say.length > 70 ? s.say.slice(0, 67) + '…' : s.say}"${s.after ? ` (after ${s.after === 'answer' ? 'an answer' : 'a simulation'})` : ''} → ${wants(s).join(' or ')}`, async () => {
    const r = await runSituation(s, standIn(s))
    assert.ok(didIt(s, r), `went to ${r.lane}${r.tools.length ? ` (${r.tools.map((t) => t.name).join(', ')})` : ''}`)
    assert.equal(r.done.length, 1, 'exactly one reply')
    assert.ok(r.reply.trim() || r.tools.length || r.data.script, 'never an empty reply')
  })

test('there are as many situations as we say there are, each asked once', () => {
  assert.equal(new Set(SITUATIONS.map((s) => [s.say, s.after, s.page, s.voice, s.select].join('|'))).size, SITUATIONS.length)
})

test('there are 100', () => assert.ok(SITUATIONS.length >= 100, String(SITUATIONS.length)))

// When the MODEL goes wrong, the student still gets one plain message they can act on.
const broken = {
  'the model is offline': async () => { throw new Error('fetch failed') },
  'the model says nothing': async () => ({ content: '', toolCalls: [] }),
  'the model only thinks': async () => ({ content: '<think>let me see', toolCalls: [] }),
  'the model writes nonsense instead of a scene, a plan or a tool call': async () => ({ content: 'banana banana', toolCalls: [{ id: 'x', name: 'no.such', arguments: '{oops' }] }),
}
for (const [what, chat] of Object.entries(broken))
  for (const say of ["What is Ohm's law?", 'simulate a mass bouncing on two springs', 'delete the graph', 'how fast is the mass moving?'])
    test(`${what}: "${say}" still ends in one message`, async () => {
      const r = await runSituation({ say }, chat)
      assert.equal(r.done.length, 1)
      assert.ok(r.reply.trim().length > 10, `an empty reply: ${JSON.stringify(r.data)}`)
      assert.ok(!/undefined|\[object|JSON|at position/.test(r.reply), r.reply)
    })
