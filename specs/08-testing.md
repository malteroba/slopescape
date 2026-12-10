# Testing Strategy

Tool: **Vitest** only (unit + integration). No E2E framework for now.

## Test Pyramid

| Layer | What | How |
|-------|------|-----|
| Domain (both apps) | Value-object invariants, grid math, projection, mesh generation, palette | Pure unit tests, no mocks needed. Highest coverage target (≥ 90 % lines). |
| Application | Use case orchestration, caching decisions, error propagation | Unit tests with **hand-written in-memory fakes** of driven ports (no mocking libraries for ports). |
| Adapters out | Copernicus reader, OpenSkiData stream parser, Overpass client, file cache | Integration tests against **local fixtures** (small GeoTIFF clipped from a real tile, a few OpenSkiData features incl. one invalid, recorded Overpass JSON incl. a 502 response). No network access in tests. |
| Adapters in | Fastify routes | `fastify.inject()` with fake use cases; assert status codes, headers, problem+json. |
| Contracts | Binary codec | Round-trip & malformed-input tests. |
| Three.js adapter | Geometry conversion | Test the pure conversion functions; no WebGL rendering in tests. |

## Conventions

- Test files next to the code: `foo.ts` → `foo.test.ts`.
- Fixtures in `apps/<app>/test/fixtures/`. Keep fixtures small (< 500 kB); document their origin in a `README.md` next to them.
- Fakes live in `apps/<app>/test/fakes/` and implement the port interfaces.
- Tests must be deterministic: inject `Clock`, use seeded randomness.
- Frontend tests run in `environment: 'node'` by default; use `happy-dom` only for DOM adapters.
- `npm test` runs all workspaces; `npm test -w apps/backend` runs one.
