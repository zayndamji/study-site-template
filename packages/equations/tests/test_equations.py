"""Run: python3 -m unittest discover -s packages/equations/tests"""
import random
import sys
import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parents[2] / 'tools'))

import build  # noqa: E402
import texmath  # noqa: E402
from texmath import TexError, convert, to_mathml  # noqa: E402

NS = '{http://www.w3.org/1998/Math/MathML}'


def body(tex, display=False, **kw):
    ET.fromstring(to_mathml(tex, display, **kw))     # always well formed
    return convert(tex, display, **kw).body


class Structure(unittest.TestCase):
    def has(self, tex, *parts, **kw):
        out = body(tex, **kw)
        for p in parts:
            self.assertIn(p, out, tex)
        return out

    def test_fraction(self):
        self.assertEqual(body(r'\frac{1}{2}'), '<mfrac><mn>1</mn><mn>2</mn></mfrac>')

    def test_fraction_single_digits(self):
        self.assertEqual(body(r'\frac12'), body(r'\frac{1}{2}'))

    def test_nested_fraction(self):
        self.assertEqual(body(r'\frac{1}{1+\frac{1}{x}}').count('<mfrac>'), 2)

    def test_dfrac_tfrac(self):
        self.has(r'\dfrac ab', 'displaystyle="true"')
        self.has(r'\tfrac ab', 'displaystyle="false"')

    def test_binom(self):
        self.has(r'\binom{n}{k}', 'linethickness="0"', '<mo>(</mo>')

    def test_roots(self):
        self.assertEqual(body(r'\sqrt{x}'), '<msqrt><mi>x</mi></msqrt>')
        self.assertEqual(body(r'\sqrt[3]{x}'), '<mroot><mi>x</mi><mn>3</mn></mroot>')

    def test_scripts(self):
        self.assertEqual(body('x_i^2'), '<msubsup><mi>x</mi><mi>i</mi><mn>2</mn></msubsup>')
        self.assertEqual(body('x^2_i'), body('x_i^2'))
        self.assertEqual(body('x^{10}'), '<msup><mi>x</mi><mn>10</mn></msup>')
        self.assertIn('<msup><mi>x</mi><mn>1</mn></msup><mn>0</mn>', body('x^10'))

    def test_primes(self):
        self.has("f''(x)", '<mo>″</mo>')
        self.has("f'^2", '<mrow><mo>′</mo><mn>2</mn></mrow>')
        self.has("x'_1", '<msubsup>')

    def test_unicode_scripts(self):
        self.assertEqual(body('x²'), body('x^2'))
        self.assertEqual(body('a₁₂'), '<msub><mi>a</mi><mrow><mn>1</mn><mn>2</mn></mrow></msub>')

    def test_unicode_symbols(self):
        self.assertEqual(body('α ≤ β'), body(r'\alpha \le \beta'))
        self.assertEqual(body('∑_i x'), body(r'\sum_i x'))
        self.has('漢', '<mi>漢</mi>')

    def test_sum_limits(self):
        out = self.has(r'\sum_{i=1}^{n} i', '<munderover><mo largeop="true" movablelimits="true"')
        self.assertIn('∑', out)

    def test_nolimits_and_limits(self):
        self.has(r'\sum\nolimits_i', '<msub>', 'movablelimits="false"')
        self.has(r'\int\limits_0^1', '<munderover>')
        self.has(r'\int_0^1', '<msubsup>')
        self.has(r'\iint_D \prod_k', '∬', '∏', '<munder>')

    def test_lim_and_max(self):
        self.has(r'\lim_{x\to 0} f', '<munder><mo movablelimits="true"', '>lim</mo>')
        self.has(r'\limsup_n', 'lim\u2009sup')
        self.has(r'\operatorname*{argmax}_x f', '<munder>', 'argmax')

    def test_function_spacing(self):
        out = self.has(r'2\sin x', '<mi mathvariant="normal">sin</mi>')
        self.assertEqual(out.count('<mspace width="0.1667em">'), 2)
        self.assertNotIn('mspace', body(r'\sin(x)'))
        self.assertNotIn('mspace', body(r'\log\left(x\right)'))

    def test_unary_and_binary_minus(self):
        self.has('-x', '<mo form="prefix" lspace="0" rspace="0">−</mo>')
        self.has('a=-1', '<mo form="prefix"')
        self.has('(-1)', '<mo form="prefix"')
        self.assertNotIn('form="prefix"', body('a-b'))
        self.assertNotIn('form="prefix"', body('|x|-1'))
        self.assertIn('form="prefix"', body('|-x|'))

    def test_parentheses_do_not_stretch(self):
        self.has('(a)', '<mo stretchy="false">(</mo>')

    def test_left_right(self):
        self.has(r'\left( \frac ab \right]', 'stretchy="true"', '>(</mo>', '>]</mo>')
        out = body(r'\left. x \right|')
        self.assertEqual(out.count('<mo'), 1)
        self.has(r'\left\{ x \middle| x>0 \right\}', '>{</mo>', '>|</mo>', '>}</mo>')
        self.has(r'\left\langle v \right\rangle', '⟨', '⟩')

    def test_big(self):
        self.has(r'\bigl( x \bigr)', 'minsize="1.2em"')
        self.has(r'\Bigg|', 'minsize="3em"')

    def test_matrices(self):
        for env, pair in [('matrix', None), ('pmatrix', '()'), ('bmatrix', '[]'), ('vmatrix', '||'), ('Vmatrix', '‖‖')]:
            out = body(rf'\begin{{{env}}} a & b \\ c & d \\ \end{{{env}}}')
            self.assertEqual(out.count('<mtr>'), 2, env)
            self.assertEqual(out.count('<mtd'), 4, env)
            if pair:
                self.assertEqual(out.count(f'>{pair[0]}</mo>') + (out.count(f'>{pair[1]}</mo>') if pair[0] != pair[1] else 0), 2)

    def test_cases(self):
        out = self.has(r'\begin{cases} 1 & \text{if } x>0 \\ 0 & \text{otherwise} \end{cases}', 'tx-cases', '>{</mo>')
        self.assertNotIn('>}</mo>', out)

    def test_aligned(self):
        for env in ('aligned', 'align', 'align*', 'split'):
            out = self.has(rf'\begin{{{env}}} a &= b \\ &\le c \end{{{env}}}', 'class="tx-r"', 'class="tx-l"')
            self.assertEqual(out.count('<mo form="infix" lspace="0.2778em" rspace="0.2778em">'), 2, env)

    def test_gathered(self):
        self.has(r'\begin{gathered} a \\ b \end{gathered}', 'tx-gather', 'tx-c')

    def test_array(self):
        out = self.has(r'\begin{array}{c|r} a & b \\ \hline c & d \end{array}', 'tx-vl', 'class="tx-hl"', 'class="tx-r tx-vl"')
        self.assertEqual(out.count('<mtd'), 4)

    def test_nested_environments(self):
        self.has(r'\begin{pmatrix}\begin{matrix}1\end{matrix}&0\end{pmatrix}', 'tx-matrix')

    def test_text(self):
        self.assertEqual(body(r'\text{if } '), '<mtext>if\u00a0</mtext>')
        self.has(r'\text{for $n>1$ only}', '<mtext>for\u00a0</mtext>', '<mi>n</mi>')
        self.has(r'\text{a \textbf{b}}', 'class="tx-b"')

    def test_alphabets(self):
        self.has(r'\mathbb{R}', '<mi>ℝ</mi>')
        self.has(r'\mathbb{F1}', '𝔽', '𝟙')
        self.has(r'\mathbf{x}', '𝐱')
        self.has(r'\mathcal{L F}', 'ℒ', 'ℱ')
        self.has(r'\mathfrak{g H}', '𝔤', 'ℌ')
        self.has(r'\boldsymbol{\beta}', '𝜷')
        self.has(r'\mathsf a \mathtt b', '𝖺', '𝚋')

    def test_mathrm_joins(self):
        self.assertEqual(body(r'\mathrm{kg}'), '<mi mathvariant="normal">kg</mi>')
        self.has(r'\mathrm{d}x', '<mi mathvariant="normal">d</mi>')

    def test_greek_case(self):
        self.has(r'\Gamma', '<mi mathvariant="normal">Γ</mi>')
        self.assertEqual(body(r'\gamma'), '<mi>γ</mi>')

    def test_accents(self):
        for cmd in ('hat', 'bar', 'vec', 'dot', 'ddot', 'tilde', 'widehat', 'overrightarrow'):
            self.has(rf'\{cmd}{{x}}', '<mover accent="true"><mi>x</mi>')
        self.has(r'\underline{x}', 'tx-underline')
        self.has(r'\overline{AB}', 'tx-overline')
        self.has(r'\overbrace{a+b}^{n}', '⏞', '<mover><mover')
        self.has(r'\underbrace{a+b}_{n}', '⏟', '<munder><munder')

    def test_over_under_set(self):
        self.has(r'\overset{?}{=}', '<mover><mo>=</mo><mo')
        self.has(r'\underset{x}{y}', '<munder>')
        self.has(r'\stackrel{d}{\to}', '<mover>')
        self.has(r'\xrightarrow[b]{a}', '<munderover><mo stretchy="true"')

    def test_not(self):
        self.has(r'\not=', '≠')
        self.has(r'\not\in', '∉')
        self.has(r'\not\leadsto', '⇝\u0338')

    def test_spacing_and_misc(self):
        self.has(r'a\,b\quad c\!d', '0.1667em', 'width="1em"', '-0.1667em')
        self.has(r'\hspace{2em}', 'width="2em"')
        self.has(r'a \pmod{n}', 'mod')
        self.has(r'\phantom{x}', '<mphantom>')
        self.has(r'\boxed{x}', 'tx-boxed')
        self.has(r'\cancel{x}', 'tx-cancel')
        self.has(r'\color{red}{x}', 'color:var(--bad)')
        self.has(r'\textcolor{#aa0000}{x}', 'color:#aa0000')
        self.has(r'{\color{blue} x+y} z', '<mstyle style="color:var(--term)">')
        self.has(r'\class{hl wide}{x}', 'class="hl wide"')
        self.has(r'x, \dots, y', '…')
        self.has(r'x + \dots + y', '⋯')
        self.has(r'50\%', '<mi mathvariant="normal">%</mi>')

    def test_comments(self):
        self.assertEqual(body('a %\n% note\n+ b'), body('a+b'))

    def test_meta(self):
        r = convert(r'x \label{eq:one} \tag{A}', True)
        self.assertEqual((r.label, r.tag, r.nonumber), ('eq:one', 'A', False))
        self.assertTrue(convert(r'x\notag', True).nonumber)

    def test_display_attribute_and_annotation(self):
        out = to_mathml('a<b', True)
        self.assertIn('display="block"', out)
        self.assertIn('<annotation encoding="application/x-tex">a&lt;b</annotation>', out)
        self.assertNotIn('{{', to_mathml('x^{{n}}'))

    def test_escaping(self):
        out = to_mathml(r'\text{<script>&"}')
        self.assertNotIn('<script', out)


