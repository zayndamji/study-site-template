# signals — signal, system and timing plots

## What it does
Draws engineering and science plots from a short JSON spec, with SI prefixes on axes and readouts
(µs, ms, kHz, mV). Six kinds:

- **wave** — one or more signals against time, continuous or as discrete stems, with sliders for named
  parameters and an optional sum;
- **spectrum** — a signal and its magnitude (and phase) spectrum by discrete Fourier transform with a
  choice of window, or a given line spectrum; a sampling mode shows aliasing;
- **response** — frequency response (Bode gain in dB and unwrapped phase), pole-zero map, step and
  impulse response of a transfer function, in continuous or discrete time;
- **timing** — digital timing diagrams: clocks, bit lanes, buses, markers and labelled arrows;
- **convolve** — flip, slide and multiply, for short sequences or continuous signals;
- **function** — curves against any variable (a load resistance, a concentration, a price), each axis with
  its own name and unit, the horizontal one linear or logarithmic.

Every plot has a cursor: hover or touch the plot, or use the slider under it (which also serves the
keyboard). In a spectrum the cursor draws the sinusoid of the chosen frequency over the signal; in a
response it also marks that frequency on the pole-zero map. Plots are redrawn at the column's width.
Series differ by line pattern and marker shape as well as colour.

## Enable
```json
"packages": { "signals": {} }
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `yDefaultLabel`, `noValue` | `"Value"`, `"no value"` | Value axis of a function plot with no `y.label`; readout where there is no value. |
| `height` | `220` | Height in CSS pixels of a wave plot (a spec's "height" overrides it). |
| `paneHeight` | `200` | Height in CSS pixels of each plot in the spectrum, response and convolution widgets. |
| `fftLength` | `256` | Number of samples a spectrum takes when the spec has no "n". |
| `freqUnit` | `"Hz"` | Frequency axis of a response plot: "Hz" or "rad/s" (a spec's "freqUnit" overrides it). |
| `minColumn` | `28` | Narrowest column of a timing diagram in pixels; wider diagrams scroll sideways. |
| `locale` | `""` | Locale for number formatting (e.g. "en"); empty = the reader's browser locale. |
| `secondUnit` | `"s"` | Unit of time; SI prefixes are added (ms, µs). |
| `hzUnit` | `"Hz"` | Unit of frequency; SI prefixes are added (kHz). |
| `radUnit` | `"rad/s"` | Unit of angular frequency. |
| `dbUnit` | `"dB"` | Unit of decibel values. |
| `degUnit` | `"°"` | Unit of phase angles. |
| `listJoin` | `", "` | Separator between the items of a list in readouts. |
| `timeLabel` | `"Time"` | Name of the time axis. |
| `indexLabel` | `"Sample n"` | Name of the axis of a discrete signal with no sampling rate. |
| `freqLabel` | `"Frequency"` | Name of the frequency axis. |
| `angFreqLabel` | `"Angular frequency"` | Name of the frequency axis when it is in radians per second. |
| `ampLabel` | `"Amplitude"` | Name of the value axis of a wave plot (a spec's "yLabel" overrides it). |
| `signalName` | `"Signal {n}"` | Name of a signal without a "label" when a plot has several. |
| `sumLabel` | `"Sum"` | Name of the summed signal. |
| `axisTitle` | `"{name} ({unit})"` | An axis title with a unit. |
| `paneLabel` | `"{title}. {x} from {lo} to {hi}."` | Accessible name of a plot. |
| `cursorLabel` | `"Cursor: {name}"` | Label of the slider that moves a readout cursor; {name} is the axis. |
| `cursorName` | `"position"` | {name} in the cursor label of a timing diagram. |
| `readAt` | `"{name} {x}: {values}"` | Readout of a wave, time response or timing diagram at the cursor. |
| `playLabel` | `"Play"` | Button that steps a convolution through its shifts (hidden when the reader prefers reduced motion). |
| `pauseLabel` | `"Pause"` | The same button while it runs. |
| `errorText` | `"This plot could not be drawn. Its description has a mistake."` | Shown in place of a plot whose spec cannot be drawn (details go to the console). |
| `timePane` | `"Time signal"` | Title of a spectrum's time plot. |
| `spectrumPane` | `"Magnitude spectrum"` | Title of the magnitude plot of a spectrum. |
| `phasePane` | `"Phase spectrum"` | Title of the phase plot of a spectrum. |
| `windowLabel` | `"Window"` | Label of the window selector. |
| `windowNames` | `{"rect": "Rectangular", "hann": "Hann", "hamming": "Hamming", "blackman": "Blackman"}` | Names of the window functions. |
| `fsLabel` | `"Sampling rate"` | Label of the sampling-rate slider. |
| `originalLabel` | `"Signal"` | Legend: the signal itself. |
| `apparentLabel` | `"Apparent signal through the samples"` | Legend: the lower-frequency signal that fits the same samples. |
| `samplesLabel` | `"Samples at {fs}"` | Legend: the sample points. |
| `trueLabel` | `"True components"` | Legend: the frequencies actually in the signal. |
| `nyquistLabel` | `"Half the sampling rate"` | Legend: the Nyquist frequency line. |
| `componentLabel` | `"Component at the cursor"` | Legend: the sinusoid of the frequency under the cursor. |
| `aliasText` | `"Aliasing: {f} appears as {fa} when sampled at {fs}."` | Summary for each component above half the sampling rate. |
| `aliasNone` | `"No aliasing: every component is at or below half the sampling rate ({nyq})."` | Summary when nothing aliases. |
| `readSpectrum` | `"{f}: magnitude {a}, phase {p}"` | Readout of a spectrum at the cursor. |
| `noPhase` | `"not defined (no component)"` | Phase readout where there is no component. |
| `magPane` | `"Gain"` | Title of the Bode magnitude plot. |
| `phaseRespPane` | `"Phase"` | Title of the Bode phase plot. |
| `pzPane` | `"Poles (×) and zeros (○)"` | Title of the pole-zero plot. |
| `stepPane` | `"Step response"` | Title of the step response plot. |
| `impulsePane` | `"Impulse response"` | Title of the impulse response plot. |
| `reLabel` | `"Real"` | Real axis of the pole-zero plot. |
| `imLabel` | `"Imaginary"` | Imaginary axis of the pole-zero plot. |
| `multiplicity` | `"×{n}"` | Label of a repeated pole or zero. |
| `complexText` | `"{re} {sign} {im}j"` | A complex pole or zero in the list under the pole-zero plot. |
| `rootsText` | `"Poles: {poles}. Zeros: {zeros}."` | List under the pole-zero plot. |
| `noneText` | `"none"` | An empty list of poles or zeros. |
| `stableS` | `"Stable: all poles are in the left half-plane."` | Summary of a stable continuous-time system. |
| `stableZ` | `"Stable: all poles are inside the unit circle."` | Summary of a stable discrete-time system. |
| `marginalText` | `"Marginally stable: a simple pole lies on the stability boundary."` | Summary of a marginally stable system. |
| `unstableS` | `"Unstable: a pole is in the right half-plane or repeated on the imaginary axis."` | Summary of an unstable continuous-time system. |
| `unstableZ` | `"Unstable: a pole is outside the unit circle or repeated on it."` | Summary of an unstable discrete-time system. |
| `bandwidthText` | `"3 dB below the peak gain at {f}."` | Frequencies where the gain is 3 dB under its largest plotted value. |
| `readResponse` | `"{f}: gain {db} (×{gain}), phase {phase}"` | Readout of a frequency response at the cursor. |
| `improperText` | `"No time response: the numerator has a higher degree than the denominator."` | Shown when step or impulse responses cannot be computed. |
| `directText` | `"The response also has an impulse of weight {w} at time 0."` | Shown for an impulse response with a direct term. |
| `columnLabel` | `"Column"` | Name of the timing cursor when the spec has no "period". |
| `columnText` | `"{n}"` | A time on a timing diagram without a "period". |
| `timingLabel` | `"Timing diagram of {lanes} over {n} columns."` | Accessible name of a timing diagram. |
| `arrowText` | `"{label}: from {from} at {a} to {to} at {b}"` | Each timing arrow, listed under the diagram. |
| `unknownBit` | `"unknown"` | Spoken value of an x in a timing diagram. |
| `highZ` | `"high impedance"` | Spoken value of a z in a timing diagram. |
| `xName` | `"x"` | Default name of the first signal of a convolution. |
| `hName` | `"h"` | Default name of the second signal of a convolution. |
| `yName` | `"y"` | Default name of the convolution result. |
| `shiftLabel` | `"shift {n}"` | {name} in the cursor label of a convolution. |
| `overlayTitle` | `"{x} and {h}"` | Title of the slide plot of a convolution. |
| `productTitle` | `"Product {x}·{h}"` | Title of the product plot. |
| `outputTitle` | `"Result {y}"` | Title of the result plot. |
| `readSum` | `"{y}[{n}] = sum of {terms} = {v}"` | Readout of a discrete convolution. |
| `readIntegral` | `"{y}({t}) = area under the product = {v}"` | Readout of a continuous convolution. |

Colours: `--sig-1` … `--sig-4` (accent, red, green, amber from the core tokens); override in site CSS.

## Markup
```html
<div class="widget sig">
  <div class="lbl">Try it · A tone</div>
  <script type="application/json">
  { "kind": "wave", "yUnit": "V",
    "params": [ { "name": "f", "label": "Frequency", "value": 440, "min": 100, "max": 2000, "step": 10, "unit": "Hz" } ],
    "signal": { "type": "sine", "freq": "f", "amp": 0.5 } }
  </script>
