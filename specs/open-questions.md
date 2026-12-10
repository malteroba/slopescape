# Open Questions

Resolve before starting the milestone in brackets. When resolved, move the answer
into the relevant spec (and an ADR if architectural) and mark the question as resolved here.

## Q1 ~~Texture provider~~ → resolved (R10) {#q1-texture-provider}
Options are documented in [05-data-sources.md §3](05-data-sources.md).

## Q2 ~~2D map library~~ → resolved (R9)

## Q3 Deployment target [later]
Local only, Docker, or a hosted service? Influences cache storage and rate limiting.

## Q4 Missing GLO-30 tiles [later]
Fall back to GLO-90 automatically, or fail with an error? (Not relevant for Austria.)

## Q5 Tree rendering fidelity [M5]
Low-poly instanced meshes vs. billboards/impostors; target tree count.

## Resolved

| ID | Question | Decision |
|----|----------|----------|
| R1 | Where does data processing happen? | Backend fetches, clips, caches; frontend renders (ADR-0004). |
| R2 | Tech stack? | TypeScript everywhere: Fastify backend, Vite frontend, npm workspaces (ADR-0002). |
| R3 | Hexagonal scope? | Both backend and frontend (ADR-0001). |
| R4 | Initial region? | Damüls-Mellau, AT. |
| R5 | DEM source? | Copernicus GLO-30 via AWS Open Data (ADR-0003). |
| R6 | Caching? | File-system cache on disk. |
| R7 | Tests? | Vitest only. |
| R8 | Documentation language? | English. |
| R9 | 2D map library? | Leaflet, isolated in one inbound adapter (ADR-0006). |
| R10 | Textures in M2? | Default `basemap-ortho` (inside Austria) else `s2cloudless-2016`, optional `opensnowmap` overlay; generated `slope` and `hypsometric`. |
