# Probability distributions

## What it does

An explorer for one probability distribution, described by a JSON spec:

- **Discrete:** Bernoulli, binomial, geometric and negative binomial (both counting conventions),
  Poisson, hypergeometric, discrete uniform, a custom table.
- **Continuous:** uniform, normal, exponential, gamma, beta, chi-square, Student t, F, lognormal.

The reader changes parameters with sliders or number fields, asks P(X ≤ a), P(X < a), P(X ≥ a),
P(X > a), P(a ≤ X ≤ b) or for a quantile, sees the region shaded, reads any point with a cursor, and
can overlay a second distribution or an approximation (with optional continuity correction), draw
seeded random samples (or means of k draws) as a histogram, and compare with observed data.

## Enable

```json
"packages": { "distributions": {} }
```

## Options

| Option | Default | Meaning |
|---|---|---|
| `height` | `280` | Height of each chart in CSS pixels (a spec's "height" overrides it). The width follows the page column. |
| `view` | `"density"` | First view: "density" (pmf or pdf), "cdf" or "both" (a spec's "view" overrides it). |
| `digits` | `4` | Significant figures in readouts. |
| `locale` | `""` | Locale for number formatting (e.g. "en"); empty = the reader's browser locale. |
| `variable` | `"X"` | Name of the random variable (a spec's "variable" overrides it). |
| `rateForm` | `"rate"` | Default parameterisation of exponential and gamma when a spec gives neither: "rate" or "scale". |
| `spreadForm` | `"sd"` | Default parameterisation of the normal when a spec gives neither: "sd" or "variance". |
| `geometricConvention` | `"trials"` | What a geometric variable counts: "trials" up to the first success (1, 2, …) or "failures" before it (0, 1, …). |
| `negativeBinomialConvention` | `"failures"` | What a negative binomial variable counts: "failures" before the r-th success (0, 1, …) or "trials" up to it (r, r+1, …). |
| `sampling` | `true` | Offer the sampling panel (a spec's "sampling": false hides it). |
| `sampleSize` | `200` | Default number of draws per press. |
| `seed` | `1` | Default random seed; the same seed gives the same draws. |
| `maxSamples` | `100000` | Most sample values kept in the histogram. |
| `maxMeanOf` | `1000` | Largest number of draws averaged into one mean. |
| `maxDraws` | `2000000` | Most random draws one press may make (draws × averaged). |
| `names` | `{}` | Display names of distributions, by key, e.g. {"t": "t distribution"}. |
| `paramNames` | `{}` | Display names (symbols) of parameters, by key, e.g. {"rate": "β", "mean": "m"}. A spec's "paramLabels" wins. |
| `presetsLabel` | `"Examples"` | Accessible name of the preset buttons. |
| `sliderLabel` | `"{param} slider"` | Accessible name of a parameter slider. |
| `queryLabel` | `"Question"` | Label of the query menu. |
| `query_le` | `"P({x} ≤ a)"` | Menu entry: at most a. |
| `query_lt` | `"P({x} < a)"` | Menu entry: below a. |
| `query_ge` | `"P({x} ≥ a)"` | Menu entry: at least a. |
| `query_gt` | `"P({x} > a)"` | Menu entry: above a. |
| `query_between` | `"P(a ≤ {x} ≤ b)"` | Menu entry: between a and b. |
| `query_quantile` | `"Quantile: find x from p"` | Menu entry: inverse question. |
| `query_none` | `"No shading"` | Menu entry: show no probability. |
| `aLabel` | `"a"` | Label of the first bound. |
| `bLabel` | `"b"` | Label of the second bound. |
| `pLabel` | `"p (0 to 1)"` | Label of the quantile probability. |
| `prob_le` | `"P({x} ≤ {a}) ="` | Result label: at most a. |
| `prob_lt` | `"P({x} < {a}) ="` | Result label: below a. |
| `prob_ge` | `"P({x} ≥ {a}) ="` | Result label: at least a. |
| `prob_gt` | `"P({x} > {a}) ="` | Result label: above a. |
| `prob_between` | `"P({a} ≤ {x} ≤ {b}) ="` | Result label: between a and b. |
| `quantileResult` | `"Smallest q with P({x} ≤ q) ≥ {p}:"` | Result label of the quantile mode. |
| `quantileCheck` | `"P({x} ≤ {a}) = {p}"` | Line under a discrete quantile. |
| `compareQuantile` | `"{name} quantile: {v}"` | Comparison line in quantile mode. |
| `compareResult` | `"{name}: {v} (differs by {diff})"` | Comparison line under a probability. |
| `compareCorrected` | `"{name}, with continuity correction: {v} (differs by {diff})"` | Comparison line when the continuity correction is applied. |
| `continuityLabel` | `"Continuity correction for the comparison (move each end by ½)"` | Checkbox shown when a discrete distribution is compared with a continuous one. |
| `sampleShare` | `"Share of the samples in this region: {v}"` | Line under a probability once samples exist. |
| `viewLabel` | `"Chart"` | Accessible name of the view buttons. |
| `viewPmf` | `"PMF"` | Button: probability mass function. |
| `viewPdf` | `"PDF"` | Button: probability density function. |
| `viewCdf` | `"CDF"` | Button: cumulative distribution function. |
| `viewBoth` | `"Both"` | Button: both charts. |
| `pmfAxis` | `"probability"` | Axis title of the mass chart. |
| `pdfAxis` | `"density"` | Axis title of the density chart. |
| `cdfAxis` | `"cumulative probability"` | Axis title of the cumulative chart. |
| `densityChartLabel` | `"Chart of {name}, {x} from {min} to {max}, mean {mean}, standard deviation {sd}."` | Accessible name of the mass or density chart. |
| `cdfChartLabel` | `"Cumulative distribution of {name}, {x} from {min} to {max}."` | Accessible name of the cumulative chart. |
| `meanMark` | `"mean {v}"` | Text at the mean marker ({x} is the variable). |
| `meanName` | `"mean of {x}"` | Name of the sample mean. |
| `legendLabel` | `"Legend"` | Accessible name of the legend. |
| `legendRegion` | `"asked region"` | Legend entry for the shaded region. |
| `legendSamples` | `"samples"` | Legend entry for sampled values. |
| `legendMeans` | `"means of {k} draws"` | Legend entry for sampled means. |
| `legendNormalLimit` | `"normal approximation of the mean"` | Legend entry for the curve in mean mode. |
| `cursorLabel` | `"Read off at {x}"` | Label of the cursor slider. |
| `cursorDiscrete` | `"At {v}: P({X} = {v}) = {d}, P({X} ≤ {v}) = {cdf}, P({X} ≥ {v}) = {sf}"` | Readout under the cursor, discrete. |
| `cursorContinuous` | `"At {v}: density {d}, P({X} ≤ {v}) = {cdf}, P({X} ≥ {v}) = {sf}"` | Readout under the cursor, continuous. |
| `cursorBare` | `"At {v}"` | Readout when there is no theoretical curve. |
| `meanLabel` | `"Mean"` | Statistics label. |
| `varianceLabel` | `"Variance"` | Statistics label. |
| `sdLabel` | `"Standard deviation"` | Statistics label. |
| `supportLabel` | `"Possible values"` | Statistics label. |
| `undefinedValue` | `"undefined"` | Shown where a mean or variance does not exist. |
| `conventionTrials` | `"counts trials, including the successful ones"` | Note after a geometric or negative binomial that counts trials. |
| `conventionFailures` | `"counts failures before success"` | Note after a geometric or negative binomial that counts failures. |
| `dataLabel` | `"observed data"` | Name of the observed data (a spec's data.label wins). |
| `dataStatsLabel` | `"{label}"` | Statistics label of the observed data. |
| `statsValue` | `"n = {n}, mean {mean}, sd {sd}"` | Statistics of the observed data. |
| `samplingLabel` | `"Draw random samples"` | Heading that opens the sampling panel. |
| `sampleSizeLabel` | `"Draws"` | Label: how many values to draw. |
| `meanOfLabel` | `"Average k draws (1 = none)"` | Label: size of each averaged group. |
| `seedLabel` | `"Seed"` | Label of the random seed. |
| `drawLabel` | `"Draw"` | Button that draws samples (pressing again adds more). |
| `clearLabel` | `"Clear samples"` | Button. |
| `sampleSummary` | `"{n} samples: mean {mean} (theory {theoryMean}), sd {sd} (theory {theorySd})"` | Summary after sampling. |
| `meansSummary` | `"{n} means of {k} draws: average {mean} (theory {theoryMean}), sd {sd} (theory {theorySd})"` | Summary after sampling means. |
| `errorName` | `"Unknown distribution \"{name}\". Use one of: {names}."` | Error message. |
| `errorParams` | `"Parameters must be an object."` | Error message. |
| `errorUnknownParam` | `"Unknown parameter \"{param}\"."` | Error message. |
| `errorBoth` | `"Give \"{a}\" or \"{b}\", not both."` | Error message. |
| `errorNumber` | `"{param} must be a number."` | Error message. |
| `errorInteger` | `"{param} must be a whole number."` | Error message. |
| `errorAbove` | `"{param} must be greater than {min}."` | Error message. |
| `errorAtLeast` | `"{param} must be at least {min}."` | Error message. |
| `errorAtMost` | `"{param} must be at most {max}."` | Error message. |
| `errorRange` | `"{param} must be from {min} to {max}."` | Error message. |
| `errorOrder` | `"{a} must be less than {b}."` | Error message. |
| `errorNotAbove` | `"{a} must not be greater than {b}."` | Error message. |
| `errorQuery` | `"Unknown question \"{type}\". Use one of: {types}."` | Error message. |
| `errorProbability` | `"p must be from 0 to 1."` | Error message. |
| `errorDraws` | `"Too many draws at once: keep draws × averaged at or below {max}."` | Error message. |
| `errorTableValues` | `"A table needs a non-empty list of numbers in \"values\"."` | Error message. |
| `errorTableDistinct` | `"A table's \"values\" must be distinct."` | Error message. |
| `errorTableProbs` | `"A table needs one non-negative number per value in \"probs\" or \"weights\"."` | Error message. |
| `errorTableSum` | `"A table's \"probs\" must add up to 1 (they add up to {sum})."` | Error message. |

## Markup

```html
<div class="widget dist-explorer">
  <div class="lbl">Try it · Calls in an hour</div>
  <script type="application/json">
  { "dist": { "name": "poisson", "params": { "lambda": 4 } },
    "query": { "type": "ge", "a": 7 } }
  </script>
</div>
```

The script must be a direct child of `.dist-explorer`. `study.py check` reports invalid JSON, unknown
keys or names, parameters out of range and malformed queries, presets, comparisons and data.

| Spec key | Value |
|---|---|
| `dist` | required: `name`, `params`; optional `label`, `paramLabels` (field names), `sliders` (`{key: {min, max, step}}`), `convention` (`"trials"` / `"failures"`), `form` |
| `xLabel`, `variable`, `story` | axis and context words, name of the random variable, a sentence of context |
| `view` | `"density"`, `"cdf"`, `"both"` |
| `query` | `{type, a, b, p}`; `type` is `le lt ge gt between quantile none` |
| `compare` | `{name, params, label}`, or `{match: "normal" \| "poisson"}` which follows the main distribution's mean (and sd); `continuity: false` starts with the correction off |
| `x` | `[min, max]` to fix the axis (otherwise it follows the parameters) |
| `sampling` | `{n, meanOf, seed}` starting values, or `false` |
| `data` | `{values: [...], label}` observed values |
| `presets` | `[{label, params, query, note}]`; `params` overrides some of the current ones |
| `height` | chart height in pixels |

| `name` | `params` (default) |
|---|---|
| `bernoulli` | `p` (0.5) |
| `binomial` | `n` (10), `p` (0.5) |
| `geometric` | `p` (0.25) |
| `negative-binomial` | `r` (3), `p` (0.5); `r` may be fractional when counting failures |
| `poisson` | `lambda` (4) |
| `hypergeometric` | `N` population, `K` successes in it, `n` drawn (50, 20, 10) |
| `discrete-uniform` | `a`, `b` whole numbers (1, 6) |
| `table` | `values` with `probs` (sum 1) or `weights` |
| `uniform` | `a`, `b` (0, 1) |
| `normal` | `mean` (0) and `sd` or `variance` (1) |
| `exponential` | `rate` or `scale` (1) |
| `gamma` | `shape` (2) and `rate` or `scale` (1) |
| `beta` | `alpha`, `beta` (2, 2) |
| `chi-square`, `t` | `df` (3, 5) |
| `f` | `df1`, `df2` (4, 10) |
| `lognormal` | `meanlog`, `sdlog` of the logarithm (0, 1) |

The parameter given in the spec (`rate` or `scale`, `sd` or `variance`) decides which one the reader sees.
## Loading a state from the page

`Study.send`, `worked-examples` load buttons and preset rows can set parameters and the question together:

```html
<button class="btn" data-target="calls" data-load='{"lambda": 6, "query": {"type": "between", "a": 3, "b": 8}}'>Load</button>
<button class="btn" data-target="calls" data-load-lambda="6" data-load-query-type="ge" data-load-query-a="9">Load</button>
```

Keys are parameter names (or `params: {…}`), and `query: {type, a, b, p}` or the flat `queryType`,
`queryA`, `queryB`, `queryP` (the `name`s of the controls). What a value does not mention stays as it is.
The whole state is applied at once, so the order of keys does not matter; an impossible one is reported in
the widget and changes nothing further. A nested `query` needs the `load` event (keep the sending
package's `eventName` at its default). Fields typed by hand are likewise read together: a uniform `a`
above the old `b` is accepted once `b` follows.

Labels in a spec are plain text: write symbols in Unicode (`λ`, `X̄`, `σ²`), as TeX is not typeset there.

## JavaScript API

`Study.dist`; everything but `mount` works without a DOM.

| Call | Result |
|---|---|
| `make(name, params, {convention, form})` | a distribution: `pmf` or `pdf` (also `density`), `cdf(x)` = P(X ≤ x), `sf(x)` = P(X > x), `cdfLeft`, `sfLeft` (strict / inclusive other side), `quantile(p)`, `mean`, `variance`, `sd`, `support`. Throws on bad parameters |
| `validate(name, params, extra)` | list of problems, `[]` if fine |
| `prob(d, {type, a, b}, continuity)` | the probability asked for |
| `rng(seed)` | seeded uniform generator on (0, 1) |
| `sample(d, n, seed)`, `sampleMeans(d, n, k, seed)` | arrays of draws or means; `seed` is a number or a generator |
| `histogram(values, lo, width, bins)` | `{counts, outside, bars: [{x0, x1, count, density}]}` |
| `format(v, digits)` | number as shown in readouts |
| `special` | `lgamma erf erfc gammaPQ betaPQ normalPQ normalQuantile` |
| `readLoad(value, names)` | the `{params, query}` a loaded value asks for, or `null` |
| `mount(element, spec?)` | builds the widget; returns `{state, dist, redraw}` |

A mean or variance that does not exist is `NaN`; an infinite one is `Infinity`.

### Accuracy and limits

Binomial, Poisson and beta-type terms use saddle-point formulas and continued fractions, so tails
keep their relative precision (about 10 significant digits for moderate parameters, fewer when
parameters are in the millions). Parameters are limited to about 10 million. Sampling is for
exploration, not for cryptography or publication-grade simulation.
