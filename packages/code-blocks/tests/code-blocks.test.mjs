import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pkg = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(pkg, 'code-blocks.js'), 'utf8');

function load(options = {}) {
  const Study = { options: () => ({ markLabel: 'marked line', ...options }), define() {}, $$: () => [] };
  vm.runInNewContext(source, { Study, window: {}, document: {} });
  return Study.code;
}
const code = load();
/** The non-plain tokens as "class:text" strings. */
const marks = (text, lang, api = code) => Array.from(api.tokens(text, lang)).filter(([c]) => c).map(([c, s]) => c.slice(3) + ':' + s);
const has = (text, lang, ...expected) => {
  const got = marks(text, lang);
  expected.forEach((e) => assert.ok(got.includes(e), `${lang} ${JSON.stringify(text)}: no ${e} in ${JSON.stringify(got)}`));
};
const lacks = (text, lang, cls) => assert.deepEqual(marks(text, lang).filter((m) => m.startsWith(cls + ':')), [], `${lang} ${text}`);

test('C and C++: preprocessor, fixed-width types, literals, raw strings', () => {
  has('#include <stdio.h> // io', 'c', 'pre:#include', 'str:<stdio.h>', 'com:// io');
  has('#define N 10', 'c', 'pre:#define', 'num:10');
  has('uint8_t a = 0b1010u; my_size_t b = 1\'000\'000ULL;', 'c', 'ty:uint8_t', 'num:0b1010u', 'ty:my_size_t', 'num:1\'000\'000ULL');
  has('char c = \'\\n\'; wchar_t *w = L"hi";', 'c', 'ty:char', "str:'\\n'", 'str:L"hi"');
  has('auto s = R"x(a)" b)x"; f(1);', 'cpp', 'str:R"x(a)" b)x"', 'fn:f', 'num:1');
});

test('Python: prefixes, decorators, triple quotes', () => {
  has('@dataclass\nx = f"a{1}" + r"\\d" + b\'z\'', 'py', 'pre:@dataclass', 'str:f"a{1}"', 'str:r"\\d"', "str:b'z'");
  has('s = """two\n"lines" """ # c', 'py', 'str:"""two\n"lines" """', 'com:# c');
  has('y = a @ b', 'py');
  lacks('y = a @ b', 'py', 'pre');
});

test('JavaScript and TypeScript: template strings and regex versus division', () => {
  has('const s = `a\n${b}`;', 'js', 'kw:const', 'str:`a\n${b}`');
  has('x = /a\\/b[/]c/g; return /y/.test(s)', 'js', 'str:/a\\/b[/]c/g', 'str:/y/');
  lacks('a = b / c / d; e = (f) / 2 / g[0] / 1; i++ / 2 / 3', 'js', 'str');
  has('interface Pt { n: number }', 'ts', 'kw:interface', 'ty:number', 'ty:Pt');
});

test('assembly: AT&T, Intel, ARM and disassembly', () => {
  has('  mov $0x10,%eax # ten', 'asm', 'kw:mov', 'num:$0x10', 'ty:%eax', 'com:# ten');
  has('start:  mov eax, 5 ; five', 'asm', 'fn:start:', 'kw:mov', 'ty:eax', 'num:5', 'com:; five');
  has('.L3:\n\tadd r0, r1, #4 @ inc\n\tldr x0, [sp, #-16]!', 'asm', 'fn:.L3:', 'kw:add', 'ty:r0', 'num:#4', 'com:@ inc', 'kw:ldr', 'num:#-16');
  has('#include "x.h"\n  .globl main // c', 'asm', 'com:#include "x.h"', 'pre:.globl', 'com:// c');
  has('  401136:\t48 89 e5             \tmov    %rsp,%rbp', 'asm', 'addr:401136:', 'addr:48 89 e5', 'kw:mov', 'ty:%rsp');
  has('   4:\td10083ff \tsub sp, sp, #0x20', 'asm', 'addr:d10083ff', 'kw:sub', 'num:#0x20');
  has('  fa:\t55                   \tpush %rbp', 'asm', 'addr:fa:', 'addr:55', 'kw:push');
  has('0000000000401136 <main>:', 'asm', 'addr:0000000000401136', 'fn:<main>:');
  has('lw $t0, 4($sp)', 'asm', 'kw:lw', 'ty:$t0', 'ty:$sp', 'num:4');
  has('rep movsb', 'asm', 'kw:rep', 'kw:movsb');
});

