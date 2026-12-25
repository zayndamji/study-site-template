/* equations: formulas are already MathML in the page. This only makes the ones that are wider
   than the screen scrollable by keyboard, and hands out their TeX source. */
(function () {
  'use strict';
  const opts = Study.options('equations');

  /* true if content of width `content` does not fit in `box` (1px of rounding is ignored) */
  const overflows = (content, box) => box > 0 && content - box > 1;

  /* the TeX source of the formula in (or around) an element, or '' */
  function source(el) {
    if (!el) return '';
    const host = (el.closest && el.closest('.tx')) || el;
    const note = host.querySelector && host.querySelector('annotation[encoding="application/x-tex"]');
    return note ? note.textContent : '';
  }

  function scrollable(box, on) {
    if (on) {
      box.setAttribute('tabindex', '0');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', opts.scrollLabel);
    } else if (box.getAttribute('tabindex') === '0') {
      ['tabindex', 'role', 'aria-label'].forEach((a) => box.removeAttribute(a));
    }
  }

  function measure(el) {
    if (el.classList.contains('tx-scroll')) {
      scrollable(el, overflows(el.scrollWidth, el.clientWidth));
      return;
    }
    const math = el.querySelector('math');
    const parent = el.parentElement;
    if (!math || !parent || !parent.clientWidth) return;   // hidden: measured when it gets a size
    el.classList.remove('tx-wide');
    const wide = overflows(math.getBoundingClientRect().width, parent.clientWidth);
    el.classList.toggle('tx-wide', wide);
    scrollable(el, wide);
  }

  let observer = null;
  const watched = new Map();   // observed element -> formulas inside it
  function watch(el) {
    if (el.dataset.txWatched) return;
    el.dataset.txWatched = '1';
    measure(el);
    if (typeof ResizeObserver === 'undefined') return;
    if (!observer) observer = new ResizeObserver((entries) => entries.forEach((e) => (watched.get(e.target) || []).forEach(measure)));
    const box = el.classList.contains('tx-scroll') ? el : el.parentElement;
    if (!box) return;
    if (!watched.has(box)) { watched.set(box, []); observer.observe(box); }
    watched.get(box).push(el);
  }

  Study.tex = { source, overflows };
  Study.define('equations', {
    init() {
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => watched.forEach((list) => list.forEach(measure)));
    },
    enhance(root, S) {
      S.$$(root, '.tx-scroll, .tx-inline').forEach(watch);
    },
  });
})();
