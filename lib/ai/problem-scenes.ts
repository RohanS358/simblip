// The scene that goes with an engineering problem, by the same topics as the formula sheet (lib/ai/formulas.ts).
//
// The model writes the scene; given a correct one of the SAME topology it gets the wiring right, and without one it answered a
// Wheatstone bridge with a single resistor. So each topic has one here, as a function of the sheet's own names: with its default
// numbers it is the example the model starts from, and with the problem's numbers it is what is shown if the model's fails.
// Where every value is known the scene's meters read the worked answer (problem-scenes.test.mjs checks that). Pure.

import { sheetFor } from '@/lib/ai/formulas'

export type Num = (name: string, fallback: number) => string
interface TopicScene { look: string; make: (n: Num) => string }

const js = (...lines: string[]) => lines.filter(Boolean).join('\n')
const R = (v: string, value: string, name: string) => `var ${v} = create("resistor", { R: ${value}, name: "${name}" });`
const BAT = (v: string, value: string, name = 'Supply') => `var ${v} = create("battery", { V: ${value}, name: "${name}" });`
const AC = (v: string, rms: string, f: string) => `var ${v} = create("ac-source", { V: ${Number((Number(rms) * Math.SQRT2).toPrecision(6))}, f: ${f}, name: "${rms} V rms" });`
const w = (...pairs: string[]) => pairs.map((p) => `connect(${p.replace(' ', ', ')});`).join('\n')
const slide = (label: string, target: string, param: string, value: string) => {
  const v = Number(value), step = 10 ** Math.floor(Math.log10(Math.abs(v) || 1)) / 10
  return `var knob = create("slider", { min: ${Number((v / 5).toPrecision(2))}, max: ${Number((v * 3).toPrecision(2))}, step: ${Number(step.toPrecision(1))}, value: ${v}, label: "${label}", targetParamName: "${param}", targetObjectId: ${target} });`
}
const lab = (engine: string, rest: string) => `var lab = create("steplab", { engine: "${engine}", ${rest} });`
const mech = (wd: number, h: number, domain = 'mechanics') => `var sys = create("system", { x: 0, y: 0, domain: "${domain}", width: ${wd}, height: ${h} });`
/** A plant K/(s(s + a)…) in a unity-feedback loop, as the block simulator writes it. */
const loopOf = (k: string, den: string, time: number) => lab('blocks', `blocks: "r: step(1)\\ne: sum(+-)\\ng: tf(${k} ; ${den})\\ny: scope\\nr -> e -> g -> y\\ng -> e", time: ${time}`)
/** Three identical R–L branches on a three-phase supply. */
const three = (n: Num, delta: boolean) => {
  const VL = Number(n('VL', 400)), X = Number(n('X', 9)), phases = ['a', 'b', 'c']
  return js(`var src = create("three-phase-source", { V: ${Number((VL / Math.sqrt(3)).toPrecision(5))}, f: ${n('f', 50)}, name: "${VL} V line" });`,
    ...phases.map((p) => js(R(`r${p}`, n('R', 12), `R${p}`), `var l${p} = create("inductor", { L: ${Number((X / (2 * Math.PI * Number(n('f', 50)))).toPrecision(5))}, name: "X${p} ${X} ohm" });`)),
    ...phases.map((p, i) => w(`src.${p} r${p}.a`, `r${p}.b l${p}.a`, `l${p}.b src.${delta ? phases[(i + 1) % 3] : 'n'}`)), 'graph.plot(ra.V);', 'graph.plot(rb.V);', 'graph.plot(rc.V);')
}