</div>
```
`study.py check` reports invalid JSON, unknown keys and kinds, expression errors and malformed values.
Time is in seconds and frequency in hertz unless a key says otherwise.

### Common keys
| Key | Meaning |
|---|---|
| `kind` | `"wave"`, `"spectrum"`, `"response"`, `"timing"`, `"convolve"` or `"function"` |
| `params` | sliders: `{ "name", "value", "min", "max", "label", "step", "unit", "log" }` |
| `height` | plot height in pixels |
| `at` | where the cursor starts |

Wherever a number is expected (except on timing diagrams), a string holding an **expression** over the
parameters works too: `"freq": "2*f0"`.

### Signals
`{ "type", "label", "amp", "offset", "delay", … }`

| `type` | Extra keys |
|---|---|
| `sine` (default), `cosine`, `square`, `triangle`, `saw` | `freq` or `period`, `phase` (degrees), `duty` (square) |
| `pulse` | `width`, optional `period` to repeat |
| `step` | — |
| `impulse` | drawn as an arrow (a single sample in discrete time); `amp` is its weight |
| `exp` | `tau`; zero before `delay` unless `"causal": false` |
| `sum` | `terms`: a list of signals |
| `samples` | `points` (`[[t, y], …]`) or `values` with `start` and `step`; `interp`: `"linear"`, `"step"`, `"none"` |
| `expr` (or just give `fn`) | `fn`: an expression in `t` |

**Expressions** have numbers (`1.5e-3`), `+ - * / ^` (or `**`), brackets, `pi`, `tau`, `e`, the parameters,
and `sin cos tan atan exp ln log10 sqrt abs sign floor min max mod step rect tri sinc`. In a signal, `t`
is the time after `delay` and `n` the sample index. There is no implied multiplication (write `2*t`).
They are read by the package's own parser; nothing is evaluated as JavaScript.

### `wave`
`signal` or `signals`; `mode` (`"continuous"` or `"discrete"`); `fs` (samples per second for discrete
mode; without it the axis is the sample index); `t` (`[from, to]`, default three periods of the first
signal); `y`; `sum` (also draw the total); `yUnit`, `tUnit`, `xLabel`, `yLabel`.

### `spectrum`
Either `signal`/`signals` (added together) with `fs` and `n` (samples transformed, up to 4096; powers of
two are fastest), or `lines`: `[{ "f", "amp", "phase" }]`, each a cosine. Also `window` (`rect`, `hann`,
`hamming`, `blackman`), `windows` (`true` or a list: let the reader choose), `magnitude` (`"linear"` or
`"db"`, with `dbFloor`, default −80), `phase` (`true` adds the phase plot; degrees relative to a cosine),
`f` and `t` (ranges), `y`, `yUnit`. Magnitudes are one-sided amplitudes: a sinusoid of amplitude A on a
bin reads A under every window.

`"sampling": true` (sine and cosine signals only) marks the samples and the true frequencies, draws the
lower-frequency signal through the same samples when a component is above half of `fs`, and, with
`fsRange` (`[low, high]`) and `fsStep`, adds a sampling-rate slider.

### `response`
One of:
- `num`, `den` — coefficients in descending powers of s (or z);
- `b`, `a` — with `"domain": "z"`, coefficients of 1, z⁻¹, z⁻², …;
- `poles`, `zeros` — numbers or `[re, im]` pairs (complex ones in conjugate pairs);

with an optional `gain`. Coefficients and roots of s are in rad/s. `domain` is `"s"` (default) or `"z"`
(with `fs`). `plots` lists any of `magnitude`, `phase`, `pz`, `step`, `impulse` (default: the first two).
`f` (frequency range), `freqUnit`, `xScale` (`"log"` or `"linear"`), `db` (gain axis range), `marks`
(frequencies to mark), `t` (`[0, end]` of the time responses), `yUnit`. Orders up to 12.

The phase is continuous (not wrapped to ±180°) and starts on the branch set by the low-frequency
behaviour, so three poles end at −270°. A root on the frequency axis gives a true 180° jump, drawn as a gap.

### `timing`
`lanes`, each with a `name` and one of:
- `clock: true` with `period` (in columns, default 1), `duty`, `low` (start low), `at`;
- `bits`: one character per column — `0`, `1`, `x` (unknown), `z` (not driven), `.` (same as before);
  spaces are ignored; `width` (columns per character), `at` (first column);
- `bus`: `[{ "from", "to", "label" }]`, with `gap` (`"z"` or `"x"`) between values.

Also `cycles` (number of columns), `period` (seconds per column, labels the axis in time units), `tUnit`,
`minColumn`, `markers` (`[{ "at", "label" }]`) and `arrows`
(`[{ "from": ["lane", column], "to": ["lane", column], "label" }]`, also listed as text).
A wide diagram scrolls sideways while the lane names stay put.

### `convolve`
`mode` `"discrete"` (default): `x` and `h` are lists or `{ "values", "start" }` (up to 40 values).
`"continuous"`: `x` and `h` are signals, zero outside their `support` (`[from, to]`, default `t`), and
`t` is required. `names` (`{ "x", "h", "y" }`), `tUnit`, `yUnit`. Play steps through the shifts.

### `function`
```json
{ "kind": "function",
  "x": { "var": "R", "label": "Load resistance", "unit": "Ω", "range": [10, 100000], "log": true },
  "y": { "label": "Load power", "unit": "W" },
  "params": [ { "name": "Rs", "value": 1000, "min": 100, "max": 10000, "step": 100, "unit": "Ω" } ],
  "curves": [ { "fn": "64 * R / (Rs + R)^2", "label": "Power" } ],
  "marks": [ { "at": "Rs", "label": "matched" } ] }
