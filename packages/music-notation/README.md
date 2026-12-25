# music-notation

## What it does

Draws staff notation from a short text spec (every symbol is an SVG path drawn by the package, so no
music font is needed) and adds the tools that go with it:

- **Scores**: treble, bass, alto, tenor, octave-down treble and one-line rhythm staves, with clef changes;
  key and time signatures (compound, additive, common, cut); whole to sixteenth notes, dots, chords, rests,
  ties, slurs, tuplets, accidentals (double and courtesy), ledger lines, beams, two voices, grand staff,
  repeats with first and second endings, fermata, staccato, accent, dynamics and hairpins, phrase brackets,
  chord symbols, roman numerals and figured bass in stacked columns, a second analysis row, lyrics in
  several verses, fingerings, note names, counts and highlighted notes. Long pieces break into systems to
  fit the column.
- **Playback** synthesised with Web Audio (no samples): tempo, volume, metronome, notes light up.
- **Piano keyboard** linked to a staff, with note name, frequency and wavelength.
- **Explorer** for intervals, chords, scales and modes, and a **circle of fifths**.
- **Rhythm** figures with a count under every note.
- **Exercises**: identify or hear a note, interval, chord, scale, key or rhythm; name a chord's roman
  numeral or position; identify a cadence; write a note, interval, chord, scale or key signature on the
  staff (or a note on the keyboard). Questions come from a range and a seed; answers are saved.

Music is one use. The same pieces serve acoustics (frequency, wavelength, tuning ratios) and language
work (syllable timing against a beat).

`study.py check` reads every spec (those inside `<template>` too) and reports, with the content file and
line where the spec was written: unreadable specs, bars whose note lengths do not add up, ties that lead
to a different pitch, and an ending with no repeat sign before the next one. A spec that is not written in
a content file (made by another package) is named by its built page and first characters. It also *warns*,
without failing, when a roman numeral does not fit the notes sounding under it (see below).

## Enable

```json
"packages": { "music-notation": {} }
```

## Options

All reader-facing words are options; `python3 tools/study.py info music-notation` lists each with its
default. The ones most often changed:

| Option | Default | Meaning |
|---|---|---|
| `noteNames` | `"letter"` | `"letter"`, `"german"` (H/B) or `"solfege"` (fixed do) |
| `staffSize` | `9` | height of a staff space in pixels |
| `checkRoman` | `true` | warn about roman numerals that do not fit their notes |
| `play`, `tempo`, `volume`, `metronome` | `true`, `96`, `0.7`, `false` | playback |
| `a4`, `temperament` | `440`, `"equal"` | tuning (`"just"`, `"pythagorean"`) |
| `speedOfSound` | `343` | m/s, for wavelengths |
| `keyLabels`, `readout` | `"c"`, note + frequency + wavelength | piano keyboard |
| `countWords`, `descriptionWords` | English | counting syllables; the text that names each score |

## Markup

Each widget is a `div.widget` with one of the classes below and its spec in a script placed directly
inside it.

| Class | Widget |
|---|---|
| `mn-score` | a score with playback |
| `mn-rhythm` | a rhythm with counts |
| `mn-keyboard` | piano keyboard |
| `mn-explore` | interval, chord or scale explorer |
| `mn-fifths` | circle of fifths |
| `mn-quiz` | exercise (needs a site-unique `data-id`) |

```html
<div class="widget mn-score">
  <div class="lbl">Listen · Title</div>
  <script type="application/json">
  { "key": "G", "time": "3/4", "music": "D4/q G4 A4 | B4/h. |" }
  </script>
</div>
```

A score can also be written as plain text (`type="text/plain"`): header lines `clef:`, `key:`, `time:`,
`tempo:`, `title:`, `pickup:`, `bars:`, `description:`, then lines of notes. A `clef:` line after some
notes starts another staff.

### Score keys

| Key | Meaning |
|---|---|
| `music` | one voice in the note syntax |
| `voices` | two voices on one staff (the first has stems up) |
| `staves` | list of `{ "clef", "music" \| "voices" }` for a grand staff or ensemble |
| `clef` | `treble` (default), `bass`, `alto`, `tenor`, `treble-8`, `none` (one line) |
| `key` | `"G"`, `"Bbm"` or `"F# minor"`, `"D dorian"`; `"none"` |
| `time` | `"4/4"`, `"6/8"`, `"C"`, `"cut"`, `"2+2+3/8"`; leave out for no metre |
| `tempo`, `metronome`, `play`, `controls` | playback; `controls: false` leaves only the play button |
| `a4`, `temperament`, `tonic` | tuning of this score |
| `names`, `counts` | print note names or counts under the notes |
| `noteNames` | naming system for this figure |
| `pickup` | `true` allows a short first and last bar, and the halves of a bar split at a repeat or double barline. The pickup is not numbered (the next bar is bar 1) and is counted as the end of a full bar |
| `bars` | `"free"` switches the bar-length check off |
| `perSystem`, `barNumbers`, `finalBar` | layout: most bars per line; hide numbers; close with a final barline |
| `title`, `caption`, `description` | text above and below; `description` replaces the generated accessible name |
| `checkRoman` | `false`: do not warn about this score's roman numerals (for suspensions, passing notes and the like written on purpose) |
| `rhythm`, `syllables` | shorthand for a rhythm: durations only, one syllable per note (`_` skips one) |

