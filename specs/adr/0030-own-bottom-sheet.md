# ADR-0030: Own Bottom Sheet Component

- **Status:** accepted
- **Date:** 2026-12-15

## Context

On phones the ski-area card (FR-SEARCH-013) and the details of a selected lift or run (FR-FEAT-008) were centred
cards that covered the middle of the 3D view, and the ski-area card needed an extra info button. FR-SEARCH-014 asks
for one bottom sheet instead, used mainly by touch, that opens and closes smoothly: a peek state (grabber and card
header) and an open state (the whole card), dragged and flicked by the finger, the map staying usable above it.

The frontend uses no UI framework (plain DOM adapters), and new runtime dependencies need a reason. The
sheet also has to fit the app's own rules: it must not cover the attribution permanently (FR-ATTR-001), must work
with the on-screen keyboard and the 3D view's own pointer handling, and the same cards stay floating below the
search field on desktop.

## Decision

The bottom sheet is an own driven adapter, `DomBottomSheet` (`adapters/out/dom/dom-bottom-sheet.ts`, about 200 lines
plus CSS), without a library:

- It does not render content: the existing cards (`#ski-area-info`, `#feature-details`) are moved into the sheet on
  phones and back below the search field on wide screens (same media query as the layout, switched live). The
  details card takes the sheet while shown. A `MutationObserver` on the cards' `hidden` attribute and children
  drives the state (a new selection opens the sheet, a lift or run shows in peek, closing it returns to the ski area in peek), so the views and
  use cases do not know about the sheet.
- Gestures by pointer events with pointer capture on the grabber and card header (`touch-action: none`); the body
  scrolls natively. The sheet follows the finger via `transform` only (no layout, no transition while dragging),
  resists overpulling, and on release snaps to the nearer state or follows a flick; a tap toggles; a tap outside
  folds the ski area back to peek. Closing the details by pulling calls the same use case as their × button.
- Snapping is a CSS transition on `transform` (shortened with `prefers-reduced-motion`).
- The sheet publishes its peek height as `--sheet-peek`, which keeps layers button and attribution above it.

## Consequences

- No new dependency; the sheet follows the app's look and its cards without adapting a library's markup or styles.
- The cards are written once and work in both layouts; a later side sheet on desktop (Q10) can take them the same
  way.
- We own the touch details (flick threshold 0.4 px/ms, tap slop 6 px, 0.32 s snap, overpull ×0.25) and their
  tuning on real devices; happy-dom cannot test the geometry, so the tests cover states and gestures, the feel
  needs checks on phones.
- Only two states. More (half/full) would need a small extension of the snap logic (done, see the addendum of 2026-12-29).

## Addendum (2026-12-19): Layer Panel

On phones the layer panel is a bottom sheet too, because the space between search field and layers button was too low for
its content and hid that it scrolls. It does not use `DomBottomSheet`: it has no peek state, is opened by its button and
lies over the cards' sheet. The panel is a child of `body`, as the stacking context of the fixed `#bottom` would keep it behind the cards' sheet. CSS places and animates the panel (`styles/layers.css`); `pullToClose`
(`adapters/in/ui/pull-to-close.ts`) adds the gesture, with the same flick threshold.

## Addendum (2026-12-26): Phones Only

Tablets had the bottom sheet too, as every touch screen did, and it covered most of a large one. Now the size decides: the
sheet is for windows less than 700 px wide and touch screens less than 500 px high (phones in landscape). Larger ones show
the ski-area card as a side sheet (FR-SEARCH-020) or, from 1200 px on, always.

## Addendum (2026-12-29): Full State

The ski-area card has grown (snow reliability, weather), and 70 % of the screen showed too little of it. A third state, full,
reaches up to the search field; a card with hardly more to show than when open does not have it. A tap goes through the
states upwards and from the highest back to peek. The movement stays a `transform` only: the sheet gets the height of the
full state (`sheet-tall`) when it is pulled above open and gives it back once it has come down, as its body could not be
scrolled to the end otherwise.

The peek can show the first part of a card's body too (`SHOWN_IN_PEEK`), on the map of ski areas the row that opens the 3D
view. There a tap goes to the row's link and a drag moves the sheet.

## Alternatives Considered

- **React-based sheet libraries** (e.g. vaul, react-modal-sheet): well tuned, but they need React, which the app
  does not use.
- **Framework-free sheet libraries / web components:** exist, but are far less widespread and maintained than the
  icon library chosen in ADR-0029; their markup and styling would have to be bent to the existing cards, attribution
  offset and keyboard handling.
- **CSS scroll snapping** (sheet as a scroll container that snaps): little code, but the transparent scroll area
  above the sheet would catch touches meant for the 3D view, and the peek/open heights depend on the content.
- **Native `<dialog>`:** modal by design and blocks the map; a non-modal dialog brings no gestures.
- **Keep the centred cards with info button:** simplest, but covers the middle of the view and needs an extra tap.
