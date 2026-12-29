# Reproducing a published paper as an EEVL FastSim model (`.evlm`)

You are helping an author turn a **published paper** into a **FastSim model**, a single text file in the `.evlm` language, that the EEVL
page "Papers to simulate" can list. The author gives you the paper (a PDF or its text) and this guide. This guide is self-contained: the
language, the component catalog, the rules and the way to test are all below. Follow it in order.

## What you must deliver

**One `.evlm` file**, in one code block, starting with `evlm 1`, and after it a short list of **assumptions** (see step 6). Nothing else is
needed: no diagram (`layout`, `wires`, `drawings`), no hashes, no tokens.

The file must have:

1. `title` and `description` (`text(en=…, pt_BR=…, es=…)`; at least the language of the paper's text, the others when you can).
2. `authors` of the **model** (the person who wrote it; ask the author if you do not know) and `license` of the model (for example
   `'CC-BY-4.0'`; the author decides, ask). If you cannot ask, leave both out, put a comment `% TO CONFIRM WITH THE AUTHOR: model authors and license` and list it in the assumptions.
3. `publication = paper(authors='A; B', title='…', year=…, venue='…', volume='…', pages='…', doi='…')`: the data of the **paper**, copied from the
   paper itself. `venue` is the journal **or conference** name. The DOI is required. Never invent any of these: if the paper does not show a
   field, leave it out and say so.
4. `parameters` for the values that a reader may want to change (everything the paper gives in its tables and equations, with the unit).
5. A `netlist` and a `simulation = transient(tStop=…, dt=…)`.
6. At least one **scenario** per reproduced figure or table, with `shows=['Fig. 6']` (see "Scenarios and `shows`" below).
7. `checks` that prove the model does what the paper says (for example the steady-state value, the peak, the settling time of the paper).

## Workflow

1. **Read the paper and list what to reproduce.** Pick the figures and tables that a circuit simulation can reproduce (time-domain
   waveforms, step responses, steady-state values, tables of results). Ignore photos, hardware drawings and figures that need other data.
   Tell the author the list before you write the model, and drop what does not fit.
2. **Collect the data into three lists:** (a) values the paper **gives** (note the table, equation or figure), (b) values the paper
   **does not give** but the simulation needs (controller gains, initial conditions, disturbance, simulation step, sample time…), (c) what
   the paper's model has and EEVL has no component for.
3. **Do not invent parameters.** For every value of list (b), first look for a reasonable derivation from the paper (an equation, a design
   rule, a ratio). If there is none, choose a plausible value and **mark it** in the file with a comment on the same line, exactly
   `% NOT IN THE PAPER: chosen for this model` (and say how you chose it), and put it in the assumptions list. Never attribute a value you
   chose to the paper. The limits of a `check` (`min`, `max`, `tol`) that you chose are values not in the paper too: mark them the same way. Mark simplifications (ideal switch instead of the paper's device model, averaged instead of switched converter…) the same way.
4. **Write the model** (language below). Use only components from the catalog below. Start with the simplest model that reproduces the first
   figure, test it (step 5), and then add the next figure. Do not write everything and test at the end.
5. **Test it** (next section) until there is no error, the simulation runs, and every `check` passes. Compare the simulated curves with the
   figures of the paper, not only with the checks: a check you wrote can be satisfied by a wrong model.
6. **Report** the file and the list of assumptions: what is from the paper, what you chose, what differs from the paper (numbers that do not match,
   effects not modelled), and which figures you could not reproduce and why. Say plainly if a result does not match. Never adjust a parameter only to
   make a curve match the paper without saying so.

## How to test

Which way you can test depends on what you can run. Say to the author which one you used.

**A. You can run code in the EEVL repository** (a clone, Node 20 or later; no installation needed). From the repository root:

```
node scripts/evlm.mjs validate model.evlm      # problems with line and column; fix every error E…, read the warnings W…
node scripts/evlm.mjs check model.evlm         # simulates and lists each check with ✓ or ✗ (exit 1 if one fails)
node scripts/evlm.mjs simulate model.evlm --points 200 --signals vo,iL     # JSON with the signals, to compare with the paper
node scripts/evlm.mjs check model.evlm --param test='G 1000-50'            # same, with a parameter value
```

`simulate` prints `signals` sampled at `--points` instants: read the values at the times of the figure (for example the steady state, the peak
and the time it happens) and compare them with the paper. The scenarios are not run by the command line (yet): to test one, pass its values with
`--param` and its time with the `tStop` of `simulation`, or test it in FastSim (B).

Three things that the command line does not tell you (found by testing this guide):

- **Name the signals you check.** Write one probe per signal, without `vars`: `vc = probe(net=vo)` in `probes` records the voltage of the net `vo` as the signal `vc`, and
  `checks`, `--signals` and the figures use `vc`. With `vars=['v','i']` the recorded names get a suffix, and a check on `vc` fails with "signal was not recorded" even though the
  validator accepts it. To measure a current put an `ammeter` in the circuit and name its output.
- **`check` skips the checks that have `scenario='…'`** and, when all of them have it, prints "no checks" and exits 0. Test those with `--param` (the values of that scenario) on a copy of
  the file without the `scenario=`, or in FastSim (B). Do not read "no checks" as a pass.
- **A check passing is not a reproduction.** If the simulated curve does not look like the paper's (for example the overshoot is different), say so in the report; do not loosen a check to make it pass.

**B. You cannot run code.** Ask the author to test, and give these steps:

1. Open FastSim: `experiments/fast-sim/index.html` in the EEVL site (https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/fast-sim/index.html).
2. Open the file (menu **Open**, or drag the `.evlm` onto the page). If the file has an error, the page says the line.
3. In the **Scenarios** tab, click ▶ on each scenario (or **Simulate selected**). The figures and the checks appear; a failed check has ✗ with the measured value.
4. Compare each simulated figure with the figure of the paper named in `shows`, and send you the errors and what differs.

Fix the file and repeat. Do not hand over a model that nobody ran.

## Scenarios and `shows`

A scenario is a set of parameter values for the same circuit (the `scenarios` block, described under "constants and parameters" in the reference below). Use one per
figure or table:

```
  scenarios
    fig6  = scenario(label='Step 1000 to 50 W/m2, MRAC', values={test: 'G 1000-50', control: 'mrac'}, tStop=0.05, shows=['Fig. 6'])
    fig7a = scenario(label='Voltage step, PI', values={test: 'V 67-87', control: 'pi'}, tStop=0.02, shows=['Fig. 7(a)', 'Fig. 7(b)'])
    tab5  = scenario(label='Table 5 operating points', values={test: 'MPP'}, tStop=1, shows=['Table 5'])
  end
```

- `shows=[…]` lists the figures and tables the scenario reproduces, written as in the paper (`'Fig. 6'`, `'Fig. 7(a)'`, `'Table 5'`). The page lists
  them in the paper's card. A figure of the paper that no scenario names is not claimed.
- A parameter that changes between scenarios (a test case, a controller choice, a disturbance, `tStop`, `dt`) goes in `values` or in
  `tStop`/`dt`/`decimation` of the scenario. Components that exist only in some scenarios go in `disabled=[…]` of the others, using `group='NAME'` on the components.
- A check that only makes sense in one scenario takes `scenario='fig6'`.
- If the paper gives numbers read from a figure, you may keep them in a table of the model (a fence `` ```csv file=fig6.csv ``, time in the first column) and
  use `match(signal, reference='fig6.csv', abs=…, rel=…)`. Only use data that the paper (or the author) really provides; do not digitize from your own reading of
  an image without telling the author.

## Component catalog (generated from the editor)

Each line is `type(pins | parameters with their defaults and units)`. A pin with `[]` carries a vector; a pin with `?` may stay unconnected.
Pins are always written by name: `R1 = resistor(p=a, n=gnd, R=1e3)`. A parameter with no default is optional. The pins `e` (electrical),
`m` (mechanical), `th` (thermal), `in` and `out` (signals) are given in the reference below.

@CATALOG@

## Reference of the language (generated from `docs/evlm/README.md`, in Portuguese; the code and the names are what matter)

@README@

## Grammar (generated from `docs/evlm/GRAMATICA.md`)

@GRAMMAR@

## Short guide for AIs (generated from `docs/evlm/AI-GUIDE.md`)

@GUIDE@

## A real example: the scenarios of a published paper

@EXAMPLE@
