# ADR-0002: TypeScript Monorepo with npm Workspaces

- **Status:** accepted
- **Date:** 2026-12-10

## Context
Frontend must be TypeScript (Three.js). A shared wire contract (binary terrain format) is
needed on both sides.

## Decision
Single repository with npm workspaces: `apps/backend` (Node.js 24, Fastify),
`apps/frontend` (Vite), `packages/contracts` (DTOs + codec). ESM only, `strict` TS.

## Consequences
- + One language, one toolchain, shared contract with compile-time safety.
- + `geotiff.js` provides COG range reading in Node.
- − Fewer geospatial libraries than Python/GDAL; reprojection for textures (M2) must be
  implemented manually or with `proj4`.

## Alternatives Considered
- Python/FastAPI + GDAL: strongest geo tooling, but two languages and duplicated contracts.
- Kotlin/Spring + GeoTools: heavy for this scope.
