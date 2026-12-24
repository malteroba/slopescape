# ADR-0045: Pool of Geometry Workers

- **Status:** accepted
- **Date:** 2026-12-24

## Context
All map layers were built by one worker, one after another, the runs last so that they did not hold up the others
(ADR-0021). The runs are what the map is about and take longest. Measured in Chromium without a GPU (4 cores,
2026-12-24): the terrain of Ski Arlberg was visible after about 1.7 s, its runs after 10 to 12 s.

The order of the builds was also the drawing order: surfaces and lines lie at the same height, and what was shown later
covered what was there. With builds in parallel that would be random, e.g. roads over runs.

## Decision
- **Pool with one queue:** `WorkerLayerGeometryBuilder` takes several workers. Each runs one job at a time; a free one takes
  the oldest urgent job, else the oldest one. The terrain is posted once per model and worker.
- **Urgent jobs:** layers with `MapLayer.urgent` (lifts, runs), the terrain mesh and the run difficulties, which the runs
  wait for. The other layers start in the order of `main.ts`; the terrain light still comes last.
- **Two or three workers:** `navigator.hardwareConcurrency` − 1, at least 2, at most 3. With two, the quick layers
  need not wait for the runs. More than three gain little, as the runs are one job.
- **Drawing order by layer:** `SceneRenderer.showLayer` gets the place of the layer in `main.ts` as `drawOrder`; each
  layer has its own range of render orders. A layer shown again (e.g. after switching it) keeps its place, too.

## Consequences
- + The runs and the last layer show earlier, see the measurements in the pull request.
- + The drawing order no longer depends on timing.
- − The terrain is copied to every worker (≈ 10 to 30 MB each on desktops, a quarter on phones; 15 to 30 ms per copy).
- − The jobs compete for cores and memory bandwidth, so a single build takes longer than alone.

## Alternatives Considered
- **`SharedArrayBuffer` for the terrain:** no copies, but needs cross-origin isolation headers, which would affect the
  images other servers deliver.
- **One worker with the runs first:** the other layers would wait 1 to 2 s for them.
- **Splitting the runs into several jobs:** possible later; overlapping areas and bands of a colour share one surface.
