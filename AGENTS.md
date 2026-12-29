# AGENTS.md

Instructions for AI coding agents (GitHub Copilot, Claude, Codex, JetBrains AI,
…) working on SlopeScape.

## Project

SlopeScape is a web app that renders an interactive 3D model of a real ski area
from free data: Mapterhorn and Copernicus DEM GLO-30 (elevation), OpenStreetMap
(map features), OpenSkiData (ski areas, lifts, runs), open aerial imagery and
weather data. Three.js frontend, Fastify backend, TypeScript everywhere,
hexagonal architecture in both apps.

## Source of Truth: `specs/`

**Read before you code:**

1. `specs/README.md` – index and conventions
2. `specs/02-architecture.md` – layers, ports, repo layout, dependency rules
3. `specs/07-roadmap.md` – current milestone and acceptance criteria
4. The spec file for the area you touch (domain model, API, data sources,
   rendering, testing)

Rules:

- Implement what the specs say. If a spec is ambiguous or missing, **ask the
  user**; do not invent product behaviour. Record new open questions in
  `specs/open-questions.md`.
- If you change behaviour, contracts or architecture, update the relevant spec
  **in the same change**. Architectural decisions need a new ADR in `specs/adr/`
  (copy `0000-template.md`).
- Reference requirement IDs (e.g. `FR-TERRAIN-002`) in commit messages and test
  names where useful.
- Update the milestone status in `specs/07-roadmap.md` when a milestone is
  completed.
- **Push back.** If a request contradicts established standards or terminology,
  the specs/ADRs, or is otherwise a bad idea, say so before implementing,
  explain why, and propose the better alternative. Let the user decide.

## Repository Layout

```
apps/backend/      Fastify API (domain, application, adapters, config, main.ts)
apps/frontend/     Vite + Three.js app (domain, application, adapters, main.ts)
packages/contracts DTO types + binary terrain codec shared by both apps
specs/             specifications, ADRs
.claude/skills/    procedures for recurring tasks, see its README.md
```

## Commands

Run from the repository root (npm workspaces):

| Task                     | Command                               |
| ------------------------ | ------------------------------------- |
| Install                  | `npm install`                         |
| Dev (backend + frontend) | `npm run dev`                         |
| All tests                | `npm test`                            |
| Tests of one workspace   | `npx vitest run --project backend`    |
| Single test file         | `npx vitest run path/to/file.test.ts` |
| Type check               | `npm run typecheck`                   |
| Lint                     | `npm run lint`                        |
| Unused code              | `npm run knip`                        |
| Format                   | `npm run format`                      |
| Docker image             | `docker build -t slopescape .`        |

CI (`.github/workflows/ci.yml`) runs format check, lint, Knip, typecheck, tests
and build on pushes to `main` and on pull requests.

Before finishing a task, run `npm run lint && npm run typecheck && npm test` (or
the narrowest subset covering your change) and fix failures you caused.

Conventions: tests live in `test/` mirroring `src/` (never in `src/`); import
aliases `@/` → `src/`, `~/` → `test/`; extensionless relative imports. Layer
rules are enforced by `eslint.config.mjs` (eslint-plugin-boundaries +
`no-restricted-imports`) and guarded by `test/architecture/`. ESLint also runs
the rules with type information (`recommendedTypeChecked`), e.g. against
promises nobody waits for; every TypeScript file must therefore belong to a
tsconfig.

Full check before finishing: `npx prettier --write <changed paths>`, then
`npm run format:check && npm run lint && npm run knip && npm run typecheck && npm test && npm run build`.
Knip (`knip.json`) reports files, dependencies and exports nobody uses: export a
value only if another file imports it. Exported types may be used in their own
file only. Vitest hides `console.log` unless run with `--silent=false`.

### Docs Check Before Every Pull Request

Every pull request brings the docs up to date with its change, in the same pull
request. Do this check last, on the finished diff, and again after later pushes
that change behaviour:

1. Search all docs, not only the spec you worked on, for what the change
   renames, replaces, removes or adds (names, variables, defaults, sources,
   paths, numbers):
   `git grep -niE "<old name>|<topic>" -- '*.md' '*.html' '.env*'`.
2. Go through the places that are easily missed: `specs/` including `README.md`,
   `glossary.md`, `open-questions.md` and `07-roadmap.md`; `README.md`,
   `apps/backend/README.md`, `AGENTS.md`, `.github/instructions/`,
   `.github/ISSUE_TEMPLATE/` (names of layers and settings, URL parameters),
   `examples/legal/`, and the data sources of the About dialog
   (`apps/frontend/index.html`).
3. If operators have to do something when updating (variables, network access,
   cache folders), describe it in `specs/09-deployment.md`.
4. Name the updated docs in the pull request description, or say that none
   needed a change.

## Working Agreements (with the maintainer)

- Reply in German (the maintainer writes German); code, specs and comments stay
  English. Keep answers short.
- In sessions where the maintainer can use git (local IDE or CLI): **never
  commit** (no `git commit`, no push); the maintainer reviews and commits.
  Remote sessions without that access (e.g. cloud agents) commit to their own
  branch and open a pull request for review.
- When a JetBrains IDE is connected via MCP, edit files through its tools
  (`apply_patch`, `replace_text_in_file`, `create_new_file`) so the IDE sees the
  changes; use the shell only for reading and running checks.
- Ask clarifying and design questions one at a time, with choices.
- Never stop the maintainer's running dev servers (ports 3000 and 5173).
- Temporary probe tests/scripts are fine during debugging but must be deleted
  before finishing.
