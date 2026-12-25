"""texmath: a small TeX-math to MathML Core converter (standard library only, Python 3.9+).

    convert(tex, display=False, macros=None, colors=None) -> Result
    to_mathml(tex, display=False, **kw) -> "<math …>…</math>"

`tex` is plain TeX source (HTML entities already decoded). Anything the converter does not
understand raises TexError with a message and the position in the source; nothing is dropped
silently. The XML it returns is well formed and every character of the source is escaped.
"""
from __future__ import annotations

import re
import unicodedata

MAX_SOURCE = 20000      # characters of one formula
MAX_TOKENS = 60000      # after macro expansion
MAX_EXPANSIONS = 1000
MAX_DEPTH = 60          # nested groups / environments
MAX_OUTPUT = 400000     # characters of MathML


class TexError(ValueError):
    def __init__(self, message, pos=None):
        super().__init__(message)
        self.message, self.pos = message, pos


def esc(s):
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


# ------------------------------------------------------------------------------ symbol tables
def _table(spec):
    out = {}
    for pair in spec.split():
        name, ch = pair.split(':', 1)
        out[name] = ch
    return out


GREEK_LOWER = _table(
    'alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ '
    'varkappa:ϰ lambda:λ mu:μ nu:ν xi:ξ omicron:ο pi:π varpi:ϖ rho:ρ varrho:ϱ sigma:σ varsigma:ς tau:τ '
    'upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω')
GREEK_UPPER = _table('Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω')
# ordinary symbols shown as identifiers
ORD = _table(
    'infty:∞ partial:∂ nabla:∇ ell:ℓ hbar:ℏ hslash:ℏ imath:ı jmath:ȷ aleph:ℵ beth:ℶ Re:ℜ Im:ℑ wp:℘ emptyset:∅ '
    'varnothing:∅ prime:′ top:⊤ bot:⊥ angle:∠ measuredangle:∡ triangle:△ square:□ Box:□ blacksquare:■ '
    'sphericalangle:∢ blacktriangle:▲ triangledown:▽ blacktriangledown:▼ lozenge:◊ blacklozenge:⧫ bigstar:★ '
    'diagup:╱ diagdown:╲ backprime:‵ eth:ð digamma:ϝ Bbbk:𝕜 circledS:Ⓢ circledR:® maltese:✠ Game:⅁ surd:√ '
    'copyright:© dag:† ddag:‡ AA:Å aa:å o:ø O:Ø ss:ß '
    'diamond:⋄ Diamond:◇ clubsuit:♣ spadesuit:♠ heartsuit:♡ diamondsuit:♢ sharp:♯ flat:♭ natural:♮ '
    'degree:° checkmark:✓ dagger:† ddagger:‡ S:§ P:¶ pounds:£ euro:€ yen:¥ mho:℧ Finv:Ⅎ complement:∁')
# quantifier-like prefix symbols
PREFIX = _table('forall:∀ exists:∃ nexists:∄ neg:¬ lnot:¬')
BIN = _table(
    'pm:± mp:∓ times:× div:÷ cdot:⋅ ast:∗ star:⋆ circ:∘ bullet:∙ oplus:⊕ ominus:⊖ otimes:⊗ oslash:⊘ odot:⊙ '
    'cap:∩ cup:∪ sqcap:⊓ sqcup:⊔ uplus:⊎ vee:∨ lor:∨ wedge:∧ land:∧ setminus:∖ smallsetminus:∖ wr:≀ '
    'amalg:⨿ triangleleft:◃ triangleright:▹ ltimes:⋉ rtimes:⋊ boxplus:⊞ boxtimes:⊠ dotplus:∔ '
    'Cap:⋒ Cup:⋓ curlyvee:⋎ curlywedge:⋏ circledast:⊛ circledcirc:⊚ circleddash:⊝ boxdot:⊡ boxminus:⊟ '
    'divideontimes:⋇ leftthreetimes:⋋ intercal:⊺ veebar:⊻ barwedge:⊼ centerdot:⋅')
REL = _table(
    'le:≤ leq:≤ ge:≥ geq:≥ leqslant:⩽ geqslant:⩾ ne:≠ neq:≠ equiv:≡ approx:≈ sim:∼ simeq:≃ cong:≅ propto:∝ '
    'doteq:≐ asymp:≍ ll:≪ gg:≫ lll:⋘ ggg:⋙ prec:≺ succ:≻ preceq:⪯ succeq:⪰ subset:⊂ supset:⊃ subseteq:⊆ '
    'supseteq:⊇ subsetneq:⊊ supsetneq:⊋ sqsubset:⊏ sqsupset:⊐ sqsubseteq:⊑ sqsupseteq:⊒ in:∈ ni:∋ owns:∋ '
    'notin:∉ mid:∣ nmid:∤ parallel:∥ nparallel:∦ perp:⟂ models:⊨ vdash:⊢ dashv:⊣ vDash:⊨ nvdash:⊬ '
    'bowtie:⋈ smile:⌣ frown:⌢ triangleq:≜ coloneqq:≔ lesssim:≲ gtrsim:≳ lessapprox:⪅ gtrapprox:⪆ '
    'therefore:∴ because:∵ vartriangleleft:⊲ trianglelefteq:⊴ vartriangleright:⊳ trianglerighteq:⊵ '
    'to:→ rightarrow:→ gets:← leftarrow:← leftrightarrow:↔ Rightarrow:⇒ Leftarrow:⇐ Leftrightarrow:⇔ '
    'mapsto:↦ longmapsto:⟼ longrightarrow:⟶ longleftarrow:⟵ longleftrightarrow:⟷ Longrightarrow:⟹ '
    'Longleftarrow:⟸ Longleftrightarrow:⟺ implies:⟹ impliedby:⟸ iff:⟺ hookrightarrow:↪ hookleftarrow:↩ '
    'uparrow:↑ downarrow:↓ updownarrow:↕ Uparrow:⇑ Downarrow:⇓ Updownarrow:⇕ nearrow:↗ searrow:↘ '
    'swarrow:↙ nwarrow:↖ rightleftharpoons:⇌ leftrightharpoons:⇋ rightharpoonup:⇀ rightharpoondown:⇁ '
    'leftharpoonup:↼ leftharpoondown:↽ leadsto:⇝ rightsquigarrow:⇝ twoheadrightarrow:↠ rightarrowtail:↣ '
    'dashrightarrow:⇢ circlearrowleft:↺ circlearrowright:↻ nrightarrow:↛ nRightarrow:⇏ '
    'lt:< gt:> nleq:≰ ngeq:≱ nless:≮ ngtr:≯ nsubseteq:⊈ nsupseteq:⊉ ncong:≇ nsim:≁ nprec:⊀ nsucc:⊁ '
    'nleftarrow:↚ nLeftarrow:⇍ nLeftrightarrow:⇎ nvDash:⊭ nVdash:⊮ Vdash:⊩ Vvdash:⊪ lneq:⪇ gneq:⪈ lneqq:≨ '
    'gneqq:≩ subsetneqq:⫋ subseteqq:⫅ supseteqq:⫆ Subset:⋐ Supset:⋑ lessdot:⋖ gtrdot:⋗ eqslantless:⪕ '
    'eqslantgtr:⪖ backsim:∽ backsimeq:⋍ approxeq:≊ bumpeq:≏ Bumpeq:≎ circeq:≗ risingdotseq:≓ fallingdotseq:≒ '
    'doteqdot:≑ eqcirc:≖ thicksim:∼ thickapprox:≈ shortmid:∣ shortparallel:∥ between:≬ pitchfork:⋔ '
    'backepsilon:∍ varpropto:∝ multimap:⊸ restriction:↾ upharpoonright:↾ downharpoonright:⇂ upharpoonleft:↿ '
    'rightrightarrows:⇉ leftleftarrows:⇇ rightleftarrows:⇄ leftrightarrows:⇆ twoheadleftarrow:↞ '
    'looparrowright:↬ curvearrowright:↷ curvearrowleft:↶ Lleftarrow:⇚ Rrightarrow:⇛ lessgtr:≶ gtrless:≷ '
    'lesseqgtr:⋚ leqq:≦ geqq:≧')
