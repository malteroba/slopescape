# ADR-0040: Baked Terrain Light (Cast Shadows and Ambient Occlusion)

- **Status:** accepted
- **Date:** 2026-12-24

## Context
The low-poly terrain is lit by a hemisphere light and a fixed sun (Lambert). Facets facing away from the sun are
darker, but ridges cast no shadows and valleys and gullies get as much sky light as open slopes, so the relief looks
flat, above all in the overview. Real-time shadow maps or screen-space ambient occlusion would need an extra render
pass every frame (and on every camera move), too expensive on phones next to the blurred label flags. The sun never
moves, so the light of the relief does not depend on the camera.

## Decision
- Bake the light once per terrain in the geometry worker (`buildTerrainLight`, domain; port `TerrainLightBaker`,
  same queue as the layers, requested after them so it does not delay them): on a grid over the terrain bounds (at
  most half the elevation grid size of the quality profile per side) how far a ray towards the sun (`sunDirection`)
  clears the relief or runs below it (cast shadows), and the sky visibility (horizon search in 8 directions), one byte each.
- Both are a two-channel texture of the grid, from which everything on the terrain takes the light of the ground below
  it. The terrain surface takes the shadow from it as well, but one sky light per facet (low-poly look, ADR-0024) as a
  vertex attribute. The Lambert shader dims
  the direct light by the shadow and the indirect light by the occlusion, each by a strength from the rendering
  style (`terrain.shadowStrength`, `terrain.occlusionStrength`; both 0 bake nothing).
- The rendering style sets the compass direction of the sun (`terrain.sunAzimuthDegrees`), one for all regions; by
  default the south-east (145), so north-west faces lie in the shade, as on a morning in the Alps. Until 2026-12-30 it stood
  fixed in the north-west (315), the direction of classic hillshading, which lit north faces.
- The sun stands at 30°, not at the 45° of classic hillshading: at 45° only slopes steeper than that shade
  themselves, less than 1 % of the ground at Ski Arlberg and Damüls-Mellau, so the shadows were hardly visible. To keep
  the terrain from looking grey, the sun is stronger (3.8 instead of 3) and the strengths are below 1 (0.9 and 0.8).
- Shadows are hard, with their true outline (since 2026-12-30): the texture holds the clearance of the ray, not just sun
  or shadow, so the fragment shader finds the edge between the cells, where the clearance passes 0, and draws it one
  pixel wide at any zoom. Before, a facet lay either in the sun or in the shadow; the edges of large facets then made
  jagged shadows, above all with the sun in the south-east. Soft edges (half-dark facets) blurred the low-poly look.
- The rays run over the rendered triangles, not over the elevation grid, which deviates from them by up to `maxErrorM`:
  otherwise shadows would start beside the ridges one sees.

## Consequences
- + Depth in valleys, gullies and behind ridges at hardly any cost per frame: one texture lookup per pixel,
  1 byte per terrain corner, a texture of at most 512² × 2 bytes.
- + The terrain is shown and its layers built as before; the light appears when it is baked.
- − A bake of ≈ 0.4 s (Damüls-Mellau, desktop) in the worker per terrain, shared between the workers since ADR-0045; slower on phones, hence the coarser grid
  there.
- − Objects take the light of the ground below them: a tall building does not cast its own shadow, and a forest
  canopy's top is as dark as the ground under it.
- − The sun direction is the same for the whole session; a moving sun (time of day) would need a new bake per position.

## Alternatives Considered
- Three.js shadow maps: a depth pass per frame from the sun over the whole region, with acne and too little
  resolution over 10 km; rejected for the cost on phones.
- SSAO / outline post-processing: a full-screen pass per frame; same reason.
- Light per facet only (no texture): the forest, rocks and runs on a shaded slope would stay bright.
