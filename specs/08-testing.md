# Testing Strategy

Tool: **Vitest** only (unit + integration). No E2E framework for now.

## Test Pyramid

| Layer | What | How |
|-------|------|-----|
| Domain (both apps) | Value-object invariants, grid math, projection, mesh generation, palette | Pure unit tests, no mocks needed. Highest coverage target (≥ 90 % lines). |
| Application | Use case orchestration, caching decisions, error propagation | Unit tests with **hand-written in-memory fakes** of driven ports (no mocking libraries for ports). |
| Adapters out | Copernicus reader, OpenSkiData stream parser, Overpass client, file cache | Integration tests against small **synthetic data built in the test**: GeoTIFFs from `writeArrayBuffer` (a GLO-30 tile), Mapterhorn tiles as lossless WebP encoded with `sharp`, a few OpenSkiData features incl. an invalid one, Overpass answers incl. error responses, answers and files of the measuring networks; the SQLite adapters on a database in memory with the real migrations. No network access in tests. |
| Adapters in | Fastify routes | `fastify.inject()` with fake use cases; assert status codes, headers, problem+json. |
| Contracts | Binary codec | Round-trip & malformed-input tests. |
| Three.js adapter | Geometry conversion, camera, selection, scene objects | Test the pure conversion functions and the parts of the renderer that need no WebGL context (happy-dom); no WebGL rendering in tests. |

## Conventions

- Tests live in `test/`, mirroring the `src/` structure: `apps/backend/src/adapters/in/http/server.ts` → `apps/backend/test/adapters/in/http/server.test.ts`. No test files under `src/` (enforced by `test/architecture/test-layout.test.ts`).
- Imports in tests: `@/` → `src/`, `~/` → `test/` (e.g. `~/fakes/...`). `packages/contracts` has no aliases and uses `../src/...`.
- Prefer data built in the test. Files, where needed, go to `apps/<app>/test/fixtures/` (none so far); keep them small (< 500 kB); document their origin in a `README.md` next to them.
- Fakes live in `apps/<app>/test/fakes/` and implement the port interfaces.
- Tests must be deterministic: inject the time source (a `now` function in adapters, a `Clock` port once the core needs time) and use seeded randomness.
- Frontend tests run in `environment: 'node'` by default; use `happy-dom` only for DOM adapters.
- `npm test` runs all Vitest projects (root `vitest.config.ts` → `test.projects`); `npx vitest run --project backend` runs one (`contracts`, `backend`, `frontend`, `architecture`).
- Architecture tests (`test/architecture/`) lint deliberately violating virtual files with the ESLint API and assert the boundary rules in `eslint.config.mjs` still fire. They switch off the rules with type information, as a virtual file belongs to no tsconfig.
