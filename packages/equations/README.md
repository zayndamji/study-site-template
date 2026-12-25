# equations: TeX maths as MathML

## What it does
Turns TeX written in content files into **MathML at build time**: stacked fractions, roots, sums and
integrals with limits, matrices, cases, aligned derivations, numbered equations with references. The
browser draws it; readers need no script and download no maths library. The TeX source travels with
each formula (`<annotation encoding="application/x-tex">`), so it can be copied.

The conversion runs after all other build steps, so it also covers sheets and pages that other packages
gather, the home page extras and quiz explanations inside `<template>`. `pre`, `code`, `script`,
`style`, `textarea`, `svg`, `select` and every attribute are left alone.

## Enable
```json
"packages": { "equations": {} }
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `macros` | `{}` | Site-wide macros: `{"\\R": "\\mathbb{R}", "\\E": "\\mathbb{E}\\left[#1\\right]"}` |
| `colors` | `{}` | Extra names for `\color`; `red green blue orange gray` follow the theme |
| `numbering` | `"marked"` | `"marked"`: number only with `data-number` or `\tag`; `"all"`: every display formula |
| `autoNumber` | `"{count}"` | Automatic number; `{count}`, `{num}`, `{badge}` |
| `numberFormat` | `"({n})"` | Number beside the equation |
| `numberLabel` | `"Equation"` | Read before the number by screen readers |
| `refText` | `"({n})"` | Text of an empty reference link |
| `refMissing` | `"(?)"` | Text of a broken reference |
| `errorLabel` | `"Formula error:"` | Shown before a formula that could not be converted |
| `bracketDelimiters` | `false` | Also convert `\(…\)` and `\[…\]` in page text |
| `dollarDelimiters` | `false` | Also convert `$…$` and `$$…$$`; write `\$` for a dollar |
| `fontCss` | STIX Two Math from Google Fonts | Stylesheet of a maths font, loaded only on sites that already load web fonts; `""` = none |
| `font` | `""` | Font list for formulas (put a font with an OpenType MATH table first) |
| `scrollLabel` | `"Equation, scrolls sideways"` | Accessible name of a formula that scrolls |

## Markup
```html
<span class="tex">\frac{1}{2}</span>                      inline
<div class="tex">\sum_{k=1}^{n} k</div>                   display, centred
<div class="tex" id="eq-energy" data-number="auto">E = mc^2</div>
<div class="tex" data-number="★">…</div>                  your own number
See <a class="eqref" href="#eq-energy"></a>.              becomes "(1)"
<a class="eqref" href="unit-02.html#eq-x">Equation {n}</a>
```

The content is **HTML**: write `&lt;` (or `\lt`) for "less than" and `&amp;` between matrix cells
(a bare `&` also works; `<` directly before a letter does not). `data-number="none"` (or `\notag`)
leaves a formula out of `"all"` numbering. `\tag{…}` and `\label{id}` work inside a display formula.
One formula has at most one number, also in `aligned`. Numbers count in page order; formulas inside
`<template>` are not numbered automatically.

A page can add macros in its front matter:

```html
<!-- page { "texMacros": { "\\v": "\\mathbf{#1}" } } -->
```

With delimiters on, `class="no-tex"` keeps a region as it is. A `$` pair is only maths when there is no
space just inside the dollars and no digit after the closing one, so "$5 and $10" stays text.

### What is understood
- Greek letters, operators, relations, arrows, set and logic symbols, `\not`, dots; Unicode symbols
  and `x²`, `a₁` typed directly.
- `\frac \dfrac \tfrac \binom \sqrt[n]{}`, `^ _ '`, `\sum \prod \int \iint \oint \bigcup …`,
  `\limits \nolimits`, `\lim \max …`, `\sin \log …`, `\operatorname{}` and `\operatorname*{}`.
- `\left \middle \right`, `\big \Big \bigg \Bigg` (also `l r m`).
- `matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix cases rcases dcases drcases aligned align
  align* split alignat alignedat flalign eqnarray gathered multline equation array darray subarray` (column spec of `l c r |`), `\hline`, `\substack`.
- `\text \textbf \textit \texttt` (with `$…$` inside), `\mathrm \mathbf \mathit \mathbb \mathcal
  \mathscr \mathfrak \mathsf \mathtt \boldsymbol`.
- `\hat \widehat \bar \vec \dot \ddot \tilde \overline \underline \overrightarrow \overbrace
  \underbrace`, `\overset \underset \stackrel`, `\xrightarrow[below]{above}`.
- Spacing (`\, \: \; \! \quad \qquad \hspace{}`), `\pmod \bmod`, `\phantom \boxed \cancel`,
  `\color{red}{…}`, `\textcolor`, `\colorbox`, `\fbox`, `\cancelto`, `\smash`, `\mathrlap \mathllap
  \mathclap`, `\xRightarrow \xmapsto` and kin, negated and extra AMS relations, `\class{name}{…}`, `\displaystyle`.

Not included: `\intertext`, `\sideset`, `\prescript`, `\DeclareMathOperator` (use `\operatorname` or a macro).

Anything else is an **error**: the build warns, `study.py check` reports the file, line and reason, and
the page shows the source in an error style. Chemistry notation `\ce{}` is not included.

## Plain-text readings
Every `<math>` carries `alttext`, a one-line reading with accents kept (`θ̂`, `X̄`, `t_(n − 1)`). The section list and
button names use it, and scripts that need a formula as text should read it rather than `textContent`, which
includes the TeX source.

TeX is typeset only in page text: strings inside widget specs (JSON) stay plain, so write their symbols in
Unicode.

## JavaScript API
`Study.tex.source(element)` returns the TeX of the formula in or around `element`.
`Study.tex.overflows(contentWidth, boxWidth)` is the test used to decide what scrolls.

There is **no converter in the browser**: TeX inside widget specs (JSON) or strings that page scripts
insert later is not converted. Put such formulas in the page (e.g. in a `<template>`) and clone them.

## Fonts and browsers
MathML Core is drawn by current Chromium, Firefox and Safari. Tall brackets, roots and large operators
look best with a font that has a MATH table (STIX Two Math, Cambria Math, Latin Modern Math). The
package loads STIX Two Math the way the default theme loads its fonts, from Google Fonts, but only on a
site that already uses web fonts: with `theme.fonts.css` empty, or `privacy` with `localFonts`, nothing
is fetched and an installed maths font is used if there is one. A site can also ship its own web font
and name it in `font`.
