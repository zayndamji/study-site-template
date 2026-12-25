import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const Study = { options: () => ({}), define() {}, $$: () => [] };
vm.runInNewContext(fs.readFileSync(path.join(pkg, 'memory-diagram.js'), 'utf8'), { Study, document: {}, window: {} });
const md = Study.memory;
const plain = (v) => JSON.parse(JSON.stringify(v));

const scene = {
  stack: [
    { name: 'main', vars: [{ name: 'x', value: '3', id: 'ix' }, { name: 'arr', cells: ['1', '2', '3'] }] },
    { name: 'f', id: 'outer', vars: [{ name: 'n', value: '2' }] },
    { name: 'f', done: true, vars: [{ name: 'n', value: '1' }] },
  ],
  heap: [{ id: 'h', cells: ['1'] }],
};

test('pointer targets: heap first, then variable ids and frame-qualified names', () => {
  const at = (to) => plain(md.resolveTarget(scene, to));
  assert.deepEqual(at('h#0'), { heap: 'h' });
  assert.deepEqual(at('ix'), { frame: 0, v: 0, cell: null, dangling: false });
  assert.deepEqual(at('main.x'), { frame: 0, v: 0, cell: null, dangling: false });
  assert.deepEqual(at('main.arr#2'), { frame: 0, v: 1, cell: 2, dangling: false });
  assert.deepEqual(at('f.n'), { frame: 2, v: 0, cell: null, dangling: true });      // the newest frame of that name
  assert.deepEqual(at('outer.n'), { frame: 1, v: 0, cell: null, dangling: false }); // a frame id picks one
  assert.equal(md.resolveTarget(scene, 'main.arr#3'), null);
  assert.equal(md.resolveTarget(scene, 'main.x#1'), null);
  assert.equal(md.resolveTarget(scene, 'main.y'), null);
});

test('a heap object wins over a frame of the same name', () => {
  const s = { stack: scene.stack, heap: [{ id: 'main', fields: [{ name: 'x', value: 1 }] }] };
  assert.deepEqual(plain(md.resolveTarget(s, 'main.x')), { heap: 'main' });
});

test('blocks become proportional cells with one brace each', () => {
  const text = { header: 'hdr', payload: 'data', footer: 'ftr', free: 'free', block: '{label}: {size} B', unnamed: '{size} B' };
  const { cells, braces } = plain(md.expandBlocks([
    { label: 'a', size: 48, header: 8, footer: 8, value: '48|1' },
    { size: 32, header: 8, free: true },
  ], text));
  assert.deepEqual(cells.map((c) => [c.size, c.value, c.name]), [
    [8, '48|1', 'a.header'], [32, 'data', 'a'], [8, '48|1', 'a.footer'],
    [8, 'hdr', 'block1.header'], [24, 'free', 'block1'],
  ]);
  assert.deepEqual(braces, [{ from: 0, to: 2, label: 'a: 48 B' }, { from: 3, to: 4, label: '32 B' }]);
});
