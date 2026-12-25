/* ==========================================================================
   signals (2/3): the package's own SVG axes (SI-prefixed, linear or log) and
   the marks drawn on them.
   ========================================================================== */
(function () {
  'use strict';
  const S = Study.signals;
  const O = Study.options('signals');
  const NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  const text = (parent, x, y, str, cls, anchor) => {
    const t = el('text', { x, y, class: cls || null, 'text-anchor': anchor || null }, parent);
    t.textContent = str;
    return t;
  };

  /** "Nice" tick values in [lo, hi]; `steps` lists the allowed mantissas. */
  function linearTicks(lo, hi, count, steps) {
    if (!(hi > lo)) return [lo];
    const raw = (hi - lo) / Math.max(1, count);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = (steps || [1, 2, 2.5, 5, 10]).map((m) => m * p).find((s) => s >= raw * 0.999) || 10 * p;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12) || 0);
    return out;
  }
  /** Ticks for a phase axis in degrees: multiples of 15, 30, 45, 90, 180 … */
  function degreeTicks(lo, hi, count) {
    const step = [5, 10, 15, 30, 45, 90, 180, 360, 720, 1440].find((s) => (hi - lo) / s <= count) || 2880;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v || 0);
    return out;
  }
  /** Decades (labelled) and the in-between lines of a log axis. */
  function logTicks(lo, hi, count) {
    const a = Math.floor(Math.log10(lo)), b = Math.ceil(Math.log10(hi));
    const step = Math.max(1, Math.ceil((b - a) / Math.max(1, count)));
    const major = [], minor = [];
    for (let e = a; e <= b; e++) {
      for (let m = 1; m < 10; m++) {
        const v = +(m * Math.pow(10, e)).toPrecision(12);
        if (v < lo * (1 - 1e-9) || v > hi * (1 + 1e-9)) continue;
        if (m === 1 && (e - a) % step === 0) major.push(v); else minor.push(v);
      }
    }
    if (major.length < 2) {
      minor.filter((v) => /^[25]/.test(String(v).replace(/^0\.0*/, ''))).forEach((v) => major.push(v));
      major.sort((x, y) => x - y);
    }
    return { major, minor };
  }

  const fill = (tpl, vals) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
  const axisTitle = (name, unit) => (unit ? (name ? fill(O.axisTitle, { name, unit }) : unit) : name || '');

  let uid = 0;
  /**
   * One plot. o: { width, height, x: [lo, hi], y: [lo, hi], xlog, xname, xunit, yname, yunit,
   * title, degrees, margins }. Returns { svg, X, Y, invX, data, back, top, line, path, stem, marker,
   * vline, hline, label }.
   */
  function pane(o) {
    const W = Math.max(240, Math.round(o.width)), H = Math.round(o.height);
    const [x0, x1] = o.x, [y0, y1] = o.y;
    const loc = O.locale;
    const yExp = o.degrees ? 0 : S.exponent(Math.max(Math.abs(y0), Math.abs(y1)), o.yunit);
    const xExp = o.xlog ? 0 : S.exponent(Math.max(Math.abs(x0), Math.abs(x1)), o.xunit);
    const yt = (o.degrees ? degreeTicks : linearTicks)(y0 / Math.pow(10, yExp), y1 / Math.pow(10, yExp), Math.max(2, Math.floor(H / 40)))
      .map((v) => [v * Math.pow(10, yExp), S.num(v, 6, loc)]);
    const L = o.left || Math.max(38, 14 + 7 * Math.max(0, ...yt.map((p) => p[1].length)));
    const R = 16, T = 30, B = 40;
    const pw = W - L - R, ph = H - T - B;
    const lx = o.xlog ? Math.log10(x0) : x0, hx = o.xlog ? Math.log10(x1) : x1;
    const X = (v) => L + pw * ((o.xlog ? Math.log10(v) : v) - lx) / (hx - lx || 1);
    const Y = (v) => T + ph * (1 - (v - y0) / (y1 - y0 || 1));
    const invX = (px) => {
      const u = lx + (hx - lx) * Math.min(1, Math.max(0, (px - L) / pw));
      return o.xlog ? Math.pow(10, u) : u;
    };
    const svg = el('svg', { class: 'sig-svg', viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img' });
    const xTitle = axisTitle(o.xname, o.xunit ? S.PREFIX[xExp] + o.xunit : '');
    const yTitle = axisTitle(o.yname, o.yunit ? S.PREFIX[yExp] + o.yunit : '');
    svg.setAttribute('aria-label', fill(O.paneLabel, {
      title: o.title, x: o.xname, lo: S.formatSI(x0, o.xunit, 3, loc), hi: S.formatSI(x1, o.xunit, 3, loc),
    }));
    const back = el('g', { class: 'sig-axes' }, svg);
    if (o.title) text(back, 4, 14, o.title + (yTitle && yTitle !== o.title ? ' · ' + yTitle : ''), 'sig-title');
    yt.forEach(([v, s]) => {
      el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'sig-grid' }, back);
      text(back, L - 6, Y(v) + 4, s, 'sig-tick', 'end');
    });
    const nx = Math.max(2, Math.floor(pw / 56));
    if (o.xlog) {
      const tk = logTicks(x0, x1, nx);
      tk.minor.forEach((v) => el('line', { x1: X(v), x2: X(v), y1: T, y2: T + ph, class: 'sig-grid minor' }, back));
      tk.major.forEach((v) => {
        el('line', { x1: X(v), x2: X(v), y1: T, y2: T + ph, class: 'sig-grid' }, back);
        const e = S.exponent(v, o.xunit);
        text(back, X(v), H - B + 15, S.num(v / Math.pow(10, e), 3, loc) + S.PREFIX[e], 'sig-tick', 'middle');
      });
    } else {
      linearTicks(x0 / Math.pow(10, xExp), x1 / Math.pow(10, xExp), nx, o.integer ? [1, 2, 5, 10] : null).forEach((v) => {
        if (o.integer && !Number.isInteger(v)) return;
        const u = v * Math.pow(10, xExp);
        el('line', { x1: X(u), x2: X(u), y1: T, y2: T + ph, class: 'sig-grid' }, back);
        text(back, X(u), H - B + 15, S.num(v, 6, loc), 'sig-tick', 'middle');
      });
    }
    const zeroY = Y(Math.min(y1, Math.max(y0, 0)));
    el('line', { x1: L, x2: W - R, y1: o.degrees || o.baseBottom ? T + ph : zeroY, y2: o.degrees || o.baseBottom ? T + ph : zeroY, class: 'sig-axis' }, back);
    el('line', { x1: L, x2: L, y1: T, y2: T + ph, class: 'sig-axis' }, back);
    text(back, W - R, H - 6, xTitle, 'sig-title', 'end');

    const id = 'sig-clip-' + (++uid);
    const clip = el('clipPath', { id }, el('defs', {}, svg));
    el('rect', { x: L - 5, y: T - 5, width: pw + 10, height: ph + 10 }, clip);
    const data = el('g', { 'clip-path': 'url(#' + id + ')' }, svg);
    const top = el('g', { class: 'sig-cursor' }, svg);
    const limit = (py) => Math.max(T - 20, Math.min(T + ph + 20, py));

    const P = { svg, X, Y, invX, data, back, top, L, R, T, B, W, H };
    /** Polyline through [x, y] pairs; non-finite values break it. */
    P.line = (pts, cls, g) => {
      let d = '', pen = false;
      pts.forEach(([x, y]) => {
        if (!isFinite(y) && y !== -Infinity) { pen = false; return; }
        d += (pen ? 'L' : 'M') + X(x).toFixed(2) + ' ' + limit(Y(Math.max(y, -1e300))).toFixed(2);
        pen = true;
      });
      return el('path', { d, class: 'sig-line ' + (cls || '') }, g || data);
    };
    /** Marker shapes 0–3: circle, square, triangle, diamond. */
    P.marker = (x, y, shape, cls, g, dx) => {
      const cx = X(x) + (dx || 0), cy = limit(Y(y)), r = 3.6, k = 'sig-mark ' + (cls || '');
      if (shape % 4 === 1) return el('rect', { x: cx - r, y: cy - r, width: 2 * r, height: 2 * r, class: k }, g || data);
      if (shape % 4 === 2) return el('path', { d: `M${cx} ${cy - r - 1}L${cx + r + 1} ${cy + r}L${cx - r - 1} ${cy + r}Z`, class: k }, g || data);
      if (shape % 4 === 3) return el('path', { d: `M${cx} ${cy - r - 1.5}L${cx + r + 1.5} ${cy}L${cx} ${cy + r + 1.5}L${cx - r - 1.5} ${cy}Z`, class: k }, g || data);
      return el('circle', { cx, cy, r, class: k }, g || data);
    };
    P.stem = (x, y, shape, cls, g, dx) => {
      const px = X(x) + (dx || 0);
      el('line', { x1: px, x2: px, y1: zeroY, y2: limit(Y(y)), class: 'sig-stem ' + (cls || '') }, g || data);
      P.marker(x, y, shape, cls, g, dx);
    };
    /** An impulse of weight w: an arrow from zero. */
    P.arrow = (x, w, cls, g) => {
      const px = X(x), tip = limit(Y(w)), s = w >= 0 ? 1 : -1;
      el('line', { x1: px, x2: px, y1: zeroY, y2: tip, class: 'sig-line ' + cls }, g || data);
      el('path', { d: `M${px} ${tip}L${px - 5} ${tip + 9 * s}L${px + 5} ${tip + 9 * s}Z`, class: 'sig-mark ' + cls }, g || data);
    };
    P.vline = (x, cls, g) => el('line', { x1: X(x), x2: X(x), y1: T, y2: T + ph, class: cls }, g || top);
    P.hline = (y, cls, g) => el('line', { x1: L, x2: W - R, y1: Y(y), y2: Y(y), class: cls }, g || top);
    P.label = (x, y, str, anchor, g) => text(g || data, X(x), Y(y), str, 'sig-note', anchor || 'middle');
    return P;
  }

  Object.assign(S, { el, svgText: text, pane, linearTicks, degreeTicks, logTicks, fill });
})();
