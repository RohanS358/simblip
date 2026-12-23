// Working simulations by topic: what the AI builds FROM, and what is shown if it fails.
//
// The simulation a student sees is written by the model, from their own question and numbers. Given the nearest working scene to
// start from, the on-device model gets it right in a few seconds; without one it invents parts that do not exist. So this file
// finds that scene: the exact recipe for the numbers when there is one (recipeFor), else the one for the topic. The same scene
// is the safety net when the model's own fails its checks or takes too long. `look` is one sentence on what to watch.
// Every scene here is built and RUN by demos.test.mjs. Pure: text in, SimScript or null out.

import { SCENARIOS } from '@/lib/ai/simscript-corpus'
import { recipeFor } from '@/lib/ai/question-diagram'

export interface Demo { script: string; look: string }
interface Entry { about: RegExp; script: string; look: string }

/** A scene the app's own examples already have, by how its request starts. */
const example = (start: string): string => {
  const hit = SCENARIOS.find((s) => s.prompt.startsWith(start))
  if (!hit) throw new Error(`demos: no example starts with "${start}"`)
  return hit.script
}
const mech = (w: number, h: number) => `var sys = create("system", { x: 0, y: 0, domain: "mechanics", width: ${w}, height: ${h} });`
const slider = (label: string, target: string, param: string, min: number, max: number, step: number, value: number, y: number) =>
  `var control = create("slider", { x: 60, y: ${y}, min: ${min}, max: ${max}, step: ${step}, value: ${value}, label: "${label}", targetParamName: "${param}", targetObjectId: ${target} });`
/** A closed loop: supply, then parts in series, each a [name, kind, props]. */
const loop = (supply: string, parts: [string, string, string][], after = '') =>
  [`var src = create(${supply});`, ...parts.map(([n, k, p]) => `var ${n} = create("${k}", ${p});`),
    `connect(src.positive, ${parts[0][0]}.${pins(parts[0][1])[0]});`,
    ...parts.slice(1).map(([n, k], i) => `connect(${parts[i][0]}.${pins(parts[i][1])[1]}, ${n}.${pins(k)[0]});`),
    `connect(${parts.at(-1)![0]}.${pins(parts.at(-1)![1])[1]}, src.negative);`, after].filter(Boolean).join('\n')
const pins = (kind: string): [string, string] => (kind === 'diode' || kind === 'led' || kind === 'zener' ? ['anode', 'cathode'] : /motor|machine/.test(kind) ? ['positive', 'negative'] : ['a', 'b'])
const gate = (kind: string, one = false) =>
  one
    ? `var a = create("input", { x: 60, y: 120, value: 1 });\nvar g = create("${kind}", { x: 240, y: 110 });\nvar out = create("output", { x: 440, y: 120 });\nconnect(a.terminal, g.in);\nconnect(g.out, out.terminal);`
    : `var a = create("input", { x: 60, y: 80, value: 1 });\nvar b = create("input", { x: 60, y: 200, value: 0 });\nvar g = create("${kind}", { x: 240, y: 130 });\nvar out = create("output", { x: 440, y: 140 });\nconnect(a.terminal, g.a);\nconnect(b.terminal, g.b);\nconnect(g.out, out.terminal);`

/** A steady push on a block: force, mass and acceleration, or simply something speeding up. */
const PUSH = `${mech(1000, 460)}\nvar floor = create("ground", { x: 20, y: 340, width: 960 });\nvar box = create("block", { x: 60, y: 260, mass: 5 });\nbox.set({ friction: 0 });\naddproperty(box, "force", { fx: 0.2 });\n${slider('Mass (kg)', 'box', 'mass', 1, 20, 1, 5, 390)}\ngraph.plot(box.vx);`

const PENDULUM = `${mech(640, 420)}
var pivot = create("hinge", { x: 320, y: 60 });
var bob = create("mass", { x: 460, y: 240, mass: 1 });
var line = create("rope", { length: 240 });
connect(line.a, pivot.centre);
connect(line.b, bob.centre);
graph.plot(bob.speed);`

