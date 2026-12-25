# circuits — schematics with light simulation

## What it does
Draws circuit schematics from a short JSON description on a grid: analog parts (resistors, capacitors,
inductors, sources, batteries, switches, diodes, transistors, op-amps, transformers, lamps, meters,
terminals) and logic parts (gates, multiplexer, D flip-flop, inputs, clock, outputs). Junction dots are
added automatically and labels are placed where they do not cover symbols or wires.

With `"simulate"` the drawing becomes interactive:

- `"dc"` — modified nodal analysis of linear resistive circuits, including dependent sources and ideal
  op-amps (capacitors open, inductors shorted): node voltages, and voltage, current and power of every
  part; sliders change values and switches toggle.
- `"ac"` — the same with complex phasors at one frequency (R, L, C), with a frequency slider and average power.
- `"logic"` — press inputs, read 0/1 on every wire (digit, line weight and colour), a truth table with the
  present row marked, and a clock-step button for flip-flops.

Pointing at or focusing a row of the results highlights the part, and the other way round. Circuits with
no unique solution (a floating node, a loop of voltage sources) show a message instead of numbers.
Diodes, transistors and transformers are drawing only.

## Enable
```json
"packages": { "circuits": {} }
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `resistorStyle` | `"zigzag"` | or `"box"` (spec `resistorStyle`, part `style`) |
| `gateStyle` | `"distinctive"` | or `"rectangular"` (spec `gateStyle`) |
| `scale` | `34` | Pixels per grid unit (spec `scale`) |
| `precision`, `locale` | `3`, `""` | Number formatting |
| `minTextSize`, `scrollHint`, `fitLabel` | `9.5`, …  | Wide drawings (below) |
| `units`, `degrees`, `meterLetters`, `gateSymbols`, `dffPins`, `muxPins`, `typeNames` | see `package.json` | Symbols and names (give the whole object) |
| `truthTableMaxBits` | `6` | No truth table above this many inputs plus flip-flops |

Every sentence, label, heading and error message is an option too (`resetLabel`, `stepLabel`,
`switchOpen`, `partCaption`, `errFloating`, …); `python3 tools/study.py info circuits` lists them all.

## Markup
```html
<div class="widget circ">
  <div class="lbl">Try it · Divider</div>
  <script type="application/json">
  { "simulate": "dc",
    "components": [
      { "type": "voltage",  "id": "V",  "from": [0, 0], "to": [0, 3], "value": 9 },
      { "type": "resistor", "id": "R1", "from": [0, 0], "to": [4, 0], "value": "2k" },
      { "type": "resistor", "id": "R2", "from": [4, 0], "to": [4, 3], "value": "1k" },
      { "type": "wire", "from": [4, 3], "to": [0, 3] },
      { "type": "ground", "at": [2, 3] } ],
    "nodes": [ { "at": [4, 0], "label": "out" } ] }
  </script>
