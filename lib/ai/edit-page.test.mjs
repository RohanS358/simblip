// The page as the edit lane reads it, and a small model's reply made exact. Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { bundle } from '../../scripts/test/bundle.mjs'
const { editPage, normalisePlan, verifyPlan, applyPlan, runTool, useDocStore } = await bundle(
  `export { editPage, normalisePlan } from '@/lib/ai/edit-page'
export { verifyPlan } from '@/lib/ai/edit-ops'
export { applyPlan } from '@/lib/ai/apply-ops'
import '@/lib/tools/scene'
export { runTool } from '@/lib/tools/registry'
export { useDocStore } from '@/lib/store/document'`, 'edit-page')
const P = 'p-edit'
useDocStore.getState().loadPage(P)
await runTool('scene.script', { script: 'var h = create("hinge", {x: 300, y: 80});\nvar m = create("mass", {x: 300, y: 320, mass: 2});\nvar s = create("spring", {length: 220, k: 30});\nconnect(s.a, h.centre);\nconnect(s.b, m.centre);\nvar n = create("note", {text: "hi", x: 900, y: 0});' }, { pageId: P })
const doc = () => useDocStore.getState().pages[P]
const change = (raw) => { const plan = normalisePlan(raw, editPage(doc()).refs); const v = verifyPlan(plan, doc()); assert.ok(v.ok, v.errors.join()); assert.ok(applyPlan(P, v.plan).ok) }

test('the listing shows the settings a person asks to change, under names that can be copied', () => {
  const { listing } = editPage(doc())
  assert.match(listing, /^spring: .*k=30/m)
  assert.match(listing, /^mass: .*mass=2/m)
  for (const id of Object.keys(doc().objects)) assert.ok(!listing.includes(id), 'no raw ids')
})
test("a spring's stiffness and a mass's mass can be changed, by either name", () => {
  change({ ops: [{ op: 'setParam', id: 's', name: 'k', value: 50 }, { op: 'setParam', id: 'mass', name: 'mass', value: '4' }], summary: 'x' })
  const values = Object.values(doc().objects).flatMap((o) => o.behaviors.flatMap((b) => Object.values(b.params).map((p) => p.value)))
  assert.deepEqual(values.sort(), [4, 50])
})
test('colour works on shapes, lines and notes', () => {
  change([{ op: 'update', id: 'mass', color: 'red' }, { op: 'setParam', id: 'spring', name: 'color', value: 'blue' }, { op: 'update', id: 'note', color: 'green' }])
  const by = Object.fromEntries(Object.values(doc().objects).map((o) => [o.name, o.metadata]))
  assert.equal(by.m.fillColor, 'red')
  assert.equal(by.s.strokeColor, 'blue')
  assert.equal(by.n.color, 'mint')
})
test('delete is remove, and something that is not there is still refused', () => {
  assert.equal(verifyPlan(normalisePlan({ ops: [{ op: 'delete', id: 'pulley' }] }, editPage(doc()).refs), doc()).ok, false)
  change({ op: 'delete', id: 'note' })
  assert.ok(!Object.values(doc().objects).some((o) => o.name === 'n'))
})
test.after(() => new Promise((r) => setTimeout(r, 300)))
