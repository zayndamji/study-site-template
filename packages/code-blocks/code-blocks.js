/* ==========================================================================
   code-blocks — syntax-highlighted code listings.
   --------------------------------------------------------------------------
   Markup: <pre data-lang="cpp" data-mark="2,4-5" data-title="main.cpp" data-numbers="true">…</pre>
   (or <pre><code class="language-cpp">…</code></pre>); inline <code data-lang="py">…</code>.
   The source text is read as plain text (write &lt; &gt; &amp; as usual) and re-rendered with
   <span class="cb-kw|cb-ty|cb-str|cb-num|cb-com|cb-pre|cb-fn|…"> tokens, one .cb-line per line.
   API: Study.code = { highlight(text, lang) → HTML, lines(text, lang, {mark}) → HTML,
                       tokens(text, lang, {prompts}), render(preElement), tidy(text), register(name, def),
                       languages, aliases, lang(name) }

   Each language is a table entry (SPECS). The tokenizer walks the text once and, at each
   position, tries the language's rules in order; a rule is a sticky regular expression (or a
   scanning function) plus the class of what it matches. Whatever no rule claims stays plain,
   so the token texts always join back to the input.
   A listing that scrolls sideways is made focusable and named by the core (labels.scrollRegion).
   ========================================================================== */
