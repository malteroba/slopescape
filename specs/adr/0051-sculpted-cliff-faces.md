# ADR-0051: Cliffs as Rock in the Ground With Sculpted Faces

- **Status:** accepted
- **Date:** 2026-12-26

## Context
Cliffs (FR-FEAT-012) were a flat band draped on the terrain along the OSM line: 10 m wide or more (the mask cells grow with the
region), in one colour, with round ends. It looked like a carpet on the slope, the terrain poked through it, and its width had nothing
to do with the height of the real cliff. OSM maps the top edge only, without a height; the elevation grid has a sample every
9 to 20 m and flattens cliffs to steep slopes.

## Decision
- **The ground along a cliff is rock:** the samples up to 28 m on the lower side are a ground cover of their own (`CLIFF_COVER`),
  rock from 26° on at any elevation. The low-poly mesh follows them, and 22 m above the edge, within
  `cliffs.groundErrorM` (1 m) instead of `terrain.maxErrorM` (`cliffFineSamples`).
- **A sculpted face stands on it** (`buildCliffFaces`): stations along the line about every `cliffs.ribWidth`; across each, the face
  starts at the steep ground (≥ 40°) next to the line and ends where that ends, at most `cliffs.maxReach` further. Ribs and
  chimneys alternate, with ledges in between; depth grows with the height of the face. The ends sink into the ground.
- The face takes the rock colours and layers of the ground (`rockColors`) but darker
  (`cliffs.brightness`), most of all in chimneys, so that cliffs stand out from other rock; towards the foot it passes into the colour of the ground. Snow lies on crests
  and ledges.
- Faces leave runs, buildings, roads and water free, as forests do (`forestAisles`, without the lifts).
- The terrain waits up to 3 s for the cliffs, as for the water (ADR-0049), and is built again if they come later.

## Consequences
- + Faces are as high as the terrain says and merge into the rock around them, near and far.
- − Slightly more triangles (terrain and cliffs): Damüls-Mellau-Faschina 203 k → 213 k, Ski Arlberg 364 k → 375 k.
- − Ribs, chimneys and ledges are invented; only place and extent come from data.
- − The rock layer waits for ski features, buildings and roads now, like the forests.
- − The style keys `cliffs.width`, `height`, `heightVariation`, `shadeVariation` and `color` are gone; own style files must drop them.

## Alternatives Considered
- **Exactly the rock colours of the ground:** the first version; cliffs were hard to tell from other rock.
- **A brown tint:** it looked laid on; the maintainer preferred grey.
- **Only rock in the ground, no faces:** calmer, but low cliffs hardly show; the maintainer chose the faces.
- **Raising the terrain itself to real steps:** the grid is too coarse for a wall, and pistes, slopes and lengths would change.
- **Keeping the band with varied colours:** the outline and the constant width would still look laid on.
