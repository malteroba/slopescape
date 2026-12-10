# ADR-0006: Leaflet for the 2D Map, behind a Port

- **Status:** superseded by [ADR-0007](0007-ski-area-search-replaces-2d-map.md)
- **Date:** 2026-12-10

## Context
M3 requires a 2D map on which the user selects a rectangular region. The 3D rendering is done
by Three.js, so the 2D map only needs: raster base map, pan/zoom, drawing/editing one rectangle,
showing predefined regions. The library choice should be replaceable.

## Decision
Use **Leaflet** (raster tiles) for the 2D map. It is encapsulated in a single **inbound** adapter
(`apps/frontend/src/adapters/in/map2d/leaflet/LeafletRegionPicker`) that calls the driving ports
`SelectRegionUseCase` (user confirmed a bbox) and `ValidateRegionQuery` (live area/limit feedback
while drawing). In M1 the `HardcodedRegionSelector` calls the same `SelectRegionUseCase`, so
switching is a one-line change in `main.ts`. Rectangle drawing is implemented with a small custom
handler (or `leaflet-draw` / `Leaflet.Editable` if it saves effort). No Leaflet type leaves the adapter;
the base-map tile URL and attribution are adapter configuration.

## Consequences
- + Small, stable, well-known by the maintainer; ideal for raster tiles and simple drawing.
- + Same raster tile providers can be used for the 2D map and the 3D texture.
- − No vector tiles / client-side styling; acceptable since styling happens in 3D.
- Swapping to MapLibre GL (e.g. with OpenFreeMap vector tiles) means writing one new adapter;
  domain, application and Three.js adapter are unaffected.

## Alternatives Considered
- MapLibre GL JS: vector tiles, rotation/pitch, built-in terrain – mostly overlaps with what
  Three.js already does; larger bundle and more complexity for a bbox picker.
- OpenLayers: very powerful, heavier API than needed.
