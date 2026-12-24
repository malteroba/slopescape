# ADR-0003: Copernicus DEM GLO-30 from AWS Open Data

- **Status:** accepted; only the fallback since [ADR-0046](0046-mapterhorn-elevation.md)
- **Date:** 2026-12-10

## Context
A free, global, high-quality elevation source is required. Ski areas need ≤ 30 m resolution
to look plausible.

## Decision
Use Copernicus GLO-30 Public from the AWS Open Data bucket `copernicus-dem-30m`
(public HTTPS, Cloud Optimized GeoTIFF, no credentials). Tiles are cached on disk.

## Consequences
- + No account/API key needed; COG allows windowed reads.
- + Global coverage (except a few unreleased countries and oceans).
- − It is a DSM: forests and buildings slightly raise the surface.
- − Attribution string must be displayed.

## Alternatives Considered
- SRTM 30 m: older, voids in mountains, NASA Earthdata login.
- National DTMs (e.g. Austrian 10 m ALS DTM via data.gv.at): better quality but country-specific;
  could be added later as an additional `ElevationTileSource` adapter.
- Copernicus via Copernicus Data Space (official): requires login.
