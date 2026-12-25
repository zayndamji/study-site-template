/* ==========================================================================
   discussion — reading and discussion: prompts with saved responses, annotated
   passages, timelines, argument maps, positions tables.
   --------------------------------------------------------------------------
   The build numbers passages, renders timelines / maps into .ds-render and writes
   citations and footnotes. This script adds behaviour, and renders the same
   structure for content added later (Study.enhance).
   Responses are saved per data-id under the store key "ds:resp:<id>".
   API: Study.discussion = { countWords, formatResponses, parseDate, formatDate,
        dateValue, yearsBetween, timelineLayout, inlineParts, responseKey, responses(root) }
   ========================================================================== */
(function () {
  'use strict';
  const O = Study.options('discussion');
  const fill = (s, vals) => String(s === undefined || s === null ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const t = (key, vals) => fill(O[key], vals);
  const responseKey = (id) => 'ds:resp:' + id;
  const h = (...a) => Study.h(...a);
  let uid = 0;

  // ---------- pure helpers (no DOM) ----------

  /** Words: runs without spaces that hold a letter or digit; scripts written without spaces are segmented. */
  function countWords(text) {
    const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
    let n = 0;
    String(text || '').split(/[\s—]+/u).forEach((tok) => {
      if (!/[\p{L}\p{N}]/u.test(tok)) return;
      if (unspaced.test(tok) && typeof Intl !== 'undefined' && Intl.Segmenter) {
        for (const s of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(tok)) if (s.isWordLike) n++;
      } else n++;
    });
    return n;
  }

  /** Plain text of [{question, response}] under a title, for Copy / Download all. */
  function formatResponses(list, title, noResponse) {
    const blocks = list.map((r, i) => (i + 1) + '. ' + r.question + '\n\n' + (String(r.response || '').trim() ? String(r.response).replace(/\s+$/, '') : noResponse));
    return (title ? title + '\n\n' : '') + blocks.join('\n\n---\n\n') + '\n';
  }

  const DATE_RX = /^\s*(c\.|ca\.|circa|~)?\s*(-)?(\d{1,7})(?:-(\d\d)(?:-(\d\d))?)?\s*(BCE|BC|CE|AD)?\s*$/i;
  const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  /** {y, m, d, circa} or null; -500, "-500" and "500 BCE" are the same year; there is no year 0. */
  function parseDate(value) {
    if (typeof value !== 'string' && !Number.isInteger(value)) return null;
    const r = DATE_RX.exec(String(value));
    if (!r) return null;
    const era = (r[6] || '').toUpperCase();
    if (r[2] && era) return null;
    let y = +r[3];
    const m = +(r[4] || 0), d = +(r[5] || 0);
    if (!y || (r[4] && (m < 1 || m > 12)) || (r[5] && (d < 1 || d > MONTH_DAYS[m - 1]))) return null;
    if (r[2] || era === 'BCE' || era === 'BC') y = -y;
    return { y, m, d, circa: !!r[1] };
  }
  const dateValue = (d) => d.y + (d.m ? d.m / 13 : 0) + (d.d ? d.d / 13 / 32 : 0);
  const yearsBetween = (a, b) => b.y - a.y - (a.y < 0 && b.y > 0 ? 1 : 0);

  // inline markup of spec text, as INLINE_RX in ds_specs.py
  const INLINE_RX = /\\([\\*[\]])|\[([^[\]]+)\]\(([^()\s]+)\)|(?<![\p{L}\p{N}_*])\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*(?![\p{L}\p{N}_*])/gu;
  const safeUrl = (url) => {
    const scheme = /^[A-Za-z][\w+.-]*:/.exec(url);
    return scheme ? ['http:', 'https:', 'mailto:'].includes(scheme[0].toLowerCase()) : !/^(\/\/|\\)/.test(url);
  };
  /** Text of a spec field as a list of strings, {em: parts} and {href, parts}. Citations stay as written. */
  function inlineParts(text) {
    const s = String(text === undefined || text === null ? '' : text);
    const out = [];
    let at = 0;
    for (const m of s.matchAll(INLINE_RX)) {
      let part = m[1];
      if (m[3] !== undefined) part = safeUrl(m[3]) ? { href: m[3], parts: inlineParts(m[2]) } : null;
      else if (m[4] !== undefined) part = { em: inlineParts(m[4]) };
      if (part === null) continue;
      if (m.index > at) out.push(s.slice(at, m.index));
      out.push(part);
      at = m.index + m[0].length;
    }
    if (at < s.length) out.push(s.slice(at));
    return out;
  }
  const inlineNodes = (parts) => parts.map((p) => (typeof p === 'string' ? p
    : p.em ? h('em', null, inlineNodes(p.em)) : h('a', { href: p.href }, inlineNodes(p.parts))));
  const rich = (tag, cls, text) => h(tag, { class: cls }, inlineNodes(inlineParts(text)));

  function formatDate(d, o, showCE, circa) {
    let year = String(Math.abs(d.y));
    if (d.y < 0) year = fill(o.eraBce, { year });
    else if (showCE) year = fill(o.eraCe, { year });
    let out = year;
    if (d.m) {
      const month = o.months && o.months.length === 12 ? o.months[d.m - 1] : String(d.m);
      out = fill(d.d ? o.dayFormat : o.monthFormat, { day: d.d, month, year });
    }
    return circa || d.circa ? fill(o.circaFormat, { date: out }) : out;
  }

  /** Events in time order with lane number and date text, or null when a date is bad. */
  function timelineLayout(spec, o) {
    o = o || O;
    const lanes = (spec && spec.lanes) || [];
    const events = (spec && spec.events) || [];
    const rows = events.map((e) => ({ e, a: parseDate(e.date), b: e.end === undefined ? null : parseDate(e.end) }));
    if (!rows.length || rows.some((r) => !r.a || (r.e.end !== undefined && !r.b))) return null;
    rows.sort((x, y) => dateValue(x.a) - dateValue(y.a));
    const showCE = o.showCE === true || (o.showCE !== false && rows.some((r) => r.a.y < 0));
    const items = rows.map(({ e, a, b }) => {
      let date = e.dateLabel;
      if (!date) {
        date = formatDate(a, o, showCE, e.approx);
        if (b) date = fill(o.rangeFormat, { from: date, to: formatDate(b, o, showCE, e.endApprox) });
      }
      const n = b ? yearsBetween(a, b) : 0;
      const lane = Math.max(0, lanes.findIndex((l) => l.id === e.lane));
      const rough = a.circa || (b && b.circa) || e.approx || e.endApprox;
      const length = o.timelineDuration && n >= 1 ? fill(n === 1 ? o.durationOne : o.durationMany, { n }) : '';
      return {
        title: e.title, text: e.text || '', date, lane,
        duration: length && rough ? fill(o.circaFormat, { date: length }) : length,
        laneLabel: lanes.length ? lanes[lane].label : '', span: !!b, approx: !!(e.approx || a.circa),
      };
    });
    const f = spec.filter === undefined ? o.timelineFilter : spec.filter;
    return { lanes: lanes.map((l) => l.label), items, filter: lanes.length > 1 && !!f };
  }

  // ---------- prompts ----------
  const questionOf = (host) => {
    const q = host.querySelector('.ds-q') || host;
    return q.textContent.replace(/\s+/g, ' ').trim();
  };
  const saved = (id) => (id ? String(Study.store.get(responseKey(id), '') || '') : '');

  /** [{id, question, response}] for every prompt under root, in page order. */
  function responses(root) {
    return Study.$$(root || document, '.ds-prompt').map((p) => {
      const box = p.querySelector('textarea.ds-response');
      return { id: p.dataset.id || '', question: questionOf(p), response: box ? box.value : saved(p.dataset.id) };
    });
  }

  function copyText(text, status, field) {
    const fail = () => { status.textContent = t('copyFailedMessage'); if (field) { field.focus(); field.select(); } };
    if (!navigator.clipboard) return fail();
    navigator.clipboard.writeText(text).then(() => { status.textContent = t('copiedMessage'); }, fail);
  }

  function download(text, name, status) {
    const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' }));
    const a = h('a', { href: url, download: fill(O.fileName, { name: name.replace(/[^\p{L}\p{N}._-]+/gu, '-') }) });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = t('downloadedMessage');
  }

  function mountPrompt(host) {
    if (host.dataset.dsDone) return;
    host.dataset.dsDone = '1';
    const list = host.querySelector('.ds-followups');
    if (list && O.followupsLabel) list.before(h('p', { class: 'ds-followups-label', text: t('followupsLabel') }));
    if (!O.responses || host.dataset.response === 'false') return;
    const id = host.dataset.id || '';
    const n = ++uid;
    const rows = parseInt(host.dataset.rows || O.responseRows, 10) || 5;
    const box = h('textarea', { class: 'ds-response', id: 'ds-r' + n, rows, placeholder: t('responsePlaceholder') || null });
    const label = h('label', { class: 'ds-response-label', for: 'ds-r' + n, text: t('responseLabel') });
    const count = h('span', { class: 'ds-count' });
    const status = h('span', { class: 'ds-status', role: 'status', 'aria-live': 'polite' });
    const paper = h('div', { class: 'ds-print' });
    const bar = h('div', { class: 'ds-bar' });
    if (O.wordCount) bar.append(count);
    const need = (fn) => () => { if (!box.value.trim()) { status.textContent = t('emptyMessage'); box.focus(); } else fn(); };
    const text = () => formatResponses([{ question: questionOf(host), response: box.value }], '', t('exportNoResponse'));
    if (O.copyButton) bar.append(h('button', { type: 'button', class: 'btn', text: t('copyLabel'), onclick: need(() => copyText(box.value, status, box)) }));
    if (O.downloadButton) bar.append(h('button', { type: 'button', class: 'btn', text: t('downloadLabel'), onclick: need(() => download(text(), id || String(n), status)) }));
    bar.append(status);
    const sync = () => {
      const w = countWords(box.value);
      count.textContent = t(w === 1 ? 'wordOne' : 'wordMany', { n: w });
      paper.textContent = box.value;
      paper.classList.toggle('ds-blank', !box.value.trim());
      paper.classList.toggle('ds-noblank', !O.printBlank);
      if (box.scrollHeight > box.clientHeight) box.style.height = box.scrollHeight + 2 + 'px';
    };
    box.value = saved(id);
    box.addEventListener('input', () => {
      sync();
      status.textContent = '';
      if (!id) return;
      if (box.value) Study.store.set(responseKey(id), box.value); else Study.store.remove(responseKey(id));
      if (saved(id) !== box.value) status.textContent = t('saveFailedMessage');
    });
    host.append(label, box, paper, bar);
    if (O.privacyNote) host.append(h('p', { class: 'ds-privacy', text: t('privacyNote') }));
    sync();
  }

  function mountExport(host) {
    if (host.dataset.dsDone) return;
    host.dataset.dsDone = '1';
    const status = h('span', { class: 'ds-status', role: 'status', 'aria-live': 'polite' });
    const collect = () => {
      const scope = host.closest('[data-ds-scope]') || document.querySelector('article') || document.body;
      const list = responses(scope);
      const h1 = document.querySelector('h1');
      if (!list.some((r) => r.response.trim())) { status.textContent = t('emptyMessage'); return null; }
      return formatResponses(list, h1 ? h1.textContent.trim() : document.title, t('exportNoResponse'));
    };
    host.setAttribute('role', 'group');
    host.setAttribute('aria-label', t('exportGroupLabel'));
    host.append(
      h('button', { type: 'button', class: 'btn', text: t('exportCopyLabel'), onclick: () => { const x = collect(); if (x) copyText(x, status); } }),
      h('button', { type: 'button', class: 'btn primary', text: t('exportDownloadLabel'), onclick: () => { const x = collect(); if (x) download(x, (Study.page && Study.page.id) || 'page', status); } }),
      status);
  }

  // ---------- passages ----------

  /** Number units and move notes under them, for passages the build has not prepared. */
  function preparePassage(host) {
    const cols = [...host.children].filter((c) => c.classList.contains('ds-col'));
    const verse = host.dataset.kind === 'verse';
    const every = parseInt(host.dataset.every || (verse ? O.verseEvery : O.proseEvery), 10) || 0;
    const first = parseInt(host.dataset.start || '1', 10) || 1;
    const notes = [...host.querySelectorAll('.ds-note')];
    const units = cols.map((col) => [...col.children].filter((c) => !c.matches('.ds-nonum, .ds-note, .ds-notewrap, script')));
    let count = 0;
    const rows = Math.max(0, ...units.map((u) => u.length));
    for (let row = 0; row < rows; row++) {
      units.forEach((col, ci) => {
        const unit = col[row];
        if (!unit) return;
        const num = first + row;
        unit.classList.add('ds-unit');
        unit.dataset.n = num;
        if (every && num % every === 0) unit.dataset.show = '';
        unit.style.setProperty('--r', 2 * row + 1);
        unit.style.setProperty('--c', ci + 1);
        const found = [...unit.querySelectorAll('.ds-anchor')].map((a) => [a, notes.find((x) => x.dataset.note === a.dataset.note)]);
        notes.filter((x) => !x.dataset.note && +x.dataset.line === num && +(x.dataset.col || 1) === ci + 1).forEach((x) => found.push([null, x]));
        const wrap = h('div', { class: 'ds-notewrap' });
        wrap.style.setProperty('--r', 2 * row + 2);
        wrap.style.setProperty('--c', ci + 1);
        found.forEach(([anchor, note]) => {
          if (!note) return;
          count++;
          const nid = 'ds-n' + (++uid);
          const where = t(verse ? 'lineLabel' : 'paragraphLabel', { n: num });
          let a = anchor;
          if (!a) {
            a = h('a', { class: 'ds-anchor ds-anchor-line', 'aria-label': t('lineNoteLabel', { n: count, line: where }) });
            unit.append(a);
          } else if (a.tagName !== 'A') {
            const link = h('a', { class: a.className, 'data-note': a.dataset.note });
            link.append(...a.childNodes);
            a.replaceWith(link);
            a = link;
          }
          a.setAttribute('href', '#' + nid);
          a.append(h('sup', { class: 'ds-mk', text: String(count) }));
          note.id = nid;
          note.setAttribute('role', 'note');
          if (!note.hasAttribute('dir')) note.setAttribute('dir', 'auto');
          note.prepend(h('p', { class: 'ds-note-head' }, h('span', { class: 'ds-note-n', text: String(count) }), ' ', h('span', { class: 'ds-note-where', text: where })));
          wrap.append(note);
        });
        if (wrap.firstChild) unit.after(wrap);
      });
    }
    const holder = host.querySelector(':scope > .ds-notes');
    if (holder) holder.remove();
    host.classList.add('ds-numbered-done', 'ds-cols-' + cols.length);
    if (O.notePlacement === 'margin' && cols.length === 1) host.classList.add('ds-margin');
  }

  /** Margin notes need 17rem beside the passage (15rem wide and a 2rem gap), whatever the column width. */
  function fitMargin(host) {
    if (!host.classList.contains('ds-margin')) return;
    const box = host.getBoundingClientRect();
    const page = document.documentElement;
    const room = getComputedStyle(host).direction === 'rtl' ? box.left : page.clientWidth - box.right;
    host.classList.toggle('ds-fits', box.width > 0 && room >= 17 * parseFloat(getComputedStyle(page).fontSize));
  }

  function mountPassage(host) {
    if (host.dataset.dsDone) return;
    host.dataset.dsDone = '1';
    if (!host.classList.contains('ds-numbered-done')) preparePassage(host);
    const anchors = [...host.querySelectorAll('a.ds-anchor')];
    if (!anchors.length) return;
    host.classList.add('ds-js');
    const noteOf = (a) => host.querySelector('[id="' + a.getAttribute('href').slice(1) + '"]');
    const all = h('button', { type: 'button', class: 'btn ds-all' });
    const syncAll = () => {
      const open = anchors.every((a) => a.getAttribute('aria-expanded') === 'true');
      all.textContent = t(open ? 'hideNotesLabel' : 'showNotesLabel');
      return open;
    };
    const set = (a, open) => {
      const note = noteOf(a);
      if (!note) return;
      if (open) fitMargin(host);
      a.setAttribute('aria-expanded', String(open));
      note.classList.toggle('ds-open', open);
    };
    anchors.forEach((a) => {
      const note = noteOf(a);
      a.setAttribute('role', 'button');
      a.setAttribute('aria-controls', a.getAttribute('href').slice(1));
      set(a, false);
      const toggle = (e) => { e.preventDefault(); set(a, a.getAttribute('aria-expanded') !== 'true'); syncAll(); };
      a.addEventListener('click', toggle);
      a.addEventListener('keydown', (e) => { if (e.key === ' ') toggle(e); });
      if (note) {
        note.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(a, false); syncAll(); a.focus(); } });
      }
      a.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(a, false); syncAll(); } });
    });
    all.addEventListener('click', () => { const open = !syncAll(); anchors.forEach((a) => set(a, open)); syncAll(); });
    syncAll();
    host.append(h('div', { class: 'ds-passage-bar' }, all));
    fitMargin(host);
  }

  // ---------- timelines ----------
  function readSpec(host) {
    const s = host.querySelector(':scope > script[type="application/json"]');
    try { return s ? JSON.parse(s.textContent) : null; } catch (err) { console.warn('[discussion] bad JSON spec', err); return null; }
  }

  function drawTimeline(spec) {
    const tl = timelineLayout(spec);
    if (!tl) return null;
    const n = Math.max(1, tl.lanes.length);
    const items = tl.items.map((it) => {
      const li = h('li', { class: 'ds-ev' + (it.span ? ' ds-span' : '') + (it.approx ? ' ds-approx' : ''), 'data-lane': it.lane },
        h('p', { class: 'ds-ev-date' }, it.date, it.duration ? h('span', { class: 'ds-ev-dur', text: it.duration }) : null),
        h('div', { class: 'ds-ev-card' }, it.laneLabel ? h('span', { class: 'ds-ev-lane', text: it.laneLabel }) : null,
          rich('p', 'ds-ev-title', it.title), it.text ? rich('p', 'ds-ev-text', it.text) : null));
      li.style.setProperty('--lane', it.lane + 2);
      return li;
    });
    const out = h('div', { class: 'ds-render ds-tl' + (n > 3 ? ' ds-tl-stack' : ''), 'data-filter': tl.filter ? '1' : '' },
      tl.lanes.length > 1 ? h('div', { class: 'ds-tl-lanes', 'aria-hidden': 'true' }, h('span'), tl.lanes.map((l) => h('span', { text: l }))) : null,
      h('ol', { class: 'ds-tl-list', 'aria-label': spec.label || t('timelineLabel') }, items));
    out.style.setProperty('--lanes', n);
    return out;
  }

  function mountTimeline(host) {
    if (host.dataset.dsDone) return;
    host.dataset.dsDone = '1';
    let view = host.querySelector(':scope > .ds-render');
    if (!view) {
      const spec = readSpec(host);
      view = spec && drawTimeline(spec);
      if (!view) return;
      host.append(view);
    }
    if (!view.dataset.filter) return;
    const items = [...view.querySelectorAll('.ds-ev')];
    const labels = [...view.querySelectorAll('.ds-tl-lanes span')].slice(1).map((s) => s.textContent);
    const on = labels.map(() => true);
    const status = h('span', { class: 'ds-status', role: 'status', 'aria-live': 'polite' });
    const buttons = labels.map((label, i) => h('button', { type: 'button', class: 'btn ds-lane-btn', 'aria-pressed': 'true', text: label, onclick: (e) => {
      on[i] = !on[i];
      e.currentTarget.setAttribute('aria-pressed', String(on[i]));
      let shown = 0;
      items.forEach((li) => { const ok = on[+li.dataset.lane]; li.classList.toggle('ds-off', !ok); if (ok) shown++; });
      status.textContent = t('filterStatus', { shown, total: items.length });
    } }));
    view.prepend(h('div', { class: 'ds-tl-filter', role: 'group', 'aria-label': t('filterGroupLabel') }, buttons, status));
  }

  // ---------- argument maps ----------
  function drawArgmap(spec) {
    const types = O.argumentTypes || {};
    const roots = spec && (Array.isArray(spec.roots) ? spec.roots : spec.claim ? [spec.claim] : []);
    if (!roots || !roots.length) return null;
    const node = (n) => {
      const kind = String(n.type || 'claim');
      const ty = types[kind] || {};
      const kids = n.children || [];
      return h('li', { class: 'ds-am-node ds-am-' + kind.replace(/[^\w-]/g, '') + ' ds-line-' + (ty.line || 'solid') },
        h('div', { class: 'ds-am-card' },
          h('p', { class: 'ds-am-type' }, ty.mark ? h('span', { class: 'ds-am-mark', 'aria-hidden': 'true', text: ty.mark }) : null, ty.mark ? ' ' : null,
            ty.label || kind, ty.relation ? h('span', { class: 'ds-am-rel', text: ' · ' + ty.relation }) : null),
          rich('p', 'ds-am-text', n.text),
          n.note ? rich('p', 'ds-am-note', n.note) : null,
          n.source ? rich('p', 'ds-am-source', n.source) : null),
        kids.length ? h('details', { open: '' }, h('summary', { text: t(kids.length === 1 ? 'branchOne' : 'branchMany', { n: kids.length }) }), h('ul', null, kids.map(node))) : null);
    };
    return h('div', { class: 'ds-render' }, h('ul', { class: 'ds-am-tree', 'aria-label': spec.label || t('argmapLabel') }, roots.map(node)));
  }

  function mountArgmap(host) {
    if (host.dataset.dsDone) return;
    host.dataset.dsDone = '1';
    if (host.querySelector(':scope > .ds-render')) return;
    const spec = readSpec(host);
    const view = spec && drawArgmap(spec);
    if (view) host.append(view);
  }

  function mountTable(host) {
    if (host.hasAttribute('tabindex')) return;
    const caption = host.querySelector('caption');
    host.setAttribute('tabindex', '0');
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', (caption && caption.textContent.trim()) || t('tableLabel'));
  }

  Study.discussion = { countWords, formatResponses, parseDate, formatDate, dateValue, yearsBetween, timelineLayout, inlineParts, responseKey, responses };
  Study.define('discussion', {
    init() {
      // collapsed branches must be on paper too
      window.addEventListener('resize', () => document.querySelectorAll('.ds-margin').forEach(fitMargin));
      window.addEventListener('beforeprint', () => document.querySelectorAll('.ds-argmap details').forEach((d) => { d.open = true; }));
    },
    enhance(root) {
      Study.$$(root, '.ds-prompt').forEach(mountPrompt);
      Study.$$(root, '.ds-export').forEach(mountExport);
      Study.$$(root, '.ds-passage').forEach(mountPassage);
      Study.$$(root, '.ds-timeline').forEach(mountTimeline);
      Study.$$(root, '.ds-argmap').forEach(mountArgmap);
      Study.$$(root, '.ds-positions').forEach(mountTable);
    },
  });
})();
