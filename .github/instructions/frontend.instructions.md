---
applyTo: 'apps/frontend/**'
---

# Frontend (Vite, Three.js)

- Specs: `specs/02-architecture.md` (frontend ports), `specs/03-domain-model.md`
  (frontend domain), `specs/06-rendering.md`.
- Layout: `src/domain/<topic>` (folders and their order in
  `specs/03-domain-model.md`), `src/application/{usecases,ports,services}`,
  `src/application/layers` (one `MapLayer` per map layer),
  `src/adapters/{in/ui,in/url,out/http,out/three,out/dom,out/canvas,out/storage,out/url,out/worker}`,
  `src/main.ts` with the `src/*-composition.ts` files it wires the app from.
- Only `src/adapters/out/three/**` may import `three` or `three/examples/*`.
  Leaflet is only for the map of ski areas, in `DomSkiAreaMap` and its layers,
  loaded on demand (ADR-0039).
- Region selection is a driving action: `UrlRegionSelector` (deep link,
  back/forward, search selection, start-screen tiles) calls
  `OpenSkiAreaUseCase`, `SelectRegionUseCase` (`?bbox=`),
  `ShowSkiAreaListUseCase` (`?view=ski-areas`) or `ShowWelcomeUseCase`. Domain
  builds geometry as plain typed arrays (`TerrainModel`); the Three adapter
  wraps them in `BufferGeometry`.
- Scene coordinates: metres, origin at bbox centre, x = east, y = up, z = south
  (ADR-0005).
- Camera: `OrbitControls` with damping, `zoomToCursor`, limits and terrain
  collision as specified. Render on demand where possible; dispose
  geometries/materials/textures when replacing a region.
- Use `VITE_API_BASE_URL` for the backend URL; dev server proxies `/api/` and
  `/legal/`.
- Plain TypeScript + DOM for UI (no UI framework unless decided in an ADR).
- Always show data attributions (`FR-ATTR-001`).
