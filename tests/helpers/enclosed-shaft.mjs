// A circuit whose drawing is impossible at the given positions: four gearboxes of 90 degrees and their straight shafts close a square around J1, whose shaft
// goes to J2. With J2 outside, that shaft would have to cross another one, which is forbidden. The netlist is always valid.
// `load: true` adds R2 (another topology, so the drawing has to be routed again). The damper FR keeps the ring of gearboxes from being a rigid loop.
// `inside: true` puts J2 in the square, where it can be drawn. V1 / 10 ohm gives a current (AM) that tells which text was simulated.
export const enclosedShaft = ({ inside = false, volts = 10, positions = true, load = false } = {}) => `evlm 1
model eixo_cercado
  netlist
    G1 = gearbox(p=a, n=d, ratio=1, angle='90', B=0.01)
    G2 = gearbox(p=a, n=b, ratio=1, angle='90')
    G3 = gearbox(p=c, n=e, ratio=1, angle='90', B=0.01)
    G4 = gearbox(p=c, n=b, ratio=1, angle='90')
    FR = friction(p=d, n=e, B=0.01)
    J1 = inertia(p=s, J=0.1)
    J2 = inertia(p=s, J=0.1)
    V1 = vdc(p=n1, n=gnd, V=${volts})
    AM = ammeter(p=n1, n=n2, i=ia)
    R1 = resistor(p=n2, n=gnd, R=10)
    P1 = probe(u=ia, name='i')
${load ? '    R2 = resistor(p=n2, n=gnd, R=1e6)\n' : ''}    GND1 = ground(p=gnd)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
${positions ? `  layout
    G1 = place(x=100, y=100, mirror=true)
    G2 = place(x=500, y=100)
    G3 = place(x=100, y=530, rot=180)
    G4 = place(x=500, y=530, rot=180, mirror=true)
    FR = place(x=50, y=290, rot=270, mirror=true)
    J1 = place(x=250, y=280)
    J2 = place(x=250, y=${inside ? 380 : 700})
    V1 = place(x=800, y=100, rot=90)
    AM = place(x=880, y=40)
    R1 = place(x=1000, y=100, rot=90)
    P1 = place(x=1000, y=260)
${load ? '    R2 = place(x=1100, y=100, rot=90)\n' : ''}  end
` : ''}end
`;
