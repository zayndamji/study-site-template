import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const here = new URL('.', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('../package.json', here), 'utf8'));
const options = Object.fromEntries(Object.entries(meta.options).map(([k, v]) => [k, v.default]));
const saved = {};
const Study = {
  options: () => options,
  define: () => {},
  store: { get: (k, d) => (k in saved ? saved[k] : d) },
  $$: (root, sel) => root.querySelectorAll(sel),
};
vm.runInNewContext(readFileSync(new URL('../discussion.js', here), 'utf8'), { Study, window: {}, document: {}, Intl });
const D = Study.discussion;
const plain = (v) => JSON.parse(JSON.stringify(v));

test('word count', () => {
  assert.equal(D.countWords(''), 0);
  assert.equal(D.countWords('  one two\n\nthree  '), 3);
  assert.equal(D.countWords("don't stop - well-known"), 3);
  assert.equal(D.countWords('first—second … !'), 2);
  assert.equal(D.countWords('1999 is a year'), 4);
  assert.ok(D.countWords('我喜欢读书') > 1);
});

test('dates (the same table as tests/test_discussion.py)', () => {
  const table = JSON.parse(readFileSync(new URL('dates.json', here), 'utf8'));
  for (const [input, want] of table) {
    const got = D.parseDate(input);
    assert.deepEqual(got && [got.y, got.m, got.d, got.circa], want, JSON.stringify(input));
  }
});

test('span length skips the missing year 0', () => {
  assert.equal(D.yearsBetween(D.parseDate('27 BCE'), D.parseDate('14 CE')), 40);
  assert.equal(D.yearsBetween(D.parseDate(1870), D.parseDate(1885)), 15);
});

test('timeline layout orders events, assigns lanes and writes dates', () => {
  const tl = D.timelineLayout({
    lanes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    events: [
      { date: '1066-10-14', title: 'day', lane: 'b' },
      { date: '44 BC', title: 'bce', lane: 'a' },
      { date: -500, end: '-480', approx: true, title: 'span', lane: 'a' },
    ],
  });
  assert.deepEqual(plain(tl.items.map((i) => i.title)), ['span', 'bce', 'day']);
  assert.deepEqual(plain(tl.items.map((i) => i.date)), ['c. 500 BCE – 480 BCE', '44 BCE', '14 October 1066 CE']);
  assert.deepEqual(plain(tl.items.map((i) => i.lane)), [0, 0, 1]);
  assert.equal(tl.items[0].duration, 'c. 20 years');
  assert.equal(tl.filter, true);
  assert.equal(D.timelineLayout({ events: [{ date: 'soon', title: 'x' }] }), null);
});

test('CE is written only when a timeline also has BCE dates', () => {
  assert.equal(D.timelineLayout({ events: [{ date: 1817, title: 'x' }] }).items[0].date, '1817');
});

test('combined responses text', () => {
  assert.equal(D.formatResponses([{ question: 'Why?', response: 'Because.\n' }, { question: 'How?', response: ' ' }], 'Page', '(none)'),
    'Page\n\n1. Why?\n\nBecause.\n\n---\n\n2. How?\n\n(none)\n');
});

test('saved responses are read by data-id', () => {
  saved[D.responseKey('q1')] = 'kept';
  const prompt = { dataset: { id: 'q1' }, querySelector: (s) => (s === '.ds-q' ? { textContent: ' A\n question? ' } : null) };
  assert.deepEqual(plain(D.responses({ querySelectorAll: () => [prompt] })), [{ id: 'q1', question: 'A question?', response: 'kept' }]);
});

test('inline markup of spec text', () => {
  assert.deepEqual(plain(D.inlineParts('a *b* [c](#d) 2 * 3 * 4 [@k]')),
    ['a ', { em: ['b'] }, ' ', { href: '#d', parts: ['c'] }, ' 2 * 3 * 4 [@k]']);
  assert.deepEqual(plain(D.inlineParts('[x](javascript:alert)')), ['[x](javascript:alert)']);
});

test('the length of an approximate span is approximate', () => {
  const t = D.timelineLayout({ events: [{ date: 'c. 384 BCE', end: '322 BCE', title: 't' }] }, options);
  assert.equal(t.items[0].duration, 'c. 62 years');
});