class Macros(unittest.TestCase):
    def test_argument(self):
        m = {r'\E': r'\mathbb{E}\left[#1\right]'}
        self.assertEqual(body(r'\E{X}', macros=m), body(r'\mathbb{E}\left[X\right]'))

    def test_two_arguments_and_nesting(self):
        m = {r'\ip': r'\langle #1, #2 \rangle', r'\R': r'\mathbb{R}', r'\nn': r'\ip{#1}{#1}'}
        self.assertEqual(body(r'\nn{\R}', macros=m), body(r'\langle \mathbb{R},\mathbb{R}\rangle'))

    def test_override(self):
        self.assertIn('𝝑', body(r'\boldsymbol\x', macros={r'\x': r'\vartheta'}))

    def test_recursion_and_growth(self):
        for m in ({r'\a': r'\a'}, {r'\a': r'\a\a'}):
            with self.assertRaises(TexError):
                convert(r'\a', macros=m)
        with self.assertRaises(TexError):
            convert(r'\a{\a{\a{\a{\a{\a{y}}}}}}', macros={r'\a': '#1' * 9})

    def test_bad_definitions(self):
        for m in ({'E': 'x'}, {r'\a b': 'x'}, {r'\begin': 'x'}, {r'\x': 3}):
            with self.assertRaises(TexError):
                convert('x', macros=m)

    def test_missing_argument(self):
        with self.assertRaisesRegex(TexError, 'argument'):
            convert(r'\E', macros={r'\E': '#1'})