</div>
```

### Wide drawings
A drawing wider than its column first shrinks with it, down to the size at which its text would be
`minTextSize` pixels; past that it scrolls sideways, with a shaded edge, a line saying so and a
**Show whole drawing** button. `"fit": "width"` always shrinks to the column; `"fit": "scroll"` never shrinks.

### Precision
Results have `precision` significant digits (option, or the spec key for one widget; a part or a
node entry may set its own). A value written with more digits (`"1.002k"`) keeps them, up to 6.
Node voltages that differ but would read the same get more digits until they can be told apart.

### The grid
Points are `[x, y]` in grid units, **y downwards**. Things are connected when they share a point, or when
a pin or wire end lies on the middle of a wire. Wires that merely cross are not connected. Two-terminal
parts and wires may run at any angle (a bridge can be drawn as a diamond). Give two-terminal
parts a length of at least 2, and keep parts 2 or more units apart.

### Spec keys
| Key | Meaning |
|---|---|
| `components[]` | The parts (below) |
| `simulate` | `"dc"`, `"ac"` or `"logic"`; without it the drawing is static |
| `frequency`, `frequencySlider` | AC frequency in Hz; `false` hides its slider |
| `acValues` | `"peak"` (default) or `"rms"`: what source values and results mean |
| `sliders` | `true` (default: every R, L, C, lamp and source), `false`, or a list of ids |
| `nodes[]` | `{"at": [x,y], "label": "A", "side": "top"}` — names a node; with any present, the node table lists only named ones |
| `voltages[]` | `{"across": id, "label": "v", "reverse": false}` — + and − marks (+ at `from`) |
| `currents[]` | `{"on": id, "label": "i", "reverse": false}` — arrow from `from` towards `to` |
| `resistorStyle`, `gateStyle`, `scale` | Per-drawing versions of the options |
| `alt` | Accessible name of the drawing (default: a list of its parts) |
| `truthTable` | `false` hides the truth table |
| `precision` | Significant digits of this drawing's values and results (1–9) |
| `fit` | `"auto"` (default), `"width"` or `"scroll"`: see *Wide drawings* |

### Parts
Every part but `wire` and `ground` needs a unique `id`. `precision` (1–9) sets the digits of one part's
value and results; a `nodes[]` entry takes it too. `label` replaces the id in the drawing (`""` hides
it); `side` (`top`, `bottom`, `left`, `right`) asks for the label on that side.

**Two terminals**, `"from"` and `"to"`:

| `type` | Extra keys |
|---|---|
| `wire` | `via`: corner points |
| `resistor` | `value`, `style` |
| `capacitor` | `value`, `polarised` (+ at `from`) |
| `inductor`, `lamp` | `value` (lamp: its resistance) |
| `voltage` | `value` (+ at `from`), `kind` `"dc"`, `"ac"` (with `phase` in degrees) or `"dependent"` |
| `current` | `value` (flows from `from` to `to`), `kind` as above |
| `battery` | `value` (+ at `from`), `cells` 1–4 |
| `switch` | `closed` |
| `meter` | `kind` `"voltage"` (open circuit), `"current"` (short) or `"resistance"` (drawing only) |
| `diode`, `led`, `zener` | anode at `from`; drawing only |

Values are numbers or strings with SI prefixes (`470`, `"4.7k"`, `"100n"`, `"2.2M"`; `m` is milli).
`min` and `max` set a slider's range (default: a tenth to ten times a passive value, 0 to twice a source);
`hideValue` leaves the value off the drawing. A dependent source takes `"gain"` and `"control"`:
`{"current": "R1"}` (the current through a part), `{"voltage": "R1"}` (the voltage across it) or
`{"voltage": ["a", "b"]}` (between two named nodes).

**Placed parts**, `"at": [x, y]`, optionally `rotate` (0, 90, 180, 270, clockwise), `flipX`, `flipY`.
Pin positions are offsets from `at` before rotating:

| `type` | Pins |
|---|---|
| `ground`, `port` | at `at` |
| `npn`, `pnp` | base (−1,0), collector (0,−1), emitter (0,1) |
| `nmos`, `pmos` | gate (−1,0), drain (0,−1), source (0,1) |
| `opamp` | − (−2,−1), + (−2,1), out (2,0); `flipY` puts + on top |
| `transformer` | primary (−1,∓1), secondary (1,∓1); drawing only |
| `input`, `clock`, `output` | at `at`, the box drawn beside it; input `value` 0 or 1 |
| `not`, `buffer` | in (−2,0), out (2,0) |
| `and`, `or`, `nand`, `nor`, `xor`, `xnor` | `inputs` 2 (default), 3 or 4 at x = −2, y = −1,1 / −1,0,1 / −2,−1,1,2; out (2,0) |
| `mux` | `inputs` 2: d0 (−2,−1), d1 (−2,1), select (0,2). 4: d0–d3 at x = −2, y = −2,−1,1,2; s1 (−1,3), s0 (1,3). out (2,0) |
| `dff` | D (−2,−1), clock (−2,1), Q (2,−1), not-Q (2,1); `initial` 0 or 1 |

In a logic simulation every input pin needs exactly one driver. A flip-flop takes D when its clock pin
goes from 0 to 1; **Clock step** pulses every `clock` part.

`study.py check` reports invalid JSON, unknown types, keys and values, missing or repeated ids,
unconnected pins, a missing ground, parts that cannot be simulated and undriven or doubly driven logic nets.
Whether a circuit has a solution is decided in the browser.

## JavaScript API
`Study.circuits`:
- `mount(host, spec?)` → `{ model, svg, result }` (`Study.enhance(el)` also works);
- `draw(spec)` → `{ svg, width, height, model }`, the drawing as a string;
- `solve(spec, { mode, frequency, values, closed, rms })`, `solveDC(spec, o?)`, `solveAC(spec, f, o?)` →
  `{ ok, nodes: [{name, v: [re, im]}], parts: [{id, v, i, p}] }` or `{ ok: false, code, error }`;
- `logic(spec)` → a simulator with `set(id, v)`, `get(id, pin?)`, `step()`, `reset()`, `state()`, `stable`;
- `truthTable(spec, maxBits?)`, `model(spec)`, `parseValue("4.7k")`, `formatSI(0.0047, "A", digits?)`,
  `valueDigits(part, base?)` and `formatDistinct(phasors, fmt, base?, fixed?)` (strings in which different values differ).

A widget takes values from presets or page scripts:
`Study.send(element, { values: { R1: "4.7k" }, closed: { S1: true }, frequency: 50 }, { fill: false })`
(logic: `{ inputs: { a: 1 } }`), and dispatches `circuits:change` with the latest result.
