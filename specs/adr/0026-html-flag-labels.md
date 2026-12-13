# ADR-0026: Peak and Place Labels as HTML Flags

- **Status:** accepted
- **Date:** 2026-12-13

## Context

Peaks and places (FR-FEAT-007, data from FR-FEAT-015/016) need names in the 3D view. The maintainer wanted small
"flags": a pole standing on the terrain with a translucent, blurred panel at its side showing the name and, for
peaks, the elevation. Ski Arlberg has ~250 named peaks and ~200 places, Obertauern 32 and 24 – far too many to show
all of them at once.

Prototypes in the browser showed:

- A 3D pole (line in the scene) with an HTML panel at its projected top does not work: pole and panel come apart and
  stand at an angle to each other depending on the camera.
- WebGL sprites (text drawn on a canvas texture) cannot blur what is behind them and get blurry when scaled.
- Hiding flags whose foot is behind a mountain (line of sight against the terrain) and decluttering overlapping flags
  on the screen both made flags disappear and reappear while the camera moved, which felt worse than overlaps.

## Decision

- **One DOM element per flag** (`HtmlLabelView`, `adapters/out/three`): the element is the pole, upright on the
  screen, standing on the projected foot point (`transform: translate(foot) scale(s)`, scaled around the foot); the
  panel (`backdrop-filter` blur) hangs at its top. Pole height is a multiple of the panel height with a minimum (rem).
  Flags shrink with the distance to the camera down to a minimum scale, so near flags are larger.
- **No occlusion and no declutter at runtime.** Flags behind the camera, out of view or farther than a maximum
  distance are hidden; overlapping flags all show, nearer ones in front (`z-index` by distance).
- **Fewer flags by data instead** (`buildLabels`, domain, built in the geometry worker as a `labels` layer):
  places only from `village` up; peaks only with a name, in the top part of the terrain's elevation range, and
  without a higher named peak within a dominance distance. Saddles get no flag.
- Label categories (peaks, places) can be switched in the layer panel and are kept in `?labels=`.
- All numbers in the `labels` section of `rendering-style.json`; colours and type sizes in `style.css` (rem).

## Consequences

- Text stays sharp and the panels can blur the scene; flags never flicker while the camera moves.
- Flags can overlap each other and are shown through mountains; the data filter keeps this acceptable (Obertauern
  ~25 flags, Ski Arlberg ~30).
- Hundreds of DOM elements would be expensive to place every frame; the filter keeps the count small.
- More labels (huts, services, lifts) are to be shown in context (e.g. on hover or when near) rather than all at once.

## Alternatives Considered

- 3D poles with HTML panels, WebGL sprites, occlusion by line of sight, screen-space declutter: see Context.
- OSM `wikidata`/`wikipedia`/`prominence` as importance: `wikidata` is on > 90 % of peaks (no selection),
  `wikipedia` and `prominence` depend on how well a region is mapped (Obertauern: no `prominence` at all). Dominance
  is computed from position and elevation the same everywhere; the tags may refine it later.
