/* ==========================================================================
   signals (3/3): the widgets.
   Markup: div.widget.sig holding a .lbl and a JSON script (type application/json)
   with { "kind": "wave" | "spectrum" | "response" | "timing" | "convolve" | "function", … }.
   API: Study.signals.mount(host, spec?) (plus the pure maths of signals-math.js).

   A kind returns { draw(view) }. draw() appends plots to view.panes and describes
   one or more cursor groups; the frame here gives each group a slider (mouse,
   touch and keyboard), a readout and pointer handling on its plots.
   ========================================================================== */
(function () {
  'use strict';
  const S = Study.signals;
  const O = Study.options('signals');
  const t = (key, vals) => S.fill(O[key] === undefined ? '' : O[key], vals || {});
  const h = (...a) => Study.h(...a);
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const si = (v, unit, d) => S.formatSI(v, unit, d || 3, O.locale);
  const sec = () => O.secondUnit, hz = () => O.hzUnit;
  const join = (list) => list.join(O.listJoin);
  const linspace = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  const nearestIndex = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
  const seriesCls = (i) => 'sig-s' + ((i % 4) + 1);

  /** y range covering the values, with zero in view and a little headroom. */
  function yRange(values, fixed) {
    if (fixed) return fixed;
    let lo = 0, hi = 0;
    values.forEach((v) => { if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } });
    if (hi - lo <= 0) hi = 1;
    const pad = (hi - lo) * 0.08;
    return [lo < 0 ? lo - pad : 0, hi > 0 ? hi + pad : 0];
  }

  function legend(items) {
    const ul = h('ul', { class: 'sig-legend', role: 'list' });
    items.forEach((it) => {
      const sw = S.el('svg', { class: 'sig-swatch', width: 30, height: 12, viewBox: '0 0 30 12', 'aria-hidden': 'true' });
      S.el('line', { x1: 0, x2: 30, y1: 6, y2: 6, class: 'sig-line ' + it.cls }, sw);
      if (it.shape !== undefined) {
        const P = S.el('g', {}, sw);
        const k = 'sig-mark ' + it.cls;
        if (it.shape % 4 === 1) S.el('rect', { x: 11.5, y: 2.5, width: 7, height: 7, class: k }, P);
        else if (it.shape % 4 === 2) S.el('path', { d: 'M15 1L20 10L10 10Z', class: k }, P);
        else if (it.shape % 4 === 3) S.el('path', { d: 'M15 1L20 6L15 11L10 6Z', class: k }, P);
        else S.el('circle', { cx: 15, cy: 6, r: 3.6, class: k }, P);
      }
      ul.append(h('li', null, sw, h('span', { text: it.label })));
    });
    return ul;
  }

  const paramScope = (params) => params.reduce((o, p) => { o[p.name] = p.now; return o; }, {});

  // ---------- wave ----------
  function wave(spec) {
    const defs = spec.signals || [spec.signal];
    const discrete = spec.mode === 'discrete';
    const indexed = discrete && spec.fs === undefined;
    return {
      draw(view) {
        const scope = paramScope(view.params);
        const fs = discrete && !indexed ? S.val(spec.fs, scope) : undefined;
        const sigs = defs.map((d) => S.signal(d, { params: scope, fs }));
        let range = spec.t;
        if (!range) {
          const d = defs[0] || {};
          const f = d.freq !== undefined ? S.val(d.freq, scope) : d.period !== undefined ? 1 / S.val(d.period, scope) : 0;
          range = indexed ? [0, 20] : f > 0 ? [0, 3 / f] : [0, 1];
        }
        range = range.map((v) => S.val(v, scope));
        const series = sigs.map((s, i) => ({ s, label: (defs[i] && defs[i].label) || (sigs.length > 1 ? t('signalName', { n: i + 1 }) : spec.yLabel || t('ampLabel')), cls: seriesCls(i), shape: i }));
        if (spec.sum && sigs.length > 1) {
          const all = S.signal({ type: 'sum', terms: defs }, { params: scope, fs });
          series.push({ s: all, label: t('sumLabel'), cls: 'sig-sum', shape: series.length });
        }
        const xs = discrete ? [] : linspace(range[0], range[1], Math.round(Math.max(900, view.width * 3)));
        if (discrete) {
          const k0 = Math.ceil(range[0] * (fs || 1) - 1e-9), k1 = Math.floor(range[1] * (fs || 1) + 1e-9);
          for (let k = k0; k <= Math.min(k1, k0 + 600); k++) xs.push(k / (fs || 1));
        }
        series.forEach((it) => { it.y = xs.map((x) => it.s.f(x)); });
        // rounding noise (sin(2π·k) is not exactly 0) reads as zero
        const scale = Math.max(0, ...series.map((it) => Math.max(0, ...it.y.map((v) => (isNum(v) ? Math.abs(v) : 0)))));
        const snap = (v) => (Math.abs(v) < scale * 1e-9 ? 0 : v);
        const unit = spec.yUnit || '';
        const xunit = indexed ? '' : spec.tUnit !== undefined ? spec.tUnit : sec();
        const xname = spec.xLabel || (indexed ? t('indexLabel') : t('timeLabel'));
        const all = [];
        series.forEach((it) => { all.push(...it.y, ...it.s.impulses.map((m) => m.w)); });
        const pad = discrete ? 0.5 / (fs || 1) : 0; // keeps the end stems off the axes
        const P = view.pane({ height: spec.height || O.height, x: [range[0] - pad, range[1] + pad], y: yRange(all, spec.y), title: spec.yLabel || t('ampLabel'), yunit: unit, xname, xunit, integer: indexed });
        series.forEach((it, i) => {
          if (discrete) {
            const dx = (i - (series.length - 1) / 2) * Math.min(5, 30 / Math.max(1, series.length));
            xs.forEach((x, k) => {
              const imp = it.s.impulses.filter((m) => Math.abs(m.t - x) < 0.5 / (fs || 1)).reduce((a, m) => a + m.w, 0);
              it.y[k] += imp;
              if (isNum(it.y[k])) P.stem(x, it.y[k], it.shape, it.cls, null, series.length > 1 ? dx : 0);
            });
          } else {
            P.line(xs.map((x, k) => [x, it.y[k]]), it.cls);
            it.s.impulses.forEach((m) => P.arrow(m.t, m.w, it.cls));
            if (it.s.points) it.s.points.forEach(([x, y]) => P.marker(x, y, it.shape, it.cls));
          }
        });
        if (series.length > 1) view.add(legend(series.map((it) => ({ label: it.label, cls: it.cls, shape: discrete ? it.shape : undefined }))));
        return [{
          name: xname,
          domain: discrete ? { values: xs } : { lo: range[0], hi: range[1] },
          panes: [P],
          initial: spec.at !== undefined ? spec.at : (range[0] + range[1]) / 2,
          read(x) {
            const vals = series.map((it, i) => {
              const y = snap(discrete ? it.y[nearestIndex(xs, x)] : it.s.f(x));
              P.marker(x, y, it.shape, it.cls + ' big', P.top);
              return (series.length > 1 ? it.label + ' ' : '') + si(y, unit);
            });
            P.vline(x, 'sig-guide');
            return t('readAt', { x: indexed ? S.num(x, 6) : si(x, xunit, 4), name: xname, values: join(vals) });
          },
        }];
      },
    };
  }

  // ---------- spectrum ----------
  /** Cosine components [{f, amp, phase}] of sinusoid definitions, or null if there is anything else. */
  function components(defs, scope) {
    const out = [];
    for (const d of defs) {
      const type = d.type || 'sine';
      const amp = S.val(d.amp, scope, 1), offset = S.val(d.offset, scope, 0);
      if (offset) out.push({ f: 0, amp: offset, phase: 0 });
      if (type === 'sine' || type === 'cosine') {
        const f = d.freq !== undefined ? S.val(d.freq, scope) : d.period !== undefined ? 1 / S.val(d.period, scope) : 1;
        const phase = S.val(d.phase, scope, 0) - (type === 'sine' ? 90 : 0) - 360 * f * S.val(d.delay, scope, 0);
        out.push({ f, amp, phase });
      } else if (type === 'sum') {
        const inner = components(d.terms || [], scope);
        if (!inner) return null;
        inner.forEach((c) => out.push({ f: c.f, amp: c.amp * amp, phase: c.phase }));
      } else return null;
    }
    return out;
  }
  const cosAt = (c, x) => c.amp * Math.cos(2 * Math.PI * c.f * x + c.phase * Math.PI / 180);
  const wrap = (deg) => { const d = ((deg % 360) + 540) % 360 - 180; return d === -180 ? 180 : d; };

  function spectrum(spec) {
    const lines = spec.lines;
    const defs = spec.signals || (spec.signal ? [spec.signal] : []);
    return {
      draw(view) {
        const scope = paramScope(view.params);
        const unit = spec.yUnit || '';
        const db = spec.magnitude === 'db';
        const floor = spec.dbFloor || -80;
        const comps = lines
          ? lines.map((l) => ({ f: S.val(l.f, scope), amp: S.val(l.amp, scope, 1), phase: S.val(l.phase, scope, 0) }))
          : components(defs, scope);
        const fs = lines ? 0 : view.fs !== undefined ? view.fs : S.val(spec.fs, scope);
        const N = spec.n || O.fftLength;
        let X, f;
        if (!lines) {
          const sig = S.signal({ type: 'sum', terms: defs }, { params: scope, fs });
          f = sig.f;
          const samples = Array.from({ length: N }, (_, k) => f(k / fs));
          sig.impulses.forEach((m) => { const k = Math.round(m.t * fs); if (k >= 0 && k < N) samples[k] += m.w; });
          X = S.spectrum(samples, fs, view.window);
        } else {
          const sorted = comps.slice().sort((a, b) => a.f - b.f);
          X = { f: sorted.map((c) => c.f), amp: sorted.map((c) => Math.abs(c.amp)), phase: sorted.map((c) => wrap(c.phase + (c.amp < 0 ? 180 : 0))) };
          f = (x) => comps.reduce((a, c) => a + cosAt(c, x), 0);
        }
        const peak = Math.max(...X.amp, 1e-300);
        const mags = db ? X.amp.map((a) => Math.max(floor, 20 * Math.log10(a || 1e-300))) : X.amp;
        const visible = X.amp.map((a) => (db ? 20 * Math.log10(a || 1e-300) > floor : a > peak * 0.02));
        const positive = (comps || []).map((c) => Math.abs(c.f)).filter((v) => v > 0);
        const fr = spec.f ? spec.f.map((v) => S.val(v, scope))
          : lines ? [0, Math.max(...positive, 1) * 1.2]
            : spec.sampling ? [0, Math.max(Math.max(...positive, 0) * 1.15, S.val(spec.fs, scope) / 2)] : [0, fs / 2];
        let tr = spec.t ? spec.t.map((v) => S.val(v, scope)) : null;
        if (!tr) {
          const low = positive.length ? Math.min(...positive) : 0;
          tr = [0, low ? 3 / low : lines ? 1 : N / fs];
          if (!lines) tr[1] = Math.min(tr[1], N / fs);
        }

        // time pane
        const xs = linspace(tr[0], tr[1], Math.round(Math.max(900, view.width * 3)));
        const ys = xs.map(f);
        const apparent = spec.sampling ? comps.map((c) => ({ f: S.alias(c.f, fs), amp: c.amp, phase: c.phase, from: c.f })) : [];
        const aliased = apparent.filter((c) => c.f !== c.from);
        const ya = apparent.length && aliased.length ? xs.map((x) => apparent.reduce((a, c) => a + cosAt(c, x), 0)) : null;
        const P = view.pane({ height: spec.height || O.paneHeight, x: tr, y: yRange(ys.concat(ya || []), spec.y), title: t('timePane'), yunit: unit, xname: t('timeLabel'), xunit: sec() });
        P.line(xs.map((x, i) => [x, ys[i]]), 'sig-s1');
        const keys = [{ label: t('originalLabel'), cls: 'sig-s1' }];
        if (ya) { P.line(xs.map((x, i) => [x, ya[i]]), 'sig-s2'); keys.push({ label: t('apparentLabel'), cls: 'sig-s2' }); }
        if (spec.sampling) {
          for (let k = Math.ceil(tr[0] * fs - 1e-9); k <= tr[1] * fs + 1e-9 && k < 2000; k++) P.marker(k / fs, f(k / fs), 0, 'sig-ink');
          keys.push({ label: t('samplesLabel', { fs: si(fs, hz()) }), cls: 'sig-ink sig-none', shape: 0 });
        }

        // magnitude and phase panes
        const inRange = X.f.map((v, i) => i).filter((i) => X.f[i] >= fr[0] - 1e-9 && X.f[i] <= fr[1] + 1e-9);
        const top = Math.max(...mags);
        const M = view.pane({
          height: spec.height || O.paneHeight, x: fr, y: db ? [floor, Math.max(0, Math.ceil((top + 3) / 20) * 20)] : [0, Math.max(top, ...(spec.sampling ? comps.map((c) => Math.abs(c.amp)) : [])) * 1.12 || 1],
          title: t('spectrumPane'), yunit: db ? O.dbUnit : unit, xname: t('freqLabel'), xunit: hz(), baseBottom: db,
        });
        const stems = (P2, values, show) => inRange.forEach((i) => {
          if (!show(i)) return;
          if (db && P2 === M) { S.el('line', { x1: M.X(X.f[i]), x2: M.X(X.f[i]), y1: M.Y(floor), y2: M.Y(values[i]), class: 'sig-stem sig-s1' }, M.data); if (inRange.length <= 80) M.marker(X.f[i], values[i], 0, 'sig-s1'); }
          else if (inRange.length <= 80) P2.stem(X.f[i], values[i], 0, 'sig-s1');
          else S.el('line', { x1: P2.X(X.f[i]), x2: P2.X(X.f[i]), y1: P2.Y(0), y2: P2.Y(values[i]), class: 'sig-stem sig-s1' }, P2.data);
        });
        stems(M, mags, (i) => !db || visible[i]);
        if (spec.sampling) {
          if (fs / 2 <= fr[1]) M.vline(fs / 2, 'sig-limit', M.data);
          comps.forEach((c) => M.marker(Math.abs(c.f), db ? 20 * Math.log10(Math.abs(c.amp) || 1e-9) : Math.abs(c.amp), 3, 'sig-s2 hollow'));
          keys.push({ label: t('trueLabel'), cls: 'sig-s2 sig-none', shape: 3 }, { label: t('nyquistLabel'), cls: 'sig-limit' });
        }
        const panes = [M];
        let Q = null;
        if (spec.phase) {
          Q = view.pane({ height: Math.round((spec.height || O.paneHeight) * 0.85), x: fr, y: [-200, 200], degrees: true, title: t('phasePane'), yunit: O.degUnit, xname: t('freqLabel'), xunit: hz() });
          stems(Q, X.phase, (i) => visible[i]);
          panes.push(Q);
        }
        keys.push({ label: t('componentLabel'), cls: 'sig-s3' });
        view.add(legend(keys));

        if (spec.sampling) {
          const unique = aliased.filter((c, i) => aliased.findIndex((d) => d.from === c.from) === i);
          view.summary(unique.length
            ? join(unique.map((c) => t('aliasText', { f: si(Math.abs(c.from), hz()), fa: si(Math.abs(c.f), hz()), fs: si(fs, hz()) })))
            : t('aliasNone', { nyq: si(fs / 2, hz()) }));
        }
        const bins = inRange.map((i) => X.f[i]);
        const strongest = inRange.reduce((b, i) => (X.amp[i] > X.amp[b] ? i : b), inRange[0] || 0);
        return [{
          name: t('freqLabel'),
          domain: { values: bins.length ? bins : [0] },
          panes,
          initial: spec.at !== undefined ? S.val(spec.at, scope) : X.f[strongest],
          read(x) {
            const i = inRange[nearestIndex(bins, x)];
            if (i === undefined) return '';
            panes.forEach((p) => p.vline(X.f[i], 'sig-guide'));
            M.marker(X.f[i], Math.max(db ? floor : 0, mags[i]), 0, 'sig-s3 big', M.top);
            if (Q && visible[i]) Q.marker(X.f[i], X.phase[i], 0, 'sig-s3 big', Q.top);
            if (visible[i]) {
              const c = { f: X.f[i], amp: X.amp[i], phase: X.phase[i] };
              P.line(xs.map((u) => [u, cosAt(c, u)]), 'sig-s3', P.top);
            }
            return t('readSpectrum', {
              f: si(X.f[i], hz(), 4),
              a: db ? si(mags[i], O.dbUnit) : si(X.amp[i] < peak * 1e-9 ? 0 : X.amp[i], unit),
              p: visible[i] ? si(Math.round(X.phase[i] * 10) / 10, O.degUnit) : t('noPhase'),
            });
          },
        }];
      },
    };
  }

  // ---------- response ----------
  function response(spec) {
    const plots = spec.plots || ['magnitude', 'phase'];
    return {
      draw(view) {
        const scope = paramScope(view.params);
        const sys = S.tf(spec, scope);
        const z = sys.domain === 'z';
        const rad = (spec.freqUnit || O.freqUnit) === 'rad/s';
        const fUnit = rad ? O.radUnit : hz();
        const k = rad ? 1 : 2 * Math.PI; // display frequency → rad/s
        const corner = sys.poles.concat(sys.zeros).map((r) => (z ? 0 : Math.hypot(r[0], r[1]))).filter((v) => v > 0);
        let fr = spec.f ? spec.f.map((v) => S.val(v, scope)) : null;
        if (!fr) {
          if (z) { const nyq = sys.fs * Math.PI / k; fr = [spec.xScale === 'linear' ? 0 : nyq / 1000, nyq]; }
          else {
            const lo = corner.length ? Math.min(...corner) / k : 1, hi = corner.length ? Math.max(...corner) / k : 1;
            fr = [Math.pow(10, Math.floor(Math.log10(lo)) - 1), Math.pow(10, Math.ceil(Math.log10(hi)) + 1)];
          }
        }
        const xlog = spec.xScale !== 'linear';
        const n = 600;
        const fx = linspace(0, 1, n).map((u) => (xlog ? fr[0] * Math.pow(fr[1] / fr[0], u) : fr[0] + (fr[1] - fr[0]) * u));
        const H = fx.map((v) => sys.at(v * k));
        const groups = [], fPanes = [];
        const want = (p) => plots.indexOf(p) >= 0;
        const finite = H.map((v) => v.db).filter(isNum);
        const hiDb = finite.length ? Math.max(...finite) : 0, loDb = finite.length ? Math.min(...finite) : -1;
        let M = null, Q = null, Z = null;
        const fx0 = { x: fr, xlog, xname: rad ? t('angFreqLabel') : t('freqLabel'), xunit: fUnit };
        if (want('magnitude')) {
          let y = spec.db;
          if (!y) {
            const hi = Math.ceil((hiDb + 3) / 20) * 20;
            y = [Math.max(Math.floor(loDb / 20) * 20, hi - 100), hi];
            if (y[0] >= y[1]) y[0] = y[1] - 20;
          }
          M = view.pane(Object.assign({ height: spec.height || O.paneHeight, y, title: t('magPane'), yunit: O.dbUnit, baseBottom: true }, fx0));
          M.line(fx.map((v, i) => [v, H[i].db]), 'sig-s1');
          fPanes.push(M);
        }
        if (want('phase')) {
          const ph = H.map((v) => v.phase);
          let lo = Math.floor((Math.min(...ph) - 5) / 45) * 45, hi = Math.ceil((Math.max(...ph) + 5) / 45) * 45;
          if (hi - lo < 90) { lo -= 45; hi += 45; }
          Q = view.pane(Object.assign({ height: spec.height || O.paneHeight, y: [lo, hi], degrees: true, title: t('phaseRespPane'), yunit: O.degUnit }, fx0));
          // a jump of 180° (a root on the frequency axis) is drawn as a gap, not a slope
          const pts = [];
          fx.forEach((v, i) => { if (i && Math.abs(ph[i] - ph[i - 1]) > 120) pts.push([v, NaN]); pts.push([v, ph[i]]); });
          Q.line(pts, 'sig-s1');
          fPanes.push(Q);
        }
        (spec.marks || []).forEach((m) => { const v = S.val(m, scope); if (v >= fr[0] && v <= fr[1]) fPanes.forEach((p) => p.vline(v, 'sig-limit', p.data)); });

        if (want('pz')) Z = polePlot(view, sys);

        const stable = { stable: z ? 'stableZ' : 'stableS', marginal: 'marginalText', unstable: z ? 'unstableZ' : 'unstableS' }[sys.stability];
        const notes = [t(stable)];
        if (M && finite.length && hiDb - loDb > 3.0103) {
          const level = hiDb - 10 * Math.log10(2);
          const cross = [];
          for (let i = 1; i < fx.length && cross.length < 4; i++) {
            if ((H[i - 1].db - level) * (H[i].db - level) >= 0) continue;
            let a = fx[i - 1], b = fx[i];
            for (let j = 0; j < 40; j++) { const c = (a + b) / 2; if ((sys.at(c * k).db - level) * (H[i - 1].db - level) > 0) a = c; else b = c; }
            cross.push(si((a + b) / 2, fUnit));
          }
          if (cross.length) notes.push(t('bandwidthText', { f: join(cross) }));
        }

        if (fPanes.length || Z) {
          groups.push({
            name: fx0.xname,
            domain: { lo: fr[0], hi: fr[1], log: xlog },
            panes: fPanes,
            also: Z ? [Z.pane] : [],
            initial: spec.at !== undefined ? S.val(spec.at, scope) : corner.length ? corner[0] / k : Math.sqrt(fr[0] * fr[1]),
            read(v) {
              const r = sys.at(v * k);
              fPanes.forEach((p) => p.vline(v, 'sig-guide'));
              if (M) M.marker(v, r.db, 0, 'sig-s1 big', M.top);
              if (Q) Q.marker(v, r.phase, 0, 'sig-s1 big', Q.top);
              if (Z) Z.point(v * k);
              return t('readResponse', {
                f: si(v, fUnit), db: isNum(r.db) ? si(Math.round(r.db * 100) / 100, O.dbUnit) : S.num(r.db),
                gain: S.num(r.mag, 3, O.locale), phase: si(Math.round(r.phase * 10) / 10, O.degUnit),
              });
            },
          });
        }

        const kinds = ['step', 'impulse'].filter(want);
        if (kinds.length && !sys.proper) notes.push(t('improperText'));
        else if (kinds.length) {
          let T = spec.t ? S.val(spec.t[1], scope) : 0;
          let count = 500;
          if (z) {
            const radius = Math.max(0, ...sys.poles.map((r) => Math.hypot(r[0], r[1])));
            count = T ? Math.round(T * sys.fs) : radius > 0 && radius < 1 ? Math.min(120, Math.max(15, Math.ceil(Math.log(0.01) / Math.log(radius)))) : 30;
            count = Math.min(count, 1000); T = count / sys.fs;
          } else if (!T) {
            const decay = sys.poles.map((r) => Math.abs(r[0])).filter((v) => v > 1e-9);
            const size = sys.poles.map((r) => Math.hypot(r[0], r[1])).filter((v) => v > 1e-9);
            T = decay.length ? 6 / Math.min(...decay) : size.length ? 4 * 2 * Math.PI / Math.min(...size) : 10;
            if (size.length) T = Math.min(T, 40 * 2 * Math.PI / Math.min(...size));
          }
          const res = kinds.map((kind) => {
            const r = S.timeResponse(sys, kind, T, count);
            const title = t(kind === 'step' ? 'stepPane' : 'impulsePane');
            const P = view.pane({
              height: spec.height || O.paneHeight, x: [0, T], y: yRange(r.y.concat(r.direct ? [r.direct] : [])), title,
              yunit: spec.yUnit || '', xname: t('timeLabel'), xunit: sec(),
            });
            if (z) r.t.forEach((v, i) => P.stem(v, r.y[i], 0, 'sig-s1'));
            else P.line(r.t.map((v, i) => [v, r.y[i]]), 'sig-s1');
            if (r.direct) { P.arrow(0, r.direct, 'sig-s2'); notes.push(t('directText', { w: S.num(r.direct) })); }
            return { P, r, title };
          });
          groups.push({
            name: t('timeLabel'),
            domain: z ? { values: res[0].r.t } : { lo: 0, hi: T },
            panes: res.map((x) => x.P),
            initial: T / 4,
            read(v) {
              const vals = res.map((x) => {
                const i = nearestIndex(x.r.t, v);
                x.P.vline(x.r.t[i], 'sig-guide');
                x.P.marker(x.r.t[i], x.r.y[i], 0, 'sig-s1 big', x.P.top);
                return x.title + ' ' + si(x.r.y[i], spec.yUnit || '');
              });
              return t('readAt', { x: si(v, sec()), name: t('timeLabel'), values: join(vals) });
            },
          });
        }
        view.summary(notes.join(' '));
        return groups;
      },
    };
  }

  /** Pole-zero map with equal scales on both axes; the z plane shows the unit circle. */
  function polePlot(view, sys) {
    const z = sys.domain === 'z';
    const all = sys.poles.concat(sys.zeros);
    const m = Math.max(z ? 1 : 0, ...all.map((r) => Math.max(Math.abs(r[0]), Math.abs(r[1]))));
    const lim = (m || 1) * 1.25;
    const size = Math.min(320, view.width);
    // left margin fixed so that the plot area stays square
    const L = 52, R = 16, T = 30, B = 40;
    const P = view.pane({ width: size, height: size - L - R + T + B, left: L, x: [-lim, lim], y: [-lim, lim], title: t('pzPane'), yname: t('imLabel'), xname: t('reLabel'), xunit: '' });
    P.svg.classList.add('sig-square');
    P.vline(0, 'sig-axis', P.data);
    if (z) S.el('circle', { cx: P.X(0), cy: P.Y(0), r: P.X(1) - P.X(0), class: 'sig-circle' }, P.data);
    const mark = (list, isPole) => {
      const seen = [];
      list.forEach((r) => {
        const hit = seen.find((s) => Math.hypot(s.r[0] - r[0], s.r[1] - r[1]) < lim * 0.01);
        if (hit) hit.n++; else seen.push({ r, n: 1 });
      });
      seen.forEach(({ r, n }) => {
        const x = P.X(r[0]), y = P.Y(r[1]);
        if (isPole) S.el('path', { d: `M${x - 6} ${y - 6}L${x + 6} ${y + 6}M${x - 6} ${y + 6}L${x + 6} ${y - 6}`, class: 'sig-pole' }, P.data);
        else S.el('circle', { cx: x, cy: y, r: 6, class: 'sig-zero' }, P.data);
        if (n > 1) S.svgText(P.data, x + 8, y - 8, t('multiplicity', { n }), 'sig-note');
      });
    };
    mark(sys.zeros, false);
    mark(sys.poles, true);
    const fmt = (r) => (Math.abs(r[1]) < 1e-9 ? S.num(r[0]) : t('complexText', { re: S.num(r[0]), sign: r[1] < 0 ? '−' : '+', im: S.num(Math.abs(r[1])) }));
    view.add(h('p', { class: 'sig-roots', text: t('rootsText', { poles: join(sys.poles.map(fmt)) || t('noneText'), zeros: join(sys.zeros.map(fmt)) || t('noneText') }) }));
    return {
      pane: P,
      point(w) {
        const p = z ? [Math.cos(w / sys.fs), Math.sin(w / sys.fs)] : [0, w];
        if (Math.abs(p[0]) <= lim && Math.abs(p[1]) <= lim) P.marker(p[0], p[1], 1, 'sig-s3 big', P.top);
      },
    };
  }

  // ---------- timing ----------
  /** Expand a lane into segments [{from, to, v, label}] over `cols` columns. */
  function laneSegments(lane, cols) {
    const out = [];
    const push = (from, to, v, label) => {
      to = Math.min(to, cols);
      if (to - from <= 1e-9) return;
      const last = out[out.length - 1];
      if (last && last.v === v && last.label === label && Math.abs(last.to - from) < 1e-9 && v !== 'bus') last.to = to;
      else out.push({ from, to, v, label });
    };
    if (lane.clock) {
      const period = lane.period || 1, duty = lane.duty || 0.5, first = lane.low ? '0' : '1';
      for (let at = (lane.at || 0); at < cols; at += period) {
        const split = lane.low ? 1 - duty : duty;
        push(at, at + period * split, first);
        push(at + period * split, at + period, first === '1' ? '0' : '1');
      }
    } else if (lane.bus) {
      const gap = lane.gap || 'z';
      let at = 0;
      lane.bus.slice().sort((a, b) => a.from - b.from).forEach((s) => {
        push(at, s.from, gap);
        push(s.from, s.to, 'bus', String(s.label === undefined ? '' : s.label));
        at = s.to;
      });
      push(at, cols, gap);
    } else {
      const width = lane.width || 1;
      let at = lane.at || 0, prev = 'x';
      String(lane.bits || '').replace(/[\s_|]/g, '').split('').forEach((c) => {
        const v = c === '.' ? prev : c.toLowerCase();
        push(at, at + width, v);
        prev = v;
        at += width;
      });
    }
    return out;
  }
  const laneColumns = (lane) => (lane.bus ? Math.max(0, ...lane.bus.map((s) => s.to))
    : lane.bits !== undefined ? (lane.at || 0) + String(lane.bits).replace(/[\s_|]/g, '').length * (lane.width || 1) : 0);
  const valueAt = (segs, c) => segs.find((s) => c >= s.from - 1e-9 && c < s.to - 1e-9);

  function timing(spec) {
    const cols = spec.cycles || Math.max(8, ...spec.lanes.map(laneColumns));
    const lanes = spec.lanes.map((l) => ({ name: l.name, segs: laneSegments(l, cols) }));
    return {
      draw(view) {
        const unit = spec.tUnit !== undefined ? spec.tUnit : sec();
        const per = spec.period;
        const where = (c) => (per ? si(c * per, unit, 4) : t('columnText', { n: S.num(c, 4) }));
        const nameW = Math.min(Math.round(view.width * 0.3), Math.max(...lanes.map((l) => l.name.length)) * 8 + 14);
        const colW = Math.max(spec.minColumn || O.minColumn, (view.width - nameW - 16) / cols);
        const rowH = 40, hi = 8, lo = 30, markers = spec.markers || [], arrows = spec.arrows || [];
        const top = markers.length ? 20 : 4;
        const W = Math.round(colW * cols + 16), H = top + rowH * lanes.length + 28;
        const X = (c) => 8 + c * colW;
        const summary = t('timingLabel', { lanes: join(lanes.map((l) => l.name)), n: cols });
        const names = S.el('svg', { class: 'sig-svg sig-names', width: nameW, height: H, viewBox: `0 0 ${nameW} ${H}`, 'aria-hidden': 'true' });
        lanes.forEach((l, i) => {
          const tx = S.svgText(names, nameW - 6, top + i * rowH + 24, l.name, 'sig-lane-name', 'end');
          const max = Math.floor((nameW - 8) / 7.5);
          if (l.name.length > max) tx.textContent = l.name.slice(0, Math.max(1, max - 1)) + '…';
        });
        const svg = S.el('svg', { class: 'sig-svg sig-timing', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': summary });
        const defs = S.el('defs', {}, svg);
        const hatch = 'sig-hatch-' + view.id, head = 'sig-head-' + view.id;
        const pat = S.el('pattern', { id: hatch, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
        S.el('line', { x1: 0, y1: 0, x2: 0, y2: 6, class: 'sig-hatch' }, pat);
        const mk = S.el('marker', { id: head, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
        S.el('path', { d: 'M0 0L10 5L0 10Z', class: 'sig-head' }, mk);
        const every = Math.max(1, Math.ceil(46 / colW));
        for (let c = 0; c <= cols; c++) {
          S.el('line', { x1: X(c), x2: X(c), y1: top, y2: H - 26, class: 'sig-grid' }, svg);
          if (c % every === 0) S.svgText(svg, X(c), H - 10, per ? S.num(c * per / Math.pow(10, S.exponent(cols * per, unit)), 4) : String(c), 'sig-tick', 'middle');
        }
        if (per) S.svgText(names, nameW - 6, H - 10, S.PREFIX[S.exponent(cols * per, unit)] + unit, 'sig-tick', 'end');
        const slant = Math.min(3, colW / 6);
        const level = (v) => (v === '1' ? hi : v === '0' ? lo : (hi + lo) / 2);
        lanes.forEach((lane, i) => {
          const g = S.el('g', { transform: `translate(0 ${top + i * rowH})` }, svg);
          lane.segs.forEach((s, j) => {
            const a = X(s.from), b = X(s.to), prev = lane.segs[j - 1], next = lane.segs[j + 1];
            const mid = (hi + lo) / 2;
            if (s.v === 'bus' || s.v === 'x') {
              const d = `M${a} ${mid}L${a + slant} ${hi}L${b - slant} ${hi}L${b} ${mid}L${b - slant} ${lo}L${a + slant} ${lo}Z`;
              if (s.v === 'x') S.el('path', { d, fill: `url(#${hatch})`, class: 'sig-wave-x' }, g);
              else {
                S.el('path', { d, class: 'sig-bus' }, g);
                const room = Math.floor((b - a - 6) / 7.5);
                const label = s.label.length > room ? (room > 1 ? s.label.slice(0, room - 1) + '…' : '') : s.label;
                const tx = S.svgText(g, (a + b) / 2, mid + 4, label, 'sig-bus-label', 'middle');
                S.el('title', {}, tx).textContent = s.label;
              }
              return;
            }
            const from = prev && (prev.v === '0' || prev.v === '1' || prev.v === 'z') ? level(prev.v) : level(s.v);
            const start = from !== level(s.v) ? `M${a - slant} ${from}L${a + slant} ${level(s.v)}` : `M${a} ${level(s.v)}`;
            const end = next && (next.v === 'x' || next.v === 'bus') ? b : next ? b - slant : b;
            S.el('path', { d: `${start}L${end} ${level(s.v)}`, class: 'sig-wave' + (s.v === 'z' ? ' z' : '') }, g);
          });
        });
        markers.forEach((m) => {
          S.el('line', { x1: X(m.at), x2: X(m.at), y1: top - 2, y2: H - 26, class: 'sig-limit' }, svg);
          S.svgText(svg, X(m.at), 12, m.label || '', 'sig-note', m.at >= cols - 0.5 ? 'end' : m.at <= 0.5 ? 'start' : 'middle');
        });
        const point = (ref) => {
          const i = lanes.findIndex((l) => l.name === ref[0]);
          return [X(ref[1]), top + i * rowH + (hi + lo) / 2];
        };
        arrows.forEach((ar) => {
          const [x1, y1] = point(ar.from), [x2, y2] = point(ar.to);
          const same = Math.abs(y1 - y2) < 1;
          const cx = (x1 + x2) / 2, cy = same ? y1 - 26 : (y1 + y2) / 2;
          S.el('path', { d: same ? `M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}` : `M${x1} ${y1}C${cx} ${y1} ${cx} ${y2} ${x2} ${y2}`, class: 'sig-arrow', 'marker-end': `url(#${head})` }, svg);
          if (ar.label) S.svgText(svg, cx, same ? y1 - 14 : cy + 4, ar.label, 'sig-note halo', 'middle');
        });
        const cursor = S.el('g', { class: 'sig-cursor' }, svg);
        const scroller = h('div', { class: 'sig-scroll', role: 'group', 'aria-label': summary }, svg);
        view.add(h('div', { class: 'sig-timing-row' }, names, scroller));
        if (arrows.length) view.add(h('ul', { class: 'sig-arrows' }, arrows.map((ar) => ar.label || '').map((label, i) => h('li', { text: t('arrowText', { label, from: arrows[i].from[0], a: where(arrows[i].from[1]), to: arrows[i].to[0], b: where(arrows[i].to[1]) }) }))));
        requestAnimationFrame(() => { if (scroller.scrollWidth > scroller.clientWidth + 1) scroller.setAttribute('tabindex', '0'); });
        const spoken = (s) => (!s ? t('unknownBit') : s.v === 'x' ? t('unknownBit') : s.v === 'z' ? t('highZ') : s.v === 'bus' ? s.label : s.v);
        const panes = [{ svg, invX: (px) => (px - 8) / colW, top: cursor }];
        return [{
          name: t('cursorName'),
          domain: { values: Array.from({ length: cols * 4 }, (_, i) => i / 4) },
          panes,
          snapDown: true,
          initial: spec.at !== undefined ? spec.at : 0.25,
          read(c) {
            cursor.replaceChildren();
            S.el('line', { x1: X(c), x2: X(c), y1: top, y2: H - 26, class: 'sig-guide' }, cursor);
            return t('readAt', { name: per ? t('timeLabel') : t('columnLabel'), x: where(c), values: join(lanes.map((l) => l.name + ' ' + spoken(valueAt(l.segs, c)))) });
          },
        }];
      },
    };
  }

  // ---------- convolution ----------
  function convolveKind(spec) {
    const discrete = spec.mode !== 'continuous';
    const names = Object.assign({ x: O.xName, h: O.hName, y: O.yName }, spec.names || {});
    return {
      draw(view) {
        const scope = paramScope(view.params);
        return discrete ? discreteConv(view, spec, names, scope) : continuousConv(view, spec, names, scope);
      },
    };
  }
  function sequence(d, scope) {
    const values = (Array.isArray(d) ? d : d.values).map((v) => S.val(v, scope));
    return { values, start: Array.isArray(d) ? 0 : d.start || 0 };
  }
  function discreteConv(view, spec, names, scope) {
    const x = sequence(spec.x, scope), hs = sequence(spec.h, scope);
    const y = S.convolve(x.values, hs.values), y0 = x.start + hs.start;
    const at = (q, k) => (k >= q.start && k < q.start + q.values.length ? q.values[k - q.start] : 0);
    const shifts = y.map((_, i) => y0 + i);
    // k must cover x and h[n − k] for every shift shown
    const kLo = Math.min(x.start, y0 - (hs.start + hs.values.length - 1)) - 0.6;
    const kHi = Math.max(x.start + x.values.length - 1, shifts[shifts.length - 1] - hs.start) + 0.6;
    const range = (a, b) => Array.from({ length: Math.floor(b) - Math.ceil(a) + 1 }, (_, i) => Math.ceil(a) + i);
    const ks = range(kLo, kHi);
    const ymax = yRange(x.values.concat(hs.values));
    const prods = [];
    shifts.forEach((n) => ks.forEach((k) => prods.push(at(x, k) * at(hs, n - k))));
    const hh = O.paneHeight * 0.85;
    const tx = names.x + '[k]', th = names.h + '[n − k]';
    const A = view.pane({ height: hh, x: [kLo, kHi], y: ymax, title: t('overlayTitle', { x: tx, h: th }), xname: 'k', xunit: '', integer: true });
    const B = view.pane({ height: hh, x: [kLo, kHi], y: yRange(prods), title: t('productTitle', { x: tx, h: th }), xname: 'k', xunit: '', integer: true });
    const Y = view.pane({ height: hh, x: [y0 - 0.6, shifts[shifts.length - 1] + 0.6], y: yRange(y), title: t('outputTitle', { y: names.y + '[n]' }), xname: 'n', xunit: '', integer: true });
    view.add(legend([{ label: tx, cls: 'sig-s1', shape: 0 }, { label: th, cls: 'sig-s2', shape: 1 }]));
    ks.forEach((k) => A.stem(k, at(x, k), 0, 'sig-s1', null, -4));
    shifts.forEach((n, i) => Y.stem(n, y[i], 0, 'sig-s3 faint'));
    return [{
      name: t('shiftLabel', { n: 'n' }),
      domain: { values: shifts },
      panes: [Y],
      also: [A, B],
      play: true,
      initial: spec.at !== undefined ? spec.at : y0 + Math.floor((y.length - 1) / 3),
      read(n) {
        const terms = [];
        ks.forEach((k) => {
          const hv = at(hs, n - k), p = at(x, k) * hv;
          A.stem(k, hv, 1, 'sig-s2', A.top, 4);
          B.stem(k, p, 0, 'sig-s3', B.top);
          if (p !== 0) terms.push(S.num(at(x, k)) + '·' + S.num(hv));
        });
        Y.vline(n, 'sig-guide');
        for (let m = y0; m <= n; m++) Y.stem(m, y[m - y0], 0, 'sig-s3', Y.top);
        Y.marker(n, y[n - y0], 0, 'sig-s3 big', Y.top);
        return t('readSum', { y: names.y, n: S.num(n), terms: terms.length ? terms.join(' + ').replace(/\+ −/g, '− ') : '0', v: S.num(y[n - y0]) });
      },
    }];
  }
  function continuousConv(view, spec, names, scope) {
    const tr = spec.t.map((v) => S.val(v, scope));
    const make = (d) => {
      const def = Object.assign({}, d);
      const sup = (def.support || tr).map((v) => S.val(v, scope));
      const f = S.signal(def, { params: scope }).f;
      return { lo: sup[0], hi: sup[1], f: (u) => (u >= sup[0] && u <= sup[1] ? f(u) : 0) };
    };
    const x = make(spec.x), hs = make(spec.h);
    const y0 = x.lo + hs.lo, y1 = x.hi + hs.hi;
    const out = (u) => S.convolveAt(x.f, hs.f, u, x.lo, x.hi, 1500);
    const us = linspace(y0, y1, 300), yv = us.map(out);
    const kr = [Math.min(x.lo, y0 - hs.hi), Math.max(x.hi, y1 - hs.lo)];
    const ks = linspace(kr[0], kr[1], 800);
    const xv = ks.map(x.f);
    const hv = linspace(hs.lo, hs.hi, 400).map(hs.f);
    const unit = spec.tUnit !== undefined ? spec.tUnit : sec();
    const tx = names.x + '(τ)', th = names.h + '(t − τ)';
    const hh = O.paneHeight * 0.85;
    const A = view.pane({ height: hh, x: kr, y: yRange(xv.concat(hv)), title: t('overlayTitle', { x: tx, h: th }), xname: 'τ', xunit: unit });
    const xm = Math.max(...xv.map(Math.abs)), hm = Math.max(...hv.map(Math.abs));
    const B = view.pane({ height: hh, x: kr, y: yRange([xm * hm, Math.min(0, ...xv) * hm, Math.min(0, ...hv) * xm]), title: t('productTitle', { x: tx, h: th }), xname: 'τ', xunit: unit });
    const Y = view.pane({ height: hh, x: [y0, y1], y: yRange(yv), title: t('outputTitle', { y: names.y + '(t)' }), xname: 't', xunit: unit });
    view.add(legend([{ label: tx, cls: 'sig-s1' }, { label: th, cls: 'sig-s2' }]));
    A.line(ks.map((k, i) => [k, xv[i]]), 'sig-s1');
    Y.line(us.map((u, i) => [u, yv[i]]), 'sig-s3');
    return [{
      name: t('shiftLabel', { n: 't' }),
      domain: { values: linspace(y0, y1, 120) },
      panes: [Y],
      also: [A, B],
      play: true,
      initial: spec.at !== undefined ? spec.at : y0 + (y1 - y0) / 3,
      read(u) {
        const hk = ks.map((k) => hs.f(u - k)), p = ks.map((k, i) => xv[i] * hk[i]);
        A.line(ks.map((k, i) => [k, hk[i]]), 'sig-s2', A.top);
        const d = 'M' + B.X(ks[0]) + ' ' + B.Y(0) + ks.map((k, i) => 'L' + B.X(k).toFixed(1) + ' ' + B.Y(p[i]).toFixed(1)).join('') + 'L' + B.X(ks[ks.length - 1]) + ' ' + B.Y(0) + 'Z';
        S.el('path', { d, class: 'sig-area' }, B.top);
        const v = out(u);
        Y.vline(u, 'sig-guide');
        Y.marker(u, v, 0, 'sig-s3 big', Y.top);
        return t('readIntegral', { y: names.y, t: si(u, unit), v: si(Math.abs(v) < 1e-9 ? 0 : v, spec.yUnit || '') });
      },
    }];
  }

  // ---------- function of one variable ----------
  /**
   * The curves of a "function" spec at the given parameters:
   * { name, lo, hi, log, xs, curves: [{ label, f, y }] }. A point with no value is NaN.
   */
  function functionCurves(spec, scope, count) {
    const x = spec.x || {};
    const name = x.var || 'x';
    const names = Object.keys(scope || {}).concat(name);
    const [lo, hi] = (x.range || [0, 1]).map((v) => S.val(v, scope));
    const log = !!x.log && lo > 0;
    const n = count || 600;
    const xs = linspace(0, 1, n).map((u) => (log ? lo * Math.pow(hi / lo, u) : lo + (hi - lo) * u));
    const curves = (spec.curves || [{ fn: spec.fn }]).map((c) => {
      const g = S.compile(c.fn, names);
      const f = (v) => { const y = g(Object.assign({}, scope, { [name]: v })); return isNum(y) ? y : NaN; };
      return { label: c.label || '', f, y: xs.map(f) };
    });
    return { name, lo, hi, log, xs, curves };
  }
  function functionKind(spec) {
    const x = spec.x || {}, yd = spec.y || {};
    return {
      draw(view) {
        const scope = paramScope(view.params);
        const F = functionCurves(spec, scope, Math.round(Math.max(600, view.width * 2)));
        const xunit = x.unit || '', yunit = yd.unit || '';
        const xname = x.label || F.name, yname = yd.label || t('yDefaultLabel');
        const series = F.curves.map((c, i) => Object.assign({ cls: seriesCls(i), shape: i }, c,
          { label: c.label || (F.curves.length > 1 ? t('signalName', { n: i + 1 }) : '') }));
        const all = [];
        series.forEach((it) => all.push(...it.y.filter(isNum)));
        const P = view.pane({
          height: spec.height || O.height, x: [F.lo, F.hi], xlog: F.log, xname, xunit,
          y: yRange(all, yd.range && yd.range.map((v) => S.val(v, scope))), title: yname, yunit,
        });
        series.forEach((it) => P.line(F.xs.map((v, i) => [v, it.y[i]]), it.cls));
        const marks = (spec.marks || []).map((m) => ({ at: S.val(m.at, scope), label: m.label || '' }))
          .filter((m) => m.at >= F.lo && m.at <= F.hi);
        marks.forEach((m) => {
          P.vline(m.at, 'sig-limit', P.data);
          const px = P.X(m.at);
          if (m.label) S.svgText(P.data, px + (px > P.W * 0.7 ? -10 : 10), P.T + 11, m.label, 'sig-note halo', px > P.W * 0.7 ? 'end' : 'start');
        });
        if (series.length > 1) view.add(legend(series.map((it) => ({ label: it.label, cls: it.cls }))));
        const value = (v, unit) => (unit ? si(v, unit, 4) : S.num(v, 4, O.locale));
        return [{
          name: xname,
          domain: { lo: F.lo, hi: F.hi, log: F.log },
          panes: [P],
          initial: spec.at !== undefined ? S.val(spec.at, scope) : marks.length ? marks[0].at
            : F.log ? Math.sqrt(F.lo * F.hi) : (F.lo + F.hi) / 2,
          read(v) {
            const vals = series.map((it) => {
              const y = it.f(v);
              if (isNum(y)) P.marker(v, y, it.shape, it.cls + ' big', P.top);
              const shown = isNum(y) ? value(y, yunit) : t('noValue');
              return (it.label || yname) + ' ' + shown;
            });
            P.vline(v, 'sig-guide');
            return t('readAt', { name: xname, x: value(v, xunit), values: join(vals) });
          },
        }];
      },
    };
  }

  // ---------- the frame ----------
  const KINDS = { wave, spectrum, response, timing, convolve: convolveKind, function: functionKind };
  let uid = 0;

  function readSpec(host) {
    const sc = host.querySelector(':scope > script[type="application/json"]');
    if (!sc) return null;
    try { return JSON.parse(sc.textContent); } catch (e) { console.error('[signals] spec is not valid JSON', e); return null; }
  }

  function slider(label, min, max, step, value) {
    const input = h('input', { type: 'range', min, max, step, value });
    const out = h('output');
    return { input, out, box: h('label', { class: 'field sig-field' }, h('span', null, label, ' ', out), input) };
  }

  /** A parameter slider; log parameters move in equal ratios. */
  function paramControl(p, onChange) {
    const log = p.log && p.min > 0;
    const c = slider(p.label || p.name, log ? 0 : p.min, log ? 1000 : p.max, log ? 1 : p.step || (p.max - p.min) / 200, 0);
    c.input.value = log ? Math.round(1000 * Math.log(p.value / p.min) / Math.log(p.max / p.min)) : p.value;
    const show = () => { c.out.textContent = si(p.now, p.unit || ''); c.input.setAttribute('aria-valuetext', c.out.textContent); };
    p.now = p.value;
    show();
    c.input.addEventListener('input', () => {
      let v = +c.input.value;
      if (log) {
        v = p.min * Math.pow(p.max / p.min, v / 1000);
        v = p.step ? Math.round(v / p.step) * p.step : +v.toPrecision(3);
      }
      p.now = v;
      show();
      onChange();
    });
    return c.box;
  }

  function mount(host, spec) {
    if (!host || host.dataset.sigDone) return null;
    spec = spec || readSpec(host);
    if (!spec) return null;
    host.dataset.sigDone = '1';
    const make = KINDS[spec.kind];
    const id = 'sig' + (++uid);
    const controls = h('div', { class: 'controls sig-controls' });
    const panes = h('div', { class: 'sig-panes' });
    const cursors = h('div', { class: 'sig-cursors' });
    const summary = h('p', { class: 'sig-summary', 'aria-live': 'polite' });
    host.append(controls, panes, cursors, summary);
    const fail = (e) => {
      console.error('[signals]', e);
      panes.replaceChildren(h('p', { class: 'sig-error', text: t('errorText') }));
      cursors.replaceChildren();
    };
    let kind;
    try { kind = make(spec); } catch (e) { fail(e); return null; }

    const params = (spec.params || []).map((p) => Object.assign({}, p, { now: p.value }));
    const view = { id, params, width: 600 };
    let notes = '';
    view.add = (node) => { panes.append(node); };
    view.summary = (s) => { notes = s; };
    view.pane = (o) => {
      const P = S.pane(Object.assign({ width: view.width }, o));
      panes.append(h('div', { class: 'sig-pane' }, P.svg));
      return P;
    };
    let groups = [], built = [], timers = [];
    const chosen = [];

    function draw() {
      timers.forEach(clearInterval);
      timers = [];
      view.width = Math.round(panes.clientWidth) || 600;
      panes.replaceChildren();
      notes = '';
      try { groups = kind.draw(view); } catch (e) { fail(e); return; }
      if (summary.textContent !== notes) summary.textContent = notes;
      summary.hidden = !notes;
      groups.forEach(setup);
      built.slice(groups.length).forEach((c) => c.root.remove());
      built.length = groups.length;
    }

    function setup(g, gi) {
      let c = built[gi];
      if (!c) {
        const s = slider('', 0, 1000, 1, 0);
        const read = h('p', { class: 'sig-read' });
        const row = h('div', { class: 'sig-cursor-row' }, s.box);
        c = built[gi] = { s, read, row, root: h('div', { class: 'sig-group' }, row, read) };
        cursors.append(c.root);
        s.input.addEventListener('input', () => { c.stop(); c.move(c.fromPos(+s.input.value), true); });
      }
      const d = g.domain, list = d.values;
      c.s.box.firstChild.firstChild.textContent = t('cursorLabel', { name: g.name });
      c.s.input.max = list ? list.length - 1 : 1000;
      c.fromPos = (p) => (list ? list[p] : d.log ? d.lo * Math.pow(d.hi / d.lo, p / 1000) : d.lo + (d.hi - d.lo) * p / 1000);
      const clamp = (v) => (list ? list[g.snapDown ? Math.max(0, list.filter((x) => x <= v + 1e-9).length - 1) : nearestIndex(list, v)] : Math.min(d.hi, Math.max(d.lo, v)));
      const toPos = (v) => (list ? list.indexOf(v) : Math.round(1000 * (d.log ? Math.log(v / d.lo) / Math.log(d.hi / d.lo) : (v - d.lo) / (d.hi - d.lo))));
      c.move = (v, byReader) => {
        v = clamp(v);
        // an untouched cursor keeps following its default (say, the strongest peak)
        if (byReader) chosen[gi] = v;
        c.s.input.value = toPos(v);
        g.panes.concat(g.also || []).forEach((p) => p.top.replaceChildren()); // fresh overlays
        const txt = g.read(v);
        c.read.textContent = txt;
        c.s.input.setAttribute('aria-valuetext', txt);
      };
      c.stop = () => {
        if (!c.timer) return;
        clearInterval(c.timer);
        c.timer = null;
        if (c.playBtn) c.playBtn.textContent = t('playLabel');
      };
      c.stop();
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (g.play && !reduced && !c.playBtn) {
        c.playBtn = h('button', { type: 'button', class: 'btn sig-play', text: t('playLabel') });
        c.row.append(c.playBtn);
        c.playBtn.addEventListener('click', () => {
          if (c.timer) { c.stop(); return; }
          if (+c.s.input.value >= +c.s.input.max) c.move(c.fromPos(0), true);
          c.playBtn.textContent = t('pauseLabel');
          c.timer = setInterval(() => {
            const next = +c.s.input.value + 1;
            if (next > +c.s.input.max) c.stop(); else c.move(c.fromPos(next), true);
          }, c.tick);
          timers.push(c.timer);
        });
      }
      c.tick = list && list.length > 40 ? 80 : 600;
      // pointer (mouse hover or drag, touch) moves the cursor; the slider serves the keyboard
      g.panes.forEach((p) => {
        const go = (e) => {
          const box = p.svg.getBoundingClientRect();
          const w = p.svg.viewBox && p.svg.viewBox.baseVal ? p.svg.viewBox.baseVal.width : box.width;
          c.stop();
          c.move(p.invX((e.clientX - box.left) * (w / (box.width || 1))), true);
        };
        p.svg.addEventListener('pointerdown', go);
        p.svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) go(e); });
      });
      c.move(chosen[gi] !== undefined ? chosen[gi] : g.initial);
    }

    // controls: parameters, then the window and sampling-rate choices of a spectrum
    let pending = 0;
    const redraw = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(draw); };
    params.forEach((p) => controls.append(paramControl(p, redraw)));
    if (spec.kind === 'spectrum' && !spec.lines) {
      view.window = spec.window || 'rect';
      if (spec.windows) {
        const list = Array.isArray(spec.windows) ? spec.windows : Object.keys(S.windows);
        const sel = h('select', null, list.map((w) => h('option', { value: w, text: (O.windowNames || {})[w] || w })));
        sel.value = view.window;
        sel.addEventListener('change', () => { view.window = sel.value; draw(); });
        controls.append(h('label', { class: 'field sig-field' }, t('windowLabel'), sel));
      }
      if (spec.sampling && spec.fsRange) {
        const p = { name: 'fs', label: t('fsLabel'), unit: hz(), min: spec.fsRange[0], max: spec.fsRange[1], step: spec.fsStep, value: S.val(spec.fs, paramScope(params)) };
        controls.append(paramControl(p, () => { view.fs = p.now; redraw(); }));
      }
    }
    controls.hidden = !controls.childNodes.length;
    draw();
    if (typeof ResizeObserver === 'function') {
      let last = panes.clientWidth;
      new ResizeObserver(() => {
        const w = panes.clientWidth;
        if (!w || Math.abs(w - last) < 2) return;
        last = w;
        redraw();
      }).observe(panes);
    }
    return { redraw: draw, params };
  }

  Object.assign(S, { mount, components, laneSegments, yRange, functionCurves });
  Study.define('signals', {
    enhance(root) { Study.$$(root, '.widget.sig').forEach((e) => mount(e)); },
  });
})();
