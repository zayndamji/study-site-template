# discussion — reading and discussion

## What it does
For subjects built on reading and argument:

- **Discussion prompts**: a question with optional context and follow-ups, and a private response box
  saved in the reader's browser as they type, with a word count, Copy and Download .txt, and
  optionally one button for all responses on the page.
- **Close reading**: a passage with numbered lines (verse) or paragraphs (prose), one column or an
  original beside its translation (`lang` and `dir="rtl"` are honoured), and notes anchored to a
  phrase or a line. Notes open on click or keyboard; in print and without JavaScript they sit under
  their line.
- **Timeline** from JSON: BCE and approximate dates, spans, categories as named lanes, an optional
  lane filter; a single column on phones.
- **Argument map** from JSON: claims, reasons, objections and rebuttals as an indented tree with
  collapsible branches and typed connectors.
- **Positions table**: an ordinary `table.t` comparing sources on questions, first column sticky.
- **Citations, footnotes and references**, written by the build from one reference file.

The build numbers passages, draws timelines and maps and writes all citations, so these read without
JavaScript. Response boxes and buttons need it. It works on finished pages, so markup that another
package inserts (a summary sheet) or gathers (the all-sheets page) is handled too, in any package order.

### Next to other packages
- `fidelity` marks *quoted wording* (`blockquote.quote`, `q.quote`); this package says *which work*.
  Use them together: a `.ds-cite` inside a quote's `cite`.
- `cite-pills` styles `.cite` chips pointing at pages of **one** source document (or a few PDFs),
  filled in the browser. `.ds-cite` is for a bibliography of many works. The class names do not
  overlap, so a site can use both.

