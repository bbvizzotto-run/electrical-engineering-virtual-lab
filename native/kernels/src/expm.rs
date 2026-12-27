//! Exponencial de matriz por escalonamento e quadratura: os laços de `expm` (Padé(6)) e de `expmTaylor` (grau 16) (assets/js/core/matrix.js).
//!
//! O JavaScript valida a entrada, escolhe o número de quadraturas `s` e entrega X = A·2^-s. Aqui ficam os produtos, a solução
//! D·E = N e as quadraturas, na mesma ordem de operações de `kmmul`, `kmadd` e `kmsolve`: resultado idêntico bit a bit.
use crate::gj_solve;
use std::slice::{from_raw_parts, from_raw_parts_mut};

/// `out = A·B`, n×n por linhas, como `kmmul`: um elemento nulo de A é pulado (0·Inf não vira NaN, como no JavaScript).
fn mul(n: usize, a: &[f64], b: &[f64], out: &mut [f64]) {
    out.fill(0.0);
    for i in 0..n {
        let dst = &mut out[i * n..i * n + n];
        for l in 0..n {
            let v = a[i * n + l];
            if v == 0.0 { continue; }
            let src = &b[l * n..l * n + n];
            for j in 0..n { dst[j] += v * src[j]; }
        }
    }
}

/// `x` (n×n por linhas) recebe a exponencial de X·2^s; `work` tem 6·n² + ceil(n/2) f64 de trabalho.
/// Retorna 0, ou 1 se o denominador de Padé é singular.
#[no_mangle]
pub unsafe extern "C" fn expm_pade(n: usize, s: u32, x: *mut f64, work: *mut f64) -> u32 {
    let nn = n * n;
    let xm = from_raw_parts_mut(x, nn);
    let p = |k: usize| work.add(k * nn);
    // [0] Xk  [1] próximo Xk  [2, 3] sistema [D | N] por linhas de 2n  [4] N  [5] D
    let mut xk = from_raw_parts_mut(p(0), nn);
    let mut nx = from_raw_parts_mut(p(1), nn);
    let num = from_raw_parts_mut(p(4), nn);
    let den = from_raw_parts_mut(p(5), nn);
    xk.fill(0.0);
    for i in 0..n { xk[i * n + i] = 1.0; }
    num.copy_from_slice(xk);
    den.copy_from_slice(xk);
    let q = 6.0f64;
    let mut c = 1.0f64;
    for step in 1..=6u32 {
        let k = step as f64;
        c = c * (q - k + 1.0) / (k * (2.0 * q - k + 1.0));
        mul(n, xk, xm, nx);
        std::mem::swap(&mut xk, &mut nx);
        let cd = (if step % 2 == 1 { -1.0 } else { 1.0 }) * c;
        for i in 0..nn { num[i] += c * xk[i]; }
        for i in 0..nn { den[i] += cd * xk[i]; }
    }
    let m = from_raw_parts_mut(p(2), 2 * nn);
    for i in 0..n {
        m[i * 2 * n..i * 2 * n + n].copy_from_slice(&den[i * n..i * n + n]);
        m[i * 2 * n + n..(i + 1) * 2 * n].copy_from_slice(&num[i * n..i * n + n]);
    }
    if gj_solve(n, n, p(2), work.add(6 * nn) as *mut u32, x, 0.0) != 0 { return 1; }
    let mut cur = x;
    let mut other = p(0);
    for _ in 0..s {
        mul(n, from_raw_parts(cur, nn), from_raw_parts(cur, nn), from_raw_parts_mut(other, nn));
        std::mem::swap(&mut cur, &mut other);
    }
    if cur != x { std::ptr::copy_nonoverlapping(cur, x, nn); }
    0
}

/// `x` (n×n por linhas) recebe a exponencial de X·2^s; `work` tem 5·n² f64 de trabalho.
///
/// Taylor de grau 16 por Paterson–Stockmeyer: X², X³, X⁴ e três produtos de Horner em X⁴, sem sistema linear.
#[no_mangle]
pub unsafe extern "C" fn expm_taylor(n: usize, s: u32, x: *mut f64, work: *mut f64) {
    let nn = n * n;
    let p = |k: usize| work.add(k * nn);
    let x1 = from_raw_parts_mut(x, nn);
    let x2 = from_raw_parts_mut(p(0), nn);
    let x3 = from_raw_parts_mut(p(1), nn);
    let x4 = from_raw_parts_mut(p(2), nn);
    let mut e = from_raw_parts_mut(p(3), nn);
    let mut t = from_raw_parts_mut(p(4), nn);
    mul(n, x1, x1, x2);
    mul(n, x1, x2, x3);
    mul(n, x1, x3, x4);
    let mut f = [1.0f64; 17];
    for k in 1..17 { f[k] = f[k - 1] / k as f64; }
    for i in 0..nn { e[i] = f[16] * x4[i]; }
    for b in (0..4).rev() {
        if b < 3 {
            mul(n, x4, e, t);
            std::mem::swap(&mut e, &mut t);
        }
        let (c1, c2, c3) = (f[4 * b + 1], f[4 * b + 2], f[4 * b + 3]);
        for i in 0..nn { e[i] = e[i] + c1 * x1[i] + c2 * x2[i] + c3 * x3[i]; }
        for i in 0..n { e[i * n + i] += f[4 * b]; }
    }
    for _ in 0..s {
        mul(n, e, e, t);
        std::mem::swap(&mut e, &mut t);
    }
    x1.copy_from_slice(e);
}
