# ADR-0017: Injected `Logger` Port, Plain-Text Console Output

- **Status:** accepted
- **Date:** 2026-12-12

## Context
Calls to external APIs (Overpass, Copernicus, tile servers, OpenSkiData) were not logged, so rate limits,
retries and slow endpoints were invisible. Logging went through Fastify's pino logger, which does not
exist yet when `main.ts` creates the adapters. The maintainer wants one log API for all components,
readable output now, and the option to switch to JSON output in one place later. A global logger would
be a singleton, which the architecture rules forbid.

## Decision
- Port `Logger` (`application/ports/logger.ts`): `log.debug|info|warn|error(message, fields?)`. The
  message is complete and human-readable; `fields` carry structured details for a later JSON output.
- One implementation, `ConsoleLogger` (`adapters/out/logging/`): writes the message to `console`;
  `fields` are not shown. `main.ts` (and the import CLI) create exactly one instance and inject it into
  every component that logs. Parameters and fields holding it are named `log`; components call it
  directly (no private logging helpers).
- Outgoing HTTP: `loggingFetch` logs every request as `[source] METHOD url → status (duration)`
  (info; error statuses and network errors as warn). Retry delays, 429 pauses, slot waits and endpoint
  switches are warnings; a failed Overpass query is an error. URLs are redacted: key-like path segments
  and secret query parameters become `***`, long parameters (Overpass `data`) their length.
- Fastify gets `FastifyLogger` (`loggerInstance`), which maps its pino-style calls onto the port:
  one entry per request (`[http] GET /api/… → 200 (12 ms)`, request id as field), errors with their
  message as text and name/stack as fields.

## Consequences
- One log API everywhere; switching to JSON means adding a second `Logger` adapter and choosing it in
  `main.ts`.
- In plain-text mode fields are invisible, so messages must carry the essentials (status, delay, error
  message); error stacks only appear in a structured output.
- Every uncached external request produces a log line (texture builds can log hundreds of tile requests).
- No level filter yet: `debug` is always written.

## Alternatives Considered
- **Global static logger** (`log.info()` imported everywhere): less wiring, but a singleton, hidden
  dependencies and shared state in tests.
- **pino for everything**: structured JSON, but less readable and an explicit `pino` dependency.
