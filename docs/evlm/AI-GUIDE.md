# Writing `.evlm` models: guide for AIs

Short English guide for AIs that write EEVL models. The complete reference (in Portuguese) is [README.md](README.md); the grammar is in
[GRAMATICA.md](GRAMATICA.md). When this guide and the reference differ, the reference wins. Working examples to imitate are in
[examples/buck_interleaved.evlm](examples/buck_interleaved.evlm) and its neighbours.

## Workflow

1. Read the [reference](README.md), sections 1 (golden rules), 2 (file structure) and 5 (minimal example).
2. Look up each component in the catalog (`catalog.json`, or the `evlm.catalog` tool of AI Connection): pin names, parameters, units.
3. Write the model, **including `checks`** (proof that the model does what it promises).
4. Validate before simulating: `node scripts/evlm.mjs validate model.evlm` (or the `evlm.validate` tool). Every problem comes with a code,
   line, column and a suggested fix. Fix all errors (`E…`); read the warnings (`W…`).
5. Simulate and check: `node scripts/evlm.mjs check model.evlm`, or `evlm.simulate`.

## Rules that matter most

- A file starts with `evlm 1`, then `model name … end`. Every line is `name = type(arguments)`.
- Use **named pins** in the netlist: `R1 = resistor(p=a, n=gnd, R=1e3)`. Never positional.
- A net name (`a`, `vo`, `n1`) joins the pins that use it. `gnd` and `0` are the electrical reference. Net names are written without quotes;
  only free text and file names are quoted (`label='Gain'`).
- Values are EEVL Scripts expressions: `1e3` (not `10k`), `[1 2; 3 4]`, `sqrt(2)`, `Rs*2`. Every list uses square brackets.
- Code goes in fences (`` ```evls init|functions|post ``, `` ```c NAME ``). Never write numbers that are parameters inside the code; pass
  them by name (`args=[Kp, Ki, Ts]`).
- Comments start with `%`. Sections close with `end`.
- Do **not** write `layout`, `wires` or `drawings` for ordinary circuits: the page places and routes the drawing and the user saves it.
  Never invent `sha256=` hashes or base64 blobs, and never put tokens in a file.
- Write only what defines the simulation: `ports`, `parameters`, scripts, `netlist`, `simulation`, `checks` (and `requirements`,
  `analysis` if needed).

## Warnings the validator gives about wiring

| Code | Meaning |
|---|---|
| W202 | A net connects a single terminal (probably a typo in a net name). |
| E110 | An electrical island has no reference (`gnd`) or port. |
| W214 | A loop of ideal voltage sources (parallel or in a ring). Add a series resistance or drop a source. |
| W215 | A net with only ideal current sources (in series, or a single one). Give the current a path, such as a resistor. |

## Power systems (SEP) region

The SEP region (`sep_region`) groups components of a power network drawn as a single-line diagram. It is a line of `drawings`; the
netlist stays the source of the electrical connections. Details: [README.md](README.md) ("Região SEP" and "Bases e zonas"), [PROPOSTA-REGIAO-SEP.md](PROPOSTA-REGIAO-SEP.md).

```
drawings
  SEP1 = sep_region(label='Network A', mode=steady, f_nom=60, S_base=100e6, V_base=230e3, phases=three,
                    anchor='G.p', members=['G', 'T1', 'L1', 'LD1'], x=40, y=60)
end
```

- `members` lists components **by name**; membership is never inferred from position. A component belongs to at most one region, and
  regions do not nest.
- `mode`: `steady` (power flow), `rms` or `emt`. `V_base` is the **line** voltage in volts; `S_base` is the system power base.
- `anchor='Component.pin'` names the starting bus; its base is the region's `V_base`. Bases propagate through transformers by the
  nominal ratio (`n1..n3`, `conn1..conn3`). Manual bases: `bases=['R3.p=13.8e3']`; decisions for a conflicting zone: `base_decisions=[…]`.
  Diagnostics: E121, E122, W207, W208.
- **Power connections inside a region are made only at a bus (barra).** Lines, transformers, sources, loads and faults connect to a bus
  net (or a conductor of a grouped bus, `p=bus.A` in the single-line profile); do not join two power pins directly, and do not use free
  wire junctions or implicit nodes for power. **Signal wires** (controls, measurements) keep their junctions as usual.
- Values in pu or percent may be written on members of a region with a base: `R='0.05pu'`, `L='8%'`.

Status: the "bus-only power connection" rule is the project's current decision for the SEP region. The validator does not enforce it
yet; follow it when writing models.