## Enable
```json
"packages": { "discussion": { "citationStyle": "author-year" } }
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `responses` | `true` | Show a private response box under every .ds-prompt (needs JavaScript). A prompt turns it off with data-response="false". |
| `responseRows` | `5` | Starting height of the response box in lines (it grows with the text). Override: data-rows. |
| `wordCount` | `true` | Show a word count under each response box. |
| `copyButton` | `true` | Show a Copy button on each prompt. |
| `downloadButton` | `true` | Show a button that downloads one response as a .txt file. |
| `exportAll` | `false` | Add the "all my responses" buttons at the end of every unit page that has prompts. Or place <div class="ds-export"></div> yourself. |
| `privacyNote` | see package.json | Note under each response box; empty = none. |
| `responseLabel` | `"Your response"` | Label of the response box. |
| `responsePlaceholder` | `"Write here…"` | Placeholder of the response box; empty = none. |
| `followupsLabel` | `"Follow-ups"` | Label put before a .ds-followups list; empty = none. |
| `wordOne` | `"1 word"` | Word count for one word. |
| `wordMany` | `"{n} words"` | Word count; {n}. |
| `copyLabel` | `"Copy"` | Copy button. |
| `downloadLabel` | `"Download .txt"` | Download button. |
| `copiedMessage` | `"Copied."` | Status after copying. |
| `copyFailedMessage` | see package.json | Status when the browser refuses the clipboard. |
| `emptyMessage` | `"Nothing written yet."` | Status when Copy or Download is pressed with nothing written. |
| `downloadedMessage` | `"Download started."` | Status after a download. |
| `saveFailedMessage` | see package.json | Warning when storage is blocked or full. |
| `exportCopyLabel` | `"Copy all my responses"` | Button of .ds-export. |
| `exportDownloadLabel` | `"Download all my responses"` | Button of .ds-export. |
| `exportGroupLabel` | `"All responses on this page"` | Accessible name of the .ds-export buttons. |
| `exportNoResponse` | `"(no response)"` | Written in the combined text for an unanswered prompt. |
| `fileName` | `"responses-{name}.txt"` | Name of a downloaded file; {name} is the prompt's data-id or the page id. |
| `printBlank` | `true` | Print an empty writing box under a prompt that has no response. |
| `verseEvery` | `5` | Passages with data-kind="verse": show every n-th line number (0 = none). Override: data-every. |
| `proseEvery` | `1` | Other passages: show every n-th paragraph number (0 = none). Override: data-every. |
| `notePlacement` | `"margin"` | "margin": on wide screens a one-column passage opens its notes beside the text; "below": always under the line. |
| `lineLabel` | `"Line {n}"` | Heading of a note in a verse passage; {n}. |
| `paragraphLabel` | `"Paragraph {n}"` | Heading of a note in a prose passage; {n}. |
| `lineNoteLabel` | `"Note {n}, {line}"` | Accessible name of the mark of a note attached to a whole line (data-line); {n}, {line}. |
| `showNotesLabel` | `"Show all notes"` | Button that opens every note of a passage. |
| `hideNotesLabel` | `"Hide all notes"` | Button that closes them. |
| `timelineLabel` | `"Timeline"` | Accessible name of a timeline without a "label". |
| `timelineFilter` | `true` | Show lane filter buttons on timelines with two or more lanes (a spec's "filter" overrides it). |
| `filterGroupLabel` | `"Show lanes"` | Accessible name of the filter buttons. |
| `filterStatus` | `"{shown} of {total} events shown"` | Announced after filtering; {shown}, {total}. |
| `timelineDuration` | `true` | Show the length of a span in years. |
| `durationOne` | `"1 year"` | Length of a one-year span. |
| `durationMany` | `"{n} years"` | Length of a span; {n}. |
| `showCE` | `"auto"` | Write CE after years: true, false, or "auto" (only in a timeline that also has BCE dates). |
| `eraBce` | `"{year} BCE"` | A year before the common era. |
| `eraCe` | `"{year} CE"` | A year of the common era, when shown. |
| `circaFormat` | `"c. {date}"` | An approximate date. |
| `rangeFormat` | `"{from} – {to}"` | A span of dates. |
| `monthFormat` | `"{month} {year}"` | A date with a month. |
| `dayFormat` | `"{day} {month} {year}"` | A full date. |
| `months` | see package.json | The twelve month names. |
| `argumentTypes` | see package.json | Node types of an argument map: {type: {label, relation, mark, line: solid\|dashed\|dotted\|double}}. Add or rename types here. |
| `argmapLabel` | `"Argument map"` | Accessible name of a map without a "label". |
| `branchOne` | `"1 response"` | Toggle over one child node. |
| `branchMany` | `"{n} responses"` | Toggle over several child nodes; {n}. |
| `tableLabel` | `"Comparison table"` | Accessible name of a .ds-positions table without a <caption>. |
| `referencesFile` | `"references.json"` | The site's reference file, relative to the content folder. |
| `citationStyle` | `"numbered"` | "numbered", "author-year", "author-page", or a preset you add to stylePresets. |
| `appendReferences` | `true` | On a page with citations and no <!-- references --> marker, add the list at the end. |
| `referencesHeading` | `"References"` | Heading of the reference list; empty = none. |
| `footnotesHeading` | `"Notes"` | Heading of the footnote list; empty = none. |
| `footnoteLabel` | `"Footnote {n}"` | Accessible name of a footnote mark; {n}. |
| `footnoteBack` | `"Back to the text"` | Accessible name of a footnote's back link. |
| `andWord` | `"and"` | Joins the last two names. |
| `etAl` | `"et al."` | Stands for further names. |
| `citeEtAlFrom` | `3` | Shorten a citation to the first name from this many authors (0 = never). |
| `listEtAlFrom` | `8` | Shorten a reference list entry from this many authors (0 = never). |
| `noDate` | `"n.d."` | Year of a work without one. |
| `undatedSort` | `"first"` | Where works without a year come among one author's works: `"first"` or `"last"`. |
| `showUrls` | `true` | Print an entry's http(s) url after it. |
| `bibliographyPage` | `""` | File name (e.g. "bibliography.html") of a page listing every reference; empty = none. |
| `bibliographyTitle` | `"Bibliography"` | Title of that page. |
| `bibliographyLink` | `"All references"` | Link under each page's list to that page; empty = none. |
| `bibliographyAll` | `false` | List every work in the reference file on the bibliography page, not only those this build cites. |
| `citedOnLabel` | `"Cited on:"` | Before the pages that cite a work, on the bibliography page; empty = leave out. |
| `reportUnused` | `false` | study.py check reports references that no page cites. |
| `stylePresets` | see package.json | Citation styles. Override single templates, e.g. {"numbered": {"entries": {"book": "…"}}}. {field} is replaced, <<…>> is dropped when a field inside is empty, *…* is italic. |

## Markup

### Prompts
```html
<div class="ds-prompt" data-id="week2-q1">          <!-- data-id: unique across the site -->
  <p class="ds-q">The question?</p>
  <div class="ds-context"><p>Optional background.</p></div>
  <ul class="ds-followups"><li>Optional follow-up</li></ul>
</div>
<div class="ds-export"></div>                       <!-- "all my responses on this page" -->
```
`data-rows="8"` sets the box height; `data-response="false"` shows the question only. Responses are
kept in `localStorage` for this browser only and are never sent anywhere; clearing site data removes them.

### Passages
```html
<figure class="ds-passage" data-kind="verse" data-every="5" data-start="1">
  <figcaption>Title</figcaption>
  <div class="ds-col" lang="en">                     <!-- each child is one numbered line or paragraph -->
    <p>A line with an <span class="ds-anchor" data-note="a">annotated phrase</span>.</p>
    <p class="ds-break">The first line of the next stanza.</p>
    <p class="ds-nonum">A heading or stage direction, not numbered.</p>
  </div>
  <div class="ds-col" lang="ar" dir="rtl">…</div>    <!-- optional second column -->
  <div class="ds-notes">
    <div class="ds-note" data-note="a"><p>Note on the phrase.</p></div>
    <div class="ds-note" data-line="2" data-col="1"><p>Note on a whole line.</p></div>
  </div>
</figure>
```
Without `data-kind="verse"` the children are paragraphs. Note keys are local to their passage.
With two columns, the same positions sit side by side on wide screens; on phones the first column is
followed by the second.

### Timeline
```html
<div class="ds-timeline"><script type="application/json">
{ "label": "Accessible name",
  "lanes": [{"id": "a", "label": "Lane name"}],
  "filter": true,
  "events": [{"date": "c. 500 BCE", "end": "120", "title": "…", "text": "…", "lane": "a"}] }
