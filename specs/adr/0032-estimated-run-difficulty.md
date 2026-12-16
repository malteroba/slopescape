# ADR-0032: Estimated Run Difficulty in the Geometry Worker

- **Status:** accepted
- **Date:** 2026-12-16

## Context
Many downhill runs in OSM have no `piste:difficulty`, most often areas mapped next to a centre line that carries
it, sometimes short pieces or links. They were drawn in the `unknown` colour (Q11). Their difficulty can be
estimated from the other runs and from the terrain gradient, which needs the elevation of the shown terrain.

## Decision
The frontend estimates the missing difficulties (`withEstimatedDifficulties`, see 06-rendering "Estimated
difficulty") once per region selection in the geometry worker (ADR-0021), on the terrain model posted there for the
layers: a `RunDifficultyEstimator` job queued like a layer build. `RegionData.skiFeaturesOnTerrain()` waits for the
terrain (handed over by the `RegionLoader`) and caches the result, so the runs layer and the ski-area card use the
same finished runs. It sees all runs of the ski area; the shown categories are picked afterwards. An estimate sets
`difficulty` and marks it in `SkiRun.difficultyEstimate`, so colours, ranking and the details panel work
unchanged; the panel says "(estimated)". The API and the stored OpenSkiData import stay as mapped.

## Consequences
- No extra terrain work in the backend; the estimate follows the terrain that is shown (finer sources where
  available, ADR-0022).
- The estimate runs once per selection, also when categories are switched (1–7 ms, well under 1 % of the runs build), off
  the main thread. The runs layer's data now waits for the terrain (its build did anyway).
- The ski-area card (FR-SEARCH-013) counts estimated runs with their difficulty: `OpenSkiAreaUseCase` measures the
  estimated runs and adds their lengths to OpenSkiData's. Other consumers of
  `RegionData.skiFeatures` (forest aisles, transport) do not need a difficulty.
- Estimated runs look like mapped ones on the map (maintainer, 2026-12-16).

## Alternatives Considered
- Backend, in `GetSkiAreaFeaturesUseCase` or the import: would need the DEM for every ski area on the features
  request (or all of Europe at import) and duplicate the terrain sampling of the frontend.
- Inside the runs layer build: no extra job, but recomputed on every category switch, and the card would have to
  estimate again on the main thread (the first version of this change).
- Drawing estimated runs differently (e.g. hatched or paler): rejected by the maintainer; the estimate is visible in
  the details panel only.