export const TOPIC_SCENES: Record<string, TopicScene> = {
  'Mesh analysis': { look: 'The middle resistor carries the difference of the two mesh currents, and the graph shows all three.',
    make: (n) => js(BAT('e1', n('V1', 20), 'V1'), R('r1', n('R1', 5), 'R1'), R('rs', n('Rs', 10), 'Rs'), R('r2', n('R2', 3), 'R2'), BAT('e2', n('V2', 10), 'V2'),
      w('e1.positive r1.a', 'r1.b rs.a', 'rs.b e1.negative', 'r1.b r2.a', 'r2.b e2.positive', 'e2.negative e1.negative'), 'graph.plot(r1.I);', 'graph.plot(rs.I);', 'graph.plot(r2.I);') },
  'Nodal analysis': { look: 'Both sources feed the same node, and the voltage across the middle resistor is the node voltage.',
    make: (n) => js(BAT('e1', n('V1', 20), 'V1'), R('r1', n('R1', 5), 'R1'), R('r3', n('R3', 25), 'R3'), R('r2', n('R2', 15), 'R2'), BAT('e2', n('V2', 40), 'V2'),
      w('e1.positive r1.a', 'r1.b r3.a', 'r3.b e1.negative', 'r1.b r2.a', 'r2.b e2.positive', 'e2.negative e1.negative'), slide('R3 (ohm)', 'r3', 'R', n('R3', 25)), 'graph.plot(r3.V);') },
  'Bridge circuit': { look: 'The two lines are the voltages of the two midpoints. Move the slider until they meet, and the bridge is balanced.',
    make: (n) => js(BAT('e', n('V', 12)), R('r1', n('R1', 120), 'R1'), R('r2', n('R2', 240), 'R2'), R('r3', n('R3', 100), 'R3'), R('r4', n('R4', 180), 'R4'), R('rg', n('Rg', 40), 'Galvanometer'),
      w('e.positive r1.a', 'e.positive r3.a', 'r1.b r2.a', 'r3.b r4.a', 'r2.b e.negative', 'r4.b e.negative', 'r1.b rg.a', 'rg.b r3.b'), slide('R4 (ohm)', 'r4', 'R', n('R4', 180)), 'graph.plot(r2.V);', 'graph.plot(r4.V);') },
  'Thevenin and maximum power': { look: 'The load takes the most power when its resistance equals the resistance behind the terminals. Move the slider either way and its power falls.',
    make: (n) => { const [r1, r2, r3] = [n('R1', 6), n('R2', 12), n('R3', 2)].map(Number), rl = Number((r3 + (r1 * r2) / (r1 + r2)).toPrecision(5)); return js(BAT('e', n('V', 36)), R('r1', String(r1), 'R1'), R('r2', String(r2), 'R2'), R('r3', String(r3), 'R3'), R('load', String(rl), 'Load'),
      w('e.positive r1.a', 'r1.b r2.a', 'r2.b e.negative', 'r1.b r3.a', 'r3.b load.a', 'load.b e.negative'), slide('Load (ohm)', 'load', 'R', String(rl)), 'graph.plot(load.P);') } },
  'Series and parallel resistors': { look: 'The two resistors side by side share the current, and the smaller one takes more of it.',
    make: (n) => js(BAT('e', n('V', 24)), R('ra', n('Ra', 5), 'Ra'), R('r1', n('R1', 20), 'R1'), R('r2', n('R2', 30), 'R2'), n('R3', 0) !== '0' ? js(R('r3', n('R3', 0), 'R3'), R('r4', n('R4', 0), 'R4')) : '',
      w('e.positive ra.a', 'ra.b r1.a', 'ra.b r2.a'), n('R3', 0) !== '0' ? w('r1.b r3.a', 'r2.b r3.a', 'r1.b r4.a', 'r3.b e.negative', 'r4.b e.negative') : w('r1.b e.negative', 'r2.b e.negative'), 'graph.plot(r1.I);', 'graph.plot(r2.I);') },
  'Resistors in series': { look: 'The same current flows in every resistor, and the larger one takes the larger share of the voltage.',
    make: (n) => js(BAT('e', n('V', 9)), R('r1', n('R1', 100), 'R1'), R('r2', n('R2', 200), 'R2'), n('R3', 0) !== '0' ? R('r3', n('R3', 0), 'R3') : '', w('e.positive r1.a', 'r1.b r2.a', ...(n('R3', 0) !== '0' ? ['r2.b r3.a', 'r3.b e.negative'] : ['r2.b e.negative'])), slide('R1 (ohm)', 'r1', 'R', n('R1', 100)), 'graph.plot(r1.V);', 'graph.plot(r2.V);') },
  "Ohm's law and power": { look: 'Move the slider to raise the resistance, and watch the current fall.',
    make: (n) => js(BAT('e', n('V', 9)), R('r', n('R', 100), 'R'), w('e.positive r.a', 'r.b e.negative'), slide('R (ohm)', 'r', 'R', n('R', 100)), 'graph.plot(r.I);') },
  'LED series resistor': { look: 'The resistor takes the voltage the L E D does not need, and so sets the current.',
    make: (n) => js(BAT('e', n('V', 5)), R('r', n('R', 330), 'R'), `var led = create("led", { Vf: ${n('Vf', 2)} });`, w('e.positive r.a', 'r.b led.anode', 'led.cathode e.negative'), slide('R (ohm)', 'r', 'R', n('R', 330)), 'graph.plot(led.I);') },
  'RC transient': { look: 'The capacitor charges quickly at first, then more and more slowly as it nears the supply voltage.',
    make: (n) => js(BAT('e', n('V', 9)), R('r', n('R', 4700), 'R'), `var c = create("capacitor", { C: ${n('C', 0.0001)} });`, w('e.positive r.a', 'r.b c.a', 'c.b e.negative'), slide('R (ohm)', 'r', 'R', n('R', 4700)), 'graph.plot(c.V);') },
  'RL transient': { look: 'The coil holds the current back, so it climbs to its final value instead of jumping there.',
    make: (n) => js(BAT('e', n('V', 24)), R('r', n('R', 12), 'R'), `var l = create("inductor", { L: ${n('L', 2)} });`, w('e.positive r.a', 'r.b l.a', 'l.b e.negative'), slide('R (ohm)', 'r', 'R', n('R', 12)), 'graph.plot(l.I);') },
  'Transient of a series RLC circuit': { look: 'The capacitor voltage shows whether the circuit rings or settles. Raise the resistance and the ringing disappears.',
    make: (n) => js(BAT('e', n('V', 12)), R('r', n('R', 40), 'R'), `var l = create("inductor", { L: ${n('L', 1)} });`, `var c = create("capacitor", { C: ${n('C', 0.0002)} });`, w('e.positive r.a', 'r.b l.a', 'l.b c.a', 'c.b e.negative'), slide('R (ohm)', 'r', 'R', n('R', 40)), 'graph.plot(c.V);') },
  'Series ac circuit': { look: 'The graph is the voltage across the resistor, which rises and falls exactly in step with the current.',
    make: (n) => js(AC('src', n('V', 120), n('f', 50)), R('r', n('R', 30), 'R'), `var l = create("inductor", { L: ${n('L', 0.1)} });`, n('C', 0) !== '0' ? `var c = create("capacitor", { C: ${n('C', 0)} });` : '',
      w('src.positive r.a', 'r.b l.a', ...(n('C', 0) !== '0' ? ['l.b c.a', 'c.b src.negative'] : ['l.b src.negative'])), slide('R (ohm)', 'r', 'R', n('R', 30)), 'graph.plot(r.V);') },
  Resonance: { look: 'At the resonant frequency the coil and the capacitor cancel, so the resistor gets the whole supply voltage. Move the frequency away and it drops.',
    make: (n) => { const f0 = 1 / (2 * Math.PI * Math.sqrt(Number(n('L', 0.01)) * Number(n('C', 0.00001)))); return js(AC('src', n('V', 5), String(Number(f0.toPrecision(5)))), R('r', n('R', 20), 'R'), `var l = create("inductor", { L: ${n('L', 0.01)} });`, `var c = create("capacitor", { C: ${n('C', 0.00001)} });`, w('src.positive r.a', 'r.b l.a', 'l.b c.a', 'c.b src.negative'), slide('Frequency (Hz)', 'src', 'f', String(Number(f0.toPrecision(4)))), 'graph.plot(r.V);') } },
  'Star load': { look: 'The three resistor voltages follow the three line currents: equal in size and a third of a cycle apart.', make: (n) => three(n, false) },
  'Delta load': { look: 'Each branch has the full line voltage across it, and the three currents are a third of a cycle apart.', make: (n) => three(n, true) },
  Transformer: { look: 'The secondary voltage is smaller and the secondary current larger, by the same ratio.',
    make: (n) => { const V1 = Number(n('V1', 1100)), V2 = Number(n('V2', 110)), S = Number(n('S', 5000)); return js(AC('src', String(V1), n('f', 50)), `var tr = create("transformer", { n: ${Number((V1 / V2).toPrecision(6))} });`, R('load', String(Number(((V2 * V2) / S).toPrecision(5))), 'Full load'), w('src.positive tr.p1', 'tr.p2 src.negative', 'tr.s1 load.a', 'load.b tr.s2'), 'graph.plot(load.V);') } },
  'DC motor': { look: 'The current is large while the motor starts, and falls as the back voltage builds up with speed.',
    make: (n) => { const V = Number(n('V', 220)), Ra = Number(n('Ra', 0.5)), Ia = Number(n('Ia', 30)), k = (V - Ia * Ra) / ((2 * Math.PI * Number(n('N', 1200))) / 60); return js(BAT('e', String(V)), `var m = create("dc-machine", { Ra: ${Ra}, k: ${Number(k.toPrecision(5))}, J: ${Number(Math.max(0.5, (k * k) / Ra / 20).toPrecision(3))}, load: ${Number((k * Ia).toPrecision(5))}, name: "Motor" });`, w('e.positive m.positive', 'm.negative e.negative'), 'graph.plot(m.I);', 'graph.plot(m.omega);') } },
  'Induction motor, output known': { look: 'The rotor speeds up until it turns a little slower than the field, and that small difference is the slip.',
    make: (n) => js(`var src = create("three-phase-source", { V: 230, f: ${n('f', 50)} });`, `var m = create("induction-motor", { poles: ${n('p', 4)}, f: ${n('f', 50)}, name: "Motor" });`, w('src.a m.a', 'src.b m.b', 'src.c m.c', 'src.n m.n'), 'graph.plot(m.omega);') },
  'Transistor with voltage-divider bias': { look: 'Two resistors hold the base steady, and the voltage across the collector resistor shows the collector current.',
    make: (n) => js(BAT('vcc', n('VCC', 15), 'VCC'), R('r1', n('R1', 56000), 'R1'), R('r2', n('R2', 12000), 'R2'), R('rc', n('RC', 3300), 'RC'), R('re', n('RE', 1200), 'RE'), `var q = create("bjt", { beta: ${n('beta', 150)} });`,
      w('vcc.positive r1.a', 'vcc.positive rc.a', 'r1.b q.base', 'q.base r2.a', 'rc.b q.collector', 'q.emitter re.a', 're.b vcc.negative', 'r2.b vcc.negative'), slide('RC (ohm)', 'rc', 'R', n('RC', 3300)), 'graph.plot(rc.V);', 'graph.plot(re.V);') },
  'Transistor with fixed bias': { look: 'One large resistor sets the base current, and the transistor multiplies it.',
    make: (n) => js(BAT('vcc', n('VCC', 12), 'VCC'), R('rb', n('RB', 330000), 'RB'), R('rc', n('RC', 2200), 'RC'), `var q = create("bjt", { beta: ${n('beta', 100)} });`, w('vcc.positive rb.a', 'vcc.positive rc.a', 'rb.b q.base', 'rc.b q.collector', 'q.emitter vcc.negative'), slide('RB (ohm)', 'rb', 'R', n('RB', 330000)), 'graph.plot(rc.V);') },
  'MOSFET bias': { look: 'The two gate resistors set the gate voltage, and the source resistor steadies the current.',
    make: (n) => js(BAT('vdd', n('VDD', 12), 'VDD'), R('r1', n('R1', 220000), 'R1'), R('r2', n('R2', 100000), 'R2'), R('rd', n('RD', 3300), 'RD'), R('rs', n('RS', 1200), 'RS'), `var q = create("mosfet", { Vt: ${n('Vt', 1.5)} });`, w('vdd.positive r1.a', 'vdd.positive rd.a', 'r1.b q.gate', 'q.gate r2.a', 'rd.b q.drain', 'q.source rs.a', 'rs.b vdd.negative', 'r2.b vdd.negative'), slide('RD (ohm)', 'rd', 'R', n('RD', 3300)), 'graph.plot(rd.V);', 'graph.plot(rs.V);') },
  'Zener regulator': { look: 'The load voltage stays at the zener voltage. Lower the load resistance far enough and regulation is lost.',
    make: (n) => js(BAT('src', n('Vs', 12)), R('rs', n('Rs', 220), 'Rs'), `var z = create("zener", { Vz: ${n('Vz', 5.1)}, name: "Zener" });`, R('load', n('RL', 680), 'Load'), w('src.positive rs.a', 'rs.b z.cathode', 'rs.b load.a', 'z.anode src.negative', 'load.b src.negative'), slide('Load (ohm)', 'load', 'R', n('RL', 680)), 'graph.plot(load.V);', 'graph.plot(z.I);') },
  'Bridge rectifier': { look: 'Both halves of the wave reach the load in the same direction, twice in every cycle.',
    make: (n) => js(AC('src', n('Vrms', 9), n('f', 50)), ...[1, 2, 3, 4].map((i) => `var d${i} = create("diode", { Vf: ${n('VD', 0.7)}, name: "D${i}" });`), R('load', n('RL', 220), 'Load'),
      w('src.positive d1.anode', 'src.negative d2.anode', 'd1.cathode load.a', 'd2.cathode load.a', 'load.b d3.anode', 'load.b d4.anode', 'd3.cathode src.positive', 'd4.cathode src.negative'), 'graph.plot(load.V);') },
  'Inverting amplifier': { look: 'The output is larger than the input and has the opposite sign.',
    make: (n) => js(BAT('vin', n('Vin', 0.5), 'Vin'), R('r1', n('R1', 1000), 'R1'), R('rf', n('Rf', 10000), 'Rf'), 'var op = create("opamp", {});', R('load', '10000', 'Output'), w('vin.positive r1.a', 'r1.b op.inn', 'rf.a op.inn', 'rf.b op.out', 'op.inp vin.negative', 'op.out load.a', 'load.b vin.negative'), slide('Rf (ohm)', 'rf', 'R', n('Rf', 10000)), 'graph.plot(load.V);') },
  'Summing amplifier': { look: 'Each input adds its own current, and all of them flow through the feedback resistor.',
    make: (n) => js(...[1, 2, 3].map((i) => js(BAT(`v${i}`, n(`V${i}`, i * 0.1 + 0.1), `V${i}`), R(`r${i}`, n(`R${i}`, i * 10000), `R${i}`))), R('rf', n('Rf', 47000), 'Rf'), 'var op = create("opamp", {});', R('load', '10000', 'Output'),
      ...[1, 2, 3].map((i) => w(`v${i}.positive r${i}.a`, `r${i}.b op.inn`, ...(i > 1 ? [`v${i}.negative v1.negative`] : []))), w('rf.a op.inn', 'rf.b op.out', 'op.inp v1.negative', 'op.out load.a', 'load.b v1.negative'), 'graph.plot(load.V);') },
  'First-order filter': { look: 'Raise the frequency and the output across the capacitor shrinks.',
    make: (n) => { const C = Number(n('C', 1e-7)), fc = Number(n('fc', 500)); return js(`var src = create("ac-source", { V: ${n('Vin', 5)}, f: ${n('f', 2000)} });`, R('r', String(Number((1 / (2 * Math.PI * fc * C)).toPrecision(5))), 'R'), `var c = create("capacitor", { C: ${C} });`, w('src.positive r.a', 'r.b c.a', 'c.b src.negative'), slide('Frequency (Hz)', 'src', 'f', n('f', 2000)), 'graph.plot(c.V);') } },
  'Damped free vibration': { look: 'Each swing is smaller than the last, because the damper takes energy away.',
    make: (n) => js(mech(460, 620), 'var top = create("hinge", { x: 230, y: 60 });', `var body = create("mass", { x: 206, y: 330, mass: ${n('m', 5)}, name: "Mass" });`, `var spr = create("spring", { length: 200, k: ${n('k', 2000)} });`, `var dmp = create("damper", { damping: ${n('c', 20)} });`, w('spr.a top.centre', 'spr.b body.centre', 'dmp.a top.centre', 'dmp.b body.centre'), slide('Damping (N s/m)', 'dmp', 'damping', n('c', 20)), 'graph.plot(body.y);') },
  'Forced vibration': { look: 'After a moment the mass settles into a steady swing at the frequency of the driving force.',
    make: (n) => js(mech(460, 620), 'var top = create("hinge", { x: 230, y: 60 });', `var body = create("mass", { x: 206, y: 260, mass: ${n('m', 10)}, name: "Mass" });`, `var spr = create("spring", { length: 200, k: ${n('k', 5000)} });`, `var dmp = create("damper", { damping: ${n('c', 60)} });`, w('spr.a top.centre', 'spr.b body.centre', 'dmp.a top.centre', 'dmp.b body.centre'), `addproperty(body, "force", { fx: 0, fy: "${n('F', 50)}*sin(${n('w', 15)}*t)" });`, slide('Stiffness (N/m)', 'spr', 'k', n('k', 5000)), 'graph.plot(body.y);') },
  'Impact and momentum': { look: 'The two bodies move off together, and their speed on the graph is the common velocity, drawn at a small scale.',
    make: (n) => { const u1 = Number(n('u1', 15)), u2 = Number(n('u2', 0)), k = 0.8 / Math.max(Math.abs(u1), Math.abs(u2), 1); const v = (u: number) => Number((u * k).toPrecision(3)); return js(mech(1000, 420), 'var floor = create("ground", { x: 20, y: 340, width: 960 });', `var a = create("block", { x: 180, y: 260, mass: ${n('m1', 1000)}, vx: ${v(u1)}, name: "First, ${u1} m/s" });`, `var b = create("block", { x: 620, y: 260, mass: ${n('m2', 1500)}, vx: ${v(u2)}, name: "Second, ${u2} m/s" });`, 'a.set({ friction: 0, restitution: 0 });', 'b.set({ friction: 0, restitution: 0 });', 'graph.plot(a.vx);', 'graph.plot(b.vx);') } },
  Pendulum: { look: 'The bob is fastest at the bottom, where the cord also pulls hardest.',
    make: (n) => { const L = Number(n('L', 0.4)), th = Number(n('th', 0.6)), k = Math.min(1, 0.36 / L), len = L * k * 1000; return js(mech(Math.round(2 * len + 160), Math.round(len + 180)), k < 1 ? `sys.setvar("g", ${Number((9.81 * k).toPrecision(4))});` : '', `var pivot = create("hinge", { x: ${Math.round(len + 80)}, y: 60 });`, `var bob = create("mass", { x: ${Math.round(len + 56 + len * Math.sin(th))}, y: ${Math.round(36 + len * Math.cos(th))}, mass: ${n('m', 1)}, name: "Bob" });`, `var cord = create("rod", { length: ${Math.round(len)}, name: "${L} m cord" });`, w('cord.a pivot.centre', 'cord.b bob.centre'), 'graph.plot(bob.swing);', 'graph.plot(bob.speed);') } },
  'Spring launch and friction': { look: 'On the rough floor the block loses the same speed every moment, so its speed falls in a straight line.',
    make: (n) => { const v = Math.sqrt((Number(n('k', 300)) * Number(n('x', 0.15)) ** 2) / Number(n('m', 1.5))), s = (v * v) / (2 * 9.81 * Number(n('mu', 0.3))), k = Math.min(1, 0.7 / s); return js(mech(1000, 420), `sys.setvar("g", ${Number((9.81 * k).toPrecision(4))});`, 'var floor = create("ground", { x: 20, y: 340, width: 960 });', `floor.set({ friction: ${n('mu', 0.3)} });`, `var body = create("block", { x: 60, y: 260, mass: ${n('m', 1.5)}, vx: ${Number((v * k).toPrecision(4))}, name: "Block" });`, `body.set({ friction: ${n('mu', 0.3)} });`, 'graph.plot(body.vx);') } },
  'Charge in a magnetic field': { look: 'The magnetic force always points sideways, so the path closes into a circle. The scale is changed so that you can see it.',
    make: (n) => js(mech(620, 460), 'sys.setvar("g", 0);', `var field = create("bfield", { x: 60, y: 40, width: 500, height: 380, Bz: ${n('B', 1)}, name: "${n('B', 1)} T" });`, 'var particle = create("charge", { x: 200, y: 200, q: 1, vx: 0.5, showTrail: 1 });', 'graph.plot(particle.vx);', 'graph.plot(particle.vy);') },
  'Parallel-plate capacitor': { look: 'Raise the permittivity with the slider and the field between the plates gets weaker.',
    make: (n) => js(`var slab = create("dielectric", { x: 200, y: 180, width: 360, height: 200, epsr: ${n('er', 3)}, sigma: ${Number(((8.854e-12 * Number(n('er', 3)) * Number(n('V', 200))) / Number(n('d', 0.004))).toPrecision(4))} });`, `var er = create("slider", { x: 200, y: 420, min: 1, max: 12, value: ${n('er', 3)}, label: "Relative permittivity", targetParamName: "epsr", targetObjectId: slab });`, 'graph.plot(slab.E);') },
  'Refraction through a slab': { look: 'The ray bends towards the normal as it enters the glass, and leaves parallel to the way it came in.',
    make: (n) => js(mech(760, 600, 'optics'), `var src = create("light-source", { x: 60, y: 90, rotation: ${Math.round((Number(n('th1', 0.5)) * 180) / Math.PI)} });`, `var glass = create("glass-block", { x: 300, y: 60, width: 180, height: 500, n: ${n('n2', 1.5)} });`) },
  'Thin lens': { look: 'The lens bends the light so that it meets on the far side, where the image forms.',
    make: (n) => { const f = Number(n('f', 0.1)), u = Number(n('u', 0.3)), v = Math.max(0.05, (u * f) / Math.max(u - f, 0.01)), k = Math.min(1000, 700 / (u + v)), at = (m: number) => Math.round(80 + m * k); return js(mech(at(u + v) + 100, 400, 'optics'), 'var src = create("light-source", { x: 80, y: 200 });', `var lens = create("thin-lens", { x: ${at(u)}, y: 140, f: ${Math.round(f * k)}, name: "f = ${Number((f * 100).toPrecision(3))} cm" });`, `var scr = create("optical-screen", { x: ${at(u + v)}, y: 120 });`) } },
  'Double slit': { look: 'The light spreads out from the slits, and the bright and dark bands form on the screen.',
    make: () => js(mech(760, 420, 'optics'), 'var src = create("light-source", { x: 60, y: 200 });', 'var gap = create("slit", { x: 320, y: 120 });', 'var scr = create("optical-screen", { x: 660, y: 110 });') },
  'Second-order response': { look: 'The output shoots past its target, swings back, and settles. The height of the first peak is the overshoot.',
    make: (n) => loopOf(n('K', 9), `1 ${n('a', 2)} 0`, Number(Math.min(60, Math.max(1, 12 / Number(n('a', 2)))).toPrecision(2))) },
  'Stability by Routh-Hurwitz': { look: 'With this gain the output swings around its target. Raise the gain to the limit and the swing never dies away.',
    make: (n) => { const a = Number(n('a', 1)), b = Number(n('b', 4)); return loopOf(n('K', 8), `1 ${a + b} ${a * b} 0`, 12) } },
  'Present worth': { look: 'Money out points down and money in points up, and the card works out what it is all worth today.',
    make: (n) => `var cf = create("cashflow", { spec: { description: "Investment", marr: ${Number((Number(n('i', 0.12)) * 100).toPrecision(4))}, discrete: [{ t: 0, amount: -${n('P', 200000)} }], annuities: [{ start: 0, periods: ${n('n', 5)}, every: 1, amount: ${n('A', 60000)} }], salvage: ${n('S', 20000)} } });` },
  'Monthly loan instalments': { look: 'The loan comes in at the start, and equal instalments go out every month.',
    make: (n) => { const P0 = Number(n('P', 500000)), i = Number(n('rate', 0.12)) / 12, k = Number(n('n', 36)); return `var cf = create("cashflow", { spec: { description: "${k} monthly instalments", marr: ${Number((i * 1200).toPrecision(4))}, discrete: [{ t: 0, amount: ${P0} }], annuities: [{ start: 0, periods: ${k}, every: 0.083333, amount: ${-Math.round((P0 * i) / (1 - (1 + i) ** -k))} }] } });` } },
  'Equal yearly payments': { look: 'The loan comes in at the start, and equal payments go out every year.',
    make: (n) => { const P0 = Number(n('P', 100000)), i = Number(n('i', 0.1)), k = Number(n('n', 4)); return `var cf = create("cashflow", { spec: { description: "${k} yearly payments", marr: ${Number((i * 100).toPrecision(4))}, discrete: [{ t: 0, amount: ${P0} }], annuities: [{ start: 0, periods: ${k}, every: 1, amount: ${-Math.round((P0 * i) / (1 - (1 + i) ** -k))} }] } });` } },
}
TOPIC_SCENES['Induction motor, input known'] = TOPIC_SCENES['Induction motor, output known']

