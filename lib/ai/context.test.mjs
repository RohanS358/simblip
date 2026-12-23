// What the model is given to read: the right things, once, and no more than it can hold. Each of these was measured wrong before
// it was fixed, and none of them shows as an error — the answer is just worse, or slower. Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { bundle } from '../../scripts/test/bundle.mjs'

const { runAi, warmPrompt, conversation, composePrompt, compactThread, editPage, briefPage, generateSimScript, makeAct } = await bundle(
  `export { runAi, warmPrompt, conversation, composePrompt } from '@/lib/ai/run'
export { compactThread } from '@/lib/ai/thread'
export { editPage } from '@/lib/ai/edit-page'
export { briefPage } from '@/lib/ai/brief/page-brief'
export { generateSimScript } from '@/lib/ai/generate'
export { makeAct } from '@/lib/ai/tutor/act'
import '@/lib/tools/scene'`, 'context')

const page = { pageDigest: 'Page: “Motion”.\n- Projectile motion of a ball under gravity with a slider for the launch angle.', pageLabel: 'Motion' }
const text = (m) => m.map((t) => t.content).join('\n')
const turn = (i) => ({ prompt: `question ${i} about resistance`, answer: `Working for ${i}. ${'x'.repeat(300)}\n**Answer:** ${i} ohm` })
const sentWith = (n, prompt = 'and that?') => conversation({ prompt, ...compactThread(Array.from({ length: n }, (_, i) => turn(i))) })

test('worked examples are chosen by the request, not by what is on the page', () => {
  const shots = (extra) => warmPrompt({ prompt: 'Build a logic circuit with an AND gate and a probe', intent: 'simulate', shots: 2, ...extra }).slice(1, -1)
  assert.ok(shots({}).length > 0)
  assert.deepEqual(shots(page), shots({}))
  assert.doesNotMatch(text(shots(page)), /projectile/i)
})

test("the page's facts stay with the instructions: beside the request, a small model invented part names", () => {
  const m = warmPrompt({ prompt: 'Simulate a voltage divider with two resistors in a new style', intent: 'simulate', pageSurface: 'x 500 to 1300', ...page })
  assert.match(m[0].content, /x 500 to 1300/)
  assert.doesNotMatch(m.at(-1).content, /x 500 to 1300/)
})

test('a long thread keeps its start still between folds, and nothing said is lost without a note', () => {
  let folds = 0
  for (let n = 1; n < 12; n++) {
    const [a, b] = [sentWith(n), sentWith(n + 1)]
    if (JSON.stringify(b.slice(0, a.length)) !== JSON.stringify(a)) folds++
  }
  assert.ok(folds <= 3, `the thread was read again from the start ${folds} times in 11 turns`)
  assert.match(text(sentWith(8)), /question 0 about resistance → 0 ohm/)
  assert.ok(compactThread(Array.from({ length: 500 }, (_, i) => turn(i))).history.length <= 5)
  assert.ok(compactThread(Array.from({ length: 500 }, () => ({ prompt: 'long '.repeat(400), answer: 'long '.repeat(400) }))).earlier.length <= 2000, 'the request schema refuses more')
})

test('what a tool found is there for the next question', async () => {
  const history = [{ prompt: 'how fast is the ball?', did: 'v = 4.2 m/s' }]
  assert.match(text(conversation({ prompt: 'why?', history })), /4\.2 m\/s/)
  const seen = []
  const act = makeAct({ engine: { chat: async (r) => (seen.push(r.messages), { content: 'ok', toolCalls: [] }) }, ctx: () => ({ pageId: null }), emit() {} })
  await act({ prompt: 'how fast is it now?', ...page, history }, '')
  assert.match(text(seen[0]), /4\.2 m\/s/)
})

test('"what is" in both is not a shared topic; a shared subject still is', () => {
  const history = [{ prompt: 'What is inertia?', answer: 'Resistance to change.' }]
  assert.equal(conversation({ prompt: 'What is a capacitor?', history }).length, 0)
  assert.equal(composePrompt({ prompt: 'What is a capacitor?', ...page, history }).includes('CONVERSATION SO FAR'), false)
  assert.equal(conversation({ prompt: 'What is rotational inertia?', history }).length, 2)
})

