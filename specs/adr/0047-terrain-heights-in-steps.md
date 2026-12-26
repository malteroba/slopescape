# ADR-0047: Terrain Heights in Steps of 10 cm

- **Status:** accepted
- **Date:** 2026-12-25

## Context
The terrain was sent as Float32 heights ([ADR-0004](0004-server-side-terrain-processing.md)). Their lower bits look random and
hardly compress: 2.9 MB for Damüls-Mellau and 2.8 MB for Ski Arlberg (1024 grid, brotli). That is the largest download of a
region, about 2.3 s at 10 Mbit/s.

The heights are not that precise. Mapterhorn rounds them to 25 cm at zoom 13 and 50 cm at zoom 12, the zooms read for these
regions, and the low-poly mesh may deviate from the grid by 4 m ([ADR-0023](0023-low-poly-terrain-mesh.md)).

Measured on 2026-12-25 (1024 grid, brotli as the server uses it):

| Heights | Damüls-Mellau | Ski Arlberg | Height error | Slope error (max) |
|---|---|---|---|---|
| Float32, as before | 2.90 MB | 2.80 MB | – | – |
| Float32 bits, predicted | 1.75 MB | 1.72 MB | none | none |
| Steps of 1 cm, predicted | 1.05 MB | 1.09 MB | 0.5 cm | 0.03° |
| Steps of 10 cm, predicted | 0.65 MB | 0.72 MB | 5 cm | 0.3° |

## Decision
Terrain format v2: heights as 16-bit multiples of 10 cm above the lowest one, stored as differences to a prediction from the
neighbours, low and high bytes apart ([04 – API](../04-api.md#get-apiv1terrain)). The usual HTTP compression does the rest. The
step is in the header, so the decoder does not depend on it. The backend still caches exact heights.

## Consequences
- + About a quarter of the download.
- + 16 bits are enough for 6,553 m between the lowest and the highest point of a region.
- − The low-poly mesh is cut differently in places. It is chosen by the largest error, so tiny height differences change which
  samples become corners. It keeps the same accuracy; with 1 cm nearly all triangles stay the same.
- − Terrain responses of the old format are of no use to the new frontend. It names the format in the URL, so it does not get
  them from the browser cache.

## Alternatives Considered
- **Steps of 1 cm:** nearly the same picture as before, but 50 to 60 % larger and more than 16 bits for most regions.
- **Exact Float32 with prediction:** keeps digits the sources do not have, at more than twice the size.
- **Float16:** steps of 1 to 2 m at these heights.
- **Images (Terrarium, WebP):** not measured; they need decoding through a canvas in the browser.
