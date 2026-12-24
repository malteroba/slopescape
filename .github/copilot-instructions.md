# Copilot Instructions

The complete agent instructions for this repository are in
[`AGENTS.md`](../AGENTS.md) at the repository root – follow them. Specifications
live in [`specs/`](../specs/README.md) and are the source of truth.

Key reminders:

- Hexagonal architecture in both apps: `adapters → application → domain`; domain
  is pure TypeScript.
- Read the relevant spec before implementing; ask when unclear; update specs
  with behaviour changes.
- Every pull request updates the docs: do the "Docs Check Before Every Pull
  Request" in `AGENTS.md`.
- Tests with Vitest, no network access in tests.
- Path-specific rules: `.github/instructions/*.instructions.md`.
