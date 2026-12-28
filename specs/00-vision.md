# Vision

## Problem

Ski resort maps are mostly static 2D panoramas. They are hard to relate to the
real topography, and they are not interactive.

## Vision

SlopeScape is a web application that renders an interactive **3D model of a real ski
area** from **free and open data** only. Users can rotate, zoom and move the
camera freely. The model shows lifts, pistes, forests, rocks, water, buildings and
points of interest; a list and a map of all ski areas help to find one.

## Goals

1. Render a 3D terrain of a geographic region from open elevation data (Mapterhorn, which merges
   national models, with Copernicus GLO-30 as the fallback).
2. Render only a **defined region** (bounding box) for good performance.
3. Interactive camera: rotate, zoom, pan/move.
4. Use only publicly accessible, freely licensed data (Mapterhorn, Copernicus DEM, OpenStreetMap, …).
5. Clean, testable code base following **hexagonal architecture** so that data
   sources, renderers and region selection can be swapped independently.

## Non-Goals (for now)

- Global/streaming terrain (no tiled LOD planet rendering like Cesium).
- User accounts, persistence of user data (on the server; small UI preferences such as the recently
  viewed and the favourite ski areas, the last camera view, the last used filters of the list of ski areas and the settings live
  only in the browser's `localStorage`).
- Mobile-native apps (the web app should still work on modern mobile browsers).
- Real-time data of the ski areas (lift status, open runs). Weather forecast and measured snow depths are shown
  ([ADR-0043](adr/0043-weather-from-several-sources.md)).
- Commercial/proprietary data sources (Google, Mapbox paid tiers, etc.).

## Geographic Scope

Ski areas **worldwide** can be found and shown, but data sources, run colours and tuning are
optimised for **European** ski areas. Elsewhere the quality may be lower (e.g. rounder peaks where
only 30 m elevation data exists, run difficulties estimated by European limits); that is accepted.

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
7. **M7** – Finer elevation data (BEV ALS-DTM for Austria, since 2026-12-24 Mapterhorn worldwide).
8. **M8** – Low-poly terrain mesh.
9. **M9** – App menu, legal pages, settings, light and dark mode.
10. **M10** – List and map of ski areas.
11. **M11** – Weather forecast and measured snow depth.
12. **M12** – Richer 3D landscape: light, rock, water, lift vehicles.
13. **M13** – Favourites, search in the shown ski area, compass.
14. **M14** – Snow reliability and snow statistics of the ski areas (in progress).
