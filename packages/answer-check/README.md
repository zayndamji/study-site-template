# answer-check

## What it does
Question types beside the core multiple-choice quiz, several to a card:

| `data-type` | The reader | Graded |
|---|---|---|
| `numeric` | types a number, with a unit where one is set | yes |
| `text` | types a word or short phrase | yes |
| `multi` | ticks all the options that apply | yes, with a partial count |
| `order` | moves items into order with up and down buttons | yes, with a partial count |
| `match` | picks a match for each item from a list | yes, with a partial count |
| `written` | writes freely, then compares with a model answer and rates themselves | never |

Each graded question has Check, Show answer and Reset, optional hints, a limit on tries and an
explanation shown once it is settled (right, out of tries, or answer shown). Everything is saved in
the reader's browser, per widget `data-id` and question key.

**The accepted answers are in the page source.** This is self-checking practice, not assessment:
anyone can read the answers in the page, so do not use it for anything that is marked.

Without JavaScript the questions and their lists stay readable; hints, answers and explanations do not show.

## Enable
```json
"packages": { "answer-check": {} }
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `attempts` | `3` | Checks before the answer is shown; `0` = unlimited |
| `relTolerance` | `0` | Relative tolerance of numeric questions that set none (`0.01` = 1%) |
| `decimal` | `"point"` | What readers type: `"point"` (`1.5`, `1,500`) or `"comma"` (`1,5`, `1.500`) |
| `thousands` | `true` | Accept thousands separators |
| `unitRequired` | `true` | A question with a unit needs it typed |
| `siPrefixes` | `false` | Accept and convert SI prefixes (`4.7 kΩ` = `4700 Ω`) |
| `caseSensitive` | `false` | Text: letter case matters |
| `collapseSpaces` | `true` | Text: runs of white space count as one space |
| `ignorePunctuation` | `false` | Text: leave punctuation out (hyphens and minus signs too) |
| `ignoreAccents` | `false` | Text: leave accents out |
| `rows` | `6` | Height of a written answer box |
| `quizEvents` | `true` | Emit core `quiz:answer` when a graded question is settled |

Every reader-facing string is an option too: field labels (`answerLabel`, `writtenLabel`,
`questionName`, `multiLegend`, `orderName`), buttons (`checkLabel`, `revealLabel`, `resetLabel`,
`resetConfirmLabel`, `hintLabel`, `moreHintLabel`, `modelShowLabel`, `modelHideLabel`, `copyLabel`,
`downloadLabel`, `moveUp`, `moveDown`, `upSymbol`, `downSymbol`, `choose`), verdicts and messages
(`right`, `wrong`, `unitMissing`, `unitWrong`, `signSlip`, `powerSlip`, `rounded`, `badNumberPoint`,
`badNumberComma`, `noUnitExpected`, `empty`, `emptyMulti`, `emptyMatch`, `partialMulti`,
`partialOrder`, `partialMatch`, `outOfTries`, `revealed`, `moved`, `copied`, `copyFailed`,
`nothingToCopy`) and other text (`score`, `triesLeft`, `attemptsMade`, `hintPrefix`, `answerHeading`,
`alsoAccepted`, `correctMark`, `incorrectMark`, `matchArrow`, `wordCount`, `wordGoal`, `goalReached`,
`modelHeading`, `ratingLabel`, `ratings`). `study.py info answer-check` lists each with its default.

## Markup
A widget is `div.widget.ac[data-id]`; each `.ac-q` in it is one question. `data-id` is required and
unique across the site (core quiz and output-quiz ids included). Give each question a `data-q` key so
that adding or reordering questions does not move readers' saved answers; without it the position is used.
Everything inside `.ac-q` other than the lists and templates below is the prompt.

```html
<div class="widget ac" data-id="site-unique-id">
  <div class="lbl">Check yourself · Title</div>

  <div class="ac-q" data-type="numeric" data-q="r" data-answer="4700" data-unit="Ω|ohm|ohms"
       data-si="true" data-rel-tol="1%">
    <p>What is the total resistance?</p>
    <template class="ac-hint"><p>Series resistances add.</p></template>   <!-- any number of hints -->
    <template class="ac-explain"><p>Shown once settled.</p></template>
  </div>

  <div class="ac-q" data-type="text" data-q="word" data-answer="colour|color">
    <p>Which word?</p>
  </div>

  <div class="ac-q" data-type="multi" data-q="pick" data-answer="a|c">
    <p>Which of these?</p>
    <ul class="ac-opts"><li data-v="a">One</li><li data-v="b">Two</li><li data-v="c">Three</li></ul>
  </div>

  <div class="ac-q" data-type="order" data-q="steps" data-answer="first|second|third">
    <p>Put these in order.</p>
    <ol class="ac-items"><li data-v="second">…</li><li data-v="third">…</li><li data-v="first">…</li></ol>
  </div>

  <div class="ac-q" data-type="match" data-q="pairs">
    <p>Match each item.</p>
    <ul class="ac-pairs"><li data-answer="x">Left one</li><li data-answer="y">Left two</li></ul>
    <ul class="ac-choices"><li data-v="y">Right Y</li><li data-v="x">Right X</li><li data-v="z">Extra</li></ul>
  </div>

  <div class="ac-q" data-type="written" data-q="essay" data-words="80">
    <p>Explain in your own words.</p>
    <template class="ac-model"><p>A model answer, or a rubric.</p></template>
  </div>
