// Every ready-made simulation is built on a real page and RUN: it must be valid, connected, and something must happen.
// Run: npm run test:ai
import test from 'node:test'
import assert from 'node:assert/strict'
import { bundle } from '../../scripts/test/bundle.mjs'

const { ALL_DEMOS, demoFor, lintSimScript, verifyScene, runTool, useDocStore, readBuffer, stop } = await bundle(
  `export { ALL_DEMOS, demoFor } from '@/lib/ai/demos'
export { lintSimScript } from '@/lib/ai/simscript-lint'
export { verifyScene } from '@/lib/scene/verify-scene'
import '@/lib/tools/scene'
export { runTool } from '@/lib/tools/registry'
export { useDocStore } from '@/lib/store/document'
export { readBuffer } from '@/lib/physics/bus'
export { stop } from '@/lib/physics/world'`,
  'demos'
)
test.after(() => new Promise((r) => setTimeout(r, 300)))

const scripts = [...new Map(ALL_DEMOS.map((d) => [d.script, d])).values()]
for (const [i, d] of scripts.entries())
  test(`${String(d.about).slice(1, 60)}… builds and runs`, async () => {
    const lint = lintSimScript(d.script)
    assert.ok(lint.ok, JSON.stringify(lint.errors))
    const page = `p-demo-${i}`
    useDocStore.getState().loadPage(page)
    const built = await runTool('scene.script', { script: d.script }, { pageId: page })
    assert.ok(built.ok, built.summary)
    const objects = Object.values(useDocStore.getState().pages[page].objects)
    assert.deepEqual(verifyScene(objects).issues.filter((x) => x.level === 'error').map((x) => x.message), [])
    assert.ok(d.look.length < 130 && !/[$#*=]/.test(d.look), 'said aloud: short, no symbols')
    const watched = /graph\.plot\((\w+)\.(\w+)/.exec(d.script)
    if (!watched) return
    await runTool('scene.run', {}, { pageId: page })
    await new Promise((r) => setTimeout(r, 700))
    const o = objects.find((x) => x.name === watched[1] || new RegExp(`var ${watched[1]} = [^\\n]*name: "${x.name}"`).test(d.script))
    const values = (readBuffer(o?.id)?.samples ?? []).map((s) => s.channels[watched[2]])
    stop()
    assert.ok(values.length > 5, `nothing was recorded for ${watched[1]}.${watched[2]}`)
    assert.ok(values.every((v) => Number.isFinite(v)), 'a reading is not a number')
    assert.ok(values.some((v) => Math.abs(v) > 1e-9), 'nothing happens: every reading is zero')
  })
