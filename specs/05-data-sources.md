# Data Sources

Only free and openly licensed data is used (NFR-DATA-001).

## 1. Copernicus DEM GLO-30 (elevation) — M1

| Property | Value |
|----------|-------|
| Provider | Copernicus Programme (EU/ESA), hosted by AWS Open Data |
| Bucket | `s3://copernicus-dem-30m/` (eu-central-1), public, no credentials |
| HTTPS | `https://copernicus-dem-30m.s3.amazonaws.com/<name>/<name>.tif` |
| Tile naming | `Copernicus_DSM_COG_10_{N\|S}{lat:02}_00_{E\|W}{lon:03}_00_DEM` (south-west corner, floor of coordinate) |
| Example | `Copernicus_DSM_COG_10_N47_00_E009_00_DEM` covers lat 47–48°, lon 9–10° |
| Format | Cloud Optimized GeoTIFF, Float32, DEFLATE + predictor 3, internal 1024² tiles, overviews (½, ¼, ⅛) |
| Size | 3600 × 3600 px for lat 0–50° (1″ spacing); longitude spacing grows above 50° (see readme) |
| Vertical datum | EGM2008 geoid, metres |
| Horizontal CRS | WGS84 (EPSG:4326) |
| Tile list | `https://copernicus-dem-30m.s3.amazonaws.com/tileList.txt` |
| Docs | `https://copernicus-dem-30m.s3.amazonaws.com/readme.html` |

**Important notes**

- The dataset is a **Digital Surface Model** (includes vegetation and buildings).
  Forests appear as slight bumps; acceptable for this project.
- Ocean areas have **no tile** → treat missing tiles (HTTP 404/403) as elevation 0 m.
- Some tiles are not public in GLO-30 (a few countries); the adapter MUST surface
  `ElevationDataUnavailableError` (optionally fall back to GLO-90 later, see open questions).
- The east and south shared rows/columns were removed in the COG version. The adapter
  MUST derive pixel geometry from the GeoTIFF's geo-transform (`ModelTiepoint` /
  `ModelPixelScale`, raster type) instead of hard-coding it.
- Read only the required window via HTTP range requests (`geotiff` `fromUrl` +
  `readRasters({ window })`); choose an overview level when down-sampling heavily.
- Cache: whole-tile download is ~20–50 MB; prefer caching **windows** keyed by
  `(tileId, overview, window)` or cache the raw tile on first use. M1 decision:
  cache **full tiles** on disk (simple, region-independent, small number of tiles per resort).

**Licence / attribution** (must be shown in the UI, FR-ATTR-001):

> © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under
> COPERNICUS by the European Union and ESA; all rights reserved.

Short UI form: “Elevation: Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus
Defence and Space GmbH 2014–2018, provided under COPERNICUS by the EU and ESA”.

## 2. OpenStreetMap via Overpass API (features) — M4

| Property | Value |
|----------|-------|
| Endpoint | `https://overpass-api.de/api/interpreter` (configurable; mirrors e.g. `overpass.kumi.systems`) |
| Licence | ODbL 1.0 – attribution “© OpenStreetMap contributors” |
| Usage policy | Max ~10 000 queries/day, ≤ 2 concurrent; send a descriptive `User-Agent`; cache results (NFR-CACHE-002) |

**Tags of interest**

| Feature | OSM selector |
|---------|--------------|
| Lifts | `way["aerialway"~"^(cable_car\|gondola\|mixed_lift\|chair_lift\|drag_lift\|t-bar\|j-bar\|platter\|rope_tow\|magic_carpet)$"]` |
| Lift stations | `node["aerialway"="station"]`, `way["aerialway"="station"]` |
| Pistes | `way["piste:type"]`, `relation["piste:type"]` with `piste:difficulty`, `piste:grooming` |
| Huts / gastronomy | `nwr["amenity"~"^(restaurant\|cafe\|bar\|pub)$"]`, `nwr["tourism"~"^(alpine_hut\|wilderness_hut)$"]`, `nwr["amenity"="shelter"]` |
| Forests | `nwr["landuse"="forest"]`, `nwr["natural"="wood"]` (multipolygons!) |
| Peaks (labels) | `node["natural"="peak"]` |

Exclude `aerialway=goods`, `zip_line`, `station` from the lift layer (stations are
used for markers only).

Query template (bbox order for Overpass is `south,west,north,east`):

```
[out:json][timeout:60];
(
  way["aerialway"]({{s}},{{w}},{{n}},{{e}});
  way["piste:type"]({{s}},{{w}},{{n}},{{e}});
  relation["piste:type"]({{s}},{{w}},{{n}},{{e}});
  nwr["tourism"~"^(alpine_hut|wilderness_hut)$"]({{s}},{{w}},{{n}},{{e}});
  nwr["amenity"~"^(restaurant|cafe|bar|pub|shelter)$"]({{s}},{{w}},{{n}},{{e}});
);
out geom;
```

Forests are queried separately (large responses).

## 3. 2D Map Texture — M2 (provider TBD)

Candidates (see [open-questions.md](open-questions.md#q1-texture-provider)):

| Provider | Licence | Notes |
|----------|---------|-------|
| OpenStreetMap standard tiles (`tile.openstreetmap.org`) | ODbL data, CC BY-SA tiles | Tile usage policy forbids heavy/bulk use; OK for low-volume dev with caching + User-Agent; not for production scale |
| OpenTopoMap | CC BY-SA 3.0 | Topographic style, contour lines, fits mountains well; low volume only |
| OpenSnowMap pistes overlay (`tiles.opensnowmap.org/pistes`) | CC BY-SA | Transparent piste overlay to combine with a base map |
| EOX Sentinel-2 cloudless 2016 | CC BY 4.0 | Satellite imagery (10 m). Newer years are CC BY-NC-SA |
| Self-rendered tiles from OSM data | ODbL | Most flexible; more effort |

Texture creation: backend fetches the XYZ tiles at a zoom level matching the grid
resolution, stitches and reprojects (Web Mercator → equirectangular bbox) into one
image, caches it, serves it as PNG/WebP (`GET /api/v1/texture`).

## Default Region

Derived from OSM aerialway extents (Damüls, Mellau, Faschina; lifts span
lat 47.266–47.348, lon 9.855–9.910) plus margin.

```ts
export const DAMUELS_MELLAU = {
  id: 'damuels-mellau',
  name: 'Damüls-Mellau',
  bbox: { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.360 },
};
```

- Approx. 7.5 km × 11.7 km ≈ 88 km², elevation ~690 m (Mellau) to ~2,090 m (Damülser Mittagsspitze).
- Single DEM tile: `N47_00_E009_00`.
- Native grid ≈ 360 × 378 samples (1″ spacing).
