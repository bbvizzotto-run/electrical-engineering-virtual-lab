// Binaryen is fetched from a CDN at one pinned version (this page does not need to work offline; see docs/C-WASM-PAGE.md).
// Binaryen is Apache-2.0 (https://github.com/WebAssembly/binaryen). It loads inside a Worker; `import()` takes no SRI hash,
// so the pinned version in the URL is the integrity guarantee.
export const BINARYEN_URL = 'https://cdn.jsdelivr.net/npm/binaryen@132.0.0/index.js';
export const TEMPLATE_C = `/* Black-box controller (ABI v2). The page writes the glue: the inputs and outputs are variables named by the fields of step 2
   (x1, x2... and y1... by default), the parameters are doubles. eevl_step_fast() runs once per sample, every Ts. */
#include "eevl.h"
static double integ;

void eevl_init(void) { integ = 0.0; }
void eevl_step_fast(void) {
  double err = x1 - x2;
  integ += 0.35 * err;
  y1 = 1.7 * err + integ;
}
`;
