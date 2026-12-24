# ADR-0046: Mapterhorn as the First Elevation Source

- **Status:** accepted
- **Date:** 2026-12-24

## Context
[ADR-0022](0022-finer-regional-elevation-sources.md) puts finer national models in front of GLO-30, one adapter per country.
Only Austria (BEV ALS-DTM) had one. A region got the finer model only if it was covered completely, so 14 Austrian ski areas
stayed on GLO-30 because of small gaps at the border, among them Ski Arlberg with 0.8 % missing. Every further country would
have needed its own adapter, projection and tile scheme, and regions across a border a way to mix models.

[Mapterhorn](https://mapterhorn.com/) merges the open models of many countries, including the BEV's, into one worldwide tile set
and blends the seams (see [05-data-sources.md §1a](../05-data-sources.md)). Compared on 2026-12-24:

- With the BEV model on our grids (Damüls, Obertauern, Arlberg): 90 % of the samples differ by less than 1 m, summits by less
  than 1 m, except by 2 m in Damüls at a zoom coarser than the grid.
- With GLO-30 where Mapterhorn has nothing finer (Sun Peaks, Perisher, Bansko): the same heights, no shift.
- No visible step across the border at Ischgl/Samnaun or where 2 m data meets GLO-30 at Lake Louise.
- Highest zoom at up to 14 of the largest ski areas per country (330): 0.5–10 m data in the Alps, Scandinavia, Spain, New Zealand,
  the USA and most of Canada.

## Decision
- **`MapterhornElevationSource`** is the first source, GLO-30 stays the last: `ELEVATION_SOURCES` defaults to
  `mapterhorn,copernicus-glo30`. The BEV adapter, `CogRangeSource`, `LAEA_EUROPE` and `BEV_ALS_DTM_URL` are removed.
- **Zoom:** the coarsest one whose pixels are at most as large as the grid spacing. Tiles missing there are filled from
  lower zooms, which hold the same model at a lower resolution. Where only coarser tiles exist, the source returns a grid with
  fewer samples instead of an interpolated one, so the cached grid carries its size.
- **We still do not mix sources ourselves.** Mapterhorn is one source; the blending happens there.
- **An outage must not make a region coarse for long.** A source that cannot be read throws `ElevationDataUnavailableError`,
  while `undefined` still means "not covered". The use case then serves the expired grid of that source, or else the next
  source, and keeps this provisional grid for 10 minutes, also in the browser.
- **Tiles expire** with `TERRAIN_CACHE_DAYS`, because their URL carries no version.
- **Japan is left out** until it is clear whether using its survey data needs an approval of our own.

## Consequences
- + Fine terrain in most countries with ski areas, and across borders, with one adapter.
- + Less code: no range requests, block cache or ellipsoidal projection.
- − We depend on a small project without guaranteed availability. Copernicus covers outages; the tiles may also be hosted by
  ourselves (`MAPTERHORN_URL`).
- − The tiles do not tell which model they come from: the credit is a link to the whole list, and the vertical datum is only
  known as "national height systems".
- − New national data arrives only when Mapterhorn takes it over.
- − During an outage a new region waits up to about 20 s for the attempts before GLO-30 answers.
- Measured 2026-12-24 for a larger grid (Node, 4-core server, empty cache; Damüls 10 × 12 km / Arlberg 17 × 21 km), which stays at
  1024 (512 on phones):

  | Grid | Spacing | Mapterhorn tiles | Grid read | Download (gzip) | Model and mesh in the browser | Triangles |
  |---|---|---|---|---|---|---|
  | 512 | 24 / 42 m | 1.3 / 3.1 MB | 0.4 / 0.3 s | 0.7 / 0.7 MB | 0.7 / 1.1 s | 91 k / 194 k |
  | 1024 | 12 / 21 m | 2.4 / 3.1 MB | 0.3 / 0.3 s | 2.9 / 2.8 MB | 1.7 / 2.4 s | 157 k / 330 k |
  | 2048 | 6 / 10 m | 8.6 / 7.6 MB | 3.6 / 0.8 s | 11.6 / 11.2 MB | 4.1 / 6.5 s | 234 k / 553 k |
  | 4096 | 3 / 5 m | 29 / 23 MB | 11 / 3.8 s | 46 / 45 MB | 8.1 s / – | 307 k / – |

  The mesh may deviate from the grid by 4 m (`terrain.maxErrorM`), which limits the accuracy more than the grid does.

## Alternatives Considered
- **One adapter per country** (swissALTI3D, RGE ALTI, DGM1 Bavaria, …): full control and the newest data, but much more code, and
  border regions need our own blending.
- **Keep the BEV model in front of Mapterhorn:** the same data for Austria; two code paths without a visible gain.
- **Mapterhorn without a fallback:** simpler, but an outage would leave the app without any terrain.
- **Host the tiles ourselves:** independent, but hundreds of GB; possible later without a change in the code.
