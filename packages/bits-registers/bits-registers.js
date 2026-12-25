/* ==========================================================================
   bits-registers — low-level data representation views, described by JSON.
   --------------------------------------------------------------------------
   Markup: div.widget with class br-bits | br-float | br-arith | br-bytes | br-regs,
           holding a .lbl and a script of type application/json with the spec.
   Nothing here assumes a processor or a language: widths, names, byte order and
   flag conventions come from the spec and the options. All values are BigInt bit
   patterns, so 64-bit (and wider float) work is exact.
   API: Study.bits = { parse, hex, bin, signed, field, format, decode, encode, exact,
                       error, arith, readBytes, parseBytes, simulate, mount }
   ========================================================================== */
(function () {
  'use strict';
  const O = Study.options('bits-registers');
  const t = (key, vals) => String(O[key] === undefined ? '' : O[key]).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const named = (key, name) => { const map = O[key] || {}; return map[name] === undefined ? name : String(map[name]); };
  const h = (...args) => Study.h(...args);

  /** An input problem; key names the option that words it. */
  function fail(key, vals) { const e = new Error(key); e.key = key; e.vals = vals; throw e; }

  // ====================================================================
  // Pure logic (no DOM)
  // ====================================================================
  const one = BigInt(1);
  const zero = BigInt(0);
  const maskOf = (w) => (one << BigInt(w)) - one;
  const bitOf = (v, i) => Number((v >> BigInt(i)) & one);
  const signed = (v, w) => (bitOf(v, w - 1) ? v - (one << BigInt(w)) : v);
  const hex = (v, w) => '0x' + v.toString(16).toUpperCase().padStart(Math.ceil(w / 4), '0');
  const bin = (v, w) => v.toString(2).padStart(w, '0');

  /** Read "42", "-1", "0xFF", "0b1010", "0o17" (spaces and _ ignored), a safe number or a BigInt
      as a w-bit pattern. Negative values wrap to two's complement. */
  function parse(input, w) {
    let v;
    if (typeof input === 'bigint') v = input;
    else if (typeof input === 'number') { if (!Number.isSafeInteger(input)) fail('errNumber'); v = BigInt(input); }
    else {
      const m = /^([+-]?)(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)$/i.exec(String(input).replace(/[\s_]/g, ''));
      if (!m) fail('errNumber');
      v = BigInt(m[2].toLowerCase());
      if (m[1] === '-') v = -v;
    }
    if (v < -(one << BigInt(w - 1)) || v > maskOf(w)) fail('errRange', { width: w });
    return v & maskOf(w);
  }

  /** The bits from..to (inclusive, bit 0 = least significant, either order) of v. */
  function field(v, from, to) {
    const lo = Math.min(from, to), hi = Math.max(from, to);
    return (v >> BigInt(lo)) & maskOf(hi - lo + 1);
  }

  // ---------- floating point ----------
  const FORMATS = { binary16: [5, 10], binary32: [8, 23], binary64: [11, 52], bfloat16: [8, 7] };

  /** "binary32" or {e, f, name?} → {name, e, f, width, bias} */
  function format(spec) {
    const known = typeof spec === 'string' ? FORMATS[spec] : null;
    const e = known ? known[0] : spec && spec.e, f = known ? known[1] : spec && spec.f;
    if (!Number.isInteger(e) || !Number.isInteger(f) || e < 2 || e > 15 || f < 1 || f > 112) fail('errNumber');
    return { name: known ? spec : (spec.name || t('customName')), e, f, width: 1 + e + f, bias: 2 ** (e - 1) - 1 };
  }

  // Exact values are {neg, n, k}, meaning (-1)^neg · n / 10^k.
  const ten = BigInt(10), five = BigInt(5);
  const dyadic = (neg, m, s) => (s >= 0 ? { neg, n: m << BigInt(s), k: 0 } : { neg, n: m * five ** BigInt(-s), k: -s });

  /** Exact decimal text of {neg, n, k}. */
  function exact(d) {
    let s = d.n.toString();
    if (d.k) {
      s = s.padStart(d.k + 1, '0');
      s = (s.slice(0, -d.k) + '.' + s.slice(-d.k)).replace(/\.?0+$/, '');
    }
    return (d.neg ? '-' : '') + s;
  }

  /** num/den (den > 0) in scientific notation with up to `digits` significant digits, rounded. */
  function sci(num, den, digits) {
    if (num === zero) return '0';
    const neg = num < zero;
    let a = neg ? -num : num;
    let exp = a.toString().length - den.toString().length;
    const scaled = (p) => (p >= 0 ? [a * ten ** BigInt(p), den] : [a, den * ten ** BigInt(-p)]);
    let [x, y] = scaled(digits - 1 - exp);
    if (x / y < ten ** BigInt(digits - 1)) { exp -= 1; [x, y] = scaled(digits - 1 - exp); }
    let q = (x * BigInt(2) + y) / (y * BigInt(2));
    if (q >= ten ** BigInt(digits)) { q /= ten; exp += 1; }
    const s = q.toString().replace(/0+$/, '');
    return (neg ? '-' : '') + s[0] + (s.length > 1 ? '.' + s.slice(1) : '') + 'e' + (exp < 0 ? '' : '+') + exp;
  }

  /** Exact text if it is short, else scientific with 17 digits. */
  function brief(d) {
    const s = exact(d);
    return s.length <= 32 ? s : sci(d.neg ? -d.n : d.n, ten ** BigInt(d.k), 17);
  }

  /** Decode a bit pattern: {sign, expField, fraction, cls, power, significand, value ({neg,n,k} or null), spacing}. */
  function decode(bits, fmt) {
    const F = BigInt(fmt.f);
    const sign = bitOf(bits, fmt.width - 1);
    const expField = Number((bits >> F) & maskOf(fmt.e));
    const fraction = bits & maskOf(fmt.f);
    const out = { sign, expField, fraction, value: null, spacing: null, power: null, significand: null };
    if (expField === 2 ** fmt.e - 1) {
      out.cls = fraction === zero ? 'inf' : (bitOf(fraction, fmt.f - 1) ? 'quiet' : 'signalling');
      return out;
    }
    out.cls = expField ? 'normal' : (fraction === zero ? 'zero' : 'subnormal');
    out.power = (expField || 1) - fmt.bias;
    const m = expField ? fraction | (one << F) : fraction;
    out.significand = dyadic(false, m, -fmt.f);
    out.value = dyadic(!!sign, m, out.power - fmt.f);
    out.spacing = dyadic(false, one, out.power - fmt.f);
    return out;
  }

  /** Typed decimal (or "inf", "-inf", "nan") → nearest pattern, ties to even.
      Returns {bits, typed: {neg,n,k} or null, overflow}. */
  function encode(text, fmt) {
    const s = String(text).trim().toLowerCase().replace(/−/g, '-');
    const inf = BigInt(2 ** fmt.e - 1) << BigInt(fmt.f);
    const signBit = (neg) => (neg ? one << BigInt(fmt.width - 1) : zero);
    const special = /^([+-]?)(inf|infinity|∞|nan)$/.exec(s);
    if (special) {
      const nan = special[2] === 'nan' ? one << BigInt(fmt.f - 1) : zero;
      return { bits: signBit(special[1] === '-') | inf | nan, typed: null, overflow: false };
    }
    const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/.exec(s);
    if (!m || !(m[2] || m[3]) || s.length > 2000) fail('errNumber');
    const neg = m[1] === '-';
    const frac = m[3] || '';
    const exp10 = Number(m[4] || 0);
    if (Math.abs(exp10) > 20000) fail('errExponent');
    let n = BigInt(m[2] + frac || '0');
    let k = frac.length - exp10;
    if (k < 0) { n *= ten ** BigInt(-k); k = 0; }
    const typed = { neg, n, k };
    if (n === zero) return { bits: signBit(neg), typed, overflow: false };

    const den = ten ** BigInt(k);
    let e = n.toString(2).length - den.toString(2).length;   // floor(log2(n/den)), or one more
    if (e >= 0 ? n < den << BigInt(e) : n << BigInt(-e) < den) e -= 1;
    let power = Math.max(e, 1 - fmt.bias);
    const scale = power - fmt.f;
    const a = scale < 0 ? n << BigInt(-scale) : n;
    const b = scale > 0 ? den << BigInt(scale) : den;
    let q = a / b;
    const twice = (a % b) * BigInt(2);
    if (twice > b || (twice === b && q & one)) q += one;
    if (q >> BigInt(fmt.f + 1)) { q >>= one; power += 1; }
    if (power > fmt.bias) return { bits: signBit(neg) | inf, typed, overflow: true };
    const expField = q >> BigInt(fmt.f) ? BigInt(power + fmt.bias) : zero;
    return { bits: signBit(neg) | (expField << BigInt(fmt.f)) | (q & maskOf(fmt.f)), typed, overflow: false };
  }

  /** stored − typed, exactly: {diff: {neg,n,k}, relative: "…e…" or ""} */
  function error(stored, typed) {
    const k = Math.max(stored.k, typed.k);
    const lift = (d) => (d.neg ? -d.n : d.n) * ten ** BigInt(k - d.k);
    const diff = lift(stored) - lift(typed);
    const base = lift(typed);
    const abs = (x) => (x < zero ? -x : x);
    return { diff: { neg: diff < zero, n: abs(diff), k }, relative: base === zero ? '' : sci(abs(diff), abs(base), 3) };
  }

  // ---------- integer arithmetic ----------
  const OPS = ['and', 'or', 'xor', 'not', 'shl', 'shr', 'sar', 'add', 'sub'];
  const unary = (op) => op === 'not';
  const shifts = (op) => op === 'shl' || op === 'shr' || op === 'sar';

  /** arith('add', a, b, width, {carryOnSubtract}) with BigInt patterns (b is the count for shifts).
      Returns {result, flags: {carry?, overflow?, zero, negative}, carries: [into bit 0, …, out of top] | null}. */
  function arith(op, a, b, w, opts) {
    const mask = maskOf(w);
    let result, carry, overflow, carries = null;
    if (op === 'and') result = a & b;
    else if (op === 'or') result = a | b;
    else if (op === 'xor') result = a ^ b;
    else if (op === 'not') result = ~a & mask;
    else if (shifts(op)) {
      if (b < zero || b > BigInt(w)) fail('errShift', { width: w });
      const n = Number(b);
      if (op === 'shl') { result = (a << b) & mask; carry = n ? bitOf(a, w - n) : 0; }
      else if (op === 'shr') { result = a >> b; carry = n ? bitOf(a, n - 1) : 0; }
      else { result = (signed(a, w) >> b) & mask; carry = n ? bitOf(a, n - 1) : 0; }
    } else {
      const sub = op === 'sub';
      result = (sub ? a - b : a + b) & mask;
      carries = [0];
      for (let i = 0; i < w; i++) {
        const c = carries[i];
        carries.push(sub ? Number(bitOf(a, i) - bitOf(b, i) - c < 0) : Number(bitOf(a, i) + bitOf(b, i) + c > 1));
      }
      carry = carries[w];
      if (sub && opts && opts.carryOnSubtract === 'carry') carry = 1 - carry;
      const sa = bitOf(a, w - 1), sb = bitOf(b, w - 1), sr = bitOf(result, w - 1);
      overflow = Number((sub ? sa !== sb : sa === sb) && sr !== sa);
    }
    const flags = {};
    if (carry !== undefined) flags.carry = carry;
    if (overflow !== undefined) flags.overflow = overflow;
    flags.zero = Number(result === zero);
    flags.negative = bitOf(result, w - 1);
    return { result, flags, carries };
  }

  // ---------- bytes ----------
  const TYPES = { uint8: [1], int8: [1], uint16: [2], int16: [2], uint32: [4], int32: [4], uint64: [8], int64: [8], float16: [2, 'binary16'], bfloat16: [2, 'bfloat16'], float32: [4, 'binary32'], float64: [8, 'binary64'] };

  /** "de ad be ef", "deadbeef" or a list of byte values → array of numbers 0..255. */
  function parseBytes(data) {
    if (Array.isArray(data)) return data.map((v) => Number(parse(v, 8)));
    const parts = String(data).trim().split(/[\s,]+/).filter(Boolean);
    const out = [];
    parts.forEach((part) => {
      const p = part.replace(/^0x/i, '');
      if (!/^(?:[0-9a-f]{2})+$|^[0-9a-f]$/i.test(p)) fail('errNumber');
      (p.match(/.{1,2}/g)).forEach((x) => out.push(parseInt(x, 16)));
    });
    return out;
  }

  /** Read a type at offset `start`: {bits, width, used: offsets most significant first, value: BigInt or decode()} or null. */
  function readBytes(bytes, start, type, order) {
    const info = TYPES[type];
    if (!info || start < 0 || start + info[0] > bytes.length) return null;
    const used = Array.from({ length: info[0] }, (x, i) => start + i);
    if (order === 'little') used.reverse();
    const bits = used.reduce((v, i) => (v << BigInt(8)) | BigInt(bytes[i]), zero);
    const width = info[0] * 8;
    const value = info[1] ? decode(bits, format(info[1])) : (type[0] === 'u' ? bits : signed(bits, width));
    return { bits, width, used, value };
  }

  // ---------- register machine ----------
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /** Where each register or sub-register name points: {reg, from, width, clears}. */
  function registerNames(registers) {
    const names = Object.create(null);
    registers.forEach((r) => {
      const width = r.width || 32;
      names[r.name] = { reg: r.name, from: 0, width, clears: false };
      (r.views || []).forEach((v) => {
        const from = v.bits ? 0 : Math.min(v.from, v.to);
        names[v.name] = { reg: r.name, from, width: v.bits || Math.abs(v.to - v.from) + 1, clears: !!v.clears };
      });
    });
    return names;
  }

  /** Every state of a stepper spec: [{regs, mem, flags, changed: {regs, mem, flags}}]; [0] is the start.
      mem maps an address (canonical hex text) to {value, width}; changed maps a name to its old value or null. */
  function simulate(spec) {
    const names = registerNames(spec.registers || []);
    const address = (a) => hex(parse(a, 64), 16);   // at least four digits
    const first = { regs: {}, mem: {}, flags: {}, changed: { regs: {}, mem: {}, flags: {} } };
    (spec.registers || []).forEach((r) => { first.regs[r.name] = parse(r.value === undefined ? 0 : r.value, r.width || 32); });
    (spec.memory || []).forEach((c) => { const w = c.width || 8; first.mem[address(c.addr)] = { value: parse(c.value === undefined ? 0 : c.value, w), width: w }; });
    (spec.flags || []).forEach((f) => { first.flags[f.name] = f.value ? 1 : 0; });
    const states = [first];
    (spec.steps || []).forEach((step) => {
      const prev = states[states.length - 1];
      const s = { regs: Object.assign({}, prev.regs), mem: Object.assign({}, prev.mem), flags: Object.assign({}, prev.flags), changed: { regs: {}, mem: {}, flags: {} } };
      Object.keys(step.set || {}).forEach((name) => {
        const at = names[name];
        if (!at) fail('errNumber');
        const v = parse(step.set[name], at.width) << BigInt(at.from);
        s.regs[at.reg] = at.clears ? v : (s.regs[at.reg] & ~(maskOf(at.width) << BigInt(at.from))) | v;
      });
      Object.keys(s.regs).forEach((k) => { if (s.regs[k] !== prev.regs[k]) s.changed.regs[k] = prev.regs[k]; });
      Object.keys(step.mem || {}).forEach((key) => {
        const a = address(key);
        const old = own(prev.mem, a) ? prev.mem[a] : null;
        const width = old ? old.width : spec.cellWidth || 8;
        s.mem[a] = { value: parse(step.mem[key], width), width };
        if (!old || old.value !== s.mem[a].value) s.changed.mem[a] = old ? old.value : null;
      });
      Object.keys(step.flags || {}).forEach((name) => {
        s.flags[name] = step.flags[name] ? 1 : 0;
        if (s.flags[name] !== prev.flags[name]) s.changed.flags[name] = prev.flags[name];
      });
      states.push(s);
    });
    return states;
  }

  // ====================================================================
  // Widgets
  // ====================================================================
  let uid = 0;
  const newId = () => 'br-' + (++uid);
  const narrowQuery = window.matchMedia ? window.matchMedia('(max-width: 560px)') : null;
  const narrow = () => !!(narrowQuery && narrowQuery.matches);
  const redraws = [];
  if (narrowQuery && narrowQuery.addEventListener) narrowQuery.addEventListener('change', () => redraws.forEach((fn) => fn()));
  const perRow = () => Math.max(1, Number(narrow() ? O.narrowBitsPerRow : O.bitsPerRow) || 8);

  const message = (e) => { if (!e.key) throw e; return t(e.key, e.vals); };

  function textField(label, cls) {
    const input = h('input', { type: 'text', class: 'br-input ' + (cls || ''), spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' });
    return { input, el: h('label', { class: 'field br-field' }, h('span', { text: label }), input) };
  }
  function chooser(label, choices, value, onChange) {
    const select = h('select', null, choices.map(([v, text]) => h('option', { value: v, text })));
    select.value = value;
    select.addEventListener('change', () => onChange(select.value));
    return { select, el: h('label', { class: 'field br-field' }, h('span', { text: label }), select) };
  }
  function radios(label, choices, value, onChange) {
    const name = newId();
    const group = h('fieldset', { class: 'br-radios' }, h('legend', { text: label }), choices.map(([v, text]) => {
      const input = h('input', { type: 'radio', name, value: v });
      input.checked = v === value;
      input.addEventListener('change', () => onChange(v));
      return h('label', null, input, h('span', { text }));
    }));
    return { el: group, set(v) { group.querySelectorAll('input').forEach((i) => { i.checked = i.value === v; }); } };
  }
  const button = (text, onClick) => h('button', { type: 'button', class: 'btn', onclick: onClick, text });
  function presetRow(spec, apply) {
    if (!spec.presets || !spec.presets.length) return null;
    const label = t('presetsLabel');
    return h('div', { class: 'br-presets', role: 'group', 'aria-label': label }, h('span', { class: 'br-presets-label', text: label }),
      spec.presets.map((p) => button(p.label, () => apply(p))));
  }
  const liveRegion = () => h('p', { class: 'sr-only', role: 'status' });
  const readout = (rows) => h('dl', { class: 'br-readout' }, rows.filter(Boolean).map(([k, v]) => h('div', null, h('dt', { text: k }), h('dd', null, v))));

  /** Arrow keys move among the buttons of a container that has one tab stop. */
  function roving(container, selector, step) {
    const all = () => [...container.querySelectorAll(selector)];
    container.addEventListener('keydown', (e) => {
      const list = all();
      const i = list.indexOf(e.target);
      if (i < 0) return;
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - step(), ArrowDown: i + step(), Home: 0, End: list.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      if (list[to]) { list.forEach((b) => { b.tabIndex = -1; }); list[to].tabIndex = 0; list[to].focus(); }
    });
  }

  // a width only a little over one row stays on one line, so no row holds a lone bit or two
  const rowBits = (width) => (width <= perRow() + 2 ? width : perRow());

  /** A strip of toggle buttons for a width-bit value, cut into rows, with field names above. */
  function bitStrip(width, fields, onToggle) {
    const el = h('div', { class: 'br-strip', role: 'group', 'aria-label': t('bitsGroupLabel', { width }) });
    const buttons = [];
    function layout() {
      const n = rowBits(width);
      el.textContent = '';
      buttons.length = 0;
      for (let top = width - 1; top >= 0;) {
        const low = Math.floor(top / n) * n;
        const row = h('div', { class: 'br-row' });
        row.style.setProperty('--br-n', n);
        const first = n - (top - low + 1) + 1;           // grid column of the row's top bit
        const column = (bit) => first + (top - bit);
        fields.forEach((f, i) => {
          const hi = Math.min(top, Math.max(f.from, f.to)), lo = Math.max(low, Math.min(f.from, f.to));
          if (hi < lo) return;
          const tag = h('span', { class: 'br-tag br-c' + (i % 4), 'aria-hidden': 'true', title: f.name, text: hi - lo >= 2 ? f.name : String(i + 1) });
          tag.style.gridColumn = column(hi) + ' / ' + (column(lo) + 1);
          row.append(tag);
        });
        for (let bit = top; bit >= low; bit--) {
          const b = h('button', { type: 'button', class: 'br-bit', 'data-bit': bit, tabindex: -1 });
          b.style.gridColumn = column(bit);
          b.addEventListener('click', () => { buttons.forEach((x) => { x.tabIndex = -1; }); b.tabIndex = 0; onToggle(bit); });
          const index = h('span', { class: 'br-index', 'aria-hidden': 'true', text: bit });
          index.style.gridColumn = column(bit);
          buttons.push(b);
          row.append(b, index);
        }
        el.append(row);
        top = low - 1;
      }
      if (buttons[0]) buttons[0].tabIndex = 0;
    }
    roving(el, '.br-bit', () => rowBits(width));
    layout();
    return {
      el,
      layout,
      set(value) {
        buttons.forEach((b) => {
          const bit = +b.dataset.bit, v = bitOf(value, bit);
          b.textContent = v;
          b.setAttribute('aria-pressed', v ? 'true' : 'false');
          b.setAttribute('aria-label', t('bitLabel', { index: bit, value: v }));
          const i = fields.findIndex((f) => bit >= Math.min(f.from, f.to) && bit <= Math.max(f.from, f.to));
          if (i >= 0) b.dataset.field = i % 4;
        });
      },
    };
  }

  const charsOf = (v, w) => Array.from({ length: Math.floor(w / 8) }, (x, i) => Number(field(v, w - 1 - 8 * i, w - 8 - 8 * i)))
    .map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : String(O.nonPrintable))).join('');

  // ---------- bits ----------
  function bitsView(host, spec) {
    const w = spec.width || 8;
    const fields = spec.fields || [];
    let value = parse(spec.value === undefined ? 0 : spec.value, w);
    const strip = bitStrip(w, fields, (bit) => { value ^= one << BigInt(bit); render(null, true); });
    const readers = [
      ['hex', t('hexLabel'), () => hex(value, w), (s) => parse(/^\s*0x/i.test(s) ? s : '0x' + s, w)],
      ['unsigned', t('unsignedLabel'), () => value.toString(), (s) => parse(s, w)],
      ['signed', t('signedLabel'), () => signed(value, w).toString(), (s) => parse(s, w)],
      ['binary', t('binLabel'), () => bin(value, w), (s) => parse('0b' + s.replace(/^\s*0b/i, ''), w)],
    ];
    if (spec.chars && w >= 8) {
      const count = Math.floor(w / 8);
      readers.push(['chars', t('charLabel'), () => charsOf(value, w), (s) => {
        const codes = [...s].map((c) => c.codePointAt(0));
        if (codes.length > count || codes.some((c) => c > 255)) fail('errChars', { count });
        return codes.reduce((v, c) => (v << BigInt(8)) | BigInt(c), zero);
      }]);
    }
    const problem = h('p', { class: 'br-problem', role: 'alert' });
    const status = liveRegion();
    const inputs = readers.map(([key, label, show, read]) => {
      const f = textField(label, 'br-in-' + key);
      if (key === 'binary' && w > 12) f.el.classList.add('br-wide');
      if (w > 32 && key !== 'chars') f.el.classList.add('br-long');   // 16 or more hex digits need the room
      f.input.addEventListener('input', () => {
        try { value = read(f.input.value); problem.textContent = ''; f.input.removeAttribute('aria-invalid'); render(f.input); }
        catch (e) { problem.textContent = message(e); f.input.setAttribute('aria-invalid', 'true'); }
      });
      f.input.addEventListener('change', () => { if (!f.input.hasAttribute('aria-invalid')) { render(null, true); } });
      return { f, show };
    });
    const cells = [];
    const described = fields.some((f) => f.meaning || f.enum);   // no empty column when no field says what it means
    const table = !fields.length ? null : h('table', { class: 't br-fields' },
      h('caption', { class: 'sr-only', text: t('fieldsCaption') }),
      h('thead', null, h('tr', null, ['fieldHead', 'rangeHead', 'valueHead', described && 'meaningHead'].filter(Boolean).map((k) => h('th', { scope: 'col', text: t(k) })))),
      h('tbody', null, fields.map((f, i) => {
        const hi = Math.max(f.from, f.to), lo = Math.min(f.from, f.to);
        const val = h('td', { class: 'br-mono' }), meaning = h('td');
        cells.push({ f, hi, lo, val, meaning });
        return h('tr', null, h('th', { scope: 'row' }, h('span', { class: 'br-num br-c' + (i % 4), text: i + 1 }), f.name),
          h('td', { class: 'br-mono', text: hi === lo ? String(hi) : hi + '–' + lo }), val, described && meaning);
      })));

    function render(typing, announce) {
      strip.set(value);
      inputs.forEach(({ f, show }) => {
        if (f.input !== typing) { f.input.value = show(); f.input.removeAttribute('aria-invalid'); }
      });
      if (!typing) problem.textContent = '';
      cells.forEach(({ f, hi, lo, val, meaning }) => {
        const v = field(value, lo, hi);
        val.textContent = hi - lo >= 4 ? v.toString() + ' (' + hex(v, hi - lo + 1) + ')' : v.toString();
        const map = f.enum || {};
        const key = Object.keys(map).find((k) => parse(k, hi - lo + 1) === v);
        meaning.textContent = key !== undefined ? map[key] : f.meaning || '';
      });
      if (announce) status.textContent = t('statusBits', { hex: hex(value, w), unsigned: value.toString(), signed: signed(value, w).toString() });
    }
    const apply = (p) => { if (p && p.value !== undefined) { value = parse(p.value, w); render(null, true); } };
    host.append(...[presetRow(spec, apply), strip.el, h('div', { class: 'controls br-inputs' }, inputs.map((x) => x.f.el)), problem,
      table && h('div', { class: 'tablewrap', tabindex: 0, role: 'region', 'aria-label': t('fieldsCaption') }, table), status].filter(Boolean));
    render(null);
    return { apply, redraw: () => { strip.layout(); strip.set(value); } };
  }

  // ---------- float ----------
  /** The exponentText option with its {power} set as a superscript. */
  function exponentNodes(d) {
    const parts = t('exponentText', { field: d.expField }).split('{power}');
    return h('span', null, parts.flatMap((part, i) => (i ? [h('sup', { text: String(d.power).replace('-', '−') }), part] : part)));
  }
  const CLASS_KEY = { zero: 'classZero', subnormal: 'classSubnormal', normal: 'classNormal', inf: 'classInf', quiet: 'classQuiet', signalling: 'classSignalling' };

  /** Readable value of a decode() result. */
  const floatText = (d) => (d.value ? (d.value.neg && d.value.n === zero ? '-0' : brief(d.value)) : d.cls === 'inf' ? (d.sign ? '-∞' : '∞') : 'NaN');

  function floatView(host, spec) {
    let fmt = format(spec.format || 'binary32');
    let bits = zero, typed = null, overflow = false, text = null;
    let strip;
    const stripBox = h('div');
    const decimal = textField(t('decimalLabel'), 'br-in-decimal');
    const pattern = textField(t('hexLabel'), 'br-in-hex');
    const problem = h('p', { class: 'br-problem', role: 'alert' });
    const out = h('div');
    const status = liveRegion();

    function setText(s) { const r = encode(s, fmt); bits = r.bits; typed = r.typed; overflow = r.overflow; text = String(s).trim(); }
    function setBits(b) { bits = b; typed = null; overflow = false; text = null; }
    function load(p) {
      if (p.format) { fmt = format(p.format); setBits(zero); build(); }
      if (p.bits !== undefined) setBits(parse(p.bits, fmt.width));
      else if (p.value !== undefined) setText(p.value);
    }
    function build() {
      const fields = [
        { name: t('signField'), from: fmt.width - 1, to: fmt.width - 1 },
        { name: t('exponentField'), from: fmt.width - 2, to: fmt.f },
        { name: t('fractionField'), from: fmt.f - 1, to: 0 },
      ];
      strip = bitStrip(fmt.width, fields, (bit) => { setBits(bits ^ (one << BigInt(bit))); render(null, true); });
      const legend = h('p', { class: 'br-legend' }, fields.map((f, i) => h('span', null, h('span', { class: 'br-num br-c' + i, text: i + 1 }), f.name)));
      stripBox.textContent = '';
      stripBox.append(strip.el, legend);
    }
    function render(typing, announce) {
      strip.set(bits);
      const d = decode(bits, fmt);
      if (decimal.input !== typing) { decimal.input.value = text !== null ? text : floatText(d); decimal.input.removeAttribute('aria-invalid'); }
      if (pattern.input !== typing) { pattern.input.value = hex(bits, fmt.width); pattern.input.removeAttribute('aria-invalid'); }
      problem.textContent = '';
      const exactText = d.value ? (d.value.neg && d.value.n === zero ? '-0' : exact(d.value)) : floatText(d);
      let err = null;
      if (typed) {
        let shown = t('errorOverflow');
        if (!overflow) {
          const e = error(d.value, typed);
          shown = e.diff.n === zero ? t('errorNone') : t('errorText', { error: brief(e.diff), relative: e.relative });
        }
        err = [t('errorLabel'), shown];
      }
      out.textContent = '';
      out.append(readout([
        [t('classLabel'), t(CLASS_KEY[d.cls])],
        [t('exponentLabel'), d.value ? exponentNodes(d) : t('exponentSpecial', { field: d.expField })],
        d.significand && [t('significandLabel'), h('span', { class: 'br-mono', text: brief(d.significand) })],
        [t('exactLabel'), exactText.length > 48 ? h('div', { class: 'br-digits br-mono', tabindex: 0, role: 'region', 'aria-label': t('longExact'), text: exactText }) : h('span', { class: 'br-mono', text: exactText })],
        d.spacing && [t('spacingLabel'), h('span', { class: 'br-mono', text: brief(d.spacing) })],
        typed && [t('typedLabel'), h('span', { class: 'br-mono', text })],
        err,
      ]));
      if (announce) status.textContent = t('statusFloat', { class: t(CLASS_KEY[d.cls]), value: floatText(d) });
    }
    const apply = (p) => { if (!p) return; load(p); if (chooseEl) chooseEl.select.value = fmt.name; render(null, true); };
    const read = (f, fn) => {
      f.input.addEventListener('input', () => {
        try { fn(f.input.value); f.input.removeAttribute('aria-invalid'); render(f.input); }
        catch (e) { problem.textContent = message(e); f.input.setAttribute('aria-invalid', 'true'); }
      });
      f.input.addEventListener('change', () => { if (!f.input.hasAttribute('aria-invalid')) render(null, true); });
    };
    read(decimal, setText);
    read(pattern, (s) => setBits(parse(/^\s*0x/i.test(s) ? s : '0x' + s, fmt.width)));

    build();
    load({ value: spec.value, bits: spec.bits });
    let chooseEl = null;
    const offered = (spec.formats || Object.keys(FORMATS)).map(format);
    if (!offered.some((x) => x.name === fmt.name)) offered.unshift(fmt);
    if (offered.length > 1) {
      chooseEl = chooser(t('formatLabel'), offered.map((x) => [x.name, t('formatOption', { name: x.name, e: x.e, f: x.f })]), fmt.name, (name) => {
        // keep the number, re-rounded to the new format
        const d = decode(bits, fmt);
        const keep = text !== null ? text : d.value ? floatText(d) : d.cls === 'inf' ? (d.sign ? '-inf' : 'inf') : 'nan';
        fmt = offered.find((x) => x.name === name);
        build();
        setText(keep);
        render(null, true);
      });
    }
    if (chooseEl) chooseEl.el.classList.add('br-wide');
    // neighbours: the magnitude of a float is ordered like its pattern without the sign bit
    function neighbour(dir) {
      const top = one << BigInt(fmt.width - 1);
      const inf = BigInt(2 ** fmt.e - 1) << BigInt(fmt.f);
      let neg = !!(bits & top), mag = bits & (top - one);
      if (mag > inf) return;
      if (mag === zero) { neg = dir < 0; mag = one; }
      else mag += BigInt(neg ? -dir : dir);
      if (mag > inf) return;
      setBits((neg ? top : zero) | mag);
      render(null, true);
    }
    host.append(...[presetRow(spec, apply), h('div', { class: 'controls' }, chooseEl && chooseEl.el, decimal.el, pattern.el), problem, stripBox,
      h('div', { class: 'controls' }, button(t('prevValue'), () => neighbour(-1)), button(t('nextValue'), () => neighbour(1))), out, status].filter(Boolean));
    render(null);
    return { apply, redraw: () => { strip.layout(); strip.set(bits); } };
  }

  // ---------- arithmetic ----------
  function arithView(host, spec) {
    const ops = spec.ops || OPS;
    let w = spec.width || 8;
    let op = spec.op || ops[0];
    const widths = [...new Set([w, ...(spec.widths || [])])].sort((x, y) => x - y);
    const text = { a: String(spec.a === undefined ? 0 : spec.a), b: String(spec.b === undefined ? 0 : spec.b), count: String(spec.count === undefined ? 1 : spec.count) };
    let shown = null;   // number of result columns revealed; null = all
    const conv = { carryOnSubtract: spec.carryOnSubtract || O.carryOnSubtract };
    const a = textField(t('aLabel'), 'br-in-a'), b = textField(t('bLabel'), 'br-in-b'), count = textField(t('countLabel'), 'br-in-count');
    const opBox = chooser(t('opLabel'), ops.map((o) => [o, named('opNames', o)]), op, (v) => { op = v; shown = null; render(true); });
    const widthBox = widths.length > 1 ? chooser(t('widthLabel'), widths.map((x) => [String(x), t('widthOption', { width: x })]), String(w), (v) => { w = +v; shown = null; render(true); }) : null;
    const problem = h('p', { class: 'br-problem', role: 'alert' });
    const out = h('div');
    const status = liveRegion();
    const stepText = h('p', { class: 'br-column-note', role: 'status' });
    let now = null;
    const startBtn = button(t('stepColumns'), () => { shown = 1; render(); });
    const nextBtn = button(t('nextColumn'), () => { if (shown !== null && shown < w) { shown += 1; render(); } });
    const allBtn = button(t('allColumns'), () => { shown = null; render(true); });

    function columnNote(i, x, y, r) {
      const vals = { bit: i, a: bitOf(x, i), result: bitOf(r.result, i) };
      if (op === 'add' || op === 'sub') {
        const c = r.carries[i];
        return t(op === 'add' ? 'columnAdd' : 'columnSub', Object.assign(vals, { b: bitOf(y, i), carry: c, total: vals.a + bitOf(y, i) + c, next: r.carries[i + 1] }));
      }
      if (op === 'not') return t('columnNot', vals);
      if (shifts(op)) {
        const source = op === 'shl' ? i - Number(y) : i + Number(y);
        return source >= 0 && source < w ? t('columnShift', Object.assign(vals, { source })) : t('columnFill', vals);
      }
      return t('columnLogic', Object.assign(vals, { b: bitOf(y, i), op: named('opWords', op) }));
    }

    function table(x, y, r) {
      const n = rowBits(w);
      const wrap = h('div', { class: 'br-sums', role: 'group', 'aria-label': t('sumCaption') });
      for (let top = w - 1; top >= 0;) {
        const low = Math.floor(top / n) * n;
        const bitsHere = Array.from({ length: top - low + 1 }, (z, k) => top - k);
        const row = (label, cls, get) => h('tr', { class: cls }, h('th', { scope: 'row', text: label }),
          Array.from({ length: n - bitsHere.length }, () => h('td')),
          bitsHere.map((i) => h('td', { class: shown !== null && i === shown - 1 ? 'br-here' : null, text: get(i) })));
        const visible = (i) => shown === null || i < shown;
        const rows = [row(t('columnHead'), 'br-headrow', (i) => i)];
        if (r.carries) rows.push(row(t(op === 'add' ? 'carryRow' : 'borrowRow'), 'br-carry', (i) => (visible(i) ? r.carries[i] : '')));
        rows.push(row(t('aLabel'), '', (i) => bitOf(x, i)));
        if (!unary(op) && !shifts(op)) rows.push(row(t('bLabel'), '', (i) => bitOf(y, i)));
        rows.push(row(t('resultLabel'), 'br-result', (i) => (visible(i) ? bitOf(r.result, i) : '')));
        wrap.append(h('table', { class: 'br-sum' }, h('caption', { class: 'sr-only', text: t('sumCaption') }), h('tbody', null, rows)));
        top = low - 1;
      }
      return wrap;
    }

    function render(announce) {
      b.el.hidden = unary(op) || shifts(op);
      count.el.hidden = !shifts(op);
      [a, b].forEach((f) => f.el.classList.toggle('br-long', w > 32));
      let x, y, r;
      const bad = [];
      const read = (f, fn) => {
        f.input.removeAttribute('aria-invalid');
        try { return fn(); } catch (e) { f.input.setAttribute('aria-invalid', 'true'); bad.push(f.el.firstChild.textContent + ': ' + message(e)); return zero; }
      };
      x = read(a, () => parse(a.input.value, w));
      if (shifts(op)) y = read(count, () => { const v = parse(count.input.value, 32); if (v > BigInt(w)) fail('errShift', { width: w }); return v; });
      else y = unary(op) ? zero : read(b, () => parse(b.input.value, w));
      problem.textContent = bad.join(' ');
      startBtn.hidden = shown !== null;
      nextBtn.hidden = allBtn.hidden = shown === null;
      nextBtn.disabled = shown !== null && shown >= w;
      out.textContent = '';
      stepText.textContent = '';
      if (bad.length) return;
      r = now = arith(op, x, y, w, conv);
      out.append(table(x, y, r));
      const nums = (v) => [[t('hexLabel'), hex(v, w)], [t('unsignedLabel'), v.toString()], [t('signedLabel'), signed(v, w).toString()]];
      const flags = Object.keys(r.flags).map((k) => t('flagText', { name: t(k + 'Flag'), value: r.flags[k] }));
      if (shown === null || shown >= w) {
        out.append(readout(nums(r.result).map(([k, v]) => [k, h('span', { class: 'br-mono', text: v })])));
        out.append(h('p', { class: 'br-flags' }, h('span', { class: 'br-flags-label', text: t('flagsLabel') }),
          Object.keys(r.flags).map((k, i) => h('span', { class: 'br-flag' + (r.flags[k] ? ' br-set' : ''), text: flags[i] }))));
        if (announce) status.textContent = t('statusArith', { hex: hex(r.result, w), unsigned: r.result.toString(), signed: signed(r.result, w).toString(), flags: flags.join(', ') });
      }
      if (shown !== null) stepText.textContent = columnNote(shown - 1, x, y, now);
    }
    [a, b, count].forEach((f) => {
      f.input.addEventListener('input', () => { shown = null; render(); });
      f.input.addEventListener('change', () => render(true));
    });
    const setInputs = () => { a.input.value = text.a; b.input.value = text.b; count.input.value = text.count; };
    const apply = (p) => {
      if (!p) return;
      ['a', 'b', 'count'].forEach((k) => { if (p[k] !== undefined) text[k] = String(p[k]); else text[k] = { a, b, count }[k].input.value; });
      if (p.op && ops.includes(p.op)) { op = p.op; opBox.select.value = op; }
      if (p.width) { w = p.width; if (widthBox) widthBox.select.value = String(w); }
      shown = null;
      setInputs();
      render(true);
    };
    host.append(...[presetRow(spec, apply), h('div', { class: 'controls' }, opBox.el, widthBox && widthBox.el, a.el, b.el, count.el), problem, out,
      stepText, h('div', { class: 'controls br-stepping' }, startBtn, nextBtn, allBtn), status].filter(Boolean));
    setInputs();
    render();
    return { apply, redraw: () => render() };
  }

  // ---------- bytes ----------
  function bytesView(host, spec) {
    let bytes = parseBytes(spec.data);
    const base = parse(spec.base === undefined ? 0 : spec.base, 64);
    const marks = spec.highlights || [];
    const types = spec.types || Object.keys(TYPES);
    const sel = spec.select || {};
    let start = sel.start || 0;
    let type = sel.type || (types.includes('uint32') ? 'uint32' : types[0]);
    let order = spec.order || O.order;
    const showText = spec.text !== false;
    const rowSize = () => spec.perRow || Math.max(1, Number(narrow() ? O.narrowBytesPerRow : O.bytesPerRow) || 8);
    const addrDigits = () => Math.max(4, (base + BigInt(bytes.length)).toString(16).length);
    const address = (i) => '0x' + (base + BigInt(i)).toString(16).toUpperCase().padStart(addrDigits(), '0');
    const byteHex = (v) => v.toString(16).toUpperCase().padStart(2, '0');

    const grid = h('div', { class: 'br-memory', tabindex: -1, role: 'group', 'aria-label': t('memoryLabel') });
    const out = h('div', { class: 'br-reading' });
    const status = liveRegion();
    roving(grid, '.br-byte', rowSize);

    function draw() {
      const n = rowSize();
      const used = new Set(Array.from({ length: TYPES[type][0] }, (x, i) => start + i).filter((i) => i < bytes.length));
      const rows = [];
      for (let at = 0; at < bytes.length; at += n) {
        const slice = bytes.slice(at, at + n);
        rows.push(h('tr', null, h('th', { scope: 'row', class: 'br-mono', text: address(at) }),
          h('td', null, h('span', { class: 'br-bytes-row' }, slice.map((v, k) => {
            const i = at + k;
            const inside = marks.map((m, j) => (i >= m.from && i <= (m.to === undefined ? m.from : m.to) ? j : -1)).filter((j) => j >= 0);
            const notes = inside.map((j) => ', ' + marks[j].label).join('') + (used.has(i) ? t('byteSelected') : '');
            const btn = h('button', { type: 'button', class: 'br-byte' + (inside.length ? ' br-hl br-c' + (inside[0] % 4) : '') + (used.has(i) ? ' br-sel' : ''), tabindex: i === start ? 0 : -1, 'aria-pressed': used.has(i) ? 'true' : 'false', 'aria-label': t('byteLabel', { address: address(i), hex: byteHex(v), notes }) },
              h('span', { text: byteHex(v) }), h('sup', { 'aria-hidden': 'true', text: inside.length ? inside.map((j) => j + 1).join(',') : ' ' }));
            btn.addEventListener('click', () => { start = i; draw(); const next = grid.querySelectorAll('.br-byte')[i]; if (next) next.focus(); });
            return btn;
          }))),
          showText ? h('td', { class: 'br-mono br-text', text: slice.map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : O.nonPrintable)).join('') }) : null));
      }
      const hadFocus = grid.contains && grid.contains(document.activeElement);
      grid.textContent = '';
      grid.append(h('table', null, h('thead', null, h('tr', null, [t('addressHead'), t('bytesHead'), showText ? t('textHead') : null].filter(Boolean).map((x) => h('th', { scope: 'col', text: x })))), h('tbody', null, rows)));
      // a scrolling box needs its own tab stop only when it actually scrolls
      grid.tabIndex = grid.scrollWidth > grid.clientWidth + 1 ? 0 : -1;
      if (hadFocus) { const cur = grid.querySelectorAll('.br-byte')[start]; if (cur) cur.focus(); }

      const r = readBytes(bytes, start, type, order);
      out.textContent = '';
      let said;
      if (!r) {
        said = t('readingShort', { address: address(start), type: named('typeNames', type) });
        out.append(h('p', { text: said }));
      } else {
        const value = TYPES[type][1] ? floatText(r.value) : r.value.toString();
        said = t('readingResult', { type: named('typeNames', type), value, hex: hex(r.bits, r.width) });
        out.append(h('p', { class: 'br-value br-mono', text: said }),
          h('p', { class: 'br-used', text: t('readingText', { address: address(start), bytes: r.used.map((i) => byteHex(bytes[i])).join(' ') }) }));
      }
      return said;
    }
    const update = () => { status.textContent = draw(); };
    const typeBox = chooser(t('typeLabel'), types.map((x) => [x, named('typeNames', x)]), type, (v) => { type = v; update(); });
    const orderBox = radios(t('orderLabel'), [['little', t('littleLabel')], ['big', t('bigLabel')]], order, (v) => { order = v; update(); });
    grid.addEventListener('click', () => { status.textContent = out.firstChild ? out.firstChild.textContent : ''; });
    const apply = (p) => {
      if (!p) return;
      if (p.data !== undefined) { bytes = parseBytes(p.data); start = 0; }
      const s = p.select || {};
      if (s.start !== undefined) start = s.start;
      if (s.type) { type = s.type; typeBox.select.value = type; }
      if (p.order) { order = p.order; orderBox.set(order); }
      update();
    };
    const legend = marks.length ? h('ul', { class: 'br-marks' }, marks.map((m, j) => h('li', { class: 'br-c' + (j % 4) },
      t('highlightText', { index: j + 1, label: m.label, from: address(m.from), to: address(m.to === undefined ? m.from : m.to) })))) : null;
    host.append(...[presetRow(spec, apply), grid, legend, h('div', { class: 'controls' }, typeBox.el, orderBox.el), out, status].filter(Boolean));
    draw();
    return { apply, redraw: draw };
  }

  // ---------- register stepper ----------
  function regsView(host, spec) {
    const registers = spec.registers;
    const states = simulate(spec);
    const steps = spec.steps || [];
    let at = 0, mode = spec.display || 'hex';
    const show = (v, w) => (mode === 'signed' ? signed(v, w).toString() : mode === 'unsigned' ? v.toString() : hex(v, w));

    let pre = null;
    if (spec.code) {
      pre = h('pre', { class: 'br-code', 'data-lang': spec.lang || 'text', 'data-numbers': 'true', tabindex: 0, 'aria-label': t('listingLabel'), role: 'region' });
      pre.textContent = Array.isArray(spec.code) ? spec.code.join('\n') : spec.code;
    }
    const position = h('span', { class: 'br-position' });
    const note = h('p', { class: 'br-note' });
    const long = registers.some((r) => (r.width || 32) > 32) || (spec.memory || []).some((c) => c.width > 32) || spec.cellWidth > 32;
    const tables = h('div', { class: 'br-tables' + (long ? ' br-long' : '') });
    const status = liveRegion();
    const back = button(t('backLabel'), () => go(at - 1));
    const next = button(t('nextLabel'), () => go(at + 1));
    next.classList.add('primary');
    const reset = button(t('resetLabel'), () => go(0));

    const lineList = (step) => (step && step.line !== undefined ? [].concat(step.line) : []);
    function changedCell(tag, value, was) {
      return h('td', { class: tag ? 'br-changed' : null }, h('span', { class: 'br-mono br-val', text: value }),
        tag ? h('span', { class: 'br-was' }, h('strong', { text: t('changedMark') }), ' ', t('wasText', { value: was })) : null);
    }
    const table = (caption, head, rows) => h('div', { class: 'tablewrap', tabindex: 0, role: 'region', 'aria-label': caption },
      h('table', { class: 't br-state' }, h('caption', { text: caption }),
        h('thead', null, h('tr', null, h('th', { scope: 'col', text: head }), h('th', { scope: 'col', text: t('valueHead') }))), h('tbody', null, rows)));

    function draw() {
      const s = states[at];
      tables.textContent = '';
      tables.append(table(t('registersCaption'), t('registerHead'), registers.map((r) => {
        const w = r.width || 32, v = s.regs[r.name];
        const has = own(s.changed.regs, r.name);
        const cell = changedCell(has, show(v, w), has ? show(s.changed.regs[r.name], w) : '');
        (r.views || []).forEach((view) => {
          const from = view.bits ? 0 : Math.min(view.from, view.to), vw = view.bits || Math.abs(view.to - view.from) + 1;
          cell.append(h('span', { class: 'br-view br-mono', text: view.name + ' ' + show(field(v, from, from + vw - 1), vw) }));
        });
        return h('tr', null, h('th', { scope: 'row', class: 'br-mono', text: r.name }), cell);
      })));
      const addresses = Object.keys(s.mem).sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1));
      if (addresses.length) {
        tables.append(table(t('memoryCaption'), t('addressHead'), addresses.map((a) => {
          const c = s.mem[a], has = own(s.changed.mem, a), was = s.changed.mem[a];
          return h('tr', null, h('th', { scope: 'row', class: 'br-mono', text: a }), changedCell(has, show(c.value, c.width), has ? (was === null ? t('unsetText') : show(was, c.width)) : ''));
        })));
      }
      const flags = Object.keys(s.flags);
      if (flags.length) {
        tables.append(table(t('flagsCaption'), t('flagHead'), flags.map((f) => {
          const has = own(s.changed.flags, f);
          return h('tr', null, h('th', { scope: 'row', class: 'br-mono', text: f }), changedCell(has, String(s.flags[f]), String(s.changed.flags[f])));
        })));
      }
      position.textContent = t('stepText', { n: at, total: steps.length });
      note.textContent = at ? steps[at - 1].note || '' : t('startNote');
      back.disabled = reset.disabled = at === 0;
      next.disabled = at === steps.length;
      if (pre) {
        const current = lineList(steps[at - 1]);
        pre.querySelectorAll('.cb-line').forEach((line) => {
          const on = current.includes(+line.dataset.line);
          line.classList.toggle('cb-on', on);
          if (on) line.setAttribute('aria-current', 'step'); else line.removeAttribute('aria-current');
          if (on && line.scrollIntoView && pre.scrollHeight > pre.clientHeight) pre.scrollTop = line.offsetTop - pre.clientHeight / 2;
        });
      }
    }
    function changes(i) {
      const s = states[i];
      const list = [];
      registers.forEach((r) => { if (own(s.changed.regs, r.name)) list.push(t('changeText', { name: r.name, value: show(s.regs[r.name], r.width || 32) })); });
      Object.keys(s.changed.mem).forEach((a) => list.push(t('changeText', { name: a, value: show(s.mem[a].value, s.mem[a].width) })));
      Object.keys(s.changed.flags).forEach((f) => list.push(t('changeText', { name: f, value: s.flags[f] })));
      return list.length ? list.join('; ') : t('nothingChanged');
    }
    function go(i) {
      const focused = document.activeElement;
      at = Math.max(0, Math.min(steps.length, i));
      draw();
      // a button that has just been disabled would lose the keyboard position
      if (focused && focused.disabled) (next.disabled ? back : next).focus();
      status.textContent = [t('stepText', { n: at, total: steps.length }), note.textContent, at ? changes(at) : ''].join(' ');
    }
    const modeBox = radios(t('displayLabel'), [['hex', t('hexShort')], ['unsigned', t('unsignedLabel')], ['signed', t('signedLabel')]], mode, (v) => { mode = v; draw(); });

    const printed = h('div', { class: 'br-print' });
    function drawPrint() {
      printed.textContent = '';
      printed.append(h('p', { text: t('printSteps') }), h('ol', null, steps.map((step, i) => h('li', { text: [step.note || '', changes(i + 1)].join(' ') }))));
    }
    host.append(...[pre, h('div', { class: 'controls br-stepping' }, back, next, reset, position), note, modeBox.el, tables, printed, status].filter(Boolean));
    if (pre && Study.code) Study.code.render(pre);
    draw();
    drawPrint();
    return { apply: (p) => { if (p && p.step !== undefined) go(p.step); }, redraw: draw };
  }

  // ====================================================================
  const KINDS = { 'br-bits': bitsView, 'br-float': floatView, 'br-arith': arithView, 'br-bytes': bytesView, 'br-regs': regsView };
  const SELECTOR = Object.keys(KINDS).map((c) => '.' + c).join(', ');

  /** Build one widget from `spec`, or from the JSON script inside `host`. Returns {apply(values), redraw()} or null. */
  function mount(host, spec) {
    if (host.dataset.brDone) return host.brView || null;
    const kind = Object.keys(KINDS).find((c) => host.classList.contains(c));
    if (!kind) return null;
    host.dataset.brDone = '1';
    try {
      if (!spec) {
        const script = host.querySelector('script[type="application/json"]');
        spec = JSON.parse(script.textContent);
      }
      const view = KINDS[kind](host, spec);
      host.brView = view;
      redraws.push(view.redraw);
      host.addEventListener('load', (e) => { if (e.target === host) view.apply(e.detail); });
      return view;
    } catch (e) {
      host.append(h('p', { class: 'br-problem', text: t('specError') }));
      if (window.console) window.console.warn('bits-registers:', e);
      return null;
    }
  }

  Study.bits = { parse, hex, bin, signed, field, format, decode, encode, exact, sci, error, arith, parseBytes, readBytes, simulate, mount };
  Study.define('bits-registers', {
    enhance(root) { Study.$$(root, SELECTOR).forEach((el) => mount(el)); },
  });
})();
