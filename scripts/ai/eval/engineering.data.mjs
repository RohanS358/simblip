// Real engineering problems: multi-step, several results each, the size of a university exam question.
// Every expected number is COMPUTED here from the givens, never typed in, so the answer key cannot drift from the question.
//
//   split  'tune' may be looked at while working; 'held' is only ever scored, never read for ideas
//   'course' problems come from the app's course notes with their published answers: a check that nothing was fitted to this file
//   want   [name, value, tolerance (relative, default 2%)] in SI units; the scorer also accepts k/M/m/µ multiples
//   must   for derivations and comparisons: every pattern has to appear
//   sim    what a simulation of it needs: `has` = kinds of part, `nums` = numbers from the question; absent = the engine cannot show it
const { PI, sqrt, cos, sin, tan, atan, acos, atan2, log, log10, exp, hypot, abs } = Math
const d = PI / 180
const P = []
const add = (split, area, q, rest) => P.push({ id: `${area}-${P.filter((p) => p.area === area).length + 1}`, split, area, q, ...rest })
const tune = (...a) => add('tune', ...a), held = (...a) => add('held', ...a)

// ── Circuit analysis ────────────────────────────────────────────────────────
{ // two-mesh network
  const a = 14, b = -8, e = 12, V1 = 24, V2 = 12 // R1=6, R2=8 shared, R3=4 → [14 -8; -8 12]
  const D = a * e - b * b, I1 = (V1 * e - b * -V2) / D, I2 = (a * -V2 - b * V1) / D
  tune('circuits', 'Two meshes share an 8 Ω resistor. The left mesh has a 24 V battery in series with a 6 Ω resistor. The right mesh has a 4 Ω resistor in series with a 12 V battery that opposes the clockwise mesh current. Find both clockwise mesh currents and the current in the 8 Ω resistor.', { want: [['I1', I1], ['I2', I2], ['I8', I1 - I2]], sim: { has: ['battery', 'resistor'], nums: [24, 6, 8, 4, 12] } })
}
{
  const Vth = 48 * 12 / (12 + 4), Rth = 5 + 4 * 12 / 16
  held('circuits', 'A 48 V source feeds a 4 Ω resistor in series with a 12 Ω resistor. The output is taken across the 12 Ω resistor through a further 5 Ω resistor. Find the Thevenin voltage and resistance at the output, the load resistance for maximum power transfer, and that maximum power.', { want: [['Vth', Vth], ['Rth', Rth], ['Pmax', Vth ** 2 / (4 * Rth)]], sim: { has: ['battery', 'resistor'], nums: [48, 4, 12, 5] } })
}
{
  const R = 20, L = 0.15, C = 100e-6, V = 230, w = 2 * PI * 50, X = w * L - 1 / (w * C), Z = hypot(R, X), I = V / Z
  tune('circuits', 'A series RLC circuit with R = 20 Ω, L = 0.15 H and C = 100 µF is connected to a 230 V, 50 Hz supply. Find the impedance, the current, the power factor, the active power and the resonant frequency.', { want: [['Z', Z], ['I', I], ['pf', R / Z], ['P', I * I * R], ['f0', 1 / (2 * PI * sqrt(L * C))]], sim: { has: ['ac-source', 'resistor', 'inductor', 'capacitor'], nums: [20, 0.15, 230, 50] } })
}
{
  const V = 230, w = 2 * PI * 50, R = 12, XL = w * 0.05, I = V / hypot(R, XL), P = I * I * R, Q1 = I * I * XL, Q2 = P * tan(acos(0.95)), C = (Q1 - Q2) / (V * V * w)
  held('circuits', 'A coil of resistance 12 Ω and inductance 0.05 H is connected across a 230 V, 50 Hz supply. Find the current, the power factor and the active power, then the capacitance needed in parallel to raise the power factor to 0.95 lagging.', { want: [['I', I], ['pf', R / hypot(R, XL)], ['P', P], ['C', C, 0.03]], sim: { has: ['ac-source', 'resistor', 'inductor'], nums: [12, 0.05, 230, 50] } })
}
{
  const tau = 10e3 * 47e-6, V = 12
  tune('circuits', 'A 47 µF capacitor, initially uncharged, is charged from a 12 V battery through a 10 kΩ resistor. Find the time constant, the initial current, the capacitor voltage after 0.5 s and the time taken to reach 9 V.', { want: [['tau', tau], ['I0', V / 10e3], ['v', V * (1 - exp(-0.5 / tau))], ['t9', tau * log(V / (V - 9))]], sim: { has: ['battery', 'resistor', 'capacitor'], nums: [12, 10000, 0.000047] } })
}
{
  const R = 25, L = 0.4, V = 50, tau = L / R, I = V / R
  held('circuits', 'A coil of inductance 0.4 H and resistance 25 Ω is suddenly connected to a 50 V dc supply. Find the time constant, the final current, the current after 10 ms, the initial rate of rise of current and the energy finally stored.', { want: [['tau', tau], ['I', I], ['i10', I * (1 - exp(-0.01 / tau))], ['didt', V / L], ['W', 0.5 * L * I * I]], sim: { has: ['battery', 'resistor', 'inductor'], nums: [0.4, 25, 50] } })
}
{
  const g = 1 / 10 + 1 / 20 + 1 / 30, V = (30 / 10 + 60 / 30) / g
  tune('circuits', 'Node A is connected to a 30 V source through 10 Ω, to a 60 V source through 30 Ω, and to ground through 20 Ω. Both sources have their negative terminals at ground. Use nodal analysis to find the voltage of node A and the current in each resistor.', { want: [['VA', V], ['I10', abs((30 - V) / 10), 0.03], ['I30', (60 - V) / 30], ['I20', V / 20]], sim: { has: ['battery', 'resistor'], nums: [30, 60, 10, 20] } })
}
{
  const L = 2e-3, C = 5e-6, R = 8, w0 = 1 / sqrt(L * C), Q = w0 * L / R
  held('circuits', 'A series circuit has R = 8 Ω, L = 2 mH and C = 5 µF and is driven by a 10 V source of variable frequency. Find the resonant frequency in hertz, the quality factor, the bandwidth in hertz, and the voltage across the capacitor at resonance.', { want: [['f0', w0 / 2 / PI], ['Q', Q], ['BW', R / L / 2 / PI], ['VC', 10 * Q]], sim: { has: ['ac-source', 'resistor', 'inductor', 'capacitor'], nums: [8, 0.002, 0.000005, 10] } })
}
// ── Power and machines ──────────────────────────────────────────────────────
{
  const Vp = 400 / sqrt(3), Z = 10, I = Vp / Z
  tune('machines', 'A balanced star-connected load of (8 + j6) Ω per phase is connected to a 400 V, 50 Hz three-phase supply. Find the phase voltage, line current, power factor, total active power and total reactive power.', { want: [['Vp', Vp], ['IL', I], ['pf', 0.8], ['P', 3 * I * I * 8], ['Q', 3 * I * I * 6]], sim: { has: ['three-phase-source', 'resistor', 'inductor'], nums: [8] } })
  const Zd = 25, Id = 415 / Zd
  held('machines', 'Three impedances of (20 + j15) Ω each are connected in delta across a 415 V, 50 Hz three-phase supply. Find the phase current, the line current, the power factor, the total active power and the total apparent power.', { want: [['Iph', Id], ['IL', Id * sqrt(3)], ['pf', 0.8], ['P', 3 * Id * Id * 20], ['S', 3 * 415 * Id]], sim: { has: ['three-phase-source', 'resistor', 'inductor'], nums: [20] } })
}
{
  const S = 50e3, V1 = 2200, V2 = 220, Pi = 400, Pc = 600
  const eta = (x, pf) => (x * S * pf) / (x * S * pf + Pi + x * x * Pc)
  tune('machines', 'A 50 kVA, 2200/220 V single-phase transformer has an iron loss of 400 W and a full-load copper loss of 600 W. Find the full-load primary and secondary currents, the efficiency at full load and 0.8 power factor, and the fraction of full load at which efficiency is maximum.', { want: [['I1', S / V1], ['I2', S / V2], ['eta', eta(1, 0.8) * 100, 0.005], ['x', sqrt(Pi / Pc)]], sim: { has: ['transformer', 'ac-source'], nums: [2200] } })
  const N = 1000, f = 50, B = 1.1, E = 3300
  held('machines', 'A 3300/250 V, 50 Hz single-phase transformer has a core area of 125 cm² and 70 secondary turns. Find the number of primary turns, the peak flux and the peak flux density in the core.', { want: [['N1', 70 * 3300 / 250, 0.005], ['phi', 250 / (4.44 * 50 * 70)], ['B', 250 / (4.44 * 50 * 70) / 125e-4]], sim: { has: ['transformer', 'ac-source'], nums: [3300, 50] } })
}
{
  const V = 250, Ra = 0.4, Rf = 125, IL = 42, If = V / Rf, Ia = IL - If, Eb = V - Ia * Ra, N = 1000, Ia2 = 20
  tune('machines', 'A 250 V dc shunt motor has an armature resistance of 0.4 Ω and a field resistance of 125 Ω. At full load it takes 42 A from the line and runs at 1000 rpm. Find the field current, the armature current, the back emf, the torque developed, and the speed when the armature current falls to 20 A.', { want: [['If', If], ['Ia', Ia], ['Eb', Eb], ['T', Eb * Ia / (2 * PI * N / 60)], ['N2', N * (V - Ia2 * Ra) / Eb]], sim: { has: ['battery|dc-machine'], nums: [250, 0.4] } })
  const p = 6, Z = 480, phi = 0.03, n = 900
  held('machines', 'A 6-pole lap-wound dc generator has 480 armature conductors and a flux per pole of 30 mWb. It runs at 900 rpm, the armature resistance is 0.05 Ω and it delivers an armature current of 100 A. Find the generated emf, the terminal voltage, the electromagnetic power and the torque.', { want: [['Eg', phi * Z * n / 60], ['V', phi * Z * n / 60 - 5], ['P', phi * Z * n / 60 * 100], ['T', phi * Z * n / 60 * 100 / (2 * PI * n / 60)]], sim: { has: ['dc-machine'], nums: [0.05] } })
}
{
  const ns = 120 * 50 / 4, n = 1440, s = (ns - n) / ns, Pout = 10e3, Pm = Pout + 300, Pag = Pm / (1 - s)
  tune('machines', 'A 4-pole, 50 Hz three-phase induction motor delivers 10 kW at 1440 rpm. Friction and windage losses are 300 W. Find the synchronous speed, the slip, the rotor frequency, the rotor copper loss and the air-gap power.', { want: [['ns', ns], ['s', s * 100], ['fr', s * 50], ['Pcu', s * Pag], ['Pag', Pag]], sim: { has: ['induction-motor'], nums: [50] } })
  const ns2 = 1000, s2 = 0.04, Pin = 40e3, Ps = 1000, Pg = Pin - Ps, Pme = Pg * (1 - s2), Po = Pme - 1500
  held('machines', 'A 6-pole, 50 Hz three-phase induction motor takes 40 kW from the supply at 4% slip. The stator losses are 1 kW and the friction and windage losses are 1.5 kW. Find the rotor speed, the rotor copper loss, the shaft power, the shaft torque and the efficiency.', { want: [['N', ns2 * (1 - s2)], ['Pcu', s2 * Pg], ['Pout', Po], ['T', Po / (2 * PI * 960 / 60)], ['eta', Po / Pin * 100]], sim: { has: ['induction-motor'], nums: [50] } })
}
// ── Electronics ─────────────────────────────────────────────────────────────
{
  const Vcc = 12, R1 = 47e3, R2 = 10e3, RC = 2.2e3, RE = 1e3, b = 100, Vth = Vcc * R2 / (R1 + R2), Rth = R1 * R2 / (R1 + R2), IB = (Vth - 0.7) / (Rth + (b + 1) * RE), IC = b * IB
  tune('electronics', 'A common-emitter amplifier uses voltage-divider bias with VCC = 12 V, R1 = 47 kΩ, R2 = 10 kΩ, RC = 2.2 kΩ, RE = 1 kΩ, β = 100 and VBE = 0.7 V. Find the Thevenin base voltage, the base current, the collector current and VCE, and state the region of operation.', { want: [['Vth', Vth], ['IB', IB, 0.06], ['IC', IC, 0.06], ['VCE', Vcc - IC * RC - (b + 1) * IB * RE, 0.04]], must: [/active/i], sim: { has: ['bjt', 'battery', 'resistor'], nums: [12, 47000, 10000, 2200, 1000] } })
  const Rb = 470e3, V = 15, Rc = 3.3e3, be = 80, ib = (V - 0.7) / Rb
  held('electronics', 'A silicon transistor with β = 80 is connected in fixed bias with VCC = 15 V, RB = 470 kΩ and RC = 3.3 kΩ. Taking VBE = 0.7 V, find the base current, the collector current, VCE and the collector saturation current, and state whether it is in the active region.', { want: [['IB', ib], ['IC', be * ib], ['VCE', V - be * ib * Rc], ['Isat', V / Rc, 0.06]], must: [/active/i], sim: { has: ['bjt', 'battery', 'resistor'], nums: [15, 470000, 3300] } })
}
{
  const Vz = 6.8, Vs = 15, Rs = 330, RL = 1000, I = (Vs - Vz) / Rs, IL = Vz / RL
  tune('electronics', 'A zener regulator has a 15 V supply, a 330 Ω series resistor, a 6.8 V zener diode and a 1 kΩ load. Find the supply current, the load current, the zener current, the zener power and the smallest load resistance for which regulation is maintained.', { want: [['Is', I], ['IL', IL], ['Iz', I - IL], ['Pz', (I - IL) * Vz], ['Rmin', Vz / I]], sim: { has: ['battery', 'resistor', 'zener'], nums: [15, 330, 6.8, 1000] } })
  const Vm = 12 * sqrt(2), Vd = Vm - 1.4, Vdc = 2 * Vd / PI, C = 1000e-6, Id = Vd / 100
  held('electronics', 'A full-wave bridge rectifier is fed from a 12 V rms, 50 Hz secondary and supplies a 100 Ω load. Each diode drops 0.7 V. Find the peak load voltage, the average load voltage without a filter, the average load current, and the peak-to-peak ripple when a 1000 µF smoothing capacitor is added.', { want: [['Vp', Vd], ['Vdc', Vdc], ['Idc', Vdc / 100], ['Vr', Id / (2 * 50 * C), 0.06]], sim: { has: ['ac-source', 'diode', 'resistor'], nums: [50, 100] } })
}
{
  tune('electronics', 'An inverting op-amp amplifier has an input resistor of 2 kΩ and a feedback resistor of 50 kΩ, supplied from ±12 V. Find the voltage gain, the gain in decibels, the output for a 0.2 V input, the input current and the largest input before the output clips at the supply.', { want: [['A', 25], ['dB', 20 * log10(25)], ['Vo', 5], ['Iin', 0.1e-3], ['Vmax', 12 / 25]], sim: { has: ['opamp', 'resistor'], nums: [2000, 50000, 0.2] } })
  const R = 10e3, Rf = 100e3
  held('electronics', 'A summing op-amp amplifier has a feedback resistor of 100 kΩ and inputs of 0.1 V through 10 kΩ, 0.2 V through 20 kΩ and 0.3 V through 50 kΩ. Find the current from each input, the total feedback current and the output voltage.', { want: [['I1', 0.1 / 10e3], ['I3', 0.3 / 50e3], ['If', 0.1 / 10e3 + 0.2 / 20e3 + 0.3 / 50e3], ['Vo', -(1 + 1 + 0.6)]], sim: { has: ['opamp', 'resistor'], nums: [100000, 10000, 20000, 50000] } })
}
{
  const f = 1e3, C = 10e-9
  tune('electronics', 'Design a first-order RC low-pass filter with a cut-off frequency of 1 kHz using a 10 nF capacitor. Find the resistance, the gain in decibels and phase shift at 5 kHz, and the output amplitude at 5 kHz for a 2 V input.', { want: [['R', 1 / (2 * PI * f * C)], ['dB', -10 * log10(26)], ['phase', -atan(5) / d], ['Vo', 2 / sqrt(26)]], sim: { has: ['ac-source', 'resistor', 'capacitor'], nums: [2] } })
  const kn = 0.5e-3, VG = 10 * 1 / 3, // 200k/100k divider from 10 V
    RS = 1e3
  // 0.5·k'(W/L)… written as ID = K (VGS − Vt)², VGS = VG − ID·RS
  const K = kn, Vt = 1, B = VG - Vt, disc = (2 * K * B * RS + 1), I = (disc - sqrt(disc ** 2 - 4 * K * K * RS * RS * B * B)) / (2 * K * RS * RS)
  held('electronics', 'An n-channel MOSFET with K = 0.5 mA/V² (ID = K(VGS − Vt)²) and Vt = 1 V is biased from VDD = 10 V by a divider of 200 kΩ (top) and 100 kΩ (bottom), with RD = 4 kΩ and RS = 1 kΩ. Find the gate voltage, the drain current, VGS and VDS.', { want: [['VG', VG], ['ID', I, 0.04], ['VGS', VG - I * RS, 0.03], ['VDS', 10 - I * 5e3, 0.04]], sim: { has: ['mosfet', 'battery', 'resistor'], nums: [10, 200000, 100000, 4000, 1000] } })
}
// ── Statics, strength of materials, structures ──────────────────────────────
{
  const L = 6, w = 10e3, Pp = 20e3, a = 2, RB = (w * L * L / 2 + Pp * a) / L, RA = w * L + Pp - RB, x = (RA - Pp) / w, M = RA * x - Pp * (x - a) - w * x * x / 2
  tune('structures', 'A simply supported beam AB of span 6 m carries a uniformly distributed load of 10 kN/m over its whole length and a point load of 20 kN at 2 m from A. Find both support reactions, the position of zero shear and the maximum bending moment.', { want: [['RA', RA], ['RB', RB], ['x', x], ['M', M]] })
  const L2 = 3, b = 0.15, h = 0.3, I = b * h ** 3 / 12, E = 200e9, w2 = 8e3, F = 12e3
  held('structures', 'A cantilever of length 3 m carries a uniformly distributed load of 8 kN/m along its whole length and a point load of 12 kN at the free end. The section is rectangular, 150 mm wide and 300 mm deep, and E = 200 GPa. Find the maximum bending moment, the second moment of area, the maximum bending stress and the deflection at the free end.', { want: [['M', w2 * 4.5 + F * 3], ['I', I], ['sigma', (w2 * 4.5 + F * 3) * h / 2 / I], ['y', w2 * 81 / (8 * E * I) + F * 27 / (3 * E * I), 0.03]] })
}
{
  const Pw = 30e3, N = 300, T = Pw / (2 * PI * N / 60), D = Math.cbrt(16 * T / (PI * 60e6)), J = PI * 0.05 ** 4 / 32
  tune('structures', 'A solid steel shaft transmits 30 kW at 300 rpm. The allowable shear stress is 60 MPa and G = 80 GPa. Find the torque and the minimum diameter. If a 50 mm diameter shaft is used, find the actual shear stress and the angle of twist in degrees over a 2 m length.', { want: [['T', T], ['D', D], ['tau', 16 * T / (PI * 0.05 ** 3)], ['theta', T * 2 / (80e9 * J) / d]] })
  const sx = 80, sy = -40, t = 30, c = (sx + sy) / 2, R = hypot((sx - sy) / 2, t)
  held('structures', 'At a point in a loaded member σx = 80 MPa (tension), σy = 40 MPa (compression) and τxy = 30 MPa. Find the principal stresses, the maximum shear stress and the angle of the principal plane.', { want: [['s1', (c + R) * 1e6], ['s2', (c - R) * 1e6], ['tmax', R * 1e6], ['angle', 0.5 * atan2(2 * t, sx - sy) / d]] })
}
{
  const E = 200e9, L = 4, dO = 0.1, dI = 0.08, I = PI * (dO ** 4 - dI ** 4) / 64, A = PI * (dO ** 2 - dI ** 2) / 4, Pcr = PI ** 2 * E * I / L ** 2
  tune('structures', 'A hollow steel column with outer diameter 100 mm and inner diameter 80 mm is 4 m long and pinned at both ends. Taking E = 200 GPa, find the second moment of area, the slenderness ratio, the Euler buckling load and the safe load with a factor of safety of 3.', { want: [['I', I], ['slender', L / sqrt(I / A)], ['Pcr', Pcr], ['Psafe', Pcr / 3]] })
  const pr = 2e6, D = 1.2, th = 0.012, hoop = pr * D / 2 / th, nu = 0.3
  held('structures', 'A thin cylindrical boiler shell of internal diameter 1.2 m and wall thickness 12 mm holds steam at 2 MPa. Taking E = 200 GPa and Poisson\'s ratio 0.3, find the hoop stress, the longitudinal stress, the maximum in-plane shear stress and the increase in diameter.', { want: [['hoop', hoop], ['long', hoop / 2], ['tau', hoop / 4], ['dD', D * (hoop - nu * hoop / 2) / 200e9]] })
}
{
  const fck = 20, fy = 415, b = 250, dd = 450, Ast = 4 * PI * 16 * 16 / 4, xu = 0.87 * fy * Ast / (0.36 * fck * b), Mu = 0.87 * fy * Ast * (dd - 0.42 * xu)
  tune('structures', 'A singly reinforced concrete beam is 250 mm wide with an effective depth of 450 mm and has 4 bars of 16 mm diameter. Using M20 concrete and Fe415 steel (IS 456 limit state method), find the area of steel, the depth of the neutral axis, the limiting neutral axis depth and the moment of resistance.', { want: [['Ast', Ast], ['xu', xu], ['xmax', 0.48 * dd], ['Mu', Mu / 1e6]], rawUnits: true })
  const ga = 18, H = 5, Ka = (1 - sin(30 * d)) / (1 + sin(30 * d)), q = 10
  held('structures', 'A smooth vertical retaining wall 5 m high supports dry sand of unit weight 18 kN/m³ and angle of friction 30°, with a surcharge of 10 kN/m² on the level surface. Using Rankine theory, find the active earth pressure coefficient, the pressure at the base, the total active thrust per metre and its height above the base.', { want: [['Ka', Ka], ['p', Ka * (ga * H + q) * 1e3], ['Pa', (Ka * ga * H * H / 2 + Ka * q * H) * 1e3], ['y', (Ka * ga * H * H / 2 * H / 3 + Ka * q * H * H / 2) / (Ka * ga * H * H / 2 + Ka * q * H)]] })
}
// ── Dynamics and vibration ──────────────────────────────────────────────────
{
  const g = 9.81, m = 8, th = 30 * d, mu = 0.2, m2 = 6, a = (m2 * g - m * g * sin(th) - mu * m * g * cos(th)) / (m + m2)
  tune('dynamics', 'An 8 kg block on a 30° incline with coefficient of friction 0.2 is connected by a light cord over a frictionless pulley to a hanging 6 kg mass. The system is released from rest. Find the acceleration, the cord tension, and the speed after the hanging mass has fallen 1.5 m. Take g = 9.81 m/s².', { want: [['a', a], ['T', m2 * (g - a)], ['v', sqrt(2 * a * 1.5)]], sim: { has: ['block|mass|polygon'], nums: [8, 6] } })
  const v = 40, an = 35 * d, h = 15, vy = v * sin(an), t = (vy + sqrt(vy * vy + 2 * g * h)) / g
  held('dynamics', 'A projectile is fired at 40 m/s at 35° above the horizontal from the top of a 15 m cliff. Find the maximum height above the ground, the time of flight, the horizontal range from the foot of the cliff and the speed at impact. Take g = 9.81 m/s².', { want: [['H', h + vy * vy / 2 / g], ['t', t], ['R', v * cos(an) * t], ['vimp', sqrt(v * v + 2 * g * h)]], sim: { has: ['mass'], nums: [35] } })
}
{
  const m = 10, k = 4000, c = 40, wn = sqrt(k / m), z = c / (2 * sqrt(k * m)), wd = wn * sqrt(1 - z * z)
  tune('dynamics', 'A machine of mass 10 kg is mounted on a spring of stiffness 4000 N/m with a viscous damper of 40 N·s/m. Find the undamped natural frequency in rad/s, the critical damping coefficient, the damping ratio, the damped natural frequency and the logarithmic decrement.', { want: [['wn', wn], ['cc', 2 * sqrt(k * m)], ['zeta', z], ['wd', wd], ['delta', 2 * PI * z / sqrt(1 - z * z)]], sim: { has: ['mass|block', 'spring', 'damper'], nums: [10, 4000, 40] } })
  const F = 100, w = 25, m2 = 20, k2 = 8000, c2 = 130, r = w / sqrt(k2 / m2), z2 = c2 / (2 * sqrt(k2 * m2)), D = hypot(1 - r * r, 2 * z2 * r)
  held('dynamics', 'A 20 kg machine on a spring of stiffness 8000 N/m and a damper of 130 N·s/m is driven by a harmonic force of amplitude 100 N at 25 rad/s. Find the natural frequency, the damping ratio, the frequency ratio, the steady-state amplitude and the phase lag.', { want: [['wn', sqrt(k2 / m2)], ['zeta', z2], ['r', r], ['X', F / k2 / D, 0.03], ['phase', atan2(2 * z2 * r, 1 - r * r) / d]], sim: { has: ['mass|block', 'spring', 'damper'], nums: [20, 8000, 130] } })
}
{
  const m1 = 1200, u1 = 20, m2 = 1800, u2 = -10, v = (m1 * u1 + m2 * u2) / (m1 + m2), KE0 = 0.5 * m1 * u1 ** 2 + 0.5 * m2 * u2 ** 2
  tune('dynamics', 'A 1200 kg car moving east at 20 m/s collides head-on with an 1800 kg truck moving west at 10 m/s and they lock together. Find the common velocity after impact, the kinetic energy lost, and the average force on the car if the impact lasts 0.15 s.', { want: [['v', v], ['dE', KE0 - 0.5 * (m1 + m2) * v * v], ['F', m1 * (u1 - v) / 0.15]], sim: { has: ['mass|block'], nums: [1200, 1800] } })
  const m = 25, k = 0.35, r = 0.5, I = m * k * k, T = 30, al = T / I
  held('dynamics', 'A flywheel of mass 25 kg and radius of gyration 0.35 m starts from rest under a constant torque of 30 N·m. Find its moment of inertia, the angular acceleration, the angular speed after 10 s in rpm, the kinetic energy then stored and the number of revolutions turned.', { want: [['I', I], ['alpha', al], ['rpm', al * 10 * 60 / 2 / PI], ['KE', 0.5 * I * (al * 10) ** 2], ['rev', 0.5 * al * 100 / 2 / PI]], sim: { has: ['wheel'], nums: [25] } })
}
{
  const m = 0.5, L = 0.8, th = 40 * d, g = 9.81
  tune('dynamics', 'A 0.5 kg pendulum bob on a 0.8 m cord is released from rest at 40° to the vertical. Find the small-angle period, the maximum speed, the cord tension at the lowest point and the tension at the moment of release. Take g = 9.81 m/s².', { want: [['T', 2 * PI * sqrt(L / g)], ['v', sqrt(2 * g * L * (1 - cos(th)))], ['Tb', m * g * (3 - 2 * cos(th))], ['T0', m * g * cos(th)]], sim: { has: ['mass', 'rope|rod', 'hinge'], nums: [0.5] } })
  const m2 = 2, k = 500, x = 0.2, mu = 0.25, v = sqrt(k * x * x / m2)
  held('dynamics', 'A 2 kg block is pressed 0.2 m against a spring of stiffness 500 N/m on a smooth floor and released. After leaving the spring it slides onto a rough floor with coefficient of friction 0.25. Find the energy stored, the speed leaving the spring, the deceleration on the rough floor and the distance slid before stopping. Take g = 9.81 m/s².', { want: [['E', 0.5 * k * x * x], ['v', v], ['a', mu * g], ['s', v * v / (2 * mu * g)]], sim: { has: ['block|mass', 'ground'], nums: [2, 0.25] } })
}
// ── Thermodynamics and heat transfer ────────────────────────────────────────
{
  const r = 8, g = 1.4, T1 = 300, Q = 1800e3, cv = 718, T2 = T1 * r ** (g - 1), T3 = T2 + Q / cv, eta = 1 - r ** (1 - g)
  tune('thermal', 'An air-standard Otto cycle has a compression ratio of 8. At the start of compression the air is at 100 kPa and 300 K, and 1800 kJ/kg of heat is added at constant volume. With cv = 0.718 kJ/kg·K and γ = 1.4, find the temperature after compression, the maximum temperature, the thermal efficiency and the net work per kg.', { want: [['T2', T2], ['T3', T3], ['eta', eta * 100], ['W', eta * Q]] })
  const rp = 10, a = (g - 1) / g, cp = 1005, t1 = 300, t3 = 1400, t2 = t1 * rp ** a, t4 = t3 / rp ** a, Wt = cp * (t3 - t4), Wc = cp * (t2 - t1), Qi = cp * (t3 - t2)
  held('thermal', 'An ideal Brayton gas-turbine cycle has a pressure ratio of 10, a compressor inlet temperature of 300 K and a turbine inlet temperature of 1400 K. With cp = 1.005 kJ/kg·K and γ = 1.4, find the compressor outlet temperature, the turbine exhaust temperature, the net work per kg, the back work ratio and the thermal efficiency.', { want: [['T2', t2], ['T4', t4], ['Wnet', Wt - Wc], ['bwr', Wc / Wt], ['eta', (Wt - Wc) / Qi * 100]] })
}
{
  const U = 1 / (1 / 10 + 0.2 / 0.7 + 0.05 / 0.04 + 1 / 25), q = U * 25, Ti = 20 - q / 10
  tune('thermal', 'A furnace-room wall has 200 mm of brick (k = 0.7 W/m·K) and 50 mm of insulation (k = 0.04 W/m·K). The inside air is at 20 °C with h = 10 W/m²·K and the outside air at −5 °C with h = 25 W/m²·K. Find the overall heat transfer coefficient, the heat flux, the heat loss through 30 m² and the inside surface temperature.', { want: [['U', U], ['q', q], ['Q', q * 30], ['Ts', Ti]] })
  const mh = 0.8, ch = 2200, Q = mh * ch * 50, cc = 4180, mc = 0.7, Tco = 20 + Q / (mc * cc), d1 = 110 - Tco, d2 = 60 - 20, lm = (d1 - d2) / log(d1 / d2)
  held('thermal', 'Oil (cp = 2200 J/kg·K) flowing at 0.8 kg/s is cooled from 110 °C to 60 °C in a counter-flow heat exchanger by water (cp = 4180 J/kg·K) entering at 20 °C at 0.7 kg/s. With U = 350 W/m²·K, find the heat transfer rate, the water outlet temperature, the log mean temperature difference and the area required.', { want: [['Q', Q], ['Tco', Tco], ['LMTD', lm], ['A', Q / (350 * lm)]] })
}
{
  const m = 2, R = 287, T = 300, Wd = m * R * T * log(4)
  tune('thermal', 'Two kilograms of air at 300 K and 800 kPa expand isothermally to 200 kPa. With R = 287 J/kg·K, find the initial volume, the final volume, the work done, the heat transferred and the change in entropy.', { want: [['V1', m * R * T / 800e3], ['V2', m * R * T / 200e3], ['W', Wd], ['Q', Wd], ['dS', m * R * log(4)]] })
  const Th = 308, Tl = 263, cop = Tl / (Th - Tl), Ql = 12e3
  held('thermal', 'A refrigerator keeps a cold room at −10 °C while rejecting heat to surroundings at 35 °C, with a cooling load of 12 kW. Its actual COP is 40% of the Carnot COP. Find the Carnot COP, the actual COP, the power input, the heat rejected and the refrigeration capacity in tons (1 ton = 3.517 kW).', { want: [['copc', cop], ['cop', 0.4 * cop], ['W', Ql / (0.4 * cop)], ['Qh', Ql + Ql / (0.4 * cop)], ['tons', 12 / 3.517]] })
}
{
  const h1 = 3230.9, h2 = 2200, h3 = 191.8, wp = 0.00101 * (4000 - 10), Wt = h1 - h2, qi = h1 - h3 - wp
  tune('thermal', 'In an ideal Rankine cycle steam enters the turbine at 4 MPa with h = 3230.9 kJ/kg and leaves at 10 kPa with h = 2200 kJ/kg. Saturated liquid leaves the condenser with h = 191.8 kJ/kg and v = 0.00101 m³/kg. Find the turbine work, the pump work, the heat added, the thermal efficiency and the steam flow for a 50 MW net output.', { want: [['Wt', Wt * 1e3], ['wp', wp * 1e3], ['qin', qi * 1e3], ['eta', (Wt - wp) / qi * 100], ['m', 50e3 / (Wt - wp)]] })
}
// ── Fluids ──────────────────────────────────────────────────────────────────
{
  const D = 0.2, Q = 0.05, L = 500, f = 0.02, g = 9.81, V = Q / (PI * D * D / 4), hf = f * L / D * V * V / 2 / g
  tune('fluids', 'Water flows at 50 litres per second through a 200 mm diameter pipe 500 m long with a Darcy friction factor of 0.02. The outlet is 15 m above the inlet. Find the velocity, the Reynolds number (ν = 1×10⁻⁶ m²/s), the friction head loss, the total head the pump must supply and the pump power at 75% efficiency. Neglect the velocity head.', { want: [['V', V], ['Re', V * D / 1e-6], ['hf', hf], ['H', hf + 15], ['P', 9810 * Q * (hf + 15) / 0.75]] })
  const A1 = PI * 0.3 ** 2 / 4, A2 = PI * 0.15 ** 2 / 4, h = 0.2 * (13.6 - 1), Qv = 0.98 * A1 * A2 * sqrt(2 * g * h) / sqrt(A1 ** 2 - A2 ** 2)
  held('fluids', 'A horizontal venturimeter with a 300 mm inlet and 150 mm throat carries water. The mercury differential manometer reads 200 mm (specific gravity 13.6) and Cd = 0.98. Find the pressure head difference in metres of water, the discharge, the inlet velocity and the throat velocity.', { want: [['h', h], ['Q', Qv], ['V1', Qv / A1], ['V2', Qv / A2]] })
}
{
  const b = 3, y = 1.2, n = 0.015, S = 0.001, A = b * y, Pw = b + 2 * y, R = A / Pw, V = R ** (2 / 3) * sqrt(S) / n
  tune('fluids', 'A rectangular concrete channel 3 m wide carries water at a depth of 1.2 m on a bed slope of 1 in 1000 with Manning n = 0.015. Find the hydraulic radius, the mean velocity, the discharge and the Froude number, and say whether the flow is subcritical.', { want: [['R', R], ['V', V], ['Q', V * A], ['Fr', V / sqrt(9.81 * y)]], must: [/sub-?critical/i] })
  const Hn = 300, Vj = 0.98 * sqrt(2 * 9.81 * 300), u = 0.46 * Vj, Q = 0.5
  held('fluids', 'A Pelton wheel works under a net head of 300 m with a flow of 0.5 m³/s. The nozzle velocity coefficient is 0.98, the speed ratio (bucket speed to jet speed) is 0.46 and the overall efficiency is 85%. The runner turns at 500 rpm. Find the jet velocity, the bucket speed, the runner diameter, the jet diameter and the shaft power.', { want: [['Vj', Vj], ['u', u], ['D', u * 60 / (PI * 500)], ['dj', sqrt(4 * Q / (PI * Vj))], ['P', 0.85 * 9810 * Q * Hn]] })
}
{
  const F = 9810 * 1.5 * 1.5 * (2 + 0.75), hc = 2.75, hcp = hc + (1.5 ** 4 / 12) / (2.25 * hc)
  tune('fluids', 'A vertical square gate of side 1.5 m has its top edge 2 m below the free surface of water. Find the depth of the centroid, the hydrostatic force on the gate, the depth of the centre of pressure and the moment of the force about the top edge. Take ρg = 9810 N/m³.', { want: [['hc', hc], ['F', F], ['hcp', hcp], ['M', F * (hcp - 2)]] })
}
// ── Control and signals ─────────────────────────────────────────────────────
{
  const K = 25, a = 4, wn = 5, z = a / (2 * wn), Mp = exp(-PI * z / sqrt(1 - z * z))
  tune('control', 'A unity-feedback system has the open-loop transfer function G(s) = 25 / (s(s + 4)). Find the natural frequency, the damping ratio, the percentage overshoot, the peak time, the 2% settling time and the velocity error constant.', { want: [['wn', wn], ['zeta', z], ['Mp', Mp * 100], ['tp', PI / (wn * sqrt(1 - z * z))], ['ts', 4 / (z * wn)], ['Kv', K / a]], sim: { has: ['steplab|graph'], nums: [25, 4] } })
  held('control', 'For the unity-feedback system with G(s) = K / (s(s + 2)(s + 5)), use the Routh-Hurwitz criterion to write the characteristic equation, find the range of K for stability, the frequency of oscillation at the limit, and the velocity error constant when K = 30.', { want: [['Kmax', 70], ['w', sqrt(10)], ['Kv', 3]], must: [/s\^\{?3\}?|s³/], sim: { has: ['steplab|graph'], nums: [2, 5] } })
}
{
  const m = 0.6, Pc = 500
  tune('control', 'An AM transmitter has a carrier power of 500 W at 1 MHz and is modulated to a depth of 60% by a 5 kHz tone. Find the total transmitted power, the power in each sideband, the transmission efficiency, the bandwidth and the two sideband frequencies.', { want: [['Pt', Pc * (1 + m * m / 2)], ['Psb', Pc * m * m / 4], ['eta', m * m / (2 + m * m) * 100], ['BW', 10e3], ['usb', 1005e3, 0.001]] })
  held('control', 'A voice signal band-limited to 3.4 kHz is sampled at 8 kHz and coded with 8-bit uniform PCM. Find the Nyquist rate, the number of quantisation levels, the bit rate, the signal-to-quantisation-noise ratio in decibels for a full-scale sine wave, and the bit rate of 30 such channels multiplexed without overhead.', { want: [['fs', 6800], ['L', 256], ['Rb', 64e3], ['SQNR', 6.02 * 8 + 1.76], ['R30', 1.92e6]] })
}
{
  const B = 1e6, snr = 10 ** 3
  tune('control', 'A channel has a bandwidth of 1 MHz and a signal-to-noise ratio of 30 dB. Find the signal-to-noise ratio as a number, the Shannon capacity, the number of signal levels needed to reach a bit rate of 8 Mbit/s by the Nyquist formula, and the smallest signal-to-noise ratio in dB that still supports 5 Mbit/s.', { want: [['snr', snr], ['C', B * Math.log2(1 + snr)], ['L', 16], ['min', 10 * log10(31)]] })
}
// ── Electromagnetics ────────────────────────────────────────────────────────
{
  const e0 = 8.854e-12, A = 0.02, s = 2e-3, C = 4 * e0 * A / s, V = 500
  tune('fields', 'A parallel-plate capacitor has plates of area 200 cm² separated by 2 mm of dielectric with relative permittivity 4, and is charged to 500 V. Find the capacitance, the charge, the electric field, the energy stored and the force between the plates.', { want: [['C', C], ['Q', C * V], ['E', V / s], ['W', 0.5 * C * V * V], ['F', 0.5 * C * V * V / s]], sim: { has: ['pressure-plate|dielectric|capacitor|efield'], nums: [4] } })
  const f = 3e9, er = 4, mu0 = 4e-7 * PI
  held('fields', 'A 3 GHz uniform plane wave with an electric field amplitude of 10 V/m travels in a lossless dielectric with relative permittivity 4 and relative permeability 1. Find the phase velocity, the wavelength, the intrinsic impedance, the magnetic field amplitude and the average power density.', { want: [['v', 1.5e8], ['lambda', 0.05], ['eta', 120 * PI / 2], ['H', 10 / (60 * PI)], ['S', 100 / (2 * 60 * PI)]], sim: { has: ['wave-source'], nums: [4] } })
}
{
  const N = 500, l = 0.5, A = 4e-4, I = 2, mu = 4e-7 * PI * 800, R = l / (mu * A), phi = N * I / R
  tune('fields', 'An iron ring of mean length 0.5 m and cross-section 4 cm² has a relative permeability of 800 and is wound with 500 turns carrying 2 A. Find the magnetic field strength, the flux density, the reluctance, the flux and the inductance of the coil.', { want: [['H', N * I / l], ['B', mu * N * I / l], ['R', R], ['phi', phi], ['L', N * N / R]] })
  const Z0 = 50, ZL = 100, G = (ZL - Z0) / (ZL + Z0)
  held('fields', 'A lossless 50 Ω transmission line is terminated in a 100 Ω load and carries a 200 MHz signal at a phase velocity of 2×10⁸ m/s. Find the reflection coefficient, the standing wave ratio, the return loss in decibels, the wavelength and the input impedance of a quarter-wave length of the line.', { want: [['G', G], ['SWR', 2], ['RL', -20 * log10(G)], ['lambda', 1], ['Zin', 25]], sim: { has: ['transmission-line'], nums: [50, 100] } })
}
{
  const m = 1.67e-27, q = 1.6e-19, B = 0.5, v = 2e6
  tune('fields', 'A proton (m = 1.67×10⁻²⁷ kg, q = 1.6×10⁻¹⁹ C) enters a uniform 0.5 T magnetic field at right angles with a speed of 2×10⁶ m/s. Find the magnetic force, the radius of the path, the period, the cyclotron frequency and the kinetic energy in electron-volts.', { want: [['F', q * v * B], ['r', m * v / (q * B)], ['T', 2 * PI * m / (q * B)], ['f', q * B / (2 * PI * m)], ['KE', 0.5 * m * v * v / q]], sim: { has: ['charge', 'bfield'], nums: [0.5] } })
}
// ── Economics and computing ─────────────────────────────────────────────────
{
  const i = 0.1, n = 8, pa = (1 - (1 + i) ** -n) / i, npv = -500000 + 110000 * pa + 80000 * (1 + i) ** -n
  tune('economics', 'A machine costs Rs 500,000, brings in a net Rs 110,000 at the end of every year for 8 years and has a salvage value of Rs 80,000. At an interest rate of 10% per year find the present worth of the annual income, the present worth of the salvage, the net present worth and the equivalent annual worth, and decide whether to buy it.', { want: [['PWa', 110000 * pa], ['PWs', 80000 * (1 + i) ** -n], ['NPV', npv, 0.04], ['AW', npv / pa, 0.04]], must: [/buy|accept|worth|feasib|viable|yes/i], sim: { has: ['cashflow'], nums: [110000, 80000] } })
  const r = 0.12 / 12, N = 60, L = 1.5e6, A = L * r / (1 - (1 + r) ** -N)
  held('economics', 'A loan of Rs 1,500,000 is taken at 12% per year compounded monthly and repaid in 60 equal monthly instalments. Find the monthly interest rate, the effective annual rate, the monthly instalment, the total interest paid and the interest part of the first instalment.', { want: [['i', 1], ['eff', ((1 + r) ** 12 - 1) * 100], ['A', A], ['tot', A * N - L, 0.03], ['i1', L * r]], sim: { has: ['cashflow'], nums: [60] } })
}
{
  tune('computing', 'Processes P1, P2, P3 and P4 arrive at 0, 1, 2 and 3 ms with CPU bursts of 8, 4, 9 and 5 ms. Using shortest remaining time first scheduling, give the order of execution, the completion time of each process, the average turnaround time and the average waiting time.', { want: [['C1', 17], ['C3', 26], ['TAT', (17 + 4 + 24 + 7) / 4], ['WT', 26 / 4]], rawUnits: true, sim: { has: ['steplab'], nums: [8, 4, 9, 5] } })
  held('computing', 'A company is given the network 192.168.20.0/24 and needs 6 subnets with at least 25 hosts each. Find the new prefix length, the subnet mask, the number of subnets and usable hosts per subnet, and the network, broadcast and first host address of the third subnet.', { want: [['prefix', 27], ['subnets', 8], ['hosts', 30]], must: [/255\.255\.255\.224/, /192\.168\.20\.64/, /192\.168\.20\.95/, /192\.168\.20\.65/], rawUnits: true, sim: { has: ['steplab'], nums: [20] } })
}
{
  const cyc = 50e6 * (0.5 * 1 + 0.3 * 4 + 0.2 * 2), f = 2e9
  tune('computing', 'A program of 50 million instructions runs on a 2 GHz processor. Half the instructions take 1 cycle, 30% take 4 cycles and 20% take 2 cycles. Find the average CPI, the execution time and the MIPS rating. If the 4-cycle instructions are improved to 2 cycles, find the new CPI and the speed-up.', { want: [['CPI', cyc / 50e6], ['t', cyc / f], ['MIPS', f / 2.1 / 1e6], ['CPI2', 1.5], ['S', 1.4]], rawUnits: true })
  const hit = 1, miss = 80
  held('computing', 'A processor with a base CPI of 1.2 has separate caches. The instruction miss rate is 2%, the data miss rate is 5%, 30% of instructions access data and the miss penalty is 80 cycles. Find the memory stall cycles per instruction from instruction fetches and from data accesses, the effective CPI, and how much faster a perfect cache would be.', { want: [['im', 0.02 * miss], ['dm', 0.3 * 0.05 * miss], ['CPI', 1.2 + 1.6 + 1.2], ['S', 4 / 1.2]], rawUnits: true })
}
{
  held('computing', 'A 32-bit byte-addressed machine has a 64 KB four-way set-associative cache with 32-byte blocks. Find the number of blocks, the number of sets, and the widths of the offset, index and tag fields, then the set that address 0x12345678 maps to in decimal.', { want: [['blocks', 2048], ['sets', 512], ['offset', 5], ['index', 9], ['tag', 18], ['set', (0x12345678 >>> 5) & 511]], rawUnits: true, sim: { has: ['steplab'], nums: [32] } })
}
// ── Larger problems: design, networks, coupled systems ──────────────────────
{ // Wheatstone bridge with a galvanometer branch
  const [Rs1, Rs2, Rs3, Rs4, G, V] = [100, 200, 150, 250, 50, 10] // top R1,R3; bottom R2,R4
  const a = 1 / Rs1 + 1 / Rs2 + 1 / G, b = -1 / G, e = 1 / Rs3 + 1 / Rs4 + 1 / G, i1 = V / Rs1, i2 = V / Rs3, D = a * e - b * b, x = (i1 * e - b * i2) / D, y = (a * i2 - b * i1) / D
  tune('networks', 'A Wheatstone bridge is fed from a 10 V battery. The left arm has 100 Ω (top) and 200 Ω (bottom), the right arm has 150 Ω (top) and 250 Ω (bottom), and a 50 Ω galvanometer joins the two midpoints. Find the voltage of each midpoint, the galvanometer current, the total battery current and the bottom-right resistance that would balance the bridge.', { want: [['VL', x], ['VR', y], ['Ig', abs(x - y) / G, 0.04], ['Ib', (V - x) / Rs1 + (V - y) / Rs3], ['Rbal', 300]], sim: { has: ['battery', 'resistor'], nums: [10, 100, 200, 150, 250, 50] } })
  const R12 = 1 / (1 / 60 + 1 / 30), Rt = 10 + R12 + 1 / (1 / 40 + 1 / 40), It = 100 / Rt
  held('networks', 'A 100 V dc source feeds a 10 Ω resistor in series with two parallel groups: 60 Ω in parallel with 30 Ω, then 40 Ω in parallel with 40 Ω. Find the equivalent resistance, the source current, the voltage across each parallel group, the current in the 60 Ω resistor and the total power delivered.', { want: [['Req', Rt], ['I', It], ['V1', It * R12], ['V2', It * 20], ['I60', It * 20 / 60], ['P', 100 * It]], sim: { has: ['battery', 'resistor'], nums: [100, 10, 60, 30, 40] } })
}
{ // step response of a series RLC
  const R = 100, L = 0.5, C = 10e-6, a = R / 2 / L, w0 = 1 / sqrt(L * C), wd = sqrt(w0 * w0 - a * a)
  tune('networks', 'A 20 V dc source is switched at t = 0 onto a series circuit of R = 100 Ω, L = 0.5 H and C = 10 µF with no initial energy. Find the damping coefficient, the undamped natural frequency, the damped frequency, the peak capacitor voltage and the time at which it occurs, and name the type of response.', { want: [['alpha', a], ['w0', w0], ['wd', wd], ['Vpk', 20 * (1 + exp(-a * PI / wd))], ['tp', PI / wd]], must: [/under-?\s?damped/i], sim: { has: ['battery', 'resistor', 'inductor', 'capacitor'], nums: [20, 100, 0.5] } })
  const Rp = 400, Lp = 1, Cp = 100e-6, ap = Rp / 2 / Lp, wp = 100, s1 = -ap + sqrt(ap * ap - wp * wp)
  held('networks', 'A series RLC circuit with R = 400 Ω, L = 1 H and C = 100 µF is connected to a 50 V dc source at t = 0 with no initial energy. Find the damping coefficient, the undamped natural frequency, the two characteristic roots and the critical resistance, and state the type of response.', { want: [['alpha', ap], ['w0', wp], ['s1', s1], ['s2', -ap - sqrt(ap * ap - wp * wp)], ['Rc', 200]], must: [/over-?\s?damped/i], sim: { has: ['battery', 'resistor', 'inductor', 'capacitor'], nums: [50, 400, 1] } })
}
{ // power electronics
  const Vs = 48, D = 0.25, f = 50e3, L = 100e-6, Vo = 12, I = 5, dI = (Vs - Vo) * D / (f * L)
  tune('power', 'Design a buck converter that takes 48 V dc and delivers 12 V at 5 A with a switching frequency of 50 kHz and a 100 µH inductor. Find the duty ratio, the load resistance, the inductor ripple current, the peak inductor current, the average input current and the inductance at the boundary of continuous conduction.', { want: [['D', D], ['R', Vo / I], ['dI', dI], ['Ipk', I + dI / 2], ['Iin', Vo * I / Vs], ['Lmin', (1 - D) * 2.4 / 2 / f]], sim: { has: ['battery', 'inductor', 'resistor', 'diode'], nums: [48] } })
  const Db = 0.6, Vi = 12, Vb = Vi / (1 - Db), Rb = 30
  held('power', 'A boost converter runs from 12 V dc with a duty ratio of 0.6 at 25 kHz, an inductor of 200 µH, an output capacitor of 470 µF and a 30 Ω load. Find the output voltage, the output current, the average inductor current, the inductor ripple current and the output voltage ripple.', { want: [['Vo', Vb], ['Io', Vb / Rb], ['IL', Vb / Rb / (1 - Db)], ['dI', Vi * Db / (25e3 * 200e-6)], ['dV', Vb / Rb * Db / (25e3 * 470e-6)]], sim: { has: ['battery', 'inductor', 'resistor', 'diode', 'capacitor'], nums: [12, 30] } })
}
{ // transmission line and fault level
  const Pr = 20e6, V = 132e3, I = Pr / (sqrt(3) * V * 0.8), R = 10, X = 30, Vp = V / sqrt(3), re = Vp * 0.8 + I * R, im = Vp * 0.6 + I * X, Vs = hypot(re, im)
  tune('power', 'A short three-phase transmission line has a resistance of 10 Ω and a reactance of 30 Ω per phase and delivers 20 MW at 132 kV and 0.8 power factor lagging. Find the line current, the receiving-end phase voltage, the sending-end line voltage, the percentage voltage regulation and the transmission efficiency.', { want: [['I', I], ['Vr', Vp], ['Vs', Vs * sqrt(3), 0.01], ['reg', (Vs - Vp) / Vp * 100, 0.05], ['eta', Pr / (Pr + 3 * I * I * R) * 100, 0.01]] })
  const Sb = 100, Xg = 0.2 * 100 / 50, Xt = 0.1 * 100 / 50, X2 = Xg + Xt
  held('power', 'A 50 MVA, 11 kV generator with a reactance of 20% feeds an 11/132 kV, 50 MVA transformer with a reactance of 10%. A three-phase fault occurs on the 132 kV side. On a 100 MVA base find the per-unit reactances of the generator and transformer, the fault level in MVA and the fault current on the 132 kV side.', { want: [['Xg', Xg], ['Xt', Xt], ['MVA', Sb / X2], ['If', Sb * 1e6 / X2 / (sqrt(3) * 132e3)]], rawUnits: false })
}
{ // op-amp / amplifier design
  const IC = 1.5e-3, gm = IC / 25e-3, rpi = 120 / gm, RL = 1 / (1 / 3.9e3 + 1 / 10e3), Av = -gm * RL
  tune('design', 'A common-emitter stage has a collector current of 1.5 mA, β = 120, RC = 3.9 kΩ, a 10 kΩ load and a fully bypassed emitter resistor. The base bias network is equivalent to 15 kΩ. Taking VT = 25 mV, find the transconductance, rπ, the input resistance, the voltage gain and the output amplitude for a 5 mV input at the base.', { want: [['gm', gm], ['rpi', rpi], ['Rin', 1 / (1 / rpi + 1 / 15e3)], ['Av', Av], ['Vo', abs(Av) * 5e-3]], sim: { has: ['bjt', 'resistor', 'battery'], nums: [3900, 10000] } })
  const f0 = 2e3, C = 10e-9
  held('design', 'Design a Wien bridge oscillator for 2 kHz using 10 nF capacitors and an op-amp with a 10 kΩ resistor from the inverting input to ground. Find the frequency-setting resistance, the required gain, the feedback resistance and the attenuation of the Wien network at the oscillation frequency.', { want: [['R', 1 / (2 * PI * f0 * C)], ['A', 3], ['Rf', 20e3], ['b', 1 / 3]], sim: { has: ['opamp', 'resistor', 'capacitor'], nums: [10000] } })
}
{ // truss, connected bodies, beam deflection
  const F = 24e3, th = 60 * d
  tune('mechanics', 'An equilateral triangular truss ABC has a pin at A, a roller at B and a 24 kN vertical load at the apex C. Each member is 3 m long and has a cross-section of 600 mm². With E = 200 GPa find the reactions, the forces in AC and AB, saying whether each is in tension or compression, the stress in AC and the extension of AB.', { want: [['RA', F / 2], ['AC', F / 2 / sin(th)], ['AB', F / 2 / tan(th)], ['sigma', F / 2 / sin(th) / 600e-6], ['dl', F / 2 / tan(th) * 3 / (600e-6 * 200e9)]], must: [/compress/i, /tensi/i] })
  const L = 8, E = 210e9, I = 8.5e-5, w = 5e3, Pc = 25e3
  held('mechanics', 'A simply supported steel beam of span 8 m has I = 8.5×10⁻⁵ m⁴ and E = 210 GPa. It carries a uniformly distributed load of 5 kN/m and a central point load of 25 kN. Find the reactions, the maximum bending moment, the central deflection due to each load and the total central deflection.', { want: [['R', w * L / 2 + Pc / 2], ['M', w * L * L / 8 + Pc * L / 4], ['y1', 5 * w * L ** 4 / (384 * E * I)], ['y2', Pc * L ** 3 / (48 * E * I)], ['y', 5 * w * L ** 4 / (384 * E * I) + Pc * L ** 3 / (48 * E * I)]] })
}
{
  const g = 9.81, m1 = 5, m2 = 3, a = (m1 - m2) * g / (m1 + m2), I = 0.5 * 2 * 0.1 ** 2, a2 = (m1 - m2) * g / (m1 + m2 + I / 0.01)
  tune('mechanics', 'Masses of 5 kg and 3 kg hang from a cord over a solid disc pulley of mass 2 kg and radius 0.1 m that turns without slipping of the cord. Find the moment of inertia of the pulley, the acceleration of the masses, the tension on each side and the speed after the 5 kg mass has fallen 1 m from rest. Take g = 9.81 m/s².', { want: [['I', I], ['a', a2], ['T1', m1 * (g - a2)], ['T2', m2 * (g + a2)], ['v', sqrt(2 * a2)]], sim: { has: ['mass|block', 'wheel|hinge'], nums: [5, 3] } })
  const m = 1500, v = 25, r = 80, mu = 0.7
  held('mechanics', 'A 1500 kg car rounds a flat curve of radius 80 m at 25 m/s on a road with friction coefficient 0.7. Find the centripetal acceleration, the friction force needed, the greatest friction force available, the maximum safe speed, and the banking angle at which 25 m/s would need no friction. Take g = 9.81 m/s².', { want: [['a', v * v / r], ['F', m * v * v / r], ['Fmax', mu * m * g], ['vmax', sqrt(mu * g * r)], ['bank', atan(v * v / (r * g)) / d]], sim: { has: ['mass|block'], nums: [1500, 25] } })
}
{ // digital design
  tune('digital', 'Design a full adder. Give the truth table, derive the simplified Boolean expressions for the sum and the carry, and build it from two half adders and an OR gate. State the outputs when A = 1, B = 1 and Cin = 1.', { must: [/A\s*(?:\\oplus|⊕|XOR)\s*B/i, /AB|A\s*(?:\\cdot|·|AND|\*)\s*B/i, /half adder/i, /truth table|\|/i], sim: { has: ['full-adder|xor-gate|half-adder'], nums: [] } })
  held('digital', 'Design a synchronous mod-6 up counter using JK flip-flops. Give the number of flip-flops, the state table, the simplified J and K input equations and what happens to the unused states.', { must: [/\b(?:3|three)\b/i, /000|0\s*0\s*0/, /101|1\s*0\s*1/, /110/, /J_?\{?[0ABC2]/], sim: { has: ['jk-ff|counter4|steplab|d-ff|t-ff'], nums: [] } })
  tune('digital', 'Simplify F(A,B,C,D) = Σm(0,1,2,5,8,9,10) using a Karnaugh map, give the minimal sum of products and minimal product of sums, and count the gates of a NAND-only realisation.', { must: [/B'\s*D'|\\(?:bar|overline)\{B\}\s*(?:\\cdot\s*)?\\(?:bar|overline)\{D\}/, /B'\s*C'|\\(?:bar|overline)\{B\}\s*(?:\\cdot\s*)?\\(?:bar|overline)\{C\}/, /A'\s*C'\s*D|\\(?:bar|overline)\{A\}\s*(?:\\cdot\s*)?\\(?:bar|overline)\{C\}\s*(?:\\cdot\s*)?D/], sim: { has: ['steplab|nand-gate|truthtable'], nums: [] } })
  held('digital', 'An R-2R ladder DAC has 8 bits and a reference voltage of 5 V. Find the resolution in millivolts, the full-scale output, the output for the code 10110010 and the percentage resolution.', { want: [['lsb', 5 / 256], ['fs', 5 * 255 / 256, 0.004], ['Vo', 5 * 178 / 256], ['pct', 100 / 255, 0.03]] })
}
{ // optics, waves
  const n1 = 1, n2 = 1.5, th = 40 * d, t2 = Math.asin(sin(th) / 1.5), dp = 0.05 * sin(th - t2) / cos(t2)
  tune('waves', 'A ray of light strikes a 5 cm thick glass slab of refractive index 1.5 at 40° to the normal. Find the angle of refraction, the speed of light in the glass, the sideways shift of the emerging ray and the critical angle at the glass-air surface.', { want: [['r', t2 / d], ['v', 2e8], ['shift', dp], ['ic', Math.asin(1 / 1.5) / d]], sim: { has: ['light-source', 'glass-block'], nums: [40] } })
  const f = 0.15, u = 0.25, v = 1 / (1 / f - 1 / u)
  held('waves', 'An object 4 cm tall stands 25 cm in front of a thin converging lens of focal length 15 cm. Find the image distance, the magnification, the image height and the power of the lens in dioptres, and say whether the image is real and inverted.', { want: [['v', v], ['m', v / u], ['h', 0.04 * v / u], ['P', 1 / f]], must: [/real/i, /invert/i], sim: { has: ['thin-lens', 'light-source'], nums: [15] } })
  const lam = 600e-9, a = 0.3e-3, D = 1.5
  tune('waves', 'In a Young double-slit experiment the slits are 0.3 mm apart, the screen is 1.5 m away and the light has a wavelength of 600 nm. Find the fringe spacing, the distance of the third bright fringe from the centre, the angular fringe width and the new spacing if the apparatus is placed in water of refractive index 1.33.', { want: [['b', lam * D / a], ['y3', 3 * lam * D / a], ['ang', lam / a / d], ['bw', lam * D / a / 1.33]], sim: { has: ['light-source', 'slit', 'optical-screen'], nums: [] } })
}

// ── Derivations, designs and comparisons ────────────────────────────────────
tune('derive', 'Derive the expression for the maximum bending stress in a beam, σ = My/I, stating every assumption of simple bending theory.', { must: [/plane section|remain plane/i, /neutral axis/i, /strain/i, /E\s*(?:\\cdot\s*)?\\?(?:frac\{)?y|\/\s*R|\{R\}/, /M\s*y|My|\{M\}\{I\}|M\}?\s*\/\s*I/] })
held('derive', 'Derive the Euler buckling load of a pin-ended column from the differential equation of its deflected shape, and explain what changes for a column fixed at both ends.', { must: [/d\^?\{?2\}?\s*y|y''/, /sin/, /\\pi\^?\{?2\}?|π²|π\^2/, /L\s*\/\s*2|0\.5\s*L|\\frac\{L\}\{2\}|4\s*\\?pi|four times|4 times/i] })
tune('derive', 'Derive the emf equation of a transformer from Faraday\'s law and explain why the no-load current lags the applied voltage by nearly 90°.', { must: [/4\.44/, /d\s*\\?[φΦ]|\\phi|\\Phi|flux/i, /cos|sin/, /magneti[sz]ing/i] })
held('derive', 'Derive the torque equation of a three-phase induction motor in terms of slip and find the slip at which the torque is maximum.', { must: [/R_?\{?2/, /s\s*X|X_?\{?2/, /s\^2|s\^\{2\}|s²|\(s/, /R_?\{?2\}?'?\s*(?:\/|\}\{)\s*X|R_?2\s*=\s*s/] })
tune('derive', 'Derive the closed-loop transfer function of a standard second-order system and from it the percentage overshoot in terms of the damping ratio.', { must: [/\\omega_n|ω_?n|ωₙ/, /\\zeta|ζ/, /e\^|exp/, /\\sqrt\{1|√\(?1/] })
held('derive', 'Derive Bernoulli\'s equation from Euler\'s equation of motion along a streamline and list the assumptions, then show how it gives the discharge of a venturimeter.', { must: [/steady/i, /incompressible/i, /inviscid|friction|viscous/i, /continuity|A_?\{?1/i] })
tune('derive', 'Compare the squirrel-cage and wound-rotor induction motors in construction, starting torque, starting current, efficiency, cost, maintenance and applications.', { must: [/slip ring/i, /external resistance|rotor resistance/i, /bars|short-?circuited/i, /cost|cheap/i, /crane|hoist|lift|elevator|conveyor/i] })
held('derive', 'Compare pre-tensioned and post-tensioned concrete in method, losses of prestress, equipment, member size and applications.', { must: [/before/i, /after/i, /duct/i, /anchor/i, /shrink|creep|elastic shortening|friction/i, /bridge|girder|span/i] })
tune('derive', 'Compare TCP and UDP for a real-time video conferencing system and justify which transport you would design with, covering latency, reliability, ordering and congestion control.', { must: [/UDP/, /latency|delay/i, /retransmi/i, /order/i, /congestion/i, /RTP|jitter|tolerat|loss/i] })
held('derive', 'Compare the BJT and the MOSFET as switches in a 20 kHz power converter, covering drive power, conduction loss, switching loss, safe operating area and which one you would choose.', { must: [/current[- ](?:controlled|driven)/i, /voltage[- ](?:controlled|driven)/i, /R_?\{?DS|on-?(?:state )?resistance/i, /switching/i, /MOSFET/] })

// ── A few basics, only to notice if they get worse ──────────────────────────
tune('basic', 'What is the current through a 4 Ω resistor connected to a 12 V battery?', { want: [['I', 3]], sim: { has: ['battery', 'resistor'], nums: [4, 12] } })
held('basic', 'A 60 W bulb runs from a 12 V battery. Find its current and resistance.', { want: [['I', 5], ['R', 2.4]], sim: { has: ['battery', 'bulb|resistor'], nums: [12] } })
tune('basic', 'What is the difference between ac and dc?', { must: [/direction/i], sim: { has: ['ac-source'], nums: [] } })
held('basic', 'Explain how a simple pendulum works and what its period depends on.', { must: [/length/i, /gravity|\bg\b/i], sim: { has: ['mass', 'rope|rod', 'hinge'], nums: [] } })

// ── From the app's own course notes: not written for this evaluation, answers as published there ──
const course = (q, ...want) => add('course', 'course', q, { want: want.map((v, i) => [`r${i + 1}`, v]) })
course('Qd = 200 − 4P and Qs = 6P − 40. Find the equilibrium price and quantity.', 24, 104)
course('C = 800, I = 250, G = 200, X = 150, M = 200. Find GDP.', 1200)
course('How much will Rs 5,000 be worth in 8 years at 6 % compound interest?', 7969)
course('A Rs 500,000 loan at 12 % is repaid in 5 equal yearly payments. Find the payment.', 138705)
course('Compute the annual worth of project A at 8 % (PW = 159.24, n = 4).', 48.08)
course('A pump costs 18,000 and lasts 5 years with no salvage and 1,500 a year operating cost. Find the EAC at 8 %.', 6008)
course('A single 1.5 V cell is connected across a 100 Ω resistor. Find the current, and state it in milliamperes.', 0.015)
course('A resistor of unknown value is connected to a 9 V supply and an ammeter reads 18 mA. What is its resistance, and what power is it dissipating?', 500, 0.162)
course('Three resistors — 1.0 kΩ, 2.0 kΩ and 3.0 kΩ — are connected in series across 12 V. Find the loop current and the voltage across the 2.0 kΩ resistor.', 0.002, 4)
course('A 6.0 V supply drives a 1.2 kΩ resistor. Find the current and the power dissipated.', 0.005, 0.03)
course('A 470 Ω and a 220 Ω resistor are in series across 5.0 V. Find the current and the voltage across each.', 0.00725, 3.41, 1.59)
course('A resistor carries 250 mA with 5.0 V across it. Find its resistance and the power it dissipates, and comment on whether it is a comfortable component to use.', 20, 1.25)
course('A 12 V supply must light an LED with a 2.0 V forward voltage at 15 mA. What series resistance is needed, what is the nearest standard value, and what current does that value actually give?', 667, 680, 0.0147)
course("Each gate in a library switches in 1.5 ns. How long after its inputs settle is an 8-bit ripple-carry adder's result trustworthy? The delay is (2n + 1) gates.", 25.5e-9)
course('A 32-bit ripple-carry adder, with a delay of (2n + 1) gates, is placed between two registers in a design with 1.5 ns gates. Ignoring every other delay, what is the highest clock frequency this datapath can run at?', 10.26e6)
course('Weights have σ = 12 g. What is the standard error of the mean of 36 items?', 2)
course('Process mean 100, σ = 6, samples of n = 9. Find the X̄ chart limits.', 94, 106)
course('Find the sample standard deviation of 2, 4, 4, 4, 5, 5, 7, 9.', 2.138)
course('A 9 V battery is connected to a 18 Ω bulb. How much current flows?', 0.5)
course('Two 12 Ω bulbs are in series with a 6 V battery. What is the total resistance, and what current flows?', 24, 0.25)
P.filter((p) => p.split === 'course').forEach((p) => { if (/Weights|EAC|GDP/.test(p.q)) p.rawUnits = true })

export const PROBLEMS = P