</div>
```

Any question takes `data-attempts`. Lists are shown in the order written, so list the items of an
ordering question shuffled. Matching choices appear in a drop-down as plain text; they may outnumber
the items or be used more than once.

### Numeric
- `data-answer`, `data-tol`, `data-rel-tol` are always written with a decimal point. The answer may be
  a fraction (`1/3`), scientific notation, or carry its own unit (`4.7 kΩ`).
- `data-tol` is an absolute tolerance in the first unit; `data-rel-tol` is relative (`0.01` or `1%`).
  A value inside either is accepted. With neither, the value must be equal (floating-point noise aside).
- `data-unit` lists the unit and its aliases, split by `|`; the first is the one shown. Symbols keep
  their case (`mW` is not `MW`); words of three letters or more do not. Powers may be typed `m^2` or `m²`.
- `data-si="true"` accepts SI prefixes. Write the unit **without** a prefix (`g`, not `kg`); a prefix
  on a power converts with the power (`cm²` of `m^2`).
- `data-unit-required`, `data-decimal`, `data-thousands` override the options.
- Readers may type `3/4`, `1 1/2`, `25%`, `1.2e-3`, `1.2×10^-3`, `10⁻³`, a unicode minus. Without a unit,
  `25%` means 0.25; with `data-unit="%"` it is the unit.
- A wrong answer is told apart when the unit is missing or different, the sign is flipped, the value is
  off by a power of ten, or it only matches when rounded. Text that cannot be read as a number is
  reported and uses no try.

### Whole numbers in a base
`data-radix="2"`, `"8"`, `"10"`, `"16"` or `"any"` makes a numeric question an exact whole-number one
(any size; no units or tolerances). Bare digits are read in that base, the base's own `0b`, `0o` or `0x`
prefix is allowed, another base's prefix is pointed out without using a try (in base 16, `0b…` is just
hex digits). With `"any"`, bare digits are decimal and all three prefixes work. Digits may be grouped with
`_`, `'` or spaces; leading zeros are fine. `data-width="8"` also requires that many digits.
```html
<div class="ac-q" data-type="numeric" data-q="mask" data-radix="2" data-width="8" data-answer="0b0000_1111">
  <p>Write the low-nibble mask as eight bits.</p>
</div>
```

With `data-si="true"`, `1.005kΩ`, `1.005 kΩ` and `1.005k Ω` all read the same: a prefix written on the
number may be followed by the unit after a space.

### Ordering with repeated items
Items with the same text (or the same `data-same="x"`) are interchangeable, so a sequence such as
A, B, A can be asked. Give them distinct `data-v` values, or share one (`data-answer="a|b|a"`). Items
that show a picture are told apart unless they carry `data-same`.

### Text
`data-answer` lists accepted answers split by `|`; answers containing `|` or many variants go one per
line in `<script type="text/plain" class="ac-accept">`. `data-case-sensitive`, `data-collapse-spaces`,
`data-ignore-punctuation`, `data-ignore-accents` override the options. Curly and straight quotes match.

### Written
The text is saved as typed. Copy and Download give the reader their own text only. Reset asks for a
second press. The self-rating appears with the model answer and is only for the reader. `data-words`
sets a goal (words are counted between spaces, so the count does not suit languages written without them).

## Formulas
With the `equations` package, formulas may appear in prompts, options, items and choices. Where only text
fits (drop-down entries, button names) a formula is shown by its one-line reading, such as `t_(n − 1)`.

## JavaScript API
`Study.answerCheck` (the functions above `mount` need no DOM):
- `parseNumber(text, {decimal, thousands})` → `{value, percent, step, sig, rest}` or `null`;
- `checkNumeric(text, {answer, units, si, unitRequired, tol, relTol, decimal, thousands})` →
  `{code, ok, value, k}`, `code` one of `right`, `unit-missing`, `unit-wrong`, `sign`, `power`,
  `rounded`, `wrong`, `unreadable`, `extra`, `bad-spec`;
- `parseInteger(text, radix)` → `{value: BigInt, digits}` or `{error}`; `checkInteger(text, {answer, radix, width})`
  → `{code, ok}` (`right`, `wrong`, `width`, `base`, `unreadable`, `bad-spec`); `orderKeys(items, answer)`;
- `parseTolerance(text)`, `normUnit(unit)`, `unitFactor(unit, units, si)`;
- `normalizeText(text, cfg)`, `checkText(text, accepted, cfg)` → `{ok, match}`;
- `checkMulti(chosen, answer)`, `checkOrder(order, answer)`, `checkMatch(chosen, answer)`;
- `countWords(text)`;
- `mount(element)` (also done by `Study.enhance`), `key(id)` (the store key, `ac:<id>`).

Events: core `quiz:answer` with `{id, index, correct, source: 'answer-check'}`, once per settled graded
question (`id` is the widget's `data-id`, `index` the question's position).

Saved state: store key `ac:<id>` → `{ <question key>: {v, checked, tries, status, hints, shown, rating} }`.
