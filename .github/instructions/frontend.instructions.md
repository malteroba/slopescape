---
applyTo: 'apps/frontend/**'
---

# Frontend (Vite, Three.js)

- Specs: `specs/02-architecture.md` (frontend ports), `specs/03-domain-model.md`
  (frontend domain), `specs/06-rendering.md`.
- Layout: `src/domain`, `src/application/{usecases,ports,services}`,
  `src/adapters/{in/ui,in/region,in/search,out/http,out/three,out/dom}`,
  `src/main.ts`.
- Only `src/adapters/out/three/**` may import `three` or `three/examples/*`. No
  2D map library (ADR-0007).
- Region selection is a driving action: selectors (hard-coded, URL, ski-area
  search) call `SelectRegionUseCase.execute`. Domain builds geometry as plain
  typed arrays (`TerrainModel`); the Three adapter wraps them in
  `BufferGeometry`.
- Scene coordinates: metres, origin at bbox centre, x = east, y = up, z = south
  (ADR-0005).
- Camera: `OrbitControls` with damping, `zoomToCursor`, limits and terrain
  collision as specified. Render on demand where possible; dispose
  geometries/materials/textures when replacing a region.
- Use `VITE_API_BASE_URL` for the backend URL; dev server proxies `/api`.
- Plain TypeScript + DOM for UI (no UI framework unless decided in an ADR).
- Always show data attributions (`FR-ATTR-001`).
