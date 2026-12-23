// The formula sheet a student is allowed in the exam, given to the model by topic.
//
// A 1.7B model knows WHICH idea a problem needs far better than it remembers the exact formula: asked for an induction motor it
// says "slip" and then writes the air-gap power upside down. So the few lines a problem needs are put in front of it, already in
// the notation the calculator reads (lib/ai/worked.ts). SI units throughout; angles in radians; what a name means follows it.
// Textbook relations only, one entry per syllabus topic. formulas.test.mjs evaluates every line. Pure.

export interface Sheet { topic: string; about: RegExp; lines: string }

const S = (topic: string, about: RegExp, lines: string): Sheet => ({ topic, about, lines: lines.trim() })

/** Particular before general: earlier entries win a tie. */
export const SHEETS: Sheet[] = [
  // ── Circuits ──────────────────────────────────────────────────────────────
  S('Mesh analysis', /\bmesh(?:es)?\b|loop current/i, `
solve R1*I1 + Rs*(I1 - I2) = V1, R2*I2 + Rs*(I2 - I1) = -V2 for I1, I2 : clockwise mesh currents, R1 V1 only in the left mesh, R2 V2 only in the right, Rs shared, V2 opposes I2 : A
Is = I1 - I2 : current in the shared resistor : A`),
  S('Nodal analysis', /\bnod(?:e|es|al)\b|\bmillman/i, `
solve (Va - V1)/R1 + (Va - V2)/R2 + Va/R3 = 0 for Va : node voltage, V1 feeds the node through R1, V2 through R2, R3 goes to ground : V
I1 = (V1 - Va)/R1 : current in R1 : A
I2 = (V2 - Va)/R2 : current in R2 : A
I3 = Va/R3 : current in R3 : A`),
  S('Bridge circuit', /\bbridge\b(?![\s\S]*\b(?:rectif|wien|concrete|girder))|galvanometer|wheatstone/i, `
solve (Va - V)/R1 + Va/R2 + (Va - Vb)/Rg = 0, (Vb - V)/R3 + Vb/R4 + (Vb - Va)/Rg = 0 for Va, Vb : midpoint voltages, left arm R1 over R2, right arm R3 over R4 : V
Ig = (Va - Vb)/Rg : current in the branch between the midpoints : A
Ib = (V - Va)/R1 + (V - Vb)/R3 : total battery current : A
R4b = R2*R3/R1 : bottom right resistance that balances the bridge : ohm`),
  S('Thevenin and maximum power', /th[eé]venin|norton|maximum power transfer|open[- ]circuit voltage/i, `
Vth = V*R2/(R1 + R2) : open circuit voltage across R2 : V
Rth = R3 + R1*R2/(R1 + R2) : resistance seen with the source shorted, R3 in series with the output : ohm
IN = Vth/Rth : Norton current : A
Pmax = Vth^2/(4*Rth) : maximum power, when RL = Rth : W`),
  S('Series and parallel resistors', /\b(?:in|series|and|or) (?:series|parallel)\b|equivalent resistance|voltage divider|parallel (?:groups?|resist)/i, `
Rp = R1*R2/(R1 + R2) : two resistors in parallel : ohm
Req = Ra + Rp : series resistances add : ohm
I = V/Req : source current : A
Vp = I*Rp : voltage across a parallel group : V
I1 = Vp/R1 : current in one branch of the group : A
P = V*I : total power : W`),
  S('RC transient', /(?:capacitor|\brc\b)[\s\S]*(?:charg|time constant|initially|after|switch|dischar)/i, `
tau = R*C : time constant : s
I0 = V/R : initial current : A
v = V*(1 - exp(-t/tau)) : charging capacitor voltage at time t : V
t1 = -tau*log(1 - v1/V) : time to charge to v1 : s
vd = V0*exp(-t/tau) : discharging : V
W = 0.5*C*V^2 : energy stored : J`),
  S('RL transient', /(?:coil|inductor|inductance|\brl\b)[\s\S]*(?:suddenly|switch|time constant|rise|dc supply|after \d)/i, `
tau = L/R : time constant : s
If = V/R : final current : A
i = If*(1 - exp(-t/tau)) : current at time t : A
r0 = V/L : initial rate of rise of current : A/s
W = 0.5*L*If^2 : energy stored : J`),
  S('Transient of a series RLC circuit', /(?:rlc|(?=[\s\S]*\bl\s*=)(?=[\s\S]*\bc\s*=)|damping coefficient)[\s\S]*(?:t\s*=\s*0|switched|step|transient|damp|dc source|roots?)/i, `
alpha = R/(2*L) : damping coefficient : rad/s
w0 = 1/sqrt(L*C) : undamped natural frequency : rad/s
wd = sqrt(w0^2 - alpha^2) : damped frequency, only when alpha < w0 (underdamped) : rad/s
vpk = V*(1 + exp(-alpha*pi/wd)) : peak capacitor voltage after a dc step, underdamped : V
tp = pi/wd : time of the peak : s
s1 = -alpha + sqrt(alpha^2 - w0^2) : first root, only when alpha > w0 (overdamped) : 1/s
s2 = -alpha - sqrt(alpha^2 - w0^2) : second root, overdamped : 1/s
Rc = 2*sqrt(L/C) : critical resistance : ohm`),
  S('Series ac circuit', /impedance|power factor|reactance|\brlc\b|(?:coil|r\s*=|resistance)[\s\S]*\bhz\b/i, `
XL = 2*pi*f*L : inductive reactance : ohm
XC = 1/(2*pi*f*C) : capacitive reactance : ohm
Z = sqrt(R^2 + (XL - XC)^2) : impedance (leave XC out when there is no capacitor) : ohm
I = V/Z : current : A
pf = R/Z : power factor
P = I^2*R : active power : W
Q = I^2*(XL - XC) : reactive power : var
f0 = 1/(2*pi*sqrt(L*C)) : resonant frequency : Hz`),
  S('Power factor correction', /(?:raise|improve|correct)[\s\S]*power factor|power factor[\s\S]*(?:raise|improve|correct|to 0?\.\d)/i, `
P = I^2*R : active power, unchanged by the capacitor : W
Q1 = P*tan(acos(pf1)) : reactive power before : var
Q2 = P*tan(acos(pf2)) : reactive power after : var
C = (Q1 - Q2)/(2*pi*f*V^2) : capacitance in parallel : F`),
  S('Resonance', /resonan|quality factor|bandwidth of (?:the|a) (?:circuit|coil)/i, `
f0 = 1/(2*pi*sqrt(L*C)) : resonant frequency : Hz
Q = 2*pi*f0*L/R : quality factor
BW = R/(2*pi*L) : bandwidth : Hz
Vc = Q*V : capacitor voltage at resonance : V`),
  // ── Three-phase, power systems, machines ──────────────────────────────────
  S('Star load', /\bstar\b|\bwye\b/i, `
Vp = VL/sqrt(3) : phase voltage : V
Z = sqrt(R^2 + X^2) : impedance per phase : ohm
IL = Vp/Z : line current equals phase current : A
pf = R/Z : power factor
P = 3*IL^2*R : total active power : W
Q = 3*IL^2*X : total reactive power : var
S = 3*Vp*IL : total apparent power : VA`),
  S('Delta load', /\bdelta\b|\bmesh[- ]connected/i, `
Z = sqrt(R^2 + X^2) : impedance per phase : ohm
Ip = VL/Z : phase current, each phase has the full line voltage : A
IL = sqrt(3)*Ip : line current : A
pf = R/Z : power factor
P = 3*Ip^2*R : total active power : W
Q = 3*Ip^2*X : total reactive power : var
S = 3*VL*Ip : total apparent power : VA`),
  S('Short transmission line', /transmission line[\s\S]*(?:regulation|efficiency|sending|receiving|\bmw\b)/i, `
I = P/(sqrt(3)*VL*pf) : line current : A
Vr = VL/sqrt(3) : receiving-end phase voltage : V
sr = sin(acos(pf)) : sine of the load angle
Vs = sqrt((Vr*pf + I*R)^2 + (Vr*sr + I*X)^2) : sending-end phase voltage : V
VsL = sqrt(3)*Vs : sending-end line voltage : V
reg = (Vs - Vr)/Vr : regulation : %
eta = P/(P + 3*I^2*R) : efficiency : %`),
  S('Per-unit and fault level', /per[- ]unit|fault|short[- ]circuit (?:mva|level|current)/i, `
Xnew = Xold*Sbase/Srated : reactance changed to a new base, pu : pu
Xt = X1 + X2 : reactances in series up to the fault : pu
Sf = Sbase/Xt : fault level : VA
If = Sf/(sqrt(3)*VL) : fault current at that voltage : A`),
  S('Transformer', /transformer/i, `
a = V1/V2 : turns ratio
N1 = N2*V1/V2 : primary turns
I1 = S/V1 : full-load primary current : A
I2 = S/V2 : full-load secondary current : A
phi = V2/(4.44*f*N2) : peak flux : Wb
B = phi/A : peak flux density : T
x = 1 : load as a fraction of full load, 1 at full load
eta = x*S*pf/(x*S*pf + Pi + x^2*Pcu) : efficiency at fraction x of full load, Pi iron loss, Pcu full-load copper loss : %
xm = sqrt(Pi/Pcu) : fraction of full load for maximum efficiency`),
  S('DC motor', /\b(?:dc|shunt|series) (?:shunt |series )?motor|back e\.?m\.?f/i, `
If = V/Rf : shunt field current : A
Ia = IL - If : armature current of a shunt motor : A
Eb = V - Ia*Ra : back emf : V
Pm = Eb*Ia : mechanical power developed : W
T = Eb*Ia/(2*pi*N/60) : torque, N in rpm : N*m
Eb2 = V - Ia2*Ra : back emf at another load : V
N2 = N*Eb2/Eb : speed at another load, same flux : rpm`),
  S('DC generator', /\b(?:dc|shunt|lap|wave)[- \w]*generator|armature conductors/i, `
Eg = phi*Z*N*p/(60*A) : generated emf, p poles, A parallel paths (A = p for lap, A = 2 for wave), N in rpm : V
V = Eg - Ia*Ra : terminal voltage : V
Pg = Eg*Ia : electromagnetic power : W
T = Pg/(2*pi*N/60) : torque : N*m`),
  S('Induction motor, output known', /induction motor[\s\S]*(?:delivers|develops|output)/i, `
Ns = 120*f/p : synchronous speed, p poles : rpm
s = (Ns - N)/Ns : slip : %
fr = s*f : rotor frequency : Hz
Pm = Pout + Pfw : gross mechanical power, Pfw friction and windage : W
Pg = Pm/(1 - s) : air-gap power : W
Pcu = s*Pg : rotor copper loss : W
T = Pout/(2*pi*N/60) : shaft torque : N*m`),
  S('Induction motor, input known', /induction motor/i, `
Ns = 120*f/p : synchronous speed, p poles : rpm
N = Ns*(1 - s) : rotor speed : rpm
fr = s*f : rotor frequency : Hz
Pg = Pin - Ps : air-gap power, Ps stator losses : W
Pcu = s*Pg : rotor copper loss : W
Pm = Pg - Pcu : gross mechanical power : W
Pout = Pm - Pfw : shaft power, Pfw friction and windage : W
T = Pout/(2*pi*N/60) : shaft torque : N*m
eta = Pout/Pin : efficiency : %`),
  S('Synchronous machine', /synchronous (?:motor|generator|machine)|alternator/i, `
Ns = 120*f/p : speed : rpm
Ia = S/(sqrt(3)*VL) : armature current : A
Vp = VL/sqrt(3) : phase voltage : V
sp = sin(acos(pf)) : sine of the phase angle
E = sqrt((Vp*pf + Ia*Ra)^2 + (Vp*sp + Ia*Xs)^2) : induced emf per phase, lagging load : V
reg = (E - Vp)/Vp : regulation : %`),
  // ── Electronics ───────────────────────────────────────────────────────────
  S('Transistor with voltage-divider bias', /(?:voltage[- ]divider|potential[- ]divider)[\s\S]*(?:bias|\bbeta\b|β)|(?=[\s\S]*\bR1\b)(?=[\s\S]*\bRE\b)[\s\S]*β/i, `
Vth = VCC*R2/(R1 + R2) : Thevenin base voltage : V
Rth = R1*R2/(R1 + R2) : Thevenin base resistance : ohm
IB = (Vth - VBE)/(Rth + (beta + 1)*RE) : base current : A
IC = beta*IB : collector current : A
VCE = VCC - IC*RC - (beta + 1)*IB*RE : collector-emitter voltage, active region if above 0.2 V : V`),
  S('Transistor with fixed bias', /fixed bias|(?=[\s\S]*\bRB\b)[\s\S]*(?:β|beta|transistor)/i, `
IB = (VCC - VBE)/RB : base current : A
IC = beta*IB : collector current : A
VCE = VCC - IC*RC : collector-emitter voltage, active region if above 0.2 V : V
Isat = VCC/RC : collector saturation current, active region if IC is less : A`),
  S('Small-signal amplifier', /transconductance|small[- ]signal|voltage gain[\s\S]*(?:RC\b|collector)|rπ|r_?pi/i, `
gm = IC/VT : transconductance : S
rpi = beta/gm : base input resistance : ohm
Rin = rpi*RB/(rpi + RB) : input resistance with bias network RB : ohm
Ro = RC*RL/(RC + RL) : ac load : ohm
Av = -gm*Ro : voltage gain, emitter bypassed
Vo = abs(Av)*Vin : output amplitude : V`),
  S('MOSFET bias', /mosfet[\s\S]*(?:bias|vgs|drain current|K\b)/i, `
VG = VDD*R2/(R1 + R2) : gate voltage : V
solve ID = K*(VG - ID*RS - Vt)^2 for ID : drain current in saturation, take the root with VGS > Vt : A
VGS = VG - ID*RS : gate-source voltage : V
VDS = VDD - ID*(RD + RS) : drain-source voltage : V`),
  S('Zener regulator', /zener/i, `
Is = (Vs - Vz)/Rs : supply current : A
IL = Vz/RL : load current : A
Iz = Is - IL : zener current : A
Pz = Vz*Iz : zener power : W
RLmin = Vz/Is : smallest load that still regulates (zener current zero) : ohm`),
  S('Bridge rectifier', /rectif/i, `
Vm = sqrt(2)*Vrms : peak secondary voltage : V
Vp = Vm - 2*VD : peak load voltage, two diodes conduct in a bridge (one in half-wave) : V
Vdc = 2*Vp/pi : average, full wave (Vp/pi for half wave) : V
Idc = Vdc/RL : average load current : A
Vr = Vp/(2*f*RL*C) : peak-to-peak ripple with capacitor, full wave (f instead of 2*f for half wave) : V`),
  S('Inverting amplifier', /inverting (?:op|amp)|(?:op-?amp)[\s\S]*(?:feedback|gain)/i, `
Av = -Rf/R1 : inverting gain (1 + Rf/R1 for non-inverting)
AdB = 20*log10(abs(Av)) : gain : dB
Vo = Av*Vin : output : V
Iin = Vin/R1 : input current : A
Vmax = Vsat/abs(Av) : largest input before clipping : V`),
  S('Summing amplifier', /summing/i, `
I1 = V1/R1 : current from input 1, the summing point is at 0 V : A
If = I1 + I2 + I3 : feedback current is the sum : A
Vo = -If*Rf : output : V`),
  S('First-order filter', /(?:low|high)[- ]pass|cut-?off/i, `
R = 1/(2*pi*fc*C) : resistance for cut-off fc : ohm
r = f/fc : frequency ratio
H = 1/sqrt(1 + r^2) : low-pass gain (r/sqrt(1 + r^2) for high-pass)
HdB = 20*log10(H) : gain : dB
ph = -atan(r) : low-pass phase : deg
Vo = H*Vin : output amplitude : V`),
  S('Oscillators', /oscillator/i, `
R = 1/(2*pi*f*C) : Wien bridge frequency resistor : ohm
A = 3 : gain a Wien bridge needs, its network passes 1/3
Rf = (A - 1)*R1 : feedback resistance of the non-inverting amplifier : ohm
b = 1/A : attenuation of the network at that frequency
fps = 1/(2*pi*sqrt(6)*Rps*C) : RC phase-shift oscillator, gain 29 : Hz`),
  S('Buck converter', /\bbuck\b|step-?down (?:chopper|converter)/i, `
D = Vo/Vin : duty ratio
R = Vo/Io : load resistance : ohm
dI = (Vin - Vo)*D/(f*L) : inductor ripple, peak to peak : A
Ipk = Io + dI/2 : peak inductor current : A
Iin = D*Io : average input current : A
Lb = (1 - D)*R/(2*f) : inductance at the edge of continuous conduction : H
dV = dI/(8*f*C) : output ripple : V`),
  S('Boost converter', /\bboost\b|step-?up (?:chopper|converter)/i, `
Vo = Vin/(1 - D) : output voltage : V
Io = Vo/R : output current : A
IL = Io/(1 - D) : average inductor current : A
dI = Vin*D/(f*L) : inductor ripple : A
dV = Io*D/(f*C) : output ripple : V`),
  S('Data converters', /\b(?:dac|adc)\b|digital[- ]to[- ]analog|analog[- ]to[- ]digital|\br-?2r\b/i, `
q = Vref/2^n : resolution, one step : V
Vfs = Vref*(2^n - 1)/2^n : full-scale output : V
Vo = q*code : output, code as a decimal number (write 1011 as 8+0+2+1) : V
pr = 1/(2^n - 1) : resolution as a share of full scale : %`),
  // ── Structures ────────────────────────────────────────────────────────────
  S('Simply supported beam', /simply supported/i, `
RB = (w*L^2/2 + P*a)/L : right reaction, uniform load w over span L, point load P at a from the left : N
RA = w*L + P - RB : left reaction : N
x = (RA - P)/w : zero shear beyond the point load (x = RA/w if that is less than a) : m
M = RA*x - P*(x - a) - w*x^2/2 : maximum bending moment, at zero shear : N*m
Mc = w*L^2/8 + Pc*L/4 : maximum moment with a central point load Pc : N*m
y1 = 5*w*L^4/(384*E*I) : central deflection of the uniform load : m
y2 = Pc*L^3/(48*E*I) : central deflection of a central load : m`),
  S('Cantilever', /cantilever/i, `
M = w*L^2/2 + P*L : moment at the fixed end, uniform load w, end load P : N*m
I = b*h^3/12 : second moment of area, rectangle b wide and h deep : m^4
sigma = M*(h/2)/I : maximum bending stress : Pa
y = w*L^4/(8*E*I) + P*L^3/(3*E*I) : deflection at the free end : m`),
  S('Shaft in torsion', /\bshaft\b[\s\S]*(?:rpm|torque|twist|shear)|torsion/i, `
T = P/(2*pi*N/60) : torque, N in rpm : N*m
d = (16*T/(pi*tau))^(1/3) : smallest solid diameter for shear stress tau : m
taua = 16*T/(pi*da^3) : actual shear stress for diameter da : Pa
J = pi*da^4/32 : polar second moment (pi*(do^4 - di^4)/32 hollow) : m^4
theta = T*L/(G*J) : angle of twist : deg`),
  S('Principal stresses', /principal (?:stress|plane)|mohr|σ_?x/i, `
c = (sx + sy)/2 : centre of Mohr's circle, compression is negative : Pa
R = sqrt(((sx - sy)/2)^2 + txy^2) : radius, the maximum shear stress : Pa
s1 = c + R : major principal stress : Pa
s2 = c - R : minor principal stress : Pa
thp = 0.5*atan2(2*txy, sx - sy) : angle of the principal plane : deg`),
  S('Column buckling', /buckl|euler (?:load|critical)|slender|column[\s\S]*pinned/i, `
I = pi*(do^4 - di^4)/64 : second moment of area, hollow circle (di = 0 when solid) : m^4
A = pi*(do^2 - di^2)/4 : area : m^2
k = sqrt(I/A) : radius of gyration : m
sl = Le/k : slenderness ratio, Le = L pinned, L/2 fixed both ends, 2*L fixed-free
Pcr = pi^2*E*I/Le^2 : Euler load : N
Ps = Pcr/FS : safe load : N`),
  S('Thin pressure vessel', /(?:thin|boiler|cylindrical|spherical)[\s\S]*(?:shell|vessel|hoop)|hoop stress/i, `
sh = p*d/(2*t) : hoop stress : Pa
sl = p*d/(4*t) : longitudinal stress : Pa
tm = (sh - sl)/2 : maximum in-plane shear stress : Pa
dd = d*(sh - nu*sl)/E : increase in diameter : m`),
  S('Reinforced concrete beam (IS 456)', /reinforced|\bIS ?456|\bM ?20\b|fe ?415/i, `
Ast = n*pi*db^2/4 : steel area, n bars of diameter db (fck and fy in MPa: M20 is 20 MPa, Fe415 is 415 MPa) : mm2
xu = 0.87*fy*Ast/(0.36*fck*b) : neutral axis depth : mm
xum = 0.48*d : limiting depth for Fe415 (0.53 Fe250, 0.46 Fe500) : mm
Mu = 0.87*fy*Ast*(d - 0.42*xu) : moment of resistance when xu < xum : kN*m`),
  S('Earth pressure', /retaining wall|earth pressure|rankine theory/i, `
Ka = (1 - sin(phi))/(1 + sin(phi)) : active coefficient (invert it for passive)
pb = Ka*(g*H + q) : pressure at the base, g unit weight, q surcharge : Pa
P1 = Ka*g*H^2/2 : thrust of the soil per metre, acts at H/3 : N
P2 = Ka*q*H : thrust of the surcharge, acts at H/2 : N
Pa = P1 + P2 : total thrust : N
y = (P1*H/3 + P2*H/2)/Pa : height of the thrust above the base : m`),
  S('Triangular truss', /truss/i, `
RA = W/2 : reaction, load at the apex of a symmetric truss : N
th = 60 deg : slope of the members, 60 deg when equilateral
Fs = RA/sin(th) : force in a sloping member, compression : N
Fb = RA/tan(th) : force in the bottom member, tension : N
ss = Fs/A : stress in a sloping member : Pa
sb = Fb/A : stress in the bottom member : Pa
dl = Fb*L/(A*E) : extension of the bottom member : m`),
  // ── Dynamics ──────────────────────────────────────────────────────────────
  S('Block on an incline with a hanging mass', /(?:incline|slope|ramp)[\s\S]*(?:pulley|hanging)|(?:pulley|hanging)[\s\S]*(?:incline|slope|ramp)/i, `
a = (m2*g - m1*g*sin(th) - mu*m1*g*cos(th))/(m1 + m2) : acceleration, m2 hangs, m1 on the slope : m/s2
T = m2*(g - a) : cord tension : N
v = sqrt(2*a*s) : speed after a distance s from rest : m/s`),
  S('Masses over a pulley', /pulley|atwood/i, `
I = 0.5*M*r^2 : moment of inertia of a disc pulley (0 when massless) : kg*m2
a = (m1 - m2)*g/(m1 + m2 + I/r^2) : acceleration, m1 heavier : m/s2
T1 = m1*(g - a) : tension on the heavier side : N
T2 = m2*(g + a) : tension on the lighter side : N
v = sqrt(2*a*h) : speed after falling h from rest : m/s`),
  S('Block on an incline', /incline|slope\b|ramp/i, `
Fn = m*g*cos(th) : normal force : N
Ff = mu*Fn : friction : N
a = g*(sin(th) - mu*cos(th)) : acceleration down the slope : m/s2
v = sqrt(2*a*s) : speed after a distance s : m/s`),
  S('Projectile', /projectile|(?:fired|thrown|launched|kicked)[\s\S]*(?:°|deg|angle|horizontal)/i, `
vx = v*cos(th) : horizontal velocity : m/s
vy = v*sin(th) : vertical velocity : m/s
H = h + vy^2/(2*g) : greatest height above the ground, launched from height h : m
t = (vy + sqrt(vy^2 + 2*g*h))/g : time of flight : s
R = vx*t : horizontal range : m
vi = sqrt(v^2 + 2*g*h) : speed at impact : m/s`),
  S('Forced vibration', /(?:harmonic|exciting|driven)[\s\S]*(?:force|rad\/s)|steady[- ]state amplitude|frequency ratio/i, `
wn = sqrt(k/m) : natural frequency : rad/s
z = c/(2*sqrt(k*m)) : damping ratio
r = w/wn : frequency ratio
X = (F/k)/sqrt((1 - r^2)^2 + (2*z*r)^2) : steady-state amplitude : m
ph = atan2(2*z*r, 1 - r^2) : phase lag : deg`),
  S('Damped free vibration', /damp(?:er|ing|ed)[\s\S]*(?:spring|stiffness)|spring[\s\S]*damp|logarithmic decrement/i, `
wn = sqrt(k/m) : undamped natural frequency : rad/s
cc = 2*sqrt(k*m) : critical damping coefficient : N*s/m
z = c/cc : damping ratio
wd = wn*sqrt(1 - z^2) : damped natural frequency : rad/s
dl = 2*pi*z/sqrt(1 - z^2) : logarithmic decrement`),
  S('Impact and momentum', /collid|collision|lock together|impact lasts|momentum/i, `
note Take the first direction as positive: a body moving the other way has a negative velocity, so given u2 = -5 m/s, not 5.
v = (m1*u1 + m2*u2)/(m1 + m2) : common velocity after they lock : m/s
dE = 0.5*m1*u1^2 + 0.5*m2*u2^2 - 0.5*(m1 + m2)*v^2 : kinetic energy lost : J
F = m1*(u1 - v)/t : average force during the impact : N`),
  S('Rotation of a rigid body', /flywheel|radius of gyration|angular acceleration/i, `
I = m*k^2 : moment of inertia, k radius of gyration : kg*m2
al = T/I : angular acceleration : rad/s2
w = al*t : angular speed from rest : rad/s
N = w*60/(2*pi) : the same in rpm : rpm
KE = 0.5*I*w^2 : kinetic energy : J
rev = 0.5*al*t^2/(2*pi) : revolutions turned`),
  S('Pendulum', /pendulum/i, `
T = 2*pi*sqrt(L/g) : small-angle period : s
v = sqrt(2*g*L*(1 - cos(th))) : speed at the lowest point : m/s
Tb = m*g*(3 - 2*cos(th)) : tension at the lowest point : N
T0 = m*g*cos(th) : tension at release : N`),
  S('Spring launch and friction', /spring[\s\S]*(?:pressed|compressed|released|friction)/i, `
E = 0.5*k*x^2 : energy stored : J
v = sqrt(k*x^2/m) : speed leaving the spring : m/s
a = mu*g : deceleration on a rough floor : m/s2
s = v^2/(2*a) : distance slid before stopping : m`),
  S('Motion in a circle', /curve of radius|banking|centripetal|circular (?:path|motion)/i, `
a = v^2/r : centripetal acceleration : m/s2
F = m*v^2/r : force needed : N
Fm = mu*m*g : greatest friction force : N
vm = sqrt(mu*g*r) : maximum safe speed on the flat : m/s
th = atan(v^2/(r*g)) : banking angle needing no friction : deg`),
  // ── Thermal ───────────────────────────────────────────────────────────────
  S('Otto cycle', /\botto\b/i, `
T2 = T1*r^(ga - 1) : temperature after compression : K
T3 = T2 + q/cv : maximum temperature, q heat added per kg : K
eta = 1 - r^(1 - ga) : thermal efficiency : %
w = eta*q : net work per kg : J/kg`),
  S('Diesel cycle', /diesel cycle/i, `
T2 = T1*r^(ga - 1) : temperature after compression : K
T3 = rc*T2 : after heat addition at constant pressure, rc cut-off ratio : K
eta = 1 - (rc^ga - 1)/(r^(ga - 1)*ga*(rc - 1)) : thermal efficiency : %`),
  S('Brayton cycle', /brayton|gas[- ]turbine/i, `
T2 = T1*rp^((ga - 1)/ga) : compressor outlet temperature : K
T4 = T3/rp^((ga - 1)/ga) : turbine exhaust temperature : K
wc = cp*(T2 - T1) : compressor work : J/kg
wt = cp*(T3 - T4) : turbine work : J/kg
wn = wt - wc : net work : J/kg
bwr = wc/wt : back work ratio
eta = wn/(cp*(T3 - T2)) : thermal efficiency : %`),
  S('Rankine cycle', /rankine(?! theory)|steam[\s\S]*turbine/i, `
wt = h1 - h2 : turbine work : J/kg
wp = v*(p1 - p2) : pump work : J/kg
q = h1 - h3 - wp : heat added, h3 leaving the condenser : J/kg
eta = (wt - wp)/q : thermal efficiency : %
m = P/(wt - wp) : steam flow for a net power P : kg/s`),
  S('Refrigeration', /refrigerat|heat pump|\bcop\b/i, `
Tk = Tc + 273 : kelvin from degrees Celsius : K
COPc = TL/(TH - TL) : Carnot COP of a refrigerator, kelvin (TH/(TH - TL) for a heat pump)
COP = f*COPc : actual COP
W = QL/COP : power input : W
QH = QL + W : heat rejected : W
tons = QL/3517 : tons of refrigeration : ton`),
  S('Heat through a wall', /\bwall\b[\s\S]*(?:insulat|brick|w\/m|k =)|overall heat transfer/i, `
U = 1/(1/h1 + L1/k1 + L2/k2 + 1/h2) : overall coefficient, all resistances in series : W/m2K
q = U*(Ti - To) : heat flux : W/m2
Q = q*A : heat loss : W
Ts = Ti - q/h1 : inside surface temperature : degC`),
  S('Heat exchanger', /heat exchanger|log(?:arithmic)? mean/i, `
Q = mh*ch*(Th1 - Th2) : heat given by the hot fluid : W
Tc2 = Tc1 + Q/(mc*cc) : cold fluid outlet : degC
d1 = Th1 - Tc2 : temperature difference at the hot end, counter-flow (Th1 - Tc1 parallel) : K
d2 = Th2 - Tc1 : at the cold end, counter-flow (Th2 - Tc2 parallel) : K
LMTD = (d1 - d2)/log(d1/d2) : log mean temperature difference : K
A = Q/(U*LMTD) : area : m2`),
  S('Isothermal process', /isothermal/i, `
V1 = m*R*T/p1 : initial volume : m3
V2 = m*R*T/p2 : final volume : m3
W = m*R*T*log(p1/p2) : work done : J
Q = W : heat transferred, internal energy does not change : J
dS = m*R*log(p1/p2) : change in entropy : J/K`),
  S('Adiabatic process', /adiabatic|isentropic/i, `
T2 = T1*(p2/p1)^((ga - 1)/ga) : final temperature : K
W = m*cv*(T1 - T2) : work done by the gas : J`),
  // ── Fluids ────────────────────────────────────────────────────────────────
  S('Pipe flow and pumping', /\bpipe\b/i, `
V = Q/(pi*D^2/4) : velocity : m/s
Re = V*D/nu : Reynolds number
hf = f*L*V^2/(2*g*D) : friction head, Darcy factor f : m
H = hs + hf : head the pump supplies, hs lift : m
P = 1000*g*Q*H/eta : pump power : W`),
  S('Venturimeter', /venturi|orifice meter/i, `
h = x*(Sm - 1) : head of water for manometer reading x of mercury, Sm = 13.6 : m
A1 = pi*D1^2/4 : inlet area : m2
A2 = pi*D2^2/4 : throat area : m2
Q = Cd*A1*A2*sqrt(2*g*h)/sqrt(A1^2 - A2^2) : discharge : m3/s
V1 = Q/A1 : inlet velocity : m/s
V2 = Q/A2 : throat velocity : m/s`),
  S('Open channel', /channel[\s\S]*(?:manning|slope)|manning/i, `
A = b*y : area, rectangular : m2
Pw = b + 2*y : wetted perimeter : m
Rh = A/Pw : hydraulic radius : m
V = Rh^(2/3)*sqrt(S)/n : Manning velocity : m/s
Q = V*A : discharge : m3/s
Fr = V/sqrt(g*y) : Froude number, subcritical below 1`),
  S('Pelton wheel', /pelton/i, `
Vj = Cv*sqrt(2*g*H) : jet velocity : m/s
u = phi*Vj : bucket speed (phi*sqrt(2*g*H) if the ratio is to spouting velocity) : m/s
D = 60*u/(pi*N) : runner diameter : m
dj = sqrt(4*Q/(pi*Vj)) : jet diameter : m
P = eta*1000*g*Q*H : shaft power : W`),
  S('Force on a submerged surface', /\bgate\b[\s\S]*(?:water|submerged)|hydrostatic|centre of pressure/i, `
hc = h0 + b/2 : depth of the centroid, top edge at depth h0, height b : m
A = b*bw : area, height b, width bw : m2
F = rg*hc*A : force, rg = 9810 N/m3 for water : N
Ig = bw*b^3/12 : second moment of area : m4
hp = hc + Ig/(A*hc) : centre of pressure : m
M = F*(hp - h0) : moment about the top edge : N*m`),
  // ── Control, communication, waves, fields ─────────────────────────────────
  S('Stability by Routh-Hurwitz', /routh|range of k/i, `
note 1 + G(s) = 0 gives the characteristic equation: for G = K/(s(s + a)(s + b)) it is s^3 + (a + b)*s^2 + a*b*s + K = 0
c2 = a + b : coefficient of s^2
c1 = a*b : coefficient of s
Kmax = c2*c1 : stable for 0 < K < Kmax
w = sqrt(c1) : frequency of oscillation at the limit : rad/s
Kv = K/(a*b) : velocity error constant : 1/s`),
  S('Second-order response', /overshoot|damping ratio|settling|second[- ]order|unity[- ]feedback/i, `
wn = sqrt(K) : natural frequency, G = K/(s*(s + a)) with unity feedback : rad/s
z = a/(2*wn) : damping ratio
Mp = exp(-pi*z/sqrt(1 - z^2)) : overshoot : %
tp = pi/(wn*sqrt(1 - z^2)) : peak time : s
ts = 4/(z*wn) : 2% settling time : s
Kv = K/a : velocity error constant : 1/s`),
  S('Amplitude modulation', /\bam\b[\s\S]*(?:modulat|carrier|transmitter)|sideband|modulation index/i, `
Pt = Pc*(1 + m^2/2) : total power : W
Ps = Pc*m^2/4 : power in each sideband : W
eta = m^2/(2 + m^2) : transmission efficiency : %
BW = 2*fm : bandwidth : Hz
fu = fc + fm : upper sideband : Hz
fl = fc - fm : lower sideband : Hz`),
  S('Pulse code modulation', /\bpcm\b|quanti[sz]ation|nyquist rate|sampled at/i, `
fn = 2*fm : Nyquist rate : Hz
L = 2^n : quantisation levels
Rb = n*fs : bit rate : bit/s
SQ = 6.02*n + 1.76 : signal to quantisation noise, full-scale sine : dB
Rt = N*Rb : N channels multiplexed : bit/s`),
  S('Channel capacity', /shannon|channel capacity|signal-to-noise/i, `
snr = 10^(SNRdB/10) : signal-to-noise ratio as a number
C = B*log2(1 + snr) : Shannon capacity : bit/s
M = 2^(Rb/(2*B)) : signal levels for bit rate Rb by Nyquist
sm = 2^(Rs/B) - 1 : smallest ratio for bit rate Rs
smdB = 10*log10(sm) : the same : dB`),
  S('Transmission line, high frequency', /transmission line|standing wave|reflection coefficient|\bswr\b/i, `
G = (ZL - Z0)/(ZL + Z0) : reflection coefficient
SWR = (1 + abs(G))/(1 - abs(G)) : standing wave ratio
RL = -20*log10(abs(G)) : return loss : dB
lam = v/f : wavelength : m
Zq = Z0^2/ZL : input impedance of a quarter-wave length : ohm`),
  S('Plane wave', /plane wave|intrinsic impedance/i, `
v = 3e8/sqrt(er*mr) : phase velocity : m/s
lam = v/f : wavelength : m
et = 377*sqrt(mr/er) : intrinsic impedance : ohm
H = E/et : magnetic field amplitude : A/m
S = E^2/(2*et) : average power density : W/m2`),
  S('Parallel-plate capacitor', /parallel[- ]plate|plates? of area/i, `
C = 8.854e-12*er*A/d : capacitance : F
Q = C*V : charge : C
E = V/d : electric field : V/m
W = 0.5*C*V^2 : energy : J
F = W/d : force between the plates : N`),
  S('Magnetic circuit', /iron ring|reluctance|magnetic circuit|mean length|toroid/i, `
H = N*I/l : field strength : A/m
B = 4e-7*pi*mr*H : flux density : T
Rm = l/(4e-7*pi*mr*A) : reluctance : 1/H
ph = B*A : flux : Wb
L = N^2/Rm : inductance : H`),
  S('Charge in a magnetic field', /(?:proton|electron|charge|particle)[\s\S]*magnetic field|cyclotron/i, `
F = q*v*B : magnetic force : N
r = m*v/(q*B) : radius of the path : m
T = 2*pi*m/(q*B) : period : s
f = 1/T : cyclotron frequency : Hz
KE = 0.5*m*v^2/1.6e-19 : kinetic energy : eV`),
  S('Refraction through a slab', /refract|critical angle|glass slab|snell/i, `
n1 = 1 : index of the first medium, 1 for air
th2 = asin(sin(th1)*n1/n2) : angle of refraction : deg
v = 3e8/n2 : speed of light in the medium : m/s
s = t*sin(th1 - th2)/cos(th2) : sideways shift, thickness t : m
thc = asin(n1/n2) : critical angle, from the denser side : deg`),
  S('Thin lens', /\blens\b|focal length/i, `
v = u*f/(u - f) : image distance, object u outside a converging lens of focal length f : m
m = v/u : magnification, real and inverted when u > f
hi = m*ho : image height : m
D = 1/f : power, f in metres : 1/m`),
  S('Double slit', /double[- ]slit|fringe/i, `
b = lam*D/d : fringe spacing : m
y = n*lam*D/d : distance of bright fringe n : m
th = lam/d : angular fringe width : deg
bw = b/n1 : spacing in a medium of index n1 : m`),
  // ── Economics and computing ───────────────────────────────────────────────
  S('Loan instalments', /loan|instal?ment|\bemi\b/i, `
i = rate/12 : interest per month : %
ie = (1 + i)^12 - 1 : effective annual rate : %
A = P*i/(1 - (1 + i)^(-n)) : monthly instalment : Rs
It = A*n - P : total interest : Rs
I1 = P*i : interest in the first instalment : Rs`),
  S('Present worth', /present worth|net present|\bnpv\b|salvage|annual worth|interest rate/i, `
pa = (1 - (1 + i)^(-n))/i : series present worth factor
PWa = A*pa : present worth of the yearly amount : Rs
PWs = S*(1 + i)^(-n) : present worth of the salvage : Rs
NPV = PWa + PWs - P : net present worth, accept when positive : Rs
AW = NPV/pa : equivalent annual worth : Rs`),
  S('Processor performance', /\bcpi\b|\bmips\b|clock cycles?|\b\d cycles?/i, `
CPI = f1*c1 + f2*c2 + f3*c3 : average cycles per instruction, f are fractions
t = IC*CPI/fc : execution time, IC instructions, fc clock : s
MIPS = fc/(CPI*10^6) : million instructions per second
S = CPIold/CPInew : speed-up, same clock and program
si = mi*pen : stall cycles per instruction from instruction fetches, mi miss rate, pen penalty
sd = fd*md*pen : from data accesses, fd share of instructions that access data
CPIe = CPIb + si + sd : effective CPI`),
  S('Cache addressing', /set-?associative|direct[- ]mapped|\btag\b[\s\S]*\bindex\b|\bcache\b[\s\S]*blocks?/i, `
nb = size/block : number of blocks, sizes in bytes (1 KB = 1024)
ns = nb/ways : number of sets
ob = log2(block) : offset bits
ib = log2(ns) : index bits
tb = 32 - ob - ib : tag bits
set = mod(floor(addr/block), ns) : set of an address`),
  S('Subnetting', /subnet|\/2\d\b|prefix length/i, `
nb = ceil(log2(ns)) : bits borrowed for ns subnets
px = p0 + nb : new prefix length
n = 2^nb : subnets available
h = 2^(32 - px) - 2 : usable hosts in each
bs = 2^(32 - px) : block size, subnet k starts at (k - 1)*bs`),
]

/** The entries for this problem, best first, no more than `max` lines long. */
export function sheetFor(question: string, maxLines = 22): Sheet[] {
  const out: Sheet[] = []
  let used = 0
  for (const s of SHEETS) {
    if (!s.about.test(question)) continue
    const n = s.lines.split('\n').length
    if (out.length && used + n > maxLines) continue
    out.push(s)
    used += n
    if (out.length === 3) break
  }
  return out
}