class Errors(unittest.TestCase):
    CASES = {
        r'\frac{1}': 'argument', r'\frac{1}{2': 'unclosed', 'x}': 'unmatched', r'\foo': r'unknown command \\foo',
        '': 'empty', 'x^': 'nothing after', 'x^2^3': 'double superscript', 'x_1_2': 'double subscript',
        r'\left( x': 'without a matching', r'x \right)': r'without a matching \\left',
        r'\left x \right)': 'delimiter', r'\begin{matrix} a': 'never closed', r'\begin{foo}x\end{foo}': 'unknown environment',
        r'\begin{pmatrix}a\end{bmatrix}': 'closed by', r'\end{matrix}': 'without a matching', 'a & b': '&',
        r'a \\ b': 'aligned', r'\begin{array}{cq}a\end{array}': 'column spec', r'\begin{array}{c}a&b\end{array}': 'more cells',
        r'\color{url(x)}{y}': 'not a colour', r'\class{a"b}{y}': 'class name', r'\text{x': 'unclosed',
        r'\text{\alpha}': 'not allowed', 'a $ b': 'dollar', '#1': 'macro', 'x \x00': 'U\\+0000',
        r'\sqrt': 'argument', r'x\limits_1': 'only works', r'1 \over 2': 'frac', 'x %y': 'percent', 'x\\': 'backslash',
        r'\label{a b}': 'id', r'\kern{3}': 'unknown|length', r'\not{ab}': 'symbol',
    }

    def test_messages(self):
        for tex, want in self.CASES.items():
            with self.subTest(tex=tex), self.assertRaisesRegex(TexError, want):
                convert(tex)

    def test_deep_and_long_input(self):
        for tex in ('{' * 5000, r'\frac' * 5000, r'\left(' * 3000, r'\sqrt' * 3000, r'\not' * 3000,
                    r'\begin{matrix}' * 500, 'x' * 30000, r'\text{' * 3000, 'x' * 9000):
            with self.assertRaises(TexError):
                convert(tex)

    def test_fuzz(self):
        atoms = ['\\', ' ', '{', '}', '^', '_', '&', '#', '%', '$', "'", 'a', '1', '.', '-', '(', ')', '[', ']', '|',
                 '<', '>', '"', 'é', '¹', '\x00', '\ud800', '\\\\'] + [
            '\\' + c for c in ('frac left right middle begin{matrix} end{matrix} sqrt text not sum limits hline mathbb '
                               'color operatorname big class label tag begin{array} xrightarrow kern substack overset E').split()]
        rng = random.Random(7)
        for n in range(5000):
            tex = ''.join(rng.choice(atoms) for _ in range(rng.randint(0, 16)))
            try:
                out = to_mathml(tex, bool(n & 1), macros={r'\E': '[#1]'})
            except TexError:
                continue
            ET.fromstring(out.encode('utf-8'))