BIG_SUM = _table('sum:∑ prod:∏ coprod:∐ bigcup:⋃ bigcap:⋂ bigvee:⋁ bigwedge:⋀ bigoplus:⨁ bigotimes:⨂ '
                 'bigodot:⨀ biguplus:⨄ bigsqcup:⨆')
BIG_INT = _table('int:∫ iint:∬ iiint:∭ iiiint:⨌ oint:∮ oiint:∯')
FUNCTIONS = set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth exp log ln lg deg arg dim '
                'ker hom'.split())
LIMIT_FUNCTIONS = {'lim': 'lim', 'max': 'max', 'min': 'min', 'sup': 'sup', 'inf': 'inf', 'det': 'det',
                   'gcd': 'gcd', 'Pr': 'Pr', 'limsup': 'lim sup', 'liminf': 'lim inf',
                   'argmax': 'arg max', 'argmin': 'arg min', 'injlim': 'inj lim', 'projlim': 'proj lim'}
# delimiters usable after \left, \right, \middle, \big…
DELIMS = dict(_table('langle:⟨ rangle:⟩ lfloor:⌊ rfloor:⌋ lceil:⌈ rceil:⌉ lbrace:{ rbrace:} lvert:| rvert:| '
                     'vert:| lVert:‖ rVert:‖ Vert:‖ backslash:\\ lbrack:[ rbrack:] uparrow:↑ downarrow:↓ '
                     'updownarrow:↕ Uparrow:⇑ Downarrow:⇓ lgroup:⟮ rgroup:⟯ llbracket:⟦ rrbracket:⟧ '
                     'ulcorner:⌜ urcorner:⌝ llcorner:⌞ lrcorner:⌟'))
DELIMS.update({'{': '{', '}': '}', '|': '‖'})
OPEN_CMDS = {'langle', 'lfloor', 'lceil', 'lbrace', 'lbrack', 'lvert', 'lVert', '{', 'llbracket', 'ulcorner', 'llcorner'}
CLOSE_CMDS = {'rangle', 'rfloor', 'rceil', 'rbrace', 'rbrack', 'rvert', 'rVert', '}', 'rrbracket', 'urcorner', 'lrcorner'}
BIG_SIZES = {'big': '1.2em', 'Big': '1.8em', 'bigg': '2.4em', 'Bigg': '3em'}
SPACES = {',': '0.1667em', 'thinspace': '0.1667em', ':': '0.2222em', '>': '0.2222em', 'medspace': '0.2222em',
          ';': '0.2778em', 'thickspace': '0.2778em', '!': '-0.1667em', 'negthinspace': '-0.1667em',
          'quad': '1em', 'qquad': '2em', ' ': '0.25em', 'enspace': '0.5em',
          'negmedspace': '-0.2222em', 'negthickspace': '-0.2778em'}
X_ARROWS = {'xrightarrow': '⟶', 'xleftarrow': '⟵', 'xRightarrow': '⟹', 'xLeftarrow': '⟸',
            'xLeftrightarrow': '⟺', 'xmapsto': '⟼', 'xhookrightarrow': '↪'}
# accent name: (character, stretchy)
ACCENTS = {'hat': ('ˆ', False), 'widehat': ('\u0302', True), 'tilde': ('˜', False), 'widetilde': ('\u0303', True),
           'bar': ('‾', False), 'vec': ('→', False), 'dot': ('˙', False),
           'ddot': ('¨', False), 'acute': ('´', False), 'grave': ('`', False), 'check': ('ˇ', False),
           'breve': ('˘', False), 'mathring': ('˚', False), 'dddot': ('˙˙˙', False), 'overrightarrow': ('→', True),
           'overleftarrow': ('←', True), 'overleftrightarrow': ('↔', True), 'overbrace': ('⏞', True)}
UNDER_ACCENTS = {'utilde': '˜', 'underbrace': '⏟', 'underrightarrow': '→', 'underleftarrow': '←'}
NEGATED = _table('=:≠ ∈:∉ ∋:∌ ≡:≢ <:≮ >:≯ ≤:≰ ≥:≱ ⊂:⊄ ⊃:⊅ ⊆:⊈ ⊇:⊉ ∃:∄ ∣:∤ ∥:∦ ∼:≁ ≃:≄ ≅:≇ ≈:≉ '
                 '→:↛ ←:↚ ↔:↮ ⇒:⇏ ⇐:⇍ ⇔:⇎ ⊢:⊬ ⊨:⊭ ≺:⊀ ≻:⊁')
STYLE_CMDS = {'mathrm': 'rm', 'mathbf': 'bf', 'mathit': 'it', 'mathbb': 'bb', 'mathcal': 'cal',
              'mathscr': 'cal', 'mathfrak': 'frak', 'mathsf': 'sf', 'mathtt': 'tt', 'boldsymbol': 'bfit',
              'bm': 'bfit', 'pmb': 'bfit', 'mathnormal': None}
TEXT_CMDS = {'text': '', 'textrm': '', 'textnormal': '', 'mbox': '', 'textbf': 'tx-b', 'textit': 'tx-i',
             'emph': 'tx-i', 'textsf': 'tx-sf', 'texttt': 'tx-tt'}
ENVIRONMENTS = {'matrix': ('', ''), 'pmatrix': ('(', ')'), 'bmatrix': ('[', ']'), 'Bmatrix': ('{', '}'),
                'vmatrix': ('|', '|'), 'Vmatrix': ('‖', '‖'), 'smallmatrix': ('', ''), 'cases': ('{', ''),
                'rcases': ('', '}'), 'aligned': None, 'align': None, 'align*': None, 'split': None,
                'gathered': None, 'gather': None, 'gather*': None, 'array': None, 'equation': None,
                'equation*': None, 'dcases': ('{', ''), 'drcases': ('', '}'), 'multline': None, 'multline*': None,
                'eqnarray': None, 'eqnarray*': None, 'flalign': None, 'flalign*': None, 'alignat': None,
                'alignat*': None, 'alignedat': None, 'darray': None, 'subarray': None, 'matrix*': ('', ''),
                'pmatrix*': ('(', ')'), 'bmatrix*': ('[', ']'), 'Bmatrix*': ('{', '}'), 'vmatrix*': ('|', '|'),
                'Vmatrix*': ('‖', '‖')}
DEFAULT_COLORS = {'red': 'var(--bad)', 'green': 'var(--ok)', 'blue': 'var(--term)', 'gray': 'var(--muted)',
                  'grey': 'var(--muted)', 'orange': 'var(--warn-ink)'}
_COLOR_OK = re.compile(r'^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+|var\(--[\w-]+\)|(rgb|hsl)a?\([\d\s.,%/]+\))$')
_CLASS_OK = re.compile(r'^[A-Za-z_][\w-]*(\s+[A-Za-z_][\w-]*)*$')
SUPERSCRIPTS = dict(zip('⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ', '0123456789+−=()ni'))
SUBSCRIPTS = dict(zip('₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎', '0123456789+−=()'))
PRIMES = {1: '′', 2: '″', 3: '‴', 4: '⁗'}

# Mathematical Alphanumeric Symbols: (capital A, small a, digit 0, capital Greek, small Greek)
_ALNUM = {
    'bf': (0x1D400, 0x1D41A, 0x1D7CE, 0x1D6A8, 0x1D6C2),
    'it': (0x1D434, 0x1D44E, None, 0x1D6E2, 0x1D6FC),
    'bfit': (0x1D468, 0x1D482, 0x1D7CE, 0x1D71C, 0x1D736),
    'cal': (0x1D49C, 0x1D4B6, None, None, None),
    'frak': (0x1D504, 0x1D51E, None, None, None),
    'bb': (0x1D538, 0x1D552, 0x1D7D8, None, None),
    'sf': (0x1D5A0, 0x1D5BA, 0x1D7E2, None, None),
    'tt': (0x1D670, 0x1D68A, 0x1D7F6, None, None),
}
_HOLES = {  # letters that live in the Letterlike Symbols block instead
    'it': {'h': 'ℎ'},
    'cal': dict(zip('BEFHILMRego', 'ℬℰℱℋℐℒℳℛℯℊℴ')),
    'frak': dict(zip('CHIRZ', 'ℭℌℑℜℨ')),
    'bb': dict(zip('CHNPQRZ', 'ℂℍℕℙℚℝℤ')),
}
_GREEK_VARIANTS = '∂ϵϑϰϕϱϖ'


