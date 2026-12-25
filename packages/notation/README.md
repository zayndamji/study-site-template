# notation — colour-coded notation and truth tables

## What it does
- **Colour tags.** Many subjects write several kinds of symbol side by side and teach better when
  each kind keeps one colour everywhere: parts of speech, units versus quantities, keywords versus
  names. List the kinds once; each becomes a class (`<span class="noun">…</span>`) with a light and
  a dark colour. Print always uses the light colours.
- **Truth and value tables.** `table.t.tt` centres the cells in the maths font, can separate the
  inputs from the results with a rule, highlights the result column, colours true/false cells and
  marks rows to look at.

- **Karnaugh maps.** A small JSON spec (2 to 4 variables; minterms and don't cares, or the function
  column of a truth table) becomes a Gray-coded map with its groups drawn, including groups that wrap
  round the edges, a list naming each group's product term and the sum of products. Drawn when the site is
  built, so readers need no script.

## Enable
```json
"packages": {
  "notation": {
    "tags": {
      "noun": { "light": "#1f45c4", "dark": "#93acff" },
      "verb": { "light": "#c0322a", "dark": "#f2897e" },
      "adj":  "warn-ink",
      "kw":   { "light": "#7b2f9e", "dark": "#d39cf2", "weight": 700, "font": "mono" }
    }
  }
}
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `tags` | `{}` | `{"class": {"light": …, "dark": …, "var": …, "weight": …, "font": …, "style": …}}` or `{"class": colour}`; a colour is a CSS colour or a core token (`term`, `bad`, `ok`, `warn-ink`, `muted`, …); `font` is `body`, `display`, `math` or `mono`; `style` is `normal` or `italic` |

Each tag's colour is also a CSS variable (`--nt-<class>`, or the name given in `"var"`), so a
diagram or a package can reuse it: `fill: var(--nt-noun)`. Use `"var"` to choose the variable
names yourself.

## Markup
```html
<p><span class="adj">Quiet</span> <span class="noun">rivers</span> <span class="verb">run</span> deep.</p>

<div class="tablewrap"><table class="t tt">
  <thead><tr><th>switch A</th><th>switch B</th><th class="sep final">lamp</th></tr></thead>
  <tbody>
    <tr><td class="T">on</td><td class="T">on</td><td class="sep final T">on</td></tr>
    <tr class="hot"><td class="T">on</td><td class="F">off</td><td class="sep final F">off</td></tr>
  </tbody>
</table></div>
```
| Class | On | Meaning |
|---|---|---|
| `tt` | `table.t` | a truth / value table |
| `sep` | `th`, `td` | a rule before this column |
| `final` | `th`, `td` | the result column (highlighted) |
| `T` / `F` | `td` | a true / false cell (`F` is muted; in the result column `T` is green, `F` red) |
| `diff` | `tr` | a row where two columns disagree |
| `hot` | `tr` | a row to look at |

Every `kmap…` option is a reader-facing string of the Karnaugh maps (`study.py info notation`).

### Karnaugh maps
```html
<div class="kmap"><script type="application/json">
  { "name": "F", "variables": ["A", "B", "C", "D"], "minterms": [0, 2, 8, 10, 5], "dontCares": [7] }
</script></div>
```
| Key | Meaning |
|---|---|
| `variables` | 2 to 4 names, most significant first. The first half (rounded down) numbers the rows, the rest the columns |
| `minterms`, `dontCares` | minterm numbers of the 1s and of the don't cares |
| `values` | instead: the function column in minterm order, `"0110x0…"` (or a list) |
| `name` | name of the function (default `F`) |
| `groups` | left out: a smallest set of largest groups is worked out. `[{"cells": [0, 2], "label": "…"}]` draws your own (each a rectangle of 1, 2, 4, 8 or 16 cells, wrapping allowed, no 0s); `[]` draws none |
| `expression` | `false` hides the sum of products. It is also left out when your groups do not cover every 1 |

Groups differ by line pattern and number as well as colour. A wrong spec is reported by the build and
`study.py check`. Maps are drawn at build time: markup that a page script adds later is not drawn.

## JavaScript API
None.
