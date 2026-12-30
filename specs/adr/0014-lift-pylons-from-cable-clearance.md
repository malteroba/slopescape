# ADR-0014: Aerial Lift Pylons Derived from Cable Clearance

- **Status:** accepted; chairs and cabins on the cables since [ADR-0048](0048-moving-lift-vehicles.md)
- **Date:** 2026-12-11

## Context
Aerial lifts draped on the terrain look wrong; real cables span straight between stations and
pylons. OpenSkiData/OSM lift lines have no pylon heights, and `aerialway=pylon` nodes are in
practice the inner nodes of the lift way. With more 3D detail (buildings, forests) the lifts
should look like real 3D objects to complete M4.

## Decision
- Aerial lifts are not draped (`buildLifts`): two parallel straight cables, one per direction,
  `cableSpacing` apart, hang `cableHeight` above the ground at the stations.
- Every inner node of the lift line is a pylon.
- Pylon heights follow from the terrain (`cableProfile`): start at `pylonMinHeight`, raise until
  the straight cable keeps `cableClearance` above the ground along every span, cap at
  `pylonMaxHeight`. Computed on the whole line before clipping to the region.
- Since 2026-12-30 pylons that OSM lacks (often all of them) are added: chair and combined lifts get them evenly, at
  most 150 m apart, in spans over 300 m; and where the cable of any aerial lift still lacks clearance, at the
  places where the cable lacks the most clearance, at least 40 m from the next node.
  Lifts with a tunnel get none.
- Pylons are solid boxes in the layer's `smallObjects` (until 2026-12-26 `solids`): a square mast (`pylonWidth`) from just below
  the ground up to the cables, and a crossbar across the lift (bisector of the adjacent spans),
  10 % longer than `cableSpacing`.
- Lift station buildings reach at least `cableHeight` above the ground, so they meet the cables
  (FR-FEAT-004).
- Surface lifts stay single lines draped on the terrain.
- All values are tunable in the `lifts` section of `rendering-style.json`.

## Consequences
- Plausible lifts without height data; deterministic from line and terrain.
- Pylon positions are only as good as the OSM nodes; extra shape nodes become extra pylons.
  Added pylons do not stand where the real ones are.
- No cable sag (catenary); spans are straight lines.
- Pylon and cable heights are true metres, not exaggerated with the terrain.

## Alternatives Considered
- Draping aerial lifts on the terrain: cables would cut through hills and dip into valleys.
- Only `aerialway=pylon`-tagged nodes as pylons: needs an extra Overpass query; in practice
  the same as the inner nodes.
- Fixed pylon height: cables would hit the ground over ridges.
- One centre cable: less realistic than the two directions.
