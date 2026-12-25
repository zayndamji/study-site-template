/* ==========================================================================
   music-notation / engrave — lays a parsed score out and returns SVG markup.
   No DOM: it measures text by estimate, so it also runs in tests.
   API: Study.music.engrave(spec, opts) → { svg, width, height, systems, ids }
        Study.music.describe(spec, opts) → the text used as the accessible name
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory, G = M.glyphs;
  const n = (v) => Math.round(v * 100) / 100;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  const BOTTOM = { treble: 30, 'treble-8': 30, bass: 18, alto: 24, tenor: 22, none: 30 };   // diatonic index on the bottom line
  const SHARPS = { treble: [38, 35, 39, 36, 33, 37, 34], tenor: [24, 28, 25, 29, 26, 30, 27] };
  const FLATS = { treble: [34, 37, 33, 36, 32, 35, 31], tenor: [27, 30, 26, 29, 25, 28, 24] };
  const KEY_SHIFT = { treble: 0, 'treble-8': 0, bass: -14, alto: -7 };
  const CLEF_WIDTH = { treble: 30, 'treble-8': 30, bass: 34, alto: 31, tenor: 31, none: 20 };
  const TEXT = { chord: 14, finger: 11, lyric: 13.5, roman: 15, name: 11.5, count: 12 };

  const headY = (clef, p) => (clef === 'none' ? 20 : (BOTTOM[clef] + 8 - (T.diatonic(p) + (clef === 'treble-8' ? 7 : 0))) * 5);
  const textWidth = (s, size) => Array.from(String(s)).reduce((a, c) => a + (/[il.,'|!1 I]/.test(c) ? 0.32 : /[mwMW]/.test(c) ? 0.85 : /[A-Z]/.test(c) ? 0.68 : 0.52), 0) * size;
  const spacing = (ticks) => 13 + 10 * Math.log2(1 + ticks / (T.WHOLE / 16));
  const keyWidth = (f) => Math.abs(f) * 9.5 + (f ? 4 : 0);
  const timeWidth = (t) => (!t ? 0 : t.symbol ? 20 : Math.max(String(t.parts.join('+')).length, String(t.den).length) * 13 + 7);

  function signatureSvg(clef, fifths, x, cancel) {
    if (clef === 'none') return '';
    const base = (fifths > 0 || (!fifths && cancel > 0) ? SHARPS : FLATS)[clef === 'tenor' ? 'tenor' : 'treble'];
    const count = Math.abs(fifths || cancel || 0);
    let out = '';
    for (let i = 0; i < count; i++) {
      const idx = base[i] + (KEY_SHIFT[clef] || 0);
      const y = (BOTTOM[clef] + 8 - idx) * 5;
      out += G.at(x + 5 + i * 9.5, y, G.accidentals[fifths ? Math.sign(fifths) : 0]());
    }
    return out;
  }
  function timeSvg(t, x, lines) {
    const w = timeWidth(t), cx = x + w / 2;
    if (t.symbol) return G.at(cx, 20, t.symbol === 'cut' ? G.cut() : G.common());
    const up = lines === 1 ? -1 : 0;
    return G.digits(t.parts.join('+'), cx, up) + G.digits(t.den, cx, 20 - up);
  }
  function clefSvg(clef, x) {
    if (clef === 'treble') return G.at(x + 14, 30, G.clefs.treble());
    if (clef === 'treble-8') return G.at(x + 14, 30, G.clefs.treble()) + G.clefs.eight(x + 15, 62);
    if (clef === 'bass') return G.at(x + 1, 10, G.clefs.bass());
    if (clef === 'alto') return G.at(x + 2, 20, G.clefs.c());
    if (clef === 'tenor') return G.at(x + 2, 10, G.clefs.c());
    return G.at(x + 1, 20, G.clefs.percussion());
  }

  // ---------- preparation: one object per written event ----------
  function prepare(spec, opts) {
    spec = M.parse.expand(spec);
    const sc = M.parse.score(spec);
    const bars = sc.meta.map((m) => ({ meta: m, events: [], cols: [] }));
    const voices = [];
    const ids = [];
    sc.staves.forEach((st, si) => {
      st.voices.forEach((v, vi) => {
        const list = [];
        voices.push(list);
        v.bars.forEach((b, bi) => {
          let t = 0;
          b.events.forEach((e) => {
            const ev = { e, staff: si, voice: vi, bar: bi, t, two: st.voices.length === 2, time: sc.meta[bi].time, clef: st.clef, id: ids.length };
            t += e.ticks;
            ids.push(ev);
            list.push(ev);
            bars[bi].events.push(ev);
          });
        });
      });
    });
    // a note held over by a tie needs no accidental of its own, even in the next bar
    voices.forEach((list) => list.forEach((ev, i) => {
      const prev = list[i - 1];
      if (prev && prev.e.tie && ev.e.type === 'note') ev.held = ev.e.pitches.map((p) => prev.e.pitches.some((q) => q.step === p.step && q.octave === p.octave && q.alter === p.alter));
    }));
    sc.staves.forEach((st, si) => {
      bars.forEach((bar) => accidentalsFor(bar, si));
    });
    ids.forEach((ev) => shape(ev));
    bars.forEach((bar) => { beams(bar); });
    ids.forEach((ev) => measureEvent(ev, spec, opts));
    bars.forEach((bar) => { collide(bar); columns(bar); });
    return { sc, bars, voices, ids };
  }

  // which accidentals to draw: key signature + what already happened in the bar
  function accidentalsFor(bar, si) {
    const fifths = bar.meta.key.fifths;
    const state = {};
    bar.events.filter((v) => v.staff === si && v.e.type === 'note').sort((a, b) => a.t - b.t || a.voice - b.voice).forEach((ev) => {
      ev.acc = ev.e.pitches.map((p, i) => {
        if (p.x || (ev.held && ev.held[i])) return null;
        const k = p.step + ':' + p.octave;
        const now = k in state ? state[k] : T.signatureAlter(fifths, p.step);
        state[k] = p.alter;
        return p.alter !== now || p.force || p.paren ? { alter: p.alter, paren: !!p.paren, forced: !!(p.force || p.paren) } : null;
      });
    });
  }

  function shape(ev) {
    const e = ev.e;
    if (e.type !== 'note') return;
    ev.heads = e.pitches.map((p, i) => ({ p, y: p.x ? 20 : headY(ev.clef, p), acc: ev.acc && ev.acc[i], dx: 0 })).sort((a, b) => b.y - a.y);
    ev.low = ev.heads[0].y;
    ev.high = ev.heads[ev.heads.length - 1].y;
    ev.hw = e.base === 'w' ? 8 : 6;
    ev.stemmed = e.base !== 'w';
    ev.flags = e.base === 'e' ? 1 : e.base === 's' ? 2 : 0;
    ev.up = ev.two ? ev.voice === 0 : ev.clef === 'none' ? true : ev.low - 20 > 20 - ev.high;
  }

  function beams(bar) {
    const time = bar.meta.time;
    const byVoice = {};
    bar.events.forEach((v) => (byVoice[v.staff + ':' + v.voice] = byVoice[v.staff + ':' + v.voice] || []).push(v));
    Object.values(byVoice).forEach((list) => {
      let groups = time ? time.groups.slice() : null;
      // simple quadruple time: four eighths in either half bar share one beam
      if (time && time.num === 4 && time.den === 4 && !time.compound) {
        const q = T.WHOLE / 4;
        const plain = (from) => { const part = list.filter((v) => v.t >= from && v.t < from + 2 * q); return part.length === 4 && part.every((v) => v.e.type === 'note' && v.e.base === 'e' && !v.e.dots && !v.e.tuplet); };
        groups = [];
        [0, 2 * q].forEach((from) => (plain(from) ? groups.push(2 * q) : groups.push(q, q)));
      }
      const groupOf = (t) => {
        if (!groups) return Math.floor(t / (T.WHOLE / 4));
        let sum = 0;
        for (let i = 0; i < groups.length; i++) { sum += groups[i]; if (t < sum) return i; }
        return groups.length;
      };
      let run = [], key = null;
      const flush = () => {
        if (run.length > 1) {
          const far = run.reduce((a, v) => Math.max(a, v.low - 20), -1e9), near = run.reduce((a, v) => Math.max(a, 20 - v.high), -1e9);
          const up = run[0].two ? run[0].voice === 0 : run[0].clef === 'none' || far > near;
          const beam = { notes: run, up };
          run.forEach((v) => { v.beam = beam; v.up = up; });
        }
        run = [];
      };
      list.forEach((v) => {
        if (v.e.type !== 'note' || !v.flags) { flush(); key = null; return; }
        const k = v.e.tuplet ? 't' + v.e.tuplet.id : 'g' + groupOf(v.t);
        if (k !== key) flush();
        key = k;
        run.push(v);
        if (v.e.beamBreak) { flush(); key = null; }
      });
      flush();
    });
  }

  // horizontal extents and positions of heads, accidentals and dots
  function measureEvent(ev, spec, opts) {
    const e = ev.e;
    let left = 8, right = 8;
    if (e.type === 'note') {
      const hs = ev.heads, shift = 2 * ev.hw - 1.2;
      const order = ev.up ? hs : hs.slice().reverse();
      let prev = null;
      order.forEach((h) => {
        if (prev && !prev.dx && Math.abs(prev.y - h.y) <= 5) h.dx = ev.up ? shift : -shift;
        prev = h;
      });
      const minDx = Math.min(0, ...hs.map((h) => h.dx)), maxDx = Math.max(0, ...hs.map((h) => h.dx));
      left = ev.hw - minDx;
      right = ev.hw + maxDx;
      // accidentals: first column (from the note outwards) where they do not overlap
      const cols = [];
      hs.slice().reverse().forEach((h) => {
        if (!h.acc) return;
        const w = G.ACC_WIDTH[h.acc.alter] + (h.acc.paren ? 7 : 0);
        let c = 0;
        while (cols[c] && cols[c].ys.some((y) => Math.abs(y - h.y) < 30)) c++;
        cols[c] = cols[c] || { ys: [], w: 0 };
        cols[c].ys.push(h.y);
        cols[c].w = Math.max(cols[c].w, w);
        h.accCol = c;
      });
      let off = left + 2;
      const centres = cols.map((c) => { const x = -(off + c.w / 2); off += c.w + 1; return x; });
      hs.forEach((h) => { if (h.acc) h.accX = centres[h.accCol]; });
      if (cols.length) left = off;
      ev.headRight = right;
      if (e.dots) right += 3 + e.dots * 5.5;
      if (ev.flags && !ev.beam && ev.up) right = Math.max(right, ev.hw + 10);
    } else {
      left = right = e.full ? 9 : 7;
      ev.headRight = right;
      if (e.dots) right += 3 + e.dots * 5.5;
    }
    ev.left = left;
    ev.right = right;
    const labels = [];
    if (e.chord) labels.push(textWidth(e.chord, TEXT.chord));
    if (e.lyric) labels.push(textWidth(e.lyric, TEXT.lyric));
    if (e.roman) labels.push(textWidth(e.roman, TEXT.roman) * 0.85);
    if (spec.names && e.type === 'note') { ev.name = e.pitches.map((p) => (p.x ? '' : T.noteName(p, opts.noteNames, opts))).join(' '); labels.push(textWidth(ev.name, TEXT.name)); }
    ev.half = labels.length ? Math.max(...labels) / 2 + 2 : 0;
  }

  // two voices: move the second voice aside when its heads would sit on the first's
  function collide(bar) {
    bar.events.filter((v) => v.voice === 1 && v.e.type === 'note').forEach((b) => {
      const a = bar.events.find((v) => v.voice === 0 && v.staff === b.staff && v.t === b.t && v.e.type === 'note');
      if (!a) return;
      let clash = false;
      a.heads.forEach((x) => b.heads.forEach((y) => {
        const d = Math.abs(x.y - y.y);
        const sameHead = d === 0 && a.e.base !== 'w' && b.e.base !== 'w' && (a.e.base === 'h') === (b.e.base === 'h') && a.e.dots === b.e.dots && x.p.alter === y.p.alter;
        if (!sameHead && d <= 5) clash = true;
        if (b.high < a.low - 5 && d > 5 && b.high < a.high) clash = true;   // crossed voices
      }));
      if (clash) { b.shift = a.hw * 2 + 1 + (a.e.dots ? a.e.dots * 5.5 + 2 : 0); b.right += b.shift; }
    });
  }

  function columns(bar) {
    const map = new Map();
    bar.events.forEach((v) => {
      if (v.e.full) return;
      let c = map.get(v.t);
      if (!c) map.set(v.t, c = { t: v.t, left: 7, right: 7, events: [] });
      c.events.push(v);
      c.left = Math.max(c.left, v.left, v.half);
      c.right = Math.max(c.right, v.right, v.half);
    });
    bar.cols = [...map.values()].sort((a, b) => a.t - b.t);
    const length = Math.max(0, ...bar.events.map((v) => v.t + v.e.ticks));
    bar.gaps = bar.cols.map((c, i) => {
      const next = bar.cols[i + 1];
      if (next) return Math.max(spacing(next.t - c.t), c.right + next.left + 4);
      return Math.max(spacing(length - c.t) * 0.85, c.right + 8);
    });
    const lead = bar.cols.length ? bar.cols[0].left + 7 : 24;
    bar.lead = lead;
    bar.natural = lead + bar.gaps.reduce((a, b) => a + b, 0);
    if (!bar.cols.length) bar.natural = 70;
    bar.events.filter((v) => v.e.full).forEach((v) => { bar.natural = Math.max(bar.natural, 2 * Math.max(v.half, 24)); });
  }

  // ---------- systems ----------
  function engrave(spec, opts) {
    opts = opts || {};
    spec = M.parse.expand(spec);
    const data = prepare(spec, opts);
    const { sc, bars } = data;
    const staves = sc.staves;
    const braced = staves.length > 1;
    const x0 = braced ? 14 : 1;
    const maxWidth = Math.max(160, opts.width || 700);
    const clefW = Math.max(...staves.map((s) => CLEF_WIDTH[s.clef]));
    const barWidth = (b, first) => b.natural + (b.meta.start ? 12 : 0) + (!first && b.meta.newKey ? keyWidth(b.meta.key.fifths || b.meta.oldFifths) + 6 : 0) + (!first && b.meta.newTime ? timeWidth(b.meta.time) + 6 : 0);

    const systems = [];
    let i = 0;
    while (i < bars.length) {
      const meta = bars[i].meta;
      const prefix = 6 + clefW + keyWidth(meta.key.fifths) + (i === 0 || meta.newTime ? timeWidth(meta.time) : 0);
      const avail = maxWidth - x0 - prefix - 2;
      let used = 0, j = i;
      while (j < bars.length) {
        const w = barWidth(bars[j], j === i);
        if (j > i && (used + w > avail || (spec.perSystem && j - i >= spec.perSystem))) break;
        used += w; j++;
      }
      systems.push({ from: i, to: j, prefix, used, avail });
      i = j;
    }
    systems.forEach((s, k) => {
      const last = k === systems.length - 1;
      let extra = s.avail - s.used;
      if (extra < 0 || (last && s.used < s.avail * 0.6)) extra = last ? Math.min(Math.max(extra, 0), s.used * 0.15) : Math.max(extra, 0);
      const slack = bars.slice(s.from, s.to).reduce((a, b) => a + (b.gaps.reduce((p, q) => p + q, 0) || 40), 0);
      let x = x0 + s.prefix;
      s.bars = [];
      for (let b = s.from; b < s.to; b++) {
        const bar = bars[b];
        const own = bar.gaps.reduce((p, q) => p + q, 0) || 40;
        const stretch = extra * own / (slack || 1);
        const lead = barWidth(bar, b === s.from) - bar.natural;
        bar.x = x;
        bar.inner = x + lead;
        bar.width = lead + bar.natural + stretch;
        let cx = bar.inner + bar.lead;
        bar.cols.forEach((c, ci) => {
          c.x = cx;
          c.events.forEach((v) => { v.x = cx + (v.shift || 0); v.system = k; });
          cx += bar.gaps[ci] + stretch * bar.gaps[ci] / own;
        });
        bar.events.filter((v) => v.e.full).forEach((v) => { v.x = bar.inner + (bar.natural + stretch) / 2; v.system = k; });
        x += bar.width;
        s.bars.push(bar);
      }
      s.right = x;
      s.width = x + 2;
    });
    const width = Math.ceil(Math.max(...systems.map((s) => s.width)));
    let y = 4;
    let body = '';
    const layouts = systems.map((s, k) => {
      const out = drawSystem(data, s, k, systems, { spec, opts, x0, braced, y });
      body += out.svg;
      y = out.bottom + (k === systems.length - 1 ? 6 : 16);
      return out;
    });
    const height = Math.ceil(y);
    return { svg: body, width, height, systems: layouts.length, tops: layouts.map((l) => l.tops), ids: data.ids, score: sc };
  }

  // ---------- drawing ----------
  const line = (x1, y1, x2, y2, cls, w) => '<line class="' + cls + '" x1="' + n(x1) + '" y1="' + n(y1) + '" x2="' + n(x2) + '" y2="' + n(y2) + '" stroke="currentColor" stroke-width="' + w + '"/>';

  function stemTop(ev) { return ev.stemEnd === undefined ? (ev.up ? ev.high - 35 : ev.low + 35) : ev.stemEnd; }
  const stemX = (ev) => ev.x + (ev.up ? ev.hw - 0.8 : -ev.hw + 0.8);

  function stems(events) {
    events.forEach((ev) => {
      if (ev.e.type !== 'note' || !ev.stemmed || ev.beam) return;
      // lone stems reach at least the middle line; flags need a little more room
      const len = ev.flags === 2 ? 40 : 35;
      ev.stemEnd = ev.up ? Math.min(ev.high - len, ev.two ? 1e9 : 20) : Math.max(ev.low + len, ev.two ? -1e9 : 20);
    });
    const done = new Set();
    events.forEach((ev) => {
      const b = ev.beam;
      if (!b || done.has(b)) return;
      done.add(b);
      const first = b.notes[0], last = b.notes[b.notes.length - 1];
      const nat = (v) => (b.up ? v.high - 35 : v.low + 35);
      const x1 = stemX(first), x2 = stemX(last);
      const rise = Math.max(-10, Math.min(10, (nat(last) - nat(first)) * 0.6));
      const m = x2 > x1 ? rise / (x2 - x1) : 0;
      const need = [nat(first) - m * x1, nat(last) - m * x2];
      const extra = b.notes.some((v) => v.flags === 2) ? 6 : 0;
      b.notes.forEach((v) => need.push((b.up ? v.high - 26 - extra : v.low + 26 + extra) - m * stemX(v)));
      if (!first.two && first.clef !== 'none') b.notes.forEach((v) => need.push(20 - m * stemX(v)));
      const a = b.up ? Math.min(...need) : Math.max(...need);
      b.at = (x) => a + m * x;
      b.notes.forEach((v) => { v.stemEnd = b.at(stemX(v)); });
    });
    return [...done];
  }

  function noteSvg(ev) {
    const e = ev.e;
    let s = '';
    if (e.type === 'rest') {
      const y = ev.two ? (ev.voice === 0 ? 10 : 30) : 20;
      const base = e.full ? 'w' : e.base;
      // whole and half rests moved off the staff need their own line
      if (ev.two && (base === 'w' || base === 'h')) s += line(ev.x - 10, y - (base === 'w' ? 10 : 0), ev.x + 10, y - (base === 'w' ? 10 : 0), 'mn-ledger', 1.2);
      s += G.at(ev.x, y, G.rests[base]());
      for (let d = 0; d < e.dots; d++) s += G.dot(ev.x + 10 + d * 5.5, y - 5, 2);
      return s;
    }
    const hs = ev.heads;
    const l = Math.min(...hs.map((h) => h.dx)) - ev.hw - 3.5, r = Math.max(...hs.map((h) => h.dx)) + ev.hw + 3.5;
    for (let y = -10; y >= ev.high; y -= 10) {
      const near = hs.filter((h) => h.y <= y);
      s += line(ev.x + Math.min(...near.map((h) => h.dx)) - ev.hw - 3.5, y, ev.x + Math.max(...near.map((h) => h.dx)) + ev.hw + 3.5, y, 'mn-ledger', 1.3);
    }
    for (let y = 50; y <= ev.low; y += 10) s += line(ev.x + l, y, ev.x + r, y, 'mn-ledger', 1.3);
    const dotYs = new Set();
    hs.forEach((h) => {
      const kind = h.p.x && e.base !== 'w' && e.base !== 'h' ? 'x' : e.base === 'w' ? 'whole' : e.base === 'h' ? 'half' : 'filled';
      s += G.at(ev.x + h.dx, h.y, G.heads[kind]());
      if (h.acc) {
        let a = G.accidentals[h.acc.alter]();
        if (h.acc.paren) { const w = G.ACC_WIDTH[h.acc.alter] / 2 + 2; a += G.paren(-w, 1) + G.paren(w, -1); }
        s += G.at(ev.x + h.accX, h.y, a);
      }
      if (e.dots) {
        let y = h.y % 10 === 0 ? h.y - 5 : h.y;
        if (dotYs.has(y)) y += 10;
        dotYs.add(y);
        for (let d = 0; d < e.dots; d++) s += G.dot(ev.x + ev.headRight + 4 + d * 5.5, y, 2.1);
      }
    });
    if (ev.stemmed) {
      const x = stemX(ev), from = ev.up ? ev.low - 1 : ev.high + 1;
      s += line(x, from, x, ev.stemEnd, 'mn-stem', 1.4);
      if (ev.flags && !ev.beam) {
        for (let f = 0; f < ev.flags; f++) s += G.at(x, ev.stemEnd + (ev.up ? f * 8 : -f * 8), G.flag(), ev.up ? 0 : -1);
      }
    }
    return s;
  }

  function beamSvg(b) {
    const dir = b.up ? 1 : -1;
    const piece = (x1, x2, off) => G.poly([[x1, b.at(x1) + dir * off], [x2, b.at(x2) + dir * off], [x2, b.at(x2) + dir * (off + 5)], [x1, b.at(x1) + dir * (off + 5)]]);
    const xs = b.notes.map(stemX);
    let s = piece(xs[0] - 0.7, xs[xs.length - 1] + 0.7, 0);
    b.notes.forEach((v, i) => {
      if (v.flags < 2) return;
      const next = b.notes[i + 1], prev = b.notes[i - 1];
      if (next && next.flags === 2) s += piece(xs[i] - 0.7, xs[i + 1] + 0.7, 8);
      else if (!(prev && prev.flags === 2)) s += prev ? piece(xs[i] - 9, xs[i] + 0.7, 8) : piece(xs[i] - 0.7, xs[i] + 9, 8);
    });
    return s;
  }

  function curve(x1, y1, x2, y2, dir, height) {
    const dx = x2 - x1, c1 = x1 + dx * 0.22, c2 = x2 - dx * 0.22;
    const y = (v, h) => n(v + dir * h);
    return '<path d="M' + n(x1) + ' ' + n(y1) + 'C' + n(c1) + ' ' + y(y1, height) + ' ' + n(c2) + ' ' + y(y2, height) + ' ' + n(x2) + ' ' + n(y2) +
      'C' + n(c2) + ' ' + y(y2, height - 3) + ' ' + n(c1) + ' ' + y(y1, height - 3) + ' ' + n(x1) + ' ' + n(y1) + 'Z" stroke="currentColor" stroke-width="0.6"/>';
  }

  /** "V65/V" → SVG text pieces with stacked figures; returns { svg, width } centred on x. */
  function romanSvg(text, x, y) {
    const m = /^([b#♭♯]?[A-Za-z]+[°ø+o]?(?:maj|M|Δ)?)(\d*)(\/.+)?$/.exec(text);
    if (!m) return { svg: textSvg(text, x, y, 'mn-roman', TEXT.roman), width: textWidth(text, TEXT.roman) };
    const main = m[1].replace(/o$/, '°').replace(/^b/, '♭').replace(/^#/, '♯'), figs = m[2], tail = m[3] || '';
    const wm = textWidth(main, TEXT.roman) + 1, wf = figs ? 7 : 0, wt = tail ? textWidth(tail, TEXT.roman) : 0;
    let cx = x - (wm + wf + wt) / 2;
    let s = textSvg(main, cx, y, 'mn-roman', TEXT.roman, 'start');
    cx += wm;
    if (figs) {
      const pair = figs.length === 2;
      s += textSvg(figs[0], cx, y - (pair ? 7 : 6), 'mn-figure', 10, 'start');
      if (pair) s += textSvg(figs[1], cx, y + 2, 'mn-figure', 10, 'start');
      cx += wf;
    }
    if (tail) s += textSvg(tail, cx, y, 'mn-roman', TEXT.roman, 'start');
    return { svg: s, width: wm + wf + wt };
  }
  function textSvg(text, x, y, cls, size, anchor) {
    return '<text class="' + cls + '" x="' + n(x) + '" y="' + n(y) + '" font-size="' + size + '" text-anchor="' + (anchor || 'middle') + '" fill="currentColor">' + esc(text) + '</text>';
  }

  function drawSystem(data, sys, k, systems, ctx) {
    const { sc } = data;
    const { spec, opts, x0, braced } = ctx;
    const events = [];
    sys.bars.forEach((b) => events.push(...b.events));
    const beamList = stems(events);

    // per staff: vertical extent of the music, then rows for the text
    const parts = sc.staves.map((st, si) => {
      const mine = events.filter((v) => v.staff === si);
      const p = { top: -2, bottom: 42, mine, svg: '', over: '' };
      if (st.clef === 'treble') { p.top = -14; p.bottom = 58; }
      if (st.clef === 'treble-8') { p.top = -14; p.bottom = 68; }
      if (st.lines === 1) { p.top = 2; p.bottom = 40; }
      const see = (y) => { p.top = Math.min(p.top, y); p.bottom = Math.max(p.bottom, y); };
      mine.forEach((v) => {
        if (v.e.type !== 'note') { if (v.two) { see(-2); see(46); } return; }
        see(v.high - 7); see(v.low + 7);
        if (v.stemmed) see(v.stemEnd + (v.up ? -2 : 2));
        v.heads.forEach((h) => { if (h.acc) { see(h.y - 16); see(h.y + 12); } });
      });
      return p;
    });

    // ties and slurs (drawn per staff, may widen its extent)
    parts.forEach((p, si) => {
      const see = (y) => { p.top = Math.min(p.top, y); p.bottom = Math.max(p.bottom, y); };
      data.voices.forEach((list) => {
        if (!list.length || list[0].staff !== si) return;
        const open = [];
        list.forEach((v, idx) => {
          const e = v.e;
          // ties
          if (e.type === 'note' && e.tie) {
            const nx = list[idx + 1];
            if (nx && nx.e.type === 'note') {
              v.heads.forEach((h, hi) => {
                const to = nx.heads.find((o) => o.p.step === h.p.step && o.p.octave === h.p.octave && o.p.alter === h.p.alter);
                if (!to) return;
                const dir = v.two ? (v.voice === 0 ? -1 : 1) : v.heads.length > 1 ? (hi < v.heads.length / 2 ? 1 : -1) : (v.up ? 1 : -1);
                const draw = (a, ya, b) => { p.over += curve(a, ya + dir * 4, b, ya + dir * 4, dir, Math.min(9, 4 + (b - a) * 0.08)); see(ya + dir * 14); };
                if (v.system === k && nx.system === k) draw(v.x + h.dx + v.hw + 0.5, h.y, nx.x + to.dx - nx.hw - 0.5);
                else if (v.system === k) draw(v.x + h.dx + v.hw + 0.5, h.y, sys.right - 2);
                else if (nx.system === k) draw(sys.bars[0].inner - 4, to.y, nx.x + to.dx - nx.hw - 0.5);
              });
            }
          }
          for (let c = 0; c < (e.slurStart || 0); c++) open.push(idx);
          for (let c = 0; c < (e.slurEnd || 0); c++) {
            const from = open.pop();
            const run = list.slice(from, idx + 1).filter((u) => u.e.type === 'note');
            const here = run.filter((u) => u.system === k);
            if (!here.length || run.length < 2) continue;
            const a = run[0], b = run[run.length - 1];
            const dir = a.two ? (a.voice === 0 ? -1 : 1) : run.some((u) => !u.up) ? -1 : 1;
            const end = (u) => {
              const side = dir < 0 ? u.high : u.low;
              const stemSide = u.stemmed && (dir < 0) === u.up;
              return stemSide ? { x: stemX(u) + (u === a ? 3 : -3), y: u.stemEnd + dir * 4 } : { x: u.x + (u === a ? 2 : -2), y: side + dir * 9 };
            };
            const s0 = a.system === k ? end(a) : null, s1 = b.system === k ? end(b) : null;
            const P0 = s0 || { x: sys.bars[0].inner - 6, y: s1 ? s1.y : end(here[0]).y };
            const P1 = s1 || { x: sys.right - 2, y: P0.y };
            let h = Math.min(20, 7 + (P1.x - P0.x) * 0.06);
            here.forEach((u) => {
              if (u === a || u === b) return;
              const f = (u.x - P0.x) / ((P1.x - P0.x) || 1);
              const chordY = P0.y + (P1.y - P0.y) * f;
              const peak = dir < 0 ? Math.min(u.high - 7, u.stemmed && u.up ? u.stemEnd : 1e9) : Math.max(u.low + 7, u.stemmed && !u.up ? u.stemEnd : -1e9);
              const need = dir * (peak - chordY) + 6;
              h = Math.max(h, need / Math.max(0.35, 3 * f * (1 - f)));
            });
            h = Math.min(h, 60);
            p.over += curve(P0.x, P0.y, P1.x, P1.y, dir, h);
            for (let j = 1; j < 8; j++) {
              const u = j / 8, w = 3 * u * (1 - u);
              see(P0.y * ((1 - u) ** 3 + 3 * u * (1 - u) ** 2) + P1.y * (u ** 3 + 3 * u * u * (1 - u)) + dir * (h * w + 3));
            }
          }
        });
      });
      // tuplets
      const groups = new Map();
      p.mine.forEach((v) => { if (v.e.tuplet) { const key = v.voice + ':' + v.bar + ':' + v.e.tuplet.id; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(v); } });
      groups.forEach((list) => {
        const notes = list.filter((v) => v.e.type === 'note');
        const up = list[0].two ? list[0].voice === 0 : notes.filter((v) => v.up).length * 2 >= notes.length;
        const beamed = notes.length === list.length && list.every((v) => v.beam && v.beam === list[0].beam) && list[0].beam.notes.length === list.length;
        const reach = list.map((v) => (v.e.type !== 'note' ? (up ? 0 : 40) : up ? Math.min(v.high - 7, v.stemmed && v.up ? v.stemEnd : 1e9) : Math.max(v.low + 7, v.stemmed && !v.up ? v.stemEnd : -1e9)));
        const y = up ? Math.min(0, ...reach) - 9 : Math.max(40, ...reach) + 9;
        const a = list[0].x - 6, b = list[list.length - 1].x + 7, mid = (a + b) / 2;
        const num = list[0].e.tuplet.num;
        p.over += textSvg(num, mid, y + 4.5, 'mn-tuplet', 13);
        if (!beamed) {
          const hook = up ? 5 : -5;
          p.over += '<path class="mn-bracket" fill="none" stroke="currentColor" stroke-width="1.1" d="M' + n(a) + ' ' + n(y + hook) + 'V' + n(y) + 'H' + n(mid - 7) + 'M' + n(mid + 7) + ' ' + n(y) + 'H' + n(b) + 'V' + n(y + hook) + '"/>';
        }
        see(y - 8); see(y + 8);
      });
    });

    // text rows
    parts.forEach((p) => {
      if (opts.minTop !== undefined) p.top = Math.min(p.top, opts.minTop);
      if (opts.minBottom !== undefined) p.bottom = Math.max(p.bottom, opts.minBottom);
      const has = (f) => p.mine.some(f);
      if (has((v) => v.e.finger)) { p.fingerY = p.top - 5; p.top = p.fingerY - 10; }
      if (has((v) => v.e.chord)) { p.chordY = p.top - 6; p.top = p.chordY - 13; }
      if (has((v) => v.name)) { p.nameY = p.bottom + 14; p.bottom = p.nameY + 3; }
      if (spec.counts && has((v) => v.e.type === 'note' || v.e.type === 'rest')) { p.countY = p.bottom + 15; p.bottom = p.countY + 3; }
      if (has((v) => v.e.lyric)) { p.lyricY = p.bottom + 15; p.bottom = p.lyricY + 4; }
      if (has((v) => v.e.roman)) { p.romanY = p.bottom + 21; p.bottom = p.romanY + 5; }
    });
    if (spec.barNumbers !== false && sys.from > 0 && parts[0].chordY === undefined) parts[0].top = Math.min(parts[0].top, -18);

    let y = ctx.y;
    parts.forEach((p, i) => {
      let top = y - p.top;
      if (i) top = Math.max(top, parts[i - 1].y + 80);
      p.y = top;
      y = top + p.bottom + 8;
    });
    const bottom = y - 8;

    // staff lines, clefs, signatures, barlines
    let s = '<g class="mn-system" data-system="' + k + '">';
    const lineYs = (st) => (st.lines === 1 ? [20] : [0, 10, 20, 30, 40]);
    const span = (i) => (sc.staves[i].lines === 1 ? [10, 30] : [0, 40]);
    const topY = parts[0].y + span(0)[0], botY = parts[parts.length - 1].y + span(parts.length - 1)[1];
    const first = sys.bars[0];
    sc.staves.forEach((st, si) => {
      const p = parts[si];
      let g = lineYs(st).map((ly) => line(x0, ly, sys.right, ly, 'mn-line', 1)).join('');
      let x = x0 + 4;
      g += clefSvg(st.clef, x);
      x += Math.max(...sc.staves.map((q) => CLEF_WIDTH[q.clef]));
      const meta = first.meta;
      g += signatureSvg(st.clef, meta.key.fifths, x, 0);
      x += keyWidth(meta.key.fifths);
      if (meta.time && (sys.from === 0 || meta.newTime)) g += timeSvg(meta.time, x, st.lines);
      sys.bars.forEach((b, bi) => {
        let bx = b.x;
        if (b.meta.start) { g += G.dot(bx + 9, 15, 2.2) + G.dot(bx + 9, 25, 2.2); bx += 12; }
        if (bi && b.meta.newKey) { g += signatureSvg(st.clef, b.meta.key.fifths, bx + 4, b.meta.oldFifths); bx += keyWidth(b.meta.key.fifths || b.meta.oldFifths) + 6; }
        if (bi && b.meta.newTime) g += timeSvg(b.meta.time, bx + 4, st.lines);
        if (b.meta.bar === ':|') { const e = b.x + b.width; g += G.dot(e - 10, 15, 2.2) + G.dot(e - 10, 25, 2.2); }
      });
      s += '<g transform="translate(0 ' + n(p.y) + ')">' + g + '</g>';
    });
    // barlines run through all staves of a system
    const barline = (x, type, start) => {
      const thin = (dx) => line(x + dx, topY, x + dx, botY, 'mn-bar', 1.2);
      const thick = (dx) => G.rect(x + dx, topY, 4, botY - topY);
      if (start) return thick(0) + thin(6.5);
      if (type === ':|' || type === '|]') return thin(-6) + thick(-4);
      return type === '||' ? thin(-4) + thin(0) : thin(0);
    };
    if (sc.staves.length > 1) s += line(x0, topY, x0, botY, 'mn-bar', 1.2) + G.at(x0 - 3, topY, G.brace(botY - topY));
    sys.bars.forEach((b) => {
      if (b.meta.start) s += barline(b.x, '', true);
      const end = b.x + b.width;
      const lastOfPiece = b === data.bars[data.bars.length - 1];
      s += barline(end, b.meta.bar === '|' && lastOfPiece && spec.finalBar ? '|]' : b.meta.bar, false);
    });
    if (spec.barNumbers !== false && sys.from > 0) s += textSvg(sys.from + 1, x0 + 2, topY - 6, 'mn-barno', 10, 'start');

    // notes, beams, curves, text
    parts.forEach((p, si) => {
      let g = '';
      p.mine.forEach((v) => {
        const e = v.e;
        let inner = noteSvg(v);
        const hy = e.type === 'note' ? [v.high - 10, v.low + 10] : [6, 34];
        const halo = '<rect class="mn-halo" x="' + n(v.x - v.left - 2) + '" y="' + n(hy[0] - 1) + '" width="' + n(v.left + Math.max(v.headRight, v.hw || 7) + 4) + '" height="' + n(hy[1] - hy[0] + 2) + '" rx="6"/>';
        if (p.fingerY !== undefined && e.finger) inner += textSvg(e.finger, v.x, p.fingerY, 'mn-finger', TEXT.finger);
        if (p.chordY !== undefined && e.chord) inner += textSvg(chordText(e.chord), v.x, p.chordY, 'mn-chord', TEXT.chord);
        if (p.nameY !== undefined && v.name) inner += textSvg(v.name, v.x, p.nameY, 'mn-name', TEXT.name);
        if (p.countY !== undefined) inner += textSvg(countLabel(v, opts), v.x, p.countY, 'mn-count' + (e.type === 'rest' ? ' mn-count-rest' : ''), TEXT.count);
        if (p.lyricY !== undefined && e.lyric) inner += textSvg(e.lyric, v.x, p.lyricY, 'mn-lyric', TEXT.lyric);
        if (p.romanY !== undefined && e.roman) inner += romanSvg(e.roman, v.x, p.romanY).svg;
        g += '<g class="mn-ev' + (e.highlight ? ' mn-hl' : '') + '" data-ev="' + v.id + '">' + halo + inner + '</g>';
      });
      beamList.filter((b) => b.notes[0].staff === si).forEach((b) => { g += '<g class="mn-beam">' + beamSvg(b) + '</g>'; });
      s += '<g transform="translate(0 ' + n(p.y) + ')">' + g + p.over + '</g>';
    });
    return { svg: s + '</g>', bottom, tops: parts.map((p) => p.y) };
  }

  const chordText = (s) => s.replace(/(^|\/)([A-G])b/g, '$1$2♭').replace(/(^|\/)([A-G])#/g, '$1$2♯');
  const countLabel = (v, opts) => T.countAt(v.t, v.time, opts.countWords);

  // ---------- text description (the SVG's accessible name) ----------
  const WORDS = {
    clefs: { treble: 'treble clef', bass: 'bass clef', alto: 'alto clef', tenor: 'tenor clef', 'treble-8': 'treble clef sounding an octave lower', none: 'rhythm line' },
    durations: { w: 'whole', h: 'half', q: 'quarter', e: 'eighth', s: 'sixteenth' },
    accidentals: { '-2': 'double flat', '-1': 'flat', 0: '', 1: 'sharp', 2: 'double sharp' },
    modes: { major: 'major', ionian: 'ionian', minor: 'minor', dorian: 'dorian', phrygian: 'phrygian', lydian: 'lydian', mixolydian: 'mixolydian', aeolian: 'aeolian', locrian: 'locrian' },
    descKey: '{tonic} {mode}', descTime: '{time} time', descStaff: 'Staff {n}: {clef}.', descOne: '{clef}', descVoice: 'Voice {n}:', descBar: 'Bar {n}: {notes}.',
    descNote: '{pitch} {duration}', descChord: 'chord {pitches} {duration}', descRest: '{duration} rest', descDotted: 'dotted {duration}', descTied: '{note}, tied', descTuplet: '{note} in a group of {n}', descRhythm: '{duration} note',
  };
  function describe(spec, opts) {
    opts = opts || {};
    const W = Object.assign({}, WORDS, opts.words || {});
    const f = (key, v) => String(W[key]).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
    spec = M.parse.expand(spec);
    const sc = M.parse.score(spec);
    // accidentals are spoken as words; H/B naming already has a word for B flat
    const spoken = (p) => (opts.noteNames === 'german' && p.step === 6 && p.alter === -1 ? T.noteName(p, 'german', opts)
      : T.noteName({ step: p.step, alter: 0, octave: p.octave }, opts.noteNames, opts) + (p.alter ? ' ' + W.accidentals[p.alter] : ''));
    const name = (p) => spoken(p) + ' ' + p.octave;
    const out = [];
    const head = [];
    if (sc.staves.length === 1) head.push(f('descOne', { clef: W.clefs[sc.staves[0].clef] }));
    if (spec.key && spec.key !== 'none') head.push(f('descKey', { tonic: spoken(sc.key.tonic), mode: W.modes[sc.key.mode] }));
    if (sc.time) head.push(f('descTime', { time: sc.time.parts.join('+') + '/' + sc.time.den }));
    if (head.length) out.push(head.join(', ') + '.');
    sc.staves.forEach((st, si) => {
      if (sc.staves.length > 1) out.push(f('descStaff', { n: si + 1, clef: W.clefs[st.clef] }));
      st.voices.forEach((v, vi) => {
        if (st.voices.length > 1) out.push(f('descVoice', { n: vi + 1 }));
        v.bars.forEach((b, bi) => {
          const notes = b.events.map((e) => {
            let d = W.durations[e.base];
            if (e.dots) d = f('descDotted', { duration: d });
            let t = e.type === 'rest' ? f('descRest', { duration: d })
              : e.pitches[0].x ? f('descRhythm', { duration: d })
                : e.pitches.length > 1 ? f('descChord', { pitches: e.pitches.map(name).join(' '), duration: d })
                  : f('descNote', { pitch: name(e.pitches[0]), duration: d });
            if (e.tuplet) t = f('descTuplet', { note: t, n: e.tuplet.num });
            if (e.tie) t = f('descTied', { note: t });
            const extra = [e.chord, e.roman, e.lyric].filter(Boolean).join(' ');
            return extra ? t + ' (' + extra + ')' : t;
          });
          out.push(f('descBar', { n: bi + 1, notes: notes.join(', ') }));
        });
      });
    });
    return out.join(' ');
  }

  M.engrave = engrave;
  M.describe = describe;
  M.textWidth = textWidth;
  M.WORDS = WORDS;
})();
