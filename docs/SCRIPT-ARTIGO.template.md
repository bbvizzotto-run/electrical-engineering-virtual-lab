# Reproducing a published paper as an EEVL Scripts script

You are helping an author turn a **published paper** into a **script for EEVL Scripts**, a text file (`.m`) that computes and plots the results of the
paper, so that the EEVL page "Papers to simulate" can list it and open it in the browser. The author gives you the paper (a PDF or its text) and this
guide. This guide is self-contained: the language, the functions, the header the file needs and the way to test are below. Follow it in order.

EEVL Scripts runs a language that starts from MATLAB/Octave with some deliberate differences (see "The language"). Write code that runs there, not
code that merely looks like MATLAB.

**FastSim or Scripts?** Use Scripts when the paper's results come from equations, algorithms, signal processing, optimization, control design,
analysis or data (the script *is* the calculation). Use FastSim (a circuit or block-diagram model simulated over time) when the paper's results come from simulating
a circuit or a system of blocks with switching, machines or controllers. If the paper has both, one file for each is fine. If you are unsure, ask the author.

## What you must deliver

**One script file**, in one code block, and after it a short list of **assumptions** (see step 5). The file must start with a block of comment lines, the
header, exactly in this form (the block ends at the first line of code):

```matlab
% @title Short title of the reproduction
% @author Name Surname; institution=University; orcid=0000-0000-0000-0000
% @license CC-BY-4.0
% @publication authors=Author One; Author Two; title=Title of the paper; year=2026; venue=Name of the journal or conference; volume=7; pages=547-562; doi=10.xxxx/xxxxx
% @reference A. One and B. Two, "Title of the paper," Name of the Journal, vol. 7, pp. 547-562, 2026, doi: 10.xxxx/xxxxx
% @shows Fig. 6; Fig. 7(a); Table 5
```

- `@publication` is the **paper** (copied from the paper itself; `venue` is the journal **or conference**; `doi` is required). Never invent a field: leave it out and say so.
- `@reference` is the citation of the paper in one line, as the paper's journal or conference writes it, **containing the DOI**. The page shows it to whoever clicks "Copy citation".
- `@author` and `@license` are the author of the **script** and the license the author chooses. Ask the author. If you cannot ask, leave both out, put a comment line
  `% TO CONFIRM WITH THE AUTHOR: script authors and license` and list it in the assumptions.
- `@shows` lists the figures and tables of the paper that the script reproduces, written as in the paper. A figure that the script does not draw is not claimed.
- Nothing else in the header is required. The header is text: it does not run.

The body of the script:

1. Constants and parameters at the top, each with a comment saying where it comes from: `% Table 1`, `% Eq. (12)`, or `% NOT IN THE PAPER: chosen for this script`.
2. The calculation, in plain steps, with comments that cite the equations of the paper.
3. One section per figure or table, starting with `%% Fig. 6` (a line starting with `%%` begins a section), that computes it and draws it with `figure(n)`, `plot`, `xlabel`,
   `ylabel`, `title` and `legend`. Print the numbers of the paper's tables with `fprintf` or `disp`.
4. At the end, **checks**: lines that compare the computed values with numbers the paper states (a steady-state value, a peak, a table entry), printing `OK` or `FAIL` and the two
   values (the function below is a way to do it). **Local functions go at the end of the file, after all other code, and only functions may follow the first one** (EEVL Scripts error `statementAfterFunction`):

```matlab
function report(name, got, want, reltol, abstol)
  % passes when |got-want| <= abstol + reltol*|want|; use abstol for a value of the paper that is 0
  if nargin < 5, abstol = 0; end
  if abs(got - want) <= abstol + reltol*abs(want)
    fprintf('%s: %g (paper %g) OK\n', name, got, want);
  else
    fprintf('%s: %g (paper %g) FAIL\n', name, got, want);
  end
end
```

Pitfalls found by testing this guide:

