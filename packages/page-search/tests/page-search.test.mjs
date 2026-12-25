import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const Study = { options: () => ({}), define() {} };
vm.runInNewContext(fs.readFileSync(new URL('../page-search.js', import.meta.url), 'utf8'), { Study, window: {}, document: {} });
const { search, snippet } = Study.pageSearch;
const pages = [
  { href: 'a.html', title: 'A', sections: [['s1', 'Harbours', 'Ships wait for the tide.'], ['s2', 'Tide tables', 'Printed each year in Málaga.']] },
  { href: 'b.html', title: 'B', sections: [['s1', 'Notes', 'The x86 family. A table of tides, for the tide tables.']] },
];
const ids = (q) => Array.from(search(pages, q), (h) => h.page.title + h.id);

test('all words must occur; headings first', () => {
  assert.deepEqual(ids('tide'), ['As2', 'As1', 'Bs1']);
  assert.deepEqual(ids('tide tables'), ['As2', 'Bs1']);
  assert.deepEqual(ids('x86'), ['Bs1']);
  assert.deepEqual(ids('nothing'), []);
  assert.deepEqual(ids('  '), []);
});
test('accents and case are ignored, the excerpt keeps them', () => {
  const [hit] = search(pages, 'MALAGA');
  assert.equal(snippet(hit, 40)[1], 'Málaga');
});
test('a hit in the heading only has no marked word', () => {
  const [hit] = search(pages, 'harbours');
  assert.deepEqual(Array.from(snippet(hit, 10)), ['Ships wait…', '', '']);
});
