# SlopeScape – Specifications

This folder is the single source of truth for **what** SlopeScape does and **why**.
Code must follow these specs; if code and spec disagree, either fix the code or
update the spec (and, for architectural changes, add an ADR) in the same change.

## Index

| File | Content |
|------|---------|
| [00-vision.md](00-vision.md) | Product vision, goals, non-goals |
| [01-requirements.md](01-requirements.md) | Functional & non-functional requirements with stable IDs |
| [02-architecture.md](02-architecture.md) | Hexagonal architecture, repo layout, dependency rules |
| [03-domain-model.md](03-domain-model.md) | Domain entities, value objects, invariants |
| [04-api.md](04-api.md) | HTTP API contract and binary terrain format |
| [05-data-sources.md](05-data-sources.md) | Mapterhorn, Copernicus DEM, OpenStreetMap, OpenSkiData, textures, weather, licensing & attribution |
| [06-rendering.md](06-rendering.md) | Three.js scene, coordinate system, camera controls |
| [07-roadmap.md](07-roadmap.md) | Milestones and acceptance criteria |
| [08-testing.md](08-testing.md) | Test strategy (Vitest) |
| [09-deployment.md](09-deployment.md) | Docker image, own server, go-live checklist |
| [10-configuration.md](10-configuration.md) | All environment variables with their defaults |
| [glossary.md](glossary.md) | Domain terminology |
| [open-questions.md](open-questions.md) | Unresolved decisions |
| [adr/](adr/) | Architecture Decision Records |

## Conventions

- Language: English.
- Requirements use IDs like `FR-TERRAIN-001` / `NFR-PERF-001`. IDs are never reused.
- Requirement keywords follow RFC 2119 (**MUST**, **SHOULD**, **MAY**).
- ADRs are numbered sequentially (`adr/NNNN-title.md`) and are immutable once
  accepted; superseding decisions get a new ADR.
- Status markers in the roadmap: `planned`, `in-progress`, `done`.
