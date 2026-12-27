// The `eevl.h` header every controller block makes available to the user's C (docs/C-CONTROLLER-ABI.md, "eevl.h").
// The sysroot of the WCC has the `double` functions of math.h but not their `float` forms (`sinf`, `sqrtf`, `floorf`, …), so the
// header maps them to the `double` ones. Files are passed to the compiler as strings: include this one under the name `eevl.h`.
export const EEVL_HEADER = `#ifndef EEVL_H
#define EEVL_H
#include <math.h>
/* The sysroot's sin, cos, tan, asin, acos and pow are only accurate to about 1e-8 (pow: 1e-4); the ones below are accurate to about 1e-15
 * (docs/C-CONTROLLER-ABI.md, "Math"). The EEVL versions replace the names after this line; exp, log, sqrt, atan, atan2, fmod, floor... come from the sysroot. */
static double eevl__sc(double x, int cosine) {
  double ax = x < 0 ? -x : x, n, r, r2, s;
  int q;
  if (!(ax < 1.0e300)) return x - x;
  if (ax >= 1.0e6) { x = fmod(x, 6.283185307179586); }
  n = floor(x * 0.6366197723675814 + 0.5);
  r = ((x - n * 1.5707963267341256) - n * 6.077100506303966e-11) - n * 2.0222662487959506e-21;
  q = (int)(n - 4.0 * floor(n / 4.0)); if (cosine) q = (q + 1) & 3;
  r2 = r * r;
  if (q & 1) s = 1.0 + r2 * (-1.0/2 + r2 * (1.0/24 + r2 * (-1.0/720 + r2 * (1.0/40320 + r2 * (-1.0/3628800 + r2 * (1.0/479001600 + r2 * (-1.0/87178291200.0 + r2 * (1.0/20922789888000.0 + r2 * (-1.0/6402373705728000.0)))))))));
  else s = r * (1.0 + r2 * (-1.0/6 + r2 * (1.0/120 + r2 * (-1.0/5040 + r2 * (1.0/362880 + r2 * (-1.0/39916800 + r2 * (1.0/6227020800.0 + r2 * (-1.0/1307674368000.0 + r2 * (1.0/355687428096000.0 + r2 * (-1.0/121645100408832000.0))))))))));
  return (q & 2) ? -s : s;
}
static double eevl_sin(double x) { return eevl__sc(x, 0); }
static double eevl_cos(double x) { return eevl__sc(x, 1); }
static double eevl_tan(double x) { return eevl__sc(x, 0) / eevl__sc(x, 1); }
static double eevl_asin(double x) { double d = (1.0 - x) * (1.0 + x); if (!(d >= 0)) return (x - x) / (x - x); return atan2(x, sqrt(d)); }
static double eevl_acos(double x) { double d = (1.0 - x) * (1.0 + x); if (!(d >= 0)) return (x - x) / (x - x); return atan2(sqrt(d), x); }
static double eevl_pow(double x, double y) {
  double ay = y < 0 ? -y : y, r = 1, b = x, zero = 0;
  long n;
  if (y == 0 || x == 1) return 1;
  if (x != x || y != y) return x + y;
  if (y == floor(y) && ay <= 1024) { for (n = (long)ay; n; n >>= 1) { if (n & 1) r *= b; b *= b; } return y < 0 ? 1.0 / r : r; }
  if (x > 0) return exp(y * log(x));
  if (x == 0) return y > 0 ? 0.0 : 1.0 / zero;
  return (x - x) / (x - x);
}
#define sin(x) eevl_sin(x)
#define cos(x) eevl_cos(x)
#define tan(x) eevl_tan(x)
#define asin(x) eevl_asin(x)
#define acos(x) eevl_acos(x)
#define pow(x, y) eevl_pow(x, y)
/* float forms missing from the sysroot (fabsf exists there): computed in double, rounded to float */
#define sinf(x) ((float)eevl_sin((double)(x)))
#define cosf(x) ((float)eevl_cos((double)(x)))
#define tanf(x) ((float)eevl_tan((double)(x)))
#define asinf(x) ((float)eevl_asin((double)(x)))
#define acosf(x) ((float)eevl_acos((double)(x)))
#define atanf(x) ((float)atan((double)(x)))
#define atan2f(y, x) ((float)atan2((double)(y), (double)(x)))
#define sqrtf(x) ((float)sqrt((double)(x)))
#define expf(x) ((float)exp((double)(x)))
#define logf(x) ((float)log((double)(x)))
#define powf(x, y) ((float)eevl_pow((double)(x), (double)(y)))
#define floorf(x) ((float)floor((double)(x)))
#define fmodf(x, y) ((float)fmod((double)(x), (double)(y)))
#define EEVL_PI 3.14159265358979323846
#endif
`;
