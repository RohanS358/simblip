// Simulations sit inside their box, hang from pivots, and stay in view while they play. Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { bundle } from '../../scripts/test/bundle.mjs'
const { ALL_DEMOS, hangFromHinge, paceScene, playScene, runTool, useDocStore, readBuffer, stop, useRuntimeStore } = await bundle(
  `export { ALL_DEMOS } from '@/lib/ai/demos'
export { hangFromHinge } from '@/lib/scene/fit-box'
export { paceScene, playScene } from '@/lib/scene/pace'
import '@/lib/tools/scene'
export { runTool } from '@/lib/tools/registry'
export { useDocStore } from '@/lib/store/document'
export { readBuffer } from '@/lib/physics/bus'
export { stop, useRuntimeStore } from '@/lib/physics/world'`, 'fit-box')
test.after(() => new Promise((r) => setTimeout(r, 300)))
let n = 0
const build = async (script) => {
  const page = `p-fit-${++n}`
  useDocStore.getState().loadPage(page)
  const r = await runTool('scene.script', { script }, { pageId: page })
  assert.ok(r.ok, r.summary)
  const all = () => Object.values(useDocStore.getState().pages[page].objects)
  return { page, all, ids: all().map((o) => o.id), box: () => all().find((o) => o.metadata.render === 'system') }
}
const outside = (o, b) => o.position.x < b.position.x || o.position.y < b.position.y || o.position.x + o.size.w > b.position.x + b.size.w || o.position.y + o.size.h > b.position.y + b.size.h
const PART = (o) => o.behaviors.some((x) => ['rigidBody', 'staticBody', 'hinge', 'spring', 'rope', 'rod', 'damper'].includes(x.type))

// The very scene a student was shown: a ball "hung" from a floor.
const HUNG_FROM_A_FLOOR = 'var sys = create("system", { x: 0, y: 0, domain: "mechanics", width: 560, height: 360 });\nvar top = create("ground", { x: 280, y: 100 });\nvar bob = create("mass", { x: 240, y: 200, mass: 1 });\nvar spr = create("spring", { length: 160, k: 200 });\nconnect(spr.a, top.centre);\nconnect(spr.b, bob.centre);\ngraph.plot(bob.speed);'

test('what is hung from a floor hangs from a pivot instead; a floor that is stood on stays a floor', async () => {
  const fixed = hangFromHinge(HUNG_FROM_A_FLOOR)
  assert.match(fixed, /var top = create\("hinge", \{ x: 280, y: 100 \}\)/)
  const { all, box } = await build(fixed)
  for (const o of all().filter(PART)) assert.ok(!outside(o, box()), `${o.name} sticks out of the box`)
  const floor = 'var f = create("ground", { x: 0, y: 300 });\nvar b = create("block", { x: 40, y: 220 });'
  assert.equal(hangFromHinge(floor), floor)
})
test('a box guessed too small grows round its parts', async () => {
  const { all, box } = await build('var sys = create("system", { x: 0, y: 0, domain: "mechanics", width: 200, height: 150 });\nvar floor = create("ground", { x: 20, y: 500, width: 700 });\nvar ball = create("mass", { x: 600, y: 60, mass: 2 });')
  for (const o of all().filter(PART)) assert.ok(!outside(o, box()), `${o.name} sticks out`)
})
test('a soft spring is given room for its whole bounce, and the graph moves out of the way', async () => {
  const s = await build(HUNG_FROM_A_FLOOR.replace('"ground"', '"hinge"').replace('k: 200', 'k: 25'))
  await paceScene(s.page, s.ids)
  const b = s.box(), g = s.all().find((o) => o.geometry.kind === 'graph')
  assert.ok(b.size.h > 700, `the ball drops most of a metre: box ${b.size.h}`)
  assert.ok(g.position.x >= b.position.x + b.size.w || g.position.y >= b.position.y + b.size.h, 'graph is clear of the box')
})

const seen = new Set()
for (const d of ALL_DEMOS) {
  if (!/domain: "mechanics"/.test(d.script) || seen.has(d.script)) continue
  seen.add(d.script)
  test(`${String(d.about).slice(5, 50)}… stays in its box while it is shown`, async () => {
    const s = await build(d.script)
    const pace = await paceScene(s.page, s.ids)
    playScene(s.page, s.ids, pace)
    await new Promise((r) => setTimeout(r, Math.min(4600, (pace.stopAfterMs ?? 1500) + 200)))
    const b = s.box()
    for (const o of s.all().filter((x) => x.behaviors.some((q) => q.type === 'rigidBody'))) {
      const run = readBuffer(o.id)?.samples ?? []
      const cx = o.position.x + o.size.w / 2, cy = o.position.y + o.size.h / 2
      const bad = run.find((q) => { const x = cx + (q.channels.x - run[0].channels.x) * 10, y = cy - (q.channels.y - run[0].channels.y) * 10; return x < b.position.x - 40 || x > b.position.x + b.size.w + 60 || y < b.position.y - 40 || y > b.position.y + b.size.h + 60 })
      assert.ok(!bad, `${o.name} leaves at ${bad?.t.toFixed(2)} s`)
    }
    if (pace.stopAfterMs && pace.stopAfterMs < 4400) assert.equal(useRuntimeStore.getState().mode, 'paused', 'held at its last moment')
    stop()
  })
}
