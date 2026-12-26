# ADR-0045: Pool of Geometry Workers

- **Status:** accepted; terrain light shared between the workers since 2026-12-26 (see "Terrain Light in Strips")
- **Date:** 2026-12-24

## Context
All map layers were built by one worker, one after another, the runs last so that they did not hold up the others
(ADR-0021). The runs are what the map is about and take longest. Measured in Chromium without a GPU (4 cores,
2026-12-24): the terrain of Ski Arlberg was visible after about 1.7 s, its runs after 10 to 12 s.

The order of the builds was also the drawing order: surfaces and lines lie at the same height, and what was shown later
covered what was there. With builds in parallel that would be random, e.g. roads over runs.

The ground and the land cover (ADR-0024, ADR-0042) were computed and drawn on the main thread right after the terrain was
shown. The page froze for 1.7 to 2 s, and no worker got a new job meanwhile.

## Decision
- **Pool with one queue:** `WorkerLayerGeometryBuilder` takes several workers. Each runs one job at a time; a free one takes
  the oldest urgent job, else the oldest one. The terrain is posted once per model and worker.
- **Urgent jobs:** layers with `MapLayer.urgent` (lifts, runs), the terrain mesh and the run difficulties, which the runs
  wait for. The other layers start in the order of `main.ts`; the terrain light still comes last.
- **Ground and land cover in the pool too:** port `SurfaceBuilder` with two urgent jobs, the bare ground of the low-poly
  terrain (a placeholder until the land cover is there) and the land cover with the ground below it. The worker draws the
  texture itself (`CanvasLandCoverRasterizer` on an `OffscreenCanvas`) and hands the `ImageBitmap` over.
- **Two or three workers:** `navigator.hardwareConcurrency` − 1, at least 2, at most 3. With two, the quick layers
  need not wait for the runs. More than three gain little, as the runs are one job.
- **Drawing order by layer:** `SceneRenderer.showLayer` gets the place of the layer in `main.ts` as `drawOrder`; each
  layer has its own range of render orders. A layer shown again (e.g. after switching it) keeps its place, too.

## Consequences
- + Measured in Chromium without a GPU (4 cores, 3 workers, medians of 3 loads, times since opening the page):

  | | Damüls-Mellau before | after | Ski Arlberg before | after |
  |---|---|---|---|---|
  | Runs built | 6.7 s | 3.1 s | 9.7 s | 4.7 s |
  | All layers built | 6.7 s | 4.4 s | 9.7 s | 5.8 s |
  | Longest freeze of the page | 1.7 s | 0.4 s | 2.0 s | 0.5 s |
  | Land cover drawn | 2.7 s | 3.1 s | 3.1 s | 4.0 s |

- − The land cover shows 0.4 to 0.8 s later, as it shares the cores with the layers. The bare ground is there before.
- + The drawing order no longer depends on timing.
- − The terrain is copied to every worker (≈ 10 to 30 MB each on desktops, a quarter on phones; 15 to 30 ms per copy).
- − The jobs compete for cores and memory bandwidth, so a single build takes longer than alone.

## Terrain Light in Strips (2026-12-26)
The light (ADR-0040) starts when all layers are done, so one worker baked it while the others were idle. Every cell depends
on the heights only. `bake` therefore queues one strip of rows per worker (`buildTerrainLightStrip`) and joins them
(`joinTerrainLight`); the result is the same to the byte. The terrain is posted without colours and texture coordinates,
which only the renderer needs.

Together with cheaper inner loops (terrain height lookup, clipping at the terrain triangles, regions with an edge index,
fewer boulder candidates; all with identical geometry), measured as above but with the map of 2026-12-26:

| | Damüls-Mellau before | after | Ski Arlberg before | after |
|---|---|---|---|---|
| Runs built | 3.1 s | 2.5 s | 5.3 s | 4.2 s |
| All layers built | 4.2 s | 3.8 s | 6.4 s | 6.1 s |
| Light baked | 5.2 s | 4.1 s | 7.4 s | 6.4 s |

## Alternatives Considered
- **`SharedArrayBuffer` for the terrain:** no copies, but needs cross-origin isolation headers, which would affect the
  images other servers deliver.
- **One worker with the runs first:** the other layers would wait 1 to 2 s for them.
- **Drawing the land cover in a worker of its own:** one more copy of the terrain, for the same cores.
- **Splitting the runs into several jobs:** possible later; overlapping areas and bands of a colour share one surface.
