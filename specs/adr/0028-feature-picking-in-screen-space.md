# ADR-0028: Feature Picking in Screen Space

- **Status:** accepted
- **Date:** 2026-12-14

## Context

Lifts and runs shall be hovered and selected (FR-FEAT-008). They are drawn as fat lines, draped bands and areas,
cables and pylon boxes, merged per layer into few large meshes for speed. Hovering must work at every zoom level:
a cable seen from far away is a line of a pixel or two. Run pieces must be selected together, lifts with their cables,
pylons and stations. The prototype was tuned in the browser with the maintainer; switching between area and centre
line while hovering, and large areas holding several runs, were irritating.

## Decision

- **Targets prepared in the domain**, in the geometry worker with the layer (`FeatureTarget`): the info shown, the
  lines to highlight (with a colour each) and the lines to pick (`pickLines`) with a band in metres
  (`pickHalfWidthM`). Runs are grouped before (`groupRuns`); only centre lines are targets.
- **Picking in screen space** (`pickTarget`, domain): the pick lines are projected to the screen and the nearest
  segment within a pixel tolerance (8 px mouse, 20 px touch) plus the band (converted to pixels at its distance)
  wins; lifts before runs. A single ray onto the terrain only tells whether a line is hidden behind it.
- **Highlight as extra fat lines** (`LineSegments2`, halo and core) over the scene, built from the target's lines; the
  merged layer meshes stay untouched.

## Consequences

- The hit zone keeps a usable size at every distance; no raycasting against the large merged meshes and no per-object
  meshes are needed.
- Picking is a pure function and unit-tested; the renderer only supplies the projection and the terrain ray.
- Every target's lines are projected once per frame while the pointer moves (a few thousand points for a large ski
  area); fine so far.
- Things to hover must be expressible as lines, points with a band (restaurants: a circle of 15 m) or solids hit
  inside the screen hull of their corners (`pickAreas`, a restaurant's house).
- Run areas are not selectable by themselves (see Q10).

## Alternatives Considered

- **Raycasting the rendered meshes** (`THREE.Raycaster`): needs object ids per triangle in the merged meshes,
  `Line2` raycasting is slow, and thin far lines are hard to hit.
- **GPU picking** (render ids into an off-screen buffer): exact, but a second render pass and read-back for every
  pointer move, and the same tiny hit zone for far lines.
- **Run areas as targets** (tried): a large area holding several runs selected all of them.
