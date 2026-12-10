# ADR-0005: Local Metric Coordinate System for the Scene

- **Status:** accepted
- **Date:** 2026-12-10

## Context
Three.js works in Cartesian coordinates with 32-bit floats on the GPU. Using degrees would
distort proportions; using global Web Mercator metres would lose precision and distort scale
(~1.47× at 47° N).

## Decision
The frontend domain projects WGS84 to a local tangent plane centred on the bbox centre using
an equirectangular approximation, in metres. Axes: x = east, y = up, z = south.

## Consequences
- + True proportions between horizontal distances and elevation.
- + Small coordinate values → no float precision issues.
- − Error grows with region size (< 0.1 % for ≤ 25 km). Larger regions are not supported
  (enforced by `RegionLimits`).
- Textures (M2) must be resampled to the bbox's equirectangular grid to align with UVs.

## Alternatives Considered
- Proper ENU via ECEF transform: more accurate, unnecessary at this scale; can replace the
  `LocalProjection` implementation later without API change.
- UTM via proj4: accurate but adds a dependency and zone handling.