def style_char(ch, style):
    """The Unicode code point for `ch` in a math alphabet; `ch` itself if the alphabet has none."""
    if style not in _ALNUM:
        return ch
    if ch in _HOLES.get(style, {}):
        return _HOLES[style][ch]
    up, low, dig, gup, glow = _ALNUM[style]
    o = ord(ch)
    if 'A' <= ch <= 'Z':
        return chr(up + o - 65)
    if 'a' <= ch <= 'z':
        return chr(low + o - 97)
    if '0' <= ch <= '9' and dig:
        return chr(dig + o - 48)
    if gup and 0x391 <= o <= 0x3A9 and o != 0x3A2:
        return chr(gup + o - 0x391)
    if glow and 0x3B1 <= o <= 0x3C9:
        return chr(glow + o - 0x3B1)
    if glow and ch in _GREEK_VARIANTS:
        return chr(glow + 25 + _GREEK_VARIANTS.index(ch))
    return ch


# ------------------------------------------------------------------------------ tokens
class Tok:
    __slots__ = ('kind', 'value', 'pos')

    def __init__(self, kind, value, pos):
        self.kind, self.value, self.pos = kind, value, pos   # kind: cmd, char, space, eof

    def __repr__(self):
        return f'Tok({self.kind}, {self.value!r})'


_TOKEN = re.compile(r'\\(?:([A-Za-z]+\*?)|(.)|$)|(%)|(\s+)|(.)', re.S)
_STARRED = {'operatorname*', 'tag*'}


# control characters, lone surrogates and non-characters cannot appear in a page
_BAD_CHAR = re.compile('[\x00-\x08\x0e-\x1f\x7f-\x84\x86-\x9f\ud800-\udfff\ufffe\uffff]')


def tokenize(src):
    bad = _BAD_CHAR.search(src)
    if bad:
        raise TexError(f'unsupported character U+{ord(bad.group()):04X}', bad.start())
    toks, i, n = [], 0, len(src)
    while i < n:
        m = _TOKEN.match(src, i)
        word, sym, pct, space, ch = m.groups()
        end = m.end()
        if word is not None:
            if word.endswith('*') and word not in _STARRED:
                word, end = word[:-1], end - 1
            toks.append(Tok('cmd', word, i))
        elif sym is not None:
            toks.append(Tok('cmd', ' ' if sym.isspace() else sym, i))
        elif pct:
            eol = src.find('\n', i)
            eol = n if eol < 0 else eol
            at_start = not src[src.rfind('\n', 0, i) + 1:i].strip()
            if not (at_start or not src[i + 1:eol].strip()):
                raise TexError('a bare % starts a TeX comment; write \\% for a percent sign', i)
            end = eol
        elif space:
            toks.append(Tok('space', ' ', i))
        elif ch is not None:
            toks.append(Tok('char', ch, i))
        else:
            raise TexError('a lone backslash at the end', i)
        i = end
    return toks


def macro_table(macros):
    """{name without backslash: (argument count, body tokens)} from {"\\E": "…#1…"}."""
    out = {}
    for name, body in (macros or {}).items():
        if not isinstance(name, str) or not isinstance(body, str) or not re.match(r'^\\([A-Za-z]+|[^A-Za-z\s])$', name):
            raise TexError(f'macro {name!r} must be a name like "\\E" with a text body')
        if name in ('\\begin', '\\end', '\\\\'):
            raise TexError(f'macro {name!r} cannot be redefined')
        toks = tokenize(body)
        args = 0
        for a, b in zip(toks, toks[1:]):
            if a.kind == 'char' and a.value == '#' and b.kind == 'char' and b.value in '123456789':
                args = max(args, int(b.value))
        out[name[1:]] = (args, toks)
    return out


# ------------------------------------------------------------------------------ parsed items
class Item:
    """One atom of a math list. cls: ord, rel, bin, sign, open, close, punct, op, space."""
    __slots__ = ('xml', 'cls', 'limits', 'fn', 'first', 'last')

    def __init__(self, xml, cls='ord', limits=None, fn=False):
        self.xml, self.cls, self.limits, self.fn = xml, cls, limits, fn
        self.first = self.last = None


def tag(name, body, **attrs):
    a = ''.join(f' {k.rstrip("_").replace("_", "-")}="{esc(v)}"' for k, v in attrs.items() if v is not None)
    return f'<{name}{a}>{body}</{name}>'


def mi(s, **kw):
    return tag('mi', esc(s), **kw)


def mo(s, **kw):
    return tag('mo', esc(s), **kw)


def mn(s):
    return tag('mn', esc(s))


def space(width):
    return f'<mspace width="{width}"></mspace>'


def row(parts):
    """Wrap a list of XML strings so that it is exactly one element."""
    return parts[0] if len(parts) == 1 else '<mrow>' + ''.join(parts) + '</mrow>'


class Result:
    __slots__ = ('body', 'label', 'tag', 'tag_star', 'nonumber', 'display')

    def __init__(self):
        self.body, self.label, self.tag, self.tag_star, self.nonumber, self.display = '', None, None, False, False, False