### Note syntax

Playback follows repeats and endings, dynamics, hairpins, accents, staccato and fermatas.

**Labels (`$"…"` and `$$"…"`).** A roman numeral is `I`–`VII` in either case (also `N`, `Ger`, `It`, `Fr`,
`Cad`), with `b` or `#` before it, `°` (or `o`), `ø`, `+`, `M`, then figures, then `/V` for an applied chord;
`G:` in front names a key. Figures alone are figured bass. `65`, `64` … stack; `6/4` or `6 4` stack too
(a slash before a digit stacks, before a numeral applies). `-`, `–` or ` to ` starts the next column, so
`6/4 to 5/3` and `8-7` read across. `#`, `b`, `n` may stand before or after a figure or alone. Anything else
(`PAC`, `N.C.`) is printed as written.

**Roman-numeral warnings.** For a label with one column of figures, where at least two different notes are
sounding and a key is known (`key`, `K:` or a `G:` prefix, which also applies to the labels after it), the
chord the label spells is compared with the notes: all must belong to it, the lowest must be its bass and,
where three or more different notes sound, its root must be there. Figured bass, motions and augmented sixths are not judged. Switch it off with
`"checkRoman": false` on the score, or with the package option.

Pitches are written **as they sound**, with a capital letter and an octave (middle C is `C4`): in G major
write `F#4`; the key signature decides whether a sign is drawn. A `treble-8` part is also written as it
sounds. Octave and duration carry over from the previous note.

| Write | For |
|---|---|
| `C4` `F#4` `Bb3` `Fx4` `Bbb3` `En4` | pitch, sharp, flat, double sharp, double flat, explicit natural |
| `F4!` `F4?` | always show the accidental; show it in parentheses |
| `x` | a note with no pitch (rhythm) |
| `/w /h /q /e /s` (or `/1 /2 /4 /8 /16`), `q.` `h..` | length and dots |
| `[C4 E4 G4]/h` | chord |
| `r/q`, `R` | rest; whole-bar rest |
| `C4~ C4` | tie |
| `C4( D4 E4)` | slur (`(C4 … E4)` also works) |
| `{3 C/e D E}`, `{3:2 …}` | tuplet |
| `;` | break a beam |
| `\|` `\|\|` `\|]` `\|:` `:\|` | barlines and repeats |
| `K:Eb` `M:2/4` | key or time change at the start of a bar |
| `C:bass` | clef change before the next note (also `treble`, `alto`, `tenor`, `treble-8`) |
| `[1` … `[2` | first and second (or `[1,2`, `[3`) endings, at the start of a bar |
| `@"C7"` | chord symbol above |
| `+"PT"` | small label above the note (passing tone, suspension …) |
| `$"V65"` `$"viio7/V"` | roman numeral below, figures stacked |
| `$"6"` `$"6/4-5/3"` `$"#6"` `$"V4-3"` | figured bass and suspensions (below) |
| `$$"G: ii"` | a second row under the first, e.g. a pivot chord in the new key |
| `_"la"` | lyric below; repeat it for further verses (`_""` skips one) |
| `_"ri-"` `_"run_"` | a syllable followed by a hyphen, or by an extender line to the end of its melisma |
| `^"3"` | fingering |
| `*` | highlight |
| `!p` `!mf` `!ff` … | dynamic: `ppp pp p mp mf f ff fff fp sfz` |
| `!<` `!>` … `!end` | crescendo or diminuendo hairpin, from this note to the note with `!end` or the next dynamic |
| `!fermata` `!staccato` `!accent` | pause, detached, accented |
| `&"Phrase 1"` … `&end` | bracket with a label over the notes from one to the other (they may nest) |

### Keyboard, explorer, circle

- `mn-keyboard`: `from`, `to` (pitches), `labels` (`none`, `c`, `all`), `staff` (false hides it),
  `clef` (`auto`), `readout` (`note`, `frequency`, `wavelength`), `temperament`, `temperaments` (true
  adds a menu), `tonic`, `a4`, `speed`, `sound`, `marked` (pitches), `noteNames`. The script is optional.
- `mn-explore`: `kind` (`interval`, `chord`, `scale`), `root`, `type`, `types` (menu entries),
  `inversion`, `clef`, `keyboard` (false hides it), `labels`, `tempo`, `a4`, `noteNames`.
- `mn-fifths`: `key`, `noteNames`.

### Exercises

