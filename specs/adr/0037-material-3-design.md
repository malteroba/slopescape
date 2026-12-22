# ADR-0037: Material 3 as Design System, in Plain CSS

- **Status:** accepted
- **Date:** 2026-12-22

## Context
Colours, radii, shadows and font sizes grew component by component. Further pages are planned (a list of ski areas with
filters and sorting), which need more kinds of controls. The maintainer chose Google's Material 3 for the whole app; the
existing interface is changed over first, new features build on it.

## Decision
- The user interface follows Material 3: colour roles, shapes, elevation, state layers and the look of its components
  (search bar, navigation drawer, dialogs, connected button groups, switches, chips, bottom sheets).
- The colours are the tonal-spot scheme of the seed colour petrol `#0b5566`, generated with
  `@material/material-color-utilities` for light and dark and stored as variables in `styles/base.css`. The library is
  not a dependency; to change the seed, all roles are generated again.
- Own HTML and CSS, no component library. The markup and its behaviour stay as they are.
- The sky is the background of the 3D view only. Pages without it have a plain page colour.
- The font Roboto (SIL Open Font License) is a copy in `src/assets/fonts`, one variable font file per script (Latin, Latin
  extended, Cyrillic, Greek): no dependency, and no request to Google Fonts. Other scripts and the legal pages, served
  without the app's files, use the system font.
- What shows map content keeps its own colours: runs, pins, layer previews. Icons stay Font Awesome
  ([ADR-0029](0029-font-awesome-icons.md)).

## Consequences
- + One set of variables for all components; light and dark stay consistent, with tones made for readable text.
- + No new dependency, no larger bundle.
- − New Material components are drawn by hand and do not follow later changes of Material by themselves.

## Alternatives Considered
- **`@material/web`**: official web components, but in maintenance mode, without side sheets, search bar or tables, and
  the existing dialogs and sheets would have to be replaced.
- **Keep the previous look**: no work, but every new page would invent its own controls.