# ------------------------------------------------------------------------------ parser
class Parser:
    def __init__(self, src, macros=None, colors=None):
        if len(src) > MAX_SOURCE:
            raise TexError(f'formula is longer than {MAX_SOURCE} characters')
        self.src = src
        self.toks = tokenize(src)
        self.i = 0
        self.macros = macro_table(macros)
        self.colors = dict(DEFAULT_COLORS, **(colors or {}))
        self.expansions = 0
        self.depth = 0
        self.out = Result()

    # ---- token access (macros expand here) ----
    def peek(self, skip_space=True):
        while True:
            while skip_space and self.i < len(self.toks) and self.toks[self.i].kind == 'space':
                self.i += 1
            if self.i >= len(self.toks):
                return Tok('eof', '', len(self.src))
            t = self.toks[self.i]
            if t.kind == 'cmd' and t.value in self.macros:
                self._expand(t)
                continue
            return t

    def take(self, skip_space=True):
        t = self.peek(skip_space)
        self.i += 1
        return t

    def is_char(self, ch):
        t = self.peek()
        return t.kind == 'char' and t.value == ch

    def _raw_argument(self, name, pos):
        """A macro argument as unexpanded tokens: one token, or a balanced {group}."""
        while self.i < len(self.toks) and self.toks[self.i].kind == 'space':
            self.i += 1
        if self.i >= len(self.toks):
            raise TexError(f'\\{name} is missing an argument', pos)
        t = self.toks[self.i]
        self.i += 1
        if not (t.kind == 'char' and t.value == '{'):
            if t.kind == 'char' and t.value == '}':
                raise TexError(f'\\{name} is missing an argument', pos)
            return [t]
        level, start = 1, self.i
        while self.i < len(self.toks):
            t = self.toks[self.i]
            self.i += 1
            if t.kind == 'char' and t.value in '{}':
                level += 1 if t.value == '{' else -1
                if not level:
                    return self.toks[start:self.i - 1]
        raise TexError(f'unclosed {{ in an argument of \\{name}', pos)

    def _expand(self, t):
        self.expansions += 1
        if self.expansions > MAX_EXPANSIONS:
            raise TexError(f'\\{t.value} expands without end (check the macro definitions)', t.pos)
        nargs, body = self.macros[t.value]
        start = self.i
        self.i += 1
        args = [self._raw_argument(t.value, t.pos) for _ in range(nargs)]
        out, k = [], 0
        while k < len(body):
            b = body[k]
            nxt = body[k + 1] if k + 1 < len(body) else None
            if b.kind == 'char' and b.value == '#' and nxt is not None and nxt.kind == 'char' and nxt.value in '123456789':
                out.extend(args[int(nxt.value) - 1])
                k += 2
                continue
            out.append(Tok(b.kind, b.value, t.pos))
            k += 1
        self.toks[start:self.i] = out
        self.i = start
        if len(self.toks) > MAX_TOKENS:
            raise TexError('macro expansion is too large', t.pos)

    # ---- small argument readers ----
    def group_text(self, name, pos):
        """The literal text of a {…} argument (names, colours, lengths)."""
        t = self.peek()
        if not (t.kind == 'char' and t.value == '{'):
            raise TexError(f'\\{name} needs {{…}}', pos)
        self.i += 1
        out, level = [], 1
        while self.i < len(self.toks):
            t = self.toks[self.i]
            self.i += 1
            if t.kind == 'char' and t.value in '{}':
                level += 1 if t.value == '{' else -1
                if not level:
                    return ''.join(out).strip()
            out.append('\\' + t.value if t.kind == 'cmd' else t.value)
        raise TexError(f'unclosed {{ after \\{name}', pos)

    def optional(self):
        """Items of an optional [..] argument, or None."""
        if not self.is_char('['):
            return None
        start = self.take()
        items = self.parse_list(stop=(']',))
        if not self.is_char(']'):
            raise TexError('unclosed [', start.pos)
        self.i += 1
        return items

    def argument(self, name, pos):
        """One argument (a single token or a {group}) as one XML element."""
        t = self.peek()
        if t.kind == 'eof' or (t.kind == 'char' and t.value in '}&') or (t.kind == 'cmd' and t.value in ('\\', 'end', 'right')):
            raise TexError(f'{name} is missing an argument', pos)
        if t.kind == 'char' and t.value.isdigit():   # \frac12: one digit, not the whole number
            self.i += 1
            return mn(t.value)
        if t.kind == 'char' and t.value in '^_':
            raise TexError(f'{name} is missing an argument', pos)
        item = self.atom()
        return item.xml if item else '<mrow></mrow>'

    # ---- lists ----
    def enter(self, pos):
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise TexError(f'groups are nested more than {MAX_DEPTH} deep', pos)

    def at_stop(self, t, stop):
        if t.kind == 'eof':
            return True
        if t.kind == 'char':
            return t.value in '}&' or t.value in stop
        return t.kind == 'cmd' and t.value in ('\\', 'cr', 'end', 'right', 'middle')

    def parse_list(self, stop=(), style=None):
        """Items up to the end of the current group / cell / fence."""
        self.enter(self.peek().pos)
        items = []
        while True:
            t = self.peek()
            if self.at_stop(t, stop):
                break
            if t.kind == 'cmd' and t.value in ('displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle', 'color'):
                switched = self.switch(t, stop, style)
                if switched is not None:
                    items.append(switched)
                    continue
            item = self.scripted(style)
            if item is not None:
                items.append(item)
            if len(items) > 5000:
                raise TexError('formula has too many symbols', t.pos)
        self.depth -= 1
        return items

    def switch(self, t, stop, style):
        """\\displaystyle … and \\color{c} … apply to the rest of the group."""
        self.i += 1
        if t.value == 'color':
            colour = self.colour(t)
            if self.is_char('{'):
                inner = self.group(style)
                return Item(tag('mrow', inner.xml, style=f'color:{colour}'), inner.cls)
            return Item(tag('mstyle', render(self.parse_list(stop, style)), style=f'color:{colour}'))
        attrs = {'displaystyle': ('true', '0'), 'textstyle': ('false', '0'), 'scriptstyle': ('false', '1'),
                 'scriptscriptstyle': ('false', '2')}[t.value]
        body = render(self.parse_list(stop, style))
        return Item(tag('mstyle', body, displaystyle=attrs[0], scriptlevel=attrs[1]))

    def colour(self, t):
        name = self.group_text(t.value, t.pos)
        value = self.colors.get(name, name)
        if not _COLOR_OK.match(value):
            raise TexError(f'\\{t.value}: {name!r} is not a colour', t.pos)
        return value

    def group(self, style):
        start = self.take()                      # {
        items = self.parse_list(style=style)
        if not self.is_char('}'):
            t = self.peek()
            what = 'unclosed {' if t.kind == 'eof' else f'unexpected {shown(t)} inside {{…}}'
            raise TexError(what, start.pos if t.kind == 'eof' else t.pos)
        self.i += 1
        cls = items[0].cls if len(items) == 1 else 'ord'
        if len(items) == 1:
            cls = 'ord' if cls in ('bin', 'rel', 'sign', 'punct') else cls
            out = Item(items[0].xml, cls, items[0].limits, items[0].fn)
        else:
            out = Item('<mrow>' + render(items) + '</mrow>', 'ord')
        return out

    # ---- scripts ----
    def scripted(self, style):
        t = self.peek()
        if t.kind == 'char' and (t.value in "^_'" or t.value in SUPERSCRIPTS or t.value in SUBSCRIPTS):
            base = Item('<mrow></mrow>')
        else:
            base = self.atom(style)
            if base is None:
                return None
        limits = base.limits
        sub = sup = None
        primes = 0
        while True:
            t = self.peek()
            if t.kind == 'cmd' and t.value in ('limits', 'nolimits'):
                if base.cls != 'op':
                    raise TexError(f'\\{t.value} only works after an operator such as \\sum or \\int', t.pos)
                self.i += 1
                limits = 'always' if t.value == 'limits' else 'never'
                continue
            if t.kind != 'char':
                break
            if t.value == "'":
                if sup is not None:
                    raise TexError("a prime after a superscript (write the prime first)", t.pos)
                self.i += 1
                primes += 1
            elif t.value == '^':
                if sup is not None:
                    raise TexError('double superscript (use braces)', t.pos)
                self.i += 1
                sup = self.script_argument('^', t.pos, style)
            elif t.value == '_':
                if sub is not None:
                    raise TexError('double subscript (use braces)', t.pos)
                self.i += 1
                sub = self.script_argument('_', t.pos, style)
            elif t.value in SUPERSCRIPTS or t.value in SUBSCRIPTS:
                table = SUPERSCRIPTS if t.value in SUPERSCRIPTS else SUBSCRIPTS
                chars = ''
                while self.peek(skip_space=False).value in table:
                    chars += table[self.take(skip_space=False).value]
                value = row([mn(c) if c.isdigit() else (mi(c) if c.isalpha() else mo(c)) for c in chars])
                if table is SUPERSCRIPTS:
                    if sup is not None:
                        raise TexError('double superscript (use braces)', t.pos)
                    sup = value
                else:
                    if sub is not None:
                        raise TexError('double subscript (use braces)', t.pos)
                    sub = value
            else:
                break
        if primes:
            p = mo(PRIMES.get(primes, '′' * primes))
            sup = p if sup is None else row([p, sup])
        if sub is None and sup is None:
            if limits == base.limits:
                return base
            out = Item(base.xml, base.cls, limits, base.fn)
            return out
        under = base.cls == 'op' and limits in ('movable', 'always') or limits == 'always'
        xml = base.xml
        if under and limits == 'always':
            xml = xml.replace('movablelimits="true"', 'movablelimits="false"', 1)
        if limits == 'never':
            xml = xml.replace('movablelimits="true"', 'movablelimits="false"', 1)
        if sub is not None and sup is not None:
            name, parts = ('munderover' if under else 'msubsup'), [xml, sub, sup]
        elif sub is not None:
            name, parts = ('munder' if under else 'msub'), [xml, sub]
        else:
            name, parts = ('mover' if under else 'msup'), [xml, sup]
        cls = base.cls if base.cls in ('op', 'rel', 'bin') else 'ord'
        if cls in ('rel', 'bin'):
            cls = 'ord'
        return Item(tag(name, ''.join(parts)), cls, None, base.fn)

    def script_argument(self, name, pos, style):
        t = self.peek()
        if t.kind == 'char' and t.value == '{':
            return self.group(style).xml
        if t.kind == 'char' and t.value.isdigit():
            self.i += 1
            return self.number_token(t.value, style).xml
        if t.kind == 'eof' or (t.kind == 'char' and t.value in "}&^_'") or (t.kind == 'cmd' and t.value in ('\\', 'end', 'right')):
            raise TexError(f'{name} has nothing after it', pos)
        item = self.atom(style)
        if item is None:
            raise TexError(f'{name} has nothing after it', pos)
        return item.xml

    # ---- atoms ----
    def number_token(self, text, style):
        if style and style != 'rm' and style != 'it':
            return Item(mn(''.join(style_char(c, style) for c in text)))
        return Item(mn(text))

    def letter(self, ch, style):
        if style is None:
            return Item(mi(ch))
        if style == 'rm':
            return Item(mi(ch, mathvariant='normal'))
        if style == 'it':
            return Item(mi(ch))
        return Item(mi(style_char(ch, style)))

    def char_item(self, t, style):
        ch = t.value
        if ch.isdigit() and ch.isascii():
            text = ch
            while self.i < len(self.toks):
                a = self.toks[self.i]
                b = self.toks[self.i + 1] if self.i + 1 < len(self.toks) else None
                if a.kind == 'char' and a.value.isascii() and a.value.isdigit():
                    text += a.value
                    self.i += 1
                elif a.kind == 'char' and a.value == '.' and b is not None and b.kind == 'char' and b.value.isascii() and b.value.isdigit():
                    text += '.' + b.value
                    self.i += 2
                else:
                    break
            return self.number_token(text, style)
        if ch == '-' or ch == '−':
            return Item(mo('−'), 'sign')
        if ch in '+±∓':
            return Item(mo(ch), 'sign')
        if ch == '*':
            return Item(mo('∗'), 'bin')
        if ch in '([':
            return Item(mo(ch, stretchy='false'), 'open')
        if ch in ')]':
            return Item(mo(ch, stretchy='false'), 'close')
        if ch == '|':
            return Item(mo('|', stretchy='false', lspace='0', rspace='0'), 'bar')
        if ch in ',;':
            return Item(mo(ch), 'punct')
        if ch in '=<>:':
            return Item(mo(ch), 'rel')
        if ch in './!?@"`':
            return Item(mo(ch, lspace='0', rspace='0'), 'punct' if ch == '.' else 'ord')
        if ch == '~':
            return Item(space('0.25em'), 'space')
        if ch == '#':
            raise TexError('# is only allowed inside a macro definition (write \\# for the sign)', t.pos)
        if ch == '$':
            raise TexError('$ inside a formula (write \\$ for a dollar sign)', t.pos)
        cat = unicodedata.category(ch)
        if cat.startswith('L'):
            return self.letter(ch, style)
        if cat.startswith('N'):
            return Item(mn(ch))
        for table, cls in ((REL, 'rel'), (BIN, 'bin')):
            if ch in table.values():
                return Item(mo(ch), cls)
        for table in (BIG_SUM, BIG_INT):
            if ch in table.values():
                return self.big_op(ch, table is BIG_SUM)
        if ch in '⟨⌊⌈':
            return Item(mo(ch, stretchy='false'), 'open')
        if ch in '⟩⌋⌉':
            return Item(mo(ch, stretchy='false'), 'close')
        if cat in ('Cc', 'Cn'):
            raise TexError(f'unsupported character U+{ord(ch):04X}', t.pos)
        if ch in ORD.values():
            return Item(mi(ch, mathvariant='normal'))
        return Item(mo(ch))

    def big_op(self, ch, is_sum):
        if is_sum:
            return Item(mo(ch, largeop='true', movablelimits='true', form='prefix'), 'op', 'movable')
        return Item(mo(ch, largeop='true', form='prefix'), 'op', 'never')

    def atom(self, style=None):
        t = self.take()
        if t.kind == 'eof':
            raise TexError('unexpected end of formula', t.pos)
        if t.kind == 'char':
            if t.value == '{':
                self.i -= 1
                return self.group(style)
            if t.value == '}':
                raise TexError('unmatched }', t.pos)
            if t.value == '&':
                raise TexError('& is only allowed between the cells of a matrix or aligned block (write \\& for the sign)', t.pos)
            if t.value in '^_':
                raise TexError(f'{t.value} has nothing before it', t.pos)
            return self.char_item(t, style)
        return self.command(t, style)

    def command(self, t, style):
        c, pos = t.value, t.pos
        name = '\\' + c
        if c in GREEK_LOWER:
            ch = GREEK_LOWER[c]
            if style in ('bf', 'bfit'):
                return Item(mi(style_char(ch, 'bfit')))
            return Item(mi(ch, mathvariant='normal' if style == 'rm' else None))
        if c in GREEK_UPPER:
            ch = GREEK_UPPER[c]
            if style in ('bf', 'bfit', 'it'):
                return Item(mi(style_char(ch, style)))
            return Item(mi(ch, mathvariant='normal'))
        if c in ORD:
            ch = ORD[c]
            if style in ('bf', 'bfit') and ch in _GREEK_VARIANTS + '∇':
                return Item(mi(style_char(ch, style) if ch != '∇' else '𝛁'))
            return Item(mi(ch, mathvariant=None if ch == '∂' else 'normal'))
        if c in PREFIX:
            return Item(mo(PREFIX[c], form='prefix', lspace='0', rspace='0.1667em' if c != 'neg' and c != 'lnot' else '0'), 'open')
        if c in BIN:
            return Item(mo(BIN[c]), 'bin' if c not in ('pm', 'mp') else 'sign')
        if c in REL:
            return Item(mo(REL[c]), 'rel')
        if c in BIG_SUM:
            return self.big_op(BIG_SUM[c], True)
        if c in BIG_INT:
            return self.big_op(BIG_INT[c], False)
        if c in FUNCTIONS:
            return Item(mi(c, mathvariant='normal'), 'op', None, True)
        if c in LIMIT_FUNCTIONS:
            text = LIMIT_FUNCTIONS[c].replace(' ', '\u2009')
            return Item(mo(text, movablelimits='true', form='prefix', lspace='0', rspace='0'), 'op', 'movable', True)
        if c in SPACES:
            return Item(space(SPACES[c]), 'space')
        if c in BIG_SIZES or (c[-1:] in 'lrm' and c[:-1] in BIG_SIZES):
            return self.sized(t)
        if c in ('frac', 'dfrac', 'tfrac', 'cfrac'):
            num = self.argument(name, pos)
            den = self.argument(name, pos)
            xml = tag('mfrac', num + den)
            if c != 'frac':
                xml = tag('mstyle', xml, displaystyle='false' if c == 'tfrac' else 'true', scriptlevel='0')
            return Item(xml)
        if c in ('binom', 'dbinom', 'tbinom'):
            a, b = self.argument(name, pos), self.argument(name, pos)
            xml = tag('mrow', mo('(') + tag('mfrac', a + b, linethickness='0') + mo(')'))
            if c != 'binom':
                xml = tag('mstyle', xml, displaystyle='false' if c == 'tbinom' else 'true', scriptlevel='0')
            return Item(xml)
        if c == 'sqrt':
            index = self.optional()
            body = self.argument(name, pos)
            if index is None:
                return Item(tag('msqrt', body))
            return Item(tag('mroot', body + (index[0].xml if len(index) == 1 else '<mrow>' + render(index) + '</mrow>')))
        if c == 'left':
            return self.fence(t, style)
        if c in ('right', 'middle'):
            raise TexError(f'\\{c} without a matching \\left', pos)
        if c == 'begin':
            return self.environment(t, style)
        if c == 'end':
            raise TexError('\\end without a matching \\begin', pos)
        if c in STYLE_CMDS:
            return self.styled(t, STYLE_CMDS[c])
        if c in ('mathbin', 'mathrel', 'mathopen', 'mathclose', 'mathpunct', 'mathord', 'mathop'):
            body = self.argument(name, pos)
            if c == 'mathop':
                return Item(body, 'op', 'movable')
            return Item(body, c[4:])
        if c in TEXT_CMDS:
            return Item(self.text(t, TEXT_CMDS[c]))
        if c in ('operatorname', 'operatorname*'):
            return self.operatorname(t)
        if c in ACCENTS:
            ch, stretchy = ACCENTS[c]
            base = self.argument(name, pos)
            accent = mo(ch, stretchy='true' if stretchy else 'false', class_='tx-vec' if c == 'vec' else None)
            xml = tag('mover', base + accent, accent='true')
            if c == 'overbrace':
                return Item(xml, 'op', 'always')
            return Item(xml)
        if c in UNDER_ACCENTS:
            base = self.argument(name, pos)
            xml = tag('munder', base + mo(UNDER_ACCENTS[c], stretchy='true'), accentunder='true')
            if c == 'underbrace':
                return Item(xml, 'op', 'always')
            return Item(xml)
        if c in ('overline', 'underline'):     # CSS rules: they span the base with any font
            return Item(tag('mrow', self.argument(name, pos), class_='tx-' + c))
        if c in ('overset', 'underset', 'stackrel'):
            mark = self.argument(name, pos)
            start = self.i
            base = self.argument(name, pos)
            self.i, end = start, self.i
            nxt = self.peek()
            cls = 'rel' if c == 'stackrel' or (nxt.kind == 'cmd' and nxt.value in REL) or nxt.value in ('=', '<', '>') else 'ord'
            self.i = end
            return Item(tag('munder' if c == 'underset' else 'mover', base + mark), cls)
        if c in X_ARROWS:
            below = self.optional()
            above = self.argument(name, pos)
            arrow = mo(X_ARROWS[c], stretchy='true', lspace='0', rspace='0')
            pad = lambda x: '<mrow>' + space('0.6em') + x + space('0.6em') + '</mrow>'
            if below is not None:
                return Item(tag('munderover', arrow + pad(tag('mrow', render(below))) + pad(above)), 'rel')
            return Item(tag('mover', arrow + pad(above)), 'rel')
        if c == 'not':
            return self.negate(t, style)
        if c in ('dots', 'ldots', 'dotsc', 'dotsb', 'cdots', 'dotsm', 'dotsi', 'dotso'):
            ch = '⋯' if c in ('cdots', 'dotsb', 'dotsm', 'dotsi') else '…'
            if c == 'dots':
                nxt = self.peek()
                if (nxt.kind == 'char' and nxt.value in '+-=<>') or (nxt.kind == 'cmd' and (nxt.value in BIN or nxt.value in REL)):
                    ch = '⋯'
            return Item(mo(ch, lspace='0', rspace='0'))
        if c in ('vdots', 'ddots', 'iddots'):
            return Item(mi({'vdots': '⋮', 'ddots': '⋱', 'iddots': '⋰'}[c], mathvariant='normal'))
        if c == 'colon':
            return Item(mo(':', lspace='0', rspace='0.2778em'), 'punct')
        if c in DELIMS:
            ch = DELIMS[c]
            cls = 'open' if c in OPEN_CMDS else 'close' if c in CLOSE_CMDS else 'bar' if ch in '|‖' else 'ord'
            attrs = {'stretchy': 'false'}
            if cls == 'bar':
                attrs.update(lspace='0', rspace='0')
            return Item(mo(ch, **attrs), cls)
        if c in ('%', '$', '&', '#', '_'):
            return Item(mi(c, mathvariant='normal'))
        if c in ('phantom', 'hphantom', 'vphantom'):
            body = tag('mphantom', self.argument(name, pos))
            if c == 'hphantom':
                body = tag('mpadded', body, height='0', depth='0')
            elif c == 'vphantom':
                body = tag('mpadded', body, width='0')
            return Item(body)
        if c in ('boxed', 'cancel', 'bcancel', 'xcancel'):
            return Item(tag('mrow', self.argument(name, pos), class_='tx-' + c))
        if c == 'fbox':
            return Item(tag('mrow', self.text(t, ''), class_='tx-boxed'))
        if c == 'colorbox':
            colour = self.colour(t)
            return Item(tag('mrow', self.text(t, ''), style=f'background-color:{colour}'))
        if c == 'cancelto':
            value = self.argument(name, pos)
            body = tag('mrow', self.argument(name, pos), class_='tx-cancel')
            return Item(tag('msup', body + value))
        if c in ('smash', 'mathrlap', 'mathllap', 'mathclap', 'rlap', 'llap'):
            body = self.argument(name, pos)
            if c == 'smash':
                return Item(tag('mpadded', body, height='0', depth='0'))
            shift = {'mathllap': '-100%width', 'llap': '-100%width', 'mathclap': '-50%width'}.get(c)
            return Item(tag('mpadded', body, width='0', lspace=shift))
        if c in ('strut', 'mathstrut'):
            return Item(tag('mpadded', tag('mphantom', mo('(')), width='0'), 'space')
        if c == 'class':
            cls = self.group_text(c, pos)
            if not _CLASS_OK.match(cls):
                raise TexError(f'\\class: {cls!r} is not a class name', pos)
            return Item(tag('mrow', self.argument(name, pos), class_=cls))
        if c == 'textcolor':
            colour = self.colour(t)
            return Item(tag('mrow', self.argument(name, pos), style=f'color:{colour}'))
        if c == 'pmod' or c == 'pod':
            arg = self.argument(name, pos)
            inner = mo('(', stretchy='false') + (mi('mod') + space('0.333em') if c == 'pmod' else '') + arg + mo(')', stretchy='false')
            return Item(space('1em') + tag('mrow', inner))
        if c in ('bmod', 'mod'):
            xml = mo('mod', lspace='0.2778em', rspace='0.2778em')
            return Item(space('0.7em') + xml if c == 'mod' else xml, 'bin')
        if c == 'substack':
            start = self.peek()
            if not (start.kind == 'char' and start.value == '{'):
                raise TexError('\\substack needs {…}', pos)
            self.i += 1
            rows = self.rows(style)
            if not self.is_char('}'):
                raise TexError('unclosed { after \\substack', pos)
            self.i += 1
            return Item(table([(r, False) for r, _ in rows], lambda i: 'c', 'tx-small', displaystyle='false'))
        if c in ('label', 'tag', 'tag*'):
            text = self.group_text(c, pos)
            if c == 'label':
                if not re.match(r'^[A-Za-z][\w:.-]*$', text):
                    raise TexError(f'\\label: {text!r} cannot be used as an id (letters, digits, - _ : .)', pos)
                self.out.label = text
            else:
                if self.out.tag is not None:
                    raise TexError('only one \\tag per formula', pos)
                self.out.tag, self.out.tag_star = text, c == 'tag*'
            return None
        if c in ('notag', 'nonumber'):
            self.out.nonumber = True
            return None
        if c in ('hspace', 'mspace', 'kern', 'mkern'):
            if c in ('kern', 'mkern'):
                length = ''
                while self.i < len(self.toks) and self.toks[self.i].kind == 'char' and self.toks[self.i].value in '0123456789.-emptux':
                    length += self.toks[self.i].value
                    self.i += 1
                    if re.match(r'^-?[\d.]+(em|ex|mu|pt|px)$', length):
                        break
            else:
                length = self.group_text(c, pos).replace(' ', '')
            m = re.match(r'^(-?(?:\d+\.?\d*|\.\d+))(em|ex|mu|pt|px)$', length)
            if not m:
                raise TexError(f'\\{c}: {length!r} is not a length (em, ex, mu, pt, px)', pos)
            if m.group(2) == 'mu':
                length = f'{float(m.group(1)) / 18:.4f}em'
            return Item(space(length), 'space')
        if c in ('over', 'choose', 'atop'):
            raise TexError(f'\\{c} is not supported; use \\frac or \\binom', pos)
        if c in ('hline', 'cline'):
            raise TexError(f'\\{c} is only allowed at the start of a matrix or array row', pos)
        if c in ('limits', 'nolimits'):
            raise TexError(f'\\{c} only works after an operator such as \\sum or \\int', pos)
        raise TexError(f'unknown command \\{c}', pos)

    # ---- constructs ----
    def styled(self, t, style):
        nxt = self.peek()
        if nxt.kind == 'char' and nxt.value == '{':
            self.i += 1
            items = self.parse_list(style=style)
            if not self.is_char('}'):
                raise TexError(f'unclosed {{ after \\{t.value}', t.pos)
            self.i += 1
        else:
            if nxt.kind == 'eof':
                raise TexError(f'\\{t.value} is missing an argument', t.pos)
            items = [self.atom(style)]
        items = [x for x in items if x is not None]
        if style == 'rm':     # \mathrm{sin}: join neighbouring letters into one upright name
            out, run = [], ''
            for it in items + [None]:
                m = re.match(r'^<mi mathvariant="normal">([A-Za-z])</mi>$', it.xml) if it else None
                if m:
                    run += m.group(1)
                    continue
                if run:
                    out.append(Item(mi(run, mathvariant='normal')))
                    run = ''
                if it:
                    out.append(it)
            items = out
        if len(items) == 1:
            return items[0]
        return Item('<mrow>' + render(items) + '</mrow>')

    def operatorname(self, t):
        start = self.peek()
        if not (start.kind == 'char' and start.value == '{'):
            raise TexError('\\operatorname needs {…}', t.pos)
        self.i += 1
        name = []
        while True:
            x = self.take(skip_space=False)
            if x.kind == 'eof':
                raise TexError('unclosed { after \\operatorname', t.pos)
            if x.kind == 'char' and x.value == '}':
                break
            if x.kind == 'cmd' and x.value in (',', ' ', ';', ':'):
                name.append('\u2009')
            elif x.kind == 'cmd' and x.value in ('_', '&', '#', '%', '$'):
                name.append(x.value)
            elif x.kind == 'char' and x.value not in '{}^_&':
                name.append(x.value)
            elif x.kind != 'space':
                raise TexError('\\operatorname takes plain letters', x.pos)
        text = ''.join(name)
        if not text:
            raise TexError('\\operatorname is empty', t.pos)
        if t.value.endswith('*'):
            return Item(mo(text, movablelimits='true', form='prefix', lspace='0', rspace='0'), 'op', 'movable', True)
        return Item(mi(text, mathvariant='normal'), 'op', None, True)

    def text(self, t, cls):
        """\\text{…}: literal text with spaces; $…$ goes back to maths."""
        start = self.peek()
        if not (start.kind == 'char' and start.value == '{'):
            if start.kind == 'char':
                self.i += 1
                return tag('mtext', esc(start.value), class_=cls or None)
            raise TexError(f'\\{t.value} needs {{…}}', t.pos)
        self.i += 1
        self.enter(t.pos)
        parts, buf, level = [], [], 1

        def flush():
            if not buf:
                return
            s = re.sub(r' +', ' ', ''.join(buf)).replace('---', '—').replace('--', '–').replace('``', '“').replace("''", '”')
            buf.clear()
            if s.startswith(' '):
                s = '\u00a0' + s[1:]
            if s.endswith(' '):
                s = s[:-1] + '\u00a0'
            parts.append(tag('mtext', esc(s), class_=cls or None))

        while True:
            x = self.take(skip_space=False)
            if x.kind == 'eof':
                raise TexError(f'unclosed {{ after \\{t.value}', t.pos)
            if x.kind == 'space':
                buf.append(' ')
            elif x.kind == 'char':
                if x.value == '{':
                    level += 1
                elif x.value == '}':
                    level -= 1
                    if not level:
                        break
                elif x.value == '$':
                    flush()
                    items = self.parse_list(stop=('$',))
                    if not self.is_char('$'):
                        raise TexError('unclosed $ inside \\text', x.pos)
                    self.i += 1
                    parts.append(row([render(items)]) if len(items) == 1 else '<mrow>' + render(items) + '</mrow>')
                else:
                    buf.append('\u00a0' if x.value == '~' else x.value)
            elif x.value in ('{', '}', '%', '$', '&', '#', '_'):
                buf.append(x.value)
            elif x.value in (' ', ',', ';', ':', 'quad'):
                buf.append('\u2003' if x.value == 'quad' else ' ')
            elif x.value in TEXT_CMDS:
                flush()
                parts.append(self.text(x, TEXT_CMDS[x.value] or cls))
            elif x.value in ('textbackslash', 'ldots', 'dots', 'S', 'P'):
                buf.append({'textbackslash': '\\', 'ldots': '…', 'dots': '…', 'S': '§', 'P': '¶'}[x.value])
            else:
                raise TexError(f'\\{x.value} is not allowed inside \\{t.value} (close the braces or use $…$)', x.pos)
        flush()
        self.depth -= 1
        if not parts:
            parts = ['<mtext></mtext>']
        return row(parts)

    def delimiter(self, after):
        t = self.take()
        if t.kind == 'char' and t.value in '()[]|/.':
            return '' if t.value == '.' else t.value
        if t.kind == 'char' and t.value in '<>':
            return '⟨' if t.value == '<' else '⟩'
        if t.kind == 'char' and t.value in '‖⟨⟩⌊⌋⌈⌉':
            return t.value
        if t.kind == 'cmd' and t.value in DELIMS:
            return DELIMS[t.value]
        raise TexError(f'\\{after} needs a delimiter such as ( [ | \\{{ \\langle or .', t.pos)

    def fence(self, t, style):
        parts = []
        first = self.delimiter('left')
        if first:
            parts.append(mo(first, fence='true', form='prefix', stretchy='true', symmetric='true'))
        while True:
            items = self.parse_list(style=style)
            parts.append(render(items))
            x = self.peek()
            if x.kind == 'cmd' and x.value == 'middle':
                self.i += 1
                d = self.delimiter('middle')
                if d:
                    parts.append(mo(d, fence='true', stretchy='true', symmetric='true', form='infix',
                                    lspace='0.1667em', rspace='0.1667em'))
                continue
            if x.kind == 'cmd' and x.value == 'right':
                self.i += 1
                d = self.delimiter('right')
                if d:
                    parts.append(mo(d, fence='true', form='postfix', stretchy='true', symmetric='true'))
                break
            if x.kind == 'eof':
                raise TexError('\\left without a matching \\right', t.pos)
            raise TexError(f'unexpected {shown(x)} between \\left and \\right', x.pos)
        return Item('<mrow>' + ''.join(parts) + '</mrow>')

    def sized(self, t):
        c = t.value
        side = c[-1] if c not in BIG_SIZES else ''
        base = c[:-1] if side else c
        d = self.delimiter(c)
        size = BIG_SIZES[base]
        cls = {'l': 'open', 'r': 'close', 'm': 'rel'}.get(side)
        if cls is None:
            cls = 'open' if d in '([{⟨⌊⌈' else 'close' if d in ')]}⟩⌋⌉' else 'ord'
        if not d:
            return Item('<mrow></mrow>', cls)
        return Item(mo(d, stretchy='true', symmetric='true', minsize=size, maxsize=size,
                       lspace=None if side == 'm' else '0', rspace=None if side == 'm' else '0'), cls)

    def negate(self, t, style):
        item = self.atom(style) if self.peek().kind != 'eof' else None
        m = re.match(r'^<(m[io])([^>]*)>([^<]+)</m[io]>$', item.xml) if item else None
        if not m:
            raise TexError('\\not must be followed by a symbol', t.pos)
        ch = m.group(3).replace('&lt;', '<').replace('&gt;', '>')
        neg = NEGATED.get(ch) or ch + '\u0338'
        return Item(f'<{m.group(1)}{m.group(2)}>{esc(neg)}</{m.group(1)}>', item.cls)

    # ---- matrices and alignments ----
    def rows(self, style):
        """[(cells, hline_before)] up to \\end or }; a final empty row only carries its rule."""
        rows = []
        while True:
            rule = False
            while True:
                x = self.peek()
                if x.kind == 'cmd' and x.value in ('hline', 'cline'):
                    self.i += 1
                    if x.value == 'cline':
                        self.group_text('cline', x.pos)
                    rule = True
                    continue
                break
            cells = []
            while True:
                cells.append(self.parse_list(style=style))
                if self.is_char('&'):
                    self.i += 1
                    if len(cells) > 100:
                        raise TexError('too many columns', self.peek().pos)
                    continue
                break
            x = self.peek()
            more = x.kind == 'cmd' and x.value in ('\\', 'cr')
            if more:
                self.i += 1
                if self.is_char('['):
                    self.optional()
            empty = len(cells) == 1 and not cells[0]
            if more or not empty or not rows or rule:
                rows.append((cells, rule))
            if not more:
                if x.kind == 'cmd' and x.value in ('right', 'middle'):
                    raise TexError(f'\\{x.value} without a matching \\left in this cell', x.pos)
                break
            if len(rows) > 500:
                raise TexError('too many rows', x.pos)
        return rows

    def environment(self, t, style):
        env = self.group_text('begin', t.pos)
        if env not in ENVIRONMENTS:
            raise TexError(f'unknown environment "{env}"', t.pos)
        spec = None
        if env in ('array', 'darray', 'subarray'):
            spec = self.group_text('begin{array}', t.pos)
        elif env.startswith(('alignat', 'alignedat')):
            self.group_text('begin{' + env + '}', t.pos)        # the number of column pairs: not needed
        elif env.endswith('matrix*') and self.is_char('['):
            self.optional()                                     # [r] column alignment: cells stay centred
        self.enter(t.pos)
        rows = self.rows(style)
        self.depth -= 1
        x = self.peek()
        if not (x.kind == 'cmd' and x.value == 'end'):
            if x.kind == 'eof':
                raise TexError(f'\\begin{{{env}}} is never closed', t.pos)
            raise TexError(f'unexpected {shown(x)} inside \\begin{{{env}}}', x.pos)
        self.i += 1
        closing = self.group_text('end', x.pos)
        if closing != env:
            raise TexError(f'\\begin{{{env}}} is closed by \\end{{{closing}}}', x.pos)
        trailing_rule = False
        if len(rows) > 1 and rows[-1][1] and len(rows[-1][0]) == 1 and not rows[-1][0][0]:
            rows.pop()
            trailing_rule = True

        if env in ('equation', 'equation*'):
            if len(rows) != 1 or len(rows[0][0]) != 1:
                raise TexError(f'{env} holds one line (use aligned for more)', t.pos)
            return Item('<mrow>' + render(rows[0][0][0]) + '</mrow>')
        if env in ('aligned', 'align', 'align*', 'split', 'flalign', 'flalign*', 'alignat', 'alignat*', 'alignedat'):
            cols = max(len(r) for r, _ in rows)
            gap = lambda i: ('r' if i % 2 == 0 else 'l') + (' tx-gap' if i % 2 == 0 and i else '')
            return Item(table(rows, gap, 'tx-align', displaystyle='true', cols=cols, relspace=True))
        if env in ('eqnarray', 'eqnarray*'):
            return Item(table(rows, lambda i: ('r', 'c', 'l')[i % 3], 'tx-align', displaystyle='true', relspace=True))
        if env in ('gathered', 'gather', 'gather*', 'multline', 'multline*'):
            return Item(table(rows, lambda i: 'c', 'tx-gather', displaystyle='true'))
        if env in ('array', 'darray', 'subarray'):
            aligns, rules = [], set()
            for ch in spec.replace(' ', ''):
                if ch in 'lcr':
                    aligns.append(ch)
                elif ch == '|':
                    rules.add(len(aligns))
                else:
                    raise TexError(f'array column spec {spec!r}: only l, c, r and | are supported', t.pos)
            if not aligns:
                raise TexError('array needs a column spec such as {cc}', t.pos)
            if any(len(r) > len(aligns) for r, _ in rows):
                raise TexError(f'a row has more cells than the column spec {{{spec}}}', t.pos)

            def column(i):
                extra = ''
                if i in rules:
                    extra += ' tx-vl'
                if i == len(aligns) - 1 and len(aligns) in rules:
                    extra += ' tx-vr'
                return (aligns[i] if i < len(aligns) else 'c') + extra
            return Item(table(rows, column, 'tx-small' if env == 'subarray' else 'tx-array', cols=len(aligns),
                              bottom=trailing_rule, displaystyle='true' if env == 'darray' else None))

        opening, closing_d = ENVIRONMENTS[env]
        cases = env in ('cases', 'rcases', 'dcases', 'drcases')
        cls = 'tx-cases' if cases else 'tx-small' if env == 'smallmatrix' else 'tx-matrix'
        body = table(rows, (lambda i: 'l') if cases else (lambda i: 'c'), cls,
                     displaystyle='true' if env in ('dcases', 'drcases') else 'false', bottom=trailing_rule)
        parts = []
        if opening:
            parts.append(mo(opening, fence='true', form='prefix', stretchy='true', symmetric='true'))
        parts.append(body)
        if closing_d:
            parts.append(mo(closing_d, fence='true', form='postfix', stretchy='true', symmetric='true'))
        return Item(row(parts))


