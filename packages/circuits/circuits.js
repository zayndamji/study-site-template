/* ==========================================================================
   circuits — model, netlist, linear solver and logic simulator (no DOM).
   --------------------------------------------------------------------------
   circuits-draw.js turns a model into SVG; circuits-ui.js makes the widget.
   Coordinates are grid units, x to the right and y downwards.
   Sign convention: the current of a two-terminal part flows from "from" to "to"
   through it, its voltage is v(from) - v(to), so power > 0 means absorbed.
   API: Study.circuits = { model, parseValue, formatSI, solve, solveDC, solveAC,
                           logic, truthTable, draw, mount }
   ========================================================================== */
(function () {
  'use strict';
  const O = Study.options('circuits');
  const t = (key, vals) => String(O[key] === undefined ? '' : O[key]).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const isNum = (v) => typeof v === 'number' && isFinite(v);

  // ---------- component families ----------
  const TWO = ['wire', 'resistor', 'capacitor', 'inductor', 'voltage', 'current', 'battery', 'switch', 'diode', 'led', 'zener', 'lamp', 'meter'];
  const NONLINEAR = ['diode', 'led', 'zener', 'npn', 'pnp', 'nmos', 'pmos'];
  const GATES = ['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer'];
  const LOGIC = GATES.concat('mux', 'dff', 'input', 'clock', 'output');
  const SINGLE = { ground: 'g', port: 'p', input: 'out', clock: 'out', output: 'in' };
  const ROWS = { 1: [0], 2: [-1, 1], 3: [-1, 0, 1], 4: [-2, -1, 1, 2] };

  /** Pin offsets (grid units, before rotation) of a part placed with "at". */
  function localPins(c) {
    const ty = c.type;
    if (SINGLE[ty]) return { [SINGLE[ty]]: [0, 0] };
    if (ty === 'npn' || ty === 'pnp') return { b: [-1, 0], c: [0, -1], e: [0, 1] };
    if (ty === 'nmos' || ty === 'pmos') return { g: [-1, 0], d: [0, -1], s: [0, 1] };
    if (ty === 'opamp') return { inn: [-2, -1], inp: [-2, 1], out: [2, 0] };
    if (ty === 'transformer') return { p1: [-1, -1], p2: [-1, 1], s1: [1, -1], s2: [1, 1] };
    if (ty === 'dff') return { d: [-2, -1], clk: [-2, 1], q: [2, -1], qn: [2, 1] };
    if (ty === 'mux') {
      const p = { out: [2, 0] };
      if (c.inputs === 4) {
        ROWS[4].forEach((y, i) => { p['d' + i] = [-2, y]; });
        p.s1 = [-1, 3]; p.s0 = [1, 3];
      } else { p.d0 = [-2, -1]; p.d1 = [-2, 1]; p.s0 = [0, 2]; }
      return p;
    }
    if (GATES.includes(ty)) {
      const n = ty === 'not' || ty === 'buffer' ? 1 : ROWS[c.inputs] && c.inputs > 1 ? c.inputs : 2;
      const p = { out: [2, 0] };
      ROWS[n].forEach((y, i) => { p['in' + i] = [-2, y]; });
      return p;
    }
    return null;
  }

  /** Apply a part's flipX / flipY / rotate (clockwise, degrees) to an offset. */
  function orient(c, p) {
    let x = c.flipX ? -p[0] : p[0], y = c.flipY ? -p[1] : p[1];
    const r = ((((c.rotate || 0) % 360) + 360) % 360) / 90;
    for (let i = 0; i < r; i++) [x, y] = [-y, x];
    return [x || 0, y || 0];
  }

  const key = (p) => Math.round(p[0] * 1000) / 1000 + ',' + Math.round(p[1] * 1000) / 1000;

  /** Is point p strictly inside the segment a–b? */
  function inside(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
    if (!len2) return false;
    const u = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    return u > 1e-6 && u < 1 - 1e-6 && Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.sqrt(len2) < 1e-3;
  }

  function unionFind() {
    const up = new Map();
    const find = (k) => {
      if (!up.has(k)) up.set(k, k);
      let r = k;
      while (up.get(r) !== r) r = up.get(r);
      up.set(k, r);
      return r;
    };
    return { find, union: (a, b) => { up.set(find(a), find(b)); } };
  }

  // ---------- values ----------
  const PREFIX = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, meg: 1e6, G: 1e9, T: 1e12 };
  /** 4700, "4.7k", "100 nF", "2.2MΩ" → number; anything else → NaN. m is milli, M is mega. */
  function parseValue(v) {
    if (typeof v === 'number') return v;
    const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(meg|[fpnuµμmkKMGT])?\s*(?:Ω|ohms?|V|A|F|H|Hz)?\s*$/.exec(String(v));
    return m ? Number(m[1]) * (m[2] ? PREFIX[m[2]] : 1) : NaN;
  }

  const SI = ['f', 'p', 'n', 'µ', 'm', '', 'k', 'M', 'G', 'T'];
  function num(v, digits) {
    // 12 digits first, so that 4.874999999999999 (rounding noise on 4.875) rounds like 4.875
    const s = Number(Number(v.toPrecision(12)).toPrecision(digits));
    try { return s.toLocaleString(O.locale || undefined, { maximumSignificantDigits: digits }).replace('-', '−'); } catch (e) { return String(s).replace('-', '−'); }
  }
  /** formatSI(0.0047, "A") → "4.7 mA". */
  function formatSI(v, unit, digits) {
    digits = digits || O.precision || 3;
    if (!isNum(v)) return t('undefinedValue');
    if (Math.abs(v) < 1e-17) return '0\u00a0' + (unit || '');
    let e = Math.max(-5, Math.min(4, Math.floor(Math.log10(Math.abs(v)) / 3)));
    let m = v / Math.pow(1000, e);
    if (Math.abs(Number(m.toPrecision(digits))) >= 1000 && e < 4) { m /= 1000; e += 1; }
    // no-break space: a value and its unit stay on one line
    return num(m, digits) + '\u00a0' + SI[e + 5] + (unit || '');
  }
  const MAX_AUTO = 6, MAX_DIGITS = 9;
  /**
   * Digits to show for a part's value: its own "precision", else the widget's, raised so that a value
   * the author wrote with more digits ("1.002k") is not rounded away (up to 6).
   */
  function valueDigits(c, base) {
    base = base || O.precision || 3;
    if (c.precision) return c.precision;
    const m = /^\s*[+-]?([\d.]+)/.exec(String(c.value === undefined ? '' : c.value));
    const sig = m ? m[1].replace('.', '').replace(/^0+/, '').replace(/0+$/, '').length : 0;
    return Math.max(base, Math.min(MAX_AUTO, sig));
  }
  /**
   * Format a list of phasors [re, im] (null = no value) with fmt(z, digits) so that two different
   * values never read the same: digits are added to the ones that would (up to 9).
   * fixed[i] pins the digits of entry i.
   */
  function formatDistinct(list, fmt, base, fixed) {
    base = base || O.precision || 3;
    const digits = list.map((z, i) => (fixed && fixed[i]) || base);
    const size = Math.max(0, ...list.map((z) => (z ? Math.hypot(z[0], z[1]) : 0)));
    const differ = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) > size * 1e-7;
    for (;;) {
      const out = list.map((z, i) => fmt(z, digits[i]));
      let more = false;
      for (let i = 0; i < list.length; i++) {
        for (let j = 0; j < list.length; j++) {
          if (i === j || !list[i] || !list[j] || out[i] !== out[j] || !differ(list[i], list[j])) continue;
          if (!(fixed && fixed[i]) && digits[i] < MAX_DIGITS) { digits[i]++; more = true; }
          break;
        }
      }
      if (!more) return out;
    }
  }
  const units = () => Object.assign({ resistance: 'Ω', capacitance: 'F', inductance: 'H', voltage: 'V', current: 'A', power: 'W', frequency: 'Hz' }, O.units || {});

  // ---------- model ----------
  /**
   * Turn a spec into {spec, comps, netOf(point), netCount, names, ground, degree, points}.
   * Every component gets .pins {name: [x, y]} and .nets {name: index}. Wires join nets;
   * a pin or wire end lying on the middle of a wire joins it too.
   */
  function model(spec) {
    const list = (spec && Array.isArray(spec.components) ? spec.components : []).filter((c) => c && typeof c === 'object');
    const comps = list.map((c, i) => {
      const o = Object.assign({}, c, { index: i });
      if (TWO.includes(c.type)) o.pins = { a: c.from || [0, 0], b: c.to || [0, 0] };
      else {
        const at = c.at || c.from || [0, 0];
        o.center = at;
        o.pins = {};
        const lp = localPins(c) || {};
        for (const k in lp) { const d = orient(c, lp[k]); o.pins[k] = [at[0] + d[0], at[1] + d[1]]; }
      }
      if (c.type === 'wire') o.path = [o.pins.a].concat(c.via || [], [o.pins.b]);
      if (o.id === undefined) o.id = c.type + (i + 1);
      return o;
    });

    const uf = unionFind();
    const points = new Map(), degree = new Map();
    const touch = (p, n) => { const k = key(p); points.set(k, p); degree.set(k, (degree.get(k) || 0) + n); uf.find(k); return k; };
    const segments = [];
    comps.forEach((c) => {
      if (c.type === 'wire') {
        c.path.forEach((p, i) => {
          touch(p, i === 0 || i === c.path.length - 1 ? 1 : 2);
          if (i) { segments.push([c.path[i - 1], p, c]); uf.union(key(c.path[i - 1]), key(p)); }
        });
      } else for (const k in c.pins) touch(c.pins[k], 1);
    });
    (spec.nodes || []).forEach((n) => touch(n.at, 0));
    points.forEach((p, k) => {
      segments.forEach(([a, b]) => {
        if (inside(p, a, b)) { uf.union(k, key(a)); degree.set(k, degree.get(k) + 2); }
      });
    });
    let groundKey = null;
    comps.filter((c) => c.type === 'ground').forEach((c) => {
      const k = key(c.pins.g);
      if (groundKey === null) groundKey = k; else uf.union(k, groundKey);
    });

    const roots = new Map();
    const netOf = (p) => {
      const r = uf.find(key(p));
      if (!roots.has(r)) roots.set(r, roots.size);
      return roots.get(r);
    };
    comps.forEach((c) => { c.nets = {}; for (const k in c.pins) c.nets[k] = netOf(c.pins[k]); });
    const ground = groundKey === null ? -1 : netOf(points.get(groundKey));
    const names = [];
    (spec.nodes || []).forEach((n) => { if (n.label !== undefined) names[netOf(n.at)] = String(n.label); });
    if (ground >= 0) names[ground] = t('groundName');
    let auto = 0;
    for (let i = 0; i < roots.size; i++) if (names[i] === undefined) names[i] = t('nodeName', { n: ++auto });
    const byId = {};
    comps.forEach((c) => { byId[c.id] = c; });
    return { spec, comps, byId, netOf, netCount: roots.size, names, ground, degree, points, segments };
  }

  // ---------- linear equations over complex numbers ----------
  /** Gaussian elimination with row/column scaling. A: n×n of [re, im]; b: n of [re, im]. null = singular. */
  function solveLinear(A, b) {
    const n = b.length;
    const abs = (z) => Math.hypot(z[0], z[1]);
    const mul = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
    const div = (x, y) => { const d = y[0] * y[0] + y[1] * y[1]; return [(x[0] * y[0] + x[1] * y[1]) / d, (x[1] * y[0] - x[0] * y[1]) / d]; };
    const M = A.map((row, i) => row.map((z) => z.slice()).concat([b[i].slice()]));
    for (const row of M) {
      let s = 0;
      for (let j = 0; j < n; j++) s = Math.max(s, abs(row[j]));
      if (!s) return null;
      for (const z of row) { z[0] /= s; z[1] /= s; }
    }
    const col = [];
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let i = 0; i < n; i++) s = Math.max(s, abs(M[i][j]));
      if (!s) return null;
      col[j] = s;
      for (let i = 0; i < n; i++) { M[i][j][0] /= s; M[i][j][1] /= s; }
    }
    for (let k = 0; k < n; k++) {
      let p = k;
      for (let i = k + 1; i < n; i++) if (abs(M[i][k]) > abs(M[p][k])) p = i;
      if (!(abs(M[p][k]) > 1e-12)) return null;
      [M[k], M[p]] = [M[p], M[k]];
      for (let i = k + 1; i < n; i++) {
        if (!M[i][k][0] && !M[i][k][1]) continue;
        const f = div(M[i][k], M[k][k]);
        for (let j = k; j <= n; j++) { const q = mul(f, M[k][j]); M[i][j][0] -= q[0]; M[i][j][1] -= q[1]; }
      }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = M[i][n].slice();
      for (let j = i + 1; j < n; j++) { const q = mul(M[i][j], x[j]); s = [s[0] - q[0], s[1] - q[1]]; }
      x[i] = div(s, M[i][i]);
    }
    return x.map((z, j) => [z[0] / col[j], z[1] / col[j]]);
  }

  // ---------- circuit analysis ----------
  const SOLVABLE = ['resistor', 'capacitor', 'inductor', 'voltage', 'current', 'battery', 'switch', 'lamp', 'meter', 'opamp'];

  /** The electrical element behind a component: {kind, value, ...}, or null if it has none. */
  function element(c, m, ac, w, o) {
    const v = o.values && o.values[c.id] !== undefined ? parseValue(o.values[c.id]) : parseValue(c.value);
    const e = { c, id: c.id, a: c.nets.a, b: c.nets.b };
    switch (c.type) {
      case 'resistor': case 'lamp': return Object.assign(e, v === 0 ? { kind: 'short' } : { kind: 'R', z: [v, 0] });
      case 'capacitor': return Object.assign(e, !ac || v === 0 ? { kind: 'open' } : { kind: 'Y', y: [0, w * v] });
      case 'inductor': return Object.assign(e, !ac || v === 0 ? { kind: 'short' } : { kind: 'R', z: [0, w * v] });
      case 'switch': return Object.assign(e, (o.closed && c.id in o.closed ? o.closed[c.id] : c.closed) ? { kind: 'short' } : { kind: 'open', sw: true });
      case 'meter': return Object.assign(e, { kind: c.kind === 'current' ? 'short' : 'open' });
      case 'opamp': return { c, id: c.id, kind: 'opamp', a: c.nets.out, b: m.ground, p: c.nets.inp, n: c.nets.inn };
      case 'voltage': case 'current': case 'battery': {
        const kind = c.type === 'current' ? 'I' : 'V';
        if (c.kind === 'dependent') {
          const g = o.values && o.values[c.id] !== undefined ? parseValue(o.values[c.id]) : Number(c.gain);
          return Object.assign(e, { kind, dep: c.control || {}, gain: g, src: [0, 0] });
        }
        const ph = ac ? ((c.phase || 0) * Math.PI) / 180 : 0;
        return Object.assign(e, { kind, src: [v * Math.cos(ph), v * Math.sin(ph)] });
      }
      default: return null;
    }
  }

  const fail = (code, vals) => ({ ok: false, code, error: t(code, vals) });

  /**
   * Solve by modified nodal analysis. opts: { mode: 'dc'|'ac', frequency, values: {id: v},
   * closed: {id: bool}, rms }. → { ok, nodes: [{name, net, v: [re, im] | null}],
   * parts: [{id, v, i, p}] } (p = average power absorbed) or { ok: false, code, error }.
   */
  function solve(spec, opts) {
    const o = opts || {};
    const m = o.model || model(spec);
    const ac = (o.mode || spec.simulate) === 'ac';
    const f = parseValue(o.frequency !== undefined ? o.frequency : spec.frequency);
    if (ac && !(f > 0)) return fail('errFrequency');
    const bad = m.comps.find((c) => NONLINEAR.includes(c.type) || c.type === 'transformer' || LOGIC.includes(c.type));
    if (bad) return fail('errNotLinear', { id: bad.id });
    if (m.ground < 0) return fail('errNoGround');
    const w = 2 * Math.PI * f;
    const els = m.comps.filter((c) => SOLVABLE.includes(c.type)).map((c) => element(c, m, ac, w, o));
    for (const e of els) {
      const nums = [].concat(e.z || [], e.y || [], e.src || [], e.dep ? [e.gain] : []);
      if (nums.some((x) => !isNum(x))) return fail('errValue', { id: e.id });
    }

    // loops made only of voltage-fixing branches have no unique current
    const loop = unionFind();
    for (const e of els) {
      if (e.kind !== 'V' && e.kind !== 'short' && e.kind !== 'opamp') continue;
      if (loop.find(e.a) === loop.find(e.b)) return fail('errLoop', { id: e.id });
      loop.union(e.a, e.b);
    }
    // every node needs a path to ground that is not only current sources or open parts
    const used = new Set([m.ground]);
    els.forEach((e) => { used.add(e.a); used.add(e.b); if (e.kind === 'opamp') { used.add(e.p); used.add(e.n); } });
    const path = unionFind(), ideal = unionFind();
    for (const e of els) {
      if (e.kind === 'I') continue;
      if (e.kind !== 'open') path.union(e.a, e.b);
      if (e.kind !== 'open' || e.sw) ideal.union(e.a, e.b);
    }
    const nodes = [...used].filter((n) => n !== m.ground).sort((a, b) => a - b);
    const floating = new Set(), pinned = new Map(); // pinned: group → node used as its own reference
    for (const n of nodes) {
      if (path.find(n) === path.find(m.ground)) continue;
      if (ideal.find(n) !== ideal.find(m.ground)) return fail('errFloating', { node: m.names[n] });
      // cut off only by open switches: its voltage is not defined, but the rest can be solved
      floating.add(n);
      const g = path.find(n);
      if (!pinned.has(g)) pinned.set(g, n);
    }
    for (const e of els) {
      if (e.kind === 'I' && path.find(e.a) !== path.find(e.b) && (floating.has(e.a) || floating.has(e.b))) return fail('errFloating', { node: m.names[floating.has(e.a) ? e.a : e.b] });
    }

    const col = new Map(nodes.map((n, i) => [n, i]));
    const N = nodes.length, size = N + els.length;
    const A = Array.from({ length: size }, () => Array.from({ length: size }, () => [0, 0]));
    const b = Array.from({ length: size }, () => [0, 0]);
    const add = (row, c, re, im) => { if (row !== undefined && c !== undefined) { A[row][c][0] += re; A[row][c][1] += im || 0; } };
    const across = (row, p, q, k, ki) => { add(row, col.get(p), k, ki); add(row, col.get(q), -k, -(ki || 0)); };
    for (let k = 0; k < els.length; k++) {
      const e = els[k], cur = N + k, row = N + k;
      // Kirchhoff's current law: branch current leaves node a and enters node b
      // (an op-amp output drives current into its node from the reference)
      const sign = e.kind === 'opamp' ? -1 : 1;
      add(col.get(e.a), cur, sign);
      add(col.get(e.b), cur, -sign);
      if (e.kind === 'R') { across(row, e.a, e.b, 1); add(row, cur, -e.z[0], -e.z[1]); }
      else if (e.kind === 'Y') { add(row, cur, 1); across(row, e.a, e.b, -e.y[0], -e.y[1]); }
      else if (e.kind === 'short') across(row, e.a, e.b, 1);
      else if (e.kind === 'open') add(row, cur, 1);
      else if (e.kind === 'opamp') across(row, e.p, e.n, 1);
      else {
        if (e.kind === 'V') across(row, e.a, e.b, 1); else add(row, cur, 1);
        if (e.dep) {
          const d = e.dep;
          if (d.current !== undefined) {
            const j = els.findIndex((x) => x.id === d.current && x.kind !== 'opamp');
            if (j < 0) return fail('errControl', { id: e.id });
            add(row, N + j, -e.gain);
          } else {
            let p, q;
            if (Array.isArray(d.voltage)) {
              [p, q] = d.voltage.map((name) => m.names.indexOf(String(name)));
            } else {
              const ref = m.byId[d.voltage];
              if (ref && ref.nets.a !== undefined) { p = ref.nets.a; q = ref.nets.b; }
            }
            if (!(p >= 0 && q >= 0)) return fail('errControl', { id: e.id });
            across(row, p, q, -e.gain);
          }
        } else b[row] = e.src.slice();
      }
    }
    pinned.forEach((n) => {
      const row = col.get(n);
      A[row].forEach((z) => { z[0] = 0; z[1] = 0; });
      A[row][row] = [1, 0];
      b[row] = [0, 0];
    });
    const x = size ? solveLinear(A, b) : [];
    if (!x || x.some((z) => !isNum(z[0]) || !isNum(z[1]))) return fail('errSingular');

    const clean = (list) => {
      const big = Math.max(0, ...list.map((z) => Math.hypot(z[0], z[1])));
      return list.map((z) => [Math.abs(z[0]) <= big * 1e-10 ? 0 : z[0], Math.abs(z[1]) <= big * 1e-10 ? 0 : z[1]]);
    };
    const V = clean(x.slice(0, N)), I = clean(x.slice(N));
    const volt = (n) => (n === m.ground ? [0, 0] : V[col.get(n)]);
    const parts = els.map((e, k) => {
      const lost = floating.has(e.a) || floating.has(e.b);
      const v = lost ? null : (() => { const p = volt(e.a), q = volt(e.b); return [p[0] - q[0], p[1] - q[1]]; })();
      const i = I[k];
      // an op-amp's current flows out of its output, so what it absorbs is -v·i
      let p = v ? (ac && !o.rms ? 0.5 : 1) * (v[0] * i[0] + v[1] * i[1]) * (e.kind === 'opamp' ? -1 : 1) : i[0] || i[1] ? null : 0;
      // a power this small beside |v|·|i| is rounding noise (an ideal inductor's average power)
      if (p !== null && v && Math.abs(p) < 1e-9 * Math.hypot(v[0], v[1]) * Math.hypot(i[0], i[1])) p = 0;
      return { id: e.id, type: e.c.type, v, i, p };
    });
    return {
      ok: true,
      nodes: nodes.map((n) => ({ net: n, name: m.names[n], v: floating.has(n) ? null : volt(n) })),
      parts,
      floating: floating.size > 0,
    };
  }
  const solveDC = (spec, o) => solve(spec, Object.assign({}, o, { mode: 'dc' }));
  const solveAC = (spec, frequency, o) => solve(spec, Object.assign({}, o, { mode: 'ac', frequency }));

  // ---------- logic ----------
  function gate(type, a) {
    const all = a.every(Boolean), any = a.some(Boolean), odd = a.filter(Boolean).length % 2 === 1;
    const v = { and: all, nand: !all, or: any, nor: !any, xor: odd, xnor: !odd, not: !a[0], buffer: !!a[0] }[type];
    return v ? 1 : 0;
  }

  /**
   * A logic simulator. → { model, inputs, clocks, flipflops, outputs (component lists),
   * net(n), get(id, pin), set(id, v), step(), reset(), load(inputs, state), state(), stable }.
   * step() gives one clock pulse on every "clock" source. A flip-flop takes D on a rising edge
   * of its clock input; all flip-flops on the same edge change together.
   */
  function logic(spec, m) {
    m = m || model(spec);
    const of = (type) => m.comps.filter((c) => c.type === type);
    const inputs = of('input'), clocks = of('clock'), flipflops = of('dff'), outputs = of('output');
    const comb = m.comps.filter((c) => GATES.includes(c.type) || c.type === 'mux');
    const val = new Array(m.netCount).fill(0);
    const src = {}, q = {};
    const api = { model: m, inputs, clocks, flipflops, outputs, stable: true };

    function settle() {
      inputs.concat(clocks).forEach((c) => { val[c.nets.out] = src[c.id]; });
      flipflops.forEach((c) => { val[c.nets.q] = q[c.id]; val[c.nets.qn] = 1 - q[c.id]; });
      let changed = true;
      for (let pass = 0; changed && pass < comb.length * 2 + 4; pass++) {
        changed = false;
        comb.forEach((c) => {
          let v;
          if (c.type === 'mux') {
            const s = c.inputs === 4 ? val[c.nets.s1] * 2 + val[c.nets.s0] : val[c.nets.s0];
            v = val[c.nets['d' + s]];
          } else v = gate(c.type, Object.keys(c.nets).filter((k) => k !== 'out').map((k) => val[c.nets[k]]));
          if (val[c.nets.out] !== v) { val[c.nets.out] = v; changed = true; }
        });
      }
      api.stable = !changed;
    }
    /** Apply a change, then let rising clock edges propagate. */
    function change(fn) {
      let before = flipflops.map((c) => [val[c.nets.clk], val[c.nets.d]]);
      fn();
      settle();
      for (let n = 0; n < 16; n++) {
        const rising = flipflops.map((c, i) => (!before[i][0] && val[c.nets.clk] ? [c, before[i][1]] : null)).filter(Boolean);
        if (!rising.length) break;
        before = flipflops.map((c) => [val[c.nets.clk], val[c.nets.d]]);
        rising.forEach(([c, d]) => { q[c.id] = d; });
        settle();
      }
    }
    api.net = (n) => val[n];
    api.get = (id, pin) => {
      const c = m.byId[id];
      if (!c) return undefined;
      return val[c.nets[pin || (c.type === 'dff' ? 'q' : c.type === 'output' ? 'in' : 'out')]];
    };
    api.set = (id, v) => { if (id in src) change(() => { src[id] = v ? 1 : 0; }); };
    api.step = () => {
      change(() => clocks.forEach((c) => { src[c.id] = 1; }));
      change(() => clocks.forEach((c) => { src[c.id] = 0; }));
    };
    api.state = () => Object.assign({}, q);
    /** Jump to given inputs and flip-flop states without clock edges. */
    api.load = (ins, state) => {
      inputs.forEach((c) => { if (ins && c.id in ins) src[c.id] = ins[c.id] ? 1 : 0; });
      flipflops.forEach((c) => { if (state && c.id in state) q[c.id] = state[c.id] ? 1 : 0; });
      settle();
    };
    api.reset = () => {
      val.fill(0);
      inputs.forEach((c) => { src[c.id] = parseValue(c.value) ? 1 : 0; });
      clocks.forEach((c) => { src[c.id] = 0; });
      flipflops.forEach((c) => { q[c.id] = c.initial ? 1 : 0; });
      settle();
    };
    api.reset();
    return api;
  }

  /** Is some gate's output fed back to its own inputs without a flip-flop in between? */
  function hasFeedback(m) {
    const comb = m.comps.filter((c) => GATES.includes(c.type) || c.type === 'mux');
    const feeds = new Map(comb.map((c) => [c.nets.out, Object.keys(c.nets).filter((k) => k !== 'out').map((k) => c.nets[k])]));
    const seen = new Map();
    const visit = (n) => {
      if (!feeds.has(n)) return false;
      if (seen.has(n)) return seen.get(n) === 1;
      seen.set(n, 1);
      const loop = feeds.get(n).some(visit);
      seen.set(n, 2);
      return loop;
    };
    return comb.some((c) => visit(c.nets.out));
  }

  /**
   * → { inputs: [ids], states: [ids], outputs: [ids], rows: [{in, state, out, next}] } or null
   * (no inputs or outputs, more than `max` bits, or gates wired in a loop).
   */
  function truthTable(spec, max) {
    const sim = logic(spec);
    const ins = sim.inputs.map((c) => c.id), states = sim.flipflops.map((c) => c.id), outs = sim.outputs.map((c) => c.id);
    const bits = ins.length + states.length;
    if (!bits || bits > (max || O.truthTableMaxBits || 6) || !(outs.length + states.length) || hasFeedback(sim.model)) return null;
    const rows = [];
    for (let r = 0; r < 1 << bits; r++) {
      const b = Array.from({ length: bits }, (_, i) => (r >> (bits - 1 - i)) & 1);
      const inB = b.slice(0, ins.length), st = b.slice(ins.length);
      const obj = (ids, v) => Object.fromEntries(ids.map((id, i) => [id, v[i]]));
      sim.reset();
      sim.load(obj(ins, inB), obj(states, st));
      const row = { in: inB, state: st, out: outs.map((id) => sim.get(id)), next: states.map((id) => sim.get(id, 'd')) };
      rows.push(row);
    }
    return { inputs: ins, states, outputs: outs, rows };
  }

  Study.circuits = {
    model, parseValue, formatSI, valueDigits, formatDistinct, solve, solveDC, solveAC, logic, truthTable, hasFeedback, orient, localPins, key,
    units, TWO, GATES, LOGIC, NONLINEAR, t,
  };
})();