```
`x.range` is required; `x.var` names the variable in expressions (default `x`, and not a parameter's name).
`"fn": "…"` is short for a single curve. `y.range` fixes the value axis (default: fits the curves, with
zero in view). `marks[]` draws labelled vertical lines; the cursor starts at `at`, else at the first mark.
`x.log` needs a range above zero. The value axis is linear. Units get SI prefixes; leave `unit` out for
plain numbers.

## JavaScript API
`Study.signals`:

| Function | Result |
|---|---|
| `mount(host, spec?)` | draw a widget (done for every `.widget.sig` by `Study.enhance`) → `{ redraw, params }` |
| `formatSI(value, unit, digits?, locale?)` | `"12.3 µs"` |
| `compile(expression, names)` | `f(scope)`; throws on bad syntax |
| `signal(def, { params, fs }?)` | `{ f(t), impulses }` |
| `fft(re, im?)`, `spectrum(samples, fs, window)` | `{ re, im }`; `{ f, amp, phase }` |
| `alias(f, fs)` | the apparent frequency (signed) |
| `tf(spec, params?)` | `{ num, den, poles, zeros, stability, at(rad/s) → { mag, db, phase } }` |
| `timeResponse(sys, "step" or "impulse", T, count)` | `{ t, y, direct }` |
| `roots(coefficients)` | `[[re, im], …]` |
| `convolve(x, h)`, `convolveAt(x, h, t, lo, hi)` | sum; integral |
| `functionCurves(spec, params, count?)` | `{ name, lo, hi, log, xs, curves: [{ label, f, y }] }` of a function spec |
