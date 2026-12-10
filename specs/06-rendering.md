# Rendering (Three.js)

## Coordinate System

- Scene units: **metres**.
- Origin: bbox centre at elevation 0 m.
- Axes: **x = east, y = up, z = south** (−z = north). Right-handed, matches Three.js default (Y-up).
- Elevation is scaled by `verticalExaggeration` (default 1.0; constant `VERTICAL_EXAGGERATION` in `main.ts`, no UI control).
- Large coordinates are avoided by the local origin → no float precision issues.

## Terrain Mesh

- Built in the frontend **domain** (`TerrainModel`) as plain typed arrays, converted
  to `THREE.BufferGeometry` in the adapter.
- One vertex per grid sample; two triangles per cell; `Uint32Array` indices.
- Vertex normals computed (`computeVertexNormals`) in the adapter.
- UVs at the cell centres: `u = (col + 0.5)/w`, `v = 1 - (row + 0.5)/h`, so a texture
  covering exactly the bbox (backend `/texture`, pixel centres at `(i + 0.5)/size`) lines
  up with the elevation samples; texture north is up.
- Material: `MeshStandardMaterial({ roughness: 1 })`, either with `vertexColors` or with
  a `map` (see Texture Modes). Initially hypsometric vertex colours.
- Closed base (`TerrainBase`, built in the domain): vertical walls along all four grid
  edges plus a flat bottom, rendered as a second mesh in dark grey (`#3a3a3a`,
  `flatShading`). Wall tops reuse the terrain edge vertices (watertight); the bottom
  sits 15 % of the relief (min. 100 m) below the lowest point. All faces point
  outwards, so the model is a closed solid and cannot be seen through from below.

## Texture Modes (M2)

Selected in a `<select>` (`DomTextureModeSelector`) → `SetTextureModeUseCase` →
`SurfacePainter` (shared service, also called by `SelectRegionUseCase` after the terrain is shown).

| Mode | Source | Surface |
|------|--------|---------|
| Aerial (default) | `GET /texture?style=aerial` | image texture |
| Aerial + pistes | `GET /texture?style=aerial-pistes` | image texture |
| Slope angle | computed in the domain (`slopeColors`) | vertex colours: < 30° white, 30–35° yellow, 35–40° orange, ≥ 40° red |
| Elevation | `TerrainModel.colors` (hypsometric) | vertex colours |

- The terrain is shown immediately with elevation colours; the texture follows (cold ~6 s).
- Slope: central differences on the projected grid, divided by the vertical exaggeration
  (true slope, independent of the exaggeration).
- Image textures: decoded with `createImageBitmap(blob, { imageOrientation: 'flipY' })`
  (ImageBitmaps ignore `UNPACK_FLIP_Y`), `flipY = false`, `SRGBColorSpace`, max anisotropy.
  Old textures and bitmaps are disposed on every change.
- Fast switching: results of superseded requests are dropped (last request wins).
- Texture error → elevation colours + error message; attribution = terrain + texture sources.
- No in-memory texture cache in the frontend: the browser HTTP cache (`max-age=86400`) and
  the backend blob cache make a re-request cheap.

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
- Keyboard fly (M2c, FR-CAM-005): `KeyboardFlyInput` (inside the Three.js adapter, next to `OrbitControls`)
  tracks physical keys (`event.code`, layout-independent); the render loop applies `flyView` (domain) per frame:
  - W/S/↑/↓ forward/back and A/D/←/→ left/right along the ground plane in the camera heading,
    Q/E down/up; camera and target move together, the target is clamped to the terrain bounds.
  - Speed 0.6 × camera-target distance per second (Shift × 3); time step capped at 0.1 s.
  - Ignored while a form field has focus or with Ctrl/Alt/Meta; all keys are released on window blur.
  - Controls hint shown bottom-left.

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
