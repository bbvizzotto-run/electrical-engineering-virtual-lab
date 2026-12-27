//! Passo da rede do FastSim com SIMD de 128 bits (docs/WASM-KERNELS.md).
//!
//! Módulo separado de `native/kernels`: um motor sem SIMD recusa o arquivo inteiro e fica só com aqueles kernels.
//! Só há álgebra aqui. Diodos, eventos, topologias e cortes continuam em assets/js/fastsim/network.js.
//!
//! Uma matriz é guardada em painéis de 16, 8, 4 e 2 linhas (a última linha é completada com zeros), cada painel por colunas. Cada
//! linha acumula as mesmas parcelas, na mesma ordem do JavaScript, e WebAssembly não contrai a·b + c: o resultado é idêntico bit a bit.
#[cfg(target_arch = "wasm32")]
use core::arch::wasm32::*;

/// Versão da interface; o carregador recusa um módulo com outra versão.
#[no_mangle]
pub extern "C" fn network_abi() -> u32 { 1 }

/// Reserva `n` f64 zerados; devolve o ponteiro (bytes).
#[no_mangle]
pub extern "C" fn network_alloc(n: usize) -> *mut f64 {
    Box::into_raw(vec![0.0f64; n].into_boxed_slice()) as *mut f64
}

/// Libera um bloco reservado por `network_alloc` com o mesmo `n`.
#[no_mangle]
pub unsafe extern "C" fn network_free(p: *mut f64, n: usize) {
    drop(Box::from_raw(core::ptr::slice_from_raw_parts_mut(p, n)));
}

/// Um painel de 2·W linhas: `y = m[0] + Σj m[j + 1]·v[j]`. Devolve o início do painel seguinte.
#[inline(always)]
unsafe fn panel<const W: usize>(cols: usize, mut m: *const f64, v: *const f64, y: *mut f64) -> *const f64 {
    let mut s = [f64x2_splat(0.0); W];
    for k in 0..W { s[k] = v128_load(m.add(2 * k) as *const v128); }
    m = m.add(2 * W);
    for j in 0..cols {
        let q = v128_load64_splat(v.add(j) as *const u64);
        for k in 0..W { s[k] = f64x2_add(s[k], f64x2_mul(v128_load(m.add(2 * k) as *const v128), q)); }
        m = m.add(2 * W);
    }
    for k in 0..W { v128_store(y.add(2 * k) as *mut v128, s[k]); }
    m
}

/// Um painel de 2·W linhas dos termos de inclinação: `x += Σj (m[2j]·d[j] + m[2j + 1]·d[n + j])`.
#[inline(always)]
unsafe fn slope_panel<const W: usize>(n: usize, mut m: *const f64, d: *const f64, x: *mut f64) -> *const f64 {
    let mut s = [f64x2_splat(0.0); W];
    for j in 0..n {
        let a = v128_load64_splat(d.add(j) as *const u64);
        let b = v128_load64_splat(d.add(n + j) as *const u64);
        for k in 0..W {
            let p = f64x2_mul(v128_load(m.add(2 * k) as *const v128), a);
            let q = f64x2_mul(v128_load(m.add(2 * (W + k)) as *const v128), b);
            s[k] = f64x2_add(s[k], f64x2_add(p, q));
        }
        m = m.add(4 * W);
    }
    for k in 0..W {
        let o = x.add(2 * k) as *mut v128;
        v128_store(o, f64x2_add(v128_load(o), s[k]));
    }
    m
}

macro_rules! panels {
    ($f:ident, $rows:expr, $n:expr, $m:expr, $v:expr, $y:expr) => {{
        let rows = ($rows + 1) & !1;
        let mut m = $m;
        let mut r = 0;
        while rows - r >= 16 { m = $f::<8>($n, m, $v, $y.add(r)); r += 16; }
        if rows - r >= 8 { m = $f::<4>($n, m, $v, $y.add(r)); r += 8; }
        if rows - r >= 4 { m = $f::<2>($n, m, $v, $y.add(r)); r += 4; }
        if rows - r >= 2 { $f::<1>($n, m, $v, $y.add(r)); }
    }};
}

/// `y = M·[1; v]`, com M rows×(cols + 1) em painéis (a coluna 0 é o termo constante).
#[no_mangle]
#[target_feature(enable = "simd128")]
pub unsafe extern "C" fn network_affine(rows: usize, cols: usize, m: *const f64, v: *const f64, y: *mut f64) {
    panels!(panel, rows, cols, m, v, y);
}

/// Um trecho da rede, com a topologia fixa. `n = nx + nu`; vetores de saída com espaço para um número par de linhas.
/// 1. se `y0` não é nulo, `y0 = O·[1; u0; x]`;  2. `xn = S·[1; x; u1] + inclinação`;  3. `y1 = O·[1; u2; xn]`.
/// `v0 = [u0, x]`, `v1 = [x, u1]` e `v2 = [u2, xn]`. Aqui só x é copiado de `v0` para `v1`; com `same`, também u0 para u1 e u2.
#[no_mangle]
#[target_feature(enable = "simd128")]
pub unsafe extern "C" fn network_interval(nx: usize, nu: usize, ny: usize, nsl: usize, o: *const f64, s: *const f64, sl: *const f64, d: *const f64,
    v0: *const f64, v1: *mut f64, v2: *mut f64, xn: *mut f64, y0: *mut f64, y1: *mut f64, same: u32) {
    let n = nx + nu;
    for i in 0..nx { *v1.add(i) = *v0.add(nu + i); }
    if same != 0 { for j in 0..nu { let u = *v0.add(j); *v1.add(nx + j) = u; *v2.add(j) = u; } }
    if !y0.is_null() { panels!(panel, ny, n, o, v0, y0); }
    panels!(panel, nx, n, s, v1 as *const f64, xn);
    if nsl != 0 { panels!(slope_panel, nx, nsl, sl, d, xn); }
    for i in 0..nx { *v2.add(nu + i) = *xn.add(i); }
    panels!(panel, ny, n, o, v2 as *const f64, y1);
}
