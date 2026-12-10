# ADR-0001: Hexagonal Architecture in Backend and Frontend

- **Status:** accepted
- **Date:** 2026-12-10

## Context
Several parts are expected to be swapped over time: region selection (hard-coded → 2D map),
data sources (GLO-30, maybe GLO-90, different texture providers), caching strategy, and
potentially the renderer. The core logic (grid math, projection, mesh generation) should be
testable without network, WebGL or HTTP server.

## Decision
Both apps use ports & adapters with layers `domain` → `application` (ports + use cases) →
`adapters` (in/out), plus a composition root in `main.ts`. Manual constructor injection.
Import boundaries are enforced by ESLint.

## Consequences
- + Hard-coded region provider can be replaced by a map picker without touching use cases.
- + Domain fully unit-testable with Vitest; adapters tested with fixtures.
- − More files/indirection than a simple app; accepted for maintainability.
- Three.js types must not leak into the frontend domain; the domain produces plain typed arrays.

## Alternatives Considered
- Layered MVC / feature folders: less ceremony, but data sources and UI would couple to logic.
- Hexagonal only in backend: frontend contains significant logic (projection, mesh, camera rules).
