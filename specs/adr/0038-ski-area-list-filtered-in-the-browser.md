# ADR-0038: Ski-Area List Filtered in the Browser

- **Status:** accepted
- **Date:** 2026-12-22

## Context
The list of ski areas (FR-SEARCH-015) filters more than 4,000 entries by several criteria at once, sorts them, and shows for
every slider how the remaining ski areas are spread over its values. All of this changes while a slider is dragged.

## Decision
- The backend delivers all downhill ski areas with runs at once (`GET /api/v1/ski-areas/list`), reduced to what the list
  shows. The frontend loads them when the list is first opened and filters, sorts and counts in the browser
  (`domain/ski-areas/ski-area-list.ts`).
- The list is a view of the single page (`?view=ski-areas`), not a second HTML page: opening a ski area and going back needs
  no reload.
- Filters are stored in the URL in km and metres, independent of the shown units.
- Controls are drawn with plain CSS over native elements (`<dialog>`, `<select>`, range inputs, a text field with a list for the countries), as in
  [ADR-0037](0037-material-3-design.md).

## Consequences
- + Every change shows at once; the backend needs no query language and stays cacheable.
- − One larger download on the first visit of the list.
- − Row markup is limited to 50 entries at a time, as thousands of rows would slow down every change.

## Alternatives Considered
- **Filtering in the backend**: small answers, but a request for every step of a slider, plus the counts for all histograms.
- **A table library**: a new dependency for what a few functions do.