class FakeCtx:
    def __init__(self, root, pages):
        self.site_dir, self.content_dir = root, root / 'content'
        self.pages, self.warnings = pages, []
        self.config = {'theme': {'fonts': {'css': []}}}

    def warn(self, m):
        self.warnings.append(m)

    def ready_pages(self):
        return self.pages

    def page_vals(self, page):
        return {'num': page.get('num', ''), 'badge': page.get('num', '')}

    @staticmethod
    def esc(s):
        import html
        return html.escape(str(s), quote=True)

    @staticmethod
    def fmt(t, **v):
        for k, x in v.items():
            t = t.replace('{' + k + '}', str(x))
        return t


def run(docs, meta=None, **options):
    """Run finalize + check over {file: html}."""
    import json
    declared = json.loads((HERE.parent / 'package.json').read_text())['options']
    opts = {k: v['default'] for k, v in declared.items()}
    opts.update(options)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / 'content').mkdir()
        pages = []
        for rel, html in docs.items():
            (root / 'content' / rel).write_text(html, encoding='utf-8')
            pages.append({'file': rel, 'source': rel, 'num': len(pages) + 1, 'meta': meta or {}})
        ctx = FakeCtx(root, pages)
        build.configure(ctx, opts)
        out = dict(docs)
        build.finalize(ctx, opts, out)
        return out, build.check(ctx, opts, out), ctx


