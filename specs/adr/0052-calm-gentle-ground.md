# ADR-0052: Calm Gentle Ground With Large Facets, Small Facets on Steep Ground

- **Status:** accepted
- **Date:** 2026-12-26

## Context
Every facet of the low-poly terrain (ADR-0023) has its own brightness. The mesh follows the grid within 4 m everywhere, so
the small bumps of a snow slope become many small facets of different brightness. Snow looked restless, and as sharp as the
rock next to it.

## Decision
- **Faces:** `slopeFaces` (domain) measures the slope on the elevations smoothed over about 35 m. Up to 32° ground is gentle
  (mostly snow and meadows), from 42° on steep (mostly rock), with a smooth change in between (`steepness`).
- **Calm shading:** a facet of gentle ground is lit with a normal between its own and that of its face (`calmNormals`,
  `terrain.calmShare`, 0.75). Steep ground keeps the normals of its facets.
- **Facet size:** the mesh may deviate by `terrain.maxErrorM` (now 8 m instead of 4 m) on gentle ground, but only by
  `terrain.steepErrorM` (2.5 m) on steep ground. The closer limits along water (ADR-0049) and cliffs (ADR-0051) stay.
- Both are worked out with the mesh in the geometry worker; the shading is one more vertex attribute.
- Elevations and gradients that are shown or used for estimates come from the grid samples, not from the coarser mesh
  (`naturalElevationAt`).

## Consequences
- + Snow slopes look calm, their facets stay visible, and rock stands out as sharp.
- + Fewer triangles of the terrain: Obertauern 93 k → 77 k, Ski Arlberg 343 k → 265 k; the mesh takes about as long to build.
- − Gentle ground may lie up to 8 m off the elevation grid, so narrow gullies outside steep ground can vanish.
- − Rock and snow are told apart by the slope only: gentle rock is calm too.
- − Own style files with `terrain.maxErrorM` 4 keep the smaller facets on gentle ground until they take over the new value.

## Alternatives Considered
- **Large facets without calm shading:** fewer, but larger triangles with hard contrast; more restless than before.
- **Calm shading without larger facets:** works, but keeps many small facets that are hardly visible.
- **Smooth shading of snow:** natural, but the low-poly look is lost.
- **Strata lines in the rock:** looked like marble.