test('shell, console and makefile', () => {
  has('if [ -n "$x" ]; then echo ${y} $1 # note\nfi', 'sh', 'kw:if', 'str:"$x"', 'kw:then', 'fn:echo', 'ty:${y}', 'ty:$1', 'com:# note', 'kw:fi');
  has('N=3\nls a#b | wc -l', 'bash', 'ty:N', 'num:3', 'fn:ls', 'fn:wc');
  lacks('ls a#b', 'bash', 'com');
  assert.deepEqual(marks("$ echo 'hi' # c\nit's $HOME 42\n$ ls \\\n> -l", 'console'), ['pre:$', 'fn:echo', "str:'hi'", 'com:# c', 'pre:$', 'fn:ls', 'pre:>']);
  has('CC := gcc\nall: main.o\n\t$(CC) -o $@ $^ # link\nifeq ($(D),1)\nendif', 'make', 'ty:CC', 'fn:all', 'ty:$(CC)', 'ty:$@', 'ty:$^', 'com:# link', 'kw:ifeq', 'kw:endif');
});

test('data and maths languages', () => {
  has("select name from t where x = 'it''s' -- c", 'sql', 'kw:select', 'kw:from', "str:'it''s'", 'com:-- c');
  has('x <- c(TRUE, NA) # v\ny.z <- "s"', 'r', 'fn:c', 'kw:TRUE', 'kw:NA', 'com:# v', 'str:"s"');
  has("B = A' * x.' + C(1)'; % t", 'matlab', 'num:1', 'com:% t');
  lacks("B = A' * x.' + C(1)'; y = [1 2]';", 'matlab', 'str');
  has("s = ['ab' 'it''s'];", 'octave', "str:'ab'", "str:'it''s'");
  has("%{\nblock\n%}\nx = 1", 'matlab', 'com:%{\nblock\n%}', 'num:1');
});

test('hardware description languages', () => {
  has("`timescale 1ns\nassign y = 4'b10x1 | '0; $display(\"a\");", 'sv', 'pre:`timescale', 'kw:assign', "num:4'b10x1", "num:'0", 'fn:$display', 'str:"a"');
  has("ENTITY e IS -- c\nif clk'event and clk = '1' then x\"FF\"", 'vhdl', 'kw:ENTITY', 'kw:IS', 'com:-- c', "str:'1'", 'num:x"FF"');
});

test('markup, data and diff formats', () => {
  has('<!-- c --><a href="x" id=y>t &amp; u\'s</a>', 'html', 'com:<!-- c -->', 'kw:<a', 'ty:href', 'str:"x"', 'str:y', 'num:&amp;', 'kw:</a', 'kw:>');
  lacks("<p>it's</p>", 'xml', 'str');
  has('@media print { a:hover { color: #fff; margin: -2px } }', 'css', 'kw:@media', 'ty:color', 'num:#fff', 'ty:margin', 'num:-2px');
  assert.ok(!marks('@media print { a:hover { } }', 'css').includes('ty:a'));
  has('{"a": [1, -2.5e3, true, "b"]}', 'json', 'ty:"a"', 'num:-2.5e3', 'kw:true', 'str:"b"');
  has('--- a/f\n+++ b/f\n@@ -1 +1 @@\n-old\n+new\n  +same', 'diff', 'pre:--- a/f', 'fn:@@ -1 +1 @@', 'del:-old', 'add:+new');
  assert.equal(marks('  +same', 'diff').length, 0);
});

test('other languages', () => {
  has("fn f<'a>(x: &'a u8) -> char { println!(\"{}\", 'y') /* a /* b */ c */ }", 'rs', 'kw:fn', "ty:'a", 'ty:u8', 'fn:println!', "str:'y'", 'com:/* a /* b */ c */');
  has('func main() { s := `raw` }', 'go', 'kw:func', 'str:`raw`', 'fn:main');
  has("f x' = x' -- c\n{- a {- b -} -}", 'hs', 'com:-- c', 'com:{- a {- b -} -}');
  has('val x: Int = 1', 'kotlin', 'kw:val', 'ty:Int');
  has('guard let y = x else { }', 'swift', 'kw:guard', 'kw:let');
});

