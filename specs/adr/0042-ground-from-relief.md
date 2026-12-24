# ADR-0042: Rock and Snow of the Ground from the Shape of the Relief

- **Status:** accepted
- **Date:** 2026-12-24

## Context
The ground (ADR-0024) chose between snow and one rock colour per facet, from the facet's own slope and the sharpness
of the crest at its corners. Neighbouring facets of a rough slope fell on different sides of the angle, so rock showed
as random triangles. From 2200 m on the angle was 0°: all high ground had the same grey-brown colour, without
snowfields, and mountains had no recognisable faces. Mapped rock, scree and grassland lay over it as flat areas with
hard polygon edges, in other colours than the derived rock.

## Decision
- **Faces, not facets:** `groundRelief` (domain) measures the slope on the elevations smoothed over about 25 m, and how
  far a sample lies above or below its surroundings (≈ 110 m, `exposures`). A facet takes 60 % of its slope from its
  face and 40 % from itself.
- **The rock angle follows what keeps snow on a mountain:** elevation (`landCover.rockThresholds`), ridges and ribs
  blown bare and gullies filled (`ridgeBonusDegrees`), slightly the aspect (sunny slopes barer), and a slow noise so the
  snow line is not one contour of the slope. Over 9° around it the facet turns from snow through snow-dusted rock into
  rock.
- **Rock colours:** light grey (`groundRock`) to a warm tint (`groundRockWarm`) over areas of more than a kilometre, and
  `groundRockDark` in steep walls and in tilted, bent layers about 45 m thick. The layers run through a whole face, so
  the variation follows a structure instead of a random value per facet.
- **Mapped rock, scree and grassland are part of the ground** (`groundCover`: rasterised onto the terrain samples)
  instead of the texture: rock shows on much gentler slopes, but level ground in it keeps its snow; scree is mixed
  with snow, more scree on slopes; grassland tints the snow, and steep rock shows through. In the texture, scree and
  rock erase what lies below them (e.g. forest). `landCover.colors.rock` is gone.
- The ground is coloured twice: from the relief alone when the terrain is shown, and again with the mapped areas once
  the land cover has arrived. The relief is computed once.
- Everything is a function of place and style (hash-based noise): the same region always looks the same.
- Boulders lie only where they could rest (up to 38°), not on rock faces.

## Consequences
- + Coherent rock faces, bare ridges, snowfields and couloirs; mapped and derived rock look the same.
- + No cost per frame: still one colour per facet, same geometry and shader.
- − More work once per terrain on the main thread: for Ski Arlberg (233 k facets, 878 k samples) ≈ 0.4 s in several
  steps instead of ≈ 0.1 s (Chromium, cloud machine with 4 cores).
- − Edges of mapped rock, scree and grassland follow the facets, so small areas in coarse terrain get lost.
- − The layers and rock kinds are invented, not geology.
- − Breaking for own `rendering-style.json` files: `ridgeRockDegrees` and `landCover.colors.rock` are rejected.

## Alternatives Considered
- **Voting among neighbouring facets:** removes single triangles but knows nothing about ridges and gullies, and needs
  the mesh adjacency.
- **A rock texture or per-pixel shader noise:** detail inside the facets breaks the low-poly look and costs time per frame.
- **Brightness jitter per facet:** livens up plain faces, but is the random pattern this decision removes.
- **A geological map:** real rock types, but another data source per country with its own licence.