export interface ProblemScene { topic: string; look: string; example: string; filled: string | null }

/** The scene for a problem: an example of its topic, and the same scene with the problem's own values when all of them are known. */
export function problemScene(question: string, values?: Map<string, { value: number }>): ProblemScene | null {
  const all = sheetFor(question).map((s) => s.topic).filter((t) => TOPIC_SCENES[t]).map((t) => sceneOf(t, values))
  // The topic whose values are known; else the one the problem fits best.
  return all.find((s) => s.filled) ?? all[0] ?? null
}
function sceneOf(topic: string, known?: Map<string, { value: number }>): ProblemScene {
  // "10 ohm carrying 2 A": the supply it needs follows.
  const [i, r] = [known?.get('I')?.value, known?.get('R')?.value]
  const values = topic === "Ohm's law and power" && known && !known.has('V') && i && r ? new Map([...known, ['V', { value: i * r }]]) : known
  const { look, make } = TOPIC_SCENES[topic]
  const show = (v: number) => String(Number(v.toPrecision(7)))
  let missing = 0, used = 0, named = 0
  const own: Num = (name, d) => { named++; const v = values?.get(name)?.value; if (v !== undefined) used++; else if (d !== 0 && !OPTIONAL.has(name)) missing++; return show(v ?? d) }
  const filled = make(own)
  return { topic, look, example: make((_n, d) => show(d)), filled: (used || !named) && !missing ? filled : null }
}
/** Values a problem may leave out, with the usual number standing in. */
const OPTIONAL = new Set(['f', 'VBE', 'beta', 'VD', 'S', 'N', 'n2', 'K'])