def table(rows, column, cls, displaystyle=None, cols=None, relspace=False, bottom=False):
    cols = cols or max(len(r) for r, _ in rows)
    out = []
    for n, (cells, rule) in enumerate(rows):
        tds = []
        for i in range(cols):
            items = cells[i] if i < len(cells) else []
            klass = ' '.join('tx-' + c if c in ('l', 'r', 'c') else c for c in column(i).split())
            # "&=": the relation opens its cell but still needs the space it has mid-line
            tds.append(tag('mtd', render(items, continues=relspace and i % 2 == 1), class_=klass))
        classes = ('tx-hl' if rule else '') + (' tx-hb' if bottom and n == len(rows) - 1 else '')
        out.append(tag('mtr', ''.join(tds), class_=classes.strip() or None))
    return tag('mtable', ''.join(out), class_=cls, displaystyle=displaystyle)


def shown(t):
    return '\\' + t.value if t.kind == 'cmd' else 'end of formula' if t.kind == 'eof' else t.value


# ------------------------------------------------------------------------------ spacing
_OPERAND_END = ('ord', 'close')


def render(items, continues=False):
    """Join a math list, settling what depends on neighbours: unary signs and the thin space
    around function names."""
    out = []
    prev = 'ord' if continues else None        # class of the last non-space item
    bars = 0
    real = [x for x in items if x.cls != 'space']
    next_of = {id(a): b for a, b in zip(real, real[1:])}
    for n, it in enumerate(items):
        cls, xml = it.cls, it.xml
        if cls == 'bar':
            bars += 1
            cls = 'open' if bars % 2 else 'close'
        if cls in ('sign', 'bin'):
            unary = prev is None or prev in ('rel', 'bin', 'sign', 'open', 'punct', 'op')
            if unary and it.cls == 'sign' and xml.startswith('<mo>'):
                xml = '<mo form="prefix" lspace="0" rspace="0">' + xml[4:]
                cls = 'bin'
            else:
                if continues and not out and xml.startswith('<mo>'):
                    xml = '<mo form="infix" lspace="0.2222em" rspace="0.2222em">' + xml[4:]
                cls = 'bin'
        elif cls == 'rel' and continues and not out and xml.startswith('<mo>'):
            xml = '<mo form="infix" lspace="0.2778em" rspace="0.2778em">' + xml[4:]
        if cls == 'op':
            if prev in _OPERAND_END or prev == 'fn':
                out.append(space('0.1667em'))
            out.append(xml)
            if it.fn:
                out.append(mo('\u2061'))
            nxt = next_of.get(id(it))
            if nxt is not None and nxt.cls not in ('open', 'rel', 'bin', 'sign', 'punct', 'close') \
                    and not nxt.xml.startswith('<mrow><mo fence="true"') \
                    and not nxt.xml.startswith('<mrow><mo stretchy="false">('):
                out.append(space('0.1667em'))
            prev = 'op'
            continue
        out.append(xml)
        if cls != 'space':
            prev = cls
    return ''.join(out)


