# ADR-0029: Font Awesome Free for Icons

- **Status:** accepted
- **Date:** 2026-12-14

## Context

The app had a few icons copied by hand as SVG paths into the CSS (magnifier, pin and clock in the search) and a text
"×" as close button. The details panel of FR-FEAT-008 needs icons for its facts (ride time, length, capacity,
heating, …), and more will follow (points of interest, lift types). Hand-copied paths have no clear origin or
licence, and a hand-drawn icon was needed where nothing fitted. The maintainer wants a widespread, maintained
library.

Compared on 2026-12-14 (npm downloads per week, GitHub stars, last release):

| Library | Downloads | Stars | Last release | Licence | Style |
|---------|-----------|-------|--------------|---------|-------|
| Font Awesome Free (`@fortawesome/free-solid-svg-icons`) | 4.0 M | 77k | 2026-07 | icons CC BY 4.0, code MIT | filled |
| Tabler Icons (`@tabler/icons`) | 6.8 M | 23k | 2026-12 | MIT | outline |
| Lucide (`lucide`) | 3.4 M | 26k | 2026-12 | ISC | outline |
| Material Design Icons (`@mdi/js`) | 1.1 M | 11k | 2023-12 | Apache 2.0 | filled |
| Material Symbols (`@material-symbols/svg-400`) | 0.4 M | 0.3k (Google original 54k) | 2026-12 | Apache 2.0 | filled/outline |

## Decision

- **Font Awesome Free, solid style** (`@fortawesome/free-solid-svg-icons`) for every icon of the user interface.
- Only the icon data is used (`faX.icon`: width, height, path), not `fontawesome-svg-core` and no web font:
  `createIcon` (`adapters/out/dom/icons.ts`) builds an inline SVG with the icon's own view box, class `icon`
  (fixed width like `fa-fw`, height 1em, `currentColor`), `aria-hidden`. Imports are per icon, so only the icons used
  are bundled.
- The domain names what an icon means (e.g. `FactIcon` `'heating'`); the DOM adapters map it to a Font Awesome icon.
- Attribution (CC BY 4.0) in the README.
- Not icons in this sense: the layer previews, logo and favicon stay own SVG drawings.

## Consequences

- Most widespread icon set, known to the maintainer; covers all motifs needed so far, including winter sports
  (`faCableCar`, `faPersonSkiing`) for later use; filled like the icons before.
- Icons are not square: each gets its own view box and is centred in the fixed-width box.
- Icons moved from CSS backgrounds into the DOM (search magnifier, suggestion icons), positioned by CSS.
- One runtime dependency (plus its type package); pure data, no install scripts.
- Motifs Font Awesome Free lacks (e.g. `person-ski-lift`, Pro only) come from Temaki (`@rapideditor/temaki`, the icon set
  of the OSM editor iD; CC0, so copied without attribution; the chair lift's outline widened by 0.75 for legibility on pins), in the same form (view box, one filled path) in
  `temaki-icons.ts`: chair lift, drag lift, T-bar, J-bar, platter (2026-12-15). Not a dependency: the paths are copied.
- Fewer releases than Lucide or Tabler; irrelevant for a data-only package.

## Alternatives Considered

- **Material Design Icons (`@mdi/js`)**: path constants fit well, but last published 2023 and less widespread.
- **Lucide, Tabler**: widespread and very active, but outline style (a different look) and, for Tabler, SVG files only
  for plain JavaScript.
- **Material Symbols (Google)**: original Material icons, but a very large package and few winter-sports motifs.
- **Hand-copied paths**: unclear origin and licence.
