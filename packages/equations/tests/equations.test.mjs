import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function load() {
  const defs = {};
  const Study = {
    options: () => ({ scrollLabel: 'Scrolls' }),
    define: (n, d) => { defs[n] = d; },
    $$: (root, sel) => root.all(sel),
  };
  vm.runInNewContext(fs.readFileSync(new URL('../equations.js', import.meta.url), 'utf8'), { Study, document: {} });
  return { Study, def: defs.equations };
}

function box(scrollWidth, clientWidth) {
  const attrs = {};
  return {
    scrollWidth, clientWidth, dataset: {}, attrs,
    classList: { contains: (c) => c === 'tx-scroll' },
    setAttribute: (k, v) => { attrs[k] = v; },
    getAttribute: (k) => attrs[k],
    removeAttribute: (k) => { delete attrs[k]; },
  };
}

test('overflow ignores rounding and hidden boxes', () => {
  const { Study } = load();
  assert.equal(Study.tex.overflows(301, 300), false);
  assert.equal(Study.tex.overflows(302, 300), true);
  assert.equal(Study.tex.overflows(50, 0), false);
});

test('source reads the annotation of the enclosing formula', () => {
  const { Study } = load();
  const host = { querySelector: () => ({ textContent: 'x^2' }) };
  assert.equal(Study.tex.source({ closest: () => host }), 'x^2');
  assert.equal(Study.tex.source({ closest: () => null, querySelector: () => null }), '');
  assert.equal(Study.tex.source(null), '');
});

test('only wide formulas become keyboard scroll regions, once', () => {
  const { def, Study } = load();
  const wide = box(500, 300);
  const narrow = box(200, 300);
  const root = { all: () => [wide, narrow] };
  def.enhance(root, Study);
  def.enhance(root, Study);
  assert.deepEqual(wide.attrs, { tabindex: '0', role: 'group', 'aria-label': 'Scrolls' });
  assert.deepEqual(narrow.attrs, {});
});
