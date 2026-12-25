import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const Study = { options: () => ({}), define() {}, $$: () => [] };
vm.runInNewContext(fs.readFileSync(path.join(pkg, 'output-quiz.js'), 'utf8'), { Study, document: {}, window: {} });
const { dedent, compare } = Study.outputQuiz;
const block = (...lines) => '\n' + lines.join('\n') + '\n    ';
const read = (raw, tag = 4, parent = 2, mode = 'auto') => dedent(raw, mode, tag, parent);
const accepts = (d, given) => [d.text, ...d.also].some((e) => compare(e, given, {}).ok);

test('markup indentation goes, printed padding stays', () => {
  assert.equal(read(block('      1', '      2 even')).text, '1\n2 even');
  assert.equal(read(block('        7', '       42')).text, '  7\n 42');   // all lines padded, indented with the markup
  assert.equal(read(block('  7', ' 42')).text, '  7\n 42');               // written left of the tag: as is
  assert.equal(read(block('      #', '     ##')).text, '  #\n ##');
  assert.ok(accepts(read(block('      #', '     ##')), ' #\n##'));
});

test('real padded output is never marked wrong', () => {
  for (const src of [block('        7', '       42'), block('  7', ' 42'), block('      7', '     42')]) {
    assert.ok(accepts(read(src), '  7\n 42'), JSON.stringify(src));
  }
  assert.ok(accepts(read(block('      7', '      8')), '  7\n  8'));       // one indent step of padding: either reading
  assert.ok(accepts(read(block('      7', '      8')), '7\n8'));
  assert.ok(!accepts(read(block('        7', '       42')), '7\n42'));
});

test('dedent "true" and "false"', () => {
  assert.equal(read(block('  7', ' 42'), 4, 2, 'true').text, ' 7\n42');
  assert.equal(read(block('  7', ' 42'), 0, 0, 'false').text, '  7\n 42');
});

test('markup at the left margin still dedents', () => {
  assert.equal(dedent('\n  1\n  2\n', 'auto', 0, 0).text, '1\n2');
});