(function () {
  'use strict';
  const O = Study.options('code-blocks');
  const t = (key, vals) => String(O[key] === undefined ? '' : O[key]).replace(/\{(\w+)\}/g, (m, k) => (vals && k in vals ? vals[k] : m));
  const extraTypes = new Set(Array.isArray(O.types) ? O.types : []);
  const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/\s+/)).map(String).filter(Boolean);
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ---------- rule builders ----------

  /** A rule. cls: class string, list of classes (one per capture group) or fn(word, c) → class. */
  const R = (re, cls, when) => ({ re, cls, when });
  const bol = (c) => c.bol;                                   // only blanks before on this line
  const col0 = (c) => c.i === 0 || c.text[c.i - 1] === '\n';  // at the very start of a line
  const prevCh = (c) => c.text[c.i - 1] || '';

  /** Strings that stop at the end of the line / may span lines; both take backslash escapes. */
  const quoted = (q) => { const e = reEsc(q); return e + '[^' + e + '\\\\\\n]*(?:\\\\[\\s\\S]?[^' + e + '\\\\\\n]*)*(?:' + e + ')?'; };
  const spanning = (q) => { const e = reEsc(q); return e + '(?:\\\\[\\s\\S]?|(?!' + e + ')[^\\\\])*(?:' + e + ')?'; };
  /** Quote escaped by doubling it (SQL, VHDL, MATLAB). */
  const doubled = (q, multi) => q + '(?:' + q + q + '|[^' + q + (multi ? '' : '\\n') + '])*' + q + '?';

  /** A block comment that may nest (Rust, Swift, Haskell, …): returns its length at c.i. */
  const nested = (open, close) => (c) => {
    const s = c.text;
    if (!s.startsWith(open, c.i)) return 0;
    let depth = 0, j = c.i;
    while (j < s.length) {
      if (s.startsWith(open, j)) { depth++; j += open.length; }
      else if (s.startsWith(close, j)) { j += close.length; if (!--depth) break; }
      else j++;
    }
    return j - c.i;
  };

  const NUM = '(?:0[xX][\\da-fA-F_\']+|0[bB][01_\']+|0[oO][0-7_]+|(?:\\d[\\d_\']*(?:\\.(?!\\.)(?:\\d[\\d_]*)?)?|\\.\\d+)(?:[eE][+-]?\\d+)?)' +
    '(?:[iu](?:8|16|32|64|128|size)|f32|f64|[uUlLzZfFdDn]+)?';
  const num = (src) => R(src || NUM, 'cb-num', (c) => !/[\w$]/.test(prevCh(c)));

  // ---------- language tables ----------

  const C_COMMENTS = { line: ['//'], block: [['/*', '*/']] };
  const PREPROC = [
    R('(#[ \\t]*include\\b)([ \\t]*)(<[^>\\n]*>?|"[^"\\n]*"?)?', ['cb-pre', '', 'cb-str'], bol),
    R('#[ \\t]*\\w*', 'cb-pre', bol),
  ];
  const DECORATOR = R('@[A-Za-z_][\\w.]*', 'cb-pre', bol);
  const C_KW = 'break case catch class const constexpr continue default delete do else enum explicit extern for friend goto if inline namespace new noexcept operator private protected public return sizeof static struct switch template this throw try typedef typename union using virtual volatile while nullptr true false NULL override final';
  const CPP_KW = 'decltype static_cast dynamic_cast const_cast reinterpret_cast static_assert consteval constinit co_await co_return co_yield concept requires mutable thread_local';
  const C_TY = 'auto bool char double float int long short signed unsigned void size_t string vector map set pair ostream istream wchar_t __int128 _Bool';
  const C_STR = { str: ['"', "'"], prefix: '(?:u8|[uUL])?', tyRe: /^\w+_t$/, caps: true };

  const JS_KW = 'async await break case catch class const continue default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while yield true false null undefined';
  const JS_TY = 'Array Map Set Object String Number Boolean Promise';
  // a "/" starts a regular expression only where an operand may start
  const regexAllowed = (c) => !c.prev || c.prev[0] === 'cb-kw' || (c.prev[0] === '' && /[(,=:[!&|?{};+\-*%>~^]$/.test(c.prev[1]) && !/(\+\+|--)$/.test(c.text.slice(0, c.i).trimEnd().slice(-2)));
  const JS = {
    ...C_COMMENTS, str: ['"', "'"], caps: true,
    pre: [R(spanning('`'), 'cb-str'), R('\\/(?![*\\/])(?:\\\\.|\\[(?:\\\\.|[^\\]\\\\\\n])*\\]|[^\\/\\\\\\n[])+\\/[dgimsuvy]*', 'cb-str', regexAllowed), DECORATOR],
  };

  // ---- assembly (any architecture: AT&T, Intel and ARM / RISC style operands) ----
  const ASM_REG = /^(?:[re]?(?:[abcd]x|si|di|bp|sp|ip)|[abcd][lh]|sil|dil|bpl|spl|r\d{1,2}[dwb]?|[xyz]mm\d{1,2}|[xwqvdsh]\d{1,2}|sp|lr|pc|fp|ip|xzr|wzr|zero|ra|gp|tp|a[0-7]|t[0-6]|s\d{1,2}|byte|word|dword|qword|ptr)$/i;
  const ASM_PREFIX = /^(?:lock|rep|repe|repne|repz|repnz)$/i;
  const HEX = '[0-9a-fA-F]';
  const immAllowed = (c) => !c.bol && !!c.prev && /[,[{]$/.test(c.prev[1]);
  const ASM = {
    generic: false, ...C_COMMENTS, str: ['"', "'"],
    newline: (c) => { c.st.later = false; },
    pre: [
      R(';[^\\n]*', 'cb-com'),
      R('@(?=\\s|$)[^\\n]*', 'cb-com'),
      R('#[+-]?(?:0[xX]' + HEX + '+|0[bB][01]+|\\d+(?:\\.\\d+)?)', 'cb-num', immAllowed),
      R('#(?=[:A-Za-z_(])', '', immAllowed),
      R('#[^\\n]*', 'cb-com'),
      // disassembler columns: "address:  raw bytes   instruction" and "address <symbol>:"
      R('((?:0x)?(?:' + HEX + '*\\d' + HEX + '*:|' + HEX + '+:(?=\\t' + HEX + '{2}[ \\t])))(?:([ \\t]+)((?:' + HEX + '{8}|' + HEX + '{4}(?: ' + HEX + '{4}(?!\\w))?|' + HEX + '{2}(?: ' + HEX + '{2}(?!\\w))*)(?!\\w)))?', ['cb-addr', '', 'cb-addr'], bol),
      R('(?:0x)?' + HEX + '*\\d' + HEX + '*(?=[ \\t]+<)', 'cb-addr', bol),
      R('<[^<>\\n]*>:?', 'cb-fn'),
      R('[A-Za-z_.$@][\\w.$@]*:(?!:)', 'cb-fn', (c) => !c.st.later),
      R('\\.[A-Za-z_][\\w.]*', (w, c) => { if (c.st.later) return ''; c.st.later = true; return 'cb-pre'; }),
      R('\\$(?:zero|at|v[01]|a[0-3]|t\\d|s[0-7p]|k[01]|gp|fp|ra)(?!\\w)', 'cb-ty'),
      R('\\$-?[\\w.]+', 'cb-num'),
      R('%\\w+', 'cb-ty'),
      num('\\d' + HEX + '*[hH](?!\\w)|' + NUM),
      R('[A-Za-z_][\\w.$@]*', (w, c) => {
        if (c.st.later) return ASM_REG.test(w) ? 'cb-ty' : '';
        if (!ASM_PREFIX.test(w)) c.st.later = true;
        return 'cb-kw';
      }),
    ],
  };

  // ---- shell ----
  const SH_KW = new Set(list('if then else elif fi for in do done while until case esac function select time'));
  const SH_OPEN = new Set(list('if then else elif do while until time'));
  // cmd: true while the next word is a command name
  const notCmd = (c) => c.st.args;
  const shellRules = (multi, when) => {
    const w = (r) => ({ ...r, when: r.when ? (c) => when(c) && r.when(c) : when });
    return [
      R('#[^\\n]*', 'cb-com', (c) => !prevCh(c) || /[\s;&|(]/.test(prevCh(c))),
      R('\\\\.', ''),
      R('\\$(?=[ \\t])', 'cb-pre', bol),
      R('\\$\\{[^}\\n]*\\}?', 'cb-ty'),
      R('\\$\\(', (x, c) => { c.st.args = false; return ''; }),
      R(multi ? "\\$'(?:\\\\[\\s\\S]?|[^'\\\\])*'?" : "\\$" + quoted("'"), 'cb-str'),
      R('\\$(?:\\w+|[?@#*!$-])', 'cb-ty'),
      R(multi ? "'[^']*'?" : "'[^'\\n]*'?", 'cb-str'),
      R(multi ? spanning('"') : quoted('"'), 'cb-str'),
      R('[|;&()]+', (x, c) => { c.st.args = false; return ''; }),
      R('[A-Za-z_]\\w*(?=\\+?=)', 'cb-ty', (c) => !notCmd(c)),
      R('-{1,2}[A-Za-z_][\\w-]*', ''),
      R('\\d+(?![\\w.\\/-])', 'cb-num', (c) => !/[\w.\/-]/.test(prevCh(c))),
      R('[\\w.\\/~+-]+', (x, c) => {
        if (SH_KW.has(x) && (!c.st.args || x === 'in')) { c.st.args = !SH_OPEN.has(x); return 'cb-kw'; }
        if (c.st.args || !/^[A-Za-z_.\/~]/.test(x)) return '';
        c.st.args = true; return 'cb-fn';
      }),
    ].map(w);
  };
  const SH = { generic: false, newline: (c) => { if (c.text[c.i - 2] !== '\\') c.st.args = false; }, pre: shellRules(true, () => true) };
  // console: only lines that start with a prompt (and their "\" continuations) are commands
  // other prompts (options.prompts, data-prompts): one ending in $ # or % starts a shell command;
  // after any other ("(gdb)", ">>>") the rest of the line is left plain
  const otherPrompt = (c) => {
    if (!bol(c) || c.st.cmdLine || c.st.plain) return 0;
    const all = c.prompts.concat(c.st.python ? ['...'] : []);
    const hit = all.find((p) => c.text.startsWith(p, c.i) && /^[ \t\r\n]?$/.test(c.text.charAt(c.i + p.length)));
    if (!hit) return 0;
    if (/[$#%]$/.test(hit)) { c.st.cmdLine = true; c.st.args = false; } else c.st.plain = true;
    c.st.python = hit === '>>>' || (hit === '...' && c.st.python);
    return hit.length;
  };
  const CONSOLE = {
    generic: false,
    newline: (c) => { c.st.cmdLine = !!c.st.cmdLine && c.text[c.i - 2] === '\\'; c.st.plain = false; if (!c.st.cmdLine) c.st.args = false; },
    pre: [
      { len: otherPrompt, cls: 'cb-pre' },
      R('[^\\n]+', '', (c) => c.st.plain),
      R('(?:\\([\\w.-]+\\) )?(?:[\\w.-]+@[\\w.-]+(?::[^\\s$#%]*)?[$#%]|\\$|%)(?=[ \\t]|$)', (x, c) => { c.st.cmdLine = true; c.st.args = false; return 'cb-pre'; }, (c) => bol(c) && !c.st.cmdLine),
      R('>(?= )', 'cb-pre', (c) => bol(c) && c.st.cmdLine),
      R('[^\\n]+', '', (c) => !c.st.cmdLine),
      ...shellRules(false, (c) => c.st.cmdLine),
    ],
  };

  const MAKE = {
    generic: false,
    pre: [
      R('#[^\\n]*', 'cb-com', (c) => prevCh(c) !== '\\'),
      R('\\\\.', ''),
      R('(?:-include|sinclude|include|ifeq|ifneq|ifdef|ifndef|else|endif|define|endef|export|unexport|override|vpath)(?![\\w.-])', 'cb-kw', bol),
      R('\\.[A-Z_]+(?=[ \\t]*:)', 'cb-pre', col0),
      R('[\\w.-]+(?=[ \\t]*(?:::|[:?+!])?=)', 'cb-ty', bol),
      R('[^\\s:=#$"\'][^:=#\\n]*(?=::?(?!=))', 'cb-fn', col0),
      R('(\\$[({])(wildcard|patsubst|subst|shell|foreach|filter-out|filter|notdir|basename|dir|addprefix|addsuffix|sort|strip|call|eval|if|word|words)(?=[ \\t])', ['', 'cb-fn']),
      R('\\$[({][\\w.-]+[)}]', 'cb-ty'),
      R('\\$(?:[@<^+?*%|]|\\$?\\w+)', 'cb-ty'),
      R(quoted('"'), 'cb-str'),
      R(quoted("'"), 'cb-str'),
      R('[\\w.\\/%-]+', ''),
    ],
  };

  const CSS = {
    generic: false, block: [['/*', '*/']], str: ['"', "'"],
    pre: [
      R('@[\\w-]+', 'cb-kw'),
      R('![ \\t]*important', 'cb-kw'),
      R('#[\\da-fA-F]{3,8}(?![\\w-])', 'cb-num', (c) => c.st.value),
      R('[.#]-?[A-Za-z_][\\w-]*', 'cb-fn', (c) => !c.st.value),
      R('--[\\w-]+', 'cb-ty'),
      R('-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:%|[A-Za-z]+)?', 'cb-num', (c) => !/[\w-]/.test(prevCh(c))),
      // a property: inside braces, at the start of a declaration, and the ":" is not a selector's
      R('-?[A-Za-z_][\\w-]*(?=[ \\t]*:[^{};]*(?:[;}]|$))', (w, c) => (c.st.depth > 0 && (!c.prev || /[{};]$/.test(c.prev[1])) ? 'cb-ty' : '')),
      R('-?[A-Za-z_][\\w-]*(?=\\()', 'cb-fn'),
      R('-?[A-Za-z_][\\w-]*', ''),
      R('[{};:]', (w, c) => {
        if (w === '{') c.st.depth = (c.st.depth || 0) + 1;
        if (w === '}') c.st.depth = Math.max(0, (c.st.depth || 0) - 1);
        c.st.value = w === ':' && !!c.prev && c.prev[0] === 'cb-ty';
        return '';
      }),
    ],
  };

  const HTML = {
    generic: false,
    pre: [
      R('<!--[\\s\\S]*?(?:-->|$)', 'cb-com'),
      R('<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>|$)', 'cb-str'),
      R('<![^>]*>?|<\\?[\\s\\S]*?(?:\\?>|$)', 'cb-pre'),
      R('<\\/?[A-Za-z_][\\w:.-]*', (w, c) => { c.st.tag = true; return 'cb-kw'; }),
      R('&#?\\w+;', 'cb-num', (c) => !c.st.tag),
      R('[^<& \\t\\r\\n]+', '', (c) => !c.st.tag),
      R('\\/?>', (w, c) => { c.st.tag = false; return 'cb-kw'; }, (c) => c.st.tag),
      R('"[^"]*"?|\'[^\']*\'?', 'cb-str', (c) => c.st.tag),
      R('[^\\s=<>"\'\\/]+', (w, c) => (c.prev && /=$/.test(c.prev[1]) ? 'cb-str' : 'cb-ty'), (c) => c.st.tag),
    ],
  };

  const DIFF = {
    generic: false,
    pre: [
      R('(?:diff |index |\\+\\+\\+|---|new file |deleted file |rename |similarity )[^\\n]*', 'cb-pre', col0),
      R('@@[^\\n]*?(?:@@|(?=\\n)|$)', 'cb-fn', col0),
      R('\\+[^\\n]*', 'cb-add', col0),
      R('-[^\\n]*', 'cb-del', col0),
      R('[^\\n]+', ''),
    ],
  };

  const SPECS = {
    cpp: { ...C_COMMENTS, ...C_STR, pre: [...PREPROC, R('(?:u8|[uUL])?R"([^()\\\\\\s"]{0,16})\\([\\s\\S]*?(?:\\)\\1"|$)', 'cb-str')], kw: C_KW + ' ' + CPP_KW, ty: C_TY + ' std' },
    c: { ...C_COMMENTS, ...C_STR, pre: PREPROC, kw: C_KW, ty: C_TY },
    java: { ...C_COMMENTS, str: ['"""', '"', "'"], caps: true, pre: [DECORATOR], kw: 'abstract break case catch class continue default do else enum extends final finally for if implements import instanceof interface new package private protected public return static super switch this throw throws try while true false null var', ty: 'boolean byte char double float int long short void String Integer Object' },
    js: { ...JS, kw: JS_KW, ty: JS_TY },
    ts: { ...JS, kw: JS_KW + ' interface type enum implements namespace declare readonly public private protected abstract as satisfies keyof infer is', ty: JS_TY + ' string number boolean any unknown never object symbol bigint' },
    py: { line: ['#'], str: ['"""', "'''", '"', "'"], prefix: '(?:[rRbBuUfF]{1,2})?', caps: true, num: NUM.replace('uUlLzZfFdDn', 'jJlL'), pre: [DECORATOR], kw: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None', ty: 'int float str bool list dict set tuple object' },
    rust: {
      line: ['//'], nest: ['/*', '*/'], str: [], caps: true,
      pre: [
        R('[bc]?r(#{0,8})"[\\s\\S]*?(?:"\\1|$)', 'cb-str'),
        R('[bc]?' + spanning('"'), 'cb-str'),
        R("b?'(?:\\\\[^'\\n]{1,10}|[^'\\\\\\n])'", 'cb-str'),
        R("'[A-Za-z_]\\w*", 'cb-ty'),
        R('#!?\\[[^\\]\\n]*\\]?', 'cb-pre'),
        R('[A-Za-z_]\\w*!(?!=)', 'cb-fn'),
      ],
      kw: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
      ty: 'i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str',
    },
    go: { ...C_COMMENTS, str: ['"', "'"], pre: [R('`[^`]*`?', 'cb-str')], kw: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota', ty: 'bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any' },
    swift: { line: ['//'], nest: ['/*', '*/'], str: ['"""', '"'], caps: true, pre: [R('[@#][A-Za-z_]\\w*', 'cb-pre')], kw: 'as associatedtype async await break case catch class continue default defer do else enum extension false fallthrough fileprivate final for func guard if import in init inout internal is let mutating nil open operator override private protocol public repeat rethrows return self Self static struct subscript super switch throw throws true try typealias var weak where while', ty: '' },
    kotlin: { line: ['//'], nest: ['/*', '*/'], str: ['"""', '"', "'"], caps: true, pre: [DECORATOR], kw: 'abstract as break by class companion const continue data do else enum false final finally for fun if import in init interface internal is lateinit null object open operator override package private protected public return sealed super suspend this throw true try typealias val var vararg when where while', ty: '' },
    haskell: {
      nest: ['{-', '-}'], str: ['"'], caps: true, fn: false, id: "[A-Za-z_][\\w']*",
      pre: [R('--+(?![!#$%&*+.\\/<=>?@\\\\^|~:-])[^\\n]*', 'cb-com'), R("'(?:\\\\[^'\\n]{1,6}|[^'\\\\\\n])'", 'cb-str', (c) => !/[\w']/.test(prevCh(c)))],
      kw: 'case class data default deriving do else family forall foreign if import in infix infixl infixr instance let module newtype of then type where qualified as hiding', ty: '',
    },
    asm: ASM,
    bash: SH,
    console: CONSOLE,
    makefile: MAKE,
    sql: {
      line: ['--'], block: [['/*', '*/']], str: [], ci: true, id: '[A-Za-z_]\\w*',
      pre: [R(doubled("'", true), 'cb-str'), R(doubled('"'), ''), R('`[^`\\n]*`?', '')],
      kw: 'add all alter and any as asc begin between by cascade case check column commit constraint create cross default delete desc distinct drop else end exists foreign from full group having if in index inner insert intersect into is join key left like limit natural not null offset on or order outer over partition primary references returning right rollback select set table then transaction trigger union unique update using values view when where window with recursive true false',
      ty: 'int integer smallint bigint serial decimal numeric real float double precision char varchar text blob boolean date time timestamp interval uuid json',
    },
    r: { line: ['#'], str: [], id: '[A-Za-z_.][\\w.]*', pre: [R(spanning('"'), 'cb-str'), R(spanning("'"), 'cb-str'), R('`[^`\\n]*`?', '')], kw: 'if else repeat while function for next break in TRUE FALSE NULL NA NA_integer_ NA_real_ NA_character_ Inf NaN', ty: '', num: NUM.replace('uUlLzZfFdDn', 'Li') },
    matlab: {
      str: [], line: ['%', '#'], num: NUM.replace('uUlLzZfFdDn', 'ij'),
      pre: [
        R('[%#]\\{[ \\t]*(?=\\r?\\n|$)[\\s\\S]*?(?:\\n[ \\t]*[%#]\\}|$)', 'cb-com', bol),
        R('\\.\\.\\.[^\\n]*', 'cb-com'),
        R(doubled('"'), 'cb-str'),
        // right after a name, number or closing bracket, ' is the transpose operator
        R(doubled("'"), 'cb-str', (c) => !/[\w)\]}.'"]/.test(prevCh(c))),
        R("'", ''),
      ],
      kw: 'function end if else elseif for while switch case otherwise break continue return try catch global persistent classdef properties methods events true false parfor endfunction endif endwhile endfor endswitch unwind_protect unwind_protect_cleanup end_unwind_protect do until',
      ty: '',
    },
    verilog: {
      ...C_COMMENTS, str: ['"'], id: '[A-Za-z_][\\w$]*',
      pre: [R('`\\w+', 'cb-pre'), R('\\$\\w+', 'cb-fn'), R("(?:\\d[\\d_]*)?'[sS]?[bBoOdDhH][\\da-fA-F_xXzZ?]+|'[01xXzZ]", 'cb-num')],
      kw: 'module endmodule input output inout wire reg logic assign always always_ff always_comb always_latch begin end if else case casez casex endcase default posedge negedge initial forever repeat parameter localparam generate endgenerate for while function endfunction task endtask typedef enum struct packed or and not nand nor xor xnor interface endinterface modport package endpackage import unique priority class endclass assert property',
      ty: 'bit byte int integer shortint longint real time signed unsigned genvar',
    },
    vhdl: {
      line: ['--'], block: [['/*', '*/']], str: [], ci: true, id: '[A-Za-z_]\\w*',
      pre: [R('[xXbBoO]"[^"\\n]*"?', 'cb-num'), R(doubled('"'), 'cb-str'), R("'[^'\\n]'", 'cb-str', (c) => !/[\w)]/.test(prevCh(c))), R('\\d+#[\\da-fA-F_.]+#', 'cb-num')],
      kw: 'abs access after alias all and architecture array assert attribute begin block body buffer bus case component configuration constant disconnect downto else elsif end entity exit file for function generate generic group guarded if impure in inertial inout is label library linkage literal loop map mod nand new next nor not null of on open or others out package port postponed procedure process pure range record register reject rem report return rol ror select severity signal shared sla sll sra srl subtype then to transport type unaffected units until use variable wait when while with xnor xor',
      ty: 'std_logic std_logic_vector std_ulogic integer natural positive bit bit_vector boolean unsigned signed real time character string',
    },
    json: { generic: false, ...C_COMMENTS, str: [], pre: [R(quoted('"') + '(?=[ \\t]*:)', 'cb-ty'), R(quoted('"'), 'cb-str'), num('-?' + NUM), R('[A-Za-z_]\\w*', (w) => (w === 'true' || w === 'false' || w === 'null' ? 'cb-kw' : ''))] },
    html: HTML,
    css: CSS,
    diff: DIFF,
    text: null,
  };
  const ALIASES = {
    'c++': 'cpp', cc: 'cpp', h: 'cpp', hpp: 'cpp', javascript: 'js', jsx: 'js', mjs: 'js', typescript: 'ts', tsx: 'ts', python: 'py', python3: 'py', plain: 'text', none: 'text',
    s: 'asm', assembly: 'asm', nasm: 'asm', gas: 'asm', x86: 'asm', arm: 'asm', riscv: 'asm', mips: 'asm',
    sh: 'bash', shell: 'bash', zsh: 'bash', 'shell-session': 'console', shellsession: 'console', terminal: 'console', make: 'makefile', mk: 'makefile',
    m: 'matlab', octave: 'matlab', v: 'verilog', sv: 'verilog', systemverilog: 'verilog', vhd: 'vhdl', jsonc: 'json', xml: 'html', htm: 'html', svg: 'html',
    rs: 'rust', golang: 'go', hs: 'haskell', kt: 'kotlin', kts: 'kotlin', patch: 'diff',
  };

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const langOf = (name) => { const n = String(name || '').toLowerCase(); return has(ALIASES, n) ? ALIASES[n] : n; };
  const languages = Object.keys(SPECS);
  const compiled = new Map();

  /** A spec → { rules, kw, ty, … } ready for the tokenizer. */
  function compile(spec) {
    const ci = !!spec.ci;
    const set = (v) => new Set(list(v).map((w) => (ci ? w.toLowerCase() : w)));
    const kw = set(spec.kw), ty = set(spec.ty);
    const rules = [...(spec.pre || [])];
    const line = list(spec.line), blocks = spec.block || [];
    const comments = blocks.map(([a, b]) => R(reEsc(a) + '[\\s\\S]*?(?:' + reEsc(b) + '|$)', 'cb-com'));
    if (spec.nest) comments.push({ len: nested(spec.nest[0], spec.nest[1]), cls: 'cb-com' });
    const lineRules = line.map((s) => R(reEsc(s) + '[^\\n]*', 'cb-com'));
    // block openers go first: one may begin with a line marker ("--[[" and "--")
    const first = [...comments, ...lineRules];
    rules.unshift(...(spec.own || []));
    const strings = list(spec.str).map((q) => R((spec.prefix || '') + (q.length > 1 || q === '`' ? spanning(q) : quoted(q)), 'cb-str'));
    if (spec.generic === false) {
      // hand-written tables: comments first, then their own rules (which include what else they need)
      rules.unshift(...first);
    } else {
      rules.push(...first, ...strings, num(spec.num));
      rules.push(R(spec.id || '[A-Za-z_$][\\w$]*', (w, c) => {
        const k = ci ? w.toLowerCase() : w;
        if (kw.has(k)) return 'cb-kw';
        if (ty.has(k) || extraTypes.has(w) || (spec.tyRe && spec.tyRe.test(w)) || (spec.caps && /^[A-Z]/.test(w) && /[a-z]/.test(w))) return 'cb-ty';
        if (spec.fn !== false && /^\s?\(/.test(c.text.slice(c.i + w.length, c.i + w.length + 2))) return 'cb-fn';
        return '';
      }));
    }
    // words a site added to a hand-written table take priority over its rules
    if (spec.generic === false && (kw.size || ty.size)) {
      rules.unshift(R('[A-Za-z_][\\w$]*', (w) => (kw.has(ci ? w.toLowerCase() : w) ? 'cb-kw' : 'cb-ty'), (c) => {
        const m = /^[A-Za-z_][\w$]*/.exec(c.text.slice(c.i, c.i + 80));
        const k = m && (ci ? m[0].toLowerCase() : m[0]);
        return !!m && !/[\w$]/.test(prevCh(c)) && (kw.has(k) || ty.has(k));
      }));
    }
    return {
      newline: spec.newline,
      rules: rules.map((r) => (r.re ? { ...r, re: new RegExp(r.re, ci ? 'iy' : 'y') } : r)),
    };
  }

  function grammar(name) {
    const key = langOf(name);
    if (!has(SPECS, key) || !SPECS[key]) return null;
    if (!compiled.has(key)) compiled.set(key, compile(SPECS[key]));
    return compiled.get(key);
  }

  /**
   * Add a language, or add keywords / change settings of a known one.
   * def: { extends, kw, ty, line, block: [open, close] or a list of pairs, str: [quotes],
   *        caseInsensitive, functions, aliases }
   */
  function register(name, def) {
    const key = langOf(name);
    if (!key || key === 'text') return key;
    def = def || {};
    const base = def.extends !== undefined ? SPECS[langOf(def.extends)] : SPECS[key];
    const spec = base ? { ...base } : { str: ['"', "'"] };
    ['kw', 'ty'].forEach((k) => { spec[k] = list(spec[k]).concat(list(def[k])); });
    if (def.line !== undefined) spec.line = list(def.line);
    if (def.block !== undefined) {
      const b = def.block || [];
      spec.block = b.length && !Array.isArray(b[0]) ? [b] : b;
      delete spec.nest;
    }
    if (def.str !== undefined) spec.str = list(def.str);
    if (def.caseInsensitive !== undefined) spec.ci = !!def.caseInsensitive;
    if (def.functions !== undefined) spec.fn = !!def.functions;
    // a hand-written table has no generic string rules, so strings asked for here go in front
    if (spec.generic === false && def.str !== undefined) spec.own = list(def.str).map((q) => R(quoted(q), 'cb-str'));
    SPECS[key] = spec;
    list(def.aliases).forEach((a) => { if (!has(SPECS, a.toLowerCase())) ALIASES[a.toLowerCase()] = key; });
    if (!languages.includes(key)) languages.push(key);
    compiled.clear();
    return key;
  }

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const BLANK = /[ \t\r]+/y;

  /** Split text into [cls, text] tokens (cls '' = plain). The texts always join back to `text`. */
  function tokens(text, lang, opts) {
    const L = grammar(lang);
    if (!L) return [['', text]];
    const out = [];
    const c = { text, i: 0, bol: true, prev: null, st: {}, prompts: promptList(opts && opts.prompts) };
    const push = (cls, s) => {
      if (!s) return;
      const last = out[out.length - 1];
      if (!cls && last && !last[0]) last[1] += s; else out.push([cls, s]);
    };
    const emit = (cls, s) => {
      push(cls, s);
      if (s && cls !== 'cb-com') { const v = s.trimEnd(); if (v) c.prev = [cls, v]; }
    };
    const n = text.length;
    while (c.i < n) {
      const ch = text[c.i];
      if (ch === '\n') { push('', ch); c.i++; c.bol = true; if (L.newline) L.newline(c); continue; }
      if (ch === ' ' || ch === '\t' || ch === '\r') {
        BLANK.lastIndex = c.i;
        const s = BLANK.exec(text)[0];
        push('', s); c.i += s.length; continue;
      }
      let used = 0;
      for (const rule of L.rules) {
        if (rule.when && !rule.when(c)) continue;
        let m = null;
        if (rule.re) { rule.re.lastIndex = c.i; m = rule.re.exec(text); } else { const k = rule.len(c); if (k) m = [text.slice(c.i, c.i + k)]; }
        if (!m || !m[0]) continue;
        const whole = m[0];
        if (Array.isArray(rule.cls)) {
          let done = 0;
          rule.cls.forEach((cls, k) => { const s = m[k + 1] || ''; emit(cls, s); done += s.length; });
          emit('', whole.slice(done));
        } else emit(typeof rule.cls === 'function' ? rule.cls(whole, c) : rule.cls, whole);
        used = whole.length;
        break;
      }
      if (!used) { emit('', ch); used = 1; }
      c.i += used;
      c.bol = false;
    }
    return out;
  }

  /** The extra console prompts: the option's plus a block's own ("a|b"), longest first. */
  function promptList(more) {
    return [].concat(O.prompts || [], String(more || '').split('|')).map((p) => String(p).trim()).filter(Boolean)
      .sort((a, b) => b.length - a.length);
  }

  const span = ([cls, s]) => (cls ? '<span class="' + cls + '">' + esc(s) + '</span>' : esc(s));

  /** Highlighted HTML for a fragment (no line wrappers). */
  function highlight(text, lang) {
    return tokens(text, lang).map(span).join('');
  }

  /** "2,4-6" → Set {2,4,5,6} */
  function parseMarks(spec) {
    const set = new Set();
    String(spec || '').split(/[\s,]+/).forEach((part) => {
      const m = /^(\d+)(?:-(\d+))?$/.exec(part);
      if (!m) return;
      for (let k = +m[1]; k <= +(m[2] || m[1]) && k - m[1] < 10000; k++) set.add(k);
    });
    return set;
  }

  /** Highlighted HTML with one <span class="cb-line"> per line; marks: Set or "2,4-6". */
  function lines(text, lang, opts) {
    const mark = opts && opts.mark instanceof Set ? opts.mark : parseMarks(opts && opts.mark);
    const rows = [[]];
    tokens(text, lang, opts).forEach(([c, s]) => {
      s.split('\n').forEach((piece, k) => { if (k) rows.push([]); if (piece) rows[rows.length - 1].push([c, piece]); });
    });
    if (rows.length > 1 && rows[rows.length - 1].length === 0) rows.pop();
    const sr = t('markLabel');
    return rows.map((r, k) => {
      const on = mark.has(k + 1);
      const body = r.map(span).join('') || ' ';
      return '<span class="cb-line' + (on ? ' cb-on' : '') + '" data-line="' + (k + 1) + '">' + (on && sr ? '<span class="cb-sr">' + esc(sr) + ': </span>' : '') + body + '</span>';
    }).join('');
  }

  /** Strip one common leading indent and the first/last blank line. */
  function tidy(text) {
    let s = text.replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\n[ \t]*$/, '');
    const ind = s.split('\n').filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)[0].length);
    const k = ind.length ? Math.min(...ind) : 0;
    if (k) s = s.split('\n').map((l) => l.slice(k)).join('\n');
    return s;
  }

  function render(pre) {
    if (pre.dataset.cbDone) return;
    const code = pre.querySelector(':scope > code');
    const host = code || pre;
    const cls = /(?:^|\s)language-([\w+#-]+)/.exec((code && code.className) || '') || /(?:^|\s)language-([\w+#-]+)/.exec(pre.className);
    const lang = langOf(pre.dataset.lang || (code && code.dataset.lang) || (cls && cls[1]) || O.defaultLang || '');
    if (!lang) return;
    pre.dataset.cbDone = '1';
    const src = tidy(host.textContent);
    const numbered = pre.dataset.numbers ? pre.dataset.numbers !== 'false' : !!O.lineNumbers;
    pre.classList.add('cb');
    if (numbered) pre.classList.add('cb-numbered');
    const inner = code || document.createElement('code');
    inner.innerHTML = lines(src, lang, { mark: pre.dataset.mark, prompts: pre.dataset.prompts });
    if (!code) { pre.textContent = ''; pre.appendChild(inner); }
    if (pre.dataset.title && !(pre.parentElement && pre.parentElement.classList.contains('cb-figure'))) {
      const fig = document.createElement('figure');
      fig.className = 'cb-figure';
      const cap = document.createElement('figcaption');
      cap.className = 'cb-title';
      cap.textContent = t('titleLabel', { title: pre.dataset.title });
      pre.parentNode.insertBefore(fig, pre);
      fig.appendChild(cap);
      fig.appendChild(pre);
    }
  }

  function renderInline(code) {
    if (code.dataset.cbDone || code.closest('pre')) return;
    const cls = /(?:^|\s)language-([\w+#-]+)/.exec(code.className);
    const lang = langOf(code.dataset.lang || (cls && cls[1]) || (O.inline ? O.defaultLang : ''));
    if (!grammar(lang)) return;
    code.dataset.cbDone = '1';
    code.classList.add('cb-inline');
    code.innerHTML = highlight(code.textContent, lang);
  }

  Object.keys(O.languages || {}).forEach((name) => register(name, O.languages[name]));

  Study.code = { highlight, lines, render, tidy, tokens, register, languages, aliases: ALIASES, lang: langOf };
  Study.define('code-blocks', {
    enhance(root) {
      Study.$$(root, 'pre').forEach(render);
      Study.$$(root, 'code').forEach(renderInline);
    },
  });
})();
