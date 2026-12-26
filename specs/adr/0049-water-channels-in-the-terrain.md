# ADR-0049: Water Channels Carved Into the Elevation Grid

- **Status:** accepted
- **Date:** 2026-12-26

## Context
Rivers and streams are drawn on the terrain (ADR-0025), but most of them have no bed: the grid has a sample about every
9 to 20 m, and the low-poly mesh may deviate from it by 4 m (ADR-0023), so small gullies vanish. The maintainer wants
the water to lie in small channels.

## Decision
- `carveWater` (frontend domain) lowers the grid samples under the water before the terrain model is built, so everything
  on the terrain follows: 3 m for rivers and water areas (`water.channelDepth`), 2 m for streams
  (`streams.channelDepth`), 0 = off. Lakes are lowered too, otherwise a stream would climb at the shore.
- A channel is as narrow as the grid allows: the bed reaches half a cell beyond the water, the bank is half a cell wide.
- The samples of the channels and the edges of their banks may deviate from the mesh by about a third of the depth only
  (`FineSamples`); elsewhere `terrain.maxErrorM` holds.
- The channels are a look, not surveyed. The model keeps the depths (`channelDepths`), and what is measured on the
  terrain ignores them: slope colours, rock of the ground, estimated run difficulties, run lengths.
- The terrain waits up to 3 s for the land cover. If it takes longer (first visit without cached OSM data), the terrain is
  shown as surveyed and built again with the same data and camera once the water is there.

## Consequences
- + Water, roads, runs and buildings need no code of their own; the light and shadows show the channels.
- − More triangles: Damüls 106 k → 188 k, Arlberg (15 × 16 km) 249 k → 366 k; the mesh takes 0.2 to 0.3 s longer in the
  worker, carving 40 to 130 ms on the main thread.
- − Channels are wider than real streams, up to two grid cells; roads and runs crossing a stream without a mapped bridge
  dip into them.
- − On slow map data the terrain is built twice.

## Alternatives Considered
- **Carving in the backend:** the terrain response would depend on the OSM data and its cache.
- **Exact channels cut into the mesh:** real widths, but mesh vertices would no longer be grid samples, on which colours,
  textures and height lookups rely.
- **Only a finer mesh along the water:** shows the gullies of the elevation data, but streams on even ground stay flat.
