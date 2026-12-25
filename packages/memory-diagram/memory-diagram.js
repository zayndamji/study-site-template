/* ==========================================================================
   memory-diagram — memory pictures (stack frames, heap objects, pointer arrows,
   linked nodes), trees (binary or any arity), arrays and grids, drawn as SVG from a JSON
   scene; and a tracer that steps through a list of scenes beside a code listing.
   --------------------------------------------------------------------------
   Markup: <div class="md-figure"> (one scene) or <div class="widget md-trace">
   (steps), each holding <script type="application/json">{spec}</script>.
   Generated elements get classes <classPrefix><role> (default "md-") and
   data-md="<role>", which this package's CSS uses.
   API: Study.memory = { draw(scene) → svg, mount(host), layoutTree(root), resolveTarget(scene, ptr),
                        expandBlocks(blocks, text), prefix }
   ========================================================================== */
(function () {
  'use strict';
  const O = Study.options('memory-diagram');
  const P = O.classPrefix === undefined ? 'md-' : String(O.classPrefix);
  const NS = 'http://www.w3.org/2000/svg';
  const t = (key, vals) => String(O[key] === undefined ? '' : O[key]).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const CH = 9, CH_S = 7.6; // approximate mono character widths at 15px / 13px
  const CELL_H = 30, MIN_CELL = 36, GAP = 10, DOT_W = 14, BRACE_H = 28;
  let uid = 0;

  const role = (name, extra) => ({ class: P + name + (extra ? ' ' + extra : ''), 'data-md': name });
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const text = (parent, x, y, str, attrs) => { const e = el('text', Object.assign({ x, y }, attrs), parent); e.textContent = str; return e; };
  const html = (tag, attrs) => {
    const e = document.createElement(tag);
    for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    return e;
  };
  const str = (v) => (v === undefined || v === null ? '' : String(v));
  const cellW = (s, min) => Math.max(min || MIN_CELL, str(s).length * CH + 16);

  // ---- cells: a value box, maybe a pointer ----------------------------------
  // cell spec: "5" | 5 | {value, ptr, on, dim, name}
  const norm = (c) => (c !== null && typeof c === 'object' ? c : { value: c });
  function cellText(c) {
    if ('ptr' in c && (c.ptr === null || c.ptr === '')) return c.value !== undefined ? str(c.value) : t('nullLabel');
    if (c.ptr) return c.value !== undefined ? str(c.value) : '';
    return str(c.value);
  }
  function cellWidth(c) {
    const s = cellText(c);
    if (c.ptr) return s ? cellW(s) + DOT_W : MIN_CELL; // a value and a pointer: room for the dot beside it
    return cellW(s);
  }

  // ---- pointer targets ------------------------------------------------------
  /**
   * What a "ptr" string names in a scene. Heap objects come first ("id", "id#2", "id.field"), then a
   * stack variable's own id ("x", "x#2"), then "frame.var" ("main.arr#2"; a frame's "id" works too).
   * With several matches the frame listed last (the newest call) wins.
   * → { heap: id } | { frame, v, cell (or null), dangling } | null
   */
  function resolveTarget(scene, to) {
    to = String(to);
    const head = to.split(/[#.]/)[0];
    if ((scene.heap || []).some((o) => String(o.id) === head)) return { heap: head };
    const m = /^(.*?)(?:#(\d+))?$/.exec(to);
    const base = m[1], cell = m[2] === undefined ? null : +m[2];
    const frames = scene.stack || [];
    for (const qualified of [false, true]) {
      for (let i = frames.length - 1; i >= 0; i--) {
        const f = frames[i], vars = f.vars || [];
        for (let j = 0; j < vars.length; j++) {
          const v = vars[j];
          const hit = qualified
            ? [f.id, f.name].some((n) => n !== undefined && n + '.' + v.name === base)
            : v.id !== undefined && String(v.id) === base;
          if (!hit) continue;
          if (cell !== null && !(v.cells && cell < v.cells.length)) return null;
          return { frame: i, v: j, cell, dangling: !!f.done };
        }
      }
    }
    return null;
  }

  /** Allocator-style blocks → proportional cells (header, payload, footer) and one brace per block. */
  function expandBlocks(blocks, text) {
    const cells = [], braces = [];
    (blocks || []).forEach((b, k) => {
      const head = b.header || 0, foot = b.footer || 0, from = cells.length;
      const name = b.label !== undefined ? String(b.label) : 'block' + k;
      const add = (size, value, tone, suffix) => cells.push({ size, value, tone, name: name + suffix, on: b.on, dim: b.dim });
      const meta = (v, fallback) => (v !== undefined ? v : b.value !== undefined ? b.value : fallback);
      if (head) add(head, meta(b.headerText, text.header), 'head', '.header');
      const body = b.size - head - foot;
      if (body > 0) add(body, b.text !== undefined ? b.text : b.free ? text.free : text.payload, b.free ? 'free' : undefined, '');
      if (foot) add(foot, meta(b.footerText, text.footer), 'head', '.footer');
      if (cells.length > from) {
        const label = (b.label !== undefined ? text.block : text.unnamed).replace('{label}', name).replace('{size}', b.size);
        braces.push({ from, to: cells.length - 1, label });
      }
    });
    return { cells, braces };
  }

  /** A heap object with "blocks" written out as cells and braces. */
  function expandObject(o) {
    if (!o.blocks) return o;
    const x = expandBlocks(o.blocks, { header: t('headerText'), payload: t('payloadText'), footer: t('footerText'), free: t('freeText'), block: t('blockLabel'), unnamed: t('unnamedBlockLabel') });
    return Object.assign({}, o, { cells: x.cells, braces: x.braces.concat(o.braces || []) });
  }

  /** Pixels per size unit, so cells with a "size" are drawn in proportion (and their text fits). */
  function sizeUnit(heap) {
    let unit = 0;
    heap.forEach((o) => (o.cells || o.fields || []).map(norm).forEach((c) => {
      if (c.size > 0) unit = Math.max(unit, o.unit || 0, cellWidth(c) / c.size);
    }));
    return unit;
  }

  /** Brace levels: overlapping ranges go on separate lines. */
  function braceLevels(braces) {
    const levels = [];
    return braces.map((b) => {
      let k = 0;
      while (levels[k] && levels[k].some((r) => b.from <= r.to && r.from <= b.to)) k++;
      (levels[k] = levels[k] || []).push(b);
      return k;
    });
  }

  // ---- memory part: stack frames and heap objects ---------------------------
  const varsW = (v) => (v.cells ? v.cells.map(norm).reduce((a, c) => a + cellWidth(c), 0) : cellWidth(norm(v)));

  /** Heap objects in rows, left to right; returns the size used. */
  function heapRows(heap, g, hx0, hy0, reg) {
    let hy = hy0, w = 0;
    const unit = sizeUnit(heap);
    const byRow = new Map();
    heap.forEach((o) => { const r = o.row === undefined ? 0 : o.row; if (!byRow.has(r)) byRow.set(r, []); byRow.get(r).push(o); });
    [...byRow.keys()].sort((a, b) => a - b).forEach((r, ri) => {
      let hx = hx0, rowH = 0;
      if (ri) hy += 22;
      byRow.get(r).forEach((o) => {
        const cells = (o.cells || o.fields || []).map(norm);
        const named = o.fields && cells.some((c) => c.name !== undefined);
        const top = (named ? 18 : 0) + (o.label ? 18 : 0);
        const bottom = o.index ? 16 : 0;
        if (o.x !== undefined) hx = hx0 + o.x;
        const og = el('g', role('obj', [o.on && 'on', o.freed && 'freed', o.dim && 'dim'].filter(Boolean).join(' ')), g);
        let cx = hx;
        const xs = [];
        if (o.label) text(og, hx, hy + 13, str(o.label), role('olabel'));
        cells.forEach((c, j) => {
          const cw = c.size > 0 ? c.size * unit : cellWidth(c);
          xs.push([cx, cx + cw]);
          if (named && c.name !== undefined) text(og, cx + cw / 2, hy + 13 + (o.label ? 18 : 0), str(c.name), Object.assign(role('field'), { 'text-anchor': 'middle' }));
          const box = drawCell(og, cx, hy + top, cw, c, reg, o.index ? j : null, o.id + '#' + j, o.id + '.' + (c.name || j));
          if (named) box.named = true;
          cx += cw;
        });
        if (!cells.length) { el('rect', { x: hx, y: hy + top, width: MIN_CELL, height: CELL_H, 'data-md': 'cell' }, og); cx = hx + MIN_CELL; }
        reg.objects.set(o.id, { x: hx, y: hy + top, w: cx - hx, h: CELL_H, freed: !!o.freed, idx: !!o.index, named });
        const braces = (o.braces || []).filter((b) => xs[b.from] && xs[b.to]);
        const levels = braceLevels(braces);
        let right = cx, under = 0;
        braces.forEach((b, i) => {
          const x1 = xs[b.from][0] + 2, x2 = xs[b.to][1] - 2;
          const y = hy + top + CELL_H + (o.index ? 18 : 4) + levels[i] * BRACE_H;
          el('path', Object.assign(role('brace'), { d: `M${x1},${y} v6 H${x2} v-6 M${(x1 + x2) / 2},${y + 6} v4` }), og);
          const half = str(b.label).length * CH_S / 2, mid = Math.max((x1 + x2) / 2, hx0 + half);
          text(og, mid, y + 23, str(b.label), Object.assign(role('blabel'), { 'text-anchor': 'middle' }));
          right = Math.max(right, mid + half);
          under = Math.max(under, (o.index ? 2 : 4) + (levels[i] + 1) * BRACE_H);
        });
        rowH = Math.max(rowH, top + CELL_H + bottom + under);
        w = Math.max(w, right - hx0);
        hx = cx + (o.gap === undefined ? 48 : o.gap);
      });
      hy += rowH;
    });
    return { w, h: hy - hy0 };
  }

  function frameClass(f) { return role('frame', [f.on && 'on', f.dim && 'dim', f.done && 'done'].filter(Boolean).join(' ')); }

  /** Room a variable's row needs below it: index numbers, or an arrow coming in from underneath. */
  function varExtra(v, i, j, last, reg) {
    const index = v.cells && v.index ? 10 : 0;
    if (reg.below.has(i + '/' + j)) return 16 + index;
    return last ? 0 : index;
  }

  function drawVar(fg, v, x, y, nameRight, reg, at) {
    text(fg, nameRight, y + 20, str(v.name), Object.assign(role('vname'), { 'text-anchor': 'end' }));
    let cx = x;
    (v.cells ? v.cells.map(norm) : [norm(v)]).forEach((c, j) => {
      const cw = cellWidth(c);
      const box = drawCell(fg, cx, y, cw, Object.assign({}, c, { on: c.on || (!v.cells && v.on) }), reg, v.cells && v.index ? j : null);
      reg.stack.set(at + '/' + j, box);
      cx += cw;
    });
  }

  function memoryPart(scene, g, x0, y0, reg) {
    if (scene.layout === 'memory') return columnPart(scene, g, x0, y0, reg);
    const stack = scene.stack || [], heap = scene.heap || [];
    const rows = scene.layout === 'rows';
    let w = 0, h = 0;
    // stack column
    let sx = x0, sy = y0, fw = 0;
    if (stack.length) {
      const nameW = Math.max(0, ...stack.flatMap((f) => (f.vars || []).map((v) => str(v.name).length * CH)));
      const valW = Math.max(MIN_CELL, ...stack.flatMap((f) => (f.vars || []).map(varsW)));
      fw = Math.max(nameW + valW + 32, ...stack.map((f) => str(f.name).length * CH + 24), 120);
      if (scene.regionLabels !== false) { text(g, sx, sy + 13, t('stackLabel'), role('region')); sy += 22; }
      stack.forEach((f, i) => {
        const vars = f.vars || [];
        const extra = vars.map((v, j) => varExtra(v, i, j, j === vars.length - 1, reg));
        const fh = vars.length ? 30 + vars.length * (CELL_H + 8) + 6 + extra.reduce((a, b) => a + b, 0) : 28;
        const fg = el('g', frameClass(f), g);
        el('rect', { x: sx, y: sy, width: fw, height: fh, rx: 4 }, fg);
        if (vars.length) el('line', { x1: sx, y1: sy + 26, x2: sx + fw, y2: sy + 26, 'data-md': 'rule' }, fg);
        text(fg, sx + 10, sy + 18, str(f.name), role('fname'));
        let vy = sy + 32;
        vars.forEach((v, k) => {
          drawVar(fg, v, sx + 20 + nameW, vy, sx + 10 + nameW, reg, i + '/' + k);
          vy += CELL_H + 8 + extra[k];
        });
        sy += fh + GAP;
      });
      w = fw; h = sy - y0;
      reg.stackRight = sx + fw;
    }
    // heap region
    if (heap.length) {
      // arrows back into the stack run down the gap: widen it when there are several
      const hx0 = stack.length && !rows ? x0 + fw + 64 + 10 * Math.max(0, reg.stackArrows - 1) : x0;
      let hy = stack.length && rows ? y0 + h + 16 : y0;
      if (scene.regionLabels !== false) { text(g, hx0, hy + 13, t('heapLabel'), role('region')); hy += 22; }
      const r = heapRows(heap, g, hx0, hy, reg);
      w = Math.max(w, hx0 - x0 + r.w);
      h = Math.max(h, hy + r.h - y0);
    }
    return { w, h };
  }

  /** layout "memory": one memory column, stack frames on top (name and first variable on one row), free
      space with growth arrows, the heap band, then the "base" bands (e.g. ["Text"]); addresses beside it. */
  function columnPart(scene, g, x0, y0, reg) {
    const stack = scene.stack || [], heap = scene.heap || [], base = scene.base || [];
    const labels = scene.regionLabels === true;
    const addr = scene.addresses || {};
    const LW = labels ? Math.max(t('stackLabel').length, t('heapLabel').length) * CH_S + 14 : 0;
    const AW = Math.max(str(addr.top).length, str(addr.bottom).length) * CH_S + (addr.top || addr.bottom ? 10 : 0);
    const fnW = Math.max(0, ...stack.map((f) => str(f.name).length * CH));
    const nameW = Math.max(0, ...stack.flatMap((f) => (f.vars || []).map((v) => str(v.name).length * CH)));
    const valW = Math.max(0, ...stack.flatMap((f) => (f.vars || []).map(varsW)));
    const frameW = 10 + fnW + (nameW ? 8 + nameW : 0) + (valW ? 8 + valW : 0) + 10;
    // measure the heap in a scratch group first
    const scratch = el('g', {});
    const hm = heap.length ? heapRows(heap, scratch, 0, 0, { cells: new Map(), objects: new Map(), arrows: [] }) : { w: 0, h: 0 };
    const colW = Math.max(150, frameW, hm.w + 28, ...base.map((b) => str(b).length * CH + 24));
    const cx = x0 + Math.max(LW, AW);
    let y = y0;
    const col = el('g', {}, g);
    const bg = el('rect', Object.assign(role('column'), { x: cx, y: y0, width: colW }), col);
    // the label steps down when a top address is written in the same margin
    if (labels && stack.length) text(g, cx - 8, y0 + (addr.top !== undefined ? 34 : 20), t('stackLabel'), Object.assign(role('region'), { 'text-anchor': 'end' }));
    stack.forEach((f, i) => {
      const vars = f.vars || [];
      const extra = vars.map((v, j) => varExtra(v, i, j, j === vars.length - 1, reg));
      const fh = Math.max(1, vars.length) * (CELL_H + 6) + 6 + extra.reduce((a, b) => a + b, 0);
      const fg = el('g', frameClass(f), g);
      el('rect', { x: cx, y, width: colW, height: fh }, fg);
      text(fg, cx + 10, y + 6 + 20, str(f.name), role('fname'));
      let vy = y + 6;
      vars.forEach((v, k) => {
        drawVar(fg, v, cx + colW - 10 - varsW(v), vy, cx + colW - 18 - varsW(v), reg, i + '/' + k);
        vy += CELL_H + 6 + extra[k];
      });
      y += fh;
    });
    reg.stackRight = cx + colW;
    const gap = scene.gap === undefined ? 70 : scene.gap;
    if (gap > 0) {
      const ax = cx + colW / 2;
      const len = Math.min(20, (gap - 16) / 2);
      if (len >= 8 && scene.grow !== false && stack.length) el('path', Object.assign(role('grow'), { d: `M${ax},${y + 5} L${ax},${y + 5 + len}`, 'marker-end': 'url(#' + reg.mk + '-grow)' }), g);
      if (len >= 8 && scene.grow !== false && (heap.length || base.length)) el('path', Object.assign(role('grow'), { d: `M${ax},${y + gap - 5} L${ax},${y + gap - 5 - len}`, 'marker-end': 'url(#' + reg.mk + '-grow)' }), g);
      y += gap;
    }
    if (heap.length) {
      if (labels) text(g, cx - 8, y + 20, t('heapLabel'), Object.assign(role('region'), { 'text-anchor': 'end' }));
      el('rect', Object.assign(role('band'), { x: cx, y, width: colW, height: hm.h + 28 }), col);
      heapRows(heap, g, cx + 14, y + 14, reg);
      y += hm.h + 28;
    }
    base.forEach((b) => {
      el('rect', Object.assign(role('band'), { x: cx, y, width: colW, height: 34 }), col);
      text(g, cx + colW / 2, y + 22, str(b), Object.assign(role('bname'), { 'text-anchor': 'middle' }));
      y += 34;
    });
    if (y === y0) y += 40;
    bg.setAttribute('height', y - y0);
    if (addr.top !== undefined) text(g, cx - 6, y0 + 13, str(addr.top), Object.assign(role('idx'), { 'text-anchor': 'end' }));
    if (addr.bottom !== undefined) text(g, cx - 6, y - 3, str(addr.bottom), Object.assign(role('idx'), { 'text-anchor': 'end' }));
    const ptrs = reg.arrows.length;
    if (ptrs) reg.colRight = cx + colW;
    return { w: cx - x0 + colW + (ptrs ? 34 : 0), h: y - y0 };
  }

  function drawCell(g, x, y, w, c, reg, index, key, key2) {
    const cg = el('g', role('cell', [c.on && 'on', c.dim && 'dim', 'ptr' in c && !c.ptr && 'null', c.junk && 'junk'].filter(Boolean).join(' ')), g);
    el('rect', { x, y, width: w, height: CELL_H }, cg);
    if (c.tone) cg.setAttribute('class', cg.getAttribute('class') + ' ' + (c.tone === 'free' ? 'free' : 'head'));
    const s = cellText(c);
    if (s) text(cg, x + (w - (c.ptr ? DOT_W : 0)) / 2, y + 20, s, Object.assign(role('val'), { 'text-anchor': 'middle' }));
    if (index !== null && index !== undefined) text(g, x + w / 2, y + CELL_H + 13, String(index), Object.assign(role('idx'), { 'text-anchor': 'middle' }));
    const box = { x, y, w, h: CELL_H, idx: index !== null && index !== undefined };
    if (key) reg.cells.set(key, box);
    if (key2) reg.cells.set(key2, box);
    if (c.ptr) {
      const px = s ? x + w - 8 : x + w / 2, py = y + CELL_H / 2;
      el('circle', Object.assign(role('dot'), { cx: px, cy: py, r: 3.5 }), cg);
      reg.arrows.push({ x: px, y: py, to: String(c.ptr), on: c.on });
    }
    return box;
  }

  /** Where an arrow enters a box from above or below: left of centre when an index or field name sits there. */
  const entryX = (box) => box.x + (box.idx || box.named ? 7 : Math.min(box.w / 2, 18));

  function drawArrows(g, reg, scene, mk) {
    let nStack = 0;
    reg.arrows.forEach((a) => {
      const target = resolveTarget(scene, a.to);
      const inStack = !!target && target.frame !== undefined;
      const hash = a.to.indexOf('#') >= 0 || a.to.indexOf('.') >= 0;
      let box, obj;
      if (inStack) box = reg.stack.get(target.frame + '/' + target.v + '/' + (target.cell || 0));
      else {
        box = hash ? reg.cells.get(a.to) : reg.objects.get(a.to);
        obj = reg.objects.get(a.to.split(/[#.]/)[0]);
      }
      if (!box) { console.warn('[study] memory-diagram: pointer to unknown target', a.to); return; }
      let x2, y2, d;
      const half = (u) => Math.max(24, Math.abs(u) / 2);
      const curve = (c1x, c1y, c2x, c2y) => {
        reg.maxY = Math.max(reg.maxY, 0.75 * Math.max(c1y, c2y) + 0.25 * y2 + 8);
        return `M${a.x},${a.y} C${c1x},${c1y} ${c2x},${c2y} ${x2},${y2}`;
      };
      // objects lying in the straight path of a left-to-right arrow
      const inTheWay = () => [...reg.objects.entries()].filter(([id, o]) => id !== a.to && o.x > a.x + 2 && o.x + o.w <= box.x
        && Math.min(a.y, y2) <= o.y + o.h + 4 && Math.max(a.y, y2) >= o.y - 4).map((e) => e[1]);
      if (inStack) {
        const right = reg.stackRight;
        const fromRight = a.x > right;
        const last = (scene.stack[target.frame].vars[target.v].cells || [0]).length - 1;
        const m = right + 24 + 10 * (nStack++ % 4);
        reg.maxX = Math.max(reg.maxX, m);
        if ((target.cell || 0) === last) { // into the right edge
          x2 = box.x + box.w; y2 = box.y + box.h / 2;
          d = fromRight ? curve(a.x - 40, a.y, x2 + 40, y2) : curve(m, a.y, m, y2);
        } else { // other cells of an array: along the space under the row, then up into the cell
          const gy = box.y + box.h + (box.idx ? 19 : 12);
          const xm = fromRight ? right + 8 : right - 8;
          x2 = entryX(box); y2 = box.y + box.h;
          const c1 = fromRight ? `${a.x - 40},${a.y} ${xm + 24},${gy}` : `${m + 8},${a.y} ${m + 8},${gy}`;
          d = `M${a.x},${a.y} C${c1} ${xm},${gy} L${x2 + 8},${gy} Q${x2},${gy} ${x2},${y2}`;
          reg.maxY = Math.max(reg.maxY, gy + 8);
        }
      } else if (reg.colRight !== undefined && box.y > a.y + 6) { // memory column: down the right margin, into the right edge
        const m = reg.colRight + 34;
        x2 = box.x + box.w; y2 = box.y + box.h / 2;
        d = curve(m, a.y, m, y2);
      } else if (box.x >= a.x + 14 && !hash) { // to the right: into the left edge
        x2 = box.x; y2 = box.y + box.h / 2;
        const skipped = inTheWay();
        if (skipped.length) { // go under what is in between and come up into the target
          const low = Math.max(a.y, box.y + box.h, ...skipped.map((o) => o.y + o.h)) + (skipped.some((o) => o.idx) ? 46 : 32);
          x2 = entryX(box); y2 = box.y + box.h;
          d = curve(a.x + 40, low, x2 - 10, low);
        } else d = curve(a.x + half(x2 - a.x), a.y, x2 - half(x2 - a.x), y2);
      } else if (box.y > a.y + 6) { // below: into the top
        x2 = entryX(box); y2 = box.y;
        d = curve(a.x + 30, a.y + 10, x2, y2 - half(y2 - a.y));
      } else { // otherwise: into the bottom, routed underneath
        x2 = entryX(box); y2 = box.y + box.h;
        const low = Math.max(a.y, y2) + 34;
        d = curve(a.x + 20, low, x2, low);
      }
      const dangling = inStack ? target.dangling : obj && obj.freed;
      el('path', Object.assign(role('arrow', [a.on && 'on', dangling && 'dangling'].filter(Boolean).join(' ')), {
        d, 'marker-end': `url(#${mk}${a.on ? '-on' : dangling ? '-bad' : ''})`,
      }), g);
    });
  }

  // ---- tree part ------------------------------------------------------------
  // node: {v, l, r} (binary: positions kept even when one child is missing) or {v, c: [...]};
  // optional on, dim, e (label on the edge from the parent), note (text beside the node)
  function layoutTree(root) {
    const nodes = [], edges = [];
    const binary = (function any(n) { return !!n && (('l' in n) || ('r' in n) || (n.c || []).some(any) || any(n.l) || any(n.r)); })(root);
    let slot = 0;
    (function walk(n, depth, parent) {
      if (!n) return null;
      const me = { n, depth, parent };
      nodes.push(me);
      if (parent) edges.push({ from: parent, to: me, label: n.e });
      if (binary) {
        walk(n.l, depth + 1, me);
        me.slot = slot++;
        walk(n.r, depth + 1, me);
      } else {
        const kids = (n.c || []).map((k) => walk(k, depth + 1, me)).filter(Boolean);
        me.slot = kids.length ? (kids[0].slot + kids[kids.length - 1].slot) / 2 : slot++;
      }
      return me;
    })(root, 0, null);
    return { nodes, edges, binary };
  }

  function treePart(scene, g, x0, y0, mk) {
    const L = layoutTree(scene.tree);
    if (!L.nodes.length) return { w: 0, h: 0 };
    const wOf = (n) => Math.max(34, str(n.v).length * CH + 16);
    const noteW = (n) => (n.note !== undefined && str(n.note) !== '' ? str(n.note).length * CH_S + 8 : 0);
    // a slot fits the widest node plus its side note (notes sit to the right)
    const sw = Math.max(...L.nodes.map((m) => wOf(m.n) + noteW(m.n))) + (scene.spacing || 14);
    const vh = scene.levelGap || 64;
    const pos = (m) => ({ x: x0 + m.slot * sw + sw / 2, y: y0 + m.depth * vh + 16 });
    let w = 0, h = 0;
    const eg = el('g', {}, g);
    L.edges.forEach((e) => {
      const a = pos(e.from), b = pos(e.to);
      const dx = b.x - a.x, dy = b.y - a.y; // dy > 0: a child is always a level lower
      const sy = a.y + CELL_H / 2, ey = b.y - CELL_H / 2 - 2;
      el('line', Object.assign(role('tedge', e.to.n.on && e.from.n.on ? 'on' : ''), {
        x1: a.x + dx * ((CELL_H / 2) / dy), y1: sy, x2: b.x - dx * ((CELL_H / 2 + 2) / dy), y2: ey,
        'marker-end': scene.arrows ? `url(#${mk})` : null,
      }), eg);
      if (e.label !== undefined) text(eg, (a.x + b.x) / 2 + (dx < 0 ? -8 : dx > 0 ? 8 : 10), (sy + ey) / 2 + 4, str(e.label), Object.assign(role('elabel'), { 'text-anchor': dx < 0 ? 'end' : 'start' }));
    });
    L.nodes.forEach((m) => {
      const p = pos(m), nw = wOf(m.n);
      const ng = el('g', role('tnode', [m.n.on && 'on', m.n.dim && 'dim', m.n.mark].filter(Boolean).join(' ')), g);
      if (m.n.key !== undefined) { ng.setAttribute('data-key', String(m.n.key)); ng.setAttribute('tabindex', '-1'); }
      el('rect', { x: p.x - nw / 2, y: p.y - CELL_H / 2, width: nw, height: CELL_H, rx: 4 }, ng);
      text(ng, p.x, p.y + 5, str(m.n.v), Object.assign(role('val'), { 'text-anchor': 'middle' }));
      if (m.n.note !== undefined) text(ng, p.x + nw / 2 + 6, p.y + 5, str(m.n.note), role('tnote'));
      w = Math.max(w, p.x + nw / 2 - x0 + (m.n.note !== undefined ? str(m.n.note).length * CH_S + 8 : 0));
      h = Math.max(h, p.y + CELL_H / 2 - y0);
    });
    return { w, h };
  }

  // ---- array part -----------------------------------------------------------
  // array: [cells] or {cells, index (true | number to start from), label}
  function arrayPart(scene, g, x0, y0, reg) {
    const a = Array.isArray(scene.array) ? { cells: scene.array } : scene.array;
    let x = x0;
    if (a.label) { text(g, x0, y0 + 20, str(a.label), role('olabel')); x += str(a.label).length * CH_S + 12; }
    const start = typeof a.index === 'number' ? a.index : 0;
    (a.cells || []).map(norm).forEach((c, j) => {
      const cw = cellWidth(c);
      drawCell(g, x, y0, cw, c, reg, a.index !== undefined && a.index !== false ? start + j : null);
      x += cw;
    });
    return { w: x - x0, h: CELL_H + (a.index !== undefined && a.index !== false ? 16 : 0) };
  }

  // ---- grid part --------------------------------------------------------------
  // grid: [[cell, …], …] or {cells: rows, index: true, label}; cell: "x" or {value, on, dim, kind: wall|path|goal|bad}
  function gridPart(scene, g, x0, y0) {
    const G = Array.isArray(scene.grid) ? { cells: scene.grid } : scene.grid;
    const rows = (G.cells || []).map((r) => r.map(norm));
    const cols = Math.max(0, ...rows.map((r) => r.length));
    const sz = Math.max(CELL_H, ...rows.flat().map((c) => str(c.value).length * CH + 12));
    const ix = G.index ? 22 : 0;
    let y = y0;
    if (G.label) { text(g, x0, y + 13, str(G.label), role('olabel')); y += 20; }
    if (G.index) for (let c = 0; c < cols; c++) text(g, x0 + ix + c * sz + sz / 2, y + 12, String(c), Object.assign(role('idx'), { 'text-anchor': 'middle' }));
    if (G.index) y += 16;
    rows.forEach((r, ri) => {
      if (G.index) text(g, x0 + ix - 6, y + ri * sz + sz / 2 + 4, String(ri), Object.assign(role('idx'), { 'text-anchor': 'end' }));
      r.forEach((c, ci) => {
        const cg = el('g', role('gcell', [c.on && 'on', c.dim && 'dim', c.kind].filter(Boolean).join(' ')), g);
        el('rect', { x: x0 + ix + ci * sz, y: y + ri * sz, width: sz, height: sz }, cg);
        if (str(c.value)) text(cg, x0 + ix + ci * sz + sz / 2, y + ri * sz + sz / 2 + 5, str(c.value), Object.assign(role('val'), { 'text-anchor': 'middle' }));
      });
    });
    return { w: ix + cols * sz, h: y - y0 + rows.length * sz };
  }

  /** One scene → <svg>. */
  function draw(source) {
    const scene = source.heap ? Object.assign({}, source, { heap: source.heap.map(expandObject) }) : source;
    const mk = P + 'arrow-' + (++uid);
    const svg = el('svg', Object.assign(role('svg'), { role: 'img' }));
    el('title', {}, svg).textContent = scene.title || t('diagramLabel');
    const defs = el('defs', {}, svg);
    [['', 'head'], ['-on', 'head on'], ['-bad', 'head bad'], ['-grow', 'head grow']].forEach(([sfx, cls]) => {
      const m = el('marker', { id: mk + sfx, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
      el('path', Object.assign(role('head'), { d: 'M0,0 L10,5 L0,10 z', 'data-md': cls }), m);
    });
    const g = el('g', {}, svg);
    const reg = { cells: new Map(), objects: new Map(), arrows: [], mk, stack: new Map(), below: new Set(), stackArrows: 0, stackRight: 0, maxX: 0, maxY: 0 };
    // stack variables that are pointed at need their room before the frames are laid out
    const cellsOf = (v) => v.cells || [v];
    const allPointers = [].concat(
      ...(scene.stack || []).map((f) => [].concat(...(f.vars || []).map(cellsOf))),
      ...(scene.heap || []).map((o) => o.cells || o.fields || []));
    allPointers.forEach((c) => {
      const r = c && c.ptr ? resolveTarget(scene, c.ptr) : null;
      if (!r || r.frame === undefined) return;
      reg.stackArrows = Math.min(4, reg.stackArrows + 1);
      const cells = scene.stack[r.frame].vars[r.v].cells;
      if (cells && (r.cell || 0) < cells.length - 1) reg.below.add(r.frame + '/' + r.v);
    });
    let y = 4, w = 0;
    if (scene.stack || scene.heap) { const r = memoryPart(scene, g, 4, y, reg); w = Math.max(w, r.w); y += r.h + 18; }
    if (scene.tree) { const r = treePart(scene, g, 4, y, mk); w = Math.max(w, r.w); y += r.h + 18; }
    if (scene.array) { const r = arrayPart(scene, g, 4, y, reg); w = Math.max(w, r.w); y += r.h + 18; }
    if (scene.grid) { const r = gridPart(scene, g, 4, y); w = Math.max(w, r.w); y += r.h + 18; }
    drawArrows(el('g', {}, svg), reg, scene, mk);
    // the arrows may route below or beyond the boxes: measure them when possible
    const W = Math.max(w + 12, reg.maxX + 6);
    let H = Math.max(y, reg.maxY);
    reg.arrows.forEach((a) => { H = Math.max(H, a.y + 44); });
    svg.setAttribute('viewBox', `0 0 ${Math.ceil(W)} ${Math.ceil(H)}`);
    svg.setAttribute('width', Math.ceil(W * (scene.scale || 1)));
    svg.style.maxWidth = '100%';
    svg.style.height = 'auto';
    // proportional blocks become unreadable when squeezed: let them scroll in their box instead
    if ((scene.heap || []).some((o) => (o.cells || []).some((c) => c && c.size > 0))) svg.style.minWidth = Math.round(W * 0.85 * (scene.scale || 1)) + 'px';
    return svg;
  }

  function enhanceLater(node) {
    if (Study.sources && Study.sources.chipify) Study.sources.chipify(node);
    if (Study.enhance) Study.enhance(node);
  }

  const PARTS = ['stack', 'heap', 'tree', 'array', 'grid', 'layout', 'base', 'gap', 'grow', 'regionLabels', 'addresses', 'arrows', 'spacing', 'levelGap', 'scale'];

  /** Turn a .<prefix>figure / .<prefix>trace host into a diagram (or a tracer). */
  function mount(host) {
    if (host.dataset.mdMounted !== undefined) return;
    const js = host.querySelector(':scope > script[type="application/json"]');
    if (!js) return;
    let cfg;
    try { cfg = JSON.parse(js.textContent); } catch (err) { console.error('[study] memory-diagram: bad JSON spec', host, err); return; }
    host.dataset.mdMounted = '';
    const figure = host.classList.contains(P + 'figure');
    host.setAttribute('data-md', figure ? 'figure' : 'trace');
    const ui = html('div', role('ui'));
    host.appendChild(ui);
    if (figure) {
      const dia = html('div', role('dia', 'diagram-wrap'));
      dia.appendChild(draw(cfg));
      ui.appendChild(dia);
      if (cfg.note) { const n = html('p', role('note', 'aside')); n.innerHTML = cfg.note; ui.appendChild(n); enhanceLater(n); }
      return;
    }
    // tracer: each step inherits the scene parts it does not set from the step before
    const steps = [];
    (cfg.steps || []).forEach((s, i) => {
      const prev = steps[i - 1] || PARTS.reduce((o, k) => (k in cfg ? Object.assign(o, { [k]: cfg[k] }) : o), {});
      const scene = {};
      PARTS.forEach((k) => { if (k in s) scene[k] = s[k]; else if (k in prev) scene[k] = prev[k]; });
      steps.push(Object.assign(scene, { line: s.line, note: s.note, out: 'out' in s ? s.out : prev.out }));
    });
    if (!steps.length) return;
    let code = null;
    if (cfg.code !== undefined) {
      code = html('pre', Object.assign(role('code'), { 'data-lang': cfg.lang || 'text' }));
      if (cfg.codeTitle) code.dataset.title = cfg.codeTitle;
      code.textContent = cfg.code;
      ui.appendChild(code);
    }
    const dia = html('div', role('dia', 'diagram-wrap'));
    const out = html('div', role('out'));
    const note = html('p', Object.assign(role('note'), { 'aria-live': 'polite' }));
    const bar = html('div', { class: 'controls' });
    const count = html('span', role('count'));
    [['reset', 'resetLabel', 'btn'], ['back', 'backLabel', 'btn'], ['next', 'nextLabel', 'btn primary']].forEach(([a, key, c]) => {
      const b = html('button', { type: 'button', class: c, 'data-a': a }); b.textContent = t(key); bar.appendChild(b);
    });
    bar.appendChild(count);
    ui.append(bar, note, dia, out);
    let k = 0;
    const codeLines = () => (code ? code.querySelectorAll('.cb-line') : []);
    function render() {
      const s = steps[k];
      dia.textContent = '';
      dia.appendChild(draw(s));
      note.innerHTML = s.note || '';
      enhanceLater(note);
      count.textContent = t('stepLabel', { k: k + 1, n: steps.length });
      out.hidden = s.out === undefined;
      if (s.out !== undefined) {
        out.textContent = '';
        const lab = html('span', role('outlabel')); lab.textContent = t('outputLabel');
        const pre = html('pre', role('outtext')); pre.textContent = s.out === '' ? ' ' : s.out;
        out.append(lab, pre);
      }
      if (code) {
        if (Study.code && !code.dataset.cbDone) Study.code.render(code);
        const marks = new Set([].concat(s.line === undefined ? [] : s.line).map(Number));
        let first = null;
        codeLines().forEach((ln) => {
          const on = marks.has(+ln.dataset.line);
          ln.classList.toggle('cb-on', on);
          ln.classList.toggle(P + 'now', on);
          if (on && !first) first = ln;
        });
        if (first && code.scrollHeight > code.clientHeight + 4) {
          const top = first.offsetTop - code.clientHeight / 3;
          code.scrollTop = Math.max(0, top);
        }
      }
      bar.querySelector('[data-a="back"]').disabled = k === 0;
      bar.querySelector('[data-a="reset"]').disabled = k === 0;
      bar.querySelector('[data-a="next"]').disabled = k === steps.length - 1;
    }
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      const a = b && b.dataset.a;
      if (a === 'reset') k = 0;
      if (a === 'back') k = Math.max(0, k - 1);
      if (a === 'next') k = Math.min(steps.length - 1, k + 1);
      if (a) render();
    });
    render();
  }

  Study.memory = { draw, mount, layoutTree, resolveTarget, expandBlocks, prefix: P };
  Study.define('memory-diagram', {
    enhance(root) { Study.$$(root, '.' + P + 'figure, .' + P + 'trace').forEach(mount); },
  });
})();