test('the scene being added to is sent whole', () => {
  const script = `var b = create("battery", {V: 9});\n${'// part\n'.repeat(120)}var last = create("resistor", {R: 5});`
  assert.ok(composePrompt({ prompt: 'now add a graph to that', history: [{ prompt: 'a circuit', answer: 'Here it is.', script }] }).includes(script))
})

test('a repair is told what was asked for', async () => {
  const seen = []
  await generateSimScript('PAGE…\nvoltage divider', {
    ask: 'voltage divider', example: [], repairs: 1,
    generator: { name: 'x', generate: async (_s, u) => (seen.push(u), seen.length === 1 ? 'var a = create("nonsense-kind");' : 'var b = create("battery", {V: 9});') },
  })
  assert.match(seen[1], /The student asked for: voltage divider/)
})

test('however much there is, the question and the page fit beside the answer', () => {
  const big = { prompt: 'and that? ' + 'p'.repeat(3900), pageDigest: 'd'.repeat(7500), history: Array.from({ length: 5 }, () => ({ prompt: 'q '.repeat(2000), answer: 'a '.repeat(2000) })) }
  assert.ok(text(conversation(big)).length + big.prompt.length < 13_500)
  const small = conversation({ ...big, prompt: 'and that?', pageDigest: undefined })
  assert.equal(small.length, 10, 'nothing is dropped while there is room')
})

test('a scene request fits even with the full language card, a full page and a thread', () => {
  const script = '// part\n'.repeat(280)
  const m = warmPrompt({ prompt: 'now build something unusual about it with folk dancing', intent: 'simulate', shots: 2, pageDigest: 'line of the page\n'.repeat(350), history: [{ prompt: 'folk dancing', script }] })
  assert.ok(text(m).length < 19_500, String(text(m).length))
  assert.match(m.at(-1).content, /the rest of the page is not shown/)
  assert.ok(m.at(-1).content.endsWith('folk dancing'))
})

test('a follow-up is taught by the subject it continues', () => {
  const m = warmPrompt({ prompt: 'now build it with two more', intent: 'simulate', shots: 2, ...page, history: [{ prompt: 'Build a logic circuit with an AND gate and a probe', script: 'var a = create("and-gate");' }] })
  assert.match(text(m.slice(1, -1)), /logic|gate|clock/i)
  assert.doesNotMatch(text(m.slice(1, -1)), /projectile/i)
})

const block = (i, name) => ({ id: `o${i}`, name, geometry: { kind: 'rect' }, metadata: {}, behaviors: [], parameters: { text: { kind: 'string', value: 't'.repeat(150) } }, position: { x: i, y: 0 }, size: { w: 1, h: 1 } })
test('on a crowded page the edit lane still sees what is selected and what was named', () => {
  const objects = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`o${i}`, block(i, i === 75 ? 'Pulley' : 'part')]))
  const e = editPage({ objects, variables: [] }, ['o88'], 'make the pulley bigger')
  assert.ok(e.listing.length < 7100)
  assert.ok(e.listing.startsWith('rect') && e.listing.split('\n')[0].includes('<SELECTED>'))
  assert.match(e.listing, /named "Pulley"/)
  assert.equal(e.refs.pulley, 'o75')
  assert.match(e.listing, /more not listed/)
  for (const ref of Object.keys(e.refs)) if (/^rect\d*$/.test(ref)) assert.match(e.listing, new RegExp(`^${ref}:`, 'm'))
})

test('something huge that is selected does not push the brief past its budget', () => {
  const note = { ...block(1, 'essay'), geometry: { kind: 'note' }, parameters: { text: { kind: 'string', value: 'Energy is conserved here. '.repeat(900) } } }
  const b = briefPage({ title: 'x', kind: 'board', doc: { objects: { o1: note }, variables: [], order: ['o1'] }, selection: ['o1'], question: 'summarise this' })
  assert.ok(b.text.length <= 6100, String(b.text.length))
  assert.match(b.text, /Energy is conserved/)
})
