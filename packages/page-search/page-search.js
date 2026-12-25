/* page-search: below the home catalog, list the sections whose text matches the search box.
   The index (window.STUDY_SEARCH, written by build.py) loads the first time someone searches. */
(function () {
  'use strict';
  const O = Study.options('page-search');
  const fill = (s, vals) => String(s || '').replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
  /** Lower case without accents or vowel points → { text, at }: at[i] is where character i stood in the original. */
  function folded(s) {
    let text = '';
    const at = [];
    let pos = 0;
    for (const c of String(s)) {
      const f = c.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
      for (let k = 0; k < f.length; k++) at.push(pos);
      text += f;
      pos += c.length;
    }
    at.push(pos);
    return { text, at };
  }
  const fold = (s) => folded(s).text;
  const prepared = new WeakMap();

  /** Sections holding every word of the query, best first: [{page, id, title, text, at, length}]. */
  function search(pages, query) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const phrase = words.join(' ');
    const hits = [];
    pages.forEach((page) => {
      if (!prepared.has(page)) prepared.set(page, page.sections.map((s) => [fold(s[1]), folded(s[2])]));
      prepared.get(page).forEach(([title, { text, at }], i) => {
        if (!words.every((w) => title.includes(w) || text.includes(w))) return;
        const whole = text.indexOf(phrase);
        const word = whole >= 0 ? phrase : words.find((w) => text.includes(w));
        const score = (words.every((w) => title.includes(w)) ? 2 : 0) + (whole >= 0 ? 1 : 0);
        hits.push({ page, id: page.sections[i][0], title: page.sections[i][1], text: page.sections[i][2], at: word ? at[text.indexOf(word)] : -1, length: word ? at[text.indexOf(word) + word.length] - at[text.indexOf(word)] : 0, score });
      });
    });
    return hits.sort((a, b) => b.score - a.score);   // stable: reading order within a score
  }

  /** [before, match, after] around a hit, cut at spaces. */
  function snippet(hit, size) {
    if (hit.at < 0) return [hit.text.slice(0, size) + (hit.text.length > size ? '…' : ''), '', ''];
    let from = Math.max(0, hit.at - Math.floor(size / 3));
    let to = Math.min(hit.text.length, from + size + hit.length);
    if (from) { const sp = hit.text.indexOf(' ', from); if (sp >= 0 && sp < hit.at) from = sp + 1; }
    if (to < hit.text.length) { const sp = hit.text.lastIndexOf(' ', to); if (sp > hit.at + hit.length) to = sp; }
    const end = hit.at + hit.length;
    return [(from ? '…' : '') + hit.text.slice(from, hit.at), hit.text.slice(hit.at, end), hit.text.slice(end, to) + (to < hit.text.length ? '…' : '')];
  }

  let loading = null;
  function load() {
    if (!loading) {
      loading = new Promise((done, fail) => {
        if (window.STUDY_SEARCH) { done(window.STUDY_SEARCH); return; }
        const meta = document.querySelector('meta[name="page-search-index"]');
        const s = document.createElement('script');
        s.src = meta ? meta.content : '';
        s.onload = () => (window.STUDY_SEARCH ? done(window.STUDY_SEARCH) : fail(new Error('empty index')));
        s.onerror = () => fail(new Error('index not found'));
        document.head.append(s);
      });
      loading.catch(() => { loading = null; });
    }
    return loading;
  }

  Study.pageSearch = { search, snippet, load };
  Study.define('page-search', {
    init(S) {
      const catalog = document.querySelector('.catalog');
      const input = document.getElementById('catalog-search');
      if (!catalog || !input) return;
      const status = S.h('p', { class: 'sr-only', role: 'status' });
      const list = S.h('ol', { class: 'ps-list' });
      const more = S.h('p', { class: 'ps-more', hidden: true });
      const box = S.h('section', { class: 'ps-results', 'aria-labelledby': 'ps-heading', hidden: true },
        S.h('h2', { id: 'ps-heading', text: O.heading }), list, more);
      catalog.after(status, box);
      const empty = document.getElementById('empty-state');
      let turn = 0;

      function show(hits, count) {
        list.replaceChildren(...hits.slice(0, O.limit).map((hit) => {
          const [a, m, b] = snippet(hit, O.snippet);
          return S.h('li', null, S.h('a', { href: hit.page.href + '#' + encodeURIComponent(hit.id) },
            S.h('span', { class: 'ps-title', text: hit.title }), ' ', S.h('span', { class: 'ps-page', text: hit.page.title })),
          S.h('p', { class: 'ps-text' }, a, m ? S.h('mark', { text: m }) : null, b));
        }));
        more.hidden = hits.length <= O.limit;
        more.textContent = fill(O.moreText, { n: hits.length - O.limit });
        box.hidden = !hits.length;
        status.textContent = hits.length === 1 ? O.countOne : hits.length ? fill(O.countText, { n: hits.length }) : '';
        if (empty) empty.hidden = count > 0 || hits.length > 0;
      }
      S.on('home:filter', ({ query, count }) => {
        const mine = ++turn;
        if (query.length < O.minLength) { show([], count); if (empty) empty.hidden = count > 0; return; }
        load().then((pages) => { if (mine === turn) show(search(pages, query), count); },
          () => { if (mine === turn) { show([], count); status.textContent = O.errorText; } });
      });
    },
  });
})();
