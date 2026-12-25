/* ==========================================================================
   music-notation / engrave — lays a parsed score out: spacing, beams and line
   breaks. draw.js turns each line into SVG, marks.js draws text and signs.
   No DOM: it measures text by estimate, so it also runs in tests.
   API: Study.music.engrave(spec, opts) → { svg, width, height, systems, ids }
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
  const TEXT = { chord: 14, finger: 11, lyric: 13.5, roman: 15, name: 11.5, count: 12, note: 12, volta: 12, span: 12.5 };
  const CLEF_CHANGE = 28;   // room for a small clef inside a bar

  const headY = (clef, p) => (clef === 'none' ? 20 : (BOTTOM[clef] + 8 - (T.diatonic(p) + (clef === 'treble-8' ? 7 : 0))) * 5);
  const textWidth = (s, size) => Array.from(String(s)).reduce((a, c) => a + (/[il.,'|!1 I]/.test(c) ? 0.32 : /[mwMW]/.test(c) ? 0.85 : /[A-Z]/.test(c) ? 0.68 : 0.52), 0) * size;
  const spacing = (ticks) => 13 + 10 * Math.log2(1 + ticks / (T.WHOLE / 16));
  const keyWidth = (f) => Math.abs(f) * 9.5 + (f ? 4 : 0);
  const timeWidth = (t) => (!t ? 0 : t.symbol ? 20 : Math.max(String(t.parts.join('+')).length, String(t.den).length) * 13 + 7);

  /** Whether the signature is drawn again at a key change (not for the relative key). */
  const newSignature = (meta) => !!meta.newKey && meta.key.fifths !== meta.oldFifths;
  /** Bare accidentals on their lines (a signature being written by the reader). */
  function signsSvg(clef, pitches, x) {
    return pitches.map((s, i) => { const p = T.parsePitch(s); return G.at(x + 5 + i * 11, headY(clef, p), G.accidentals[p.alter]()); }).join('');
  }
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
            const clef = M.parse.clefAt(st, bi, t);
            const ev = { e, staff: si, voice: vi, bar: bi, t, two: st.voices.length === 2, time: sc.meta[bi].time, clef, id: ids.length };
            const c = st.changes.find((x) => x.bar === bi && x.t === t);
            if (c && vi === 0 && clef !== M.parse.clefAt(st, t ? bi : bi - 1, t ? t - 1 : 1e12)) ev.clefChange = c.clef;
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
    const numbers = M.parse.barNumbers(spec, sc);
    bars.forEach((bar, i) => { bar.number = numbers.numbers[i]; bar.events.forEach((v) => { v.offset = numbers.offsets[i]; }); });
    ids.forEach((ev) => shape(ev));
    bars.forEach((bar) => { beams(bar); });
    ids.forEach((ev) => measureEvent(ev, spec, opts));
    bars.forEach((bar) => { collide(bar); columns(bar); });
    return { sc, bars, voices, ids, clefAt: M.parse.clefAt };
  }

  // which accidentals to draw: key signature + what already happened in the bar
  function accidentalsFor(bar, si) {
    const fifths = bar.meta.key.fifths;
    const state = {};
    bar.events.filter((v) => v.staff === si && v.e.type === 'note').sort((a, b) => a.t - b.t || a.voice - b.voice).forEach((ev) => {
      ev.acc = ev.e.pitches.map((p, i) => {
        if (p.x || (ev.held && ev.held[i])) return null;
        // an augmented unison shows both signs, the natural too
        const clash = ev.e.pitches.some((q) => q.step === p.step && q.octave === p.octave && q.alter !== p.alter);
        if (clash) { state[p.step + ':' + p.octave] = p.alter; return { alter: p.alter, paren: !!p.paren, forced: true }; }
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
    ev.heads = e.pitches.map((p, i) => ({ p, y: p.x ? 20 : headY(ev.clef, p), acc: ev.acc && ev.acc[i], dx: 0 })).sort((a, b) => b.y - a.y || a.p.alter - b.p.alter);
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
      hs.slice().reverse().sort((a, b) => a.y - b.y || b.p.alter - a.p.alter).forEach((h) => {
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
    (e.lyrics || []).forEach((l) => labels.push(textWidth(l.replace(/(.)[-_]$/, '$1'), TEXT.lyric) + (/.[-_]$/.test(l) ? 8 : 0)));
    // stacked figures are narrower than the text they are written as; a motion such as 6/4-5/3 is not
    [e.roman, e.roman2].forEach((r) => {
      const l = r && T.label(r);
      if (r) labels.push(l && l.columns.length > 1 ? M.marks.romanWidth(r) + 4 : textWidth(r, TEXT.roman) * 0.85);
    });
    if (e.note) labels.push(textWidth(e.note, TEXT.note));
    if (e.dynamic) labels.push(G.dynamicWidth(e.dynamic));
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
    // short rests in both voices at once move further apart so they do not run together
    bar.events.filter((v) => v.voice === 1 && v.e.type === 'rest').forEach((b) => {
      const a = bar.events.find((v) => v.voice === 0 && v.staff === b.staff && v.t === b.t && v.e.type === 'rest');
      if (a && ['q', 'e', 's'].includes(a.e.base) && ['q', 'e', 's'].includes(b.e.base)) a.apart = b.apart = true;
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
      if (v.clefChange) c.clef = true;
    });
    map.forEach((c) => { if (c.clef) c.left = Math.max(c.left, Math.max(...c.events.map((v) => v.left)) + CLEF_CHANGE); });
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
    const clefsAt = (i) => staves.map((s) => data.clefAt(s, i, 0));
    const signs = opts.signs ? opts.signs.length * 11 + 8 : 0;
    const barWidth = (b, first) => b.natural + (b.meta.start ? 12 : 0) + (!first && newSignature(b.meta) ? keyWidth(b.meta.key.fifths || b.meta.oldFifths) + 6 : 0) + (!first && b.meta.newTime ? timeWidth(b.meta.time) + 6 : 0);
    // what the end of a line announces about the line that starts with bar j
    const courtesy = (j) => {
      if (j >= bars.length) return null;
      const m = bars[j].meta, before = staves.map((s) => data.clefAt(s, j - 1, 1e12));
      const clefs = clefsAt(j).map((c, k) => (c !== before[k] ? c : null));
      const out = { clefs: clefs.some((c) => c) ? clefs : null, key: newSignature(m), time: m.newTime ? m.time : null, meta: m };
      out.width = (out.clefs ? CLEF_CHANGE : 0) + (out.key ? keyWidth(m.key.fifths || m.oldFifths) + 6 : 0) + (out.time ? timeWidth(out.time) + 6 : 0);
      return out.width ? out : null;
    };

    const systems = [];
    let i = 0;
    while (i < bars.length) {
      const meta = bars[i].meta;
      const clefs = clefsAt(i);
      const clefW = Math.max(...clefs.map((c) => CLEF_WIDTH[c]));
      const prefix = 6 + clefW + keyWidth(meta.key.fifths) + signs + (i === 0 || meta.newTime ? timeWidth(meta.time) : 0);
      const avail = maxWidth - x0 - prefix - 2;
      let used = 0, j = i;
      while (j < bars.length) {
        const w = barWidth(bars[j], j === i);
        const after = courtesy(j + 1);
        if (j > i && (used + w + (after ? after.width : 0) > avail || (spec.perSystem && j - i >= spec.perSystem))) break;
        used += w; j++;
      }
      const next = courtesy(j);
      systems.push({ from: i, to: j, prefix, used, avail: avail - (next ? next.width : 0), courtesy: next, clefs, clefW });
      i = j;
    }
    systems.forEach((s, k) => {
      const last = k === systems.length - 1;
      let extra = s.avail - s.used;
      if (extra < 0 || (last && s.used < s.avail * 0.6)) extra = last ? Math.min(Math.max(extra, 0), s.used * 0.15) : Math.max(extra, 0);
      const slack = bars.slice(s.from, s.to).reduce((a, b) => a + (b.gaps.reduce((p, q) => p + q, 0) || 40), 0);
      let x = x0 + s.prefix;
      s.index = k;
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
      s.width = x + 2 + (s.courtesy ? s.courtesy.width : 0);
    });
    const width = Math.ceil(Math.max(...systems.map((s) => s.width)));
    let y = 4;
    let body = '';
    const layouts = systems.map((s, k) => {
      const out = M.eng.drawSystem(data, s, k, systems, { spec, opts, x0, braced, y });
      body += out.svg;
      y = out.bottom + (k === systems.length - 1 ? 6 : 16);
      return out;
    });
    const height = Math.ceil(y);
    return { svg: body, width, height, systems: layouts.length, tops: layouts.map((l) => l.tops), ids: data.ids, score: sc };
  }

  M.engrave = engrave;
  M.textWidth = textWidth;
  M.eng = Object.assign(M.eng || {}, { n, esc, headY, textWidth, TEXT, CLEF_WIDTH, CLEF_CHANGE, keyWidth, timeWidth, timeSvg, clefSvg, signatureSvg, signsSvg, newSignature });
})();
