# Rendering (Three.js)

## Coordinate System

- Scene units: **metres**.
- Origin: bbox centre at elevation 0 m.
- Axes: **x = east, y = up, z = south** (−z = north). Right-handed, matches Three.js default (Y-up).
- Elevation is scaled by `verticalExaggeration` (default 1.0, UI slider 1–3 in M2).
- Large coordinates are avoided by the local origin → no float precision issues.

## Terrain Mesh

- Built in the frontend **domain** (`TerrainModel`) as plain typed arrays, converted
  to `THREE.BufferGeometry` in the adapter.
- One vertex per grid sample; two triangles per cell; `Uint32Array` indices.
- Vertex normals computed (`computeVertexNormals`) in the adapter.
- UVs: `u = col/(w-1)`, `v = 1 - row/(h-1)` so texture north is up (used in M2).
- Material M1: `MeshStandardMaterial({ vertexColors: true, roughness: 1 })`
  with hypsometric vertex colours.
- Closed base (`TerrainBase`, built in the domain): vertical walls along all four grid
  edges plus a flat bottom, rendered as a second mesh in dark grey (`#3a3a3a`,
  `flatShading`). Wall tops reuse the terrain edge vertices (watertight); the bottom
  sits 15 % of the relief (min. 100 m) below the lowest point. All faces point
  outwards, so the model is a closed solid and cannot be seen through from below.

## Lighting & Environment

- `HemisphereLight` (sky/ground) + `DirectionalLight` as sun (default from north-west,
  45° elevation, classic cartographic hillshade direction).
- Shadows off in M1 (performance), MAY be enabled later.
- Background: sky gradient or plain colour; `Fog` scaled to region size.

## Camera & Controls

- `PerspectiveCamera`, fov 45°, `near` = 1 m, `far` = 4 × region diagonal.
- Controls M1: `MapControls` (OrbitControls variant: left = pan, right = rotate) **or**
  `OrbitControls` (left = rotate, right = pan) – default `OrbitControls`:
  - rotate: left drag / one-finger drag
  - zoom: wheel / pinch (`zoomToCursor = true`)
  - pan: right drag / two-finger drag (`screenSpacePanning = false` to pan on ground plane)
  - `maxPolarAngle` slightly below 90° (no view from below)
  - `minDistance` 100 m, `maxDistance` 2 × region diagonal
  - damping enabled
- Terrain collision (FR-CAM-004): after each control update, clamp camera
  `y ≥ terrainHeightAt(model, x, z) + 30 m` (applied before every render).
- Initial view (`initialViewFor`): look at the terrain centre from the south-east at
  35° elevation, distance 0.9 × horizontal region diagonal.
- M2: keyboard fly (WASD/arrows move the target + camera along ground plane, Q/E up/down).

## Performance Guidelines

- Default region ≈ 136 k vertices → a single draw call, trivially fast.
- Max grid 1024² ≈ 1 M vertices, still fine on WebGL2; above that use LOD or down-sampling.
- `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`.
- Render on demand (only when controls change or on resize) instead of a continuous loop
  where possible; damping requires rendering while the controls are settling.
- Features (M4/M5): lines via `Line2`/`LineMaterial` (fat lines); trees via `InstancedMesh`;
  labels via `CSS2DRenderer` or sprites, with distance-based culling.

## Feature Draping (M4+)

- Feature coordinates are projected with `LocalProjection`; `y = terrainHeightAt(model, x, z) + offset`.
- Lines are densified (e.g. every ≤ 15 m) before draping so they follow the terrain.
- Lifts (cables) are NOT draped: straight segments between stations/pylons at station
  height + cable offset.
