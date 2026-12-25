/* ==========================================================================
   signals (1/3): DOM-free maths. Units, expressions, signals, DFT, transfer
   functions and convolution. Everything here is on Study.signals.
   ========================================================================== */
(function () {
  'use strict';
  const S = (Study.signals = Study.signals || {});
  const TAU = 2 * Math.PI;
  const isNum = (v) => typeof v === 'number' && isFinite(v);

  // ---------- numbers and SI prefixes ----------
  const PREFIX = { '-15': 'f', '-12': 'p', '-9': 'n', '-6': 'µ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };
  const NO_PREFIX = ['', '°', 'dB', '%', 'rad', 'deg'];
  const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻' };

  /** A plain number with `digits` significant figures and a true minus sign. */
  function num(v, digits, locale) {
    if (!isNum(v)) return v === Infinity ? '∞' : v === -Infinity ? '−∞' : '—';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a >= 1e6 || a < 1e-4) {
      let e = Math.floor(Math.log10(a)), m = +(v / Math.pow(10, e)).toPrecision(digits || 3);
      if (Math.abs(m) >= 10) { m /= 10; e += 1; }
      return num(m, digits, locale) + '×10' + String(e).split('').map((c) => SUP[c]).join('');
    }
    const r = +v.toPrecision(digits || 3);
    let s;
    try { s = r.toLocaleString(locale || undefined, { maximumFractionDigits: 10, useGrouping: false }); } catch (e) { s = String(r); }
    return s.replace('-', '−');
  }

  /** The power of 1000 (as an exponent of 10) whose SI prefix suits v in this unit. */
  function exponent(v, unit, digits) {
    if (NO_PREFIX.indexOf(unit || '') >= 0 || !isNum(v) || v === 0) return 0;
    const a = +Math.abs(v).toPrecision(digits || 3);
    return Math.max(-15, Math.min(12, 3 * Math.floor(Math.log10(a) / 3 + 1e-9)));
  }

  /** 0.0000123 s → "12.3 µs". Units without prefixes (dB, °, %, rad) stay as they are. */
  function formatSI(v, unit, digits, locale) {
    unit = unit || '';
    if (!isNum(v)) return num(v);
    if (Math.abs(v) < 1e-18) v = 0;
    const e = exponent(v, unit, digits);
    const s = num(v / Math.pow(10, e), digits || 3, locale);
    const u = PREFIX[e] + unit;
    return u ? s + (unit === '°' ? '' : ' ') + u : s;
  }

  // ---------- expressions (own parser: no eval) ----------
  const FUNCS = {
    sin: [1, Math.sin], cos: [1, Math.cos], tan: [1, Math.tan], atan: [1, Math.atan], exp: [1, Math.exp],
    ln: [1, Math.log], log10: [1, Math.log10], sqrt: [1, Math.sqrt], abs: [1, Math.abs], sign: [1, Math.sign],
    floor: [1, Math.floor], min: [2, Math.min], max: [2, Math.max],
    mod: [2, (a, b) => a - b * Math.floor(a / b)],
    step: [1, (x) => (x >= 0 ? 1 : 0)],
    rect: [1, (x) => (Math.abs(x) <= 0.5 ? 1 : 0)],
    tri: [1, (x) => Math.max(0, 1 - Math.abs(x))],
    sinc: [1, (x) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x))],
  };
  const CONSTS = { pi: Math.PI, tau: TAU, e: Math.E };
  const TOKEN = /\s*(?:((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|(\*\*|[-+*/^(),]))/y;
  const MAX_LEN = 400, MAX_DEPTH = 40;

  function tokenize(src) {
    const out = [];
    let at = 0;
    const end = src.replace(/\s+$/, '').length;
    while (at < end) {
      TOKEN.lastIndex = at;
      const m = TOKEN.exec(src);
      if (!m) throw new Error('unexpected character at position ' + (at + 1) + ' in "' + src + '"');
      if (m[1] !== undefined) out.push({ num: parseFloat(m[1]) });
      else if (m[2] !== undefined) out.push({ name: m[2] });
      else out.push({ op: m[3] === '**' ? '^' : m[3] });
      at = TOKEN.lastIndex;
    }
    return out;
  }

  /**
   * Compile an expression to a function of a scope object. `names` are the variables it may use.
   *   sum := term (('+'|'-') term)* ;  term := unary (('*'|'/') unary)*
   *   unary := ('-'|'+') unary | power ;  power := atom ('^' unary)?
   */
  function compile(src, names) {
    src = String(src);
    if (src.length > MAX_LEN) throw new Error('expression is longer than ' + MAX_LEN + ' characters');
    const tk = tokenize(src);
    let i = 0, depth = 0;
    const fail = (msg) => { throw new Error(msg + ' in "' + src + '"'); };
    const op = (o) => tk[i] && tk[i].op === o;
    const eat = (o) => (op(o) ? (i++, true) : false);
    const need = (o) => { if (!eat(o)) fail('expected "' + o + '"'); };
    function sum() {
      let a = term();
      while (op('+') || op('-')) {
        const o = tk[i++].op, l = a, r = term();
        a = o === '+' ? (s) => l(s) + r(s) : (s) => l(s) - r(s);
      }
      return a;
    }
    function term() {
      let a = unary();
      while (op('*') || op('/')) {
        const o = tk[i++].op, l = a, r = unary();
        a = o === '*' ? (s) => l(s) * r(s) : (s) => l(s) / r(s);
      }
      return a;
    }
    function unary() {
      if (++depth > MAX_DEPTH) fail('expression is nested too deeply');
      let r;
      if (eat('-')) { const a = unary(); r = (s) => -a(s); }
      else if (eat('+')) r = unary();
      else r = power();
      depth--;
      return r;
    }
    function power() {
      const a = atom();
      if (!eat('^')) return a;
      const b = unary();
      return (s) => Math.pow(a(s), b(s));
    }
    function atom() {
      const t = tk[i++];
      if (!t) fail('unexpected end');
      if (t.num !== undefined) return () => t.num;
      if (t.op === '(') { const a = sum(); need(')'); return a; }
      if (t.name === undefined) fail('unexpected "' + t.op + '"');
      const n = t.name;
      if (eat('(')) {
        if (!Object.prototype.hasOwnProperty.call(FUNCS, n)) fail('unknown function "' + n + '"');
        const [arity, fn] = FUNCS[n];
        const args = [sum()];
        while (eat(',')) args.push(sum());
        need(')');
        if (args.length !== arity) fail('"' + n + '" takes ' + arity + ' argument(s)');
        return arity === 1 ? (s) => fn(args[0](s)) : (s) => fn(args[0](s), args[1](s));
      }
      if (names && names.indexOf(n) >= 0) return (s) => s[n];
      if (Object.prototype.hasOwnProperty.call(CONSTS, n)) return () => CONSTS[n];
      return fail('unknown name "' + n + '"');
    }
    const f = sum();
    if (i !== tk.length) fail('unexpected text after the expression');
    return f;
  }

  /** A spec number: a number, or an expression over the parameters in `scope`. */
  function val(v, scope, dflt) {
    if (v === undefined || v === null) return dflt;
    if (isNum(v)) return v;
    return compile(v, Object.keys(scope || {}))(scope || {});
  }

  // ---------- signals ----------
  const frac = (x) => x - Math.floor(x + 1e-9);
  const SHAPES = {
    sine: (c) => Math.sin(TAU * c),
    cosine: (c) => Math.cos(TAU * c),
    square: (c, duty) => (frac(c) < duty - 1e-9 ? 1 : -1),
    triangle: (c) => { const p = frac(c + 0.25); return p < 0.5 ? 4 * p - 1 : 3 - 4 * p; },
    saw: (c) => 2 * frac(c + 0.5) - 1,
  };

  /**
   * A signal definition → { f(t), impulses: [{t, w}] }.
   * o: { params: {name: value}, fs (sample rate, lets expressions use n) }
   */
  function signal(def, o) {
    o = o || {};
    const scope = o.params || {};
    if (Array.isArray(def)) def = { type: 'sum', terms: def };
    const type = def.type || (def.fn !== undefined ? 'expr' : def.values || def.points ? 'samples' : 'sine');
    const v = (k, d) => val(def[k], scope, d);
    const amp = v('amp', 1), offset = v('offset', 0), delay = v('delay', 0);
    const period = v('period', undefined);
    const freq = def.freq !== undefined ? v('freq') : period ? 1 / period : 1;
    const out = { impulses: [], type };
    let f;
    if (SHAPES[type]) {
      const ph = v('phase', 0) / 360, duty = v('duty', 0.5);
      f = (t) => offset + amp * SHAPES[type](freq * (t - delay) + ph, duty);
    } else if (type === 'pulse') {
      const width = v('width', period ? period * v('duty', 0.5) : 1);
      f = (t) => {
        let u = t - delay;
        if (period) u = frac(u / period) * period;
        return offset + (u >= -1e-12 && u < width - 1e-12 ? amp : 0);
      };
    } else if (type === 'step') f = (t) => offset + (t >= delay - 1e-12 ? amp : 0);
    else if (type === 'impulse') {
      out.impulses.push({ t: delay, w: amp });
      f = () => offset;
    } else if (type === 'exp') {
      const tau = v('tau', 1), causal = def.causal !== false;
      f = (t) => offset + (causal && t < delay - 1e-12 ? 0 : amp * Math.exp(-(t - delay) / tau));
    } else if (type === 'sum') {
      const parts = (def.terms || []).map((d) => signal(d, o));
      parts.forEach((p) => p.impulses.forEach((m) => out.impulses.push({ t: m.t, w: m.w * amp })));
      f = (t) => offset + amp * parts.reduce((a, p) => a + p.f(t), 0);
    } else if (type === 'expr') {
      const names = Object.keys(scope).concat('t', 'n');
      const g = compile(def.fn, names);
      const s = Object.assign({}, scope);
      f = (t) => { s.t = t - delay; s.n = o.fs ? Math.round((t - delay) * o.fs) : t - delay; return offset + amp * g(s); };
    } else if (type === 'samples') {
      let pts = def.points;
      if (!pts) {
        const start = v('start', 0), step = v('step', 1);
        pts = (def.values || []).map((y, k) => [start + k * step, y]);
      }
      pts = pts.map((p) => [val(p[0], scope), val(p[1], scope)]).sort((a, b) => a[0] - b[0]);
      const interp = def.interp || 'linear';
      out.points = pts;
      f = (t) => {
        const u = t - delay;
        if (!pts.length || u < pts[0][0] - 1e-9 || u > pts[pts.length - 1][0] + 1e-9) return offset;
        let k = 0;
        while (k < pts.length - 1 && pts[k + 1][0] <= u + 1e-9) k++;
        const [a, ya] = pts[k];
        if (Math.abs(u - a) < 1e-9 || k === pts.length - 1) return offset + amp * ya;
        if (interp === 'none') return offset;
        if (interp === 'step') return offset + amp * ya;
        const [b, yb] = pts[k + 1];
        return offset + amp * (ya + (yb - ya) * (u - a) / (b - a));
      };
    } else throw new Error('unknown signal type "' + type + '"');
    out.f = f;
    return out;
  }

  // ---------- Fourier ----------
  /** DFT of (re, im); radix-2 when the length is a power of two, direct otherwise. */
  function fft(re, im) {
    const n = re.length;
    const R = re.slice(), I = im ? im.slice() : new Array(n).fill(0);
    if (n & (n - 1)) {
      const or = new Array(n).fill(0), oi = new Array(n).fill(0);
      for (let k = 0; k < n; k++) {
        for (let j = 0; j < n; j++) {
          const a = -TAU * ((k * j) % n) / n;
          or[k] += R[j] * Math.cos(a) - I[j] * Math.sin(a);
          oi[k] += R[j] * Math.sin(a) + I[j] * Math.cos(a);
        }
      }
      return { re: or, im: oi };
    }
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = R[i]; R[i] = R[j]; R[j] = t; t = I[i]; I[i] = I[j]; I[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(-TAU * k / len), wi = Math.sin(-TAU * k / len);
        for (let i = k; i < n; i += len) {
          const j = i + len / 2;
          const xr = R[j] * wr - I[j] * wi, xi = R[j] * wi + I[j] * wr;
          R[j] = R[i] - xr; I[j] = I[i] - xi; R[i] += xr; I[i] += xi;
        }
      }
    }
    return { re: R, im: I };
  }

  /** Periodic (DFT-even) windows. */
  const WINDOWS = {
    rect: () => 1,
    hann: (x) => 0.5 - 0.5 * Math.cos(TAU * x),
    hamming: (x) => 0.54 - 0.46 * Math.cos(TAU * x),
    blackman: (x) => 0.42 - 0.5 * Math.cos(TAU * x) + 0.08 * Math.cos(2 * TAU * x),
  };

  /**
   * One-sided amplitude and phase spectrum, scaled so a sinusoid of amplitude A on a bin reads A
   * under every window. Phase in degrees relative to a cosine.
   */
  function spectrum(samples, fs, windowName) {
    const N = samples.length, w = WINDOWS[windowName] || WINDOWS.rect;
    let gain = 0;
    const re = samples.map((x, k) => { const c = w(k / N); gain += c; return x * c; });
    const X = fft(re);
    const out = { f: [], amp: [], phase: [] };
    for (let k = 0; k <= Math.floor(N / 2); k++) {
      const one = k === 0 || (N % 2 === 0 && k === N / 2) ? 1 : 2;
      out.f.push(k * fs / N);
      out.amp.push(one * Math.hypot(X.re[k], X.im[k]) / gain);
      out.phase.push(Math.atan2(X.im[k], X.re[k]) * 180 / Math.PI);
    }
    return out;
  }

  /** The frequency a sinusoid at f appears to have when sampled at fs (signed, in [-fs/2, fs/2]). */
  function alias(f, fs) {
    if (Math.abs(f) <= fs / 2 * (1 + 1e-9)) return f;
    return f - fs * Math.round(f / fs);
  }

  // ---------- transfer functions ----------
  const C = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
    mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
    div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
    abs: (a) => Math.hypot(a[0], a[1]),
  };
  /** Polynomial with coefficients in descending powers, at complex z. */
  const polyval = (c, z) => c.reduce((a, k) => C.add(C.mul(a, z), [k, 0]), [0, 0]);
  const trim = (c) => { let i = 0; while (i < c.length - 1 && c[i] === 0) i++; return c.slice(i); };

  /** Monic-leading polynomial from complex roots (real parts kept: roots come in conjugate pairs). */
  function fromRoots(roots, gain) {
    let c = [[1, 0]];
    roots.forEach((r) => {
      const next = c.concat([[0, 0]]);
      for (let i = 1; i < next.length; i++) next[i] = C.sub(next[i], C.mul(r, c[i - 1]));
      c = next;
    });
    return c.map((k) => k[0] * gain);
  }

  /** All complex roots (Aberth–Ehrlich iteration; near-repeated roots are merged). */
  function roots(coeffs) {
    let c = trim(coeffs);
    const zeros = [];
    while (c.length > 1 && c[c.length - 1] === 0) { c = c.slice(0, -1); zeros.push([0, 0]); }
    const n = c.length - 1;
    if (n < 1) return zeros;
    const d = c.slice(0, -1).map((k, i) => k * (n - i));
    const radius = Math.pow(Math.abs(c[n] / c[0]), 1 / n);
    let z = [];
    for (let k = 0; k < n; k++) z.push([radius * Math.cos(TAU * k / n + 0.4), radius * Math.sin(TAU * k / n + 0.4)]);
    for (let it = 0; it < 200; it++) {
      let moved = 0;
      z = z.map((zi, i) => {
        const p = polyval(c, zi);
        if (p[0] === 0 && p[1] === 0) return zi;
        const ratio = C.div(p, polyval(d, zi));
        let s = [0, 0];
        z.forEach((zj, j) => { if (j !== i && (zj[0] !== zi[0] || zj[1] !== zi[1])) s = C.add(s, C.div([1, 0], C.sub(zi, zj))); });
        const step = C.div(ratio, C.sub([1, 0], C.mul(ratio, s)));
        if (!isNum(step[0]) || !isNum(step[1])) return zi;
        moved = Math.max(moved, C.abs(step) / (C.abs(zi) + radius));
        return C.sub(zi, step);
      });
      if (moved < 1e-15) break;
    }
    // a root of multiplicity m is only found to about eps^(1/m): average each tight cluster
    const done = [], out = [];
    z.forEach((zi, i) => {
      if (done[i]) return;
      const group = z.map((zj, j) => j).filter((j) => !done[j] && C.abs(C.sub(z[j], zi)) < 6e-4 * C.abs(zi));
      group.forEach((j) => { done[j] = true; });
      let mean = group.reduce((a, j) => C.add(a, z[j]), [0, 0]).map((v) => v / group.length);
      if (group.length > 1) {
        // an m-fold root is a simple root of the (m−1)th derivative: Newton finds it accurately
        let q = c;
        for (let m = 1; m < group.length; m++) q = q.slice(0, -1).map((k, j) => k * (q.length - 1 - j));
        const dq = q.slice(0, -1).map((k, j) => k * (q.length - 1 - j));
        for (let it = 0; it < 6; it++) {
          const step = C.div(polyval(q, mean), polyval(dq, mean));
          if (!isNum(step[0]) || !isNum(step[1]) || C.abs(step) > 1e-2 * C.abs(mean)) break;
          mean = C.sub(mean, step);
        }
      }
      const tiny = 1e-7 * (C.abs(mean) || radius);
      const clean = [Math.abs(mean[0]) < tiny ? 0 : mean[0], Math.abs(mean[1]) < tiny ? 0 : mean[1]];
      group.forEach(() => out.push(clean.slice()));
    });
    return zeros.concat(out);
  }

  /**
   * Transfer function from a spec: {num, den} (descending powers of s or z), {b, a} (powers of z⁻¹),
   * or {zeros, poles, gain}. domain "s" (default) or "z" (needs fs).
   */
  function tf(spec, params) {
    const domain = spec.domain === 'z' ? 'z' : 's';
    const fs = domain === 'z' ? val(spec.fs, params, 1) : null;
    const coef = (list) => list.map((v) => val(v, params));
    let b, a, z, p;
    if (spec.poles !== undefined || spec.zeros !== undefined) {
      const root = (r) => (Array.isArray(r) ? [val(r[0], params), val(r[1], params)] : [val(r, params), 0]);
      z = (spec.zeros || []).map(root);
      p = (spec.poles || []).map(root);
      b = fromRoots(z, val(spec.gain, params, 1));
      a = fromRoots(p, 1);
    } else {
      if (spec.b !== undefined || spec.a !== undefined) {
        b = coef(spec.b || [1]); a = coef(spec.a || [1]);
        while (b.length < a.length) b.push(0);
        while (a.length < b.length) a.push(0);
      } else { b = coef(spec.num || [1]); a = coef(spec.den || [1]); }
      const g = val(spec.gain, params, 1);
      b = b.map((v) => v * g);
    }
    b = trim(b); a = trim(a);
    if (a[0] === 0) throw new Error('the denominator is zero');
    if (!z) { z = b[0] === 0 ? [] : roots(b); p = roots(a); }
    const k = b[0] / a[0];
    const sys = { domain, fs, num: b, den: a, zeros: z, poles: p, gain: k };

    // Angle of (s − r) or (e^{jθ} − r), continuous in frequency except where r lies on the path.
    const angle = domain === 's'
      ? (r, w) => (r[0] > 0 ? Math.PI - Math.atan2(w - r[1], r[0]) : Math.atan2(w - r[1], -r[0] || 0))
      : (r, th) => {
        const m = C.abs(r), phi = Math.atan2(r[1], r[0]);
        if (Math.abs(m - 1) < 1e-7) return (th + phi) / 2 + Math.PI / 2 + (Math.sin((th - phi) / 2) < 0 ? Math.PI : 0);
        const x = Math.cos(th), y = Math.sin(th);
        if (m < 1) { const q = C.mul(r, [x, -y]); return th + Math.atan2(-q[1], 1 - q[0]); }
        const q = C.div([x, y], r);
        return Math.atan2(-r[1], -r[0]) + Math.atan2(-q[1], 1 - q[0]);
      };
    // Low-frequency behaviour K0·(s or z − 1)^m fixes which multiple of 360° the curve starts on.
    const pivot = domain === 's' ? [0, 0] : [1, 0];
    let m = 0, k0 = [k, 0];
    z.forEach((r) => { const d = C.sub(pivot, r); if (C.abs(d) < 1e-7) m++; else k0 = C.mul(k0, d); });
    p.forEach((r) => { const d = C.sub(pivot, r); if (C.abs(d) < 1e-7) m--; else k0 = C.div(k0, d); });
    const raw = (u) => (k < 0 ? Math.PI : 0) + z.reduce((s, r) => s + angle(r, u), 0) - p.reduce((s, r) => s + angle(r, u), 0);
    const first = Math.min(1e-6, ...z.concat(p).map((r) => C.abs(C.sub(pivot, r))).filter((d) => d > 1e-7).map((d) => d * 1e-6));
    const ref = m * 90 + (k0[0] < 0 ? 180 : 0);
    const shift = 360 * Math.round((ref - raw(first) * 180 / Math.PI) / 360);

    /** At frequency w in rad/s: { mag, db, phase (degrees, unwrapped) }. */
    sys.at = (w) => {
      const u = domain === 's' ? w : w / fs;
      const x = domain === 's' ? [0, w] : [Math.cos(u), Math.sin(u)];
      const mag = C.abs(polyval(b, x)) / C.abs(polyval(a, x));
      return { mag, db: 20 * Math.log10(mag), phase: raw(u) * 180 / Math.PI + shift };
    };
    const edge = p.map((r) => (domain === 's' ? r[0] : C.abs(r) - 1));
    const repeatedOnEdge = p.some((r, i) => Math.abs(edge[i]) < 1e-7 && p.some((q, j) => j !== i && C.abs(C.sub(q, r)) < 1e-6));
    sys.stability = edge.some((e) => e > 1e-7) || repeatedOnEdge ? 'unstable' : edge.some((e) => e > -1e-7) ? 'marginal' : 'stable';
    sys.proper = b.length <= a.length;
    return sys;
  }

  function matMul(A, B) {
    return A.map((row) => B[0].map((_, j) => row.reduce((s, v, k) => s + v * B[k][j], 0)));
  }
  /** Matrix exponential by scaling and squaring. */
  function expm(M) {
    const norm = Math.max(...M.map((r) => r.reduce((s, v) => s + Math.abs(v), 0)));
    const sq = Math.max(0, Math.ceil(Math.log2(norm || 1)) + 1);
    const A = M.map((r) => r.map((v) => v / Math.pow(2, sq)));
    const I = M.map((r, i) => r.map((_, j) => (i === j ? 1 : 0)));
    let out = I, term = I;
    for (let k = 1; k <= 14; k++) {
      term = matMul(term, A).map((r) => r.map((v) => v / k));
      out = out.map((r, i) => r.map((v, j) => v + term[i][j]));
    }
    for (let i = 0; i < sq; i++) out = matMul(out, out);
    return out;
  }

  /**
   * Step or impulse response of a proper system. s domain: `count` + 1 points on [0, T], exact
   * (matrix exponential); direct is the weight of the Dirac impulse at 0. z domain: samples
   * n = 0 … count, t = n / fs.
   */
  function timeResponse(sys, kind, T, count) {
    if (!sys.proper) return null;
    const a0 = sys.den[0], n = sys.den.length - 1;
    const a = sys.den.map((v) => v / a0);
    const b = new Array(sys.den.length - sys.num.length).fill(0).concat(sys.num.map((v) => v / a0));
    const t = [], y = [];
    if (sys.domain === 'z') {
      const u = [], past = [];
      for (let k = 0; k <= count; k++) {
        u.push(kind === 'step' ? 1 : k === 0 ? 1 : 0);
        let v = 0;
        for (let i = 0; i <= n; i++) if (k - i >= 0) v += b[i] * u[k - i] - (i ? a[i] * past[k - i] : 0);
        past.push(v); t.push(k / sys.fs); y.push(v);
      }
      return { t, y, direct: 0 };
    }
    const D = b[0];
    if (!n) {
      for (let k = 0; k <= count; k++) { t.push(T * k / count); y.push(kind === 'step' ? D : 0); }
      return { t, y, direct: kind === 'step' ? 0 : D };
    }
    // time-scale by w0 so the companion matrix is well conditioned
    const mags = sys.poles.map((r) => C.abs(r)).filter((m) => m > 0);
    const w0 = mags.length ? Math.exp(mags.reduce((s, m) => s + Math.log(m), 0) / mags.length) : 1;
    const as = a.map((v, i) => v / Math.pow(w0, i)), bs = b.map((v, i) => v / Math.pow(w0, i));
    const M = [];
    for (let i = 0; i <= n; i++) M.push(new Array(n + 1).fill(0));
    for (let j = 0; j < n; j++) M[0][j] = -as[j + 1];
    for (let i = 1; i < n; i++) M[i][i - 1] = 1;
    M[0][n] = 1; // input column
    const dt = T * w0 / count;
    const E = expm(M.map((r) => r.map((v) => v * dt)));
    const c = [];
    for (let j = 0; j < n; j++) c.push(bs[j + 1] - as[j + 1] * D);
    let x = new Array(n).fill(0);
    if (kind === 'impulse') x[0] = 1;
    const u = kind === 'step' ? 1 : 0;
    for (let k = 0; k <= count; k++) {
      let v = c.reduce((s, cv, j) => s + cv * x[j], 0);
      v = kind === 'step' ? v + D : v * w0;
      t.push(T * k / count); y.push(v);
      x = x.map((_, i) => E[i].slice(0, n).reduce((s, e, j) => s + e * x[j], E[i][n] * u));
    }
    return { t, y, direct: kind === 'impulse' ? D : 0 };
  }

  // ---------- convolution ----------
  /** Full discrete convolution of two arrays. */
  function convolve(x, h) {
    const y = new Array(Math.max(0, x.length + h.length - 1)).fill(0);
    x.forEach((a, i) => h.forEach((b, j) => { y[i + j] += a * b; }));
    return y;
  }
  /** ∫ x(τ) h(t − τ) dτ over τ in [lo, hi] (midpoint rule). */
  function convolveAt(x, h, t, lo, hi, steps) {
    const n = steps || 2000, d = (hi - lo) / n;
    let s = 0;
    for (let i = 0; i < n; i++) { const u = lo + (i + 0.5) * d; s += x(u) * h(t - u); }
    return s * d;
  }

  Object.assign(S, {
    num, formatSI, exponent, PREFIX, compile, val, signal, fft, spectrum, windows: WINDOWS, alias,
    roots, fromRoots, tf, timeResponse, convolve, convolveAt, expm,
  });
})();
