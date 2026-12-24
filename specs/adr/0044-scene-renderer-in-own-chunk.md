# ADR-0044: Scene Renderer in a Chunk of Its Own

- **Status:** accepted
- **Date:** 2026-12-24

## Context
The entry bundle of the frontend was 914 kB (257 kB gzip), about two thirds of it Three.js with the scene
renderer (only the map of ski areas with Leaflet was already a chunk of its own, ADR-0039). The start screen, the search and the ski-area card need none of it, but waited for all of it to download
and run before the app could start. Only the adapters in `adapters/out/three/` import Three.js.

## Decision
`main.ts` loads `ThreeSceneRenderer` with `import()` and hands it to `LazySceneRenderer`, an adapter of the
`SceneRenderer` port that starts loading at once (in parallel with the page start and the first data requests) and
passes calls made before the renderer is there on in their order. `SceneRenderer.showTerrain` may return a promise
that resolves once the terrain is shown; `RegionLoader` awaits it before it ends its status (the new `model` step,
"Building 3D model…"), so the status line stays until the terrain is really visible, and a renderer that cannot be
loaded (e.g. no WebGL) is reported like a failed terrain load.

## Consequences
- + Entry chunk about 200 kB plus 100 kB shared code (about 100 kB gzip together) instead of 914 kB; Three.js with
  the renderer (618 kB) loads in parallel.
- + No change for the application layer apart from the awaited `showTerrain`.
- − Calls before the renderer is there are deferred; `selectBusStop` answers `undefined` then (nothing is shown yet).

## Alternatives Considered
- Load the renderer only when the first ski area opens: the start screen would not need it at all, but opening the
  first ski area would wait for the download on top of its data.
- `manualChunks` for Three.js alone: a separate file, but still loaded before the app starts.
