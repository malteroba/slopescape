---
name: show-ui-drafts
description: >
    Shows variants of a SlopeScape design side by side before one is built:
    light and dark, phone and desktop, with a recommendation. Use for "drafts",
    "mockups", "suggestions", "variants", "what could this look like", or when a
    UI request leaves the look open.
---

# Show UI Drafts

The maintainer chooses from pictures, often combines two variants and refines
over several rounds. Make rounds quick and pictures easy to compare. If the
request already says exactly what to do, build it and show screenshots of the
result instead.

## 1. Look at what is there

- Open the current state in the running app, at the sizes concerned. Read the
  section in `specs/06-rendering.md`, the styles in `apps/frontend/src/styles/`
  and ADR-0037 (Material 3).
- Say in one or two sentences what is wrong today; the variants should answer
  that.

## 2. Draw the variants

- **In the real app**, not from scratch: start frontend and backend (or answer
  `/api/v1/**` with `page.route` in Playwright) and change the page with
  injected CSS and DOM. Keep this outside the repository; drafts are not
  committed.
- Use what the app has: colour variables, components, Font Awesome icons,
  existing breakpoints (920 and 1200 px for windows).
- Two to four variants that differ in the idea, not in details; six at most when
  refining one. Always with **today** beside them.
- Real ski areas and numbers, one with short and one with long content
  (Damüls-Mellau, Ski Arlberg). Say which values are made up.

## 3. Take the pictures

- Playwright with `deviceScaleFactor: 2`: phone 390 × 844 with touch, desktop
  1440 × 900. If the layout changes with the width, both sides of each
  breakpoint too.
- **Light and dark** (`colorScheme`), at least for the recommended variant.
- **One picture for each comparison**, variants side by side with short labels
  (A, B, C; in the next round new ones, so that a letter never means two
  things). Labels must be readable on a phone.
- Look at every picture yourself before sending: cut-off text, overlaps,
  contrast, wrong state.
- In a project thread put them in a folder of the topic in the project files and
  attach them.

## 4. Present

In German, short:

- First the **recommendation** and why, then one or two sentences for each
  variant: what it gains, what it costs (height, covered map, what is dropped).
- **Effort** as the size of the code change (a few lines of CSS, new values from
  the backend, …), not as time, and whether **loading or drawing** gets slower.
- What was not looked at (other browsers, widths, a real phone).
- **One question** at the end: which one? As a decision card if there is one.
  Mixing is always possible.

## 5. Next round or build

- "A with the tabs of B" is a new round only if the result is unclear. Otherwise
  build it in the app and send real screenshots.
- Withdraw an open decision card when a message has overtaken it.
- When building: draft pull request, all widths, light and dark, keyboard and
  screen reader labels, tests, `specs/06-rendering.md` and the requirement. Send
  screenshots of the result and name every difference from the draft.
- Touch gestures were only simulated: ask for a short try on a real phone.
