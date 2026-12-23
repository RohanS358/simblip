'use client'

// Try a circuit scene out of sight: build it on a page nobody sees, let its own solver run, and read every meter. The page the
// student is on, and anything running there, is not touched: the solver is stepped here directly, not through Play.

import { useDocStore } from '@/lib/store/document'
import { executeSimScript } from '@/lib/scene/simscript'
import { verifyScene } from '@/lib/scene/verify-scene'
import { buildCircuit, circuitPace, stepCircuit } from '@/lib/circuit/engine'

export interface Trial {
  /** What is structurally wrong, in words. */
  faults: string[]
  /** Voltages, currents and powers the parts settled at or swung to (last, largest and rms). Empty when it is not a circuit. */
  readings: number[]
}

let n = 0
/** Simulated seconds are enough for a supply cycle; a slow charge need not finish to be seen to work. */
const STEPS = 120

export function tryScene(script: string): Trial {
  const page = `trial-${Date.now().toString(36)}-${n++}`, store = useDocStore.getState()
  store.loadPage(page)
  try {
    executeSimScript(page, script, { x: 0, y: 0 }, { bounds: { left: 0, top: 0, right: 1200, bottom: 800 }, fixedFrame: false })
    const objects = useDocStore.getState().pages[page]?.objects ?? {}, list = Object.values(objects)
    const faults = verifyScene(list).issues.filter((i) => i.level === 'error').map((i) => i.message)
    const circuit = buildCircuit(list)
    const readings: number[] = []
    if (circuit) {
      const ac = circuit.comps.some((c) => c.symbol === 'ac-source' || c.symbol === 'three-phase-source')
      const seen = new Map<string, number[]>()
      const dt = circuitPace(circuit, objects) / 120
      for (let i = 0; i < STEPS * 5; i++) {
        stepCircuit(circuit, dt, i * dt, objects)
        // On ac the first cycles are the circuit starting up: read it once it has settled. After a dc switch-on the start IS the event.
        if (ac && i < STEPS * 4) continue
        for (const [id, r] of circuit.frame.readings) for (const ch of ['V', 'I', 'P'] as const) { const v = r.channels?.[ch]; if (v !== undefined) (seen.get(`${id}.${ch}`) ?? seen.set(`${id}.${ch}`, []).get(`${id}.${ch}`)!).push(v) }
      }
      const amps: number[] = []
      for (const [key, vs] of seen) {
        if (vs.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e9)) { faults.push('The circuit is unstable: a reading runs away. Check the values.'); break }
        const peak = Math.max(...vs.map(Math.abs)), rms = Math.sqrt(vs.reduce((a, v) => a + v * v, 0) / vs.length)
        readings.push(Math.abs(vs.at(-1)!), peak, rms)
        if (key.endsWith('.I')) amps.push(peak)
      }
      if (amps.length && Math.max(...amps) < 1e-12) faults.push('No current flows anywhere: the loop is not closed. Connect the last part back to the negative side of the supply.')
    }
    return { faults, readings: readings.filter((v) => v > 1e-12) }
  } catch (e) {
    return { faults: [`It does not run: ${e instanceof Error ? e.message : String(e)}`.slice(0, 160)], readings: [] }
  } finally {
    useDocStore.getState().forgetPage(page)
  }
}