test('custom languages and extra keywords', () => {
  const api = load({ languages: { pseudo: { kw: 'repeat until', line: '//', aliases: 'pc' }, c: { kw: 'unless' } }, types: ['widget'] });
  assert.deepEqual(marks('repeat x // c', 'pc', api), ['kw:repeat', 'com:// c']);
  assert.deepEqual(marks('unless (x) return widget;', 'c', api), ['kw:unless', 'kw:return', 'ty:widget']);
  assert.ok(api.languages.includes('pseudo'));
  api.register('lua', { kw: ['local'], line: '--', block: ['--[[', ']]'], str: ['"'] });
  assert.deepEqual(marks('local a --[[ x\ny ]] "s"', 'lua', api), ['kw:local', 'com:--[[ x\ny ]]', 'str:"s"']);
  api.register('mysh', { extends: 'bash', kw: 'sudo' });
  assert.ok(marks('sudo ls', 'mysh', api).includes('kw:sudo'));
  assert.ok(!marks('sudo ls', 'bash', api).includes('kw:sudo'));
});

test('unknown language and text stay plain; lines and marks', () => {
  assert.deepEqual(marks('if x', 'nope'), []);
  assert.deepEqual(marks('if x', 'constructor'), []);
  assert.deepEqual(marks('if x', 'text'), []);
  const html = code.lines('/* a\nb */\nx', 'c', { mark: '2' });
  assert.equal((html.match(/class="cb-line/g) || []).length, 3);
  assert.match(html, /cb-on" data-line="2"><span class="cb-sr">marked line: <\/span><span class="cb-com">b \*\//);
});

test('fuzz: tokens always join back to the input, in every language', () => {
  const pieces = ['"', "'", '`', '/*', '*/', '//', '#', '\\', '\n', ' ', '\t', '"""', 'R"(', ')"', '{', '}', '(', ')', '<', '>', '</', '<!--', '-->', '&', '$', '${', '$(', '%', '%{', '%}', ';', ':', '=', '@', '@@', '+', '-', '--', '{-', '-}', 'if', 'x', 'r#', 'ff:', '0x', '4\'b', '1.', '.', '/', '[', ']', '!', ',', 'é', '\u{1F600}', '\r'];
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (const lang of code.languages) {
    for (let k = 0; k < 250; k++) {
      let s = '';
      for (let j = rnd(40); j > 0; j--) s += pieces[rnd(pieces.length)];
      assert.equal(Array.from(code.tokens(s, lang), (x) => x[1]).join(''), s, lang + ' ' + JSON.stringify(s));
    }
  }
});

test('long unterminated input finishes quickly', () => {
  const start = Date.now();
  for (const lang of code.languages) {
    for (const unit of ['"a\\', "'", '/*', '<a ', 'x', '{- ', '$(', '1 ', '%{\n', 'a:', '/a', 'R"(']) {
      const s = unit.repeat(1500);
      assert.equal(Array.from(code.tokens(s, lang), (x) => x[1]).join(''), s);
    }
  }
  assert.ok(Date.now() - start < 30000);
});

test('build.py knows the same languages and aliases', () => {
  const py = JSON.parse(execFileSync('python3', ['-B', '-c', 'import json,build;print(json.dumps([build.LANGUAGES,build.ALIASES]))'], { cwd: pkg }).toString());
  assert.deepEqual(py[0].sort(), Array.from(code.languages).sort());
  assert.deepEqual(py[1], { ...code.aliases });
});

test('console: debugger and interpreter prompts, and prompts a block adds', () => {
  const api = load({ prompts: ['(gdb)', '>>>'] });
  assert.deepEqual(marks('(gdb) print x\n$1 = 2', 'console', api), ['pre:(gdb)']);
  assert.deepEqual(marks('>>> for i in r:\n...     pass\n... done', 'console', api), ['pre:>>>', 'pre:...', 'pre:...']);
  assert.deepEqual(marks('... loading', 'console', api), []);
  assert.deepEqual(marks('# a comment in the output', 'console', api), []);
  const root = Array.from(api.tokens('# apt update', 'console', { prompts: '#' })).filter(([c]) => c);
  assert.deepEqual(root.map((t) => t[1]), ['#', 'apt']);
});
