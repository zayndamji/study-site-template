/* ==========================================================================
   circuits — the widget.
   --------------------------------------------------------------------------
   Markup: div.widget.circ holding a .lbl and a JSON script (type application/json).
   With "simulate": "dc" | "ac" | "logic" it gets controls and a live readout.
   Listens for "load" (Study.send): { values, closed, inputs, frequency }.
   Events: "circuits:change" on the host, detail = the latest result.
   ========================================================================== */
(function () {
  'use strict';
  const C = Study.circuits;
  const O = Study.options('circuits');
  const t = C.t;
  const h = (...a) => Study.h(...a);
  const names = () => O.typeNames || {};
  const typeName = (c) => names()[c.type] || c.type;
  let uid = 0;

  function readSpec(host) {
    const sc = host.querySelector('script[type="application/json"]');
    if (!sc) return null;
    try { return JSON.parse(sc.textContent); } catch (e) { console.error('[circuits] spec is not valid JSON', e); return null; }
  }

  const partName = (c) => (c.label ? String(c.label) : String(c.id));

  function description(spec, m) {
    if (spec.alt) return String(spec.alt);
    const list = m.comps.filter((c) => c.type !== 'wire' && c.type !== 'ground').map((c) => {
      const v = C.valueText(c);
      return typeName(c) + (C.GATES.includes(c.type) && c.label === undefined ? '' : ' ' + partName(c)) + (v ? ' ' + v : '');
    });
    return t('schematicLabel', { list: list.join(', ') });
  }

  /**
   * "auto": the drawing shrinks with the column until its text would be smaller than minTextSize,
   * then scrolls; "width": it always shrinks to the column; "scroll": it keeps its full size.
   * A box that scrolls says so, shades its cut-off edge and offers to show the whole drawing.
   */
  function fitDrawing(view, scroll, svg, width, fit) {
    const least = fit === 'width' ? 0 : fit === 'scroll' ? width : Math.round(width * Math.min(1, (+O.minTextSize || 9.5) / 13));
    let whole = false;
    svg.style.minWidth = least + 'px';
    if (!least) return;
    const button = h('button', { type: 'button', class: 'btn circ-fit', 'aria-pressed': 'false', text: t('fitLabel') });
    const cue = h('div', { class: 'circ-cue' }, h('span', { text: t('scrollHint') }), button);
    cue.hidden = true;
    view.append(cue);
    const measure = () => {
      const over = scroll.scrollWidth > scroll.clientWidth + 1;
      cue.hidden = !(over || whole);
      cue.firstChild.hidden = !over;
      view.classList.toggle('circ-more-right', over && scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 1);
      view.classList.toggle('circ-more-left', over && scroll.scrollLeft > 1);
    };
    button.addEventListener('click', () => {
      whole = !whole;
      svg.style.minWidth = whole ? '0px' : least + 'px';
      button.setAttribute('aria-pressed', String(whole));
      measure();
    });
    scroll.addEventListener('scroll', measure);
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(scroll);
    else requestAnimationFrame(measure);
  }

  function mount(host, spec) {
    if (!host || host.dataset.circDone) return null;
    spec = spec || readSpec(host);
    if (!spec || !Array.isArray(spec.components)) return null;
    host.dataset.circDone = '1';
    const id = 'circ' + (++uid);
    const sim = ['dc', 'ac', 'logic'].includes(spec.simulate) ? spec.simulate : null;
    const drawing = C.draw(spec);
    const m = drawing.model;

    const scroll = h('div', { class: 'circ-scroll', tabindex: '0', role: 'group', 'aria-label': t('scrollLabel') });
    scroll.innerHTML = drawing.svg;
    const svg = scroll.querySelector('svg');
    const digits = spec.precision || O.precision || 3;
    const name = description(spec, m);
    svg.setAttribute('role', sim ? 'group' : 'img');
    svg.setAttribute('aria-label', name);
    const groups = new Map();
    svg.querySelectorAll('.circ-c').forEach((g) => groups.set(g.getAttribute('data-cid'), g));
    const script = host.querySelector(':scope > script[type="application/json"]');
    const view = h('div', { class: 'circ-view' }, scroll);
    if (script) script.after(view); else host.append(view);
    fitDrawing(view, scroll, svg, drawing.width, spec.fit);
    const api = { model: m, svg, result: null };
    if (!sim) return api;

    const controls = h('div', { class: 'controls circ-controls' });
    const message = h('p', { class: 'circ-msg' });
    message.hidden = true;
    const status = h('p', { class: 'sr-only', 'aria-live': 'polite' });
    const readout = h('div', { class: 'circ-readout' });
    view.after(controls, message, readout, status);
    const emit = () => host.dispatchEvent(new CustomEvent('circuits:change', { bubbles: true, detail: api.result }));

    // ---- highlight a part from its row, and the other way round ----
    const rows = new Map();
    const light = (cid, on) => {
      const g = groups.get(cid), tr = rows.get(cid);
      if (g) g.classList.toggle('circ-hl', on);
      if (tr) tr.classList.toggle('circ-hl', on);
    };
    const linked = (el, cid) => {
      ['focusin', 'pointerenter'].forEach((e) => el.addEventListener(e, () => light(cid, true)));
      ['focusout', 'pointerleave'].forEach((e) => el.addEventListener(e, () => light(cid, false)));
    };
    /** Make a part in the drawing focusable, optionally with an action (a toggle). */
    function operable(cid, action) {
      const g = groups.get(cid);
      if (!g) return null;
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', action ? 'button' : 'img');
      g.setAttribute('aria-label', typeName(m.byId[cid]) + ' ' + partName(m.byId[cid]));
      linked(g, cid);
      if (action) {
        g.classList.add('circ-toggle');
        g.addEventListener('click', action);
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); } });
      }
      return g;
    }
    function table(caption, heads, body) {
      const wrap = h('div', { class: 'tablewrap', tabindex: '0', role: 'group', 'aria-label': caption },
        h('table', { class: 't circ-table' }, h('caption', { text: caption }),
          h('thead', null, h('tr', null, heads.map((x) => h('th', { scope: 'col', text: x })))),
          h('tbody', null, body)));
      return wrap;
    }

    if (sim === 'logic') mountLogic(); else mountAnalog();
    return api;

    // ======================================================================
    function mountLogic() {
      const L = C.logic(spec, m);
      api.logic = L;
      const buttons = new Map();
      const toggle = (c) => { L.set(c.id, !L.get(c.id)); update(true); };
      L.inputs.forEach((c) => {
        const b = h('button', { type: 'button', class: 'btn circ-input' });
        b.addEventListener('click', () => toggle(c));
        buttons.set(c.id, b);
        controls.append(b);
        linked(b, c.id);
        operable(c.id, () => toggle(c));
      });
      if (L.flipflops.length && L.clocks.length) {
        const b = h('button', { type: 'button', class: 'btn primary circ-step', text: t('stepLabel') });
        b.addEventListener('click', () => { L.step(); update(true); });
        controls.append(b);
      }
      const reset = h('button', { type: 'button', class: 'btn', text: t('resetLabel') });
      reset.addEventListener('click', () => { L.reset(); update(true); });
      controls.append(reset);

      const table_ = spec.truthTable === false ? null : C.truthTable(spec);
      let trs = [];
      const label = (cid) => partName(m.byId[cid]);
      if (table_) {
        const heads = table_.inputs.map(label)
          .concat(table_.states.map(label), table_.outputs.map(label), table_.states.map((s) => t('nextState', { name: label(s) })));
        trs = table_.rows.map((r) => h('tr', null, r.in.concat(r.state, r.out, r.next).map((v) => h('td', { text: String(v) }))));
        trs.forEach((tr) => tr.firstChild.prepend(h('span', { class: 'circ-now', 'aria-hidden': 'true' })));
        readout.append(table(t('truthCaption'), heads, trs));
      }

      function update(say) {
        svg.querySelectorAll('[data-net]').forEach((el) => {
          const v = L.net(+el.getAttribute('data-net'));
          el.classList.toggle('circ-hi', v === 1);
          el.classList.toggle('circ-lo', v === 0);
          if (el.classList.contains('circ-bit')) el.textContent = String(v);
        });
        L.inputs.forEach((c) => {
          const v = L.get(c.id), text = t('inputButton', { name: partName(c), value: v });
          const b = buttons.get(c.id);
          b.textContent = text;
          b.setAttribute('aria-pressed', String(!!v));
          const g = groups.get(c.id);
          if (g) { g.setAttribute('aria-pressed', String(!!v)); g.setAttribute('aria-label', text); g.classList.toggle('circ-on', !!v); }
        });
        L.outputs.concat(L.clocks).forEach((c) => { const g = groups.get(c.id); if (g) g.classList.toggle('circ-on', !!L.get(c.id)); });
        const summary = L.outputs.map((c) => partName(c) + ' = ' + L.get(c.id))
          .concat(L.flipflops.map((c) => partName(c) + ' = ' + L.get(c.id))).join(', ');
        if (table_) {
          const bits = table_.inputs.map((i) => L.get(i)).concat(table_.states.map((s) => L.get(s))).join('');
          table_.rows.forEach((r, i) => {
            const on = r.in.concat(r.state).join('') === bits;
            trs[i].classList.toggle('circ-current', on);
            if (on) trs[i].setAttribute('aria-current', 'true'); else trs[i].removeAttribute('aria-current');
            trs[i].querySelector('.circ-now').textContent = on ? t('currentMark') : '';
          });
        }
        message.hidden = L.stable;
        message.textContent = L.stable ? '' : t('errUnstable');
        if (say) status.textContent = L.stable ? summary : t('errUnstable');
        api.result = { inputs: Object.fromEntries(L.inputs.map((c) => [c.id, L.get(c.id)])), outputs: Object.fromEntries(L.outputs.map((c) => [c.id, L.get(c.id)])), state: L.state() };
        emit();
      }
      host.addEventListener('load', (e) => {
        const ins = (e.detail && e.detail.inputs) || {};
        for (const k in ins) L.set(k, ins[k]);
        update(true);
      });
      update(false);
    }

    // ======================================================================
    function mountAnalog() {
      const ac = sim === 'ac';
      const U = C.units();
      const st = { values: {}, closed: {}, frequency: C.parseValue(spec.frequency) };
      const resets = [];

      /** A labelled range control; logarithmic when lo and hi are positive and far apart. */
      function slider(label, lo, hi, value, unit, set, places) {
        const log = lo > 0 && hi / lo >= 20;
        const at = (p) => Number((log ? lo * Math.pow(hi / lo, p / 1000) : lo + ((hi - lo) * p) / 1000).toPrecision(places || digits));
        const pos = (v) => Math.round(1000 * (log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo)));
        const input = h('input', { type: 'range', min: 0, max: 1000, step: log ? 1 : 10 });
        const out = h('output', { class: 'circ-out' });
        let current = value;
        const show = (v) => {
          current = v;
          out.textContent = C.formatSI(v, unit, places || digits);
          input.setAttribute('aria-valuetext', out.textContent);
        };
        const put = (v) => { input.value = String(pos(v)); show(v); };
        input.addEventListener('input', () => { show(at(+input.value)); set(current); update(false); });
        input.addEventListener('change', () => update(true));
        put(value);
        const el = h('label', { class: 'field circ-slider' }, h('span', null, label + ' ', out), input);
        controls.append(el);
        resets.push(() => put(value));
        return { el, put };
      }

      const sliders = new Map();
      const wanted = (c) => spec.sliders !== false && (!Array.isArray(spec.sliders) || spec.sliders.includes(c.id));
      m.comps.forEach((c) => {
        if (c.type === 'switch') {
          const toggle = () => { st.closed[c.id] = !isClosed(c); update(true); };
          const b = h('button', { type: 'button', class: 'btn circ-switch' });
          b.addEventListener('click', toggle);
          controls.append(b);
          linked(b, c.id);
          operable(c.id, toggle);
          sliders.set(c.id, { button: b });
          return;
        }
        const unit = { resistor: U.resistance, lamp: U.resistance, capacitor: U.capacitance, inductor: U.inductance, voltage: U.voltage, battery: U.voltage, current: U.current }[c.type];
        if (unit === undefined || !wanted(c)) return;
        const dep = c.kind === 'dependent';
        const v = dep ? Number(c.gain) : C.parseValue(c.value);
        if (!isFinite(v)) return;
        const passive = ['resistor', 'lamp', 'capacitor', 'inductor'].includes(c.type);
        let lo = c.min !== undefined ? C.parseValue(c.min) : passive ? v / 10 : Math.min(0, 2 * v);
        let hi = c.max !== undefined ? C.parseValue(c.max) : passive ? v * 10 : Math.max(0, 2 * v) || 10;
        if (!(hi > lo)) return;
        const s = slider(t(dep ? 'gainLabel' : 'valueLabel', { name: partName(c) }), lo, hi, v, dep ? '' : unit, (x) => { st.values[c.id] = x; }, C.valueDigits(dep ? { value: c.gain, precision: c.precision } : c, digits));
        linked(s.el, c.id);
        sliders.set(c.id, s);
      });
      let freq = null;
      if (ac && st.frequency > 0 && spec.frequencySlider !== false) {
        freq = slider(t('frequencyLabel'), st.frequency / 100, st.frequency * 100, st.frequency, U.frequency, (x) => { st.frequency = x; });
      }
      const reset = h('button', { type: 'button', class: 'btn', text: t('resetLabel') });
      reset.addEventListener('click', () => {
        st.values = {}; st.closed = {}; st.frequency = C.parseValue(spec.frequency);
        resets.forEach((f) => f());
        update(true);
      });
      if (controls.childNodes.length) controls.append(reset);

      const isClosed = (c) => !!(c.id in st.closed ? st.closed[c.id] : c.closed);

      // readout tables are built once; updates only rewrite cell text
      const visible = m.comps.filter((c) => ['resistor', 'capacitor', 'inductor', 'voltage', 'current', 'battery', 'switch', 'lamp', 'meter', 'opamp'].includes(c.type));
      const cells = new Map();
      const partBody = visible.map((c) => {
        const tds = [h('td'), h('td'), h('td')];
        const tr = h('tr', { tabindex: '0' }, h('th', { scope: 'row', text: partName(c) }), tds);
        rows.set(c.id, tr);
        cells.set(c.id, tds);
        linked(tr, c.id);
        if (c.type !== 'switch') operable(c.id, null);
        return tr;
      });
      // node table: the labelled nodes first, then the others
      const labelled = new Set((spec.nodes || []).filter((n) => n.label).map((n) => m.netOf(n.at)));
      const nodeCells = new Map();
      const used = new Set(visible.flatMap((c) => Object.values(c.nets)));
      const nodeNets = [...used].filter((n) => n !== m.ground && (!labelled.size || labelled.has(n)))
        .sort((a, b) => a - b).map((net) => ({ net, name: m.names[net] }));
      const nodeBody = nodeNets.map((n) => {
        const td = h('td');
        nodeCells.set(n.net, td);
        const tr = h('tr', { tabindex: '0' }, h('th', { scope: 'row', text: n.name }), td);
        const hot = (on) => svg.querySelectorAll('[data-net="' + n.net + '"]').forEach((el) => el.classList.toggle('circ-hl', on));
        ['focusin', 'pointerenter'].forEach((e) => tr.addEventListener(e, () => hot(true)));
        ['focusout', 'pointerleave'].forEach((e) => tr.addEventListener(e, () => hot(false)));
        return tr;
      });
      const partTable = table(t(ac ? 'partCaptionAc' : 'partCaption'), [t('partHeading'), t('voltageHeading'), t('currentHeading'), t(ac ? 'averagePowerHeading' : 'powerHeading')], partBody);
      const nodeTable = nodeBody.length ? table(t('nodeCaption'), [t('nodeHeading'), t('voltageHeading')], nodeBody) : null;
      const note = h('p', { class: 'circ-note', text: t(ac ? (spec.acValues === 'rms' ? 'rmsNote' : 'peakNote') : 'signNote') });
      readout.append(...[partTable, nodeTable, note].filter(Boolean));

      const show = (z, unit, places) => {
        places = places || digits;
        if (!z) return t('undefinedValue');
        if (!ac) return C.formatSI(z[0], unit, places);
        const mag = Math.hypot(z[0], z[1]);
        const ang = mag ? (Math.atan2(z[1], z[0]) * 180) / Math.PI : 0;
        const k = Math.pow(10, 1 + Math.max(0, places - digits));
        return C.formatSI(mag, unit, places) + ' ∠ ' + String(Math.round(ang * k) / k || 0).replace('-', '−') + t('degrees');
      };
      const nodeDigits = new Map((spec.nodes || []).filter((n) => n.precision).map((n) => [m.netOf(n.at), n.precision]));

      function update(say) {
        const res = C.solve(spec, { model: m, mode: sim, values: st.values, closed: st.closed, frequency: st.frequency, rms: spec.acValues === 'rms' });
        api.result = res;
        m.comps.filter((c) => c.type === 'switch').forEach((c) => {
          const closed = isClosed(c), text = t(closed ? 'switchClosed' : 'switchOpen', { name: partName(c) });
          const b = sliders.get(c.id).button;
          b.textContent = text;
          b.setAttribute('aria-pressed', String(closed));
          const g = groups.get(c.id);
          if (!g) return;
          g.setAttribute('aria-pressed', String(closed));
          g.setAttribute('aria-label', text);
          const lever = g.querySelector('.circ-lever'), half = +lever.getAttribute('data-h');
          lever.setAttribute('d', 'M' + -half + ' 0L' + (closed ? half + ' 0' : half * 0.7 + ' -13'));
        });
        message.hidden = res.ok;
        message.textContent = res.ok ? '' : res.error;
        readout.hidden = !res.ok;
        if (!res.ok) {
          status.textContent = res.error;
          svg.querySelectorAll('.circ-lamp').forEach((g) => g.classList.remove('circ-on'));
          return emit();
        }
        const said = [];
        res.parts.forEach((p) => {
          const c = m.byId[p.id];
          const td = cells.get(p.id);
          if (!td) return;
          const v = show(p.v, U.voltage, c.precision), i = show(p.i, U.current, c.precision);
          const places = c.precision || digits;
          let power = p.p === null ? t('undefinedValue') : C.formatSI(p.p, U.power, places);
          if (p.p < 0 && !ac) power = t('delivers', { power: C.formatSI(-p.p, U.power, places) });
          td[0].textContent = v;
          td[1].textContent = i;
          td[2].textContent = power;
          const g = groups.get(p.id);
          if (g && c.type !== 'switch') g.setAttribute('aria-label', t('partSummary', { type: typeName(c), name: partName(c), voltage: v, current: i, power }));
          if (g && c.type === 'lamp') {
            const lit = p.p > 1e-9;
            g.classList.toggle('circ-on', lit);
            rows.get(p.id).firstChild.textContent = partName(c) + (lit ? ' ' + t('lampLit') : '');
          }
          if (c.type === 'meter') said.push(partName(c) + ' = ' + (c.kind === 'current' ? i : v));
          if (c.type === 'lamp') said.push(partName(c) + ' ' + power);
        });
        // nodes that differ must not read the same (a bridge a little out of balance)
        const shown = res.nodes.filter((n) => nodeCells.has(n.net));
        const texts = C.formatDistinct(shown.map((n) => n.v), (z, d) => (z ? show(z, U.voltage, d) : t('floatingValue')), digits, shown.map((n) => nodeDigits.get(n.net)));
        shown.forEach((n, k) => {
          const td = nodeCells.get(n.net);
          td.textContent = texts[k];
          if (labelled.has(n.net)) said.push(n.name + ' = ' + td.textContent);
        });
        if (say) status.textContent = said.length ? said.join(', ') : t('updated');
        emit();
      }

      host.addEventListener('load', (e) => {
        const d = e.detail || {};
        Object.keys(d.values || {}).forEach((k) => {
          const v = C.parseValue(d.values[k]);
          if (!isFinite(v)) return;
          st.values[k] = v;
          const s = sliders.get(k);
          if (s && s.put) s.put(v);
        });
        Object.assign(st.closed, d.closed || {});
        const f = C.parseValue(d.frequency);
        if (f > 0) { st.frequency = f; if (freq) freq.put(f); }
        update(true);
      });
      update(false);
    }
  }

  C.mount = mount;
  Study.define('circuits', {
    enhance(root) { Study.$$(root, '.circ').forEach((el) => mount(el)); },
  });
})();