```html
<div class="widget mn-quiz" data-id="unit1-intervals">
  <script type="application/json">{ "type": "interval", "mode": "hear", "types": ["M3", "P5"], "count": 8, "seed": 4 }</script>
</div>
```

| Key | Meaning |
|---|---|
| `type` | `note`, `interval`, `triad`, `scale`, `key`, `rhythm`, `roman`, `inversion`, `cadence` |
| `mode` | `see` (default) or `hear` (listen, then choose) |
| `count`, `seed` | number of questions; the same seed gives the same set |
| `clef`, `clefs`, `range` | where the notes lie, e.g. `"range": ["C4", "A5"]` |
| `accidentals`, `inversions` | allow sharps and flats; inverted chords |
| `types` | interval codes (`"m3"`, `"P5"`), chord qualities (`triad`, `inversion`), scale names, keys, roman numerals (`"ii6"`) or cadences (`authentic half plagal deceptive`) to draw from |
| `choices` | how many answers to offer |
| `answer`, `input` | `"write"` (`note`, `interval`, `triad`, `scale`, `key`, `roman`); `"input": "keys"` answers on a keyboard (note and interval only) |
| `keys` | keys for `roman` and `cadence`, e.g. `["C", "Am"]`; cadences are written in `C G F D Bb Eb A Am Em Dm Bm Gm Cm F#m` |
| `time`, `cells`, `tempo` | rhythm questions: metre and the beat patterns to combine, e.g. `["q", "e e", "r/q"]` |

Interval codes: `P` perfect, `M` major, `m` minor, `A` augmented, `d` diminished, then the number.
Chord qualities: `major minor diminished augmented major7 dominant7 minor7 half-diminished7 diminished7
minor-major7`. Scales: `major natural-minor harmonic-minor melodic-minor dorian phrygian lydian
mixolydian aeolian locrian major-pentatonic minor-pentatonic blues whole-tone chromatic`.

| Type | Shown or heard | Answered |
|---|---|---|
| `key` with `"mode": "hear"` | a C, then the scale; no signature is shown | choose the key |
| `roman` | a chord under a key signature, or (ear) I–IV–V–I and then the chord | choose the numeral |
| `inversion` | a chord, or (ear) its notes one by one and together; `augmented` and `diminished7` are refused by ear, their positions sound alike | choose the position |
| `cadence` | four chords in four parts beginning on the tonic, by sight or ear | choose the cadence |
| `triad`/`roman` written | a root, quality and position, or a numeral and key | place the notes on the staff; any octave and spacing, right note lowest |
| `scale` written | first note and scale | the notes in order, going up, octave included |
| `key` written | the key | the sharps or flats in their order |

Answers are stored per `data-id` and each emits the core `quiz:answer` event
(`{ id, index, correct, source: 'music-notation' }`).

## JavaScript API

Everything is under `Study.music`.

- `theory` (no DOM): `label`, `figureColumns`, `parsePitch`, `spell`, `midi`, `noteName`, `enharmonics`, `interval`, `transpose`,
  `scale`, `chord`, `invert`, `identifyChord`, `parseKey`, `signature`, `circle`, `roman`, `analyze`,
  `frequency`, `wavelength`, `cents`, `duration`, `timeInfo`, `countAt`, `random`.
- `parse.voice(text)`, `parse.text(source)`, `parse.score(spec)`, `parse.barProblems(spec)`,
  `parse.tieProblems(spec)`, `parse.endingProblems(spec)`, `parse.barNumbers(spec, score)`; `barOrder(score.meta)`.
- `engrave(spec, { width })` → `{ svg, width, height }`; `describe(spec)` → text.
- `timeline(spec, { tempo, countIn, held })` → schedule in seconds (`countIn`: bars of clicks first; `held`: a frequency
  that holds unpitched notes for their length); `audio.play(timeline, options)`, `audio.stop()`.
- `generate(spec, seed)` → exercise questions; `isRight(question, given, byKeyboard)`;
  `harmony.cadence(type, key, voicing)` → four chords of `[soprano, alto, tenor, bass]`.
- `mount(element)`; `staff(element, spec)` → `{ set(spec), light(id, on) }`.

## Limits

No grace notes, thirty-second notes, cross-staff beams, tenuto or other articulations, pedal or tempo
marks; at most two voices per staff. A clef change, bracket or dynamic belongs to the voice it is written
in (write clef changes in the first voice). Endings, key and time changes are read from the first voice of
the top staff. Dynamics in one voice set the loudness of all parts. Text width is estimated, so very long
labels may sit close together.

## Files

`theory.js` · `parse.js` · `glyphs.js` · `engrave.js` (layout) · `draw.js` (a line of score) · `marks.js`
(labels and signs) · `describe.js` · `audio.js` · `exercises.js` and `harmony.js` (questions) · `widgets.js`
· `quiz.js`; `build.py` and `harmony.py` for the check. `tests/cases.json` is read by both test suites.
