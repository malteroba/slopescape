# ADR-0009: Single Docker Image, Backend Serves the Frontend

- **Status:** accepted
- **Date:** 2026-12-11

## Context
The first deployment needs one artefact that runs anywhere Docker runs. The frontend is a static
Vite build; the backend is a Fastify process with a disk cache (DEM tiles, map tiles, textures,
ski-area catalog).

## Decision
One multi-stage `Dockerfile` in the repository root builds both apps. The runtime image contains
only Node, the backend bundle, the backend's production dependencies and the built frontend. When
`STATIC_DIR` is set, the backend serves the frontend under `/` via `@fastify/static`
(inbound HTTP adapter `static-files.ts`); the API stays under `/api/v1`. The cache lives in the
volume `/data`.

## Consequences
- Same origin for UI and API: no CORS, no `VITE_API_BASE_URL`, no reverse proxy needed.
- Frontend and backend are always deployed in matching versions (shared contracts).
- Static files are served by Node instead of a dedicated web server – fine for the expected load;
  a CDN or reverse proxy can be put in front later (hashed assets are `immutable`).
- Scaling frontend and backend independently is not possible; not needed now.
- The single root `package-lock.json` stays; the image installs only the backend's runtime
  dependencies (`npm ci --omit=dev --workspace apps/backend`).

## Alternatives Considered
- **Two images (nginx + Node):** more moving parts and CORS or proxy config for no benefit yet.
- **nginx and Node in one image:** needs a process supervisor; against the one-process-per-container
  convention.