# ------------------------------------------------------------------------------ entry points
def convert(tex, display=False, macros=None, colors=None):
    """Parse `tex` and return a Result: .body (MathML for the inside of <math>), .label, .tag,
    .tag_star, .nonumber. Raises TexError."""
    try:
        p = Parser(str(tex), macros, colors)
        items = []
        while True:
            items += p.parse_list()
            t = p.peek()
            if t.kind == 'eof':
                break
            if t.kind == 'cmd' and t.value in ('\\', 'cr'):   # top-level line break: stack the lines
                raise TexError('\\\\ outside a matrix or aligned block (wrap the lines in \\begin{aligned})', t.pos)
            raise TexError({'}': 'unmatched }', '&': '& outside a matrix or aligned block',
                            'end': '\\end without a matching \\begin', 'right': '\\right without a matching \\left',
                            'middle': '\\middle outside \\left … \\right'}.get(t.value, f'unexpected {shown(t)}'), t.pos)
        if not items and p.out.label is None:
            raise TexError('empty formula')
        body = render(items)
        if len(body) > MAX_OUTPUT:
            raise TexError('formula is too large')
        p.out.body, p.out.display = body, display
        return p.out
    except RecursionError:
        raise TexError('formula is nested too deeply') from None


def annotate(source):
    # "{{" is escaped so the site checker does not take TeX braces for an unfilled placeholder
    return esc(source).replace('{{', '{&#123;').replace('%%', '%&#37;')


def math_element(result, source):
    disp = ' display="block"' if result.display else ''
    return (f'<math xmlns="http://www.w3.org/1998/Math/MathML"{disp}><semantics><mrow>{result.body}</mrow>'
            f'<annotation encoding="application/x-tex">{annotate(source)}</annotation></semantics></math>')


def to_mathml(tex, display=False, macros=None, colors=None):
    return math_element(convert(tex, display, macros, colors), str(tex).strip())
