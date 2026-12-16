# ADR-0032: Estimated Run Difficulty in the Frontend Layer Build

- **Status:** accepted
- **Date:** 2026-12-16

## Context
Many downhill runs in OSM have no `piste:difficulty`, most often areas mapped next to a centre line that carries
it, sometimes short pieces or links. They were drawn in the `unknown` colour (Q11). Their difficulty can be
estimated from the other runs and from the terrain gradient, which needs the elevation of the shown terrain.

## Decision
The frontend estimates the missing difficulties (`withEstimatedDifficulties`, see 06-rendering "Estimated
difficulty") in the runs layer build, where the terrain model is at hand and which runs in the geometry worker
(ADR-0021). It sees all runs of the ski area; the shown categories are picked afterwards. An estimate sets
`difficulty` and marks it in `SkiRun.difficultyEstimate`, so colours, ranking and the details panel work
unchanged; the panel says "(estimated)". The API and the stored OpenSkiData import stay as mapped.

## Consequences
- No extra terrain work in the backend; the estimate follows the terrain that is shown (finer sources where
  available, ADR-0022).
- The estimate is recomputed with every build of the runs layer (also when categories are switched); it takes
  milliseconds for a large ski area.
- The ski-area card (FR-SEARCH-013) counts estimated runs with their difficulty: `OpenSkiAreaUseCase` estimates
  again on the main thread and adds their computed lengths to OpenSkiData's. Other consumers of
  `RegionData.skiFeatures` (forest aisles, transport) do not need a difficulty.
- Estimated runs look like mapped ones on the map (maintainer, 2026-12-16).

## Alternatives Considered
- Backend, in `GetSkiAreaFeaturesUseCase` or the import: would need the DEM for every ski area on the features
  request (or all of Europe at import) and duplicate the terrain sampling of the frontend.
- In `RunLayer` (application) before the build: the terrain model is not available there yet, since layers load in
  parallel with the terrain.
- Drawing estimated runs differently (e.g. hatched or paler): rejected by the maintainer; the estimate is visible in
  the details panel only.