const SPRING = `${mech(460, 520)}
var top = create("hinge", { x: 230, y: 50 });
var bob = create("mass", { x: 206, y: 250, mass: 2 });
var spr = create("spring", { length: 200, k: 300 });
connect(spr.a, top.centre);
connect(spr.b, bob.centre);
${slider('Stiffness k (N/m)', 'spr', 'k', 150, 800, 50, 300, 540)}
graph.plot(bob.y);`

const DROP = `${mech(460, 560)}
var floor = create("ground", { x: 30, y: 500, width: 400 });
var ball = create("mass", { x: 195, y: 40, mass: 2 });
graph.plot(ball.y);
graph.plot(ball.speed);`

const CIRCLING = `${mech(620, 460)}
sys.setvar("g", 0);
var field = create("bfield", { x: 60, y: 40, width: 500, height: 380, Bz: 2 });
var particle = create("charge", { x: 200, y: 200, q: 1, vx: 1, showTrail: 1 });
graph.plot(particle.speed);`

/** First match wins, so the particular comes before the general. */
const DEMOS: Entry[] = [
  // ── Mechanics ─────────────────────────────────────────────────────────────
  { about: /\b(?:third law|action and reaction|equal and opposite)\b/i,
    script: `${mech(900, 420)}\nvar floor = create("ground", { x: 20, y: 340, width: 860 });\nvar a = create("mass", { x: 260, y: 270, mass: 1, vx: 0.6, name: "A" });\nvar b = create("mass", { x: 560, y: 270, mass: 1, vx: -0.6, name: "B" });\ngraph.plot(a.vx);\ngraph.plot(b.vx);`,
    look: 'Watch the two balls meet: each pushes the other just as hard, so they bounce apart equally.' },
  { about: /\b(?:first law of motion|newton'?s? first|law of inertia|inertia)\b/i,
    script: `${mech(1000, 420)}\nvar floor = create("ground", { x: 20, y: 340, width: 960 });\nvar box = create("block", { x: 80, y: 260, mass: 2, vx: 0.4 });\nbox.set({ friction: 0 });\ngraph.plot(box.vx);`,
    look: 'The block has no force along the floor, so it keeps the same speed, and the graph stays flat.' },
  { about: /\b(?:second law|f\s*(?:=|equals?)\s*m\s*\.?a|force[\s\S]{0,90}(?:mass|accelerat)|(?:mass|accelerat)[\s\S]{0,90}force|pushed|newton'?s? laws?|laws? of motion)\b/i,
    script: PUSH,
    look: 'A steady push makes the block speed up. Make it heavier with the slider, and it speeds up more slowly.' },
  { about: /\b(?:friction)\b/i,
    script: `${mech(1000, 420)}\nvar floor = create("ground", { x: 20, y: 340, width: 960 });\nvar box = create("block", { x: 80, y: 260, mass: 2, vx: 1.2 });\nbox.set({ friction: 0.6 });\ngraph.plot(box.vx);`,
    look: 'Friction slows the sliding block until it stops, and you can see its speed fall to zero.' },
  { about: /\b(?:momentum|collisions?|collide|impulse|elastic|restitution)\b/i,
    script: `${mech(900, 420)}\nvar floor = create("ground", { x: 20, y: 340, width: 860 });\nvar a = create("mass", { x: 120, y: 270, mass: 2, vx: 0.8, name: "A" });\nvar b = create("mass", { x: 480, y: 270, mass: 1, name: "B" });\ngraph.plot(a.vx);\ngraph.plot(b.vx);`,
    look: 'When the moving ball hits the still one, it loses momentum and the other gains the same amount.' },
  { about: /\b(?:projectile|trajectory|thrown (?:at|up)|parabol\w*|cannon|curved path|(?:throw|kick)(?:ing|n|ed)?[\s\S]*(?:ball|stone|path))\b/i,
    script: `${mech(1100, 640)}\nvar floor = create("ground", { x: 20, y: 580, width: 1060 });\nvar ball = create("mass", { x: 60, y: 508, mass: 1, vx: 1.6, vy: -2.6, showTrail: 1 });\ngraph.plot(ball.y, ball.x);`,
    look: 'The ball keeps moving sideways while gravity pulls it down, and together that makes the curve you see.' },
  { about: /\b(?:pendulums?|swing(?:s|ing)?)\b/i, script: PENDULUM, look: 'The bob swings back and forth, and it is fastest at the bottom.' },
  { about: /\b(?:circular motion|centripetal|centrifugal)\b/i, script: CIRCLING, look: 'A force that always points sideways bends the path into a circle.' },
  { about: /\b(?:damp(?:ed|ing|er))\b/i,
    script: `${mech(460, 560)}\nvar top = create("hinge", { x: 230, y: 60 });\nvar bob = create("mass", { x: 230, y: 360, mass: 2 });\nvar spr = create("spring", { length: 200, k: 400 });\nvar dmp = create("damper", { damping: 6 });\nconnect(spr.a, top.centre);\nconnect(spr.b, bob.centre);\nconnect(dmp.a, top.centre);\nconnect(dmp.b, bob.centre);\ngraph.plot(bob.y);`,
    look: 'Each bounce is smaller than the last, because the damper takes energy away.' },
  { about: /\b(?:springs?|hooke'?s?|oscillat\w*|simple harmonic|\bshm\b|stiffness|elasticity)\b/i, script: SPRING, look: 'The mass bounces on the spring. Make the spring stiffer with the slider and it bounces faster.' },
  { about: /\b(?:motor (?:driv|turn)|rolling|wheel|torque|angular (?:velocity|momentum)|rotation(?:al)?|moment of inertia)\b/i, script: example('Draw a mechanics system box, then a wheel'), look: 'The motor turns the wheel, and the turning pushes it along the ground.' },
  { about: /\b(?:free[- ]?fall|falls?|falling|dropped|gravity|gravitational|weight|potential energy|kinetic energy|conservation of energy|mechanical energy|terminal velocity|work[- ]energy|(?:heavier|lighter)[\s\S]*fall)\b/i,
    script: DROP, look: 'The ball falls faster and faster, and the graph shows its height dropping as its speed grows.' },
  { about: /\b(?:velocity|speed|displacement|equations? of motion|kinematic\w*|v\s*=\s*u|accelerat\w*)\b/i, script: PUSH, look: 'The block speeds up steadily, so its velocity graph is a straight line going up.' },

  // ── Circuits and electronics ──────────────────────────────────────────────
  { about: /\b(?:voltage divider|potential divider)\b/i, script: example('Build a voltage divider'), look: 'The two resistors share the battery voltage, and the meter shows the part across the second one.' },
  { about: /\b(?:in parallel|parallel (?:circuit|combination|connection|resist\w*)|current law|\bkcl\b)\b/i, script: example('Two bulbs in parallel'), look: 'Each bulb gets the full battery voltage, and the ammeter reads both of their currents added together.' },
  { about: /\b(?:in series|series (?:circuit|combination|connection|resist\w*|and parallel)|kirchhoff\w*(?:'s)?|\bkvl\b|voltage law)\b/i,
    script: loop('"battery", { V: 9 }', [['r1', 'resistor', '{ R: 100, name: "R1" }'], ['r2', 'resistor', '{ R: 200, name: "R2" }']], 'graph.plot(r1.V);\ngraph.plot(r2.V);'),
    look: 'The voltages across the two resistors always add up to the voltage of the battery.' },
  { about: /\b(?:low[- ]pass|high[- ]pass|filter|cut-?off frequency)\b/i, script: example('RC low-pass filter'), look: 'The capacitor smooths the fast alternating input.' },
  { about: /\b(?:resonan\w*|\brlc\b|impedance|reactance)\b/i,
    script: loop('"ac-source", { V: 10, f: 50 }', [['r', 'resistor', '{ R: 50 }'], ['l', 'inductor', '{ L: 0.1 }'], ['c', 'capacitor', '{ C: 0.0001 }']], 'graph.plot(r.I);'),
    look: 'The coil and the capacitor push back in opposite ways, and the graph shows the current that is left.' },
  { about: /\b(?:capacitors?|capacitance|time constant|\brc\b)\b/i,
    script: loop('"battery", { V: 9 }', [['r', 'resistor', '{ R: 1000 }'], ['c', 'capacitor', '{ C: 0.001 }']], 'graph.plot(c.V);'),
    look: 'The capacitor charges quickly at first, then more and more slowly as it fills to nine volts.' },
  { about: /\b(?:inductors?|inductance|self[- ]induction|\brl circuit|solenoid|back emf)\b/i,
    script: loop('"battery", { V: 9 }', [['r', 'resistor', '{ R: 10 }'], ['l', 'inductor', '{ L: 5 }']], 'graph.plot(l.I);'),
    look: 'The coil resists the change, so the current climbs gradually instead of jumping.' },
  { about: /\b(?:rectifi\w*|half[- ]wave|full[- ]wave)\b/i, script: example('Half-wave rectifier'), look: 'The diode passes only one direction, so the bottom half of the wave is missing.' },
  { about: /\b(?:\bled\b|light[- ]emitting)\b/i, script: example('LED with a current-limiting'), look: 'The resistor keeps the current small enough for the L E D.' },
  { about: /\b(?:zener|voltage regulat\w*)\b/i,
    script: `var src = create("battery", { V: 12 });\nvar r = create("resistor", { R: 330 });\nvar z = create("zener", { Vz: 5.1 });\nconnect(src.positive, r.a);\nconnect(r.b, z.cathode);\nconnect(z.anode, src.negative);\ngraph.plot(z.V);`,
    look: 'The zener diode holds its voltage near five volts even though the battery gives twelve.' },
  { about: /\b(?:diodes?|p-?n junction|forward bias|reverse bias|semiconductor)\b/i, script: example('Half-wave rectifier'), look: 'The diode lets current through one way only, so half of the wave is cut off.' },
  { about: /\b(?:op[- ]?amps?|operational amplifier)\b/i, script: example('Inverting op-amp'), look: 'The small input comes out ten times larger and upside down.' },
  { about: /\b(?:transistors?|\bbjt\b|common[- ]emitter|amplif\w*)\b/i, script: example('Build a common-emitter'), look: 'A small change at the base controls a much bigger current through the transistor.' },
  { about: /\b(?:transformers?|step[- ](?:up|down)|mutual induct\w*|electromagnetic induction|faraday\w*|lenz\w*)\b/i, script: example('Step-down transformer'), look: 'The second coil has half the turns, so it gives half the voltage.' },
  { about: /\b(?:(?:dc|electric|induction) motors?|motors?|generators?)\b/i,
    script: loop('"battery", { V: 12 }', [['m', 'dc-machine', '{ Ra: 2, k: 0.5 }']], 'graph.plot(m.I);'),
    look: 'The current through the coil turns the motor.' },
  { about: /\b(?:electrical power|electric power|power (?:dissipat|loss|in a|consum)\w*|wattmeter|power factor)\b/i, script: example('Measure power in an AC'), look: 'The wattmeter multiplies voltage and current to show the power.' },
  { about: /\b(?:alternating current|direct current|\bac\b|a\.c\.|rms|sine wave|sinusoid\w*|mains|frequency)\b/i,
    script: loop('"ac-source", { V: 10, f: 1 }', [['r', 'resistor', '{ R: 100 }']], 'graph.plot(r.V);'),
    look: 'With alternating current the voltage swings from positive to negative and back again.' },
  { about: /\b(?:ohm'?s?|resistance|resistors?|resistivity|voltage|potential difference|electric current|current|conductors?|electricity)\b/i, script: example('Let me vary the resistance'), look: 'Move the slider to raise the resistance, and watch the current fall.' },
  { about: /\b(?:switch|bulb|simple circuit|electric circuit|circuit|battery)\b/i, script: example('Make a simple circuit that lights'), look: 'Close the switch and current flows all the way round, so the bulb lights.' },

  // ── Digital ───────────────────────────────────────────────────────────────
  ...(['nand', 'nor', 'xor', 'and', 'or'] as const).map((k): Entry => ({
    about: new RegExp(`\\b${k}[- ]gates?\\b`, 'i'), script: gate(`${k}-gate`),
    look: { nand: 'The output is off only when both inputs are on.', nor: 'The output is on only when both inputs are off.', xor: 'The output is on when the inputs are different.', and: 'The output is on only when both inputs are on. Click an input to change it.', or: 'The output is on when either input is on.' }[k],
  })),
  { about: /\b(?:not[- ]gates?|inverter)\b/i, script: gate('not-gate', true), look: 'The output is always the opposite of the input.' },
  { about: /\b(?:logic gates?|boolean|truth table)\b/i, script: example('Build an AND gate'), look: 'Click the inputs and compare the output with the truth table.' },
  { about: /\badders?\b/i, script: example('Wire a full adder'), look: 'Switch the inputs on and off, and the outputs show the sum and the carry.' },
  { about: /\b(?:flip[- ]?flops?|latch(?:es)?)\b/i, script: example('A clocked D flip-flop'), look: 'The output copies the input only when the clock ticks.' },
  { about: /\b(?:counters?|binary (?:number|count)\w*)\b/i, script: example('4-bit counter'), look: 'The four lights count up in binary, one step for each clock tick.' },
  { about: /\b(?:karnaugh|k-?map)\b/i, script: example('Simplify a four-variable'), look: 'Step through it to see how neighbouring ones are grouped.' },

  // ── Light, waves, fields, quantum ─────────────────────────────────────────
  { about: /\b(?:diffract\w*|double[- ]slit|young'?s? (?:experiment|slit)|interference)\b/i,
    script: `var sys = create("system", { x: 0, y: 0, domain: "optics", width: 760, height: 420 });\nvar src = create("light-source", { x: 60, y: 200 });\nvar gap = create("slit", { x: 320, y: 120 });\nvar scr = create("optical-screen", { x: 660, y: 110 });`,
    look: 'The light spreads out after the narrow slit, and the pattern appears on the screen.' },
  { about: /\b(?:prism|dispersion|spectrum|rainbow)\b/i,
    script: `var sys = create("system", { x: 0, y: 0, domain: "optics", width: 720, height: 420 });\nvar src = create("light-source", { x: 60, y: 220 });\nvar glass = create("prism", { x: 320, y: 150 });\nvar scr = create("optical-screen", { x: 640, y: 120 });`,
    look: 'The glass bends the light as it goes in and again as it comes out.' },
  { about: /\b(?:refract\w*|snell'?s?|total internal|refractive)\b/i,
    script: `var sys = create("system", { x: 0, y: 0, domain: "optics", width: 720, height: 420 });\nvar src = create("light-source", { x: 60, y: 160, rotation: 20 });\nvar glass = create("glass-block", { x: 300, y: 120 });`,
    look: 'The light bends as it enters the glass, because it travels slower inside.' },
  { about: /\b(?:reflect\w*|mirrors?)\b/i,
    script: `var sys = create("system", { x: 0, y: 0, domain: "optics", width: 720, height: 420 });\nvar src = create("light-source", { x: 60, y: 160 });\nvar m = create("optical-mirror", { x: 480, y: 120 });`,
    look: 'The light leaves the mirror at the same angle as it arrives.' },
  { about: /\b(?:lens(?:es)?|focal|image formation|optics)\b/i, script: example('Converging lens imaging'), look: 'The lens bends the light so that it meets at one point.' },
  { about: /\b(?:magnetic (?:field|force)|lorentz|charged particle|cyclotron|magnetism)\b/i, script: CIRCLING, look: 'The magnetic field pushes the moving charge sideways, so its path curves into a circle.' },
  { about: /\b(?:electric field|coulomb\w*|gauss\w*|dielectric|permittivity)\b/i, script: example('Two infinite parallel plates'), look: 'Raise the permittivity with the slider, and the electric field between the plates gets weaker.' },
  { about: /\b(?:quantum|tunnell?ing|schr[oö]dinger|wave ?function|particle in a box|uncertainty)\b/i, script: example('A quantum particle in a box'), look: 'The particle is a wave, and a little of it leaks through the barrier.' },
  { about: /\b(?:waves?|wavelength|amplitude|sound|electromagnetic)\b/i, script: example('Plane wave hitting'), look: 'The wave travels to the boundary, where part of it passes and part comes back.' },

  // ── Algorithms and computing ──────────────────────────────────────────────
  { about: /\bquick ?sort\b/i, script: example('Animate quick sort'), look: 'Step through it to see each number find its place around the pivot.' },
  { about: /\b(?:bubble ?sort|sorting|selection sort|insertion sort)\b/i, script: example('Open a DSA Lab with bubble'), look: 'Press run, and the bigger numbers move to the end one swap at a time.' },
  { about: /\bbinary search tree|\bbst\b|binary tree|tree traversal|inorder/i, script: example('Build a binary search tree'), look: 'Smaller values go left and bigger ones go right.' },
  { about: /\bbinary search\b/i, script: example('Show me binary search'), look: 'Every step throws away half of the list.' },
  { about: /\b(?:stacks?|queues?|lifo|fifo)\b(?![\s\S]*\bpage)/i, script: example('Demonstrate a stack and a queue'), look: 'The stack gives back the last thing in, and the queue gives back the first.' },
  { about: /\b(?:hash ?(?:map|table|ing)?s?)\b/i, script: example('Count word frequencies'), look: 'Each word goes straight to its own slot, so it is found at once.' },
  { about: /\b(?:recursi\w*|fibonacci|call stack)\b/i, script: example('Trace the recursion'), look: 'Watch each call wait for the smaller one to finish.' },
  { about: /\b(?:dijkstra\w*|shortest path)\b/i, script: example('Find the shortest paths'), look: 'It always continues from the nearest place it has not finished yet.' },
  { about: /\b(?:round[- ]robin|cpu schedul\w*|scheduling|\bfcfs\b|\bsjf\b)\b/i, script: example('Show round-robin'), look: 'Each process gets a short turn, then waits for the next one.' },
  { about: /\b(?:page replacement|\blru\b|paging|page fault)\b/i, script: example('Compare FIFO and LRU'), look: 'Compare how many times each method has to load a missing page.' },
  { about: /\b(?:cache)\b/i, script: example('Simulate a 2-way'), look: 'Step through to see which addresses are already in the cache.' },
  { about: /\b(?:pipelin\w*|hazards?)\b/i, script: example('Show a 5-stage pipeline'), look: 'See how one instruction has to wait for the one before it.' },
  { about: /\b(?:8085|microprocessor|assembly)\b/i, script: example('Step through an 8085'), look: 'Step through it and watch the registers change.' },
  { about: /\b(?:handshake)\b/i, script: example('Draw the TCP three-way'), look: 'Follow the three messages that open the connection.' },
  { about: /\b(?:tcp|congestion|slow start)\b/i, script: example('Show how TCP slow start'), look: 'The window grows quickly, then is cut when a packet is lost.' },
  { about: /\b(?:subnet\w*|ip address\w*|\bcidr\b)\b/i, script: example('Compute the network'), look: 'It splits the address into its network part and its host part.' },
  { about: /\b(?:\bdfa\b|\bnfa\b|finite automat\w*|regular language)\b/i, script: example('Show how a DFA'), look: 'Follow the machine from state to state, one letter at a time.' },
  { about: /\bturing\b/i, script: example('Run a Turing machine'), look: 'The machine reads, writes and moves along its tape one cell at a time.' },
  { about: /\bhuffman\b/i, script: example('Show Huffman'), look: 'Letters that appear more often get shorter codes.' },
  { about: /\b(?:spanning tree|kruskal\w*|prim'?s?)\b/i, script: example('Show Prim and Kruskal'), look: 'Both methods reach the same cheapest network in a different order.' },
  { about: /\b(?:k-?means|clustering)\b/i, script: example('Show k-means'), look: 'The centres move until every point is with its nearest one.' },
  { about: /\b(?:bisection|root finding)\b/i, script: example('Find a root of'), look: 'The gap around the answer halves at every step.' },
  { about: /\b(?:feedback|control system|\bpid\b|transfer function)\b/i, script: example('Simulate a unity-feedback'), look: 'The output climbs until it settles at the value we asked for.' },
  { about: /\b(?:\bnpv\b|\birr\b|present worth|cash ?flow|rate of return|time value of money|payback)\b/i, script: example('Draw the cash flow for'), look: 'Money out points down, money in points up, and the worth is worked out below.' },
]

/** Answers that are only words, or about the talk itself: nothing to show. */
const WORDS = /\b(?:quiz|mcqs?|slides?|presentation|deck|poem|essay|story|translate|nepali|study plan|unit of|full form|who (?:is|was|discovered|invented)|history of)\b/i

/** The simulation that shows this question's answer, or null when nothing here fits. */
export function demoFor(question: string): Demo | null {
  if (WORDS.test(question)) return null
  const exact = recipeFor(question)
  if (exact) return { script: exact, look: 'This is your question, drawn to scale with your numbers.' }
  const hit = DEMOS.find((d) => d.about.test(question))
  return hit ? { script: hit.script, look: hit.look } : null
}

export const ALL_DEMOS = DEMOS

/** How the model is asked for a simulation to go with an answer. */
export const showRequest = (question: string): string =>
  `Show this with a simulation: ${question}\nUse the numbers in the question. Begin with one comment line, "// Watch: " and one short plain sentence that tells the student what to look at.`

/** The nearest working scene, as the turn before the real one. */
export const asExample = (d: Demo) => [
  { role: 'user' as const, content: showRequest('(another question on the same topic)') },
  { role: 'assistant' as const, content: `// Watch: ${d.look}\n${d.script}` },
]

/** What the model said to watch, if it is a sentence fit to be read aloud. */
export function watchLine(script: string): string | null {
  const said = /^\s*\/\/\s*watch:\s*(.+)$/im.exec(script)?.[1].trim()
  return said && said.length >= 15 && said.length <= 170 && !/[$\\{}<>=]/.test(said) ? said.replace(/([^.!?])$/, '$1.') : null
}

/** Are two scenes made of the same kinds of part? */
export const sameParts = (a: string, b: string): boolean => {
  const parts = (s: string) => [...s.matchAll(/create\(\s*"([\w-]+)"/g)].map((m) => m[1]).filter((k) => !/^(?:slider|text|note)$/.test(k)).sort().join()
  return parts(a) === parts(b)
}

const SOURCES = /create\(\s*"(?:battery|ac-source|current-source|three-phase-source|vcvs|vccs|ccvs|cccs|dc-machine)"/
const LOADS = /create\(\s*"(?:resistor|bulb|capacitor|inductor|diode|led|zener|bjt|bjt-pnp|mosfet|transformer|electric-motor|potentiometer)"/

/** Scenes that are valid SimScript and still show nothing: a circuit with no supply, or only a note saying so. */
export function sceneFaults(script: string): string[] {
  const out: string[] = []
  if (LOADS.test(script) && !SOURCES.test(script)) out.push('The circuit has no supply, so no current flows: add a battery and connect .positive and .negative to complete the loop.')
  const kind = /connect\([^)]*,\s*"([a-z]+)"\s*\)/g
  for (const m of script.matchAll(kind)) if (!/^(?:wire|rope|rod|spring|damper)$/.test(m[1])) out.push(`connect(): "${m[1]}" is not a type. Wire parts pin to pin with connect(a.b, c.a).`)
  if (!/create\(\s*"(?!note"|text"|formula"|system")/.test(script) && !/diagram\(|graph\./.test(script)) out.push('Nothing here can be simulated: only notes.')
  return out
}
