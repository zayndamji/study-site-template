# code-blocks — highlighted code listings

## What it does
Colours code in `<pre>` blocks (keywords, type names, strings, numbers, comments, preprocessor lines,
function calls) for many languages (listed below). A block can **mark lines** (a soft highlight with
an edge, e.g. the line a passage is about), show **line numbers**, and carry a **file-name caption**.
Inline `<code>` that names its language is coloured too. Highlighting is done in the browser from the
block's plain text, so the source stays readable and copy-paste gives the original code.

## Enable
```json
"packages": { "code-blocks": { "defaultLang": "cpp" } }
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `defaultLang` | `""` | Language of a `<pre>` that names none; `""` = leave such blocks alone |
| `lineNumbers` | `false` | Number every block's lines (a block overrides it with `data-numbers`) |
| `inline` | `false` | Also colour inline `<code>` without a language, in `defaultLang` |
| `types` | `[]` | Extra identifiers to colour as type names (capitalised identifiers already are) |
| `titleLabel` | `"{title}"` | Caption text for `data-title` |
| `prompts` | `["(gdb)", ">>>"]` | Console prompts besides `$`, `%` and `user@host` |
| `markLabel` | `"marked line"` | Screen-reader note on a marked line |
| `languages` | `{}` | Languages to add, or extra keywords for known ones (see below) |

## Languages
| Name | Also accepted | Notes |
|---|---|---|
| `cpp` | `c++` `cc` `h` `hpp` | fixed-width and other `*_t` types, `0b` literals, raw strings |
| `c` | | as above, without the C++ extras |
| `java` | | annotations |
| `js`, `ts` | `javascript` `jsx` `mjs`; `typescript` `tsx` | template strings, regular expressions |
| `py` | `python` `python3` | `f""` `r""` `b""` prefixes, decorators, triple quotes |
| `rust`, `go`, `swift`, `kotlin`, `haskell` | `rs`; `golang`; `kt` `kts`; `hs` | |
| `asm` | `s` `assembly` `nasm` `gas` `x86` `arm` `riscv` `mips` | AT&T, Intel and ARM / RISC operands; disassembler address and byte columns |
| `bash` | `sh` `shell` `zsh` | |
| `console` | `terminal` `shell-session` `shellsession` | lines starting with `$ ` (or `user@host:~$ `) and their `\` continuations are commands; the rest is output. Other prompts: see below |
| `makefile` | `make` `mk` | |
| `sql`, `r` | | SQL keywords in either case |
| `matlab` | `m` `octave` | `'` after a name or bracket is the transpose, otherwise it opens a string |
| `verilog` | `v` `sv` `systemverilog` | sized literals such as `4'b1010` |
| `vhdl` | `vhd` | keywords in either case |
| `json`, `html`, `css` | `jsonc`; `xml` `htm` `svg` | script and style contents inside markup are not coloured separately |
| `diff` | `patch` | added and removed lines (the `+` / `-` stays, so colour is not the only signal) |
| `text` | `plain` `none` | no colours, but marks, numbers and captions still work |

In a `console` block, `(gdb)` and `>>>` (with `...` continuations) are prompts too, and the rest of such a
line is left plain. Others are added with the `prompts` option or per block, separated by `|`: a root
shell is `<pre data-lang="console" data-prompts="#">`. A prompt ending in `$`, `#` or `%` starts a shell
command. `#` is not one by default, because output often has lines that start with it.

The highlighter is a light one: it colours tokens and does not parse, so unusual constructs
(heredocs, string interpolation, nested generics of quotes) may be coloured simply.

`study.py check` reports a language name it does not know (on a `pre` or an inline `code`), an
unknown `defaultLang`, a bad `languages` entry, and a `data-mark` line that the listing does not have.

### Adding a language or keywords
```json
"code-blocks": { "languages": {
  "pseudo": { "kw": "procedure for each in do if then else end return", "line": "//", "str": ["\""] },
  "c":      { "kw": "unless" },
  "mysh":   { "extends": "bash", "kw": "sudo", "aliases": ["ms"] }
} }
```
| Key | Meaning |
|---|---|
| `extends` | Start from a known language |
| `kw`, `ty` | Keywords and type names (string or list), added to any already there |
| `line` | Line-comment marker(s) |
| `block` | `[open, close]`, or a list of such pairs |
| `str` | Quote characters for strings |
| `caseInsensitive` | Keywords match in either case |
| `functions` | `false` = do not colour a name before `(` |
| `aliases` | Other names for the language |

A new language with no settings knows only strings, numbers and calls. If a site script adds a
language with `Study.code.register`, also list its name here (`{}` is enough) so that
`study.py check` knows it.

## Markup
```html
<pre data-lang="cpp" data-mark="3" data-title="count.cpp">
int countHeads(int flips) {
    int heads = 0;
    for (int i = 0; i &lt; flips; i++) { … }
}
</pre>
<pre><code class="language-py">print("hello")</code></pre>     <!-- class form also works -->
<p>Call <code data-lang="cpp">size()</code> first.</p>
```
- `data-lang` (or `class="language-x"` on the `pre` or its `code`): the language.
- `data-mark="2,5-7"`: lines to mark (1-based).
- `data-numbers="true|false"`: line numbers for this block.
- `data-title`: caption above the block (the block is wrapped in `figure.cb-figure`).
- A listing wider than its column scrolls in its own box; the core makes it keyboard-focusable and names
  it with `labels.scrollRegion` from `site.json`.
- Write `<`, `>`, `&` as entities, as in any HTML. A common leading indent and the first and last blank
  lines are removed, so a block can be indented with the surrounding markup.

Colours are the custom properties `--cb-kw --cb-ty --cb-str --cb-num --cb-com --cb-pre --cb-fn
--cb-add --cb-del --cb-com-mark
--cb-mark --cb-mark-edge` (light and dark values are set); token classes are `.cb-kw`, `.cb-ty`, ….

## JavaScript API
`Study.code`:
- `tokens` and `lines` also take `{prompts: "a|b"}`; `highlight(text, lang)` → HTML with token spans; `lines(text, lang, {mark})` → HTML with one
  `<span class="cb-line" data-line="n">` per line (`mark`: `"2,4-5"` or a Set of line numbers);
- `render(pre)` (for blocks a script adds; `Study.enhance(el)` also works), `tidy(text)` (strip the
  common indent), `tokens(text, lang)` → `[[class, text], …]` (the texts join back to the input),
  `lang(name)` (resolve an alias), `languages`, `aliases`;
- `register(name, settings)` adds a language or keywords, with the keys above. Call it from the site's
  own script, before the page finishes loading (blocks already rendered are not redone).
