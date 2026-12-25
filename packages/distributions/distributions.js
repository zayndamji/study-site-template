/* ==========================================================================
   distributions: probability distribution explorer.
   --------------------------------------------------------------------------
   Markup: div.widget.dist-explorer holding a .lbl and a JSON script (type
           application/json) with the spec (see README.md).
   API:    Study.dist = { make, validate, prob, rng, sample, sampleMeans,
                          histogram, format, special, names, mount }
           Everything except mount() is DOM-free.
   ========================================================================== */
(function () {
  'use strict';
  const O = Study.options('distributions');
  const fill = (s, vals) => String(s === undefined ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const t = (key, vals) => fill(O[key], vals);
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  // ==================================================================
  // special functions
  // ==================================================================
  const LN_2PI = Math.log(2 * Math.PI);
  const LZ = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  /** log Γ(x) for x > 0 (Lanczos, g = 7). */
  function lgamma(x) {
    if (x < 0.5) return lgamma(x + 1) - Math.log(x);
    x -= 1;
    let a = LZ[0];
    const w = x + 7.5;
    for (let i = 1; i < 9; i++) a += LZ[i] / (x + i);
    return 0.5 * LN_2PI + (x + 0.5) * Math.log(w) - w + Math.log(a);
  }

  // The next four follow C. Loader's saddle-point method, which keeps binomial and
  // Poisson terms accurate to many digits even when n is in the millions.
  /** log Γ(n + 1) minus its Stirling approximation. */
  function stirlerr(n) {
    if (n <= 15) return lgamma(n + 1) - (n + 0.5) * Math.log(n) + n - 0.5 * LN_2PI;
    const nn = n * n, S0 = 1 / 12, S1 = 1 / 360, S2 = 1 / 1260, S3 = 1 / 1680, S4 = 1 / 1188;
    if (n > 500) return (S0 - S1 / nn) / n;
    if (n > 80) return (S0 - (S1 - S2 / nn) / nn) / n;
    if (n > 35) return (S0 - (S1 - (S2 - S3 / nn) / nn) / nn) / n;
    return (S0 - (S1 - (S2 - (S3 - S4 / nn) / nn) / nn) / nn) / n;
  }
  /** x log(x/m) + m − x, without cancellation when x is near m. */
  function bd0(x, m) {
    if (Math.abs(x - m) < 0.1 * (x + m)) {
      let v = (x - m) / (x + m), s = (x - m) * v, ej = 2 * x * v;
      v *= v;
      for (let j = 1; j < 1000; j++) {
        ej *= v;
        const s1 = s + ej / (2 * j + 1);
        if (s1 === s) break;
        s = s1;
      }
      return s;
    }
    return x * Math.log(x / m) + m - x;
  }
  /** Binomial term C(n, x) p^x q^(n−x), also for real x and n. */
  function dbinomRaw(x, n, p, q) {
    if (p === 0) return x === 0 ? 1 : 0;
    if (q === 0) return x === n ? 1 : 0;
    if (x < 0 || x > n) return 0;
    if (x === 0) return n === 0 ? 1 : Math.exp(p < 0.1 ? -bd0(n, n * q) - n * p : n * Math.log(q));
    if (x === n) return Math.exp(q < 0.1 ? -bd0(n, n * p) - n * q : n * Math.log(p));
    const lc = stirlerr(n) - stirlerr(x) - stirlerr(n - x) - bd0(x, n * p) - bd0(n - x, n * q);
    return Math.exp(lc - 0.5 * (LN_2PI + Math.log(x) + Math.log1p(-x / n)));
  }
  /** e^(−λ) λ^x / Γ(x + 1), also for real x. */
  function dpoisRaw(x, lambda) {
    if (lambda === 0) return x === 0 ? 1 : 0;
    if (x < 0 || lambda === Infinity) return 0;
    if (x === 0) return Math.exp(-lambda);
    return Math.exp(-stirlerr(x) - bd0(x, lambda)) / Math.sqrt(2 * Math.PI * x);
  }

  const TINY = 1e-300, EPS = 1e-16;
  /** Regularised incomplete gamma → [P(a, x), Q(a, x)]; the smaller one keeps full relative precision. */
  function gammaPQ(a, x) {
    if (!(x > 0)) return [0, 1];
    if (x === Infinity) return [1, 0];
    const front = dpoisRaw(a, x);
    if (x < a + 1) {
      let term = 1, sum = 1, ap = a;
      for (let i = 0; i < 1e6 && term > sum * EPS; i++) { ap += 1; term *= x / ap; sum += term; }
      const p = front * sum;
      return [p, 1 - p];
    }
    let b = x + 1 - a, c = 1 / TINY, d = 1 / b, h = d;
    for (let i = 1; i < 1e6; i++) {
      const an = -i * (i - a);
      b += 2;
      d = an * d + b; if (Math.abs(d) < TINY) d = TINY;
      c = b + an / c; if (Math.abs(c) < TINY) c = TINY;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 2 * EPS) break;
    }
    const q = front * a * h;
    return [1 - q, q];
  }
  function betaCF(a, b, x) {
    const qab = a + b, qap = a + 1, qam = a - 1;
    let c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < TINY) d = TINY;
    d = 1 / d;
    let h = d;
    for (let m = 1; m < 1e5; m++) {
      const m2 = 2 * m;
      let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
      c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
      c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 3 * EPS) break;
    }
    return h;
  }
  /** Regularised incomplete beta → [I_x(a, b), 1 − I_x(a, b)]. Pass y = 1 − x when it is known exactly. */
  function betaPQ(a, b, x, y) {
    if (y === undefined) y = 1 - x;
    if (!(x > 0)) return [0, 1];
    if (!(y > 0)) return [1, 0];
    const front = dbinomRaw(a, a + b, x, y) * a * (b / (a + b));
    if (x < (a + 1) / (a + b + 2)) {
      const i = front / a * betaCF(a, b, x);
      return [i, 1 - i];
    }
    const j = front / b * betaCF(b, a, y);
    return [1 - j, j];
  }
  const erfc = (x) => (x >= 0 ? gammaPQ(0.5, x * x)[1] : 1 + gammaPQ(0.5, x * x)[0]);
  const erf = (x) => (x >= 0 ? 1 : -1) * gammaPQ(0.5, x * x)[0];
  const phi = (z) => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
  /** Standard normal [P(Z ≤ z), P(Z > z)]. */
  function normalPQ(z) {
    const tail = 0.5 * gammaPQ(0.5, 0.5 * z * z)[1];
    return z <= 0 ? [tail, 1 - tail] : [1 - tail, tail];
  }
  /** Standard normal quantile (Acklam's rational start, then Halley steps). */
  function normalQuantile(p) {
    if (p <= 0) return -Infinity;
    if (p >= 1) return Infinity;
    if (p > 0.5) return -normalQuantile(1 - p);
    let x;
    if (p < 0.02425) {
      const q = Math.sqrt(-2 * Math.log(p));
      x = (((((-7.784894002430293e-3 * q - 3.223964580411365e-1) * q - 2.400758277161838) * q - 2.549732539343734) * q + 4.374664141464968) * q + 2.938163982698783) /
        ((((7.784695709041462e-3 * q + 3.224671290700398e-1) * q + 2.445134137142996) * q + 3.754408661907416) * q + 1);
    } else {
      const q = p - 0.5, r = q * q;
      x = (((((-3.969683028665376e1 * r + 2.209460984245205e2) * r - 2.759285104469687e2) * r + 1.383577518672690e2) * r - 3.066479806614716e1) * r + 2.506628277459239) * q /
        (((((-5.447609879822406e1 * r + 1.615858368580409e2) * r - 1.556989798598866e2) * r + 6.680131188771972e1) * r - 1.328068155288572e1) * r + 1);
    }
    for (let i = 0; i < 2; i++) {
      const d = phi(x);
      if (!(d > 0)) break;
      const u = (normalPQ(x)[0] - p) / d;
      x -= u / (1 + x * u / 2);
    }
    return x;
  }

  // ==================================================================
  // distributions
  // ==================================================================
  const LIMIT = 1e7;
  const int = (min, max) => ({ int: true, min, max });
  const real = (min, max) => ({ min, max });
  const positive = (max) => ({ min: 0, max, open: true });
  // parameter rules; `slider` = default [min, max, step]
  const P = {
    prob: { min: 0, max: 1, slider: [0.01, 0.99, 0.01] },
    success: { min: 0, max: 1, open: true, slider: [0.01, 1, 0.01] },
  };
  const DEFS = {
    bernoulli: { type: 'discrete', params: { p: P.prob }, def: { p: 0.5 } },
    binomial: { type: 'discrete', params: { n: Object.assign(int(0, LIMIT), { slider: [1, 100, 1] }), p: P.prob }, def: { n: 10, p: 0.5 } },
    geometric: { type: 'discrete', params: { p: P.success }, def: { p: 0.25 }, convention: true },
    'negative-binomial': { type: 'discrete', params: { r: Object.assign(positive(1e6), { slider: [1, 20, 1] }), p: P.success }, def: { r: 3, p: 0.5 }, convention: true },
    poisson: { type: 'discrete', params: { lambda: Object.assign(positive(LIMIT), { slider: [0.1, 30, 0.1] }) }, def: { lambda: 4 } },
    hypergeometric: {
      type: 'discrete',
      params: { N: Object.assign(int(1, LIMIT), { slider: [1, 200, 1] }), K: Object.assign(int(0, LIMIT), { slider: [0, 100, 1] }), n: Object.assign(int(0, LIMIT), { slider: [0, 100, 1] }) },
      def: { N: 50, K: 20, n: 10 },
    },
    'discrete-uniform': { type: 'discrete', params: { a: Object.assign(int(-1e9, 1e9), { slider: [-10, 20, 1] }), b: Object.assign(int(-1e9, 1e9), { slider: [-10, 20, 1] }) }, def: { a: 1, b: 6 } },
    table: { type: 'discrete', params: {}, def: {} },
    uniform: { type: 'continuous', params: { a: Object.assign(real(-1e12, 1e12), { slider: [-10, 10, 0.1] }), b: Object.assign(real(-1e12, 1e12), { slider: [-10, 10, 0.1] }) }, def: { a: 0, b: 1 } },
    normal: {
      type: 'continuous',
      params: { mean: Object.assign(real(-1e12, 1e12), { slider: [-10, 10, 0.1] }), sd: Object.assign(positive(1e12), { slider: [0.1, 10, 0.1] }), variance: Object.assign(positive(1e24), { slider: [0.1, 100, 0.1] }) },
      def: { mean: 0, sd: 1, variance: 1 }, forms: ['sd', 'variance'],
    },
    exponential: {
      type: 'continuous',
      params: { rate: Object.assign(positive(1e12), { slider: [0.1, 5, 0.1] }), scale: Object.assign(positive(1e12), { slider: [0.1, 10, 0.1] }) },
      def: { rate: 1, scale: 1 }, forms: ['rate', 'scale'],
    },
    gamma: {
      type: 'continuous',
      params: { shape: Object.assign(positive(LIMIT), { slider: [0.1, 20, 0.1] }), rate: Object.assign(positive(1e12), { slider: [0.1, 5, 0.1] }), scale: Object.assign(positive(1e12), { slider: [0.1, 10, 0.1] }) },
      def: { shape: 2, rate: 1, scale: 1 }, forms: ['rate', 'scale'],
    },
    beta: { type: 'continuous', params: { alpha: Object.assign(positive(LIMIT), { slider: [0.1, 10, 0.1] }), beta: Object.assign(positive(LIMIT), { slider: [0.1, 10, 0.1] }) }, def: { alpha: 2, beta: 2 } },
    'chi-square': { type: 'continuous', params: { df: Object.assign(positive(LIMIT), { slider: [1, 50, 1] }) }, def: { df: 3 } },
    t: { type: 'continuous', params: { df: Object.assign(positive(LIMIT), { slider: [1, 50, 1] }) }, def: { df: 5 } },
    f: { type: 'continuous', params: { df1: Object.assign(positive(LIMIT), { slider: [1, 50, 1] }), df2: Object.assign(positive(LIMIT), { slider: [1, 50, 1] }) }, def: { df1: 4, df2: 10 } },
    lognormal: { type: 'continuous', params: { meanlog: Object.assign(real(-300, 300), { slider: [-2, 3, 0.1] }), sdlog: Object.assign(positive(30), { slider: [0.1, 2, 0.05] }) }, def: { meanlog: 0, sdlog: 1 } },
  };

  /** The parameter keys in use: of each pair in `forms` only the chosen one. */
  function paramKeys(name, form) {
    const d = DEFS[name];
    return Object.keys(d.params).filter((k) => !d.forms || !d.forms.includes(k) || k === form);
  }
  function formOf(name, params, want) {
    const d = DEFS[name];
    if (!d || !d.forms) return undefined;
    const given = d.forms.filter((f) => params && params[f] !== undefined);
    if (given.length) return given[0];
    if (d.forms.includes(want)) return want;
    const pref = d.forms[0] === 'sd' ? O.spreadForm : O.rateForm;
    return d.forms.includes(pref) ? pref : d.forms[0];
  }
  function conventionOf(name, want) {
    if (!DEFS[name] || !DEFS[name].convention) return undefined;
    if (want === 'trials' || want === 'failures') return want;
    const d = name === 'geometric' ? O.geometricConvention : O.negativeBinomialConvention;
    return d === 'failures' || d === 'trials' ? d : name === 'geometric' ? 'trials' : 'failures';
  }

  const nameOf = (name) => (O.names && O.names[name]) || DEFAULT_NAMES[name] || name;
  const paramName = (key) => (O.paramNames && O.paramNames[key]) || SYMBOLS[key] || key;
  const DEFAULT_NAMES = {
    bernoulli: 'Bernoulli', binomial: 'Binomial', geometric: 'Geometric', 'negative-binomial': 'Negative binomial', poisson: 'Poisson',
    hypergeometric: 'Hypergeometric', 'discrete-uniform': 'Discrete uniform', table: 'Custom table', uniform: 'Uniform', normal: 'Normal',
    exponential: 'Exponential', gamma: 'Gamma', beta: 'Beta', 'chi-square': 'Chi-square', t: 'Student t', f: 'F', lognormal: 'Lognormal',
  };
  const SYMBOLS = {
    p: 'p', n: 'n', r: 'r', lambda: 'λ', N: 'N', K: 'K', a: 'a', b: 'b', mean: 'μ', sd: 'σ', variance: 'σ²', rate: 'λ', scale: 'θ',
    shape: 'α', alpha: 'α', beta: 'β', df: 'ν', df1: 'd₁', df2: 'd₂', meanlog: 'μ', sdlog: 'σ',
  };

  /**
   * Problems with a distribution's parameters as readable strings ([] = fine).
   * Missing parameters take defaults. `extra` = { convention, table: {values, probs|weights} }.
   */
  function validate(name, params, extra) {
    const d = DEFS[name];
    if (!d) return [t('errorName', { name: String(name), names: Object.keys(DEFS).join(', ') })];
    params = params || {};
    extra = extra || {};
    const out = [];
    if (!isObj(params)) return [t('errorParams')];
    if (name === 'table') return validateTable(params);
    Object.keys(params).forEach((k) => { if (!d.params[k]) out.push(t('errorUnknownParam', { param: k })); });
    if (d.forms && d.forms.every((f) => params[f] !== undefined)) out.push(t('errorBoth', { a: d.forms[0], b: d.forms[1] }));
    const form = formOf(name, params);
    const v = {};
    paramKeys(name, form).forEach((k) => {
      const rule = d.params[k];
      const x = params[k] === undefined ? d.def[k] : params[k];
      const label = paramName(k);
      v[k] = x;
      if (!isNum(x)) out.push(t('errorNumber', { param: label }));
      else if (rule.int && !Number.isInteger(x)) out.push(t('errorInteger', { param: label }));
      else if (rule.open ? !(x > rule.min) : x < rule.min) out.push(t(rule.open ? 'errorAbove' : 'errorAtLeast', { param: label, min: rule.min }));
      else if (x > rule.max) out.push(t('errorAtMost', { param: label, max: rule.max }));
    });
    if (out.length) return out;
    if (name === 'uniform' && !(v.a < v.b)) out.push(t('errorOrder', { a: paramName('a'), b: paramName('b') }));
    if (name === 'discrete-uniform') {
      if (v.a > v.b) out.push(t('errorNotAbove', { a: paramName('a'), b: paramName('b') }));
      else if (v.b - v.a > 1e6) out.push(t('errorAtMost', { param: paramName('b') + ' − ' + paramName('a'), max: 1e6 }));
    }
    if (name === 'hypergeometric') {
      if (v.K > v.N) out.push(t('errorNotAbove', { a: paramName('K'), b: paramName('N') }));
      if (v.n > v.N) out.push(t('errorNotAbove', { a: paramName('n'), b: paramName('N') }));
    }
    if (name === 'negative-binomial' && conventionOf(name, extra.convention) === 'trials' && !Number.isInteger(v.r)) out.push(t('errorInteger', { param: paramName('r') }));
    return out;
  }

  function validateTable(params) {
    const vals = params.values, w = params.probs !== undefined ? params.probs : params.weights;
    if (!Array.isArray(vals) || !vals.length || !vals.every(isNum)) return [t('errorTableValues')];
    if (new Set(vals).size !== vals.length) return [t('errorTableDistinct')];
    if (!Array.isArray(w) || w.length !== vals.length || !w.every((x) => isNum(x) && x >= 0)) return [t('errorTableProbs')];
    const sum = w.reduce((a, b) => a + b, 0);
    if (!(sum > 0)) return [t('errorTableProbs')];
    if (params.probs !== undefined && Math.abs(sum - 1) > 1e-6) return [t('errorTableSum', { sum: +sum.toPrecision(6) })];
    return [];
  }

  /**
   * Smallest x in [lo, hi] with cdf(x) ≥ p for a continuous increasing cdf; works from
   * the upper tail when p > 1/2. Bisects geometrically across orders of magnitude.
   */
  function solve(pq, p, lo, hi) {
    const above = p <= 0.5 ? (x) => pq(x)[0] >= p : (x) => pq(x)[1] <= 1 - p;
    if (hi === Infinity) { hi = Math.max(1, lo * 2); while (!above(hi) && hi < 1e300) hi *= 4; }
    for (let i = 0; i < 2200; i++) {
      let mid;
      if (lo > 0 && hi > 4 * lo) mid = Math.sqrt(lo) * Math.sqrt(hi);
      else if (lo === 0) mid = hi / 16;
      else mid = lo + (hi - lo) / 2;
      if (!(mid > lo && mid < hi)) break;
      if (above(mid)) hi = mid; else lo = mid;
      if (hi - lo <= 4e-16 * Math.abs(hi) || hi < 1e-300) break;
    }
    return hi;
  }

  /** Discrete quantile on the integers lo…hi (hi may be Infinity): smallest k with cdf(k) ≥ p. */
  function solveInt(d, p, lo, hi) {
    const above = p <= 0.5 ? (k) => d.cdf(k) >= p * (1 - 1e-12) : (k) => d.sf(k) <= (1 - p) * (1 + 1e-12);
    if (above(lo)) return lo;
    let a = lo, b = hi;
    if (b === Infinity) {
      let step = 1;
      while (!above(a + step) && step < 1e15) step *= 2;
      b = a + step;
    }
    while (b - a > 1) {
      const m = Math.floor((a + b) / 2);
      if (above(m)) b = m; else a = m;
    }
    return b;
  }

  /** Finish an integer-valued distribution from pmf/tails defined on integers. */
  function integerDist(o) {
    const [lo, hi] = o.support;
    const pmfAt = o.pmf;
    o.lattice = true;
    o.pmf = (k) => (Number.isInteger(k) && k >= lo && k <= hi ? pmfAt(k) : 0);
    const tails = o.tails;
    const at = (k) => (k < lo ? [0, 1] : k >= hi ? [1, 0] : tails(k));
    o.cdf = (x) => at(Math.floor(x))[0];
    o.sf = (x) => at(Math.floor(x))[1];
    o.cdfLeft = (x) => at(Math.ceil(x) - 1)[0];
    o.sfLeft = (x) => at(Math.ceil(x) - 1)[1];
    if (!o.quantile) o.quantile = (p) => (!(p >= 0 && p <= 1) ? NaN : p === 0 ? lo : p === 1 ? hi : solveInt(o, p, lo, hi));
    return o;
  }
  function continuousDist(o) {
    const [lo, hi] = o.support;
    const pdfAt = o.pdf;
    o.pdf = (x) => (x < lo || x > hi ? 0 : pdfAt(x));
    const tails = o.tails;
    const at = (x) => (x <= lo ? [0, 1] : x >= hi ? [1, 0] : tails(x));
    o.tails = at;
    o.cdf = o.cdfLeft = (x) => at(x)[0];
    o.sf = o.sfLeft = (x) => at(x)[1];
    if (!o.quantile) o.quantile = (p) => (!(p >= 0 && p <= 1) ? NaN : p === 0 ? lo : p === 1 ? hi : solve(at, p, Math.max(0, lo), hi));
    return o;
  }

  const build = {
    bernoulli: ({ p }) => integerDist({
      support: [0, 1], mean: p, variance: p * (1 - p),
      pmf: (k) => (k ? p : 1 - p), tails: () => [1 - p, p],
    }),
    binomial: ({ n, p }) => integerDist({
      support: [0, n], mean: n * p, variance: n * p * (1 - p),
      pmf: (k) => dbinomRaw(k, n, p, 1 - p),
      tails: (k) => betaPQ(n - k, k + 1, 1 - p, p),
    }),
    geometric: ({ p }, conv) => {
      const off = conv === 'trials' ? 1 : 0, lq = Math.log1p(-p);
      return integerDist({
        support: [off, p === 1 ? off : Infinity], mean: (1 - p) / p + off, variance: (1 - p) / (p * p),
        pmf: (k) => p * (k === off ? 1 : Math.exp((k - off) * lq)),
        tails: (k) => [-Math.expm1((k - off + 1) * lq), Math.exp((k - off + 1) * lq)],
      });
    },
    'negative-binomial': ({ r, p }, conv) => {
      const off = conv === 'trials' ? r : 0, q = 1 - p;
      return integerDist({
        support: [off, p === 1 ? off : Infinity], mean: r * q / p + off, variance: r * q / (p * p),
        pmf: (x) => { const k = x - off; return k === 0 ? Math.pow(p, r) : dbinomRaw(r, r + k, p, q) * (r / (r + k)); },
        tails: (x) => betaPQ(r, x - off + 1, p, q),
      });
    },
    poisson: ({ lambda }) => integerDist({
      support: [0, Infinity], mean: lambda, variance: lambda,
      pmf: (k) => dpoisRaw(k, lambda),
      tails: (k) => { const g = gammaPQ(k + 1, lambda); return [g[1], g[0]]; },
    }),
    hypergeometric: ({ N, K, n }) => {
      const lo = Math.max(0, n - (N - K)), hi = Math.min(n, K), p = n / N, q = (N - n) / N;
      const pmf = (k) => (p === 0 || q === 0 ? 1 : dbinomRaw(k, K, p, q) * dbinomRaw(n - k, N - K, p, q) / dbinomRaw(n, N, p, q));
      const mode = Math.floor((n + 1) * (K + 1) / (N + 2));
      // sum away from the mode, so a small tail is added up directly
      const tail = (from, step) => {
        let s = 0;
        for (let i = from; i >= lo && i <= hi; i += step) {
          const v = pmf(i);
          s += v;
          if (v <= s * 1e-17) break;
        }
        return Math.min(1, s);
      };
      return integerDist({
        support: [lo, hi], mean: n * K / N, variance: N > 1 ? n * (K / N) * (1 - K / N) * (N - n) / (N - 1) : 0, pmf,
        tails: (k) => {
          if (k < mode) { const c = tail(k, -1); return [c, 1 - c]; }
          const s = tail(k + 1, 1);
          return [1 - s, s];
        },
      });
    },
    'discrete-uniform': ({ a, b }) => {
      const m = b - a + 1;
      return integerDist({
        support: [a, b], mean: (a + b) / 2, variance: (m * m - 1) / 12,
        pmf: () => 1 / m, tails: (k) => [(k - a + 1) / m, (b - k) / m],
      });
    },
    table: (params) => {
      const w = params.probs !== undefined ? params.probs : params.weights;
      const sum = w.reduce((a, b) => a + b, 0);
      const rows = params.values.map((x, i) => [x, w[i] / sum]).sort((a, b) => a[0] - b[0]);
      const xs = rows.map((r) => r[0]), ps = rows.map((r) => r[1]);
      const add = (test) => Math.min(1, ps.reduce((s, q, i) => (test(xs[i]) ? s + q : s), 0));
      const mean = rows.reduce((s, [x, q]) => s + x * q, 0);
      return {
        support: [xs[0], xs[xs.length - 1]], values: xs, mean,
        variance: rows.reduce((s, [x, q]) => s + q * (x - mean) * (x - mean), 0),
        lattice: xs.every(Number.isInteger),
        pmf: (x) => { const i = xs.indexOf(x); return i < 0 ? 0 : ps[i]; },
        cdf: (x) => add((v) => v <= x), sf: (x) => add((v) => v > x),
        cdfLeft: (x) => add((v) => v < x), sfLeft: (x) => add((v) => v >= x),
        quantile: (p) => {
          if (!(p >= 0 && p <= 1)) return NaN;
          let c = 0;
          for (let i = 0; i < xs.length; i++) { c += ps[i]; if (ps[i] > 0 && c >= p * (1 - 1e-12)) return xs[i]; }
          for (let i = xs.length - 1; i >= 0; i--) if (ps[i] > 0) return xs[i];
          return NaN;
        },
      };
    },
    uniform: ({ a, b }) => continuousDist({
      support: [a, b], mean: (a + b) / 2, variance: (b - a) * (b - a) / 12,
      pdf: () => 1 / (b - a), tails: (x) => [(x - a) / (b - a), (b - x) / (b - a)],
      quantile: (p) => (p >= 0 && p <= 1 ? a + p * (b - a) : NaN),
    }),
    normal: ({ mean, sd, variance }) => {
      const s = sd !== undefined ? sd : Math.sqrt(variance);
      return continuousDist({
        support: [-Infinity, Infinity], mean, variance: s * s,
        pdf: (x) => phi((x - mean) / s) / s, tails: (x) => normalPQ((x - mean) / s),
        quantile: (p) => (p >= 0 && p <= 1 ? mean + s * normalQuantile(p) : NaN),
      });
    },
    exponential: ({ rate, scale }) => {
      const l = rate !== undefined ? rate : 1 / scale;
      return continuousDist({
        support: [0, Infinity], mean: 1 / l, variance: 1 / (l * l),
        pdf: (x) => l * Math.exp(-l * x), tails: (x) => [-Math.expm1(-l * x), Math.exp(-l * x)],
        quantile: (p) => (p >= 0 && p <= 1 ? -Math.log1p(-p) / l : NaN),
      });
    },
    gamma: ({ shape, rate, scale }) => {
      const l = rate !== undefined ? rate : 1 / scale;
      return continuousDist({
        support: [0, Infinity], mean: shape / l, variance: shape / (l * l),
        pdf: (x) => {
          if (x === 0) return shape < 1 ? Infinity : shape === 1 ? l : 0;
          return shape < 1 ? dpoisRaw(shape, x * l) * shape / x : dpoisRaw(shape - 1, x * l) * l;
        },
        tails: (x) => gammaPQ(shape, x * l),
      });
    },
    beta: ({ alpha: a, beta: b }) => continuousDist({
      support: [0, 1], mean: a / (a + b), variance: a * b / ((a + b) * (a + b) * (a + b + 1)),
      pdf: (x) => {
        if (x === 0) return a < 1 ? Infinity : a === 1 ? b : 0;
        if (x === 1) return b < 1 ? Infinity : b === 1 ? a : 0;
        return dbinomRaw(a, a + b, x, 1 - x) * a * (b / (a + b)) / (x * (1 - x));
      },
      tails: (x) => betaPQ(a, b, x, 1 - x),
    }),
    'chi-square': ({ df }) => build.gamma({ shape: df / 2, rate: 0.5 }),
    t: ({ df: v }) => {
      const k = lgamma((v + 1) / 2) - lgamma(v / 2) - 0.5 * Math.log(v * Math.PI);
      const tails = (x) => {
        const x2 = x * x;
        const tail = 0.5 * betaPQ(v / 2, 0.5, v / (v + x2), x2 / (v + x2))[0];
        return x >= 0 ? [1 - tail, tail] : [tail, 1 - tail];
      };
      return continuousDist({
        support: [-Infinity, Infinity], mean: v > 1 ? 0 : NaN, variance: v > 2 ? v / (v - 2) : v > 1 ? Infinity : NaN,
        pdf: (x) => Math.exp(k - (v + 1) / 2 * Math.log1p(x * x / v)), tails,
        quantile: (p) => {
          if (!(p >= 0 && p <= 1)) return NaN;
          if (p === 0 || p === 1) return p ? Infinity : -Infinity;
          if (p === 0.5) return 0;
          const q = solve(tails, Math.max(p, 1 - p), 0, Infinity);
          return p < 0.5 ? -q : q;
        },
      });
    },
    f: ({ df1: a, df2: b }) => {
      const tails = (x) => betaPQ(a / 2, b / 2, a * x / (a * x + b), b / (a * x + b));
      return continuousDist({
        support: [0, Infinity], mean: b > 2 ? b / (b - 2) : Infinity,
        variance: b > 4 ? 2 * b * b * (a + b - 2) / (a * (b - 2) * (b - 2) * (b - 4)) : b > 2 ? Infinity : NaN,
        pdf: (x) => {
          if (x === 0) return a < 2 ? Infinity : a === 2 ? 1 : 0;
          const s = a * x + b, u = a * x / s, w = b / s;
          return dbinomRaw(a / 2, (a + b) / 2, u, w) * (a / 2) * (b / (a + b)) / (u * w) * (a * b) / (s * s);
        },
        tails,
      });
    },
    lognormal: ({ meanlog: m, sdlog: s }) => continuousDist({
      support: [0, Infinity], mean: Math.exp(m + s * s / 2), variance: Math.expm1(s * s) * Math.exp(2 * m + s * s),
      pdf: (x) => (x > 0 ? phi((Math.log(x) - m) / s) / (s * x) : 0),
      tails: (x) => normalPQ((Math.log(x) - m) / s),
      quantile: (p) => (p >= 0 && p <= 1 ? Math.exp(m + s * normalQuantile(p)) : NaN),
    }),
  };

  /**
   * make(name, params?, extra?) → a distribution object:
   * { name, type, params, form, convention, support, mean, variance, sd, lattice, density,
   *   pmf | pdf, cdf, sf, cdfLeft, sfLeft, quantile }. Throws Error on bad input.
   */
  function make(name, params, extra) {
    const errors = validate(name, params, extra);
    if (errors.length) throw new Error(errors.join(' '));
    const d = DEFS[name];
    const form = formOf(name, params, extra && extra.form);
    const conv = conventionOf(name, extra && extra.convention);
    let used = params || {};
    if (name !== 'table') {
      used = {};
      paramKeys(name, form).forEach((k) => { used[k] = params && params[k] !== undefined ? params[k] : d.def[k]; });
    }
    const out = build[name](used, conv);
    out.name = name;
    out.type = d.type;
    out.params = used;
    out.form = form;
    out.convention = conv;
    out.sd = Math.sqrt(out.variance);
    out.density = d.type === 'discrete' ? out.pmf : out.pdf;
    return out;
  }

  // ==================================================================
  // queries
  // ==================================================================
  /**
   * Probability asked for by q = { type: 'le'|'lt'|'ge'|'gt'|'between', a, b }.
   * With continuity = true (for a continuous distribution standing in for an
   * integer one) each end is moved half a unit.
   */
  function prob(d, q, continuity) {
    let { type, a, b } = q;
    if (continuity) {
      if (type === 'le') a = Math.floor(a) + 0.5;
      else if (type === 'lt') a = Math.ceil(a) - 0.5;
      else if (type === 'ge') a = Math.ceil(a) - 0.5;
      else if (type === 'gt') a = Math.floor(a) + 0.5;
      else if (type === 'between') { a = Math.ceil(a) - 0.5; b = Math.floor(b) + 0.5; }
    }
    switch (type) {
      case 'le': return d.cdf(a);
      case 'lt': return d.cdfLeft(a);
      case 'ge': return d.sfLeft(a);
      case 'gt': return d.sf(a);
      case 'between': {
        if (!(b >= a)) return 0;
        // subtract on the side where the numbers are small
        const v = d.cdfLeft(a) > 0.5 ? d.sfLeft(a) - d.sf(b) : d.cdf(b) - d.cdfLeft(a);
        return Math.max(0, v);
      }
      default: return NaN;
    }
  }

  // ==================================================================
  // sampling
  // ==================================================================
  /** Seeded generator (mulberry32) returning numbers in (0, 1). */
  function rng(seed) {
    let s = Math.floor(isNum(seed) ? seed : Math.random() * 4294967296) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let x = s;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return (((x ^ (x >>> 14)) >>> 0) + 0.5) / 4294967296;
    };
  }
  const gauss = (u) => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  /** Gamma(a, 1) by Marsaglia and Tsang. */
  function gammaDraw(a, u) {
    if (a < 1) return gammaDraw(a + 1, u) * Math.pow(u(), 1 / a);
    const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x, v;
      do { x = gauss(u); v = 1 + c * x; } while (v <= 0);
      v = v * v * v;
      if (Math.log(u()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  }
  /** A function returning one draw from d using the generator u. */
  function sampler(d, u) {
    const q = d.params;
    switch (d.name) {
      case 'normal': return () => d.mean + d.sd * gauss(u);
      case 'lognormal': return () => Math.exp(q.meanlog + q.sdlog * gauss(u));
      case 'gamma': { const l = q.rate !== undefined ? q.rate : 1 / q.scale; return () => gammaDraw(q.shape, u) / l; }
      case 'chi-square': return () => 2 * gammaDraw(q.df / 2, u);
      case 'beta': return () => { const x = gammaDraw(q.alpha, u), y = gammaDraw(q.beta, u); return x + y > 0 ? x / (x + y) : (u() < d.mean ? 1 : 0); };
      case 't': return () => gauss(u) / Math.sqrt(2 * gammaDraw(q.df / 2, u) / q.df);
      case 'f': return () => (gammaDraw(q.df1 / 2, u) / q.df1) / (gammaDraw(q.df2 / 2, u) / q.df2);
      default:
    }
    if (d.type === 'discrete' && !d.values) {
      // a cumulative table over all but a negligible tail, searched by bisection
      const lo = d.quantile(1e-12), hi = d.quantile(1 - 1e-12);
      if (hi - lo <= 2e5) {
        const c = [];
        let s = d.cdfLeft(lo);
        for (let k = lo; k <= hi; k++) { s += d.pmf(k); c.push(s); }
        return () => {
          const v = u();
          let a = -1, b = c.length - 1;
          while (b - a > 1) { const m = (a + b) >> 1; if (c[m] >= v) b = m; else a = m; }
          return lo + b;
        };
      }
    }
    return () => d.quantile(u());
  }
  /** n draws from d; seed is a number or a generator from rng(). */
  function sample(d, n, seed) {
    const next = sampler(d, typeof seed === 'function' ? seed : rng(seed));
    return Array.from({ length: n }, next);
  }
  /** n means, each of k draws. */
  function sampleMeans(d, n, k, seed) {
    const next = sampler(d, typeof seed === 'function' ? seed : rng(seed));
    return Array.from({ length: n }, () => { let s = 0; for (let i = 0; i < k; i++) s += next(); return s / k; });
  }
  /** Density-scaled histogram of values over [lo, lo + bins·width]; values outside are counted in `outside`. */
  function histogram(values, lo, width, bins) {
    const counts = new Array(bins).fill(0);
    let outside = 0;
    values.forEach((v) => {
      let i = Math.floor((v - lo) / width);
      if (i === bins && v <= lo + bins * width) i -= 1;
      if (i >= 0 && i < bins) counts[i] += 1; else outside += 1;
    });
    const n = values.length || 1;
    return { counts, outside, bars: counts.map((c, i) => ({ x0: lo + i * width, x1: lo + (i + 1) * width, count: c, density: c / (n * width) })) };
  }

  // ==================================================================
  // formatting
  // ==================================================================
  const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻' };
  function plain(v, o) {
    try { return Number(v).toLocaleString(O.locale || undefined, o).replace(/^-/, '−'); } catch (e) { return String(v).replace(/^-/, '−'); }
  }
  /** A number with `digits` significant figures; powers of ten for very small or large ones. */
  function format(v, digits) {
    const dg = digits || O.digits || 4;
    if (v !== v) return t('undefinedValue');
    if (v === Infinity) return '∞';
    if (v === -Infinity) return '−∞';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a < 1e-4 || a >= 1e9) {
      let e = Math.floor(Math.log10(a)), m = v / Math.pow(10, e);
      if (Math.abs(+m.toFixed(dg - 1)) >= 10) { m /= 10; e += 1; }
      return plain(m, { maximumFractionDigits: dg - 1 }) + '×10' + String(e).split('').map((c) => SUP[c]).join('');
    }
    if (Number.isInteger(v)) return plain(v, { maximumFractionDigits: 0 });
    return plain(v, { maximumSignificantDigits: Math.max(dg, Math.min(12, Math.floor(Math.log10(a)) + 2)) });
  }
  /** Probabilities close to 1 keep enough digits to show they are not 1. */
  function formatProb(p) {
    const dg = O.digits || 4;
    if (p < 1 && p > 0.999) {
      const extra = Math.min(12, Math.ceil(-Math.log10(1 - p)) + 2);
      return plain(p, { maximumFractionDigits: extra });
    }
    return format(p);
  }

  // ==================================================================
  // the explorer widget
  // ==================================================================
  const h = (...a) => Study.h(...a);
  const SVGNS = 'http://www.w3.org/2000/svg';
  let uid = 0;
  const QUERIES = ['le', 'lt', 'ge', 'gt', 'between', 'quantile', 'none'];

  function readSpec(host) {
    const sc = host.querySelector(':scope > script[type="application/json"]');
    if (!sc) return null;
    try { return JSON.parse(sc.textContent); } catch (e) { console.error('[distributions] spec is not valid JSON', e); return null; }
  }

  /**
   * What a loaded value asks of an explorer with the parameters `names`: → { params, query } holding
   * only what it mentions, or null when it mentions neither. Numbers may be written as text.
   */
  function readLoad(detail, names) {
    const num = (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v);
    const params = {}, query = {};
    const from = Object.assign({}, detail, isObj(detail.params) ? detail.params : {});
    names.forEach((k) => { if (from[k] !== undefined) params[k] = num(from[k]); });
    const q = isObj(detail.query) ? detail.query : {};
    [['type', 'queryType'], ['a', 'queryA'], ['b', 'queryB'], ['p', 'queryP']].forEach(([k, flat]) => {
      const v = q[k] !== undefined ? q[k] : detail[flat];
      if (v !== undefined) query[k] = k === 'type' ? v : num(v);
    });
    return Object.keys(params).length || Object.keys(query).length ? { params, query } : null;
  }

  /** "X ~ Poisson(λ = 4)". */
  function notation(d, variable) {
    const inner = d.name === 'table' ? '' : '(' + Object.keys(d.params).map((k) => paramName(k) + ' = ' + format(d.params[k])).join(', ') + ')';
    return variable + ' ~ ' + nameOf(d.name) + inner;
  }

  /** A comparison distribution: given outright, or matched to d's mean and variance. */
  function compareDist(c, d) {
    if (!c) return null;
    try {
      if (c.match === 'normal') return d.sd > 0 && isFinite(d.sd) && isFinite(d.mean) ? make('normal', { mean: d.mean, sd: d.sd }) : null;
      if (c.match === 'poisson') return d.mean > 0 && isFinite(d.mean) ? make('poisson', { lambda: d.mean }) : null;
      return make(c.name, c.params, c);
    } catch (e) { return null; }
  }

  /** The x interval worth drawing for d. */
  function viewRange(d) {
    if (d.values) return [d.support[0], d.support[1]];
    const [lo, hi] = d.support;
    if (isFinite(lo) && isFinite(hi) && (d.type === 'continuous' || hi - lo <= 40)) return [lo, hi];
    const eps = d.type === 'discrete' ? 5e-4 : 2e-3;
    let a = d.quantile(eps), b = d.quantile(1 - eps);
    const q1 = d.quantile(0.25), q3 = d.quantile(0.75), iqr = q3 - q1;
    if (iqr > 0 && b - a > 10 * iqr) { a = Math.max(a, d.quantile(0.5) - 5 * iqr); b = Math.min(b, d.quantile(0.5) + 5 * iqr); }
    if (d.type === 'continuous' && lo === 0 && a < 0.25 * b) a = 0;
    if (d.type === 'discrete' && isFinite(lo) && a - lo <= 3) a = lo;
    return [a, b];
  }

  /** The smallest 1, 2, 2.5 or 5 × power of ten that is at least raw. */
  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw * 0.999) || 10 * p;
  }
  function niceTicks(lo, hi, count) {
    const span = hi - lo;
    if (!(span > 0)) return [lo];
    const step = niceStep(span / Math.max(1, count));
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12) || 0);
    return out;
  }
  const tickLabel = (v) => format(v, 3);

  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function mount(host, spec) {
    if (!host || host.dataset.distDone) return null;
    spec = spec || readSpec(host);
    if (!spec || !isObj(spec.dist)) return null;
    const base = spec.dist;
    let dist;
    try { dist = make(base.name, base.params, base); } catch (e) { console.error('[distributions] ' + e.message); return null; }
    host.dataset.distDone = '1';
    const id = 'dist' + (++uid);
    const variable = spec.variable || t('variable');
    const xName = spec.xLabel || variable;
    const form = dist.form, convention = dist.convention;
    const labels = base.paramLabels || {};
    const start = Object.assign({}, dist.params);
    const st = {
      params: Object.assign({}, dist.params),
      view: ['density', 'cdf', 'both'].includes(spec.view) ? spec.view : O.view,
      query: { type: 'le', a: null, b: null, p: 0.5 },
      cursor: null,
      continuity: spec.compare ? spec.compare.continuity !== false : true,
      samples: null, meanOf: 1, draws: 0, gen: null,
    };
    const integerLike = () => dist.type === 'discrete' && dist.lattice;
    const roundX = (v) => (integerLike() ? Math.round(v) : +v.toPrecision(4));

    function setQuery(q) {
      const type = q && QUERIES.includes(q.type) ? q.type : 'le';
      const mid = isNum(dist.mean) ? dist.mean : dist.quantile(0.5);
      const a = q && isNum(q.a) ? q.a : roundX(type === 'between' ? dist.quantile(0.25) : mid);
      const b = q && isNum(q.b) ? q.b : roundX(dist.quantile(0.75));
      st.query = { type, a, b, p: q && isNum(q.p) ? q.p : 0.9 };
    }
    setQuery(spec.query);

    // ---------- skeleton ----------
    const ui = h('div', { class: 'dist-ui' });
    const note = h('p', { class: 'dist-note', role: 'status' });
    const story = spec.story ? h('p', { class: 'dist-story', text: spec.story }) : null;
    const notationLine = h('p', { class: 'dist-notation m' });
    const errors = h('p', { class: 'dist-error', role: 'alert' });
    if (story) ui.append(story);

    const presets = Array.isArray(spec.presets) ? spec.presets : [];
    if (presets.length) {
      const row = h('div', { class: 'dist-presets', role: 'group', 'aria-label': t('presetsLabel') });
      presets.forEach((pr) => {
        row.append(h('button', {
          type: 'button', class: 'btn', text: pr.label, onclick: () => {
            const next = Object.assign({}, st.params, pr.params || {});
            const bad = validate(dist.name, next, base);
            if (bad.length) { errors.textContent = bad.join(' '); return; }
            st.params = next;
            dist = make(dist.name, next, { form, convention });
            if (pr.query) setQuery(pr.query);
            note.textContent = pr.note || '';
            errors.textContent = '';
            clearSamples();
            syncParams(); syncQuery(); render();
          },
        }));
      });
      ui.append(row, note);
    }
    ui.append(notationLine);

    // ---------- parameters ----------
    const fields = {};
    const paramBox = h('div', { class: 'dist-params' });
    Object.keys(dist.name === 'table' ? {} : dist.params).forEach((key) => {
      const rule = DEFS[dist.name].params[key];
      const given = (base.sliders && base.sliders[key]) || {};
      const d0 = rule.slider;
      const min = isNum(given.min) ? given.min : Math.min(d0[0], st.params[key]);
      const max = isNum(given.max) ? given.max : Math.max(d0[1], st.params[key] * (st.params[key] > d0[1] ? 2 : 1));
      const step = isNum(given.step) ? given.step : rule.int ? Math.max(1, Math.round((max - min) / 200)) : d0[2];
      const label = labels[key] || paramName(key);
      const range = h('input', { type: 'range', min, max, step, 'aria-label': t('sliderLabel', { param: label }) });
      const num = h('input', { type: 'number', name: key, step: rule.int ? 1 : 'any', inputmode: rule.int ? 'numeric' : 'decimal' });
      fields[key] = { range, num };
      const apply = () => {
        // take every field as it now reads, so that values which are only valid together can be
        // typed or loaded one at a time, in any order
        const next = readParams();
        const bad = validate(dist.name, next, { convention });
        num.setAttribute('aria-invalid', String(bad.length > 0));
        errors.textContent = bad.join(' ');
        if (bad.length) return;
        Object.keys(fields).forEach((k) => fields[k].num.setAttribute('aria-invalid', 'false'));
        st.params = next;
        dist = make(dist.name, next, { form, convention });
        note.textContent = '';
        clearSamples();
        render();
      };
      range.addEventListener('input', () => { num.value = range.value; apply(); });
      num.addEventListener('input', () => {
        const v = num.value.trim() === '' ? NaN : Number(num.value);
        if (isNum(v)) range.value = v;
        apply();
      });
      paramBox.append(h('div', { class: 'dist-param' },
        h('label', { class: 'field' }, h('span', { class: 'm', text: label }), num), range));
    });
    function readParams() {
      const next = Object.assign({}, st.params);
      Object.keys(fields).forEach((k) => {
        const v = fields[k].num.value.trim();
        next[k] = v === '' ? NaN : Number(v);
      });
      return next;
    }
    function syncParams() {
      Object.keys(fields).forEach((k) => {
        fields[k].num.value = st.params[k];
        fields[k].range.value = st.params[k];
        fields[k].num.setAttribute('aria-invalid', 'false');
      });
    }
    if (paramBox.childNodes.length) ui.append(paramBox);
    ui.append(errors);

    // ---------- query ----------
    // the names let Study.send, load buttons and preset rows set the question (queryType, queryA, …)
    const qSelect = h('select', { name: 'queryType' }, QUERIES.map((q) => h('option', { value: q, text: t('query_' + q, { x: variable }) })));
    const numField = (label, key) => {
      const input = h('input', { type: 'number', name: 'query' + key.toUpperCase(), step: 'any', inputmode: 'decimal' });
      const wrap = h('label', { class: 'field dist-q' }, h('span', { text: label }), input);
      input.addEventListener('input', () => {
        const v = input.value.trim() === '' ? NaN : Number(input.value);
        const bad = !isNum(v) || (key === 'p' && (v < 0 || v > 1));
        input.setAttribute('aria-invalid', String(bad));
        errors.textContent = bad ? (key === 'p' ? t('errorProbability') : t('errorNumber', { param: label })) : '';
        if (!bad) { st.query[key] = v; render(); }
      });
      return { wrap, input, key };
    };
    const qa = numField(t('aLabel'), 'a'), qb = numField(t('bLabel'), 'b'), qp = numField(t('pLabel'), 'p');
    function syncQuery() {
      const q = st.query;
      qSelect.value = q.type;
      [qa, qb, qp].forEach((f) => { f.input.value = q[f.key]; f.input.setAttribute('aria-invalid', 'false'); });
      qa.wrap.hidden = q.type === 'quantile' || q.type === 'none';
      qb.wrap.hidden = q.type !== 'between';
      qp.wrap.hidden = q.type !== 'quantile';
    }
    qSelect.addEventListener('change', () => {
      if (!QUERIES.includes(qSelect.value)) { syncQuery(); return; }
      st.query.type = qSelect.value;
      if (st.query.type === 'between' && !(st.query.b > st.query.a)) st.query.b = Math.max(st.query.a, roundX(dist.quantile(0.9)));
      errors.textContent = '';
      syncQuery(); render();
    });
    const queryRow = h('div', { class: 'controls dist-query' },
      h('label', { class: 'field' }, h('span', { text: t('queryLabel') }), qSelect), qa.wrap, qb.wrap, qp.wrap);
    const viewBtns = ['density', 'cdf', 'both'].map((v) => h('button', {
      type: 'button', class: 'btn', 'data-view': v, text: t(v === 'density' ? (dist.type === 'discrete' ? 'viewPmf' : 'viewPdf') : v === 'cdf' ? 'viewCdf' : 'viewBoth'),
      onclick: () => { st.view = v; render(); },
    }));
    queryRow.append(h('div', { class: 'dist-views', role: 'group', 'aria-label': t('viewLabel') }, viewBtns));
    ui.append(queryRow);

    const result = h('div', { class: 'out dist-result', role: 'status' });
    ui.append(result);

    let contBox = null;
    if (spec.compare && dist.type === 'discrete') {
      contBox = h('input', { type: 'checkbox' });
      contBox.checked = st.continuity;
      contBox.addEventListener('change', () => { st.continuity = contBox.checked; render(); });
      ui.append(h('label', { class: 'dist-check' }, contBox, h('span', { text: t('continuityLabel') })));
    }

    const plots = h('div', { class: 'dist-plots' });
    const mk = () => {
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('class', 'dist-svg');
      svg.setAttribute('role', 'img');
      return svg;
    };
    const svgD = mk(), svgC = mk();
    plots.append(svgD, svgC);
    const legend = h('ul', { class: 'dist-legend', role: 'list', 'aria-label': t('legendLabel') });
    ui.append(plots, legend);

    // ---------- cursor ----------
    const cursorInput = h('input', { type: 'range', min: 0, max: 1, step: 'any' });
    const cursorOut = h('p', { class: 'dist-read', role: 'status' });
    cursorInput.addEventListener('input', () => { st.cursor = Number(cursorInput.value); drawCursor(); });
    ui.append(h('label', { class: 'field dist-cursor' }, h('span', { text: t('cursorLabel', { x: variable }) }), cursorInput), cursorOut);

    const stats = h('dl', { class: 'dist-stats' });
    ui.append(stats);

    // ---------- sampling ----------
    const sampling = spec.sampling === false || O.sampling === false ? null : Object.assign({}, isObj(spec.sampling) ? spec.sampling : {});
    const sampleInfo = h('p', { class: 'dist-read', role: 'status' });
    let sizeInput = null, meanInput = null, seedInput = null;
    if (sampling) {
      const numIn = (value, min, max) => h('input', { type: 'number', min, max, step: 1, inputmode: 'numeric', value });
      sizeInput = numIn(sampling.n || O.sampleSize, 1, O.maxSamples);
      meanInput = numIn(sampling.meanOf || 1, 1, O.maxMeanOf);
      seedInput = numIn(isNum(sampling.seed) ? sampling.seed : O.seed, 0, 4294967295);
      [meanInput, seedInput].forEach((i) => i.addEventListener('change', () => { clearSamples(); render(); }));
      const draw = () => {
        const n = Math.round(Number(sizeInput.value)), k = Math.round(Number(meanInput.value)), seed = Math.round(Number(seedInput.value));
        const bad = [];
        const check = (input, v, min, max, label) => {
          const no = !(v >= min && v <= max);
          input.setAttribute('aria-invalid', String(no));
          if (no) bad.push(t('errorRange', { param: label, min, max }));
        };
        check(sizeInput, n, 1, O.maxSamples, t('sampleSizeLabel'));
        check(meanInput, k, 1, O.maxMeanOf, t('meanOfLabel'));
        check(seedInput, seed, 0, 4294967295, t('seedLabel'));
        if (!bad.length && n * k > O.maxDraws) bad.push(t('errorDraws', { max: format(O.maxDraws) }));
        errors.textContent = bad.join(' ');
        if (bad.length) return;
        if (!st.samples || st.meanOf !== k) { st.samples = []; st.gen = rng(seed); st.meanOf = k; }
        const more = k === 1 ? sample(dist, n, st.gen) : sampleMeans(dist, n, k, st.gen);
        st.samples = st.samples.concat(more).slice(-O.maxSamples);
        render();
      };
      ui.append(h('details', { class: 'dist-sampling' },
        h('summary', { text: t('samplingLabel') }),
        h('div', { class: 'controls' },
          h('label', { class: 'field' }, h('span', { text: t('sampleSizeLabel') }), sizeInput),
          h('label', { class: 'field' }, h('span', { text: t('meanOfLabel') }), meanInput),
          h('label', { class: 'field' }, h('span', { text: t('seedLabel') }), seedInput),
          h('button', { type: 'button', class: 'btn primary dist-draw', text: t('drawLabel'), onclick: draw }),
          h('button', { type: 'button', class: 'btn dist-clear', text: t('clearLabel'), onclick: () => { clearSamples(); render(); } })),
        sampleInfo));
    }
    function clearSamples() { st.samples = null; st.gen = null; }

    /** A whole state at once: { <param>…, params?, query? | queryType, queryA, queryB, queryP }. */
    host.addEventListener('load', (e) => {
      if (e.target !== host || !isObj(e.detail)) return;
      const got = readLoad(e.detail, Object.keys(fields));
      if (!got) return;
      const params = Object.assign({}, st.params, got.params);
      const query = Object.assign({}, st.query, got.query);
      // moving to "between" keeps the old bounds only if they still make sense
      if (got.query.type === 'between' && !('b' in got.query) && !(query.b > query.a)) query.b = Math.max(query.a, roundX(dist.quantile(0.9)));
      const bad = Object.keys(got.params).length ? validate(dist.name, params, { convention }) : [];
      bad.push(...queryProblems(query));
      errors.textContent = bad.join(' ');
      if (bad.length) return;
      if (Object.keys(got.params).length) {
        st.params = params;
        dist = make(dist.name, params, { form, convention });
        clearSamples();
      }
      st.query = query;
      note.textContent = '';
      syncParams(); syncQuery(); render();
    });

    function queryProblems(q) {
      const out = [];
      if (!QUERIES.includes(q.type)) return [t('errorQuery', { type: q.type, types: QUERIES.join(', ') })];
      [['a', 'aLabel'], ['b', 'bLabel'], ['p', 'pLabel']].forEach(([k, name]) => {
        if (!isNum(q[k])) out.push(t('errorNumber', { param: t(name) }));
      });
      if (!out.length && !(q.p >= 0 && q.p <= 1)) out.push(t('errorProbability'));
      if (!out.length && q.type === 'between' && q.a > q.b) out.push(t('errorNotAbove', { a: t('aLabel'), b: t('bLabel') }));
      return out;
    }

    const sc = host.querySelector(':scope > script[type="application/json"]');
    if (sc) sc.after(ui); else host.append(ui);

    const data = spec.data && Array.isArray(spec.data.values) ? spec.data.values.filter(isNum) : null;
    const dataLabel = (spec.data && spec.data.label) || t('dataLabel');

    // ---------- drawing ----------
    let geo = null;

    /** Everything the plots show for the current state. */
    function scene() {
      const means = st.samples && st.meanOf > 1;
      let main = dist, cmp = compareDist(spec.compare, dist), range;
      if (means) {
        // the sampling distribution of the mean: compare with the normal limit
        const se = dist.sd / Math.sqrt(st.meanOf);
        cmp = null;
        main = se > 0 && isFinite(se) && isFinite(dist.mean) ? make('normal', { mean: dist.mean, sd: se }) : null;
        if (main) range = viewRange(main);
        else { const s = st.samples.slice().sort((a, b) => a - b); range = [s[Math.floor(s.length * 0.01)], s[Math.floor(s.length * 0.99)]]; }
      } else {
        range = viewRange(dist);
        if (cmp) {
          const r = viewRange(cmp);
          range = [Math.min(range[0], Math.max(r[0], 2 * range[0] - range[1])), Math.max(range[1], Math.min(r[1], 2 * range[1] - range[0]))];
          if (isFinite(dist.support[0]) && dist.type === 'discrete') range[0] = Math.max(range[0], dist.support[0]);
        }
        if (data && data.length) range = [Math.min(range[0], ...data), Math.max(range[1], ...data)];
      }
      if (Array.isArray(spec.x) && !means) range = spec.x.slice(0, 2);
      let [lo, hi] = range;
      if (!(hi > lo)) { lo -= 1; hi += 1; }
      return { main, cmp, lo, hi, means, bars: !means && dist.type === 'discrete' };
    }

    /** Histogram bars for samples or observed data. */
    function bins(values, s) {
      if (s.bars) {
        // relative frequency of each value
        const count = new Map();
        values.forEach((v) => count.set(v, (count.get(v) || 0) + 1));
        return [...count].map(([x, c]) => ({ x, y: c / values.length }));
      }
      const lattice = dist.type === 'discrete' && dist.lattice;
      let n = Math.max(8, Math.min(48, Math.ceil(Math.sqrt(values.length))));
      let lo = s.lo, w = (s.hi - s.lo) / n;
      if (lattice) {
        // bin edges midway between attainable means, so no bin catches more points than its neighbour
        const step = 1 / st.meanOf;
        w = Math.max(1, Math.round(w / step)) * step;
        lo = Math.floor(s.lo / step) * step - step / 2;
        n = Math.ceil((s.hi - lo) / w);
      }
      return histogram(values, lo, w, n).bars.map((b) => ({ x0: b.x0, x1: b.x1, y: b.density }));
    }

    /** Is x inside the queried region? */
    function inRegion(x, q) {
      switch (q.type) {
        case 'le': return x <= q.a;
        case 'lt': return x < q.a;
        case 'ge': return x >= q.a;
        case 'gt': return x > q.a;
        case 'between': return x >= q.a && x <= q.b;
        case 'quantile': return x <= dist.quantile(q.p);
        default: return false;
      }
    }
    function region(q) {
      switch (q.type) {
        case 'le': case 'lt': return [-Infinity, q.a];
        case 'ge': case 'gt': return [q.a, Infinity];
        case 'between': return [q.a, q.b];
        case 'quantile': return [-Infinity, dist.quantile(q.p)];
        default: return null;
      }
    }

    function discreteValues(d, lo, hi) {
      if (d.values) return d.values.filter((v) => v >= lo && v <= hi);
      const a = Math.max(Math.ceil(lo), d.support[0]), b = Math.min(Math.floor(hi), d.support[1]);
      const stride = Math.max(1, Math.ceil((b - a + 1) / 1500));
      const out = [];
      for (let k = a; k <= b; k += stride) out.push(k);
      return out;
    }

    function frame(svg, W, H, x0, x1, ymax, yTitle) {
      svg.replaceChildren();
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      const yt = niceTicks(0, ymax, Math.max(3, Math.floor(H / 56)));
      const L = Math.max(34, 12 + 7.4 * Math.max(...yt.map((v) => tickLabel(v).length))), R = 16, T = 30, B = 40;
      const X = (x) => L + (x - x0) / (x1 - x0) * (W - L - R);
      const Y = (y) => H - B - Math.min(y, ymax * 1.5) / ymax * (H - T - B);
      yt.forEach((v) => {
        el('line', { x1: L, y1: Y(v), x2: W - R, y2: Y(v), class: 'dist-grid' }, svg);
        el('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, svg).textContent = tickLabel(v);
      });
      const xt = niceTicks(x0, x1, Math.max(3, Math.floor((W - L - R) / 62)));
      xt.forEach((v) => {
        if (X(v) < L - 0.5 || X(v) > W - R + 0.5) return;
        el('line', { x1: X(v), y1: H - B, x2: X(v), y2: H - B + 4, class: 'dist-axis' }, svg);
        el('text', { x: X(v), y: H - B + 17, 'text-anchor': 'middle' }, svg).textContent = tickLabel(v);
      });
      el('line', { x1: L, y1: H - B, x2: W - R, y2: H - B, class: 'dist-axis' }, svg);
      el('text', { x: W - R, y: H - 6, 'text-anchor': 'end', class: 'dist-title' }, svg).textContent = xName;
      el('text', { x: 4, y: 14, class: 'dist-title' }, svg).textContent = yTitle;
      const defs = el('defs', {}, svg);
      const clip = el('clipPath', { id: id + '-clip' + (svg === svgC ? 'c' : 'd') }, defs);
      el('rect', { x: L, y: T - 4, width: Math.max(0, W - L - R), height: H - T - B + 5 }, clip);
      const plot = el('g', { 'clip-path': 'url(#' + clip.id + ')' }, svg);
      return { X, Y, L, R, T, B, W, H, plot, svg };
    }

    const curvePoints = (f, lo, hi, n) => Array.from({ length: n + 1 }, (_, i) => { const x = lo + (hi - lo) * i / n; return [x, f(x)]; });
    const pathOf = (pts, g) => pts.map(([x, y], i) => (i ? 'L' : 'M') + g.X(x).toFixed(2) + ' ' + g.Y(isNum(y) ? y : 1e300).toFixed(2)).join('');

    function markers(g, main, lo, hi, variableName) {
      if (!main || !isNum(main.mean) || main.mean < lo || main.mean > hi) return;
      const x = g.X(main.mean), bottom = g.H - g.B;
      el('line', { x1: x, y1: g.T - 6, x2: x, y2: bottom, class: 'dist-mean' }, g.svg);
      const txt = el('text', { x: Math.min(g.W - g.R, Math.max(g.L, x)), y: g.T - 10, class: 'dist-title', 'text-anchor': x > g.W * 0.7 ? 'end' : x < g.W * 0.3 ? 'start' : 'middle' }, g.svg);
      txt.textContent = t('meanMark', { v: format(main.mean, 3), x: variableName });
      if (isNum(main.sd) && main.sd > 0) {
        const a = g.X(Math.max(lo, main.mean - main.sd)), b = g.X(Math.min(hi, main.mean + main.sd)), y = bottom - 6;
        el('path', { d: 'M' + a + ' ' + (y - 4) + 'V' + (y + 4) + 'M' + a + ' ' + y + 'H' + b + 'M' + b + ' ' + (y - 4) + 'V' + (y + 4), class: 'dist-sd' }, g.svg);
      }
    }

    function drawDensity(s, W, H) {
      const { main, cmp, lo, hi } = s;
      const q = st.query;
      const vals = s.bars ? discreteValues(dist, lo, hi) : null;
      const pad = s.bars ? (vals.length > 1 ? Math.max((hi - lo) / vals.length, 1e-9) * 0.6 : 0.6) : 0;
      const x0 = lo - pad, x1 = hi + pad;
      const hist = st.samples ? bins(st.samples, s) : null;
      const obs = data && data.length && !s.means ? bins(data, s) : null;
      // y range: highest thing drawn, ignoring density spikes at the ends of the support
      let ymax = 0;
      const see = (v) => { if (isNum(v)) ymax = Math.max(ymax, v); };
      if (s.bars) vals.forEach((k) => see(dist.pmf(k)));
      const n = Math.max(120, Math.round(W / 2));
      const inner = (hi - lo) * 0.015;
      const curve = main && !s.bars ? curvePoints(main.density, x0, x1, n) : null;
      if (curve) curve.forEach(([x, y]) => { const spike = !isNum(main.density(main.support[0])) || !isNum(main.density(main.support[1])); if (!spike || (x > lo + inner && x < hi - inner)) see(y); });
      if (cmp && cmp.type === 'continuous') curvePoints(cmp.pdf, x0, x1, n).forEach((p) => see(Math.min(p[1], ymax * 2 || p[1])));
      if (cmp && cmp.type === 'discrete') discreteValues(cmp, lo, hi).forEach((k) => see(cmp.pmf(k)));
      [hist, obs].forEach((list) => { if (list) list.forEach((b) => see(b.y)); });
      ymax = (ymax || 1) * 1.08;
      const g = frame(svgD, W, H, x0, x1, ymax, t(s.bars ? 'pmfAxis' : 'pdfAxis'));
      const bottom = g.Y(0);
      const rect = (a, b, y, cls) => el('rect', { x: Math.min(a, b), y: g.Y(y), width: Math.max(1, Math.abs(b - a)), height: Math.max(0, bottom - g.Y(y)), class: cls }, g.plot);
      let slot = 0;
      if (s.bars) {
        let gap = Infinity;
        for (let i = 1; i < vals.length; i++) gap = Math.min(gap, g.X(vals[i]) - g.X(vals[i - 1]));
        slot = Math.min(44, isFinite(gap) ? gap : 44);
        vals.forEach((k) => {
          const on = q.type !== 'none' && inRegion(k, q);
          rect(g.X(k) - slot * 0.37, g.X(k) + slot * 0.37, dist.pmf(k), 'dist-bar' + (on ? ' on' : '') + (slot < 6 ? ' thin' : ''));
        });
      } else if (curve) {
        const reg = !s.means && region(q);
        if (reg) {
          const a = Math.max(x0, reg[0]), b = Math.min(x1, reg[1]);
          if (b > a) {
            const pts = curvePoints(main.density, a, b, Math.max(20, Math.round(n * (b - a) / (x1 - x0))));
            el('path', { d: 'M' + g.X(a) + ' ' + bottom + 'L' + pathOf(pts, g).slice(1) + 'L' + g.X(b) + ' ' + bottom + 'Z', class: 'dist-area' }, g.plot);
          }
          reg.forEach((v) => { if (isNum(v) && v >= x0 && v <= x1) el('line', { x1: g.X(v), y1: g.T, x2: g.X(v), y2: bottom, class: 'dist-bound' }, g.plot); });
        }
      }
      if (obs) obs.forEach((b) => (s.bars ? rect(g.X(b.x) - slot * 0.18, g.X(b.x) + slot * 0.18, b.y, 'dist-data') : rect(g.X(b.x0), g.X(b.x1), b.y, 'dist-data')));
      if (hist) {
        hist.forEach((b) => {
          if (!s.bars) rect(g.X(b.x0), g.X(b.x1), b.y, 'dist-hist');
          else el('circle', { cx: g.X(b.x), cy: g.Y(b.y), r: slot < 8 ? 2.5 : 4.5, class: 'dist-freq' }, g.plot);
        });
      }
      if (curve) el('path', { d: pathOf(curve, g), class: 'dist-curve' + (s.means ? ' cmp' : '') }, g.plot);
      if (cmp) {
        if (cmp.type === 'continuous') el('path', { d: pathOf(curvePoints(cmp.pdf, x0, x1, n), g), class: 'dist-curve cmp' }, g.plot);
        else discreteValues(cmp, lo, hi).forEach((k) => {
          const x = g.X(k), y = g.Y(cmp.pmf(k));
          el('path', { d: 'M' + x + ' ' + (y - 5) + 'l5 5l-5 5l-5 -5Z', class: 'dist-diamond' }, g.plot);
        });
      }
      markers(g, main, x0, x1, s.means ? t('meanName', { x: variable }) : variable);
      g.cursorLine = el('line', { x1: 0, x2: 0, y1: g.T, y2: bottom, class: 'dist-cur' }, g.plot);
      g.x0 = x0; g.x1 = x1;
      return g;
    }

    function drawCdf(s, W, H) {
      const { main, cmp, lo, hi } = s;
      const pad = s.bars ? Math.max(0.5, (hi - lo) * 0.04) : 0;
      const x0 = lo - pad, x1 = hi + pad;
      const g = frame(svgC, W, H, x0, x1, 1.04, t('cdfAxis'));
      const drawOne = (d, cls) => {
        if (d.type === 'discrete') {
          const vals = discreteValues(d, x0, x1);
          let prev = x0, y = d.cdfLeft(vals.length ? vals[0] : x1), path = 'M' + g.X(prev) + ' ' + g.Y(y);
          vals.forEach((v) => { y = d.cdf(v); path += 'H' + g.X(v) + 'M' + g.X(v) + ' ' + g.Y(y); });
          path += 'H' + g.X(x1);
          el('path', { d: path, class: cls }, g.plot);
          if (vals.length <= 30 && d === dist) vals.forEach((v) => {
            el('circle', { cx: g.X(v), cy: g.Y(d.cdfLeft(v)), r: 3, class: 'dist-open' }, g.plot);
            el('circle', { cx: g.X(v), cy: g.Y(d.cdf(v)), r: 3, class: 'dist-closed' }, g.plot);
          });
        } else el('path', { d: pathOf(curvePoints(d.cdf, x0, x1, Math.max(120, Math.round(W / 2))), g), class: cls }, g.plot);
      };
      if (main) drawOne(main, 'dist-curve' + (s.means ? ' cmp' : ''));
      if (cmp) drawOne(cmp, 'dist-curve cmp');
      const ecdf = (values, cls) => {
        const v = values.slice().sort((a, b) => a - b);
        const stride = Math.max(1, Math.floor(v.length / 600));
        let path = 'M' + g.X(x0) + ' ' + g.Y(0);
        for (let i = 0; i < v.length; i += stride) path += 'H' + g.X(v[i]).toFixed(2) + 'V' + g.Y(Math.min(1, (i + stride) / v.length)).toFixed(2);
        el('path', { d: path + 'H' + g.X(x1), class: cls }, g.plot);
      };
      if (data && data.length && !s.means) ecdf(data, 'dist-ecdf data');
      if (st.samples) ecdf(st.samples, 'dist-ecdf');
      const q = st.query;
      if (!s.means && q.type !== 'none') {
        const at = q.type === 'quantile' ? [dist.quantile(q.p)] : q.type === 'between' ? [q.a, q.b] : [q.a];
        at.forEach((v) => { if (isNum(v) && v >= x0 && v <= x1) el('line', { x1: g.X(v), y1: g.Y(0), x2: g.X(v), y2: g.Y(dist.cdf(v)), class: 'dist-bound' }, g.plot); });
        if (q.type === 'quantile') {
          const x = Math.max(x0, Math.min(x1, at[0]));
          el('path', { d: 'M' + g.X(x0) + ' ' + g.Y(q.p) + 'H' + g.X(x) + 'V' + g.Y(0), class: 'dist-bound' }, g.plot);
        }
      }
      g.cursorLine = el('line', { x1: 0, x2: 0, y1: g.T, y2: g.Y(0), class: 'dist-cur' }, g.plot);
      g.x0 = x0; g.x1 = x1;
      return g;
    }

    function legendItems(s) {
      const items = [];
      const add = (cls, text) => items.push(h('li', null, h('span', { class: 'dist-key ' + cls, 'aria-hidden': 'true' }), h('span', { text })));
      if (s.means) add('cmp', t('legendNormalLimit'));
      else add(s.bars ? 'bar' : 'curve', (base.label || nameOf(dist.name)));
      if (s.cmp) add(s.cmp.type === 'discrete' ? 'diamond' : 'cmp', (spec.compare.label || notation(s.cmp, variable)));
      if (!s.means && st.query.type !== 'none') add(s.bars ? 'on' : 'area', t('legendRegion'));
      if (st.samples) add(s.bars && st.view !== 'cdf' ? 'freq' : 'hist', s.means ? t('legendMeans', { k: st.meanOf }) : t('legendSamples'));
      if (data && data.length && !s.means) add('data', dataLabel);
      legend.replaceChildren(...items);
    }

    /** The queried probability as a sentence, plus the comparison. */
    function answer(s) {
      const q = st.query;
      const lines = [];
      const X = variable;
      if (q.type === 'none') return lines;
      if (q.type === 'quantile') {
        const x = dist.quantile(q.p);
        lines.push(['k', t('quantileResult', { p: format(q.p), x: X })], ['v', format(x, 5)]);
        if (dist.type === 'discrete') lines.push(['sub', t('quantileCheck', { x: X, a: format(x), p: formatProb(dist.cdf(x)) })]);
        const c = compareDist(spec.compare, dist);
        if (c) lines.push(['sub', t('compareQuantile', { name: spec.compare.label || nameOf(c.name), v: format(c.quantile(q.p), 5) })]);
        return lines;
      }
      const p = prob(dist, q);
      lines.push(['k', t('prob_' + q.type, { x: X, a: format(q.a), b: format(q.b) })], ['v', formatProb(p)]);
      const c = compareDist(spec.compare, dist);
      if (c) {
        const cont = st.continuity && dist.type === 'discrete' && dist.lattice && c.type === 'continuous';
        const pc = prob(c, q, cont);
        lines.push(['sub', t(cont ? 'compareCorrected' : 'compareResult', { name: spec.compare.label || nameOf(c.name), v: formatProb(pc), diff: format(Math.abs(pc - p), 2) })]);
      }
      if (st.samples && st.meanOf === 1) {
        const hit = st.samples.filter((v) => inRegion(v, q)).length / st.samples.length;
        lines.push(['sub', t('sampleShare', { v: formatProb(hit) })]);
      }
      return lines;
    }

    function statList(s) {
      const rows = [
        [t('meanLabel'), format(dist.mean)],
        [t('varianceLabel'), format(dist.variance)],
        [t('sdLabel'), format(dist.sd)],
        [t('supportLabel'), supportText(dist)],
      ];
      if (data && data.length) {
        const m = data.reduce((a, b) => a + b, 0) / data.length;
        const v = data.length > 1 ? data.reduce((a, b) => a + (b - m) * (b - m), 0) / (data.length - 1) : NaN;
        rows.push([t('dataStatsLabel', { label: dataLabel }), t('statsValue', { n: data.length, mean: format(m), sd: format(Math.sqrt(v)) })]);
      }
      stats.replaceChildren(...rows.map(([k, v]) => h('div', null, h('dt', { text: k }), h('dd', { text: v }))));
      if (!sampling) return;
      if (!st.samples) { sampleInfo.textContent = ''; return; }
      const n = st.samples.length;
      const m = st.samples.reduce((a, b) => a + b, 0) / n;
      const v = n > 1 ? st.samples.reduce((a, b) => a + (b - m) * (b - m), 0) / (n - 1) : NaN;
      const vals = { n: format(n), mean: format(m), sd: format(Math.sqrt(v)), k: st.meanOf, theoryMean: format(dist.mean), theorySd: format(dist.sd / Math.sqrt(st.meanOf)) };
      sampleInfo.textContent = t(st.meanOf > 1 ? 'meansSummary' : 'sampleSummary', vals);
    }

    function supportText(d) {
      const [lo, hi] = d.support;
      if (d.values) return '{' + (d.values.length > 8 ? d.values.slice(0, 7).map((v) => format(v)).join(', ') + ', …' : d.values.map((v) => format(v)).join(', ')) + '}';
      if (d.type === 'discrete') {
        if (!isFinite(hi)) return '{' + format(lo) + ', ' + format(lo + 1) + ', …}';
        return hi - lo < 4 ? '{' + Array.from({ length: hi - lo + 1 }, (_, i) => format(lo + i)).join(', ') + '}' : '{' + format(lo) + ', …, ' + format(hi) + '}';
      }
      return (isFinite(lo) ? '[' : '(') + format(lo) + ', ' + format(hi) + (isFinite(hi) ? ']' : ')');
    }

    function render() {
      const s = scene();
      const W = Math.max(280, Math.round(plots.clientWidth || 640));
      const H = Math.max(180, +(spec.height || O.height) || 280);
      notationLine.textContent = notation(dist, variable) + (dist.convention ? ' · ' + t(dist.convention === 'trials' ? 'conventionTrials' : 'conventionFailures') : '');
      viewBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
      svgD.style.display = st.view === 'cdf' ? 'none' : '';
      svgC.style.display = st.view === 'density' ? 'none' : '';
      geo = { s, list: [] };
      if (st.view !== 'cdf') geo.list.push(drawDensity(s, W, H));
      if (st.view !== 'density') geo.list.push(drawCdf(s, W, H));
      const lines = answer(s);
      result.replaceChildren(...lines.map(([cls, text]) => h('span', { class: cls === 'k' ? 'k' : cls === 'v' ? 'dist-value' : 'dist-sub', text })));
      result.hidden = !lines.length;
      const summary = { name: notation(dist, variable), x: xName, min: format(s.lo, 3), max: format(s.hi, 3), mean: format(dist.mean, 3), sd: format(dist.sd, 3) };
      const answerText = lines.filter((l) => l[0] !== 'sub').map((l) => l[1]).join(' = ');
      svgD.setAttribute('aria-label', t('densityChartLabel', summary) + ' ' + answerText);
      svgC.setAttribute('aria-label', t('cdfChartLabel', summary) + ' ' + answerText);
      legendItems(s);
      statList(s);
      // cursor range follows the view
      const g = geo.list[0];
      const lattice = s.bars && dist.lattice;
      // a round step, so the readout shows round positions
      const step = lattice ? 1 : niceStep((s.hi - s.lo) / 200);
      const cLo = +(Math.ceil(s.lo / step - 1e-9) * step).toPrecision(12), cHi = +(Math.floor(s.hi / step + 1e-9) * step).toPrecision(12);
      if (s.bars && dist.values) { cursorInput.min = 0; cursorInput.max = dist.values.length - 1; cursorInput.step = 1; }
      else { cursorInput.min = cLo; cursorInput.max = cHi; cursorInput.step = step; }
      let c = st.cursor;
      if (c === null || !(c >= +cursorInput.min && c <= +cursorInput.max)) {
        const mid = isNum(dist.mean) ? dist.mean : (s.lo + s.hi) / 2;
        c = s.bars && dist.values ? Math.floor(dist.values.length / 2) : +(Math.round(mid / step) * step).toPrecision(12);
      }
      cursorInput.value = c;
      st.cursor = Number(cursorInput.value);
      if (g) drawCursor();
    }

    function drawCursor() {
      if (!geo) return;
      const s = geo.s;
      const x = s.bars && dist.values ? dist.values[Math.round(st.cursor)] : +st.cursor.toPrecision(12);
      const d = s.means ? s.main : dist;
      geo.list.forEach((g) => {
        const px = g.X(x);
        g.cursorLine.setAttribute('x1', px);
        g.cursorLine.setAttribute('x2', px);
      });
      cursorInput.setAttribute('aria-valuetext', format(x));
      if (!d) { cursorOut.textContent = t('cursorBare', { x: xName, v: format(x) }); return; }
      const key = d.type === 'discrete' ? 'cursorDiscrete' : 'cursorContinuous';
      cursorOut.textContent = t(key, { x: xName, X: s.means ? t('meanName', { x: variable }) : variable, v: format(x), d: format(d.density(x)), cdf: formatProb(d.cdf(x)), sf: formatProb(d.sfLeft(x)) });
    }

    const point = (evt) => {
      if (!geo) return;
      const svg = evt.currentTarget;
      const g = geo.list.find((q) => q.svg === svg);
      if (!g) return;
      const box = svg.getBoundingClientRect();
      const px = (evt.clientX - box.left) / box.width * g.W;
      let x = g.x0 + (px - g.L) / (g.W - g.L - g.R) * (g.x1 - g.x0);
      if (geo.s.bars && dist.values) {
        let best = 0;
        dist.values.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(dist.values[best] - x)) best = i; });
        x = best;
      }
      cursorInput.value = x;
      st.cursor = Number(cursorInput.value);
      drawCursor();
    };
    [svgD, svgC].forEach((svg) => { svg.addEventListener('pointermove', point); svg.addEventListener('pointerdown', point); });

    syncParams(); syncQuery(); render();
    if (typeof ResizeObserver === 'function') {
      let lastW = plots.clientWidth, raf = 0;
      new ResizeObserver(() => {
        const w = plots.clientWidth;
        if (Math.abs(w - lastW) < 2) return;
        lastW = w;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(render);
      }).observe(plots);
    }
    return { state: st, redraw: render, get dist() { return dist; } };
  }

  Study.dist = {
    make, validate, prob, readLoad, rng, sample, sampleMeans, histogram, format,
    names: Object.keys(DEFS),
    special: { lgamma, erf, erfc, gammaPQ, betaPQ, normalPQ, normalQuantile },
    mount,
  };
  Study.define('distributions', {
    enhance(root) { Study.$$(root, '.dist-explorer').forEach((e) => mount(e)); },
  });
})();
