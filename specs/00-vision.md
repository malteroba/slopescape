# Vision

## Problem

Ski resort maps are mostly static 2D panoramas. They are hard to relate to the
real topography, and they are not interactive.

## Vision

SlopeScape is a web application that renders an interactive **3D model of a real ski
area** from **free and open data** only. Users can rotate, zoom and move the
camera freely. The model gets richer over time: map textures, lifts, pistes,
forests and huts.

## Goals

1. Render a 3D terrain of a geographic region from Copernicus GLO-30 DEM data.
2. Render only a **defined region** (bounding box) for good performance.
3. Interactive camera: rotate, zoom, pan/move.
4. Use only publicly accessible, freely licensed data (Copernicus DEM, OpenStreetMap, …).
5. Clean, testable code base following **hexagonal architecture** so that data
   sources, renderers and region selection can be swapped independently.

## Non-Goals (for now)

- Global/streaming terrain (no tiled LOD planet rendering like Cesium).
- User accounts, persistence of user data (on the server; small UI preferences such as the recently
  viewed ski areas, the last camera view and the settings live only in the browser's `localStorage`).
- Mobile-native apps (the web app should still work on modern mobile browsers).
- Real-time data of the ski areas (lift status, open runs). Weather forecast and measured snow depths are shown
  ([ADR-0043](adr/0043-weather-from-several-sources.md)).
- Commercial/proprietary data sources (Google, Mapbox paid tiers, etc.).

## Geographic Scope

Ski areas **worldwide** can be found and shown, but data sources, run colours and tuning are
optimised for **European** ski areas. Elsewhere the quality may be lower (e.g. flat terrain where a
GLO-30 tile is not public, run difficulties estimated by European limits); that is accepted.

## Initial Target Region

**Damüls-Mellau** (Vorarlberg, Austria) – hard-coded bounding box in the first
iteration (see [05-data-sources.md](05-data-sources.md#default-region)).

## Expansion Stages (overview)

See [07-roadmap.md](07-roadmap.md) for details.

1. **M1** – Hard-coded region, DEM terrain, orbit camera.
2. **M2** – 2D map texture draped on the terrain.
3. **M3** – Ski-area search: pick a ski area by name; its extent defines the region.
4. **M4** – OSM features in 3D: lifts (with pylons), pistes, buildings.
5. **M5** – Low-poly land cover (forests, rock, water) and 3D trees.
6. **M6** – Interactivity: labels, markers, feature info, layer toggles.
7. **M7** – Finer regional elevation data (BEV ALS-DTM, Austria).
8. **M8** – Low-poly terrain mesh.