class Pages(unittest.TestCase):
    def one(self, html, **kw):
        out, problems, _ = run({'a.html': html}, **kw)
        return out['a.html'], problems

    def test_inline_and_display(self):
        out, problems = self.one('<p><span class="tex">x</span></p><div class="tex wide">y</div>')
        self.assertEqual(problems, [])
        self.assertIn('<span class="tx tx-inline"><math', out)
        self.assertIn('<div class="tx tx-display wide"><div class="tx-scroll"><math', out)
        self.assertIn('display="block"', out)

    def test_entities(self):
        out, _ = self.one('<span class="tex">a &lt; b \\text{ &amp; }</span>')
        self.assertIn('<mo>&lt;</mo>', out)

    def test_protected(self):
        src = ('<pre><span class="tex">x</span> $x$</pre><code><span class="tex">x</span></code>'
               '<script>var a = \'<span class="tex">x</span> $x$\';</script><div data-a="<span class=tex> $x$">a</div>'
               '<style>.tex{}</style><textarea>$x$</textarea><div class="no-tex">$x$</div>')
        out, problems = self.one(src, dollarDelimiters=True)
        self.assertEqual(out, src)

    def test_template(self):
        out, _ = self.one('<template class="q-explain">Since <span class="tex">x^2</span>.</template>')
        self.assertIn('<msup>', out)

    def test_idempotent(self):
        import json
        src = ('<div class="tex" id="e" data-number="auto">x</div><a class="eqref" href="#e"></a>'
               '<p>\\$3 and $y$</p><span class="tex">\\bad</span>')
        first, _, _ = run({'a.html': src}, dollarDelimiters=True)
        second, _, _ = run(first, dollarDelimiters=True)
        self.assertEqual(json.dumps(first), json.dumps(second))

    def test_delimiters_off_by_default(self):
        src = '<p>$x$ \\(y\\) \\[z\\]</p>'
        self.assertEqual(self.one(src)[0], src)

    def test_delimiters(self):
        out, problems = self.one('<p>costs $5 and $10, \\$x, $a_1$, $$b$$, \\(c\\), \\[d\\]</p><p class="no-tex">$n$</p>',
                                 dollarDelimiters=True, bracketDelimiters=True)
        self.assertEqual(problems, [])
        self.assertEqual(out.count('<math'), 4)
        self.assertIn('costs $5 and $10, &#36;x', out)
        self.assertIn('<p class="no-tex">$n$</p>', out)

    def test_numbers_and_refs(self):
        out, problems = self.one(
            '<a class="eqref" href="#b"></a><div class="tex" id="a" data-number="auto">1</div>'
            '<div class="tex" id="b" data-number="auto">2</div><div class="tex" id="c" data-number="★">3</div>'
            '<div class="tex">4 \\label{d}\\tag{T}</div><a class="eqref" href="#c">Equation {n}</a>'
            '<a class="eqref" href="#d">see this</a>')
        self.assertEqual(problems, [])
        self.assertIn('<a class="eqref" href="#b">(2)</a>', out)
        self.assertIn('>Equation ★</a>', out)
        self.assertIn('>see this</a>', out)
        self.assertIn('</span>(T)</span>', out)

    def test_number_all(self):
        out, _ = self.one('<div class="tex">1</div><div class="tex" data-number="none">2</div><div class="tex">3</div>'
                          '<template><div class="tex">4</div></template>', numbering='all', autoNumber='{num}.{count}')
        self.assertEqual(out.count('class="tx-num"'), 2)
        self.assertIn('(1.2)', out)

    def test_cross_page_ref(self):
        out, problems, _ = run({'a.html': '<div class="tex" id="e" data-number="7">x</div>',
                                'b.html': '<a class="eqref" href="a.html#e"></a><a class="eqref" href="#e"></a>'})
        self.assertEqual(problems, [])
        self.assertEqual(out['b.html'], '<a class="eqref" href="a.html#e">(7)</a>' * 2)

    def test_errors_have_file_and_line(self):
        out, problems, ctx = run({'a.html': '<p>ok</p>\n<div class="tex">\\nope{x}</div>\n<a class="eqref" href="#zz"></a>'})
        self.assertEqual(len(problems), 2)
        self.assertRegex(problems[0], r'^content/a\.html: line 2: equations: unknown command \\nope .*in "')
        self.assertIn('line 3', problems[1])
        self.assertEqual(len(ctx.warnings), 2)
        self.assertIn('tx-error', out['a.html'])
        self.assertIn('<code>\\nope{x}</code>', out['a.html'])
        self.assertIn('(?)', out['a.html'])

    def test_html_inside_formula(self):
        _, problems = self.one('<span class="tex">a<br>b</span>')
        self.assertIn('HTML element', problems[0])

    def test_unclosed_element(self):
        _, problems = self.one('<span class="tex">a')
        self.assertIn('never closed', problems[0])

    def test_page_macros(self):
        out, problems, _ = run({'a.html': '<span class="tex">\\V{x}</span>'}, meta={'texMacros': {'\\V': '\\mathbf{#1}'}})
        self.assertEqual(problems, [])
        self.assertIn('𝐱', out['a.html'])

    def test_titles_and_names(self):
        out, _ = self.one('<section class="note" id="s"><h2><span class="n">01</span> Area <span class="tex">\\pi r^2</span></h2></section>'
                          '<button><span class="tex">\\frac12</span></button>')
        self.assertIn('data-toc-title="Area πr²"', out)
        self.assertIn('<button aria-label="1/2">', out)


