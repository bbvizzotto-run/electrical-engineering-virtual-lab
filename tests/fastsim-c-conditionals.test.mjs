// What the build can take of the C conditionals: includes followed for the project in the folder, and the tasks (init / fast / slow) a project really defines.
import test from 'node:test';
import assert from 'node:assert/strict';
import {activeText} from '../assets/js/fastsim/c-conditionals.js';
import {includesOf} from '../assets/js/fastsim/folder-sources.js';
import {cFunctionTasks} from '../assets/js/fastsim/c-function.js';

test('includes: #if 0 drops its branch and keeps the #else; anything undecided keeps both branches', () => {
  assert.deepEqual(includesOf('#if 0\n#include "no.h"\n#else\n#include "yes.h"\n#endif'), ['yes.h']);
  assert.deepEqual(includesOf('#if 0\n#include "no.h"\n#elif X\n#include "maybe.h"\n#else\n#include "yes.h"\n#endif'), ['maybe.h', 'yes.h']);
  assert.deepEqual(includesOf('#if 0\n#if 1\n#include "no.h"\n#endif\n#include "no2.h"\n#endif\n#include "yes.h"'), ['yes.h']);
  assert.deepEqual(includesOf('#ifdef FAST\n#include "a.h"\n#else\n#include "b.h"\n#endif'), ['a.h', 'b.h']);
  assert.deepEqual(includesOf('#if defined(X) && 0\n#include "a.h"\n#endif\n#if 0 // note\n#include "no.h"\n#endif'), ['a.h']);
});
test('tasks: a function inside #if 0, or in a branch the project\'s own #define rules out, is not a task', () => {
  const t = (src) => cFunctionTasks({'main.c': src});
  assert.deepEqual(t('void eevl_step_fast(void) {}\n#if 0\nvoid eevl_step_slow(void) {}\n#endif'), {fast: true, slow: false, init: false});
  assert.equal(t('void eevl_step_fast(void) {}\n#if 0\nvoid eevl_step_slow(void) {}\n#else\nvoid eevl_init(void) {}\n#endif').init, true);
  assert.equal(t('#define USE_SLOW 0\nvoid eevl_step_fast(void) {}\n#if USE_SLOW\nvoid eevl_step_slow(void) {}\n#endif').slow, false);
  assert.equal(t('#define USE_SLOW 1\nvoid eevl_step_fast(void) {}\n#if USE_SLOW\nvoid eevl_step_slow(void) {}\n#endif').slow, true);
  assert.equal(t('#define MODE 2\nvoid eevl_step_fast(void) {}\n#if MODE == 1\nvoid eevl_step_slow(void) {}\n#elif MODE == 2\nvoid eevl_init(void) {}\n#endif').slow, false);
  assert.equal(t('void eevl_step_fast(void) {}\n#ifdef NEVER\nvoid eevl_step_slow(void) {}\n#endif').slow, false);
  assert.equal(t('void eevl_step_fast(void) {}\n#ifndef NEVER\nvoid eevl_step_slow(void) {}\n#endif').slow, true);
  assert.equal(t('void eevl_step_fast(void) {}\n#if __STDC_VERSION__ >= 199901L\nvoid eevl_step_slow(void) {}\n#endif').slow, true, 'compiler names are undecided: kept');
  assert.equal(t('#if 1\n#if 0\nvoid eevl_step_slow(void) {}\n#endif\n#endif\nvoid eevl_step_fast(void) {}').slow, false);
  assert.equal(t('#define SLOW\nvoid eevl_step_fast(void) {}\n#ifdef SLOW\nvoid eevl_step_slow(void) {}\n#endif').slow, true);
  assert.equal(cFunctionTasks({'main.c': 'void eevl_step_fast(void) {}', 'x.h': '#define Z 1\n#if Z\nvoid eevl_init(void) {}\n#endif'}).init, true, 'headers count too');
});
test('activeText is no eval: bad expressions are undecided', () => {
  assert.match(activeText('#if foo(1) +\nA\n#endif'), /A/);
  assert.match(activeText('#if (1\nB\n#endif'), /B/);
});
