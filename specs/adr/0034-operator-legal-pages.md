# ADR-0034: Legal pages from the operator's Markdown

- **Status:** accepted
- **Date:** 2026-12-19

## Context
A public instance needs a legal notice (Impressum, § 5 DDG / § 18 MStV) and a privacy policy (DSGVO), and the app menu
links them (FR-MENU-002). Their content belongs to whoever runs the instance: SlopeScape is open source and anyone can
host it, so pages committed to the repository (first draft: static `legal-notice.html` and `privacy.html` in the
frontend's `public/`) would carry one operator's name and address into every build. A private instance needs no such
pages at all.

## Decision
- An operator who already hosts the pages elsewhere sets `LEGAL_NOTICE_URL` / `PRIVACY_URL` (like Nextcloud's
  `imprintUrl` / `privacyUrl`); a URL takes precedence over a file, and `/legal/{id}` redirects to it (302).
- Otherwise the operator puts `legal-notice.md` and `privacy.md` into the directory `LEGAL_DIR` (default `.legal`; in the Docker
  image `/data/legal`, inside the data volume). Missing or empty files are no page.
- The backend (`FileSystemLegalPageStore` behind the port `LegalPageStore`) reads them on every request, so edits
  apply without a restart. `GET /api/v1/legal` lists the provided pages with their links (the URL, else `/legal/{id}`); `GET /legal/{id}` renders one with `marked` as
  a plain HTML page without the app's scripts (FR-MENU-003). The Markdown is trusted like the configuration (HTML in
  it is passed through).
- The frontend asks `GET /api/v1/legal` at start and shows the links of the provided pages only, with the URLs from
  the response (`ShowLegalPagesUseCase`,
  `LegalPagesView`); if the request fails, none.
- German templates live in `examples/legal/`.

## Alternatives
Other self-hosted projects use URLs only (Nextcloud theming, Element's `config.json`), texts edited in an admin UI
and stored in the database (Mastodon), or template overrides in a custom directory (Keycloak themes, Gitea's
`extra_links_footer.tmpl`). SlopeScape has no admin UI or database, and template overrides would expose the page
markup; Markdown files plus optional URLs cover both cases with little to learn.

## Consequences
- No operator data in the repository or the image; each instance shows its own pages, a private one none.
- New runtime dependency `marked` (MIT, no dependencies) in the backend.
- The dev server proxies `/legal/` to the backend like `/api/`.
- A page could be served from a CDN or another host only through the backend; not needed so far.
