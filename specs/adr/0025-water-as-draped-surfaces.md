# ADR-0025: Water as Draped Surfaces Instead of the Land-Cover Texture

- **Status:** accepted
- **Date:** 2026-12-13

## Context
Since ADR-0024 the rock of the ground is sharp at any zoom (facet colours), while lakes, rivers and streams are still
drawn into the land-cover texture. The texture has 2 m per pixel, about 4 m for large regions (4096 px limit), so
lake shores blur close up and a 3 m stream is one pixel wide. Colouring whole facets does not fit water: lakes are
flat, so the low-poly mesh has very large triangles there, and waterways are narrower than almost every facet. The
runs already solve the same problem: their areas and bands are polygons cut along the terrain triangles and draped
on it as surfaces (`buildPistes`).

## Decision
- `WaterLayer` (`water`, right after the lifts) builds one opaque surface with `buildWater` for water areas and
  rivers, few features with a large visual effect: water areas with their real shape (rings grouped into polygons
  with holes), rivers as bands of their width (`bandShape`), their lines first simplified to half the width
  (Douglas–Peucker, `simplifyPolyline`), since the band hides that detail and its cost grows with the points.
- `StreamLayer` (`streams`, before the runs) draws the many small streams of little visual weight as thin,
  semi-transparent lines of constant screen width (`buildStreamLines`), not as surfaces. Obertauern in the browser:
  383 ms for water and streams as one surface layer; split, water areas and rivers 87 ms, streams as bands 153 ms;
  as lines a few milliseconds.
- Each layer has its own style section, `water` (`lakeColor`, `riverColor`, `riverWidth`, `offset`) and `streams`
  (`color`, `width` in CSS pixels, `opacity`, `offset`); lakes are an icy blue, since they freeze in winter.
  Since 2026-12-24 rivers and streams have the colour of the lakes, a slightly stronger light blue.
- The draping of the runs moves to a shared domain module `draped-surface.ts` (`DrapedSurfaceBuilder`,
  `addDrapedPolygon`, `groupRings`); the runs use it unchanged.
- The water lies below the runs' `offset` above the terrain, so runs crossing water lie above it.
- The rendering style gets one root section per map layer (`runs` instead of `pistes`, new `water` and `streams`);
  `landCover` keeps only what the texture draws.
- The land-cover texture no longer draws water areas or waterways.

## Consequences
- + Shores and waterways are sharp at any zoom and follow the facets; the texture has less to draw.
- + The same code can later drape roads and paths.
- − Water now also shows over the map-tile modes (aerial, OpenTopoMap), like the runs.
- − More geometry built in the worker; a lake follows the DEM, so an uneven lake surface in the DEM stays uneven.
- Since 2026-12-26 the terrain below rivers and lakes is lowered into shallow channels (ADR-0049).

## Alternatives Considered
- **Water as facet colours (like the ground rock):** lakes would become coarse zigzag shapes of a few large flat
  facets, and waterways are narrower than the facets.
- **A finer texture:** costs memory and rasterising time on the main thread and stays limited by its resolution.
