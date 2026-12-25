/* ==========================================================================
   music-notation / marks — roman numerals and figured bass, fermata, accent
   and staccato, dynamics and hairpins, brackets, first and second endings and
   lyric hyphens and extenders. Used by draw.js through Study.music.marks.
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory, G = M.glyphs;
  const { n, textWidth, TEXT } = M.eng;
  const textSvg = (...a) => M.eng.textSvg(...a);
  const line = (...a) => M.eng.line(...a);

  // ---------- roman numerals and figured bass ----------
  const FIG = 10;                                    // size of a figure
  const figWidth = (s) => Math.max(7, textWidth(s, FIG) + 1.6);
  const columnWidth = (c) => Math.max(...c.map(figWidth));
  const DASH = 10;

  function measure(text) {
    const l = T.label(text);
    if (!l) return { l, width: textWidth(text, TEXT.roman) };
    const pre = l.key ? textWidth(l.key + ': ', TEXT.roman) : 0;
    const main = l.numeral ? textWidth(l.numeral, TEXT.roman) + 1 : 0;
    const mark = (l.mark === '°' || l.mark === 'ø' ? 7.4 : l.mark ? textWidth(l.mark, TEXT.roman) : 0) + (l.major7 ? textWidth(l.major7, TEXT.roman) : 0);
    const figs = l.columns.reduce((a, c) => a + columnWidth(c), 0) + Math.max(0, l.columns.length - 1) * DASH;
    const tail = l.applied ? textWidth('/' + l.applied, TEXT.roman) : 0;
    return { l, pre, main, mark, figs, tail, width: pre + main + mark + figs + tail };
  }
  const romanWidth = (text) => measure(text).width;

  /** "V65/V", "vii°7", "6/4-5/3" → SVG with stacked figures, centred on x with baseline y; { svg, width }. */
  function roman(text, x, y) {
    const m = measure(text), l = m.l;
    if (!l) return { svg: textSvg(text, x, y, 'mn-roman', TEXT.roman), width: m.width };
    let cx = x - m.width / 2, s = '';
    if (l.key) { s += textSvg(l.key.replace(/^([A-G])b/, '$1♭').replace('#', '♯') + ':', cx, y, 'mn-roman', TEXT.roman, 'start'); cx += m.pre; }
    if (l.numeral) {
      // next to a degree sign the numeral is set against it, so the estimate of its width leaves no gap
      const tight = l.mark === '°' || l.mark === 'ø';
      s += tight ? textSvg(l.numeral, cx + m.main - 1, y, 'mn-roman', TEXT.roman, 'end') : textSvg(l.numeral, cx, y, 'mn-roman', TEXT.roman, 'start');
      cx += m.main;
    }
    if (l.mark === '°' || l.mark === 'ø') s += G.at(cx - 0.4, y, G.quality(l.mark));
    else if (l.mark) s += textSvg(l.mark, cx, y, 'mn-roman', TEXT.roman, 'start');
    if (l.major7) s += textSvg(l.major7, cx + (l.mark ? 7.4 : 0), y, 'mn-roman', TEXT.roman, 'start');
    cx += m.mark;
    l.columns.forEach((col, k) => {
      if (k) { s += line(cx + 2, y - 3.5, cx + DASH - 2, y - 3.5, 'mn-dash', 1.1); cx += DASH; }
      // beside a numeral the figures hang as superscript and subscript; alone they read downwards from it
      const top = l.numeral ? (col.length > 1 ? y - 7 : y - 6) : y - (col.length > 1 ? 7 : 3);
      col.forEach((f, i) => { s += textSvg(f, cx, top + i * 9, 'mn-figure', FIG, 'start'); });
      cx += columnWidth(col);
    });
    if (l.applied) s += textSvg('/' + l.applied, cx, y, 'mn-roman', TEXT.roman, 'start');
    return { svg: s, width: m.width };
  }
  /** Room below the usual line needed by three or more stacked figures. */
  function extraDepth(events, key) {
    const rows = events.map((v) => { const l = v.e[key] && T.label(v.e[key]); return l ? Math.max(0, ...l.columns.map((c) => c.length)) : 0; });
    return Math.max(0, Math.max(0, ...rows) - 2) * 9;
  }

  // ---------- signs on notes ----------
  /** Where a fermata's lower edge sits (the second voice of two carries it below). */
  function fermataY(v) {
    if (v.two && v.voice === 1) return Math.max(48, (v.e.type === 'note' ? Math.max(v.low + 9, v.stemmed && !v.up ? v.stemEnd + 3 : 0) : 48));
    return Math.min(-7, v.e.type === 'note' ? Math.min(v.high - 9, v.stemmed && v.up ? v.stemEnd - 4 : 0) : -7);
  }
  function signs(v, p) {
    const e = v.e;
    let s = '';
    if (e.fermata) {
      const below = v.two && v.voice === 1, y = fermataY(v);
      s += '<g class="mn-fermata">' + G.at(v.x, y, G.fermata(), below ? -1 : 0) + '</g>';
      if (below) p.bottom = Math.max(p.bottom, y + 12);
    }
    if (e.type === 'note' && (e.staccato || e.accent)) {
      // on the side of the head away from the stem
      const dir = v.stemmed ? (v.up ? 1 : -1) : -1;
      let y = dir > 0 ? v.low + 10 : v.high - 10;
      if (y % 10 === 0 && y >= 0 && y <= 40) y += dir * 5;
      if (e.staccato) { s += '<g class="mn-staccato">' + G.dot(v.x, y, 1.9) + '</g>'; y += dir * 8; }
      if (e.accent) s += '<g class="mn-accent">' + G.at(v.x, y + dir, G.accent()) + '</g>';
    }
    if (e.dynamic && p.dynY !== undefined) s += '<g class="mn-dynamic" data-level="' + e.dynamic + '">' + G.at(v.x, p.dynY, G.dynamic(e.dynamic)) + '</g>';
    return s;
  }

  const onStaff = (data, si) => data.voices.filter((list) => list.length && list[0].staff === si);
  const inOrder = (data, si) => onStaff(data, si).reduce((a, l) => a.concat(l), []).sort((a, b) => a.id - b.id);

  function hairpins(data, sys, si, p) {
    if (p.dynY === undefined) return '';
    let s = '';
    onStaff(data, si).forEach((list) => {
      let open = null;
      list.forEach((v) => {
        if (open && (v.e.hairpinEnd || v.e.dynamic || v.e.hairpin)) { s += wedge(open, v, v.e.hairpinEnd); open = null; }
        if (v.e.hairpin) open = v;
      });
      if (open) s += wedge(open, list[list.length - 1], true);
    });
    function wedge(a, b, through) {
      if (b.system < sys.index || a.system > sys.index) return '';
      const x1 = a.system === sys.index ? a.x + (a.e.dynamic ? G.dynamicWidth(a.e.dynamic) / 2 + 3 : -4) : sys.bars[0].inner;
      let x2 = b.system === sys.index ? (through ? b.x + 8 : b.x - (b.e.dynamic ? G.dynamicWidth(b.e.dynamic) / 2 + 4 : 8)) : sys.right - 3;
      x2 = Math.max(x2, x1 + 12);
      const up = a.e.hairpin === '<';
      const open1 = up ? 0 : 4.5, open2 = up ? 4.5 : 0, y = p.dynY;
      return line(x1, y - open1, x2, y - open2, 'mn-hairpin', 1.1) + line(x1, y + open1, x2, y + open2, 'mn-hairpin', 1.1);
    }
    return s;
  }

  /** Hyphens between the syllables of a word and extender lines under a held one, per verse. */
  function lyricLines(data, sys, si, p) {
    if (p.lyricY === undefined) return '';
    let s = '';
    onStaff(data, si).forEach((list) => {
      const verses = Math.max(0, ...list.map((v) => (v.e.lyrics ? v.e.lyrics.length : 0)));
      for (let k = 0; k < verses; k++) {
        const text = (v) => (v.e.lyrics && v.e.lyrics[k]) || '';
        list.forEach((v, i) => {
          const m = /^(.+?)([-_])$/.exec(text(v));
          if (!m) return;
          let j = i + 1;
          while (j < list.length && !text(list[j])) j++;
          const next = list[j], last = list[j - 1];
          const y = p.lyricY + k * 15;
          const half = (u) => textWidth(text(u).replace(/(.)[-_]$/, '$1'), TEXT.lyric) / 2;
          const from = v.system === sys.index ? v.x + half(v) + 2 : sys.bars[0].inner;
          if (m[2] === '-') {
            if (!next || v.system > sys.index || next.system < sys.index) return;
            const to = next.system === sys.index ? next.x - half(next) - 2 : sys.right - 4;
            // one hyphen on the line where the syllable is, centred in the space
            if (v.system !== sys.index && next.system !== sys.index) return;
            const mid = (from + to) / 2, w = Math.max(2, Math.min(6, to - from));
            if (v.system === sys.index || to - from > 8) s += line(mid - w / 2, y - 4, mid + w / 2, y - 4, 'mn-hyphen', 1);
          } else {
            if (v.system > sys.index || last.system < sys.index) return;
            const to = last.system === sys.index ? last.x + 5 : sys.right - 3;
            if (to - from > 3) s += line(from, y, to, y, 'mn-extender', 0.9);
          }
        });
      }
    });
    return s;
  }

  // ---------- brackets over a phrase ----------
  /** The brackets of one staff that touch this line: [{ a, b, label, depth }]. */
  function spanList(data, si) {
    const out = [];
    onStaff(data, si).forEach((list) => {
      const open = [];
      list.forEach((v) => {
        (v.e.spanStart || []).forEach((label) => open.push({ a: v, label }));
        for (let c = 0; c < (v.e.spanEnd || 0); c++) { const s = open.pop(); s.b = v; out.push(s); }
      });
    });
    // inner brackets sit nearer the staff
    out.forEach((s) => { s.depth = out.filter((o) => o !== s && o.a.id >= s.a.id && o.b.id <= s.b.id && (o.a.id > s.a.id || o.b.id < s.b.id)).reduce((d, o) => Math.max(d, (o.depth || 0) + 1), 0); });
    out.sort((x, y) => (x.b.id - x.a.id) - (y.b.id - y.a.id));
    out.forEach((s) => { s.depth = out.filter((o) => o !== s && o.a.id >= s.a.id && o.b.id <= s.b.id && out.indexOf(o) < out.indexOf(s)).reduce((d, o) => Math.max(d, o.depth + 1), 0); });
    return out;
  }
  /** Draw them into p.over and raise p.top. */
  function spans(data, sys, si, p) {
    const here = spanList(data, si).filter((s) => s.a.system <= sys.index && s.b.system >= sys.index);
    if (!here.length) return;
    const base = p.top - 4;
    here.forEach((s) => {
      const y = base - s.depth * 20;
      const starts = s.a.system === sys.index, ends = s.b.system === sys.index;
      const x1 = starts ? s.a.x - 7 : sys.bars[0].inner - 4, x2 = ends ? s.b.x + 9 : sys.right - 2;
      let svg = line(x1, y, x2, y, 'mn-span', 1.2);
      if (starts) svg += line(x1, y, x1, y + 7, 'mn-span', 1.2);
      if (ends) svg += line(x2, y, x2, y + 7, 'mn-span', 1.2);
      if (starts && s.label) svg += textSvg(s.label, x1 + 4, y - 4, 'mn-span-label', TEXT.span, 'start');
      p.over += svg;
      p.top = Math.min(p.top, y - 18);
    });
  }

  // ---------- first and second endings ----------
  function voltas(data, sys, y) {
    let s = '';
    let x1 = null;
    sys.bars.forEach((b, i) => {
      const v = b.meta.volta;
      if (!v) return;
      if (x1 === null) x1 = b.x + 2;
      // one bracket over the whole ending: draw it at its last bar on this line
      if (!v.to && sys.bars[i + 1]) return;
      const x2 = b.x + b.width - 2;
      const starts = sys.bars.slice(0, i + 1).find((o) => o.meta.volta && o.meta.volta.from && o.x + 2 === x1);
      s += line(x1, y, x2, y, 'mn-volta', 1.2);
      if (starts) s += line(x1, y, x1, y + 14, 'mn-volta', 1.2) + textSvg(v.nums.join(', ') + '.', x1 + 5, y + 12, 'mn-volta-label', TEXT.volta, 'start');
      if (v.to && b.meta.bar === ':|') s += line(x2, y, x2, y + 14, 'mn-volta', 1.2);
      x1 = null;
    });
    return s;
  }

  M.marks = { roman, romanWidth, extraDepth, fermataY, signs, hairpins, lyricLines, spans, voltas };
})();