type Part = { kind: string; numbers: Map<string, number> }
const LOOKS_ONLY = /^(?:x|y|width|height|rotation|min|max|step|value|radius|opacity|strokeWidth)$/
const partsOf = (script: string): Part[] =>
  [...script.matchAll(/create\(\s*"([\w-]+)"\s*(?:,\s*(\{[\s\S]*?\})\s*)?\)\s*;/g)].filter((m) => !/^(?:system|slider|text|note)$/.test(m[1])).map((m) => ({
    kind: m[1], numbers: new Map([...(m[2] ?? '').matchAll(/\b(\w+)\s*:\s*(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)\b/gi)].filter((p) => !LOOKS_ONLY.test(p[1])).map((p) => [p[1], Number(p[2])])),
  }))

/** Where a scene departs from the correct one: a part of another kind, or a setting that is not the problem's. */
export function departs(script: string, right: string): string[] {
  const out: string[] = [], mine = partsOf(script)
  for (const want of partsOf(right)) {
    const off = (p: Part) => [...want.numbers].filter(([k, v]) => { const got = p.numbers.get(k); return got === undefined ? v !== 0 : Math.abs(got - v) > 0.02 * Math.abs(v) + 1e-12 })
    const same = mine.filter((p) => p.kind === want.kind).sort((a, b) => off(a).length - off(b).length)
    if (!same.length) { out.push(`There is no "${want.kind}" in it: this problem needs one.`); continue }
    mine.splice(mine.indexOf(same[0]), 1)
    const wrong = off(same[0])
    if (wrong.length) out.push(`The "${want.kind}" must have ${wrong.map(([k, v]) => `${k}: ${v}`).join(', ')}.`)
  }
  // What is there twice is as wrong as what is missing: a cash flow with every payment entered two ways is worth double.
  if (mine.length) out.push(`Leave out the extra ${[...new Set(mine.map((p) => `"${p.kind}"`))].join(' and ')}: it is not part of this problem.`)
  const amounts = (t: string) => (t.match(/amount:\s*-?[\d.]+/g) ?? []).map((x) => x.replace(/\s/g, '')).sort().join()
  if (/"cashflow"/.test(right) && amounts(script) !== amounts(right)) out.push(`Enter each payment once, exactly so: ${/spec: \{.*\}/.exec(right)?.[0]}`)
  const g = /setvar\("g",\s*([\d.]+)\)/.exec(right)?.[1], got = /setvar\("g",\s*([\d.]+)\)/.exec(script)?.[1]
  if (g !== undefined && Math.abs(Number(got ?? 9.81) - Number(g)) > 0.02 * Number(g) + 1e-9) out.push(`Set gravity in the box with sys.setvar("g", ${g}); so that it is drawn to scale.`)
  // Lists inside a string (a block diagram, a set of processes) are data, not style.
  for (const m of right.matchAll(/\b(?:blocks|procs|refs|minterms|address): "([^"]+)"/g)) if (!script.includes(m[1])) out.push(`The step lab must have exactly this: "${m[1]}".`)
  return out.slice(0, 5)
}
