/* ==========================================================================
   music-notation / draw — one line (system) of an engraved score as SVG.
   Used by engrave.js through Study.music.eng.drawSystem.
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory, G = M.glyphs;
  const { n, esc, TEXT, CLEF_CHANGE, keyWidth, timeSvg, clefSvg, signatureSvg, signsSvg, newSignature } = M.eng;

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
      const y = ev.two ? (ev.apart ? (ev.voice === 0 ? 0 : 40) : (ev.voice === 0 ? 10 : 30)) : 20;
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

  /** A clef at three quarters size, for a change inside a line or at its end. */
  function smallClef(clef, x) {
    const y = { bass: 10, alto: 20, tenor: 10 }[clef] === undefined ? 30 : { bass: 10, alto: 20, tenor: 10 }[clef];
    return '<g transform="translate(' + n(x) + ' ' + y + ') scale(.75) translate(0 ' + -y + ')">' + clefSvg(clef, 0) + '</g>';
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
      if (st.clef === 'tenor') p.top = -12;   // the C clef reaches above a tenor staff
      if (st.lines === 1) { p.top = 2; p.bottom = 40; }
      const see = (y) => { p.top = Math.min(p.top, y); p.bottom = Math.max(p.bottom, y); };
      mine.forEach((v) => {
        if (v.clefChange || v.clef !== st.clef) { see(v.clef === 'bass' || v.clef === 'alto' ? -2 : -14); if (v.clef === 'treble' || v.clef === 'treble-8') see(62); }
        if (v.e.type !== 'note') { if (v.two) { see(v.apart ? -15 : -2); see(v.apart ? 55 : 46); } return; }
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
    parts.forEach((p, si) => {
      if (opts.minTop !== undefined) p.top = Math.min(p.top, opts.minTop);
      if (opts.minBottom !== undefined) p.bottom = Math.max(p.bottom, opts.minBottom);
      const has = (f) => p.mine.some(f);
      if (has((v) => v.e.fermata)) p.top = Math.min(p.top, Math.min(...p.mine.filter((v) => v.e.fermata).map((v) => M.marks.fermataY(v))) - 12);
      if (has((v) => v.e.finger)) { p.fingerY = p.top - 5; p.top = p.fingerY - 10; }
      if (has((v) => v.e.note)) { p.nctY = p.top - 5; p.top = p.nctY - 10; }
      if (has((v) => v.e.chord)) { p.chordY = p.top - 6; p.top = p.chordY - 13; }
      if (has((v) => v.name)) { p.nameY = p.bottom + 14; p.bottom = p.nameY + 3; }
      if (spec.counts && has((v) => v.e.type === 'note' || v.e.type === 'rest')) { p.countY = p.bottom + 15; p.bottom = p.countY + 3; }
      if (has((v) => v.e.dynamic || v.e.hairpin || v.e.hairpinEnd)) { p.dynY = p.bottom + 12; p.bottom = p.dynY + 6; }
      const verses = Math.max(0, ...p.mine.map((v) => (v.e.lyrics ? v.e.lyrics.length : 0)));
      if (verses) { p.lyricY = p.bottom + 15; p.bottom = p.lyricY + 4 + (verses - 1) * 15; }
      if (has((v) => v.e.roman)) { p.romanY = p.bottom + 21; p.bottom = p.romanY + 5 + M.marks.extraDepth(p.mine, 'roman'); }
      if (has((v) => v.e.roman2)) { p.roman2Y = p.bottom + 19; p.bottom = p.roman2Y + 5 + M.marks.extraDepth(p.mine, 'roman2'); }
      M.marks.spans(data, sys, si, p);
    });
    if (spec.barNumbers !== false && sys.from > 0 && parts[0].chordY === undefined) parts[0].top = Math.min(parts[0].top, -18);
    // first and second endings sit above everything on the top staff
    let voltaY = null;
    if (sys.bars.some((b) => b.meta.volta)) { voltaY = parts[0].top - 8; parts[0].top = voltaY - 14; }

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
    const c = sys.courtesy;
    sc.staves.forEach((st, si) => {
      const p = parts[si];
      let g = lineYs(st).map((ly) => line(x0, ly, sys.right + (c ? c.width : 0), ly, 'mn-line', 1)).join('');
      let x = x0 + 4;
      const clef = sys.clefs[si];
      g += clefSvg(clef, x);
      x += sys.clefW;
      const meta = first.meta;
      g += signatureSvg(clef, meta.key.fifths, x, 0);
      x += keyWidth(meta.key.fifths);
      if (opts.signs) { g += signsSvg(clef, opts.signs, x); x += opts.signs.length * 11 + 8; }
      if (meta.time && (sys.from === 0 || meta.newTime)) g += timeSvg(meta.time, x, st.lines);
      const clefNow = (bar, t) => data.clefAt(st, bar, t);
      sys.bars.forEach((b, bi) => {
        let bx = b.x;
        if (b.meta.start) { g += G.dot(bx + 9, 15, 2.2) + G.dot(bx + 9, 25, 2.2); bx += 12; }
        if (bi && newSignature(b.meta)) { g += signatureSvg(clefNow(sys.from + bi, 0), b.meta.key.fifths, bx + 4, b.meta.oldFifths); bx += keyWidth(b.meta.key.fifths || b.meta.oldFifths) + 6; }
        if (bi && b.meta.newTime) g += timeSvg(b.meta.time, bx + 4, st.lines);
        if (b.meta.bar === ':|') { const e = b.x + b.width; g += G.dot(e - 10, 15, 2.2) + G.dot(e - 10, 25, 2.2); }
      });
      // announce the next line's clef, key or time after the last barline
      if (c) {
        let cx = sys.right + 2;
        if (c.clefs) { if (c.clefs[si]) g += smallClef(c.clefs[si], cx); cx += CLEF_CHANGE; }
        if (c.key) { g += signatureSvg(data.clefAt(st, sys.to, 0), c.meta.key.fifths, cx + 2, c.meta.oldFifths); cx += keyWidth(c.meta.key.fifths || c.meta.oldFifths) + 6; }
        if (c.time) g += timeSvg(c.time, cx + 2, st.lines);
      }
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
    if (spec.barNumbers !== false && sys.from > 0 && first.number) s += textSvg(first.number, x0 + 2, topY - 6, 'mn-barno', 10, 'start');
    if (voltaY !== null) s += M.marks.voltas(data, sys, parts[0].y + voltaY);

    // notes, beams, curves, text
    parts.forEach((p, si) => {
      let g = '';
      p.mine.forEach((v) => {
        const e = v.e;
        let inner = noteSvg(v);
        const hy = e.type === 'note' ? [v.high - 10, v.low + 10] : [6, 34];
        const halo = '<rect class="mn-halo" x="' + n(v.x - v.left - 2) + '" y="' + n(hy[0] - 1) + '" width="' + n(v.left + Math.max(v.headRight, v.hw || 7) + 4) + '" height="' + n(hy[1] - hy[0] + 2) + '" rx="6"/>';
        // a small clef in front of the note where the staff changes clef (the line's own clef covers its first note)
        if (v.clefChange && !(v.t === 0 && v.bar === sys.from)) inner += smallClef(v.clefChange, v.x - v.left - CLEF_CHANGE);
        inner += M.marks.signs(v, p);
        if (p.fingerY !== undefined && e.finger) inner += textSvg(e.finger, v.x, p.fingerY, 'mn-finger', TEXT.finger);
        if (p.nctY !== undefined && e.note) inner += textSvg(e.note, v.x, p.nctY, 'mn-nct', TEXT.note);
        if (p.chordY !== undefined && e.chord) inner += textSvg(chordText(e.chord), v.x, p.chordY, 'mn-chord', TEXT.chord);
        if (p.nameY !== undefined && v.name) inner += textSvg(v.name, v.x, p.nameY, 'mn-name', TEXT.name);
        if (p.countY !== undefined) inner += textSvg(countLabel(v, opts), v.x, p.countY, 'mn-count' + (e.type === 'rest' ? ' mn-count-rest' : ''), TEXT.count);
        if (p.lyricY !== undefined && e.lyrics) e.lyrics.forEach((l, k) => { const t = l.replace(/(.)[-_]$/, '$1'); if (t) inner += textSvg(t, v.x, p.lyricY + k * 15, 'mn-lyric', TEXT.lyric); });
        if (p.romanY !== undefined && e.roman) inner += M.marks.roman(e.roman, v.x, p.romanY).svg;
        if (p.roman2Y !== undefined && e.roman2) inner += M.marks.roman(e.roman2, v.x, p.roman2Y).svg;
        g += '<g class="mn-ev' + (e.highlight ? ' mn-hl' : '') + '" data-ev="' + v.id + '">' + halo + inner + '</g>';
      });
      beamList.filter((b) => b.notes[0].staff === si).forEach((b) => { g += '<g class="mn-beam">' + beamSvg(b) + '</g>'; });
      s += '<g transform="translate(0 ' + n(p.y) + ')">' + g + p.over + M.marks.hairpins(data, sys, si, p) + M.marks.lyricLines(data, sys, si, p) + '</g>';
    });
    return { svg: s + '</g>', bottom, tops: parts.map((p) => p.y) };
  }

  const chordText = (s) => s.replace(/(^|\/)([A-G])b/g, '$1$2♭').replace(/(^|\/)([A-G])#/g, '$1$2♯');
  function textSvg(text, x, y, cls, size, anchor) {
    return '<text class="' + cls + '" x="' + n(x) + '" y="' + n(y) + '" font-size="' + size + '" text-anchor="' + (anchor || 'middle') + '" fill="currentColor">' + esc(text) + '</text>';
  }

  const countLabel = (v, opts) => T.countAt(v.t + (v.offset || 0), v.time, opts.countWords);

  Object.assign(M.eng, { drawSystem, line, textSvg, curve, stemX });
})();