class MathsFont(unittest.TestCase):
    def fonts(self, css):
        ctx = FakeCtx(Path('.'), [])
        ctx.config['theme']['fonts']['css'] = css
        declared = json.loads((HERE.parent / 'package.json').read_text())['options']
        build.configure(ctx, {k: v['default'] for k, v in declared.items()})
        return ctx.config['theme']['fonts']['css']

    def test_only_added_beside_other_web_fonts(self):
        self.assertEqual(self.fonts([]), [])
        self.assertEqual(self.fonts(['fonts/own.css']), ['fonts/own.css'])
        self.assertEqual(len(self.fonts(['https://fonts.example.com/a.css'])), 2)


if __name__ == '__main__':
    unittest.main()


class Sweep(unittest.TestCase):
    def test_more_commands(self):
        for tex in [r'a \lt b \gt c', r'x \nleq y \ncong z', r'A \Cup B \intercal', r'\dddot{x} \utilde{y} \llbracket a \rrbracket',
                    r'\cancelto{0}{x} \colorbox{red}{a} \smash{y} \mathrlap{z} \strut \xmapsto{f} \injlim_n',
                    r'\begin{dcases} a & b \end{dcases}', r'\begin{multline} a \\ b \end{multline}',
                    r'\begin{eqnarray} a &=& b \end{eqnarray}', r'\begin{alignedat}{2} a &= b \end{alignedat}',
                    r'\begin{pmatrix*}[r] -1 \end{pmatrix*}', r'\sum_{\begin{subarray}{c} i \end{subarray}} x']:
            with self.subTest(tex=tex):
                texmath.convert(tex, True)
        self.assertIn('<mo>&lt;</mo>', texmath.convert(r'a \lt b').body)

    def test_plain_reading_keeps_accents(self):
        for tex, want in [(r'\hat\theta', 'θ\u0302'), (r'\bar{X}_n', 'X\u0304_n'), (r'\vec v', 'v\u20d7'),
                          (r'\overline{AB}', 'A\u0305B\u0305'), (r't_{n-1}', 't_(n − 1)')]:
            with self.subTest(tex=tex):
                math = build._with_alt(texmath.to_mathml(tex))
                self.assertIn(f'alttext="{want}"', math)
