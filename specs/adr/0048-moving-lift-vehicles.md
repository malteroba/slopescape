# ADR-0048: Moving Lift Vehicles Rendered Only Near the Camera

- **Status:** accepted
- **Date:** 2026-12-25

## Context
Chairs, gondolas and cable cars should move along the aerial lifts (FR-FEAT-023). So far the scene is rendered on
change only and rests otherwise, which keeps phones cool and saves battery. A ski area has up to several thousand chairs,
which are smaller than a pixel from afar.

## Decision
- The domain builds the vehicles with the lifts in the geometry worker (`LayerGeometry.vehicles`: mesh, way, speed,
  number) and computes their places at a time with a pure function (`placeVehicles`). The time is passed in.
- `LiftTraffic` draws one `InstancedMesh` per lift and writes the matrices on the CPU, only for lifts in view and within
  `lifts.vehicleDistance` (2 km).
- While such a lift is shown and the lifts move, the animation loop renders about 30 frames per second at rest, whatever the refresh rate,
  without updating the HTML labels. With no lift near, or with reduced motion, it renders on change only, as before.
- The movement is switched by `lifts.vehiclesMove`, off by default: standing vehicles cost no frames at rest. The
  renderer asks a function (`liftsMove`) with every frame, so the condition can later depend on the device or the
  selection without changing the renderer.
- Real speed and spacing from OSM tags with typical values as a fallback; no exaggerated size or speed.

## Consequences
- + An overview of the ski area, the start screen, standing lifts and reduced motion cost no extra frames.
- + Placing takes little: 0.1–0.4 ms per frame for 80 to 650 vehicles (Chromium, 2026-12-25).
- − Close to a lift the GPU draws the whole scene continuously, at the full pixel ratio.
- − Lifts hidden behind a mountain count as in view.

## Alternatives Considered
- Placing the vehicles in the vertex shader: no matrices to upload, but the way would have to go into a texture and
  the logic could not be tested in the domain; not needed at these numbers.
- Always animating: continuous rendering even where nothing visible moves.
- A lower pixel ratio while lifts move, as for camera movements: the still picture would stay blurred.
