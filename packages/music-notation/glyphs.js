/* ==========================================================================
   music-notation / glyphs — every music symbol, drawn here as SVG paths (no
   music font). One staff space is 10 units. Each function returns SVG markup
   around an origin noted beside it; fill is inherited (currentColor).
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const n = (v) => Math.round(v * 100) / 100;

  /**
   * A variable-width brush stroke: start point, cubic segments [c1x,c1y,c2x,c2y,x,y],
   * and one width per joint (segments + 1). Returns a filled outline path.
   */
  function brush(start, segs, widths) {
    const pts = [];
    let [x0, y0] = start;
    segs.forEach((s, k) => {
      const [x1, y1, x2, y2, x3, y3] = s;
      const w0 = widths[k], w1 = widths[k + 1];
      for (let j = k ? 1 : 0; j <= 16; j++) {
        const t = j / 16, u = 1 - t;
        const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
        const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
        let dx = 3 * u * u * (x1 - x0) + 6 * u * t * (x2 - x1) + 3 * t * t * (x3 - x2);
        let dy = 3 * u * u * (y1 - y0) + 6 * u * t * (y2 - y1) + 3 * t * t * (y3 - y2);
        if (!dx && !dy) { dx = x3 - x0; dy = y3 - y0; }
        const len = Math.hypot(dx, dy) || 1, w = (w0 + (w1 - w0) * t) / 2;
        pts.push([x, y, -dy / len * w, dx / len * w]);
      }
      x0 = x3; y0 = y3;
    });
    const side = (sign) => pts.map((p) => n(p[0] + sign * p[2]) + ' ' + n(p[1] + sign * p[3]));
    return '<path d="M' + side(1).concat(side(-1).reverse()).join('L') + 'Z"/>';
  }
  const dot = (x, y, r) => '<circle cx="' + n(x) + '" cy="' + n(y) + '" r="' + r + '"/>';
  const rect = (x, y, w, h) => '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '"/>';
  const poly = (p) => '<path d="M' + p.map((q) => n(q[0]) + ' ' + n(q[1])).join('L') + 'Z"/>';
  /** Ellipse as path data, rotated by deg. */
  function oval(cx, cy, rx, ry, deg) {
    const a = (deg || 0) * Math.PI / 180, dx = rx * Math.cos(a), dy = rx * Math.sin(a);
    const arc = (x, y) => 'A' + rx + ' ' + ry + ' ' + (deg || 0) + ' 1 0 ' + n(x) + ' ' + n(y);
    return 'M' + n(cx - dx) + ' ' + n(cy - dy) + arc(cx + dx, cy + dy) + arc(cx - dx, cy - dy) + 'Z';
  }
  const ring = (outer, inner) => '<path fill-rule="evenodd" d="' + outer + inner + '"/>';
  const at = (x, y, inner, sy) => '<g transform="translate(' + n(x) + ' ' + n(y) + ')' + (sy ? ' scale(1 ' + sy + ')' : '') + '">' + inner + '</g>';

  // ---- note heads (origin: centre) ----
  const heads = {
    filled: () => '<path d="' + oval(0, 0, 6.3, 4.5, -22) + '"/>',
    half: () => ring(oval(0, 0, 6.3, 4.6, -22), oval(0, 0, 5.2, 2.2, -34)),
    whole: () => ring(oval(0, 0, 8.2, 4.9, 0), oval(0, 0, 4.3, 3, 56)),
    x: () => brush([-5, -4], [[-2, -1.4, 2, 1.4, 5, 4]], [1.8, 1.8]) + brush([-5, 4], [[-2, 1.4, 2, -1.4, 5, -4]], [1.8, 1.8]),
  };

  // ---- clefs ----
  const clefs = {
    // origin: x = clef centre, y = the G line
    treble: () => brush([-3, 22], [[-1, 27, 7, 27, 6, 19], [5, 8, 1, -16, -1, -28], [-3, -38, 2, -44, 5, -43], [8, -41, 8, -33, 3, -27],
      [-3, -20, -11, -14, -11, -3], [-11, 6, -5, 11, 2, 11], [8, 11, 11, 7, 11, 3], [11, -3, 6, -7, 1, -6], [-4, -5, -6, -1, -5, 2], [-4, 5, -2, 6, 0, 6]],
      [1.6, 1.9, 1.7, 1.3, 2.8, 1.5, 4, 3.3, 3.8, 2.2, 0.8]) + dot(-2.3, 20.8, 2.9),
    // origin: x = left edge, y = the F line
    bass: () => brush([1.4, 0], [[0, -6, 5, -10, 10, -10], [17, -10, 20, -5, 20, 1], [20, 12, 11, 20, 0, 25]], [1.6, 2.2, 5.2, 0.9]) +
      dot(4, 0, 3.6) + dot(25, -5, 2.1) + dot(25, 5, 2.1),
    // origin: x = left edge, y = the middle-C line
    c: () => {
      const half = brush([7, 1], [[10, -1, 11, -6, 12, -9], [14, -5, 23, -4, 23, -12], [23, -19, 16, -22, 12, -18]], [1, 1.8, 4.6, 1.2]) + dot(13.4, -16.6, 2.4);
      return rect(0, -20, 4, 40) + rect(6, -20, 1.4, 40) + half + at(0, 0, half, -1);
    },
    // origin: x = left edge, y = the single line
    percussion: () => rect(2, -10, 3.5, 20) + rect(9, -10, 3.5, 20),
    eight: (x, y) => at(x, y, ring(oval(0, -2.6, 2.6, 2.6), oval(0, -2.6, 1.2, 1.7)) + ring(oval(0, 2.4, 3, 2.9), oval(0, 2.4, 1.4, 2))),
  };

  // ---- accidentals (origin: centre, on the note's line or space) ----
  const bar = (x0, x1, y) => poly([[x0, y - 0.2], [x1, y - 3], [x1, y + 0.2], [x0, y + 3]]);
  const flat = () => rect(-3.8, -17, 1.3, 23) + brush([-3, -1.5], [[1, -6, 6.5, -5, 5, -0.5], [4, 2, 0, 4, -3.2, 5.8]], [1, 3.2, 1]);
  const accidentals = {
    '-2': () => at(-3.7, 0, flat()) + at(3.7, 0, flat()),
    '-1': flat,
    0: () => rect(-3, -13, 1.3, 18.5) + rect(1.8, -5.5, 1.3, 18.5) + bar(-3, 3.1, -3.4) + bar(-3, 3.1, 4.6),
    1: () => rect(-2.8, -11.5, 1.3, 24.5) + rect(1.6, -13, 1.3, 24.5) + bar(-5, 5, -3.6) + bar(-5, 5, 5.2),
    2: () => brush([-3.5, -3.5], [[-1, -1, 1, 1, 3.5, 3.5]], [1.6, 1.6]) + brush([-3.5, 3.5], [[-1, 1, 1, -1, 3.5, -3.5]], [1.6, 1.6]) +
      [[-4.8, -4.8], [1.8, -4.8], [-4.8, 1.8], [1.8, 1.8]].map((p) => rect(p[0], p[1], 3, 3)).join(''),
  };
  const ACC_WIDTH = { '-2': 15, '-1': 9, 0: 8, 1: 11, 2: 11 };
  const paren = (x, dir) => brush([x + dir * 1.8, -10], [[x - dir * 2, -4, x - dir * 2, 4, x + dir * 1.8, 10]], [0.7, 2.2]);

  // ---- flags (origin: tip of an up stem; sy = -1 mirrors for a down stem) ----
  const flag = () => brush([-0.3, 0.8], [[0.5, 7, 9, 8, 9.5, 15], [10, 18, 9, 21, 7.5, 23]], [2.2, 3.6, 0.7]);

  // ---- rests (origin: x = centre, y = middle line of the staff) ----
  const rests = {
    w: () => rect(-7, -10, 14, 5.2),
    h: () => rect(-7, -5.2, 14, 5.2),
    q: () => brush([-3, -14], [[-1, -11, 2, -8.5, 4, -6], [1, -3, -1.5, -1, -1.5, 1], [-1, 4, 2, 6, 4, 8.5], [-2, 6, -6, 9, -1, 14]], [1.3, 5, 1.6, 5.4, 0.9]),
    e: () => dot(-3, -3.5, 2.8) + brush([-3, -1.8], [[0, 0, 3, -1, 5, -5]], [1.8, 1.2]) + brush([5, -5.5], [[3, 1, 1, 8, -1, 15]], [1.4, 1.6]),
    s: () => dot(-2, -3.5, 2.8) + brush([-2, -1.8], [[1, 0, 4, -1, 6, -5]], [1.8, 1.2]) + dot(-4.5, 6.5, 2.8) + brush([-4.5, 8.2], [[-1.5, 10, 1.5, 9, 3.6, 5]], [1.8, 1.2]) +
      brush([6, -5.5], [[3, 5, 0, 15, -3, 25]], [1.4, 1.6]),
  };

  // ---- time-signature figures (origin: top centre; 20 high) ----
  const DIGITS = {
    0: () => ring(oval(0, 10, 6, 10), oval(0, 10, 2.3, 7.8, 8)),
    1: () => brush([-5, 5], [[-2, 4, 0, 2, 1, 0.5]], [1.4, 2]) + rect(-0.5, 0, 4.6, 19) + rect(-4, 17.8, 11, 2.2),
    2: () => brush([-4.2, 4.5], [[-5, -1, 6, -2, 5, 5], [4, 10, -4, 12, -5, 19]], [2.6, 4.6, 1.4]) + dot(-3.6, 4.8, 2.3) +
      brush([-5, 18.6], [[-2, 14.5, 1, 22, 6, 17]], [1.8, 3.8]),
    3: () => brush([-4.5, 3.5], [[-3, -1, 5, -1, 4, 4.5], [3.5, 8, 0, 9.5, -2, 9.5]], [1.5, 4.2, 1.2]) + dot(-3.8, 3.8, 2.2) +
      brush([-2, 9.5], [[2, 9.5, 5.5, 11, 5, 15], [5, 21, -3, 22, -4.5, 16.5]], [1.2, 4.8, 1.5]) + dot(-3.8, 16.4, 2.2),
    4: () => rect(0.3, 0, 4.4, 20) + brush([2, 0.4], [[0, 5, -3, 10, -6, 14]], [1.4, 1.4]) + rect(-6.5, 12.8, 14, 2.4),
    5: () => rect(-4, 0, 9, 3.4) + rect(-4, 0, 1.6, 10) + brush([-3.4, 9.5], [[0, 6, 6, 8, 5, 14], [5, 21, -3, 22, -4.5, 17]], [1.2, 4.8, 1.5]) + dot(-3.8, 16.6, 2.2),
    6: () => brush([4, 3], [[1, -2, -5, 2, -4.5, 11], [-4.5, 18, -2, 20, 0.5, 19], [4, 19, 5.5, 16, 4.5, 13], [3, 8.5, -2, 9, -4, 12]], [1.8, 4, 1.8, 4.2, 1.4]) + dot(3.3, 3.2, 2),
    7: () => brush([-4.5, 3.5], [[-2, -1, 1, 4.5, 6, 1]], [2.4, 3.8]) + brush([5.5, 2], [[2, 8, -1.5, 12, -1, 20]], [3, 4.8]) + rect(-5.6, 0, 1.6, 6.5),
    8: () => ring(oval(0, 5, 5, 5.1), oval(0, 5, 2.1, 3.9, -30)) + ring(oval(0, 14.6, 6, 5.5), oval(0, 14.6, 2.7, 4.2, 30)),
    9: () => '<g transform="rotate(180 0 10)">' + DIGITS[6]() + '</g>',
    '+': () => rect(-5, 9, 10, 2.4) + rect(-1.2, 5, 2.4, 10.4),
  };
  const digits = (text, cx, y) => {
    const s = String(text), step = 13;
    return s.split('').map((c, i) => at(cx + (i - (s.length - 1) / 2) * step, y, DIGITS[c]())).join('');
  };
  // origin: x = centre, y = middle line
  const common = () => brush([5.5, -5], [[3, -13, -7, -11, -7, 0], [-7, 11, 3, 13, 7, 5]], [1.6, 4.8, 0.9]) + dot(4.6, -5.6, 2.6);
  const cut = () => common() + rect(-0.9, -15, 1.8, 30);

  /** Brace from y = 0 to h, right edge at x = 0. */
  function brace(h) {
    const m = h / 2;
    return brush([0, 0], [[-9, h * 0.08, 1, m * 0.72, -9, m]], [0.8, 3.4]) + brush([-9, m], [[1, m * 1.28, -9, h * 0.92, 0, h]], [3.4, 0.8]);
  }

  // ---- expression signs (origin: centre) ----
  const fermata = () => brush([-9, 0], [[-9, -7, -5, -10, 0, -10], [5, -10, 9, -7, 9, 0]], [0.8, 3, 0.8]) + dot(0, -1.8, 2.1);
  const accent = () => brush([-6, -4], [[-2, -2.6, 2, -1.3, 6, 0]], [1.3, 1.3]) + brush([-6, 4], [[-2, 2.6, 2, 1.3, 6, 0]], [1.3, 1.3]);

  // ---- dynamic letters (origin: left edge, y = middle of the small letters) ----
  const LETTERS = {
    p: { w: 10, draw: () => brush([3.6, -4.4], [[2.6, -1, 1.2, 4, 0, 9]], [2.1, 1.7]) + brush([2.6, -1.6], [[4.4, -5.6, 9, -5.2, 8.4, -0.8], [7.8, 3.6, 3.8, 5.6, 1.8, 3]], [0.7, 2.8, 0.8]) + rect(-1.6, 8.2, 4.4, 1.2) },
    m: { w: 15, draw: () => brush([0.6, -2.4], [[2, -5.2, 4.6, -5.4, 4, -1.6], [3.4, 1, 2.8, 2.6, 2.2, 4.4]], [0.8, 2.3, 1.9]) + brush([4, -1.4], [[5.4, -5.2, 9.2, -5.6, 8.6, -1.6], [8, 1, 7.4, 2.6, 6.8, 4.4]], [0.7, 2.3, 1.9]) + brush([8.6, -1.4], [[10, -5.2, 14, -5.6, 13.2, -1.6], [12, 3.4, 12, 5.6, 14.6, 2.2]], [0.7, 2.5, 0.8]) },
    f: { w: 10, draw: () => brush([0, 9], [[2.4, 10.4, 3.6, 7.4, 4.6, 2], [5.6, -4, 6.6, -10.6, 10, -9]], [1, 2.8, 1]) + dot(0.6, 8.4, 1.6) + dot(9.4, -8.4, 1.4) + rect(1.6, -4, 7.4, 1.6) },
    s: { w: 9, draw: () => brush([7.2, -3], [[5.6, -5.8, 1.2, -4.6, 2.4, -2], [3.4, 0.2, 7, 0, 6.2, 2.6], [5.4, 5.4, 1.4, 5, 0.6, 2.8]], [1.2, 2.2, 2.4, 1.2]) },
    z: { w: 10, draw: () => brush([1.4, -3], [[3.4, -5.8, 5.4, -2.2, 8.4, -4.2]], [1.4, 1.8]) + brush([8.4, -4.2], [[6, -1.6, 3, 1.4, 0.8, 4]], [1.6, 1.6]) + brush([0.8, 4], [[3.4, 1.8, 5.2, 6, 8, 2.8]], [1.8, 1.4]) },
  };
  const dynamicWidth = (text) => text.split('').reduce((a, c) => a + LETTERS[c].w, 0);
  /** "mf" centred on x = 0. */
  const dynamic = (text) => {
    let x = -dynamicWidth(text) / 2;
    return text.split('').map((c) => { const out = at(x, 0, LETTERS[c].draw()); x += LETTERS[c].w; return out; }).join('');
  };
  // ---- a degree sign and a slashed circle after a roman numeral (origin: left edge, baseline) ----
  const quality = (mark) => ring(oval(3.2, -8.6, 3.2, 3.2), oval(3.2, -8.6, 2.1, 2.1)) + (mark === 'ø' ? brush([-0.2, -4.8], [[2, -7, 4.4, -9.8, 6.8, -12.6]], [1.1, 1.1]) : '');

  M.glyphs = { fermata, accent, dynamic, dynamicWidth, quality, brush, dot, rect, poly, oval, at, heads, clefs, accidentals, ACC_WIDTH, paren, flag, rests, digits, common, cut, brace };
})();
