/* ==========================================================================
   circuits — schematic drawing. Study.circuits.draw(spec) → { svg, width, height,
   boxes, model } where svg is an SVG string (all spec text escaped). No DOM.
   Labels are placed by trying positions around their part and keeping the first
   that touches no symbol, wire or other label.
   ========================================================================== */
(function () {
  'use strict';
  const C = Study.circuits;
  const O = Study.options('circuits');
  const t = C.t;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r1 = (v) => Math.round(v * 10) / 10 || 0;
  const FONT = 13, LINE = 16;
  // generous estimate of rendered width; combining marks take no room
  const textW = (s) => String(s).replace(/[\u0300-\u036f]/g, '').length * FONT * 0.62 + 2;

  const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const boxOf = (pts, pad) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  };

  const path = (d, cls) => '<path class="' + (cls || 'circ-s') + '" d="' + d + '"/>';
  const circle = (x, y, r, cls) => '<circle class="' + (cls || 'circ-s') + '" cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r + '"/>';
  const text = (x, y, s, cls, anchor) => '<text class="' + (cls || 'circ-t') + '" x="' + r1(x) + '" y="' + r1(y) + '" text-anchor="' + (anchor || 'middle') + '">' + esc(s) + '</text>';
  const head = (x, y, angle, size) => {
    const p = (a, d) => r1(x + d * Math.cos(a)) + ' ' + r1(y + d * Math.sin(a));
    return path('M' + r1(x) + ' ' + r1(y) + 'L' + p(angle + Math.PI - 0.45, size) + 'L' + p(angle + Math.PI + 0.45, size) + 'Z', 'circ-fill');
  };

  // ---------- two-terminal symbols, drawn along the x axis, centred on 0 ----------
  // returns { half: half length taken by the body, thick: half thickness, svg }
  function twoSymbol(c, ctx) {
    const u = ctx.u;
    const plus = (x, y) => path('M' + (x - 3) + ' ' + y + 'h6M' + x + ' ' + (y - 3) + 'v6');
    switch (c.type) {
      case 'resistor': {
        const h = u * 0.62;
        if ((c.style || ctx.resistor) === 'box') return { half: h, thick: 7, svg: '<rect class="circ-s circ-body" x="' + -h + '" y="-7" width="' + 2 * h + '" height="14"/>' };
        let d = 'M' + -h + ' 0';
        for (let i = 0; i < 6; i++) d += 'L' + r1(-h + (i + 0.5) * (h / 3)) + ' ' + (i % 2 ? 7 : -7);
        return { half: h, thick: 8, svg: path(d + 'L' + h + ' 0') };
      }
      case 'capacitor': {
        let svg = path('M-4 -12V12') + (c.polarised ? path('M9 -12Q1 0 9 12') : path('M4 -12V12'));
        if (c.polarised) svg += plus(-10, -10);
        return { half: 4, thick: c.polarised ? 14 : 12, svg };
      }
      case 'inductor': {
        const r = u * 0.16;
        let d = 'M' + r1(-4 * r) + ' 0';
        for (let i = 0; i < 4; i++) d += 'a' + r1(r) + ' ' + r1(r) + ' 0 0 1 ' + r1(2 * r) + ' 0';
        return { half: 4 * r, thick: 7, svg: path(d) };
      }
      case 'battery': {
        const cells = Math.min(4, Math.max(1, c.cells || 2));
        const h = cells * 5 - 2;
        let svg = '';
        for (let i = 0; i < cells; i++) {
          const x = -h + i * 10;
          svg += path('M' + x + ' -12V12') + path('M' + (x + 4) + ' -6V6', 'circ-s circ-heavy');
        }
        if (cells > 1) svg += path('M' + (-h + 4) + ' 0H' + (h - 4), 'circ-s circ-dash');
        return { half: h, thick: 13, svg };
      }
      case 'voltage': case 'current': {
        const R = 14;
        const dep = c.kind === 'dependent';
        let svg = dep ? path('M' + -R + ' 0L0 ' + -R + 'L' + R + ' 0L0 ' + R + 'Z', 'circ-s circ-body') : circle(0, 0, R, 'circ-s circ-body');
        if (c.type === 'current') svg += path('M-8 0H4') + head(9, 0, 0, 7);
        else if (!dep && (c.kind === 'ac' || (!c.kind && ctx.ac))) {
          // the wave stays upright: undo the rotation of the branch
          svg += '<path class="circ-s" transform="rotate(' + r1(-ctx.angle) + ')" d="M-8 0q4 -9 8 0t8 0"/>';
        } else svg += plus(-6, 0) + path('M7 -3.5V3.5');
        return { half: R, thick: R, svg };
      }
      case 'switch': {
        const h = u * 0.5;
        const closed = ctx.closed(c);
        const lever = 'M' + -h + ' 0L' + (closed ? h + ' 0' : r1(h * 0.7) + ' -13');
        return { half: h, thick: 14, svg: '<path class="circ-s circ-lever" data-h="' + h + '" d="' + lever + '"/>' + circle(-h, 0, 2.6, 'circ-s circ-body') + circle(h, 0, 2.6, 'circ-s circ-body') };
      }
      case 'diode': case 'led': case 'zener': {
        let svg = path('M-8 -9L8 0L-8 9Z', 'circ-s circ-body');
        svg += c.type === 'zener' ? path('M12 -10L8 -10V10L4 10') : path('M8 -10V10');
        if (c.type === 'led') svg += path('M-3 -11l7 -8M5 -8l7 -8') + head(4, -19, -0.85, 5) + head(12, -16, -0.85, 5);
        return { half: 8, thick: c.type === 'led' ? 20 : 11, svg };
      }
      case 'lamp': return { half: 13, thick: 13, svg: circle(0, 0, 13, 'circ-s circ-body circ-glow') + path('M-9 -9L9 9M-9 9L9 -9') };
      case 'meter': {
        const L = Object.assign({ voltage: 'V', current: 'A', resistance: 'Ω' }, O.meterLetters || {});
        return { half: 14, thick: 14, svg: circle(0, 0, 14, 'circ-s circ-body'), letter: L[c.kind] || L.voltage };
      }
      default: return { half: 0, thick: 2, svg: '' };
    }
  }

  // ---------- multi-pin symbols, in local pixels around the centre ----------
  // returns { svg, rect: [x1,y1,x2,y2], texts: [[x, y, s, size]] }
  function blockSymbol(c, ctx) {
    const u = ctx.u, S = [], texts = [];
    const line = (a, b, pin) => S.push('<path class="' + (pin ? 'circ-wire circ-pin" data-net="' + c.nets[pin] : 'circ-s') +
      '" d="M' + r1(a[0]) + ' ' + r1(a[1]) + 'L' + r1(b[0]) + ' ' + r1(b[1]) + '"/>');
    const ty = c.type;
    const lp = C.localPins(c);
    const px = (k) => [lp[k][0] * u, lp[k][1] * u];

    if (ty === 'npn' || ty === 'pnp') {
      line(px('b'), [-8, 0]); S.push(path('M-8 -13V13', 'circ-s circ-heavy'));
      S.push(path('M-8 -6L0 -15V' + -u)); S.push(path('M-8 6L0 15V' + u));
      // arrow on the emitter: out of the device for npn, into it for pnp
      S.push(ty === 'npn' ? head(-1, 14, Math.atan2(9, 8), 8) : head(-7, 7, Math.atan2(-9, -8), 8));
      return { svg: S, rect: [-10, -18, 4, 18], texts };
    }
    if (ty === 'nmos' || ty === 'pmos') {
      line(px('g'), [ty === 'pmos' ? -21 : -14, 0]);
      if (ty === 'pmos') S.push(circle(-17.5, 0, 3.5, 'circ-s circ-body'));
      S.push(path('M-14 -13V13')); S.push(path('M-9 -15V15', 'circ-s circ-heavy'));
      S.push(path('M-9 -11H0V' + -u)); S.push(path('M-9 11H0V' + u));
      S.push(ty === 'nmos' ? head(-1, 11, 0, 7) : head(-7, 11, Math.PI, 7));
      return { svg: S, rect: [-21, -18, 4, 18], texts };
    }
    if (ty === 'opamp') {
      const x = u * 1.25, y = u * 1.6;
      S.push(path('M' + -x + ' ' + -y + 'L' + x + ' 0L' + -x + ' ' + y + 'Z', 'circ-s circ-body'));
      line(px('inn'), [-x, -u]); line(px('inp'), [-x, u]); line([x, 0], px('out'));
      texts.push([-x + 10, -u, '−'], [-x + 10, u, '+']);
      return { svg: S, rect: [-x, -y, x, y], texts };
    }
    if (ty === 'transformer') {
      for (const side of [-1, 1]) {
        const x = side * 11, r = u / 4;
        let d = 'M' + side * u + ' ' + -u + 'H' + x + 'V' + -u;
        for (let i = 0; i < 4; i++) d += 'a' + r + ' ' + r + ' 0 0 ' + (side < 0 ? 1 : 0) + ' 0 ' + 2 * r;
        S.push(path(d + 'H' + side * u));
      }
      S.push(path('M-2.5 ' + -u + 'V' + u + 'M2.5 ' + -u + 'V' + u));
      return { svg: S, rect: [-u * 0.7, -u, u * 0.7, u], texts };
    }
    if (ty === 'dff') {
      const x = u * 1.25, y = u * 1.7;
      const names = Object.assign({ d: 'D', q: 'Q', qn: 'Q̅' }, O.dffPins || {});
      S.push('<rect class="circ-s circ-body" x="' + -x + '" y="' + -y + '" width="' + 2 * x + '" height="' + 2 * y + '"/>');
      ['d', 'clk'].forEach((k) => line(px(k), [-x, px(k)[1]], k));
      ['q', 'qn'].forEach((k) => line([x, px(k)[1]], px(k), k));
      S.push(path('M' + -x + ' ' + (u - 6) + 'l9 6l-9 6'));
      texts.push([-x + 10, -u, names.d], [x - 10, -u, names.q], [x - 10, u, names.qn]);
      return { svg: S, rect: [-x, -y, x, y], texts };
    }
    if (ty === 'mux') {
      const four = c.inputs === 4;
      // the 4-way body is wider so its select stubs stand clear of the side edges
      const x = u * (four ? 1.4 : 1), y = u * (four ? 2.75 : 1.6), cut = u * 0.5;
      S.push(path('M' + -x + ' ' + -y + 'L' + x + ' ' + (-y + cut) + 'V' + (y - cut) + 'L' + -x + ' ' + y + 'Z', 'circ-s circ-body'));
      Object.keys(lp).forEach((k) => {
        const p = px(k);
        if (k[0] === 'd') { line(p, [-x, p[1]], k); texts.push([-x + 9, p[1], k.slice(1)]); }
        else if (k[0] === 's') {
          const edge = y - cut * ((p[0] + x) / (2 * x));
          line(p, [p[0], edge], k);
          if (four) texts.push([p[0], edge - 9, Object.assign({ s1: 's1', s0: 's0' }, O.muxPins || {})[k]]);
        }
      });
      line([x, 0], px('out'), 'out');
      return { svg: S, rect: [-x, -y, x, y], texts };
    }
    // logic gates
    const ins = Object.keys(lp).filter((k) => k !== 'out');
    const W = u * 1.05;
    const single = ty === 'not' || ty === 'buffer';
    const H = single ? u * 0.8 : u * (ins.length > 3 ? 2.35 : 1.35);
    const inverted = ty === 'not' || ty === 'nand' || ty === 'nor' || ty === 'xnor';
    const rect = ctx.gates === 'rectangular';
    const family = ty === 'nand' ? 'and' : ty === 'nor' ? 'or' : ty === 'xnor' ? 'xor' : ty;
    // x where an input stub meets the back of the symbol
    let back = () => -W;
    let tip = W;
    if (rect) {
      const sym = Object.assign({ and: '&', or: '≥1', xor: '=1', not: '1', buffer: '1' }, O.gateSymbols || {});
      S.push('<rect class="circ-s circ-body" x="' + -W + '" y="' + -H + '" width="' + 2 * W + '" height="' + 2 * H + '"/>');
      texts.push([0, 0, sym[family]]);
    } else if (single) {
      tip = W * 0.75;
      back = () => -W * 0.75;
      S.push(path('M' + r1(-tip) + ' ' + -H + 'L' + r1(tip) + ' 0L' + r1(-tip) + ' ' + H + 'Z', 'circ-s circ-body'));
    } else if (family === 'and') {
      S.push(path('M' + -W + ' ' + -H + 'H0A' + W + ' ' + H + ' 0 0 1 0 ' + H + 'H' + -W + 'Z', 'circ-s circ-body'));
    } else {
      back = (y) => { const s = (1 - y / H) / 2; return -W + W * s * (1 - s); };
      const curve = (dx) => 'M' + r1(-W + dx) + ' ' + H + 'Q' + r1(-W * 0.5 + dx) + ' 0 ' + r1(-W + dx) + ' ' + -H;
      S.push(path('M' + -W + ' ' + -H + 'Q' + r1(W * 0.35) + ' ' + -H + ' ' + W + ' 0Q' + r1(W * 0.35) + ' ' + H + ' ' + -W + ' ' + H + 'Q' + r1(-W * 0.5) + ' 0 ' + -W + ' ' + -H + 'Z', 'circ-s circ-body'));
      if (family === 'xor') S.push(path(curve(-6)));
    }
    ins.forEach((k) => {
      const p = px(k);
      line(p, [back(p[1]) - (family === 'xor' && !rect ? 6 : 0), p[1]], k);
    });
    if (inverted) S.push(circle(tip + 4.5, 0, 4.5, 'circ-s circ-body'));
    line([tip + (inverted ? 9 : 0), 0], px('out'), 'out');
    return { svg: S, rect: [-W - (family === 'xor' && !rect ? 6 : 0), -H, inverted ? tip + 9 : W, H], texts };
  }

  /** The default value text of a part ("" if it has none). */
  function valueText(c, base) {
    if (c.hideValue) return '';
    if (c.kind === 'dependent' && c.control) {
      const d = c.control;
      const vals = { gain: c.gain, ref: Array.isArray(d.voltage) ? d.voltage.join(',') : d.current !== undefined ? d.current : d.voltage };
      return t(d.current !== undefined ? 'dependentCurrentLabel' : 'dependentVoltageLabel', vals);
    }
    if (c.value === undefined || c.value === '' || C.LOGIC.includes(c.type)) return '';
    const n = C.parseValue(c.value);
    const U = C.units();
    const unit = { resistor: U.resistance, lamp: U.resistance, capacitor: U.capacitance, inductor: U.inductance, voltage: U.voltage, battery: U.voltage, current: U.current }[c.type];
    if (!isFinite(n) || !unit) return String(c.value);
    const ph = c.phase ? ' ∠ ' + String(c.phase).replace('-', '−') + t('degrees') : '';
    return C.formatSI(n, unit, C.valueDigits(c, base)) + ph;
  }

  function draw(spec, state) {
    state = state || {};
    const m = C.model(spec);
    const u = +spec.scale || +O.scale || 34;
    const P = (p) => [p[0] * u, p[1] * u];
    const ctx = {
      u,
      resistor: spec.resistorStyle || O.resistorStyle,
      gates: spec.gateStyle || O.gateStyle,
      ac: spec.simulate === 'ac',
      angle: 0,
      closed: (c) => (state.closed && c.id in state.closed ? state.closed[c.id] : c.closed),
    };
    const obstacles = []; // boxes labels must avoid
    const boxes = [];     // placed labels
    const all = [];       // everything, for the viewBox
    const block = (b) => { obstacles.push(b); all.push(b); };
    const wires = [], labels = [], extra = [];
    const parts = new Map(); // component → {svg: [], rect}
    const queue = [];        // labels to place once all symbols are known

    // wires first: they are obstacles for every label
    m.comps.filter((c) => c.type === 'wire').forEach((c) => {
      const pts = c.path.map(P);
      wires.push('<path class="circ-wire" data-net="' + c.nets.a + '" d="M' + pts.map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L') + '"/>');
      for (let i = 1; i < pts.length; i++) block(boxOf([pts[i - 1], pts[i]], 2));
    });

    m.comps.forEach((c) => {
      if (c.type === 'wire') return;
      const g = { svg: [], rect: null };
      parts.set(c, g);
      const name = c.label !== undefined ? String(c.label) : c.id;
      if (C.TWO.includes(c.type)) {
        const a = P(c.pins.a), b = P(c.pins.b);
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
        const ux = dx / L, uy = dy / L;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        ctx.angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        const s = twoSymbol(c, ctx);
        const half = Math.min(s.half, L / 2);
        g.svg.push('<g transform="translate(' + r1(mid[0]) + ' ' + r1(mid[1]) + ') rotate(' + r1(ctx.angle) + ')">' +
          path('M' + r1(-L / 2) + ' 0H' + r1(-half) + 'M' + r1(half) + ' 0H' + r1(L / 2), 'circ-s circ-lead') + s.svg + '</g>');
        if (s.letter) g.svg.push(text(mid[0], mid[1] + 5, s.letter));
        const corner = (du, dn) => [mid[0] + ux * du - uy * dn, mid[1] + uy * du + ux * dn];
        g.rect = boxOf([corner(-half - 2, -s.thick), corner(half + 2, s.thick), corner(-half - 2, s.thick), corner(half + 2, -s.thick)], 1);
        block(g.rect);
        block(boxOf([a, corner(-half, 0)], 2));
        block(boxOf([corner(half, 0), b], 2));
        c.geo = { a, b, mid, ux, uy, L, half, thick: s.thick };
        const lines = [name, valueText(c, spec.precision)].filter(Boolean);
        if (lines.length) queue.push({ c, lines });
      } else if (c.type === 'ground' || c.type === 'port' || c.type === 'input' || c.type === 'clock' || c.type === 'output') {
        const at = P(c.pins[Object.keys(c.pins)[0]]);
        const d = C.orient(c, [1, 0]);
        if (c.type === 'ground') {
          const down = C.orient(c, [0, 1]);
          const q = (along, across) => [at[0] + down[0] * along - down[1] * across, at[1] + down[1] * along + down[0] * across];
          const seg = (p1, p2) => path('M' + r1(p1[0]) + ' ' + r1(p1[1]) + 'L' + r1(p2[0]) + ' ' + r1(p2[1]));
          g.svg.push(seg(at, q(10, 0)), seg(q(10, -11), q(10, 11)), seg(q(15, -7), q(15, 7)), seg(q(20, -3), q(20, 3)));
          g.rect = boxOf([q(1, -11), q(20, 11)], 1);
          block(g.rect);
          if (c.label) queue.push({ c, lines: [c.label], at, side: down });
        } else if (c.type === 'port') {
          g.svg.push(circle(at[0], at[1], 4, 'circ-s circ-body'));
          g.rect = boxOf([at], 6);
          block(g.rect);
          if (name) queue.push({ c, lines: [name], at });
        } else {
          // logic input / clock / output: a box next to its pin, showing the bit
          const dir = c.type === 'output' ? d : [-d[0], -d[1]];
          const w = 24, stub = 10;
          const cx = at[0] + dir[0] * (stub + w / 2), cy = at[1] + dir[1] * (stub + w / 2);
          g.svg.push('<path class="circ-wire circ-pin" data-net="' + c.nets[Object.keys(c.nets)[0]] + '" d="M' + at[0] + ' ' + at[1] + 'L' + r1(at[0] + dir[0] * stub) + ' ' + r1(at[1] + dir[1] * stub) + '"/>');
          g.svg.push('<rect class="circ-s circ-body circ-io" x="' + r1(cx - w / 2) + '" y="' + r1(cy - w / 2) + '" width="' + w + '" height="' + w + '" rx="' + (c.type === 'output' ? 12 : 3) + '"/>');
          g.svg.push('<text class="circ-t circ-bit" data-net="' + c.nets[Object.keys(c.nets)[0]] + '" x="' + r1(cx) + '" y="' + r1(cy + 5) + '" text-anchor="middle"></text>');
          g.rect = [cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2];
          block(g.rect);
          block(boxOf([at, [cx, cy]], 2));
          if (name) queue.push({ c, lines: [name], at: [cx, cy], side: dir, gap: w / 2 });
        }
      } else {
        const at = P(c.center);
        const s = blockSymbol(c, ctx);
        const o0 = C.orient(c, [1, 0]), o1 = C.orient(c, [0, 1]);
        const map = (x, y) => [at[0] + o0[0] * x + o1[0] * y, at[1] + o0[1] * x + o1[1] * y];
        g.svg.push('<g transform="matrix(' + [o0[0], o0[1], o1[0], o1[1], r1(at[0]), r1(at[1])].join(' ') + ')">' + s.svg.join('') + '</g>');
        s.texts.forEach(([x, y, str]) => { const p = map(x, y); g.svg.push(text(p[0], p[1] + 4.5, str)); });
        g.rect = boxOf([map(s.rect[0], s.rect[1]), map(s.rect[2], s.rect[3]), map(s.rect[0], s.rect[3]), map(s.rect[2], s.rect[1])], 1);
        block(g.rect);
        for (const k in c.pins) block(boxOf([P(c.pins[k]), map(0, C.orient({}, C.localPins(c)[k])[1] * u)], 2));
        const hidden = c.label === undefined && (C.GATES.includes(c.type) || c.type === 'mux');
        const lines = hidden ? [] : [name, valueText(c, spec.precision)].filter(Boolean);
        if (lines.length) queue.push({ c, lines, rect: g.rect });
      }
    });

    // junction dots, where three or more conductors meet
    const dots = [];
    m.degree.forEach((n, k) => {
      if (n < 3 || m.comps.some((c) => c.type === 'port' && C.key(c.pins.p) === k)) return;
      const p = P(m.points.get(k));
      dots.push('<circle class="circ-dot" data-net="' + m.netOf(m.points.get(k)) + '" cx="' + r1(p[0]) + '" cy="' + r1(p[1]) + '" r="3.6"/>');
      block(boxOf([p], 4));
    });

    /** Try candidate centres until one is free; otherwise take the least bad. */
    function place(w, h, candidates) {
      let best = null, cost = Infinity;
      for (const [x, y] of candidates) {
        const b = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        let c = 0;
        // touching something at all costs more than how much: a label across a thin wire is still unreadable
        for (const o of obstacles) { const area = overlap([b[0] - 3, b[1] - 1, b[2] + 3, b[3] + 1], o); if (area > 0) c += 200 + area; }
        if (c < cost) { cost = c; best = b; }
        if (!c) break;
      }
      block(best);
      boxes.push(best);
      return best;
    }
    const block2 = (b, lines, cls) => lines.map((s, i) => text((b[0] + b[2]) / 2, b[1] + LINE * i + 12, s, cls || (i ? 'circ-t circ-val' : 'circ-t'))).join('');
    const size = (lines) => [Math.max(...lines.map(textW)), LINE * lines.length];
    const SIDES = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
    /** Candidate centres around point p, trying directions in order and then further out. */
    function around(p, w, h, dirs, gap, slide) {
      const out = [];
      for (const extraGap of [0, 6, 14, 26]) {
        for (const d of dirs) {
          const reach = gap + extraGap + Math.abs(d[0]) * w / 2 + Math.abs(d[1]) * h / 2;
          for (const s of slide || [0]) out.push([p[0] + d[0] * reach - d[1] * s, p[1] + d[1] * reach + d[0] * s]);
        }
      }
      return out;
    }
    const branchDirs = (geo, side) => {
      // the normal that points up (horizontal parts) or right (vertical parts)
      let n = [-geo.uy, geo.ux];
      if (n[1] > 0.01 || (Math.abs(n[1]) <= 0.01 && n[0] < 0)) n = [-n[0], -n[1]];
      n = [n[0] || 0, n[1] || 0];
      const other = [-n[0], -n[1]];
      if (side && SIDES[side]) return n[0] * SIDES[side][0] + n[1] * SIDES[side][1] >= 0 ? [n, other] : [other, n];
      return [n, other];
    };

    // part labels
    /** Where an op-amp's name fits inside its triangle, clear of the + and − signs; null if it does not. */
    function inside(c, w, h) {
      const at = P(c.center), o0 = C.orient(c, [1, 0]), o1 = C.orient(c, [0, 1]);
      const X = u * 1.25, Y = u * 1.6;
      for (const x of [-4, 0, -9, 4]) {
        const centre = [at[0] + o0[0] * x, at[1] + o0[1] * x];
        const fits = [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([sx, sy]) => {
          const dx = centre[0] + (sx * w) / 2 - at[0], dy = centre[1] + (sy * h) / 2 - at[1];
          const lx = o0[0] * dx + o0[1] * dy, ly = o1[0] * dx + o1[1] * dy; // back into the symbol's frame
          const half = (Y * (X - lx)) / (2 * X) - 1;
          const onSign = lx < -X + 17 && Math.abs(ly) > u - 9;
          return lx > -X + 2 && Math.abs(ly) < half && !onSign;
        });
        if (fits) return [centre[0] - w / 2, centre[1] - h / 2, centre[0] + w / 2, centre[1] + h / 2];
      }
      return null;
    }
    queue.forEach((q) => {
      const c = q.c, [w, h] = size(q.lines);
      // an op-amp's name outside the triangle reads as a neighbouring part's
      const within = c.type === 'opamp' && !c.side && q.lines.length === 1 ? inside(c, w - 2, h - 2) : null;
      if (within) {
        parts.get(c).svg.push(block2(within, q.lines));
        return;
      }
      let cands;
      if (c.geo) {
        cands = around(c.geo.mid, w, h, branchDirs(c.geo, c.side), c.geo.thick + 6, [0, 14, -14, 28, -28]);
        if (c.side && SIDES[c.side]) cands = around(c.geo.mid, w, h, [SIDES[c.side]], c.geo.thick + 6).concat(cands);
      } else {
        const own = c.side && SIDES[c.side] ? [SIDES[c.side]] : q.side ? [q.side] : [];
        if (q.rect) {
          const r = q.rect, mx = (r[0] + r[2]) / 2, my = (r[1] + r[3]) / 2;
          const list = (own.length ? own : []).concat([[0, -1], [0, 1], [1, 0], [-1, 0]]);
          cands = [];
          for (const d of list) cands.push(...around([mx + d[0] * (r[2] - r[0]) / 2, my + d[1] * (r[3] - r[1]) / 2], w, h, [d], 3, [0, 24, -24]));
          if (c.type === 'npn' || c.type === 'pnp' || c.type === 'nmos' || c.type === 'pmos') cands = around([mx, my], w, h, own.concat([[1, 0], [-1, 0]]), 14).concat(cands);
          if (c.type === 'opamp') cands = [[mx + 10, r[1] + h / 2], [mx + 10, r[3] - h / 2]].concat(cands);
        } else {
          cands = around(q.at, w, h, own.concat([[0, -1], [1, 0], [-1, 0], [0, 1], [0.7, -0.7], [-0.7, -0.7]]), q.gap ? q.gap + 3 : 6, [0, 14, -14, 28, -28]);
        }
      }
      const b = place(w, h, cands);
      parts.get(c).svg.push(block2(b, q.lines));
    });

    // node labels
    (spec.nodes || []).forEach((n) => {
      if (n.label === undefined || n.label === '') return;
      const p = P(n.at), [w, h] = size([n.label]);
      const own = n.side && SIDES[n.side] ? [SIDES[n.side]] : [];
      const b = place(w, h, around(p, w, h, own.concat([[0.7, -0.7], [-0.7, -0.7], [0, -1], [1, 0], [0, 1], [-1, 0], [0.7, 0.7], [-0.7, 0.7]]), 5));
      labels.push(block2(b, [n.label], 'circ-t circ-node'));
    });

    // voltage polarity marks
    (spec.voltages || []).forEach((v) => {
      const c = m.byId[v.across];
      if (!c || !c.geo) return;
      const geo = c.geo, label = v.label !== undefined ? String(v.label) : '';
      const [w, h] = size([label || ' ']);
      const dirs = branchDirs(geo, v.side).slice().reverse();
      // one side for all three marks: the first where they are all free
      let choice = null;
      for (const extraGap of [0, 8, 18]) {
        for (const d of v.side && SIDES[v.side] ? [SIDES[v.side]] : dirs) {
          const reach = geo.thick + 9 + extraGap;
          const at = (s) => [geo.mid[0] + geo.ux * s + d[0] * reach, geo.mid[1] + geo.uy * s + d[1] * reach];
          const s = Math.min(geo.L / 2 - 8, geo.half + 12);
          const lc = [geo.mid[0] + d[0] * (reach - 8 + Math.abs(d[0]) * w / 2 + 8), geo.mid[1] + d[1] * reach];
          const list = [boxOf([at(-s)], 7), boxOf([at(s)], 7), [lc[0] - w / 2, lc[1] - h / 2, lc[0] + w / 2, lc[1] + h / 2]];
          const cost = list.reduce((sum, b) => sum + obstacles.reduce((a, o) => a + overlap(b, o), 0), 0);
          if (!choice || cost < choice.cost) choice = { cost, list, at, s };
        }
        if (!choice.cost) break;
      }
      choice.list.forEach((b) => { block(b); boxes.push(b); });
      const plus = choice.at(v.reverse ? choice.s : -choice.s), minus = choice.at(v.reverse ? -choice.s : choice.s);
      extra.push(text(plus[0], plus[1] + 4.5, '+', 'circ-t circ-mark'), text(minus[0], minus[1] + 4.5, '−', 'circ-t circ-mark'));
      if (label) extra.push(block2(choice.list[2], [label], 'circ-t circ-mark'));
    });

    // current arrows, on the lead at the "from" end
    (spec.currents || []).forEach((cur) => {
      const c = m.byId[cur.on];
      if (!c || !c.geo) return;
      const geo = c.geo;
      const s = -(geo.half + geo.L / 2) / 2;
      const p = [geo.mid[0] + geo.ux * s, geo.mid[1] + geo.uy * s];
      const angle = Math.atan2(geo.uy, geo.ux) + (cur.reverse ? Math.PI : 0);
      extra.push(head(p[0] + Math.cos(angle) * 5, p[1] + Math.sin(angle) * 5, angle, 10));
      block(boxOf([p], 6));
      if (cur.label) {
        const [w, h] = size([cur.label]);
        const b = place(w, h, around(p, w, h, branchDirs(geo, cur.side).slice().reverse(), 7, [0, -8, 8, -16]));
        extra.push(block2(b, [cur.label], 'circ-t circ-mark'));
      }
    });

    // logic: a 0/1 badge on every net that joins parts
    if (spec.simulate === 'logic') {
      const done = new Set();
      m.comps.filter((c) => c.type === 'input' || c.type === 'clock' || c.type === 'output').forEach((c) => done.add(c.nets.out !== undefined ? c.nets.out : c.nets.in));
      m.segments.map(([a, b, c]) => ({ a: P(a), b: P(b), net: c.nets.a }))
        .sort((x, y) => Math.hypot(y.b[0] - y.a[0], y.b[1] - y.a[1]) - Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]))
        .forEach((s) => {
          if (done.has(s.net)) return;
          done.add(s.net);
          const horizontal = Math.abs(s.b[0] - s.a[0]) >= Math.abs(s.b[1] - s.a[1]);
          const cands = [];
          for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) {
            const x = s.a[0] + (s.b[0] - s.a[0]) * f, y = s.a[1] + (s.b[1] - s.a[1]) * f;
            cands.push(...(horizontal ? [[x, y - 10], [x, y + 10]] : [[x + 8, y], [x - 8, y]]));
          }
          const b = place(10, 14, cands);
          labels.push('<text class="circ-t circ-bit" data-net="' + s.net + '" x="' + r1((b[0] + b[2]) / 2) + '" y="' + r1(b[1] + 12) + '" text-anchor="middle"></text>');
        });
    }

    const pad = 8;
    const bounds = all.length ? boxOf(all.flatMap((b) => [[b[0], b[1]], [b[2], b[3]]]), pad) : [0, 0, 10, 10];
    const width = Math.ceil(bounds[2] - bounds[0]), height = Math.ceil(bounds[3] - bounds[1]);
    const groups = [];
    parts.forEach((g, c) => {
      const r = g.rect;
      const hit = r ? '<rect class="circ-hit" x="' + r1(r[0] - 3) + '" y="' + r1(r[1] - 3) + '" width="' + r1(r[2] - r[0] + 6) + '" height="' + r1(r[3] - r[1] + 6) + '" rx="4"/>' : '';
      groups.push('<g class="circ-c circ-' + esc(c.type) + '" data-cid="' + esc(c.id) + '">' + hit + g.svg.join('') + '</g>');
    });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" class="circ-svg" viewBox="' + [r1(bounds[0]), r1(bounds[1]), width, height].join(' ') +
      '" width="' + width + '" height="' + height + '">' + wires.join('') + groups.join('') + dots.join('') + extra.join('') + labels.join('') + '</svg>';
    return { svg, width, height, boxes, model: m, obstacles };
  }

  Object.assign(C, { draw, valueText });
})();
