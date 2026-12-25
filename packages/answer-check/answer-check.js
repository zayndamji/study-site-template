/* ==========================================================================
   answer-check: numeric, short-text, select-all, ordering, matching and
   free-writing questions.
   --------------------------------------------------------------------------
   Markup: div.widget.ac[data-id] holding .ac-q[data-type][data-q?] questions (see README.md).
   State is saved per data-id under the store key "ac:<id>", one entry per question key
   (data-q, else the question's position).
   API: Study.answerCheck = { parseNumber, checkNumeric, parseInteger, checkInteger, orderKeys, normalizeText,
                              checkText, checkMulti, checkOrder, checkMatch, countWords, mount, key }
   Events: core 'quiz:answer' once a graded question is settled.
   ========================================================================== */
(function () {
  'use strict';
  const O = Study.options('answer-check');
  const t = (key, vals) => String(O[key] === undefined ? '' : O[key]).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const key = (id) => 'ac:' + id;

  // ================= pure helpers (no DOM) =================

  const SUPER = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
  const unsuper = (s) => s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (run) => '^' + [...run].map((c) => SUPER[c]).join(''));
  const clean = (s) => unsuper(String(s === null || s === undefined ? '' : s))
    .replace(/[\u2212\u2012\u2013\ufe63\uff0d]/g, '-')
    .replace(/[\s\u00a0\u2009\u202f]+/g, ' ')
    .trim();

  /** A digit run with optional grouping and decimals, as regex source. */
  function mantissa(decimal, thousands) {
    const d = decimal === 'comma' ? ',' : '\\.';
    const g = decimal === 'comma' ? '[. ]' : '[, ]';
    // one and the same separator throughout a number (\k<sep>)
    const grouped = thousands ? '[1-9]\\d{0,2}(?<sep>' + g + ')\\d{3}(?:\\k<sep>\\d{3})*(?!\\d)|' : '';
    return '(?<int>' + grouped + '\\d+)(?:' + d + '(?<frac>\\d*))?|' + d + '(?<only>\\d+)';
  }

  /**
   * Read a number at the start of a string.
   * cfg: { decimal: "point"|"comma", thousands: bool }.
   * → { value, percent, step, sig, rest } or null. `rest` is what follows (a unit), trimmed;
   *   `step` is the size of the last digit typed (null for fractions); `percent` is true when a
   *   % sign follows the number (value is NOT divided by 100; the caller decides what % means).
   */
  function parseNumber(input, cfg) {
    cfg = cfg || {};
    const decimal = cfg.decimal === 'comma' ? 'comma' : 'point';
    const thousands = cfg.thousands !== false;
    let s = clean(input);
    let sign = 1;
    let m = /^([+-]) ?/.exec(s);
    if (m) { sign = m[1] === '-' ? -1 : 1; s = s.slice(m[0].length); }
    const num = (mm) => Number((mm.int || '0').replace(/\D/g, '') + '.' + (mm.frac || mm.only || '0'));
    let value, step = null, sig = 0, used;

    // mixed number "1 1/2" and fraction "3/4" (no exponent)
    const part = (decimal === 'comma' ? '\\d+(?:,\\d+)?' : '\\d+(?:\\.\\d+)?');
    const frac = new RegExp('^(?:(\\d+) (?=\\d+ ?/))?(' + part + ') ?/ ?(' + part + ')(?![\\d.,])').exec(s);
    if (frac) {
      const n = (x) => Number(x.replace(',', '.'));
      if (!n(frac[3])) return null;
      value = (frac[1] ? Number(frac[1]) : 0) + n(frac[2]) / n(frac[3]);
      used = frac[0].length;
    } else {
      const power = /^ ?(?:\^|\*\*) ?[({]?([+-]?\d+)[)}]?/; // the exponent of "10^3"
      m = new RegExp('^(?:' + mantissa(decimal, thousands) + ')').exec(s);
      if (!m) return null;
      let exp = 0;
      value = num(m.groups);
      used = m[0].length;
      const tail = s.slice(used);
      const e = /^[eE]([+-]?\d+)/.exec(tail);
      const times = /^ ?[×x*·⋅] ?10(?:\^|\*\*) ?[({]?([+-]?\d+)[)}]?/.exec(tail);
      const bare = m[0] === '10' ? power.exec(tail) : null;
      const digits = (m.groups.int || '').replace(/\D/g, '');
      const decimals = m.groups.frac || m.groups.only || '';
      sig = (digits + decimals).replace(/^0+/, '').length;
      if (e) { exp = +e[1]; used += e[0].length; }
      else if (times) { exp = +times[1]; used += times[0].length; }
      else if (bare) { value = 1; exp = +bare[1]; used += bare[0].length; }
      const zeros = !decimals && /[1-9]/.test(digits) ? digits.length - digits.replace(/0+$/, '').length : 0;
      step = Math.pow(10, exp + zeros - decimals.length);
      if (zeros) sig -= zeros;
      // dividing by a positive power is exact where multiplying by 10^-n is not
      value = exp < 0 ? value / Math.pow(10, -exp) : value * Math.pow(10, exp);
    }
    let rest = s.slice(used);
    if (/^[\d]|^[.,] ?\d/.test(rest)) return null; // "1,5" in point mode, "1.2.3", "12 34"
    if (/^ \d/.test(rest)) return null;
    rest = rest.trim();
    if (!isFinite(value)) return null;
    return { value: sign * value, percent: rest[0] === '%', step, sig, rest };
  }

  // ---------- units ----------
  const PREFIX = { Y: 24, Z: 21, E: 18, P: 15, T: 12, G: 9, M: 6, k: 3, h: 2, da: 1, d: -1, c: -2, m: -3, 'µ': -6, u: -6, n: -9, p: -12, f: -15, a: -18, z: -21, y: -24 };

  /** One spelling for a unit: no spaces around operators, ^n for powers, one micro and one ohm sign. */
  function normUnit(u) {
    return clean(u).replace(/\u03bc/g, 'µ').replace(/\u2126/g, 'Ω').replace(/ ?([/^·]) ?/g, '$1').replace(/[⋅*]/g, '·').replace(/ /g, '·').replace(/·+/g, '·').replace(/\.$/, '');
  }

  // word-like aliases ("ohm", "Meters") ignore case; symbols never do (mW is not MW)
  const sameUnit = (a, b) => a === b || (b.length >= 3 && /^\p{L}+$/u.test(b) && a.toLowerCase() === b.toLowerCase());

  /** The factor that turns a quantity in `given` into the first unit of `units`, or null. */
  function unitFactor(given, units, si) {
    const g = normUnit(given);
    const list = units.map(normUnit);
    if (list.some((u) => sameUnit(g, u))) return 1;
    if (!si) return null;
    for (const p of Object.keys(PREFIX)) {
      if (!g.startsWith(p)) continue;
      const u = list.find((x) => sameUnit(g.slice(p.length), x));
      if (u === undefined) continue;
      const pow = /^[^\d^/·]+\^(-?\d+)/.exec(u); // cm^2 is (0.01 m)^2
      return Math.pow(10, PREFIX[p] * (pow ? +pow[1] : 1));
    }
    return null;
  }

  /** The factor of "k ohm" (a prefix, a space, a listed unit written whole), or null. */
  function splitPrefix(given, units) {
    const m = /^(\S{1,2}) (.+)$/.exec(clean(given));
    if (!m) return null;
    const p = normUnit(m[1]);
    if (!Object.prototype.hasOwnProperty.call(PREFIX, p) || unitFactor(m[2], units, false) === null) return null;
    const u = units.map(normUnit).find((x) => sameUnit(normUnit(m[2]), x));
    const pow = /^[^\d^/·]+\^(-?\d+)/.exec(u);
    return Math.pow(10, PREFIX[p] * (pow ? +pow[1] : 1));
  }

  // ---------- whole numbers in a base ----------
  const PREFIX_BASE = { x: 16, b: 2, o: 8 };
  const DIGITS = { 2: '[01]', 8: '[0-7]', 10: '[0-9]', 16: '[0-9a-f]' };

  /**
   * A whole number typed for a question in `radix` (2, 8, 10, 16 or 'any'): → { value: BigInt, digits }
   * or { error: 'base' | 'unreadable' }. Digits may be grouped with _ ' or spaces; 0x, 0o and 0b are
   * read for the question's own base (any of them, with 'any', where bare digits are decimal).
   */
  function parseInteger(text, radix) {
    const m = /^([+-])? ?(.*)$/.exec(clean(text).replace(/\u2019/g, "'"));
    let body = m[2].toLowerCase();
    const found = /^0([xbo])/.exec(body);
    let base = radix === 'any' ? 10 : +radix;
    if (found) {
      const named = PREFIX_BASE[found[1]];
      if (radix === 'any' || named === base) { base = named; body = body.slice(2); }
      else if (!(base === 16 && found[1] === 'b')) return { error: 'base' }; // "0b…" is also hex digits
    }
    if (!DIGITS[base]) return { error: 'unreadable' };
    const d = DIGITS[base];
    if (!new RegExp('^' + d + '+(?:[_\' ]' + d + '+)*$').test(body)) return { error: 'unreadable' };
    const digits = body.replace(/[_' ]/g, '');
    const value = BigInt({ 2: '0b', 8: '0o', 10: '', 16: '0x' }[base] + digits);
    return { value: m[1] === '-' ? -value : value, digits: digits.length };
  }

  /**
   * spec: { answer, radix, width? } → { code, ok } with code right | wrong | width (right value, wrong
   * number of digits) | base | unreadable | bad-spec.
   */
  function checkInteger(given, spec) {
    const exp = parseInteger(spec.answer, spec.radix);
    if (exp.error) return { code: 'bad-spec', ok: false };
    const got = parseInteger(given, spec.radix);
    if (got.error) return { code: got.error, ok: false };
    const code = got.value !== exp.value ? 'wrong' : spec.width && got.digits !== +spec.width ? 'width' : 'right';
    return { code, ok: code === 'right' };
  }

  /** "0.01" or "1%" → 0.01; null when unreadable or negative. */
  function parseTolerance(s) {
    if (s === null || s === undefined || s === '') return null;
    const p = parseNumber(s, { thousands: false });
    if (!p || p.value < 0 || (p.rest && p.rest !== '%')) return null;
    return p.percent ? p.value / 100 : p.value;
  }

  /** Read a quantity in terms of the question's unit: → { value, raw, unit, step, sig } | { error } */
  function quantity(input, spec) {
    const units = spec.units || [];
    let s = clean(input), lead = '';
    // a unit written first ("$5")
    for (const u of units) if (u && !/\d/.test(u) && s.startsWith(u) && /^ ?[+-]?[.,]?\d/.test(s.slice(u.length))) { lead = u; s = s.slice(u.length).trim(); break; }
    const p = parseNumber(s, spec);
    if (!p) return { error: 'number' };
    let value = p.value, rest = p.rest, factor = 1;
    if (p.percent && !units.map(normUnit).includes('%')) {
      if (units.length) { if (rest === '%') return { value, raw: value, unit: 'wrong', step: p.step, sig: p.sig }; }
      else if (rest === '%') { factor = 0.01; rest = ''; }
    }
    if (lead && rest) return { error: 'number' };
    if (!units.length) {
      if (rest) return { error: /^[.,]/.test(rest) ? 'number' : 'extra' };
      return { value: value * factor, raw: value * factor, unit: 'none', step: p.step === null ? null : p.step * factor, sig: p.sig };
    }
    if (/^[,]/.test(rest)) return { error: 'number' };
    let unit = lead ? 'ok' : 'missing';
    if (rest) {
      let f = unitFactor(rest, units, spec.si);
      // "1.005k ohm": the prefix sits on the number and the unit stands apart
      if (f === null && spec.si && s.charAt(s.length - rest.length - 1) !== ' ') f = splitPrefix(rest, units);
      if (f === null) unit = 'wrong'; else { unit = 'ok'; factor = f; }
    }
    // scale by dividing for negative powers, to stay exact
    const scale = (x) => (factor < 1 ? x / Math.round(1 / factor) : x * factor);
    return { value: scale(value), raw: value, unit, step: p.step === null ? null : scale(p.step), sig: p.sig };
  }

  /**
   * Compare a typed answer with a numeric question.
   * spec: { answer, units: [canonical, …aliases], si, unitRequired, tol, relTol, decimal, thousands }
   *   `answer` and the tolerances are author text written with a decimal point; `answer` may carry a unit.
   * → { code, ok, value, k } with code: right | unit-missing | unit-wrong | sign | power | rounded |
   *   wrong | unreadable | extra | bad-spec. tol and relTol each widen what is accepted.
   */
  function checkNumeric(given, spec) {
    const exp = quantity(spec.answer, Object.assign({}, spec, { decimal: 'point', thousands: true }));
    if (exp.error) return { code: 'bad-spec', ok: false };
    const a = exp.value;
    const got = quantity(given, spec);
    if (got.error) return { code: got.error === 'extra' ? 'extra' : 'unreadable', ok: false };
    const abs = parseTolerance(spec.tol) || 0;
    const rel = parseTolerance(spec.relTol) || 0;
    // the slack absorbs binary floating point (2.68 is within 0.005 of 2.675)
    const within = (x) => Math.abs(x - a) <= Math.max(abs, rel * Math.abs(a)) * (1 + 1e-9) + 1e-12 * Math.abs(a);
    const out = (code, extra) => Object.assign({ code, ok: code === 'right', value: got.value }, extra);
    const required = spec.units && spec.units.length && spec.unitRequired !== false;

    if (got.unit === 'missing') {
      if (within(got.raw)) return out(required ? 'unit-missing' : 'right');
    } else if (got.unit === 'wrong') {
      return out(within(got.raw) ? 'unit-wrong' : 'wrong');
    } else if (within(got.value)) return out('right');

    const g = got.value;
    if (a !== 0 && g !== 0) {
      if (within(-g)) return out('sign');
      const k = Math.round(Math.log10(Math.abs(g / a)));
      if (k !== 0 && Math.abs(k) <= 30 && within(g / Math.pow(10, k))) return out('power', { k });
    }
    if (got.step !== null && got.sig >= 2 && Math.abs(g - a) <= (got.step / 2) * (1 + 1e-9)) return out('rounded');
    return out('wrong');
  }

  // ---------- text ----------
  function normalizeText(s, cfg) {
    cfg = cfg || {};
    let x = String(s === null || s === undefined ? '' : s).normalize('NFC').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');
    if (cfg.ignoreAccents) x = x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
    if (cfg.ignorePunctuation) x = x.replace(/\p{P}/gu, '');
    if (cfg.collapseSpaces !== false) x = x.replace(/\s+/g, ' ');
    if (!cfg.caseSensitive) x = x.toLocaleLowerCase('und');
    return x.trim();
  }

  /** → { ok, match } where match is the accepted answer that was hit. */
  function checkText(given, accepted, cfg) {
    const k = normalizeText(given, cfg);
    const match = k === '' ? undefined : accepted.find((a) => normalizeText(a, cfg) === k);
    return { ok: match !== undefined, match };
  }

  /** Select-all: → { ok, hit, extra, total } */
  function checkMulti(chosen, answer) {
    const want = new Set(answer), got = new Set(chosen);
    let hit = 0, extra = 0;
    got.forEach((v) => (want.has(v) ? hit++ : extra++));
    return { ok: hit === want.size && extra === 0, hit, extra, total: want.size };
  }

  /** Ordering: → { ok, right, total } counting items in their correct place. */
  function checkOrder(order, answer) {
    const right = answer.filter((v, i) => order[i] === v).length;
    return { ok: right === answer.length && order.length === answer.length, right, total: answer.length };
  }

  /** Matching: chosen[i] against answer[i]: → { ok, right, total } */
  function checkMatch(chosen, answer) {
    const right = answer.filter((v, i) => chosen[i] === v).length;
    return { ok: right === answer.length, right, total: answer.length };
  }

  /** Words = white-space separated runs holding at least one letter or digit. */
  const countWords = (s) => String(s || '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

  const splitList = (s) => String(s || '').split('|').map((x) => x.trim()).filter(Boolean);

  // ================= widget =================
  const h = (...a) => Study.h(...a);
  let uid = 0;
  const GRADED = ['numeric', 'text', 'multi', 'order', 'match'];

  const flag = (q, name, dflt) => { const v = q.getAttribute('data-' + name); return v === null ? !!dflt : v !== 'false'; };
  const attr = (q, name, dflt) => { const v = q.getAttribute('data-' + name); return v === null ? dflt : v; };
  const intAttr = (q, name, dflt) => { const n = parseInt(attr(q, name, dflt), 10); return isFinite(n) && n > 0 ? n : 0; };
  const kids = (el, sel) => [...el.children].filter((c) => c.matches(sel));
  const button = (label, cls) => h('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: label });
  const listItems = (q, cls) => { const l = kids(q, '.' + cls)[0]; return l ? [...l.children] : []; };
  /** Move an authored element's content into a new node (keeps listeners other packages added). */
  const adopt = (from, to) => { while (from.firstChild) to.append(from.firstChild); return to; };
  const copyOf = (el) => { const s = h('span'); el.childNodes.forEach((n) => s.append(n.cloneNode(true))); s.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id')); return s; };
  /** An element's text for places that hold only text. A typeset formula is read from its alttext
      (else without its TeX annotation), not from textContent, which repeats the source. */
  function label(el) {
    let from = el;
    if (el.querySelector && el.querySelector('math')) {
      from = el.cloneNode(true);
      from.querySelectorAll('math').forEach((m) => {
        const alt = m.getAttribute('alttext');
        m.querySelectorAll('annotation').forEach((a) => a.remove());
        m.replaceWith(alt === null ? m.textContent : alt);
      });
    }
    return from.textContent.replace(/\s+/g, ' ').trim();
  }
  const hasMath = (el) => !!(el.querySelector && el.querySelector('math'));
  /** What makes two items of an ordering question the same one: data-same, else the same text.
      Items that show something else (a picture, a drawing) are told apart unless data-same says so. */
  function sameAs(li, i) {
    const same = li.getAttribute('data-same');
    if (same !== null) return 's:' + same;
    const text = label(li);
    return text && !li.querySelector('img, svg, canvas, audio, video, figure, iframe') ? 't:' + text : 'i:' + i;
  }
  /**
   * Keys for the items of an ordering question, in listed order, and for its answer:
   * items [{ v, same }], answer [v] → { keys, answer } (repeated v get the keys v, v#2, …).
   */
  function orderKeys(items, answer) {
    const seen = {};
    const keys = items.map((it) => { seen[it.v] = (seen[it.v] || 0) + 1; return seen[it.v] > 1 ? it.v + '#' + seen[it.v] : it.v; });
    const used = new Set();
    return {
      keys,
      answer: answer.map((v) => {
        const i = items.findIndex((it, j) => it.v === v && !used.has(j));
        if (i < 0) return v;
        used.add(i);
        return keys[i];
      }),
    };
  }

  // Each type builds its controls and returns:
  //   empty(), value(), set(value|null), lock(on), check(value) -> {ok, code, message}, answer() -> Node, mark(settled)
  const TYPES = {
    numeric(q) { return field(q, true); },
    text(q) { return field(q, false); },

    multi(q) {
      const answer = splitList(attr(q, 'answer', ''));
      const box = h('fieldset', { class: 'ac-multi' }, h('legend', { class: 'ac-sr', text: t('multiLegend') }));
      const rows = listItems(q, 'ac-opts').map((li, i) => {
        const v = li.getAttribute('data-v') || String(i);
        const input = h('input', { type: 'checkbox', value: v });
        const text = adopt(li, h('span', { class: 'ac-text' }));
        const tag = h('span', { class: 'ac-tag' });
        if (hasMath(text)) input.setAttribute('aria-label', label(text)); // a formula alone gives the box no name
        box.append(h('label', { class: 'ac-opt' }, input, h('span', null, text, tag)));
        return { v, input, text, tag };
      });
      const value = () => rows.filter((r) => r.input.checked).map((r) => r.v);
      return {
        node: box, value, focus: () => rows[0] && rows[0].input.focus(),
        empty: () => (value().length ? '' : t('emptyMulti')),
        set: (v) => rows.forEach((r) => { r.input.checked = Array.isArray(v) && v.includes(r.v); }),
        lock: (on) => rows.forEach((r) => { r.input.disabled = on; }),
        check(v) { const res = checkMulti(v, answer); return { ok: res.ok, message: res.ok ? '' : t('partialMulti', res) }; },
        mark(done) {
          rows.forEach((r) => {
            const good = answer.includes(r.v), bad = !good && r.input.checked;
            r.tag.textContent = done ? (good ? t('correctMark') : bad ? t('incorrectMark') : '') : '';
            r.tag.className = 'ac-tag' + (done && good ? ' ok' : done && bad ? ' no' : '');
          });
        },
        answer: () => h('ul', null, rows.filter((r) => answer.includes(r.v)).map((r) => h('li', null, copyOf(r.text)))),
      };
    },

    order(q, ctx) {
      const listed = listItems(q, 'ac-items');
      const info = listed.map((li, i) => ({ v: li.getAttribute('data-v') || String(i), same: sameAs(li, i) }));
      const keyed = orderKeys(info, splitList(attr(q, 'answer', '')));
      const answer = keyed.answer;
      const classOf = new Map(keyed.keys.map((k, i) => [k, info[i].same]));
      const classes = (keys) => keys.map((k) => classOf.get(k));
      const list = h('ol', { class: 'ac-order', 'aria-label': t('orderName') });
      const say = h('span', { class: 'ac-sr', 'aria-live': 'polite' });
      const items = listed.map((li, i) => {
        const v = keyed.keys[i];
        const text = adopt(li, h('span', { class: 'ac-text' }));
        const name = label(text);
        const up = button(t('upSymbol'), 'ac-move'), down = button(t('downSymbol'), 'ac-move');
        up.setAttribute('aria-label', t('moveUp', { item: name }));
        down.setAttribute('aria-label', t('moveDown', { item: name }));
        const it = { v, text, name, up, down, li: h('li', null, text, h('span', { class: 'ac-moves' }, up, down)) };
        up.addEventListener('click', () => move(it, -1));
        down.addEventListener('click', () => move(it, 1));
        return it;
      });
      let order = items.slice(), locked = false;
      function draw() {
        list.replaceChildren(...order.map((it) => it.li));
        order.forEach((it, i) => { it.up.disabled = locked || i === 0; it.down.disabled = locked || i === order.length - 1; });
      }
      function move(it, d) {
        const i = order.indexOf(it), j = i + d;
        if (locked || j < 0 || j >= order.length) return;
        order.splice(i, 1); order.splice(j, 0, it);
        draw();
        const b = d < 0 ? it.up : it.down;
        (b.disabled ? (d < 0 ? it.down : it.up) : b).focus(); // keep the keyboard on the moved item
        say.textContent = t('moved', { item: it.name, pos: j + 1, total: order.length });
        ctx.changed();
      }
      draw();
      return {
        node: h('div', null, list, say), focus: () => order[0] && order[0].down.focus(),
        value: () => order.map((it) => it.v),
        empty: () => '',
        set(v) {
          const found = Array.isArray(v) && v.length === items.length && v.map((x) => items.find((it) => it.v === x));
          order = found && new Set(found).size === items.length && found.every(Boolean) ? found : items.slice();
          draw();
        },
        lock(on) { locked = on; draw(); },
        check(v) { const res = checkOrder(classes(v), classes(answer)); return { ok: res.ok, message: res.ok ? '' : t('partialOrder', res) }; },
        mark() {},
        answer: () => h('ol', null, answer.map((v) => items.find((it) => it.v === v)).filter(Boolean).map((it) => h('li', null, copyOf(it.text)))),
      };
    },

    match(q) {
      const choices = listItems(q, 'ac-choices').map((li, i) => ({ v: li.getAttribute('data-v') || String(i), name: label(li), li }));
      const box = h('div', { class: 'ac-match' });
      const rows = listItems(q, 'ac-pairs').map((li) => {
        const want = li.getAttribute('data-answer') || '';
        const id = 'ac-m' + ++uid;
        const text = adopt(li, h('span', { class: 'ac-text', id }));
        // a formula is not a dependable name: give such a list its plain reading instead
        const named = hasMath(text) ? { 'aria-label': label(text) } : { 'aria-labelledby': id };
        const select = h('select', named, h('option', { value: '', text: t('choose') }), choices.map((c) => h('option', { value: c.v, text: c.name })));
        box.append(h('div', { class: 'ac-pair' }, text, select));
        return { want, text, select };
      });
      const value = () => rows.map((r) => r.select.value);
      return {
        node: box, value, focus: () => rows[0] && rows[0].select.focus(),
        empty: () => (value().every(Boolean) ? '' : t('emptyMatch')),
        set: (v) => rows.forEach((r, i) => { r.select.value = (Array.isArray(v) && v[i]) || ''; if (r.select.selectedIndex < 0) r.select.value = ''; }),
        lock: (on) => rows.forEach((r) => { r.select.disabled = on; }),
        check(v) { const res = checkMatch(v, rows.map((r) => r.want)); return { ok: res.ok, message: res.ok ? '' : t('partialMatch', res) }; },
        mark() {},
        answer: () => h('ul', null, rows.map((r) => {
          const c = choices.find((x) => x.v === r.want);
          return h('li', null, copyOf(r.text), ' ' + t('matchArrow') + ' ', c ? h('strong', null, copyOf(c.li)) : h('strong', { text: r.want }));
        })),
      };
    },
  };

  /** The one-line field shared by numeric and short-text questions. */
  function field(q, numeric) {
    const input = h('input', { type: 'text', class: 'ac-input', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off' });
    const node = h('label', { class: 'field ac-field' }, h('span', { text: t('answerLabel') }), input);
    const units = splitList(attr(q, 'unit', ''));
    const own = q.querySelector(':scope > script.ac-accept');
    const accepted = own ? own.textContent.split('\n').map((l) => l.trim()).filter(Boolean) : splitList(attr(q, 'answer', ''));
    const spec = numeric && {
      answer: attr(q, 'answer', ''), units, si: flag(q, 'si', O.siPrefixes), unitRequired: flag(q, 'unit-required', O.unitRequired !== false),
      tol: attr(q, 'tol', null), relTol: attr(q, 'rel-tol', q.getAttribute('data-tol') === null && O.relTolerance ? String(O.relTolerance) : null),
      decimal: attr(q, 'decimal', O.decimal), thousands: flag(q, 'thousands', O.thousands !== false),
    };
    const radix = numeric ? q.getAttribute('data-radix') : null;
    const cfg = !numeric && {
      caseSensitive: flag(q, 'case-sensitive', O.caseSensitive), collapseSpaces: flag(q, 'collapse-spaces', O.collapseSpaces !== false),
      ignorePunctuation: flag(q, 'ignore-punctuation', O.ignorePunctuation), ignoreAccents: flag(q, 'ignore-accents', O.ignoreAccents),
    };
    if (numeric && !units.length) input.setAttribute('inputmode', 'text'); // fractions and exponents need the full keyboard
    const CODES = { 'unit-missing': 'unitMissing', 'unit-wrong': 'unitWrong', sign: 'signSlip', power: 'powerSlip', rounded: 'rounded', wrong: 'wrong' };
    const shown = () => {
      if (!numeric) return accepted[0] || '';
      if (radix !== null) return spec.answer.trim();
      let a = spec.answer.trim();
      if (spec.decimal === 'comma') a = a.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.'));
      // the unit, unless data-answer already wrote one
      const p = parseNumber(spec.answer, {});
      return units.length && !(p && p.rest) && units[0] !== a[0] ? a + (units[0] === '%' ? '' : ' ') + units[0] : a;
    };
    return {
      node, input, focus: () => input.focus(),
      value: () => input.value,
      empty: () => (input.value.trim() ? '' : t('empty')),
      set: (v) => { input.value = typeof v === 'string' ? v : ''; },
      lock: (on) => { input.readOnly = on; },
      check(v) {
        if (!numeric) { const res = checkText(v, accepted, cfg); return { ok: res.ok, match: res.match, message: res.ok ? '' : t('wrong') }; }
        if (radix !== null) {
          const width = attr(q, 'width', '');
          const got = checkInteger(v, { answer: spec.answer, radix, width });
          const say = (key) => t(key, { base: radix, n: width });
          if (got.code === 'unreadable') return { unread: true, message: say(radix === 'any' ? 'badIntegerAny' : 'badInteger') };
          if (got.code === 'base') return { unread: true, message: say('wrongBase') };
          return { ok: got.ok, code: got.code, message: got.ok ? '' : say(got.code === 'width' ? 'widthWrong' : 'wrong') };
        }
        const res = checkNumeric(v, spec);
        if (res.code === 'unreadable') return { unread: true, message: t(spec.decimal === 'comma' ? 'badNumberComma' : 'badNumberPoint') };
        if (res.code === 'extra') return { unread: true, message: t('noUnitExpected') };
        const msg = res.ok ? '' : t(CODES[res.code] || 'wrong', { k: res.k > 0 ? '+' + res.k : res.k });
        return { ok: res.ok, code: res.code, message: msg };
      },
      mark() {},
      answer() {
        const more = numeric ? [] : accepted.slice(1);
        return h('div', null, h('p', null, h('strong', { class: 'ac-given', text: shown() })),
          more.length ? h('p', { class: 'ac-note', text: t('alsoAccepted', { list: more.join(', ') }) }) : null);
      },
    };
  }

  function fillTemplate(box, tpl) {
    box.innerHTML = tpl.innerHTML;
    Study.enhance(box);
  }

  /** A graded question. */
  function graded(q, type, ctx) {
    const st = () => ctx.state();
    const attempts = intAttr(q, 'attempts', O.attempts);
    const explain = kids(q, 'template.ac-explain')[0];
    const hints = kids(q, 'template.ac-hint');
    const c = TYPES[type](q, { changed });
    const bCheck = button(t('checkLabel'), 'primary'), bReveal = button(t('revealLabel')), bReset = button(t('resetLabel'));
    const bHint = button(t('hintLabel'));
    const tries = h('span', { class: 'ac-status' });
    const hintBox = h('div', { class: 'ac-hints', 'aria-live': 'polite' });
    const verdict = h('p', { class: 'ac-verdict' });
    const answerBox = h('div', { class: 'ac-answer' });
    const exBox = h('div', { class: 'ac-explain-out' });
    const result = h('div', { class: 'ac-result', 'aria-live': 'polite' }, verdict, answerBox, exBox);
    q.append(c.node, h('div', { class: 'controls ac-controls' }, bCheck, hints.length ? bHint : null, bReveal, bReset, tries), hintBox, result);
    const done = () => !!st().status;
    let hintsShown = 0;

    function say(text, cls) { verdict.textContent = text; verdict.className = 'ac-verdict ' + cls; }

    function renderHints() {
      const n = Math.min(st().hints || 0, hints.length);
      if (n < hintsShown) { hintBox.replaceChildren(); hintsShown = 0; }
      while (hintsShown < n) {
        const body = h('div');
        hintBox.append(h('div', { class: 'ac-hint-out' }, h('strong', { text: t('hintPrefix', { n: hintsShown + 1 }) }), body));
        fillTemplate(body, hints[hintsShown]);
        hintsShown++;
      }
      bHint.hidden = n >= hints.length || done();
      bHint.textContent = n ? t('moreHintLabel', { n: hints.length - n }) : t('hintLabel');
    }

    function changed() {
      const s = st();
      s.v = c.value();
      bReset.hidden = false;
      ctx.save();
    }

    function render() {
      const s = st();
      c.set(s.v === undefined ? null : s.v);
      const d = done();
      c.lock(d);
      c.mark(d);
      bCheck.hidden = d; bReveal.hidden = d;
      bReset.hidden = !(d || s.tries || s.hints || s.v !== undefined);
      tries.textContent = d ? '' : attempts
        ? t('triesLeft', { left: Math.max(0, attempts - (s.tries || 0)), max: attempts, used: s.tries || 0 })
        : s.tries ? t('attemptsMade', { used: s.tries }) : '';
      renderHints();
      answerBox.replaceChildren(); exBox.replaceChildren();
      answerBox.hidden = exBox.hidden = true;
      if (!d && s.checked === undefined) { say('', ''); result.hidden = true; return; }
      result.hidden = false;
      if (s.status === 'right') say(t('right'), 'ok');
      else if (s.status === 'revealed') say(t('revealed'), 'shown');
      else {
        const res = c.check(s.checked);
        say(s.status === 'out' ? (res.message && res.message !== t('wrong') ? res.message + ' ' : '') + t('outOfTries') : res.message || t('wrong'), 'no');
      }
      if (s.status === 'out' || s.status === 'revealed') {
        answerBox.append(h('div', { class: 'ac-head', text: t('answerHeading') }), c.answer());
        answerBox.hidden = false;
      }
      if (d && explain) { exBox.hidden = false; fillTemplate(exBox, explain); }
    }

    function settle(how) {
      st().status = how;
      ctx.save(); render(); ctx.score();
      ctx.report(how === 'right');
      bReset.focus();
    }

    function check() {
      if (done()) return;
      const complaint = c.empty();
      const v = c.value();
      const res = complaint ? { unread: true, message: complaint } : c.check(v);
      if (res.unread) { result.hidden = false; say(res.message, 'no'); answerBox.hidden = exBox.hidden = true; return; }
      const s = st();
      s.v = v; s.checked = v; s.tries = (s.tries || 0) + 1;
      if (res.ok) return settle('right');
      if (attempts && s.tries >= attempts) return settle('out');
      ctx.save(); render();
    }

    if (c.input) {
      c.input.addEventListener('input', changed);
      c.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
    } else c.node.addEventListener('change', changed);
    bCheck.addEventListener('click', check);
    bReveal.addEventListener('click', () => { if (done()) return; st().v = c.value(); settle('revealed'); });
    bHint.addEventListener('click', () => { st().hints = (st().hints || 0) + 1; ctx.save(); renderHints(); bReset.hidden = false; if (bHint.hidden) bReset.focus(); });
    bReset.addEventListener('click', () => { ctx.clear(); render(); ctx.score(); c.focus(); });
    render();
  }

  // ---------- free writing: saved as typed, never graded ----------
  function copyText(text, area) {
    const fallback = () => {
      area.focus(); area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      return ok ? Promise.resolve() : Promise.reject(new Error('copy'));
    };
    return navigator.clipboard ? navigator.clipboard.writeText(text).catch(fallback) : fallback();
  }

  function written(q, ctx) {
    const goal = intAttr(q, 'words', 0);
    const models = kids(q, 'template.ac-model');
    const hints = kids(q, 'template.ac-hint');
    const area = h('textarea', { class: 'ac-area', rows: intAttr(q, 'rows', O.rows) || 6 });
    const count = h('span', { class: 'ac-status' });
    const note = h('span', { class: 'ac-msg', 'aria-live': 'polite' });
    const print = h('div', { class: 'ac-print' });
    const bHint = button(t('hintLabel')), bModel = button(t('modelShowLabel'), 'primary');
    const bCopy = button(t('copyLabel')), bDown = button(t('downloadLabel')), bReset = button(t('resetLabel'));
    bModel.setAttribute('aria-expanded', 'false');
    const hintBox = h('div', { class: 'ac-hints', 'aria-live': 'polite' });
    const model = h('div', { class: 'ac-model-out' });
    const ratings = Array.isArray(O.ratings) ? O.ratings : [];
    const group = 'ac-r' + ++uid;
    const radios = ratings.map((r, i) => h('input', { type: 'radio', name: group, value: String(i) }));
    const rating = h('fieldset', { class: 'ac-rating' }, h('legend', { text: t('ratingLabel') }), radios.map((r, i) => h('label', null, r, ' ' + ratings[i])));
    q.append(h('label', { class: 'field ac-field' }, h('span', { text: t('writtenLabel') }), area), print,
      h('div', { class: 'ac-meta' }, count, note),
      h('div', { class: 'controls ac-controls' }, models.length ? bModel : null, hints.length ? bHint : null, bCopy, bDown, bReset),
      hintBox, model, ratings.length ? rating : null);
    const st = () => ctx.state();
    let armed = false, hintsShown = 0;

    function tally() {
      const n = countWords(area.value);
      count.textContent = goal ? t('wordGoal', { n, goal }) + (n >= goal ? t('goalReached') : '') : t('wordCount', { n });
      print.textContent = area.value;
    }
    function disarm() { armed = false; bReset.textContent = t('resetLabel'); }
    function render() {
      const s = st();
      area.value = typeof s.v === 'string' ? s.v : '';
      tally(); disarm();
      const n = Math.min(s.hints || 0, hints.length);
      if (n < hintsShown) { hintBox.replaceChildren(); hintsShown = 0; }
      while (hintsShown < n) {
        const body = h('div');
        hintBox.append(h('div', { class: 'ac-hint-out' }, h('strong', { text: t('hintPrefix', { n: hintsShown + 1 }) }), body));
        fillTemplate(body, hints[hintsShown++]);
      }
      bHint.hidden = n >= hints.length;
      bHint.textContent = n ? t('moreHintLabel', { n: hints.length - n }) : t('hintLabel');
      model.hidden = !s.shown;
      model.replaceChildren();
      if (s.shown) {
        const body = h('div');
        model.append(h('div', { class: 'ac-head', text: t('modelHeading') }), body);
        body.innerHTML = models.map((m) => m.innerHTML).join('');
        Study.enhance(body);
      }
      bModel.textContent = t(s.shown ? 'modelHideLabel' : 'modelShowLabel');
      bModel.setAttribute('aria-expanded', s.shown ? 'true' : 'false');
      rating.hidden = !!models.length && !s.shown && s.rating === undefined;
      radios.forEach((r) => { r.checked = String(s.rating) === r.value; });
      bReset.hidden = !(s.v || s.shown || s.rating !== undefined || s.hints);
    }
    function own() {
      if (area.value.trim()) return area.value;
      note.textContent = t('nothingToCopy');
      area.focus();
      return '';
    }
    area.addEventListener('input', () => { st().v = area.value; ctx.save(); tally(); disarm(); bReset.hidden = false; note.textContent = ''; });
    bModel.addEventListener('click', () => { st().shown = !st().shown; ctx.save(); render(); });
    bHint.addEventListener('click', () => { st().hints = (st().hints || 0) + 1; ctx.save(); render(); });
    radios.forEach((r) => r.addEventListener('change', () => { st().rating = +r.value; ctx.save(); bReset.hidden = false; }));
    bCopy.addEventListener('click', () => {
      const text = own();
      if (text) copyText(text, area).then(() => { note.textContent = t('copied'); }, () => { note.textContent = t('copyFailed'); });
    });
    bDown.addEventListener('click', () => {
      const text = own();
      if (!text) return;
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      const a = h('a', { href: url, download: ctx.fileName });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    bReset.addEventListener('click', () => {
      if (!armed && area.value.trim()) { armed = true; bReset.textContent = t('resetConfirmLabel'); return; }
      ctx.clear(); note.textContent = ''; render(); area.focus();
    });
    bReset.addEventListener('blur', disarm);
    render();
  }

  function mount(host) {
    if (!host || host.dataset.acDone) return;
    host.dataset.acDone = '1';
    const id = host.dataset.id || '';
    const all = Study.store.get(key(id), {}) || {};
    const qs = [...host.querySelectorAll('.ac-q')].filter((q) => q.closest('.ac') === host);
    const save = () => { if (id) Study.store.set(key(id), all); };
    const keys = qs.map((q, i) => q.getAttribute('data-q') || String(i));
    const gradedKeys = keys.filter((k, i) => GRADED.includes(qs[i].dataset.type));
    const score = h('p', { class: 'ac-score', 'aria-live': 'polite' });
    function tally() {
      const done = gradedKeys.filter((k) => all[k] && all[k].status).length;
      const right = gradedKeys.filter((k) => all[k] && all[k].status === 'right').length;
      score.textContent = t('score', { right, done, total: gradedKeys.length });
    }
    qs.forEach((q, i) => {
      const k = keys[i], type = q.dataset.type;
      if (type !== 'written' && !GRADED.includes(type)) return;
      q.setAttribute('role', 'group');
      q.setAttribute('aria-label', t('questionName', { n: i + 1 }));
      const ctx = {
        state: () => all[k] || (all[k] = {}),
        save,
        clear() { delete all[k]; save(); },
        score: tally,
        report(correct) { if (O.quizEvents !== false && id) Study.emit('quiz:answer', { id, index: i, correct, source: 'answer-check' }); },
        fileName: (id || 'answer') + '-' + k + '.txt',
      };
      if (type === 'written') written(q, ctx); else graded(q, type, ctx);
      q.dataset.acReady = type;
    });
    if (gradedKeys.length) { tally(); host.append(score); }
  }

  Study.answerCheck = { parseNumber, parseTolerance, normUnit, unitFactor, checkNumeric, parseInteger, checkInteger, orderKeys, normalizeText, checkText, checkMulti, checkOrder, checkMatch, countWords, mount, key };
  Study.define('answer-check', {
    enhance(root) { Study.$$(root, '.ac').forEach(mount); },
  });
})();
