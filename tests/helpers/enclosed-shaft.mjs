// A circuit whose drawing is impossible at the given positions: the straight shaft of J3 and J4 (net `b`) passes below J1, whose own shaft goes to J2 (net `s`).
// With J2 below that shaft (`inside: false`), one of them would have to cross the other, and without a gearbox no shaft may turn. The netlist is always valid.
// `inside: true` puts J2 above it, where everything can be drawn. `load: true` adds R2 (another topology, so the drawing has to be routed again).
// V1 / 10 ohm gives a current (AM) that tells which text was simulated. `wires`: the text of a section `wires`.
// `region`: 'rms' adds a SEP region of RMS dynamics; `scenarios`: two scenarios of the time step.
export const enclosedShaft = ({ inside = false, volts = 10, positions = true, load = false, wires = '', region = false, scenarios = false } = {}) => `evlm 1
model eixo_cercado
  parameters
    Rx = param(10)
  end
  netlist
    J1 = inertia(p=s, J=0.1)
    J2 = inertia(p=s, J=0.1)
    J3 = inertia(p=b, J=0.1)
    J4 = inertia(p=b, J=0.1)
    V1 = vdc(p=n1, n=gnd, V=${volts})
    AM = ammeter(p=n1, n=n2, i=ia)
    R1 = resistor(p=n2, n=gnd, R=Rx)
    P1 = probe(u=ia, name='i')
${load ? '    R2 = resistor(p=n2, n=gnd, R=1e6)\n' : ''}    GND1 = ground(p=gnd)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
${scenarios ? `  scenarios
    base = scenario(label='Base', values={Rx: 10})
    dobro = scenario(label='Dobro', values={Rx: 20})
  end
` : ''}${positions ? `  layout
    J1 = place(x=300, y=160, rot=270)
    J2 = place(x=340, y=${inside ? 260 : 500}, rot=90)
    J3 = place(x=160, y=400, mirror=true)
    J4 = place(x=500, y=400)
    V1 = place(x=800, y=100, rot=90)
    AM = place(x=880, y=40)
    R1 = place(x=1000, y=100, rot=90)
    P1 = place(x=1000, y=260)
${load ? '    R2 = place(x=1100, y=100, rot=90)\n' : ''}  end
${wires}` : ''}${region ? `  drawings
    SEP1 = sep_region(x=700, y=0, width=500, height=400, mode='rms', analysis='rms-dynamics')
  end
` : ''}end
`;
// A straight shaft from J1 to J2 at y = 220 and, above it, a resistor R fed by V (with or without the wires in the text): `ry` moves R, to the other side of the shaft for instance; `gear` puts a gearbox in the place of J2.
export const shaftAndWire = ({ ry = 0, wires = true, jy = 200, gear = false } = {}) => `evlm 1
model eixo_e_fio
  netlist
    J1 = inertia(p=s, J=0.1)
    J2 = ${gear ? 'gearbox(p=s, n=s2, ratio=1)' : 'inertia(p=s, J=0.1)'}
${gear ? '    J3 = inertia(p=s2, J=0.1)\n' : ''}    V = vdc(p=a, n=gnd, V=1)
    R = resistor(p=a, n=gnd, R=1)
    G1 = ground(p=gnd)
    G2 = ground(p=gnd)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
  layout
    J1 = place(x=100, y=${jy}, mirror=true)
    J2 = place(x=600, y=${gear ? 190 : 200})
${gear ? '    J3 = place(x=760, y=200)\n' : ''}    V = place(x=200, y=0)
    R = place(x=400, y=${ry})
    G1 = place(x=300, y=60)
    G2 = place(x=500, y=60)
  end
${wires ? `  wires
    W1 = wire(J1.p, J2.p)
${gear ? '    W5 = wire(J2.n, J3.p)\n' : ''}    W2 = wire(V.p, R.p, via=[200 -40; 400 -40])
    W3 = wire(V.n, G1.p, via=[320 20])
    W4 = wire(R.n, G2.p, via=[520 20])
  end
` : ''}end
`;
