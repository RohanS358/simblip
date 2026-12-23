// The hundred of calls.data.mjs, without the model: is each understood, and is the RIGHT simulation chosen to show it?
// The answers themselves: scripts/ai-calls.mjs. Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { CALLS, TYPED } from './calls.data.mjs'
import { bundle } from '../../scripts/test/bundle.mjs'
import { runSituation } from '../../scripts/test/situation.mjs'
test.after(() => new Promise((r) => setTimeout(r, 400)))

const chat = async (r) => ({ content: r.tools ? '' : /ONE JSON/.test(r.messages[0].content) ? '{"ops":[{"op":"setParam","id":"spring","name":"k","value":"50"}],"summary":"Set the spring constant to 50."}' : 'Force makes a mass accelerate.', toolCalls: r.tools ? [{ id: 'c', name: r.tools[0].function.name, arguments: '{"id":"mass"}' }] : [] })
test('a hundred', () => assert.equal(CALLS.length + TYPED.length, 100))
for (const [i, s] of [...CALLS.map((c) => ({ ...c, voice: true })), ...TYPED].entries())
  test(`${i + 1}. ${s.voice ? 'call' : 'typed'}: ${s.say}`, async () => {
    const needsPage = s.changes || s.tool || s.gone
    const r = await runSituation({ ...s, page: needsPage ? 'spring' : null, after: s.then && !needsPage ? 'answer' : undefined }, chat)
    assert.equal(r.done.length, 1)
    const script = r.data.script ?? r.events.find((e) => e.event === 'scene')?.data.script ?? ''
    if (s.shows === false) assert.equal(script, '', 'nothing to show for this')
    // The stand-in cannot write a scene, so what arrives here is the safety net: a working one of the right topic.
    else if (s.shows) assert.match(script, s.shows)
    if (s.voice && s.shows) assert.ok(r.events.some((e) => e.event === 'scene' && e.data.look), 'a call says what to watch')
    if (s.changes || s.gone) assert.equal(r.lane, 'edit')
    if (s.tool) assert.ok(r.tools.some((t) => t.name === s.tool), r.lane)
  })

test("the student's own simulation is used when it holds up: with their numbers", async () => {
  const own = '// Watch: The current is three amps, and it falls as you raise the resistance.\nvar b = create("battery", { V: 12 });\nvar r = create("resistor", { R: 4 });\nconnect(b.positive, r.a);\nconnect(r.b, b.negative);\ngraph.plot(r.I);'
  const r = await runSituation({ say: 'What is the current through a four ohm resistor on a twelve volt battery?', voice: true, page: null }, async (q) => ({ content: /Show this with a simulation/.test(q.messages.at(-1).content) ? own : 'The current is 3 amps.', toolCalls: [] }))
  const scene = r.events.find((e) => e.event === 'scene').data
  assert.match(scene.script, /V: 12[\s\S]*R: 4/)
  assert.match(scene.look, /resistance/, 'made of the same parts, so what is known to be true of the checked one is said, not what the model claims')
  assert.ok(r.events.findIndex((e) => e.event === 'done') < r.events.findIndex((e) => e.event === 'scene'), 'the answer does not wait for it')
})

const { sceneFaults, endOfAction } = await bundle("export { sceneFaults } from '@/lib/ai/demos'\nexport { endOfAction } from '@/lib/scene/pace'", 'faults')
test('a circuit with no supply, an invented connection and a bare note are all sent back', () => {
  assert.match(sceneFaults('var a = create("resistor", {R: 6});\nvar b = create("resistor", {R: 3});\nconnect(a.a, b.a);')[0], /supply/)
  assert.match(sceneFaults('var s = create("battery", {V: 9});\nvar a = create("resistor", {R: 6});\nconnect(s.positive, a.a, "parallel");').join(), /not a type/)
  assert.match(sceneFaults('var n = create("note", {text: "x"});')[0], /only notes/)
})
test('the action ends when something leaves the box, or when all is at rest; a swing goes on', () => {
  const room = [{ left: 50, right: 800, up: 300, down: 100 }]
  const at = (f, v) => [Array.from({ length: 121 }, (_, i) => ({ t: i / 100, dx: f(i / 100), dy: 0, speed: v(i / 100) }))]
  assert.ok(Math.abs(endOfAction(at((t) => 250 * t * t, (t) => 500 * t), room) - 0.57) < 0.03, '5 m/s² crosses the box in just over half a second')
  assert.ok(endOfAction(at((t) => Math.min(t, 0.25) * 100, (t) => (t < 0.25 ? 200 * t : 0)), room) < 0.3)
  assert.equal(endOfAction(at((t) => 5 * Math.sin(6 * t), (t) => 30 * Math.abs(Math.cos(6 * t))), room), null)
})
