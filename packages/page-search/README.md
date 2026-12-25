# page-search — search inside pages

## What it does
The search box on the home page normally looks at page titles, descriptions and keywords. With this package it
also looks through the text of every page. Matching sections are listed under the pages, each with a short
excerpt, and link straight to the section.

The text is written to one index file at build time. It is loaded only when someone searches, so the home page
stays as light as before. It is a script, not JSON, so search also works when the site is opened from disk.

## Enable
```json
"packages": { "page-search": {} }
```

## Options
| Option | Default | Meaning |
|---|---|---|
| `heading` | `"Found in the pages"` | Heading above the matching sections |
| `minLength` | `2` | Fewest characters typed before page text is searched |
| `limit`, `moreText` | `20`, `"{n} more sections match. …"` | Most sections listed, and the line shown when there are more |
| `countText`, `countOne` | `"{n} matching sections"`, `"1 matching section"` | Result count for screen readers |
| `errorText` | `"The page text could not be loaded."` | Said when the index is missing |
| `snippet` | `140` | Length of an excerpt |
| `file` | `"assets/search-index.js"` | The index file |
| `kinds` | `null` | Page kinds that are searched; `null` = all |

## Markup
None. Every `section.note` with an id is indexed, without scripts, SVG text, controls and quiz explanations. Parts
of a page that a variant leaves out (`data-only`, `data-except`) are not in that variant's index.

The filter buttons apply to the list of pages, not to the matching sections.

## JavaScript API
`Study.pageSearch`: `search(pages, query)` → matching sections, best first (all words must occur; matches in a
heading and exact phrases come first; accents and case are ignored); `snippet(hit, size)` → `[before, match, after]`;
`load()` → a promise of the index.
