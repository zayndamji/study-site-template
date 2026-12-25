/* ==========================================================================
   music-notation / audio — Web Audio synthesis (no samples). Sound starts only
   from a user gesture, one player at a time, and stops when the page is hidden.
   API: Study.music.timeline(spec, opts) → { events, clicks, length }   (pure)
        Study.music.audio = { supported(), play(timeline, o), stop(), playing() }
   ========================================================================== */
(function () {
  'use strict';
  const M = (Study.music = Study.music || {});
  const T = M.theory;

  /** The order bars are played in, following repeat signs (each repeat once). */
  function barOrder(meta) {
    const order = [];
    let start = 0, i = 0;
    const done = new Set();
    while (i < meta.length) {
      if (meta[i].start) start = i;
      order.push(i);
      if (meta[i].bar === ':|' && !done.has(i)) { done.add(i); i = start; continue; }
      if (meta[i].bar === ':|') start = i + 1;
      i++;
    }
    return order;
  }

  /**
   * Seconds-based schedule of a score. opts: { tempo (beats per minute; the beat is the
   * metre's: a quarter, a dotted quarter in 6/8 …), a4, temperament, tonic, countIn, held }.
   * countIn: bars of clicks before the music, which then keep going under it. held: a frequency at
   * which notes without a pitch sound for their full length (a click cannot tell a half from a quarter).
   * Written ids match the data-ev ids of the engraving; ties are joined into one sound.
   */
  function timeline(spec, opts) {
    opts = opts || {};
    spec = M.parse.expand(spec);
    const sc = M.parse.score(spec);
    const tempo = Number(spec.tempo || opts.tempo) || 96;
    const beat = sc.time ? sc.time.beat : T.WHOLE / 4;
    const sec = (ticks) => ticks / beat * 60 / tempo;
    const tonic = spec.tonic || opts.tonic || T.spell(sc.key.tonic, false);
    const tune = { a4: spec.a4 || opts.a4, temperament: spec.temperament || opts.temperament, tonic };
    const voices = [];
    let id = 0;
    sc.staves.forEach((st) => st.voices.forEach((v) => {
      voices.push({ clef: st.clef, bars: v.bars.map((b) => b.events.map((e) => ({ e, id: id++ }))) });
    }));
    const order = barOrder(sc.meta);
    const barLength = sc.meta.map((m, i) => Math.max(0, ...voices.map((v) => (v.bars[i] || []).reduce((a, x) => a + x.e.ticks, 0))));
    const events = [], clicks = [];
    let at = 0;
    const open = voices.map(() => new Map());        // tied notes still sounding, per voice
    order.forEach((bi) => {
      voices.forEach((v, vi) => {
        let t = at;
        (v.bars[bi] || []).forEach(({ e, id }) => {
          const notes = [];
          const next = new Map();
          if (e.type === 'note') {
            e.pitches.forEach((p) => {
              const key = p.x ? 'x' : T.spell(p);
              const held = open[vi].get(key);
              if (held) { held.dur += sec(e.ticks); held.ids.push({ id, from: sec(t), to: sec(t + e.ticks) }); }
              if (!held) {
                const n = { start: sec(t), dur: sec(e.ticks), freq: p.x ? opts.held || null : T.frequency(p, tune), ids: [{ id, from: sec(t), to: sec(t + e.ticks) }] };
                events.push(n);
                notes.push(n);
                if (e.tie) next.set(key, n);
              } else if (e.tie) next.set(key, held);
            });
          }
          open[vi] = next;
          t += e.ticks;
        });
      });
      const time = sc.meta[bi].time;
      const step = time ? time.beat : T.WHOLE / 4;
      // a short first bar is a pickup: its clicks count from the end of a full bar
      const offset = time && barLength[bi] < time.length && bi === 0 ? time.length - barLength[bi] : 0;
      for (let t = 0; t < barLength[bi] + offset; t += step) if (t >= offset) clicks.push({ start: sec(at + t - offset), accent: t === 0 });
      at += barLength[bi];
    });
    if (opts.countIn && sc.time) {
      const lead = sec(sc.time.length * opts.countIn);
      events.forEach((n) => { n.start += lead; n.ids.forEach((x) => { x.from += lead; x.to += lead; }); });
      clicks.forEach((c) => { c.start += lead; });
      const before = [];
      for (let t = 0; t < sc.time.length * opts.countIn; t += sc.time.beat) before.push({ start: sec(t), accent: t % sc.time.length === 0 });
      return { events, clicks: before.concat(clicks), length: lead + sec(at), tempo, countIn: lead };
    }
    return { events, clicks, length: sec(at), tempo, countIn: 0 };
  }

  // ---------- playback ----------
  let ctx = null, current = null;
  const AC = () => window.AudioContext || window.webkitAudioContext;
  const supported = () => !!AC();

  function tone(out, freq, start, dur) {
    const env = ctx.createGain();
    env.connect(out);
    const end = start + Math.max(0.06, dur);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(0.22, start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.11, start + Math.min(0.35, dur * 0.8));
    env.gain.setValueAtTime(0.11, Math.max(start + 0.02, end - 0.07));
    env.gain.linearRampToValueAtTime(0.0001, end);
    [[1, 'triangle', 1], [2, 'sine', 0.22], [3, 'sine', 0.08]].forEach(([mult, type, level]) => {
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq * mult;
      g.gain.value = level;
      osc.connect(g); g.connect(env);
      osc.start(start); osc.stop(end + 0.02);
    });
  }
  function click(out, start, freq, level) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(level, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.05);
    osc.connect(g); g.connect(out);
    osc.start(start); osc.stop(start + 0.06);
  }

  /** The largest number of notes sounding together. */
  function mostAtOnce(events) {
    return Math.max(1, ...events.map((n) => events.filter((m) => m.start <= n.start && n.start < m.start + m.dur).length));
  }

  function stop() {
    const p = current;
    if (!p) return;
    current = null;
    clearInterval(p.timer);
    try { p.master.disconnect(); } catch (e) { /* already gone */ }
    p.lit.forEach((id) => p.onNote && p.onNote(id, false));
    if (p.onEnd) p.onEnd();
  }

  /**
   * o: { volume 0..1, metronome, onNote(id, on), onEnd() }. Call from a click or key handler.
   * Returns false when the browser has no audio.
   */
  function play(line, o) {
    o = o || {};
    stop();
    if (!supported()) return false;
    try {
      ctx = ctx || new (AC())();
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { return false; }
    const master = ctx.createGain();
    // one note peaks near 0.2, so more than about four at once would clip at full volume
    master.gain.value = (o.volume === undefined ? 0.7 : o.volume) * Math.min(1, 4.5 / mostAtOnce(line.events));
    master.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.08;
    line.events.forEach((n) => {
      if (n.freq) tone(master, n.freq, t0 + n.start, n.dur);
      else click(master, t0 + n.start, 620, 0.35);
    });
    if (o.metronome || line.countIn) line.clicks.forEach((c) => click(master, t0 + c.start, c.accent ? 1800 : 1200, c.accent ? 0.16 : 0.09));
    const marks = [];
    line.events.forEach((n) => marks.push(...n.ids));
    const p = current = { master, lit: new Set(), onNote: o.onNote, onEnd: o.onEnd };
    p.timer = setInterval(() => {
      const t = ctx.currentTime - t0;
      if (t > line.length + 0.15) { stop(); return; }
      const on = new Set(marks.filter((m) => t >= m.from && t < m.to).map((m) => m.id));
      if (!p.onNote) return;
      p.lit.forEach((id) => { if (!on.has(id)) p.onNote(id, false); });
      on.forEach((id) => { if (!p.lit.has(id)) p.onNote(id, true); });
      p.lit = on;
    }, 25);
    return true;
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', stop);
  }

  M.barOrder = barOrder;
  M.timeline = timeline;
  M.audio = { supported, play, stop, mostAtOnce, playing: () => !!current };
})();
