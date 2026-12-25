# memory-diagram — memory pictures, trees, arrays and a code tracer

## What it does
Draws, from a small JSON **scene**:
- **memory**: stack frames (a name and its variables) and heap objects (arrays with indices, or records
  with named fields such as a node's value and next pointer), with an **arrow** from a pointer to the heap
  object, cell or **stack variable** it points at. Pointers can be null, objects can be freed and frames can
  have returned (a pointer into either is drawn as dangling), and any frame, variable, object or cell can be
  lit up. Cells can have **proportional widths** with labelled braces under them, and **blocks** draw an
  allocator's headers, payloads and footers;
- **trees**: binary trees (left and right kept apart even when a child is missing) or trees of any arity,
  laid out automatically, with optional edge labels, arrows and side notes (e.g. return values of calls);
- **arrays**: a row of cells with optional indices.

A **tracer** (`md-trace`) steps through a list of scenes, optionally beside a code listing whose current
line is marked, with a note and printed output per step. Each step only states what changed: a scene
part it leaves out is kept from the step before.

Useful for anything about how data sits in memory or how calls unfold: pointers and references,
linked structures, recursion, trees, sorting by hand.

## Enable
```json
"packages": { "memory-diagram": { "nullLabel": "nullptr" } }
```
It requires `code-blocks` (added automatically), which highlights the tracer's code.

## Options
| Option | Default | Meaning |
|---|---|---|
| `classPrefix` | `"md-"` | Prefix of host classes (`md-figure`, `md-trace`) and generated classes (`md-frame`, `md-cell`, `md-arrow`, …) |
| `diagramLabel` | `"Diagram"` | Accessible name of a picture without a `title` |
| `stackLabel`, `heapLabel` | `"Stack"`, `"Heap"` | Region headings |
| `nullLabel` | `"null"` | Text in a null pointer cell |
| `resetLabel`, `backLabel`, `nextLabel` | `"Reset"`, `"Back"`, `"Next"` | Tracer buttons |
| `stepLabel` | `"Step {k} of {n}"` | Tracer status |
| `outputLabel` | `"Output"` | Heading of a step's output |
| `headerText`, `payloadText`, `footerText`, `freeText` | `"header"`, `"payload"`, `"footer"`, `"free"` | Text of a block's cells when the block gives none |
| `blockLabel`, `unnamedBlockLabel` | `"{label}: {size} B"`, `"{size} B"` | Brace under a block |

## Markup
```html
<div class="md-figure"><script type="application/json">{ scene }</script></div>
<div class="widget md-trace"><div class="lbl">Try it · …</div>
  <script type="application/json">{ "code": "…", "lang": "cpp", "steps": [ {scene + line, note, out}, … ] }</script></div>
```

**Scene** (any mix of the parts; they are drawn top to bottom: memory, tree, array, grid):

| Key | Meaning |
|---|---|
| `stack` | frames, drawn top to bottom in the order listed: `{name, vars: [var], on, dim, done}` (`done` = dashed, a frame that has returned) |
| var | `{name, value, ptr, on, dim, junk, id}` or a stack array `{name, cells: [cell], index: true, id}`; `id` is optional, for pointers to it |
| `heap` | objects: `{id, cells: [cell] \| fields: [{name, value \| ptr}] \| blocks: [block], braces, unit, index, label, row, x, gap, on, dim, freed}`; objects with the same `row` (default 0) sit side by side, left to right; `x` places one at an offset in its row |
| cell | `"7"` or `{value, ptr, on, dim, junk}`; `"ptr": "id"` points at an object, `"id#2"` at its cell 2, `"id.next"` at its field `next`; `"ptr": null` is a null pointer (`nullLabel`, unless `value` is given); `junk` = an uninitialised value, drawn muted |
| `"ptr"` to the stack | a variable's `id` (`"x"`, `"x#2"` for a cell of an array) or `"frame.var"` (`"main.arr#2"`; a frame's `id` works too, and the last frame listed wins when names repeat, as in recursion). A heap object of the same name comes first. A pointer into a frame marked `done` is drawn as dangling |
| `size`, `tone` (cell keys) | `size` draws cells in proportion to it (all sized cells of a scene share one scale, at least `unit` pixels per size unit); `tone`: `head` (shaded) or `free` (dotted, italic) |
| `braces` | `[{from, to, label}]` on a heap object: a labelled brace under cells `from`…`to` (from 0); overlapping ones stack |
| block | `{size, label, header, footer, free, value, headerText, footerText, text, on, dim}`: header and footer widths come out of `size`; `value` is written in both (e.g. `"48\|1"`), `text` in the payload. With `label` `a`, `"h.a"` points at the payload of block `a` of object `h`, `"h.a.header"` at its header. A wide picture scrolls on narrow screens |
| `layout` | `"columns"` (default: heap to the right of the stack) or `"rows"` (heap below) |
| layout `"memory"` | one memory column: frames stacked at the top (a frame's name and its first variable share a row), free space with growth arrows, the heap band with its objects, then `base` bands; keys `base` (e.g. `["Text"]`), `gap` (free space, default 70; 0 = none), `grow` (`false` hides the arrows), `regionLabels` (`true` writes the stack and heap labels beside the column), `addresses` (`{top, bottom}` labels beside it, e.g. `"0"`) |
| `regionLabels` | other layouts: `false` hides the "Stack" / "Heap" headings |
| `tree` | `{v, l, r}` (binary) or `{v, c: [children]}`; each node may have `on`, `dim`, `mark` (`ok` / `bad` / `path`), `key` (written as `data-key` on the node, for scripts), `e` (label on the edge from its parent), `note` (text to its right) |
| `arrows`, `spacing`, `levelGap` | tree edges with arrowheads; extra horizontal space between nodes (default 14); vertical distance between levels (default 64) |
| `array` | `[cell]` or `{cells, index: true \| first index, label}` |
| `grid` | rows of cells `[[cell, …], …]` or `{cells, index: true, label}`; a cell may have `kind`: `wall`, `path`, `goal`, `bad` (and `on`, `dim`) |
| `title`, `note`, `scale` | accessible title; a line under a figure (HTML; source chips work); display scale (default 1) |

**Tracer**: `code` (plain text, `\n` between lines), `lang` (a code-blocks language), `codeTitle`, and
`steps`, each a scene plus `line` (a line number or a list of them to mark), `note` (HTML) and `out`
(the output printed so far; kept from the step before when left out). Scene parts at the top level are
the first step's defaults.

`study.py check` reports invalid JSON, heap objects without an `id`, pointers to unknown objects or stack
variables, block sizes and braces that do not fit, and scenes with nothing to draw.

```json
{ "stack": [ {"name": "main", "vars": [ {"name": "x", "value": "3"} ]},
             {"name": "set", "vars": [ {"name": "p", "ptr": "main.x"} ]} ],
  "heap": [ {"id": "h", "blocks": [ {"label": "a", "size": 48, "header": 8, "footer": 8, "value": "48|1"},
                                    {"label": "b", "size": 96, "header": 8, "footer": 8, "value": "96|0", "free": true} ]} ] }
```

## JavaScript API
`Study.memory`: `draw(scene)` → an `<svg>` (wrap it in `<div class="diagram-wrap">`), `mount(host)` for
hosts added later (or `Study.enhance(el)`), `layoutTree(root)` → `{nodes, edges, binary}` with each
node's `slot` (column) and `depth`, `resolveTarget(scene, ptr)` → `{heap}`, `{frame, v, cell, dangling}` or
`null`, `expandBlocks(blocks, labels)` → `{cells, braces}`, `prefix`.