</script></div>
```
`date` / `end`: a year (`1817`, `-500`, `"500 BCE"`, `"14 CE"`), `"1817-06"` or `"1817-06-12"`, with
an optional `"c."` in front (or `"approx": true` / `"endApprox": true`). There is no year 0; `-500`
means 500 BCE. `dateLabel` replaces the written date (e.g. "3rd century") while `date` still orders it.
More than three lanes are stacked, each event naming its lane. The length of a span with an
approximate end is written as approximate too ("c. 62 years").

### Argument map
```html
<div class="ds-argmap"><script type="application/json">
{ "label": "…", "claim": {"type": "claim", "text": "…", "children": [
    {"type": "reason", "text": "…", "note": "…", "source": "…", "children": []} ]} }
</script></div>
```
Use `"roots": [ … ]` for several claims. Types come from `argumentTypes`.

### Text inside timelines and maps
`title` and `text` of an event, and `text`, `note` and `source` of a node, take a little inline markup:

| Write | Get |
|---|---|
| `[@key]`, `[@key, 12]`, `[@key; ch. 3]`, `[@one @two]` | a citation; `, ` gives a page, `; ` any other locator |
| `[@@key]` | a citation in the running text (narrative) |
| `[words](https://example.org)` | a link: http, https, mailto, `#anchor` or a relative address |
| `*words*` | emphasis (`\\*` in the JSON keeps an asterisk) |

HTML is not read: it is shown as written. In content added later in the browser, links and emphasis
work but citations are left as typed.

### Positions table
```html
<div class="tablewrap ds-positions">
  <table class="t"><caption>Topic</caption>
    <thead><tr><th scope="col">Thinker</th><th scope="col">Question 1</th></tr></thead>
    <tbody><tr><th scope="row">Name</th><td>Answer</td></tr></tbody>
  </table>
</div>
```

### References, citations, footnotes
`content/references.json` (option `referencesFile`):
```json
{ "key": { "type": "book", "authors": ["Family, Given", {"name": "An Organisation"}], "year": 2001,
           "title": "…", "publisher": "…", "place": "…", "url": "https://…" } }
```
Types: `book`, `article`, `chapter`, `web`, `other`. Fields: `authors` (or `author`), `editors`,
`year`, `title`, `short`, `container` (journal, book or site), `publisher`, `place`, `volume`,
`issue`, `pages`, `edition`, `url`, `note`, `date`.

- `year` orders an author's works. A negative number is before the common era (`-350` prints as
  `eraBce`).
- `date` replaces the printed year, for a work whose date is not one year (`"c. 350 BCE"`, `"5th century"`).
  `"date": ""` prints no date at all (and no "n.d."), the usual choice for a classical text cited by
  its own divisions.

```html
<a class="ds-cite" data-ref="key" data-page="12"></a>        <!-- [1, p. 12] or (Family 2001, p. 12) -->
<a class="ds-cite" data-ref="key" data-mode="narrative"></a> <!-- Family [1]  or  Family (2001) -->
<a class="ds-cite" data-ref="one two"></a>                   <!-- several works -->
<a class="ds-cite" data-ref="key" data-loc="ch. 3"></a>      <!-- a locator printed as written: no "p." -->
<span class="ds-fn">A footnote, <em>inline</em> where its mark goes.</span>
<!-- footnotes -->
<!-- references -->
```
Without the two comments the lists go at the end of the page, after anything other packages add.
Numbering restarts on each page. Use `data-loc` for chapters, sections, lines, act and scene, or
marginal numbers; `data-page` adds the style's page prefix. With both, the locator comes first.

On a page that gathers other pages' content (the `summaries` all-sheets page), footnotes sit under
each sheet, numbered down the page, and one reference list closes the page.

The bibliography page lists the works cited in that build, so a variant that leaves pages or parts
out does not list what only they cite (`bibliographyAll` lists everything).

The presets `numbered`, `author-year` and `author-page` are conventions **in the manner of** common
styles; they do not claim to conform to any published style guide. Check the output against the
guide you must follow and adjust `stylePresets`.

Citations and footnotes are written at build time: markup added later in the browser is not processed.

### Checks
`study.py check` reports: a bad reference file or unknown key, unused references (`reportUnused`),
prompts with no or repeated `data-id`, bad timeline dates or specs, bad argument maps, notes without
anchors and anchors without notes.

## JavaScript API
`Study.enhance(el)` sets up prompts, passages, timelines, maps and tables added later.

`Study.discussion`:
- `countWords(text)`, `formatResponses([{question, response}], title, emptyText)`
- `inlineParts(text)`: spec text split into strings, emphasis and links
- `parseDate(value)`, `formatDate(date, options, showCE, approx)`, `dateValue(date)`, `yearsBetween(a, b)`
- `timelineLayout(spec, options?)`: ordered events with lane numbers and date text
- `responses(root?)`: `[{id, question, response}]`; `responseKey(id)`: the `Study.store` key
