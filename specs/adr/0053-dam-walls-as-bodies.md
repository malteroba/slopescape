# ADR-0053: Dam Walls as Bodies Instead of Terrain

- **Status:** accepted
- **Date:** 2026-12-26

## Context
A large dam such as the Limbergsperre near Kaprun (120 m high, crown 6 m wide) is part of the elevation data. The grid has a
sample about every 9 to 20 m, so the crown falls between the samples and the wall looks like a thin, jagged cliff. OSM has the
footprint of many large dams (`waterway=dam` as an area), often with `height`, but neither the elevation of the crown nor the
slope of the faces.

## Decision
- A backend layer `dams` gives the footprints. Dams mapped as a line (no width), embankments (`dam:type`, `material`) and dams
  cut by the edge of the region are left out.
- `layDam` (frontend domain) derives the shape from the footprint and the elevations: the long side with the higher ground
  beside it faces the reservoir. The crown is level, at the highest elevation found on the middle half of the wall. The face
  towards the reservoir is upright; the one towards the valley leans as much as the mean thickness of the footprint asks for.
  OSM `height` is not used: it counts from the foundation, which is not visible.
- Dams lower than `dams.minHeight` and those more than 1.2 times as thick as high (embankments without a tag) stay terrain. Measured on the
  36 dams drawn in Alpine ski areas with a limit of 1.5: concrete walls up to 1.1, rock and earth fills (Finstertal, Mattmark,
  Mont Cenis) from 1.33.
- The elevation data smears the wall over the samples around it. `clearDamGround` lowers these to the ground on their side
  before the terrain model is built, like the water channels (ADR-0049): the depths are kept in `channelDepths`, so what is
  measured on the terrain still sees the surveyed heights, and every layer derives the same wall from them.
- The body goes down to where its face meets the ground, not only to the ground beside the footprint, which in a gorge is higher.
- The water is led up to the wall by level pieces over the dip that the terrain has before thin walls (up to 82 m deep at Curnera).
- Straight walls get blocks of slightly different brightness; in one colour they look like a rendering error. Pillars at the
  joints were tried as well and rejected by the maintainer: the blocks are enough. In the
  Alpine ski areas arches have radii up to about 380 m and straight walls from 760 m, so the limit is 500 m.
- A dam cut down after the elevation survey is corrected by its OSM id (`CUT_DOWN_M`), so far only Beauregard. A limit for the height
  above the reservoir was rejected: reservoirs can be nearly empty in the elevation data.
- Roads that follow the wall for at least half its length run over the crown, drawn like a bridge.

## Consequences
- + Arch and gravity dams are recognisable; checked on the Limbergsperre and both dams of the Mooserboden,
  and by the maintainer (2026-12-27).
- − The crown is a few metres lower than in reality where no sample hits it (Limbergsperre: 1667 instead of 1674 m).
- − One more OSM query per tile; existing caches do not have it (09-deployment).
- − The ground stays lowered while the buildings are switched off: the reservoir then ends at a steep slope.
- − Runs and lifts crossing a dam follow the lowered ground.

## Alternatives Considered
- **Finer terrain mesh along the wall:** the samples themselves are too coarse; the crown would stay jagged.
- **Wall over the terrain as surveyed:** the smeared samples stick out of its faces.
- **`height` above the lowest ground:** 120 m for the Limbergsperre, of which about 90 m are visible; the crown would be too high.
