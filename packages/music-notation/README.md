# music-notation

## What it does

Draws staff notation from a short text spec (every symbol is an SVG path drawn by the package, so no
music font is needed) and adds the tools that go with it:

- **Scores**: treble, bass, alto, tenor, octave-down treble and one-line rhythm staves; key and time
  signatures (compound, additive, common, cut); whole to sixteenth notes, dots, chords, rests, ties,
  slurs, tuplets, accidentals (double and courtesy), ledger lines, beams, two voices, grand staff,
  repeats, chord symbols, roman numerals with stacked figures, lyrics, fingerings, note names, counts and
  highlighted notes. Long pieces break into systems to fit the column.
- **Playback** synthesised with Web Audio (no samples): tempo, volume, metronome, notes light up.
- **Piano keyboard** linked to a staff, with note name, frequency and wavelength.
- **Explorer** for intervals, chords, scales and modes, and a **circle of fifths**.
- **Rhythm** figures with a count under every note.
- **Exercises**: identify or hear a note, interval, chord, scale, key signature or rhythm, or write a
  note on the staff or keyboard. Questions come from a range and a seed; answers are saved.

Music is one use. The same pieces serve acoustics (frequency, wavelength, tuning ratios) and language
work (syllable timing against a beat).

`study.py check` reads every spec, reports mistakes with the file and line, and reports bars whose note
lengths do not add up to the time signature.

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
| `pickup` | `true` allows a short first (and last) bar |
| `bars` | `"free"` switches the bar-length check off |
| `perSystem`, `barNumbers`, `finalBar` | layout: most bars per line; hide numbers; close with a final barline |
| `title`, `caption`, `description` | text above and below; `description` replaces the generated accessible name |
| `rhythm`, `syllables` | shorthand for a rhythm: durations only, one syllable per note (`_` skips one) |

### Note syntax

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
| `@"C7"` | chord symbol above |
| `$"V65"` `$"viio7/V"` | roman numeral below, figures stacked |
| `_"la"` | lyric or syllable below |
| `^"3"` | fingering |
| `*` | highlight |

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
| `type` | `note`, `interval`, `triad`, `scale`, `key`, `rhythm` |
| `mode` | `see` (default) or `hear` (listen, then choose) |
| `count`, `seed` | number of questions; the same seed gives the same set |
| `clef`, `clefs`, `range` | where the notes lie, e.g. `"range": ["C4", "A5"]` |
| `accidentals`, `inversions` | allow sharps and flats; inverted chords |
| `types` | interval codes (`"m3"`, `"P5"`), chord qualities, scale names or keys to draw from |
| `choices` | how many answers to offer |
| `answer`, `input` | `"write"` (note and interval) with `"input": "staff"` (default) or `"keys"` |
| `time`, `cells`, `tempo` | rhythm questions: metre and the beat patterns to combine, e.g. `["q", "e e", "r/q"]` |

Interval codes: `P` perfect, `M` major, `m` minor, `A` augmented, `d` diminished, then the number.
Chord qualities: `major minor diminished augmented major7 dominant7 minor7 half-diminished7 diminished7
minor-major7`. Scales: `major natural-minor harmonic-minor melodic-minor dorian phrygian lydian
mixolydian aeolian locrian major-pentatonic minor-pentatonic blues whole-tone chromatic`.

Answers are stored per `data-id` and each emits the core `quiz:answer` event
(`{ id, index, correct, source: 'music-notation' }`).

## JavaScript API

Everything is under `Study.music`.

- `theory` (no DOM): `parsePitch`, `spell`, `midi`, `noteName`, `enharmonics`, `interval`, `transpose`,
  `scale`, `chord`, `invert`, `identifyChord`, `parseKey`, `signature`, `circle`, `roman`, `analyze`,
  `frequency`, `wavelength`, `cents`, `duration`, `timeInfo`, `countAt`, `random`.
- `parse.voice(text)`, `parse.text(source)`, `parse.score(spec)`, `parse.barProblems(spec)`.
- `engrave(spec, { width })` → `{ svg, width, height }`; `describe(spec)` → text.
- `timeline(spec, { tempo, countIn, held })` → schedule in seconds (`countIn`: bars of clicks first; `held`: a frequency
  that holds unpitched notes for their length); `audio.play(timeline, options)`, `audio.stop()`.
- `generate(spec, seed)` → exercise questions.
- `mount(element)`; `staff(element, spec)` → `{ set(spec), light(id, on) }`.

## Limits

No clef changes within a staff, grace notes, articulations, dynamics, hairpins, first and second
endings, thirty-second notes or cross-staff beams; at most two voices per staff. Text width is
estimated, so very long labels may sit close together.