- **Do not name a variable like a function** (`ss`, `tf`, `step`, `zeros`, `max`, `sum`, `fs`…): EEVL Scripts stops with `protectedName`. Check the list of functions below before you pick short names (`yss`, `Gp`, `tsim`…).
- **Local functions go last**, as said above (`statementAfterFunction`).
- **Control functions** work as in MATLAB: `G = tf(num, den)`, `T = feedback(C*G, 1)`, `y = step(T, t)` (the response at the times `t`), `[mag, ph] = bode(L, w)`
  (the arrays have a leading singleton dimension: use `squeeze(mag)`, `squeeze(ph)`), `stepinfo`, `margin`. Plot a magnitude in dB with `20*log10(squeeze(mag))`.
- **A number the paper does not define** (a settling time, a rise time, an overshoot) needs a stated method: say which in a comment and in the assumptions. Common ones: settling time = last
  instant outside ±2 % of the final value; rise time = 10 % to 90 % of the final value; overshoot = (peak − final)/final.
- A value of the paper that is zero needs an absolute tolerance in the check (`report(..., 0, 1e-6)`), because a relative tolerance of zero accepts only equality.

Do not read files that the script cannot find (the script runs alone, in the browser). Do not use `eval`, `system`, network access or random data without a fixed seed.

## Workflow

1. **Read the paper and list what to reproduce.** Pick the figures and tables that a script can compute. Tell the author the list before you write the script, and drop what does not fit.
2. **Collect the data into three lists:** (a) values the paper **gives** (table, equation, figure), (b) values the paper **does not give** but the calculation needs, (c) what the paper's method
   has that you cannot reproduce.
3. **Do not invent parameters.** For each value in (b), first look for a derivation in the paper. If there is none, choose a plausible value, **mark it** with the comment
   `% NOT IN THE PAPER: chosen for this script` (and say how you chose it) and list it in the assumptions. The limits (tolerances) of your checks that you chose are values not in the paper too:
   mark them the same way. Never attribute a value you chose to the paper, and never adjust a value only to make a curve match without saying so.
4. **Write the script and test it** (next section) after the first figure, then add the next. Do not write everything and test at the end. Compare your figures with the paper's, not only
   your checks: a check can pass with a wrong calculation.
5. **Report** the file and the assumptions: what is from the paper, what you chose, what differs from the paper (numbers that do not match, simplifications), and which figures you could not
   reproduce and why. Say plainly when a result does not match.

## How to test

**A. You can run code in the EEVL repository** (a clone, Node 20 or later; nothing to install). From the repository root:

```
node scripts/run-script.mjs script.m            # runs it as Fast Run does; prints the console; on error prints file:line: code: message and exits 1
node scripts/run-script.mjs script.m --debug    # same, as the Run button does (shows the value of statements without a semicolon)
```

The command line runs **self-contained scripts only**: reading a file (`readmatrix`, `load`…) fails there with "No folder is open", so put the data of the paper inside the script (as arrays). Figures are not drawn on the command line, but the plotting calls run, so errors in them show. Read the printed numbers and your `OK`/`FAIL` lines. A script that runs without error is not yet
a reproduction: compare the numbers with the paper.

**B. You cannot run code.** Ask the author to test, and give these steps:

1. Open EEVL Scripts: https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/scripts/index.html
2. Paste the script into the editor (or use the file menu to open it) and press **Run** (or **Fast Run**).
3. The Command Window shows the printed numbers and the figures appear in the figure panel. A red line gives the error with its line number.
4. Compare each figure with the figure of the paper named in `@shows`, and send you the errors and what differs.

Fix the script and repeat. Do not hand over a script that nobody ran.

## The language (generated from the help of EEVL Scripts)

@LANGUAGE@

## Functions available (generated from the registry of EEVL Scripts)

Only these names exist as functions. Anything else is an error ("Undefined function or variable"). Functions you define yourself with `function … end` in the file are allowed, at the end of the file. Ask for help on a function in the console with `help name`.

@FUNCTIONS@

## The header and opening a script by link (generated from the documentation of EEVL Scripts)

@HEADER@