- Current status and the next step: `specs/07-roadmap.md` (milestone marked
  `in-progress`; if there is none, the latest `done` milestones, the next one
  marked `planned` and "Later Ideas").

## Hexagonal Architecture – Non-negotiable Rules

```
adapters  ──▶  application (usecases, ports, services)  ──▶  domain
```

- `domain/` is pure TypeScript: **no** imports of Fastify, Three.js, geotiff,
  zod, `fs`, `fetch`, DOM, or anything from `application/` / `adapters/`. No
  I/O, no logging, no `Date.now()` (pass the time in, or add a `Clock` port once
  the core really needs it).
- `application/` depends only on `domain/` and port **interfaces**. `usecases/`:
  one class per use case with a single public `execute(...)`; no separate use
  case interface. `ports/`: driven port interfaces, injected via constructor.
  `services/`: logic/state shared by several use cases only.
- `adapters/` implement ports and map between external formats (HTTP, GeoTIFF,
  Overpass JSON, OpenSkiData GeoJSON, Three.js objects, DOM) and domain types.
  No business rules in adapters.
- Only the composition root (`main.ts` and the `*-composition.ts` files next to
  it) instantiates concrete adapters. No DI container, no singletons.
- `packages/contracts` contains wire-format types and codecs only. Never share
  domain types between apps via contracts; map DTO ⇄ domain in adapters.
- Frontend domain produces plain typed arrays (`Float32Array`, `Uint32Array`);
  only `adapters/out/three/` imports `three`. Leaflet draws the map of ski areas
  only and stays in its adapter `DomSkiAreaMap` with its layers (ADR-0039).

If a change seems to require breaking these rules, stop and ask.

## Code Style

- Use the skill `ponytail` (`.claude/skills/ponytail/SKILL.md`) for every coding
  task: the smallest change that fully solves it. The rules here on
  architecture, tests, specs and docs take precedence over it; none of them is
  skipped to keep a change small.
- TypeScript `strict`, ESM, no `any` (use `unknown` + narrowing). No default
  exports.
- Naming: `PascalCase` types/classes, `camelCase` functions/variables, files in
  `kebab-case.ts`. Ports are named after the capability (`ElevationSource`,
  `TerrainRepository`), adapters after technology + capability
  (`CopernicusElevationSource`, `HttpTerrainRepository`).
- Value objects are immutable and validated in a static `create` factory; throw
  typed domain errors.
- Units in names when ambiguous: `areaKm2`, `distanceM`, `elevationM`,
  `resolutionArcSec`.
- Coordinates: always `lon, lat` order (GeoJSON). Overpass expects
  `south,west,north,east` – convert only inside the Overpass adapter.
- Prefer pure functions; keep functions small. Comment only non-obvious math/geo
  logic.
- Configuration only via env vars parsed in `config/` (zod) with defaults;
  document every variable in `specs/10-configuration.md`.

## Testing (Vitest only)

- Tests live in `test/`, mirroring `src/`: `src/domain/foo.ts` →
  `test/domain/foo.test.ts`. Never in `src/`.
- Domain & application: unit tests; use hand-written fakes from `test/fakes/`
  implementing ports.
- Adapters: integration tests against small synthetic data built in the test, or
  local fixtures in `test/fixtures/` – **never hit the network in tests**.
- HTTP routes: `fastify.inject()`.
- New domain logic requires tests. Bug fixes start with a failing test.

## Data Sources & Etiquette

- Clear the licence of every API and data source **before** connecting it: read
  the terms at the provider (not in a search result), and record licence, link,
  date, required attribution, limits and restrictions (e.g. non-commercial only)
  in `specs/05-data-sources.md`. If the terms are missing or unclear, or need
  consent, do not connect it; ask the maintainer (NFR-DATA-001). This also holds
  for a further operator, dataset or layer of a source already in use.
- Copernicus GLO-30: `https://copernicus-dem-30m.s3.amazonaws.com/` (public COG;
  each tile downloaded once and cached). Mapterhorn:
  `https://tiles.mapterhorn.com/` (Terrarium WebP tiles, cached; no bulk
  downloads).
- Overpass API (all OSM map layers: buildings, land cover, trees, roads, peaks,
  …; prefer the extract import, ADR-0020): respect usage policy (one query at a
  time, cache, descriptive `User-Agent` `SlopeScape/<version> (+repo url)`);
  retry 502/504 with backoff, then mirrors; after 429 wait ≥ 30 s.
- OpenSkiData (ski-area catalog, lifts, runs): download at most once per day,
  check `metadata.json` first, stream-parse (files up to ~900 MB), validate with
  zod, never use `tiles.openskimap.org` vector tiles. Ski-area IDs must be the
  stable source-derived IDs.
- Tile servers (OpenTopoMap, orthophotos): low volume only, always cache, always
  send `User-Agent`.
- Weather (ADR-0043): Open-Meteo only through its `CallBudget` (free for
  non-commercial use); networks for snow depths never on a visitor's request,
  only by the regular collection into the database, one request at a time
  (ADR-0055).
- Every data source in use must have its attribution displayed in the UI
  (`FR-ATTR-001`).
- Do not add proprietary or key-based data sources (Google, Mapbox, …) without
  explicit approval.

## Dependencies

- Prefer the existing stack (Fastify, geotiff, zod, sharp, three, vite, vitest).
  Ask before adding new runtime dependencies; never add a dependency to
  `domain/`.
- Use `npm install <pkg> -w <workspace>`; do not hand-edit lockfiles.

## Don'ts

- Don't commit `.cache/`, `.data/`, downloaded tiles, `.env`, or large binaries
  (fixtures < 500 kB).
- Don't put secrets in code.
- Don't refactor unrelated code in a feature change.
