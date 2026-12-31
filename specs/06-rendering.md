# Rendering (Three.js)

## Parts of the Renderer

`ThreeSceneRenderer` (`adapters/out/three`) implements the `SceneRenderer` port. It owns the WebGL renderer, the lights,
the fog and the frame loop, and hands everything else to its parts:

| Part | Does |
|------|------|
| `TerrainSurface` | Terrain mesh and base block, colours or texture, baked light; ground added by the layers |
| `LayerObjects` | Meshes and lines of the map layers, their render order and stencil values, hiding by distance |
| `LiftTraffic` | Moving chairs, gondolas and cable cars of the lifts, placed and drawn only in view and near the camera (FR-FEAT-023) |
| `CameraRig` | Camera and `OrbitControls`, panning, gliding, flying, centring a flag, limits, depth range |
| `FeatureSelection` | Picking, hover, selection and shown bus line; `FeatureHighlights` draws their highlights |
| `HtmlLabelView` | Flags and pins as HTML over the canvas |
| `RenderStats` | Measurements for the performance stats panel |

## Coordinate System

- Scene units: **metres**.
- Origin: bbox centre at elevation 0 m.
- Axes: **x = east, y = up, z = south** (−z = north). Right-handed, matches Three.js default (Y-up).
- Elevation is scaled by `verticalExaggeration` (default `terrain.verticalExaggeration` in `rendering-style.json`, 1.0; changed in the settings, FR-SET-005).
- Large coordinates are avoided by the local origin → no float precision issues.

## Terrain Mesh

- Built in the frontend **domain** (`TerrainModel`) as plain typed arrays, converted
  to `THREE.BufferGeometry` in the adapter.
- Low-poly surface (M8, FR-TERRAIN-010, [ADR-0023](adr/0023-low-poly-terrain-mesh.md)): for
  `terrain.maxErrorM` > 0 the rendered surface is a simplified Delaunay mesh (`buildTerrainMesh`, greedy
  insertion of the sample with the largest vertical error, edge flips, until every sample lies within
  `maxErrorM`), built in the geometry worker before the layers and shaded flat (crease angle 0°); if it cannot
  be built, the full grid is shown. Its vertices are grid samples, so uvs and per-sample colours are those of
  the grid; the renderer gives every triangle three vertices of its own (non-indexed), so the ground can be
  coloured per facet ([ADR-0024](adr/0024-ground-as-facet-colours.md)); the grid edges stay
  mesh edges for the base walls. `terrainHeightAt` interpolates in the mesh triangle (bucket index), the piste
  surfaces are cut along mesh triangles. With `maxErrorM = 0` the full grid below is rendered.
- Calm gentle ground ([ADR-0052](adr/0052-calm-gentle-ground.md)): `slopeFaces` measures the slope over about 35 m. On steep ground (from 32°,
  fully from 42°) the mesh stays within `terrain.steepErrorM`, so rock has small facets and snow large ones. The facets of gentle ground
  are lit with a normal turned towards that of their face by `terrain.calmShare` (`calmNormals`, one per triangle, attribute `calmNormal`,
  `calm-shading.ts`).
- Water channels (FR-TERRAIN-012, [ADR-0049](adr/0049-water-channels-in-the-terrain.md)): `carveWater` lowers the grid samples
  under rivers and water areas (`water.channelDepth`), not under streams, before the model is built. The channels are as
  narrow as the grid allows; the mesh follows them more closely than
  `maxErrorM` (`TerrainMeshInput.fine`). The terrain waits up to 3 s for the land cover, the cliffs and the dams; if that takes longer, it is
  shown without them and built again once they are there. The mesh also follows the ground along cliffs closely
  (`cliffFineSamples`, `cliffs.groundErrorM`, [ADR-0051](adr/0051-sculpted-cliff-faces.md)); `mergedFineSamples` joins them. Under dam walls the ground is
  lowered to that beside them (`clearDamGround`, see "Dams"). Slope colours, rock of the ground, estimated run
  difficulties, run lengths and the elevations shown for places and POIs ignore the channels and the ground lowered under dams (`naturalElevation`, `naturalElevationAt`).
- Full grid: one vertex per grid sample; two triangles per cell; `Uint32Array` indices. Each cell is split along
  the diagonal whose midpoint height lies closer to a bicubic (Catmull-Rom) estimate of the cell centre
  from the 4 × 4 samples around it, so diagonal ridges and gullies follow triangle edges instead of
  zigzagging; ties (planar cells) split NE–SW. `cellSplitsNorthWestToSouthEast(model, col, row)` reads the
  split from the indices; `terrainHeightAt` and the piste surfaces follow it.
- Grid size requested from `/terrain` (`maxSize`): 1024 per axis on desktop, 512 on touch devices, unless the
  graphics quality is set (FR-SET-002; M7, [ADR-0022](adr/0022-finer-regional-elevation-sources.md)). Finer sources only pay off up to this limit;
  what a larger grid would cost is measured in the [roadmap](07-roadmap.md) (M7).
- Vertex normals computed (`computeVertexNormals`) in the adapter.
- UVs at the cell centres: `u = (col + 0.5)/w`, `v = 1 - (row + 0.5)/h`, so a texture
  covering exactly the bbox (backend `/texture`, pixel centres at `(i + 0.5)/size`) lines
  up with the elevation samples; texture north is up.
- Material: `MeshLambertMaterial` (diffuse only, cheaper than `MeshStandardMaterial` per pixel,
  NFR-PERF-006), either with `vertexColors` or with
  a `map` (see Texture Modes). Initially hypsometric vertex colours.
- Crease shading (`crease-shading.ts`, `terrain.creaseAngleDegrees`): smooth vertex normals round sharp
  ridges off in the light. A fragment-shader addition (`onBeforeCompile` after `normal_fragment_begin`)
  compares the interpolated normal with the face normal (as in flat shading); shortly below half the
  crease angle it blends to the face normal, fully at half the angle, so edges whose faces meet at ≥ the
  crease angle stay sharp. A small crease angle is used, so that whole rock faces look faceted (low-poly)
  rather than isolated spots, while gentle terrain stays smooth. No duplicated vertices (creased vertex
  normals would need a non-indexed mesh, several times the vertex memory).
- Closed base (`TerrainBase`, built in the domain): vertical walls along all four grid
  edges plus a flat bottom, rendered as a second mesh in one colour, a light grey with a slight blue tint that goes with the snow (`#aab6c4`,
  `flatShading`). Wall tops reuse the terrain edge vertices (watertight); the bottom
  sits 15 % of the relief (min. 100 m) below the lowest point. All faces point
  outwards, so the model is a closed solid and cannot be seen through from below.

## Texture Modes (M2)

Selected with the layer button (`DomTextureModeSelector`) → `SetTextureModeUseCase` →
`SurfacePainter` (shared service, also called by `RegionLoader` after the terrain is shown).
The mode is kept in the URL as `?texture=<mode>` (FR-TEX-007, `UrlTextureModeStore`): read once
at start (unknown values → default), written with `replaceState` on every switch, left out for
the default `landcover`; the ski-area parameters are kept.
While the land cover is drawn, the terrain shows its elevation colours (also when switching from
another mode, e.g. slope angle); on the low-poly surface it shows the ground facet colours instead, as soon as
they are computed and before the OSM land cover is loaded (ADR-0024).

## Run Categories (M6)

Runs are shown or hidden by category (FR-FEAT-013, domain `run-category.ts`): every OSM
`piste:type` of a run maps to one category (`downhill`, `connection`, `playground` → pistes, but
`downhill` with `piste:difficulty` `freeride` or `extreme` → freeride, off by default;
`snow_park`, `nordic`, `skitour`, `sled`, `hike` → their own; anything else → other), and a run is
shown if any of its categories is. `RunLayer` filters the runs (with their difficulties estimated, see "Estimated
difficulty") before building; lifts are a layer
of their own and always shown. Switching (switches in the layer panel → `SetRunCategoriesUseCase`) rebuilds only the
runs layer from the region's data (`RegionLoader.reloadLayers`, nothing is fetched again); a
build started before a later switch is not shown. Hidden runs neither replace bands (a line run in a
hidden area gets its band) nor merge outlines; forest aisles still follow all runs, since they are
real clearings. The choice is kept as `?runs=<category,…>` (`UrlRunCategoryStore`, `replaceState`,
left out for the default pistes + snow park, `?runs=` for none, unknown values ignored).

## UI Layout

Floating cards with a soft shadow over the full-screen view, in the style of common map apps, in light or dark
colours (see "Look" below):

- Start (FR-SEARCH-012, `UrlRegionSelector`): there is no start page; without a selection the app redirects to the ski area
  viewed last, or to the map of ski areas if there is none.

- List of ski areas (FR-SEARCH-015, `DomSkiAreaList`, `#ski-area-list`): a page over the hidden 3D view
  (`body.listing`), opened from the menu with the last used tab, filters and sorting (FR-SEARCH-018).
  - Above the list: title, text field, the tabs List and Map and the filter button (with the number of active filters as a badge) at the right
    end, on the side its sheet comes from. The number of ski areas stands in the right end of the text field.
    Below 920 px the text field takes the whole width, with the menu button in its left end and the filter button in its right one; the tabs
    are underlined and stand in a row below it. The title shows from 1200 px on only.
    From 920 px on (`--list-one-line`, as wide as `--medium-roomy` of the 3D view) all of it is one line, with the tabs as a segmented
    button, the filter button at the right end and all parts 48 px high. Up to 1199 px the text field, with the menu button in it, stands
    where the search field of the 3D view is and is as wide, only lower; the tabs stand right beside it.
    Below 600 px the filter button has only its icon and the badge. A select for the sorting stands beside the tabs, and the number of ski
    areas above the cards, where it scrolls away with them.
    From 1200 px on the page has a column at its left, as wide as the one of the 3D view (`--panel-width`): the title, below it the
    details of a ski area. Beside this column, right above table or map, whose contents they decide about, are the tabs, next to them the
    text field (at most 35 rem wide), so both stay above table or map when the filters are open as a column, and at the right end the
    filter button. This also sets the text field apart from the search of the 3D view.
  - Details (`DomSkiAreaDetails`): the card of the 3D view (`renderSkiAreaCard`) with a link to the 3D view as an additional first section, one for list and map: a row over the whole width with icon, “View in 3D”, “Explore the terrain, lifts and runs in 3D” and an arrow. The header stays the same as in the 3D view.
    From 1200 px on in the column at the left, as high as list or map: without ×, and with the first result until the user chooses a ski
    area. When filters or sorting change, this follows after 0.3 s, as the details load the weather. Below 1200 px, with touch or
    not, a modal side sheet that slides in from the left like the menu, detached like the one of the filters; ×, Escape or a click beside it close it. On phones
    (`--phone`, as in the 3D view) the map has a bottom sheet that starts in the peek, which shows this row too (`SHOWN_IN_PEEK`): a tap on it opens the 3D view, a drag moves the sheet; × or pulling it down closes
    it. The list has no details there, a tap opens the ski area in 3D. The row of the chosen ski area is highlighted (`aria-current`).
  - Table of 50 rows; “Show more” adds 50 as long as there are more. The run lengths and the elevation range have a bar each
    (`runLengthBar`, as on the ski-area card, and `elevationBar`, on a scale from 0 to 4000 m), equally thick and next to each other, with
    the number of lifts at the end of the line of the run length. The snow reliability comes last: the share of the days and the snowflakes, or
    "No data" with five snowflakes paler than the missing ones of a rating. The beta tag (`betaTag`) stands beside the button that sorts by it. A table narrower than 46 rem has no column for the elevation (container query). Below 600 px the rows are cards: name and
    place, the run lengths as a bar over the whole width, and below it runs, lifts, elevation and snow reliability side by side, each under its
    label. To fit there, the elevation has no bar and the snow reliability only its snowflakes or "No data".
  - Filters (`DomSkiAreaFilters`): one `<dialog>`, a modal side sheet that slides in from the right, at most 25 rem wide, as the menu
    comes from the left. It is detached, as Material 3 allows: 16 px from the edges of the window, with corners of 16 px; on phones,
    which lack the room, it stands at the edge. From 1600 px on it is a column of the page instead (`--list-extra-wide`), closed at first:
    the filter button opens and closes it, list or map get narrower and stay usable, and it stays open when the tab changes and after a
    ski area was open in 3D, but not after a reload. Otherwise ×, the button with the number of results, Escape or a click beside it close it.
  - Country (`DomCountryPicker`): a filled text field of Material 3, whose label moves up on focus, with a list below it (ARIA combobox). Password managers are told to leave the field alone (`data-1p-ignore` and the like). A click or an arrow key opens the list with all
    countries that are not chosen yet, each with the number of ski areas passing the other filters; typing narrows it to the
    countries with a word that starts with the text, or with that ISO code, and Enter takes the first one. Every chosen country is a chip below
    the field, which removes it. Escape closes the list first, then the filters.
  - Sliders (`DomRangeSlider`): two handles on steps of round values in the chosen units, below a histogram of the ski
    areas passing the other filters. Pressing or dragging anywhere on histogram and track moves the nearer handle; a
    vertical swipe scrolls the filters.
  - Snow reliability (`DomSnowflakePicker`): five snowflakes, one press sets the least number, another one on the same removes it. The beta tag
    follows the name; once a number is set, a line says that ski areas without data are hidden.
  - Favourites (FR-FAV-002/003): a star at the end of each row (`favouriteButton`), on phones at the right end of the name's line:
    an outline, filled with `--favourite` (amber, no role of the colour scheme, as it has to stand out from the dots) for a
    favourite. The switch "Only favourites" is the first of the filters; a row unmarked then goes at once. Without any favourites, a message below the
    rows or on the map explains them (FR-FAV-006).
    The star just pressed, here and on the cards, bounces and throws a few sparks in small arcs to the left and right when marked, and shrinks for a moment when
    unmarked (`animateFavourite`, CSS only, not with reduced motion); other stars of the same ski area only change.
  - Map (FR-SEARCH-017, `DomSkiAreaMapPanel` with `DomSkiAreaMap`, [ADR-0039](adr/0039-ski-area-map-with-leaflet.md)):
    dots on a canvas in the primary colour, smaller at low zoom; names as pills above them, placed again whenever the
    map has come to rest. Dots (`DotLayer`) and country borders (`BorderLayer`) are layers of the kind `CanvasLayer`: drawn anew
    in every frame of a zoom, so they stay sharp and keep their size, while Leaflet's own renderers enlarge the finished picture
    until the zoom ends. Country borders (`country-borders.json`, [05-data-sources.md](05-data-sources.md)) are thin lines
    between the images and the dots, in the colour of secondary text (`--map-border`) at 70 %. The map does not wait for them. Favourites have an amber star of the same size at every zoom, above the dots, and get their names
    before larger ski areas (`areasToName`, FR-FAV-007).
    The first view shows the Alps, at zoom 6 or more. The closest zoom is 10 (a phone shows about
    40 km): the map is an overview of the region, the 3D view has the details. Zoomed out it shows about a continent
    (zoom 3.75, on wide screens a third of the world); it moves to the part with the most results if they do not fit. A
    mouse over a dot shows its name; a click or tap takes the nearest dot. Below 1200 px the map takes the whole page,
    and search field and tabs lie over its top on the page colour at 85 % (`--map-covered-top`, lower where they stand in one line); the map keeps that part
    free when it moves to results. The attribution (EOX asks for the lower right corner) and the zoom buttons above
    it stay free at the lower right. The map moves if these would hide the chosen ski area, also one chosen in the list before. The map takes the focus without scrolling:
    Firefox for Android would else move search field and tabs off the screen while the keyboard is open. In dark mode a
    CSS filter inverts the map images.
    Pinching or scrolling with two fingers on a trackpad and the mouse wheel zoom smoothly around the pointer (`SmoothZoom`:
    wheel events, with `ctrlKey` for a pinch in Chrome and Firefox, gesture events for a pinch in Safari). It replaces the
    wheel zoom of Leaflet, which drops the events that come during its animations.

- Icons: Font Awesome Free, solid style ([ADR-0029](adr/0029-font-awesome-icons.md)), as inline SVGs
  (`createIcon` in `adapters/out/dom/icons.ts`, class `icon`: fixed width 1.25em, height 1em, `currentColor`); only
  the icons used are bundled. Used for the menu button (bars), the menu entries, the suggestions (pin, clock for recently viewed),
  the close button and the facts of the details panel. Layer previews, logo and favicon are own SVG drawings.
- Top left: search field (pill with the menu button at its left end; the suggestions are a separate rounded card below it), below it the
  ski-area card. The field stays empty while a ski area is shown (the card or the bottom sheet names it); on phones
  it spans the width. Focusing the field clears it for a new search; leaving it without choosing a ski area shows
  the current one again; choosing one leaves the field (closes the phone keyboard). Until the text is long enough to
  search, the suggestions list up to 5 recently viewed ski areas, without the shown one (FR-SEARCH-011), under a
  "Recently viewed" caption, with a clock instead of the pin, and below them all other favourites by name under "Favourites" (FR-FAV-004). A
  favourite has a star in every group. As long as there are no favourites, a placeholder explains them there (FR-FAV-006), but only below recently
  viewed ski areas, as the suggestions would open just for it.
- Search in the shown region (FR-SEARCH-021/022, `domain/map-search/`): up to 20 results under the caption "In <ski area>" ("On the
  map" for a `?bbox=` region), above the ski areas ("Ski areas"), with their pin (`PIN_ICONS`, in the colour of the
  category, for a run of its difficulty) and the subtitle of their flag. Order: exact name, whole words, beginning of the name, beginnings
  of words, parts of words, category, typos; then lifts, runs, restaurants, ski services, peaks and places, transport, medical.
  A run that forks is listed once, by the name of the way that matches best; what has no name or number of its own (parking lots, defibrillators, runs, lifts, …) and stations named only after their lift are left out, as they would be many equal rows. All
  named peaks are found, also those without a flag (`peakTopFraction`, `peakDominance`). While a ski area is shown, the
  placeholder names what can be searched.
  Up to three favourites whose name has words beginning with the text come first, under "Favourites" (`searchFavourites`, without
  typos and parts of words, which the search of all ski areas finds); they are left out below.
- On-screen keyboard: the page never scrolls (`overflow: hidden`, `overscroll-behavior: none` on `html`/`body`); the
  keyboard only shrinks the visual viewport (no `interactive-widget=resizes-content`: resizing the layout resized the
  3D view, which jumped). `trackVisualViewportHeight` publishes `--visual-height`, which caps the suggestions (they take the whole height below the search field, on phones and medium sizes down to the attribution) above
  the keyboard (they scroll inside, `overscroll-behavior: contain`). `lockPagePanning` cancels touch moves that no
  element can scroll (and pinch zoom of the page), so the browser neither pans the visual viewport nor hides its
  address bar (Firefox on Android). The bottom sheet uses `dvh` against the iOS browser bars. Both helpers live in
  `adapters/in/ui/` and are called from `phone-layout-composition.ts`.
- While the search field has the focus, the cards (desktop) or the bottom sheet and the layers button (phones and medium sizes) fade
  out, so the suggestions do not overlap them; the attribution stays (on phones back at the bottom edge).
- Below the search field: the ski-area card (FR-SEARCH-013, `DomSkiAreaView`, `#ski-area-info`). Its header is coloured
  (`--header`), only this card's: name (in one line, cut off if too long, whole in its tooltip), location with the website after it (link in a new tab) and the key figures (length of all runs, lifts, elevation range; runs without
  difficulty are left out, Q11) in one line, each with an icon (`fa-route`, `fa-cable-car`, `fa-mountain`) that is named for screen readers and by its tooltip. A pale
  mountain ridge lies behind them (`mountainRidge`, decorative). Below it the excerpt hint, then sections with one heading each (`.card-section`): the run lengths by difficulty as a bar of their shares and a list in two columns
  (dot in the run colour), the weather and the snow reliability. It cannot be closed (no ×); the star at the right end of the header makes it a favourite (`DomFavouriteStar`).
- Snow reliability (FR-SNOW-001 to 005, `DomSnowReliabilityPanel`, `src/styles/snow-reliability.css`): a section of the ski-area card below
  the weather, here and on the map of ski areas, with the beta tag after its name. Without a rating one sentence says so. Otherwise snowflakes (`snowflakes`, the missing ones pale) with the name of the
  rating, and the reason in one sentence. "Snow through the season" opens the chart, which is loaded only then and stays open for the
  next ski area:
  - `snowSeasonChart`: usual depth (thin line) with the range of six of ten winters (grey area) and this winter (thick line in `--primary`)
    from November to April. Up to two days without a value are bridged, longer gaps with a thin dashed line; there the reading says "about". Without past
    winters only this one. The line above reads the newest value or the day pointed at, by mouse,
    finger or arrow keys (`role="slider"`).
  - Station, elevation and distance stand above the chart; below it the winters, the station they come from if it is another one, and the linked sources. Placeholder, failure with "Try again" as in the weather.
- Beta tag (FR-SNOW-005, `betaTag`, `betaLabel` with a name before it, `src/styles/beta-tag.css`): one component for all places,
  explained by a tooltip.
- Tooltips (`withTooltip`, `src/styles/tooltip.css`): one component for every element that can have the focus. It is a popover
  (`popover="auto"`), so neither a scrolling panel nor a modal sheet cuts it off. Hovering with the mouse or the keyboard focus show it, with `onTap` a
  tap too, meant for elements without an action of their own; leaving it, scrolling, Escape or a tap elsewhere hide it.
- Weather (FR-WEATHER-001 to 003, `DomWeatherPanel`, `src/styles/weather.css`): the part of the ski-area card between the runs and the snow reliability, here and on the map
  of ski areas; the panel does not know where it sits. Two sections, each below a line and with one heading:
  - "Snow depth": up to two stations side by side (depth, elevation, name and distance), below them the time and the linked
    sources; without a station "No measuring station nearby."
  - "Forecast": the sum of new snow next to the heading, then seven columns with day, sky icon (`weather-icons.ts`: sun yellow,
    clouds grey-blue, flakes light blue, raindrops blue, own shades in dark mode), bars of new snow and freezing level (`zeroDegreeLevel`, – below sea level). The highest and
    the lowest point are two bars side by side in one chart (`--primary` and a lighter shade), which is full at the
    snowiest day, at 10 cm or more. Their elevations stand at the right of the legend, so they do not read as the amount of snow.
  - Nothing is requested before a part of the panel is on the screen (`whenVisible`, `IntersectionObserver`), so on phones
    mostly when the sheet is opened. Both sections load on their own: placeholders about as high as the contents (pulsing,
    still with reduced motion), on failure a message with "Try again". The bottom sheet follows the changed height (`ResizeObserver`).
- Below it: the details panel of the selected lift, run or point of interest (`DomFeatureDetailsView`,
  `#feature-details`, FR-FEAT-008, see Feature Info). Both cards sit in `#cards`, which has the window's
  height below the search field, down to the gap at the bottom edge (the layer button is beside it). On high windows the
  ski-area card grows to fill it, with empty space at its end. Each card keeps its header in place and scrolls only its body (`.card-body`,
  `overscroll-behavior: contain`, a soft shadow below the header once scrolled). The details take the
  height they need; the ski-area card above them gives way and scrolls, but keeps at least 16 rem (40 % of a low window),
  only then the details scroll too. Desktop keeps these floating cards; a side sheet is only worth it with longer content (lists of
  runs, huts).
- Medium sizes (700 to 1199 px wide; FR-SEARCH-020, `src/styles/side-sheet.css`): the ski-area card is a side sheet, closed at
  first. A handle (`#panel-toggle`, `DomSidePanelToggle`) at the left screen edge opens it; it then sits at the card's right
  edge and closes it. Card, handle and layer button slide as one (same way, same time). The state is the class `side-panel-open` of `body` and stays for the next ski area. While closed, the
  details panel shows alone at the bottom of the column, the same place as below the open card, and at most as high as
  the handle leaves free, which stays at the screen edge. Without either card the layer button is in the bottom left corner. Below 920 px the search field spans the
  width as on phones, with the compass below it; from 920 px on it is as wide as the cards and the compass is beside it. The attribution lies along the whole bottom edge; cards and layer button end above it (`--attribution-height`,
  `trackElementHeight`). The size decides, not the kind of pointer. The map of ski areas keeps its own limits.
- Phones (less than 700 px wide, or touch and less than 500 px high; FR-SEARCH-014, [ADR-0030](adr/0030-own-bottom-sheet.md), `DomBottomSheet`, `#sheet`, same media query as the layout): the cards move into one
  bottom sheet that shows one card at a time, the details panel before the ski-area card. Peek: grabber and the
  card header (for the ski area with its key figures, in one line with icons to keep the peek low; the grabber has the header's colour); open: the whole
  card, at most 70 % of the screen, its body scrolling below the fixed header (`.card-body`); full: up to the search field
  (`--sheet-top`), on the map of ski areas up to its tabs, only for a card that has at least 24 px more to show than when open. Grabber and header are
  the drag handles (`touch-action: none`, pointer capture): the sheet follows the finger without transition
  (`transform` only), resists pulling above the highest state (×0.25), and on release snaps to the nearest state, or follows a
  flick (> 0.4 px/ms) to the next one in its direction (0.32 s ease-out, shortened with reduced motion); when other contents change its height, the move starts at the top edge
  as it was (`keepTopEdge`), so switching between features does not jump; a tap (< 6 px)
  goes one state up, from the highest back to peek; a tap outside the sheet (not a drag of the map) folds the ski-area card back to peek.
  The sheet has the height of the full state (class `sheet-tall`) only in it and on the way to and from it, so that the body scrolls to its end when open. A selected
  feature opens the sheet, except a lift or run, which shows in peek first (the main figures are in the header); its ×, Escape, a flick down from peek or pulling it below the peek closes it and
  returns to the ski area in peek. The sheet publishes its peek height as
  `--sheet-peek`; `#bottom` (layers, attribution) sits above it, so the attribution is only covered while the sheet
  is open. The attribution's background reaches down to the screen edge behind the sheet (`#attribution::after`),
  so the rounded corners of the sheet show no gaps.
- Menu button (`#menu`, FR-MENU-001): in the left end of the search field, in the place of a magnifier. On the list of ski areas it stands at the same
  place before the title, below 1200 px in the left end of the text field there.
- Top right: the render stats if switched on (FR-SET-007), below the legend of the temperatures while that texture mode is shown
  (FR-TEX-008, `DomTemperatureView`, `src/styles/temperature.css`; in the corner, below 1200 px under the compass): the freezing level, the days as buttons and the colours. On phones only the days
  beside the layer button, as tiles with their colours from the lowest to the highest point of the terrain, and at the right edge in the middle of the map a slider from the lowest to the highest point of the terrain in the colours of the day (an `<input type="range">` that
  follows the finger by its own pointer events, as Chrome does not along a vertical one). A panel to its left tells height and temperature from the first touch on.
- Bottom, to the right of the column with search field and cards (`--panel-width`; at the left edge on phones and beside a closed side sheet): layer button
  (square, preview of the current texture mode, label "Layers"). It opens a panel of tiles (preview + name, current one in the accent colour;
  `role="radiogroup"`): Terrain (`landcover`), Slope angle and Temperature. Aerial and OpenTopoMap (for comparing the model with
  reality while it is developed) and Elevation (the placeholder while the land cover loads) are only reachable with
  `?texture=aerial`, `topo` and `elevation`; the button then shows that mode and no tile is checked. The panel stays open while switching
  and closes with the button, Escape or a click elsewhere. On desktop it opens to the right of the
  button, in windows below 1200 px above it. On phones it is a bottom sheet of its own over the sheet of the cards (ADR-0030), at most 80 % of the screen:
  a fixed header (grabber, "Layers", ×) and the content scrolling below it, fading out at the lower edge while there is
  more; ×, pulling the header down or a tap elsewhere closes it. Below the tiles the panel lists the run categories as switches (styled checkboxes, `role="switch"`)
  ("Runs", `DomRunCategoryToggles`, FR-FEAT-013): Pistes, Freeride, Snow park, Nordic, Ski touring, Sledding,
  Winter hiking, Other; Pistes and Snow park checked by default. Below them "Labels" (`DomLabelCategoryToggles`,
  FR-FEAT-019): Peaks, Places, Restaurants, Lift stations (on by default), Ski services, Medical, Public transport, Parking (off), and "Objects" (`DomObjectCategoryToggles`, FR-FEAT-006): Forests,
  Buildings, Water, Roads, Rocks, Avalanche barriers, all on by default. All groups use the generic `DomCategoryToggles`,
  in three columns, on phones in two (more in landscape); a panel too high for the window scrolls.
- Layer previews (`src/assets/layers/*.svg`, 48 × 48): one scene (a massif with glacier, forest,
  valley and lake) drawn in the style of each mode, in the colours of `rendering-style.json` (land
  cover, slope classes), the colours of the temperatures and the hypsometric palette; no map tiles, so no extra licences.
- Menu (`DomAppMenu`, FR-MENU-001/002/005): the button in the search field opens a modal `<dialog>`
  sliding in from the left at every size and out again (full height, dimmed page; no slide with reduced motion). It ends at the right edge of the search field and the
  cards (`--gap` and `--panel-width`, at most 85vw), so it covers them exactly and leaves the layer button free. Its header has logo and name at the left and × at the right; below it are the entries
  `Browse ski areas`, `Settings`, `About & data sources`, `What's new?` (the releases on GitHub), `Legal notice`, `Privacy`
  and `Source code on GitHub`, and at the end the version of the app, which the build takes from the root `package.json`. Escape, ×, a click on the backdrop or choosing an entry close it, and the focus returns to the button.
  Opening the menu closes the layer panel.
  Below `Browse ski areas`, between two dividers, up to 5 recently viewed ski areas (FR-MENU-004) with clock, name and
  location under a "Recently viewed" caption; read each time the menu opens, left out without any.
  Below them the favourites that are not among them, with a star, under "Favourites" (FR-FAV-005): the first five by name, "Show all" adds
  the others until the menu is opened again. As long as there are no favourites, the group has a placeholder that explains them (FR-FAV-006,
  `favouritesPlaceholder`).
  `About & data sources` opens the About dialog, a centred card with a short introduction, the
  data sources of the model and the weather (the template `#data-sources` in `index.html`), the further sources of the current view (kept up to date by
  `DomAttributionView`) and the links of the legal pages and the source code. The legal notice and the
  privacy policy are linked only if the operator provides them (`GET /api/v1/legal`, ADR-0034): at the operator's URL
  or at `/legal/<id>`, served by the backend (FR-MENU-003). They and GitHub open in a new tab.
- Dialogs use `ModalDialog` (`adapters/in/ui/modal-dialog.ts`: native `<dialog>`, ×, click on the backdrop), over the page;
  `createCardDialog` makes the centred card with a title, as for About.
- Panels fade in within 0.2 s and move a few pixels: the cards of the dialogs and the layer panel (from its button) also fade out,
  the details panel only comes in, and not when it changes to another feature. Below the ski-area card, which gives way at once,
  it is opaque from the start and only its content fades in, else the map would flash between the two. On phones the
  layer panel and the details are sheets, which slide instead. Closed, menu, cards and layer panel are hidden by `visibility`, as
  Firefox cannot delay `display`; a layer of the page (`body::after`) dims it in place of the backdrop. With reduced motion
  everything is there at once.
- Settings (`DomSettingsDialog`, FR-SET-001 to 007): a card dialog with a list of groups: Appearance, Units,
  Animations, Terrain height, Graphics quality, Performance stats. A group shows its name and the chosen option; a click
  opens its radio buttons, each with a short note, and closes the group open before (0.25 s, at once with reduced
  motion). The first group is open when the dialog opens. The dialog always has the same height (42rem, room for the group with
  the most options); on lower screens it takes the height there is and the list scrolls below the title. What is only on or off (Performance stats) has a switch in place of the
  group's arrow. A choice applies at once (`ChangeSettingsUseCase`):
  - Appearance: `DomAppearanceView` resolves the setting and the system's `prefers-color-scheme` to `data-theme` (`light`
    or `dark`) on the root element, which switches the colour variables, the sky included. The renderer asks for it with
    every frame and gives the haze (`Fog`) the matching colour.
  - Quality (`qualityProfile` in `domain/settings/settings.ts`): `High` = grid 1024, land cover 4096 px, remote textures
    8192 px, pixel ratio ≤ 2; `Low` = grid 512, textures 2048 px, pixel ratio 1; `Automatic` = `High` on desktops, on
    touch devices `Low` with a pixel ratio ≤ 2.
  - Quality and terrain height build the region again (`RegionLoader.reload`): the elevation grid and remote textures
    are requested again, the map data is shared, the camera stays and moves up or down with its target. A selected
    feature is closed.
  - Units rebuild only the layers with texts; the ski-area card is rendered again.
  - Animations: `DomMotionView` resolves the setting and the system's `prefers-reduced-motion` to `data-motion`
    (`reduced` or `full`) on the root element. Styles use `:where([data-motion='reduced'])` instead of the media query;
    the renderer asks for it with every frame, so lift vehicles stop and start at once.
  - Performance stats: the renderer asks for the setting with every frame and adds or removes the panel; without a terrain
    (list of ski areas) it stays hidden.
- Styles: `src/style.css` only imports the files in `src/styles/`, one per component; the media queries of a component
  are in its file. The window sizes have names (`@custom-media --phone`, `--medium`, `--wide`, … in `styles/media.css`),
  resolved at build time by Lightning CSS (`css.transformer` in `vite.config.ts`); `adapters/in/ui/media-queries.ts` has
  the ones the code needs, a test keeps both the same.
- Look: Material 3 ([ADR-0037](adr/0037-material-3-design.md)), drawn with plain CSS. `styles/base.css` holds the design
  tokens as variables; components use only these, no colours of their own (exceptions: pins, the compass and texts on images):
  - Colour roles (`--primary`, `--surface-container-low`, `--on-surface`, …) from the seed colour petrol `#0b5566`, for
    light and dark. `--page` and `--page-card` are for pages without the 3D view (list of ski areas, legal pages).
  - Roboto from `src/assets/fonts` (`styles/fonts.css`), loaded per script as needed.
  - Corner radii (`--corner-*`), elevation (`--elevation-*`) and the state layers below the pointer (`--state-hover`) and while pressed (`--state-pressed`).
  - Pressed buttons (`styles/pressed.css`): a state layer; buttons with room around them, chips and the layer tiles also shrink a little and
    spring back (not with reduced motion). Rows and buttons that touch others or an edge keep their size. The area that
    takes the click keeps its size in any case. A new kind of button is added to the lists there.
  - Badges in run colours all get the same outline (`--run-outline`), which sets black runs off from dark
    surfaces and is invisible on light ones. The bar and the dots of run lengths have no
    outline but softer colours, mixed with white (`--run-strength`, less of the run colour on dark surfaces), so black runs
    are lighter than a dark surface.
- The sky (`--sky`) belongs to the 3D view: blue in light, the blue of dusk in dark: it does not outshine the dark cards,
  and the bright terrain does not look too bright against it.
  The terrain and its light are the same in both. The list of ski areas covers the sky with a plain page colour.
- Bottom right: attribution (FR-ATTR-001): the sources that must be credited on the map, then the button “More data
  sources”, which opens the About dialog with the others; links in the primary colour, underlined on hover only. On phones and in medium windows along the whole bottom
  edge, with the layer button above it.
- Top centre: status / error message (on phones and in windows below 920 px below the search field, which spans the width):
  "Loading ski area / terrain / texture / runs…". Several can load at once (e.g. texture and
  runs); the status shows the latest one still loading and hides when nothing loads. A map layer
  shows its `loadingSubject` while it loads and builds; only `RunLayer` has one (`runs`), the
  other layers are quick.

| Mode | Source | Surface |
|------|--------|---------|
| Land cover (default, shown as "Terrain") | `GET /layers/landcover`, drawn in the browser, in a geometry worker (`SurfaceBuilder`: `landCoverSurface` → `CanvasLandCoverRasterizer`, [ADR-0045](adr/0045-geometry-worker-pool.md)) | image of the kinds over the ground colours of the mesh ([ADR-0050](adr/0050-land-cover-with-sharp-edges.md)) |
| Aerial | `GET /texture?style=aerial` | image texture |
| OpenTopoMap | `GET /texture?style=topo` | image texture |
| Slope angle | computed in the domain (`slopeColors`) | vertex colours by slope class from `terrain.slopeColors` (default: 5° steps from 10° to 45°, light green → yellow → orange → red → purple); with `terrain.slopeGradient` blended linearly between the class bounds |
| Elevation | `TerrainModel.colors` (hypsometric) | vertex colours |
| Temperature | `GET /ski-areas/{id}/forecast` (`temperatures`) | the land cover, tinted in the shader by height (see below) |

- The terrain is shown immediately with elevation colours; the texture follows (cold ~6 s).
- Slope: central differences on the projected grid, divided by the vertical exaggeration
  (true slope, independent of the exaggeration).
- Image textures: decoded with `createImageBitmap(blob, { imageOrientation: 'flipY' })`
  (ImageBitmaps ignore `UNPACK_FLIP_Y`), `flipY = false`, `SRGBColorSpace`, max anisotropy.
  Old textures and bitmaps are disposed on every change.
- Fast switching: results of superseded requests are dropped (last request wins).
- Temperature (FR-TEX-008, `temperature-shading.ts`, `domain/style/temperature.ts`): the shader takes the temperature of every pixel from its
  height above sea level, linearly between the heights of the forecast, so another day changes a few uniforms and no geometry. Steps of
  2 °C from pale to dark blue below 0 °C (to −16 °C) and from pale yellow to orange above (to 8 °C), at 88 % over the land cover and the
  solids on it (forests, rocks, buildings); runs, lifts, water and roads keep their colours. The line at 0 °C has the same width at
  every distance; with an inversion there can be two, while the legend names the upper one
  (`zeroDegreeLevel`).
- Texture error → elevation colours + error message; attribution = terrain + texture sources.
- No in-memory texture cache in the frontend: the browser HTTP cache (`max-age=86400`) and
  the backend blob cache make a re-request cheap.
- Land cover ([ADR-0012](adr/0012-client-side-land-cover-texture.md)): the domain lays out a
  `LandCoverDrawing` in pixels (equirectangular like the terrain uvs, north up; size from the
  region in metres at `landCover.metresPerPixel`, coarser to stay ≤ 4096 px, 2048 px on phones).
  Below the areas lies the ground from the DEM ([ADR-0042](adr/0042-ground-from-relief.md)): snow from
  `valley` at the region's lowest point linearly to `background` at its highest, and rock where it is too steep for
  snow. `groundRelief` gives the slope of the face (elevations smoothed over ≈ 25 m), the exposure (height above the
  mean of ≈ 110 m around, per metre) and the mean slope of the massif (≈ 500 m) at every sample. The rock angle is that of the elevation (`rockThresholds`,
  interpolated linearly by the true elevation, the first entry below and the last above), minus 0.75° per
  degree of massif slope above 21° (plus below, at most 15°), minus up to
  `ridgeBonusDegrees` on ridges and ribs, plus as much in gullies and bowls, ∓ 4° for slopes facing south or north,
  ± 3° slow noise (450 m); snow turns into rock over 9° around it. The values are
  fitted to orthophotos of six regions (see the ADR). Steep ground below the rock angle shows up to 45 % `groundTurf` from ≈ 46° on. Snow
  is mixed with up to 60 % `snowShade` on slopes turned away from the sun and up to 20 % in hollows; edges take the colour
  of `background`. Below rock lies debris (`talus`, up to 65 % between `groundRock` and `groundRockDark`), followed downhill
  on cells of ≈ 25 m, thinning out to 1/e over ≈ 110 m and resting between 14° and 28°. Rock is `groundRock` to `groundRockWarm`
  (areas of ≈ 1.4 km), mixed with `groundRockDark` in steep walls and in layers ≈ 45 m thick along the elevation, tilted
  and bent. Mapped rock, scree and grassland (`groundCover`, rasterised onto the samples; rock over scree over
  grassland) are part of the ground: rock lowers the angle by 16°, scree is snow mixed with `colors.scree` (more on
  slopes), grassland takes `colors.grassland`; both raise the angle slightly. The ground up to 28 m below a cliff (`CLIFF_COVER`, over all
  other kinds) is rock from 26° on, or earlier where the rock angle is lower.
  The ground is not part of the texture but colours of the mesh. On the low-poly surface (ADR-0023,
  [ADR-0024](adr/0024-ground-as-facet-colours.md)) every rendered triangle gets one colour (`groundFacets`, `facetChannels`)
  as the vertex colour of its own three vertices, so colour edges are exactly the mesh edges. A facet takes the mean relief
  around it and 40 % of
  its own slope. It is coloured without the mapped ground first and again when the land cover has arrived.
  The full grid has one colour per vertex instead (`groundVertices`).
  The texture holds only scrub, forest and glacier, and no colours but the share of each kind, one per colour channel
  (`LAND_COVER_DRAWN_KINDS`), black = ground ([ADR-0050](adr/0050-land-cover-with-sharp-edges.md)). The shader patch `withLandCover`
  gives each pixel the colour of the kind with the largest share, or the ground, so the edges are sharp at any zoom; from
  afar, where a pixel holds a texel or more, it mixes the colours by their shares. Forest areas get the snow of the canopy
  (`forest.snowCover`, by the slope of the facet, see Snow on Solids), so that they look the same with and without the 3D forest. The image is therefore read
  without sRGB decoding (`NoColorSpace`). Areas are filled
  per feature even-odd in the order scrub, forest, scree, rock, glacier; scree and rock
  erase to the ground. Water areas and
  waterways are not drawn into the texture; the water layer drapes them as surfaces (see Map Layers,
  [ADR-0025](adr/0025-water-as-draped-surfaces.md)).
  Right after the forests, the forest aisles (`forestAisles`) and the steep faces (`steepGround`), the same as for the canopy, are
  erased (paint kind `'ground'`), clipped to each forest polygon they overlap, so the ground shows through them. The painter
  takes ski features, buildings, roads and water for them from the shared `RegionData` and draws the
  forests uncut if those fail. The `OffscreenCanvas` result is passed to the renderer as `ImageBitmap`. `RegionData`
  keeps the land cover of the selection, so switching modes does not reload it.

## Lighting & Environment

- `HemisphereLight` (sky/ground) + `DirectionalLight` as sun (from `terrain.sunAzimuthDegrees`, by default 145°, the south-east,
  30° elevation, like a morning in early March in the Alps; at the 45° of classic hillshading ridges hardly cast shadows). Coloured light gives the facets contrast:
  cool sky light (`#d6e4ff`) and warm light bounced from the ground (`#7a6b58`), intensity 1; warm sun
  (`#fff0dc`), intensity 3.8, so that level ground does not look grey under the low sun. Before: white light (hemisphere 1.2, sun 2.5), which lit the snow evenly
  and flattened the facets.
- No shadow maps (a render pass per frame, too expensive on phones). Instead the light of the relief is baked once
  per terrain (FR-TERRAIN-011, [ADR-0040](adr/0040-baked-terrain-light.md)): `buildTerrainLight` (domain, after the
  layers, `TerrainLightBaker`; in strips of rows shared by the geometry workers, ADR-0045) samples the elevation grid on a light grid over the terrain
  bounds (at most `maxGridSize / 2` cells per side: 512 on desktops, 256 on phones; at most 512 without a size)
  and stores two bytes per cell:
  - sun visibility: a ray towards the sun (`sunDirection`, the direction of the `DirectionalLight`) marched over
    the heights of the rendered triangles in steps of the elevation grid, from one cell on. Stored is its smallest clearance, negative below the
    relief, up to ± 2 cells (127.5 = 0): it changes steadily across the edge of a shadow, so the edge is found between the cells;
  - sky visibility: 1 − the mean sine of the highest horizon in 8 directions, searched at 1, 2, 4 … 64 cells.

  `TerrainSurface.setLight` gives the terrain surface one sky light per facet (taken at the facet centre, `facetSky`; per vertex on the
  full grid, `vertexSky`) as a normalised one-byte attribute. The shadow on the terrain, and both
  on the objects standing on it (solids, small objects, draped surfaces), come from an RG8 texture of the light grid, read per pixel
  at its world x/z (`terrain-light-shading.ts`, uniforms shared by all materials). The Lambert shader multiplies the direct
  (sun) light by 1 − `shadowStrength` × (1 − sun) and the indirect (sky) light by 1 − `occlusionStrength` ×
  (1 − sky); the edge of the shadow is smoothed over one pixel (`fwidth`). Until the light arrives everything is lit evenly; the base walls and lines are not affected. Damüls-Mellau
  bakes in ≈ 0.4 s in the worker on a desktop.
- Background: sky gradient behind the transparent canvas (CSS variable `--sky` on `#viewport`, from `#6fa3dc` at the top to
  `#e6eef4` and `#f2f4f5` at the bottom, in dark mode from `#1d3550` to `#6c8299` and `#7a8fa3`, lighter than the base walls;
  no extra render pass).
- Haze (FR-TERRAIN-013, `hazeFor` in `domain/view/haze.ts`, `haze-shading.ts`): `Fog` in the blue of the sky behind the
  mountains (`#b4cce6`, dark `#4f6c89`). It starts at the distance of the camera from its target, at least 1,500 m, and thickens
  exponentially: 63 % of its colour after a reach of 13 km, in overviews 1.6 × the distance to the target, so that
  they stay clear up to their far edge. Start and reach follow the camera with every rendered frame. Three offers a start only with
  a linear curve, so `ShaderChunk.fog_fragment` is replaced before the first material compiles, for all materials; `Fog.near` and
  `Fog.far` carry start and reach.

## Camera & Controls

- `PerspectiveCamera`, fov 45°. Before every frame `depthRange` (domain) fits the depth planes:
  `near` = 0.1 × the camera's height above the ground (at least 1 m), `far` = 1.05 × the distance
  to the farthest corner of the terrain box. A fixed `near` of 1 m over a far plane of up to
  100 km left too little depth precision far away; surfaces lying on each other (terrain,
  pistes, forest) flickered, above all on phones.
- Controls: `OrbitControls` with map-style mouse buttons and touch gestures (as in `MapControls`):
  one pointer moves the map like a 2D map, the other gesture rotates:
  - pan: left drag (grabbing cursor) / one-finger drag, as grab panning instead of the controls' own
    panning (`enablePan = false`), which lagged behind the pointer (damping) and moved the ground faster or
    slower than the pointer in oblique views. `GrabPanInput` (Three.js adapter) passes the drag on; at its
    start the terrain point under the pointer is held (`intersectTerrain`), and every move shifts camera and
    target on the ground plane so that this point lies under the pointer again (`grabPanShift`, domain: the
    pointer ray cut with the horizontal plane through the held point). No damping while dragging. The pointer
    ray is followed up to 4 × the distance of the held point, so a drag towards the horizon stops instead of
    racing off. A second finger ends the drag and hands over to pinch/rotate; panning resumes only after all
    fingers were lifted. A drag starting on the sky does not pan.
  - glide: released in motion (moved within the last 50 ms), the view glides on with the speed of the last
    100 ms (`releaseVelocity`), slowing down exponentially (time constant 0.2 s, `glide`), at most
    4 × camera-target distance per second, and ends below 1 % of that distance per second
    (`isGlideOver`). Any new drag, rotation or zoom stops it.
  - centring (FR-CAM-009, phones and touch screens): a selection and every move of its flag start shifting the view on the ground plane until
    the flag is in the centre of the visible area (`centreShift`, domain; `visibleMapArea` in `phone-layout-composition.ts`: between the search field and the
    height the bottom sheet comes to rest at, where full counts as open, or on larger touch screens beside the column of the cards). It covers the way in an exponential approach (time constant 0.15 s, with reduced
    motion at once). In a flat view, where the centre looks at the sky or farther than 2 × the camera-target distance, the flag
    goes to the next lower place. The limit of FR-CAM-008 holds, so near the edge of the region the flag may stay off the
    centre. Any drag, rotation, zoom or key stops it. Opening or folding the sheet by hand does not move the view.
  - flight (FR-SEARCH-023): a result of the search is approached in 1 s, slow at both ends (`viewBetween`), from the side the camera is
    on, at least 35° from above so that mountains do not hide it, and from at most 2 km, or 1.2 to 2 times the extent of a
    long run or lift (`placeView`). Then the flag is centred as above. Any drag, rotation, zoom or key ends the flight.
  - rotate: right drag (or Ctrl/Shift + left drag) / two-finger drag / double tap and drag with one finger.
    The one-finger variant (as in map apps): a tap (lifted within 300 ms, moved < 10 px) followed within
    300 ms by a second touch at most 40 px away rotates instead of panning while that finger is down;
    `GrabPanInput` recognises it and `CameraRig` passes the drag on to `OrbitControls.rotateLeft/rotateUp`
    with the controls' own angle per pixel (canvas height = full turn), so it is damped like the two-finger
    rotation and pivots on the terrain. A second finger hands over to pinch/rotate as when panning. No
    glide afterwards; the next touch pans again.
  - zoom: wheel / pinch (`zoomToCursor = true`)
  - pivot: when an interaction starts, the orbit target moves along the view axis onto the terrain
    in the screen centre (`intersectTerrain`: ray marching on `terrainHeightAt` + bisection), unless
    the hit is closer than `minDistance` or misses the terrain; the view does not jump
  - `maxPolarAngle` slightly below 90° (no view from below)
  - `minDistance` 100 m, `maxDistance` 2 × region diagonal
  - damping enabled (rotate and zoom)
- Terrain in view (FR-CAM-008): before every render, `constrainView` (domain) moves the orbit target back
  into the terrain's bounding box (footprint and elevation range) and shifts the camera by the same offset,
  so the viewing direction is kept. Together with `maxDistance` the screen centre always points at the
  terrain; there is no "reset view" button.
- Terrain collision (FR-CAM-004): after each control update, clamp camera
  `y ≥ terrainHeightAt(model, x, z) + 30 m` (applied before every render).
- Initial view (`initialViewFor`): look at the terrain centre from the south-east at
  35° elevation, distance 0.9 × horizontal region diagonal.
- Keyboard fly (M2c, FR-CAM-005): `KeyboardFlyInput` (inside the Three.js adapter, next to `OrbitControls`)
  tracks physical keys (`event.code`, layout-independent); the render loop applies `flyView` (domain) per frame:
  - W/S/↑/↓ forward/back and A/D/←/→ left/right along the ground plane in the camera heading,
    Q/E down/up; camera and target move together, the target is clamped to the terrain bounds (`constrainView`).
  - Speed 0.6 × camera-target distance per second (Shift × 3); time step capped at 0.1 s.
  - Ignored while a form field has focus or with Ctrl/Alt/Meta; all keys are released on window blur.

## Compass

- `DomCompassView` (FR-CAM-010) draws a strip of the eight directions with ticks every 15° in `#compass`, half a turn wide and
  faded out at both ends. The viewing direction (`headingDegrees`, domain) is at the marker in its centre.
- The renderer reports the view with every rendered frame (`onViewRender`), and `undefined` without a terrain, which hides the
  compass. Only a changed heading touches the page: the strip is shifted by a CSS transform.
- Top centre, or beside the search field where the middle is not free, its letters level with the text of that field; in windows below 920 px and on phones below the search field, which spans the width there. Only the size of the window decides its place: it stays there while a side sheet or the menu lies over it; the loading message goes below the compass.
  It takes no pointer input, so the map can be dragged through it.
- White with a light shadow and no background in both themes, as it lies on the sky and the terrain (chosen by the maintainer
  2026-12-25 over a strip on a surface, a small needle icon, a compass rose and a needle with the direction as text).

## Performance Guidelines

- The low-poly terrain is a single draw call: ≈ 77 k triangles for Obertauern and 265 k for the Arlberg at `maxErrorM` 8 and
  `steepErrorM` 2.5.
- The full grid (`maxErrorM` 0) has up to 1024² ≈ 1 M vertices, still fine on WebGL2; above that use LOD or
  down-sampling.
- `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))` at rest, 1 while the camera moves
  (from the second frame of a movement until it comes to rest; NFR-PERF-006).
- On phones (`pointer: coarse`) the surface texture is at most 2048 px instead of 4096 px
  (16 MB instead of 64 MB of GPU memory).
- Backend textures (aerial, OpenTopoMap) are requested with up to 8192 px on desktops, capped at
  the GPU's `MAX_TEXTURE_SIZE` (`maxRemoteTextureSize`): 4096 px over a region left the 0.3 m orthophoto at ~3 m/px,
  blurry close up and on steep slopes. At most 256 MB RGBA (Damüls 4660 × 7217 ≈ 135 MB); the land cover drawn in
  the browser stays at 4096 px.
- The setting `Performance stats` (FR-SET-007) shows a panel top right (`RenderStatsOverlay`, refreshed every
  0.5 s): frames per second while rendering (`idle` at rest – frames are rendered on change only, or about 30 per second while lifts in view move),
  mean CPU time per `render` call, draw calls and triangles of the last frame, geometries and
  textures in GPU memory, depth range and pixel ratio. Meant for measuring on a device.
  `?stats` in the URL switches the setting on, and it stays on for the device until switched off.
- Render on demand (only when controls change or on resize) instead of a continuous loop
  where possible; damping requires rendering while the controls are settling. Moving lift vehicles need frames at rest
  too, but only while some are in view and near (see "Lift vehicles").
- Features (M4/M5): lifts as lines via `LineSegments2`/`LineMaterial` (fat lines); runs as draped
  surfaces (see "Pistes"); forests as one canopy solid (M5, ADR-0013, ADR-0041);
  labels as HTML flags (see "Labels").

## Feature Draping (M4+)

- Feature coordinates are projected with `LocalProjection`; `y = terrainHeightAt(model, x, z) + offset`.
- Lines are densified (e.g. every ≤ 15 m) before draping so they follow the terrain. `SegmentBuilder` then drops the
  points that lie within 2 cm of the line through the others, i.e. most of those on one terrain triangle: every segment
  costs six triangles. Measured 2026-12-26 in the same view: 1.04 → 0.76 M triangles per frame in Damüls-Mellau,
  1.81 → 1.41 M on Ski Arlberg.
- Aerial lifts are NOT draped (`buildLifts`, [ADR-0014](adr/0014-lift-pylons-from-cable-clearance.md)): two parallel straight cables (one per direction,
  `cableSpacing` apart) between the nodes of the OpenSkiData line. The stations hang the cables
  `cableHeight` above the ground; every inner node counts as a pylon (heuristic: OSM pylon nodes
  are practically the inner nodes of the lift way, and OSM has no pylon heights).
- Pylon heights (`cableProfile`): pylons start at `pylonMinHeight` and are raised until the
  straight cable keeps `cableClearance` above the ground along every span, capped at
  `pylonMaxHeight`. The profile is computed on the whole line before clipping to the terrain.
- Added pylons: some lifts have no pylons in OSM, only their stations (e.g. Gratl in Sölden). For chair and combined lifts
  a span over 300 m is divided evenly into spans of at most 150 m: of the chair lifts mapped with pylons only 0.5 % have
  such a span, of the combined lifts 2 % (OpenSkiData, 2026-12-30). Gondolas and cable cars are not filled, as 35 % and
  78 % of them really have one. Then, for all aerial lifts: where the cable still lacks
  the clearance with the pylons at their maximum height, `cableProfile` adds one at the worst place of the line, at least
  40 m from the nodes next to it, and starts again, until every span is clear or too short for another. Other lifts whose
  cable is clear stay as they are mapped, and so do lifts with a tunnel (`tunnel`, e.g. the Tunnelbahn Fleißalm in
  Heiligenblut), whose cable is rightly below the ground.
- Pylons are solid boxes in the layer's `smallObjects`, hidden from afar (see "Small Objects"): a square mast (`pylonWidth`) from just below
  the ground up to the cable, and a crossbar across the lift (bisector of the adjacent spans)
  10 % longer than `cableSpacing`. Surface lifts stay single lines draped at `surfaceOffset`.
- Surface lifts through tunnels (`tunnel`, mostly funiculars, e.g. the Gletscherexpress in the Pitztal): dashed on the
  surface above like tunnel runs, dashes and gaps of `lifts.tunnelDashM` metres, and no forest aisle. Aerial lifts
  with the flag are drawn as usual: their tunnels are taken as short sections. The hover highlight stays a
  continuous line.

### Lift vehicles (FR-FEAT-023)

Chairs, gondolas and cable cars hang on the drawn cables and can move along them ([ADR-0048](adr/0048-moving-lift-vehicles.md)). The domain
(`ski/lift-vehicles.ts`) builds them with the lifts as `LayerGeometry.vehicles`, one entry per lift line, and `placeVehicles`
gives their places at a time; `LiftTraffic` (Three.js adapter) draws each lift as one instanced mesh.

- `chair_lift`, `gondola` and `mixed_lift` (chairs and gondolas in turn) circulate: up on the right-hand cable, half round
  the wheel, down on the left-hand one. `cable_car` has a cabin on each cable, which wait 25 s at the stations, pass each
  other half way and speed up and slow down evenly. Zip lines and surface lifts have none.
- Speed: length / ride time (OSM `duration`), 1–12 m/s; else 2.5 m/s for fixed chairs, 5 m/s for detachable ones (tagged,
  or from 6 persons), 5.5 m/s for gondolas, 9 m/s for cable cars. Spacing: speed × 3600 × occupancy / capacity, 10–200 m;
  else 16 m, 36 m and 70 m. Chairs and gondolas get wider with their occupancy.
- Sizes are true metres, hanging at most 5 m below the cable (`cableClearance` is 6 m). Vehicles outside the terrain are
  left out.
- A lift is placed and drawn only while its way is in view and within `lifts.vehicleDistance` of the camera. While one is and
  the lifts move, the scene is rendered about 30 times per second at rest, without updating the labels; otherwise the renderer stays idle.
- They move only with `lifts.vehiclesMove` (default `false`, so that phones rest near a lift). Otherwise, and with reduced
  motion, they are shown but stand still, and no extra frames are rendered. `scene-composition.ts` hands the renderer the
  condition as `liftsMove`, asked with every frame, so it can depend on more later (device, selection).

## Pistes (M4)

### Estimated difficulty (Q11)

Downhill runs without `piste:difficulty` get an estimated one before they are drawn
([ADR-0032](adr/0032-estimated-run-difficulty.md), domain `withEstimatedDifficulties` in
`difficulty-estimate.ts`), in this order; the first that gives one wins:

1. **Area ↔ centre line** (`area`): an area takes the difficulty of the mapped line runs inside it, the difficulty
   with the longest length inside wins (at least 30 m). A line with at least half its length inside a mapped area
   takes the area's difficulty.
2. **Same run** (`run`): a piece takes the difficulty of the mapped pieces of its run (`groupRuns`: same number or
   name), the longest wins.
3. **Adjoining runs** (`neighbours`): a line both of whose ends join mapped line runs (within 25 m) takes their
   difficulty if they all have the same one (e.g. a short link between two blue runs).
4. **Gradient** (`gradient`): the steepest gradient held over at least 50 m (lines: along the line, over 30 m
   windows; limits 25 % / 40 %, as ÖNORM S 4611 and DIN 32912) or 2 500 m² (areas: terrain fall line on a 10 m
   lattice; limits 35 % / 47 %, since the fall line is steeper than the way across it) gives `easy`,
   `intermediate` or `advanced`; measured on the true heights of the shown terrain. Never `freeride`.

Tunnels get no gradient estimate; other uses than `downhill` are not estimated. Measured by leaving out known
difficulties in eight Alpine ski areas (Damüls-Mellau, Obertauern, Lech/Zürs, Ischgl, Laax, Val Thorens, Sölden,
Zermatt; 2026-12-16): areas from centre lines 95 % right, same run 89 %, adjoining runs 67 %, gradient about 50 %
(a third class would be 33 %; blue and black are rarely swapped).

An estimated difficulty is coloured like a mapped one; the details panel marks it: "Intermediate (estimated)" and
a fact "Difficulty – Estimated from the gradient" (icon `estimate`); the map does not draw them differently (decided
by the maintainer 2026-12-16). The ski-area card counts them with their estimated difficulty (FR-SEARCH-013): their
computed lengths are added to OpenSkiData's (which has them as `other`).

The estimate is an urgent job of the geometry workers (`RunDifficultyEstimator`, same queue as the layers): once per selection,
as soon as the terrain is built, `RegionData.skiFeaturesOnTerrain()` sends all lifts and runs and gets them back with
the estimates. The runs layer (also when categories are switched) and the ski-area card (`OpenSkiAreaUseCase`) both
use that result; hiding runs does not change it. The runs layer's data therefore waits for the terrain.

Cost (Node, 2026-12-16, terrain 1024²): the estimate takes 1–7 ms per ski area (Damüls-Mellau 7 ms, Les Trois
Vallées 7 ms with 1 637 runs; with a fifth of the difficulties removed at most 49 ms), against 0.8–4.1 s for the
whole runs build; the main thread only measures the lengths of the estimated runs for the card. Only runs whose
bounding boxes overlap (or come within the join distance) are compared, and only pieces sharing the number or name
of a piece without difficulty are grouped.

### Surfaces and lines

Runs are vector geometry, sharp at any zoom and visible in every texture mode
([ADR-0010](adr/0010-vector-pistes.md)). Domain `buildPistes(features, model)` returns two
surfaces (non-indexed triangles, sRGB vertex colours via `runColor`: downhill runs by difficulty (see below), other runs by
their use – `nordic`, `skitour`, `sled`, `snow_park`, `hike` –, anything else `unknown`) with their outlines
and one line layer (centre lines). Areas and bands show the runs well enough, also from afar; the centre
lines are optional and switched off with `centerLineOpacity` 0 (kept e.g. for debugging; decided by the
maintainer 2026-12-13, ADR-0010 had them always on). Any part with opacity 0 is not built at all:

- **Tunnels** (`tunnel`, e.g. the Wäldeletunnel in Damüls): no fill, no band, no centre line and no
  forest aisle; instead a dashed line on the surface above (map convention), drawn like the
  outlines (`outlineOpacity`, `outlineWidth`), dashes and gaps of `tunnelDashM` metres, and a portal at both ends
  (see Tunnels and galleries).

- **Areas** (`isArea`): rings are regrouped into outers and holes by containment depth,
  triangulated with `earcut` and cut along the terrain triangles (in grid coordinates), so the
  fill lies exactly on the surface (+1 m); `areaOpacity`, draped outline.
- **Line runs**: a centre line, and a band of an estimated 20 m width (the same `areaOpacity` as the areas; its outline
  marks it) where they lie outside the shown areas (of any colour); inside, the area shows the run. Where a line enters an
  area, its band reaches half its width further, so its straight end is hidden below the area. Lines with at least
  `coveredFraction` of their samples inside areas (default 1) get no band at all. If OpenStreetMap gives a line and the
  area around it different difficulties, the area's colour shows, with the centre line in that of the line (Sölden:
  the blue 1b inside the red area of run 1).
  The band is built as a polygon (`bandShape`: both sides offset by half the width, round on the outer
  side of bends, the loops on the inner side of tight bends cut off) and filled like an area (triangulated and
  cut along the terrain triangles), so it lies on the terrain everywhere and has no overlapping corners in
  bends. Where a line gives no simple polygon (it crosses itself or turns back within the width), it is halved
  at a vertex until every piece gives one, and a disc closes each joint; the outline is the border of the
  union (the parts of every polygon not inside another one). Bands are outlined like the areas (both edges and both
  ends, outline style), so a band stands out from the ground and from lifts or runs crossing it.
- The run convention of the ski area (OpenSkiData) gives every difficulty a colour (`difficultyColor`), on the map, in the
  details panel and on the ski-area card; the estimate of missing difficulties is the same everywhere (Q11):

  | Convention | `novice` | `easy` | `intermediate` | `advanced`, `expert`, `extreme` | `freeride` |
  |------------|----------|--------|----------------|---------------------------------|------------|
  | `europe` (default) | green | blue | red | black | orange |
  | `north_america` | green | green | blue | black | orange |
  | `japan` | green | green | red | black | orange |

- Runs of the same colour (difficulty) read as one: an outline is left out where it lies inside another
  area or band of that colour or on its border (within 0.5 m, e.g. the shared edge of neighbouring areas).
  Runs of different colours keep their borders.
- Drawing order: bands first, areas on top (areas are mapped, bands only estimated). Each surface carries
  its outline (`DrapedSurface.outline`), drawn right after it. Outlines of bands are left out inside areas of any
  colour, since they would shine through.
- Overlapping runs of one surface: the easier run shows (in Europe blue > red > black; `difficultyRank` by OSM
  `piste:difficulty`, unknown last), since runs are added easiest first and the stencil keeps the first
  one drawn per pixel. Outlines are not ranked.
- Everything is clipped to the terrain bounds.
- Opacities are applied against white (`onWhite`): areas, bands, outlines and centre lines are drawn
  opaque in their colour blended with white, so runs look the same on snow, rock or forest – as if on
  white ground – and the ground below never shows through (e.g. rock under a run).
- Surfaces are indexed meshes (`DrapedSurface.indices`, `DrapedSurfaceBuilder` in `draped-surface.ts`): points of the cut pieces at the same place
  (within 1 mm) and with the same colour are stored once. Mapped areas are narrow (≈ one terrain
  cell on average) and finely noded, so nearly every cell they touch is cut into many pieces;
  sharing keeps ≈ 20 % of the corners (bands ≈ 35 %): Damüls-Mellau-Faschina 0.11 M instead of
  0.59 M area points, Ski Arlberg 0.16 M instead of 0.80 M.
- The renderer draws each surface as a `MeshLambertMaterial` (transparent if its opacity is < 1) (no depth write,
  negative `polygonOffset`) with its own stencil value (`NotEqual` / `Replace`), so overlapping
  triangles of a surface are blended once. Both sides are drawn in one pass (`forceSinglePass`); Three.js would draw a
  transparent double-sided mesh twice, with every triangle of the runs, roads and water. The surface material has a positive `polygonOffset`.
  Lines are `LineSegments2`: outlines (borders of runs mapped as areas and of the bands) and centre lines (runs mapped as
  lines) are separate layers with their own width and opacity. A line layer with
  opacity < 1 gets a stencil value after the surfaces as well, so segment joints are not darkened.
  All lines are drawn in the transparent pass after the surfaces, which lie at the same height, so
  opaque lines (e.g. outlines blended against white) are not covered by them.
  Lines on the terrain (`FeatureLayer.onTerrain`: runs, streams, road tunnels) get a `polygonOffset` of half their width, otherwise the
  ground and surface lifts show through them from afar. Three.js draws the round end of a segment at the depth of its end
  point, which only hides that as long as the segments are very short. Lift lines get none, so they do not cover the runs.

All values named above (opacities, widths, offsets, colours) are the initial values of the
rendering style; the current defaults are in `rendering-style.json`.

## Map Layers

Everything drawn on the terrain besides the texture is a **map layer**
([ADR-0011](adr/0011-map-layers.md)). A layer implements the application port `MapLayer`
(`application/ports/map-layer.ts`):

```ts
interface MapLayer {
    id: string;
    title: string;
    loadingSubject?: LoadingSubject; // shown in the status while the layer loads and builds (only `runs`)
    objectCategory?: ObjectCategory; // not loaded while switched off (FR-FEAT-006)
    dependsOn?: readonly LayerSetting[]; // built again when one of them changes: units, label or run categories
    urgent?: boolean;                // built before the others (lifts, runs)
    load(data: RegionData): Promise<LoadedLayer> | undefined;
}
interface LoadedLayer { attribution: string; build: LayerBuild } // plain data: kind, input, style
interface LayerGeometry {
    lines: FeatureLayer[]; surfaces: DrapedSurface[]; solids: SolidMesh[]; ground: Float32Array; smallObjects: SolidTile[]; labels: Label[];
    vehicles: LiftVehicles[];
    targets: FeatureTarget[]; liftStations: LiftStationOutline[]; // for hovering and selecting, see "Feature Info"
}
```

- Objects are switched by category (FR-FEAT-006, domain `object-category.ts`; a layer names its `objectCategory`): `forests`
  (forest, single trees), `buildings` (buildings, dams), `water` (water, streams), `roads`, `rocks`, `avalanche-barriers`. Layers of a category
  switched off are neither loaded nor built; switching removes them from the scene (`SceneRenderer.removeLayer`) with their
  attribution, or builds them from the shared `RegionData`. Kept as `?objects=<category,…>` (`?objects=` for none).
- `RegionLoader` creates one `RegionData` per selection and starts all layers with it, together
  with the terrain. Once the terrain model exists, the `LayerGeometryBuilder` port turns each
  `LayerBuild` into geometry (`buildLayerGeometry`, domain) – in a Web Worker
  (`WorkerLayerGeometryBuilder`, two or three workers with one queue, one job at a time each, terrain posted once per
  model and worker without its colours and texture coordinates, buffers transferred, [ADR-0045](adr/0045-geometry-worker-pool.md)) or, without `Worker`, on the main thread – and the loader passes it to
  `SceneRenderer.showLayer(id, geometry, drawOrder)` ([ADR-0021](adr/0021-region-data-and-geometry-worker.md)).
  Builds of a superseded selection are aborted (ticket signal). `undefined`
  means "nothing for this region" (e.g. lifts and runs without a ski area). A failing layer only
  reports `<title> unavailable: …`; the terrain and other layers stay. Results of superseded
  selections are dropped.
- The renderer draws only these primitive kinds: `lines` (`LineSegments2`), `surfaces`
  (transparent, stencil per surface), `solids` (opaque `MeshLambertMaterial`, vertex colours,
  flat shading; no vertex normals, the shader takes each triangle's normal), `ground` (triangles added to the terrain, see "Tunnels and galleries"), `smallObjects` (solids in tiles, see "Small Objects"), `vehicles` (instanced meshes, see "Lift vehicles") and `labels` (HTML flags, see "Labels"). Each layer's objects are replaced/disposed as a group.
- Listed in `mapLayers` (`application/layers/map-layers.ts`), in this order: `LiftLayer` (`lifts`), `LabelLayer` (`labels`), `WaterLayer` (`water`), `RoadLayer` (`roads`), `BuildingLayer` (`buildings`), `DamLayer` (`dams`), `RestaurantLayer` (`restaurants`, targets and pins only), `SkiServiceLayer` (`ski-services`, likewise), `MedicalLayer` (`medical`, likewise), `TransportLayer` (`transport`, likewise), `LiftTargetLayer` (`lift-targets`, likewise),
  `ForestLayer` (`forest`), `RockLayer` (`rocks`), `TreeLayer` (`trees`), `AvalancheBarrierLayer`
  (`avalanche-barriers`), `StreamLayer` (`streams`) and `RunLayer` (`runs`). This is the drawing order (`drawOrder`):
  surfaces and lines of later layers cover those of earlier ones at the same height, so the runs lie over roads and water.
  The workers start with the urgent layers (`MapLayer.urgent`): the lifts, which take milliseconds, and the runs, the longest
  build. The others follow in this order: lakes, rivers and main roads have a large visual effect and come early. Data is shared through
  `RegionData`: land cover, ski features and buildings are fetched once per selection although
  the texture and several layers use them; the HTTP adapters do not cache.
- `searchLayers` (`application/layers/search-layers.ts`) lists the layers the search is built from (FR-SEARCH-021): a new layer with
  things to find belongs there too. They are never shown; for the runs `RunTargetLayer` builds the targets without surfaces.
- **Solids must be closed meshes.** They are rendered single-sided (`FrontSide`) with flat
  shading, so every missing, flipped or vertical sliver triangle shows as a hole. Triangles are
  counter-clockwise seen from outside (`SolidBuilder.addTriangle`); points shared by neighbouring
  pieces must be computed identically (same inputs, same precision – no `Float32Array` caches
  for values that are also computed fresh). Only bottoms below the ground may stay open. Test
  this with a directed-edge check (every edge has a reverse partner), see
  `test/domain/map-features/forest-canopy.test.ts`.

**Adding a layer:** backend – a `MapLayerDefinition` (Overpass selectors + `toFeatures`, and a `version` to raise whenever its features change), a DTO in
`contracts/map-layers.ts` (`MapLayerFeatureDtos`, `MAP_LAYER_IDS`) and a `TO_DTO` entry in the
route; frontend – a repository adapter (using `fetchLayer`, added to `RegionDataSources` and `RegionData`), a domain
builder returning `LayerGeometry` parts with a `LayerBuild` kind in `buildLayerGeometry`, a style
section in `rendering-style.json` and a `MapLayer` listed in `mapLayers`. A layer built with the units or the shown label or
run categories names them in `dependsOn`, so it is built again when they change; a test compares this with what it reads.

## Labels (M6)

Peaks and places are named by flags ([ADR-0026](adr/0026-html-flag-labels.md), FR-FEAT-007, FR-FEAT-019).
`LabelLayer` loads the `peaks` and `places` layers (`HttpLandmarkRepository`, `RegionData.landmarks`);
`buildLabels` (domain, in the worker) turns them into `Label`s with a foot point on the terrain:

- Places: `city`, `town` and `village` only; hamlets, single farms and field names (`locality`) are too many.
  Subtitle: the terrain's elevation at the place node (OSM rarely maps one).
- Peaks: named `natural=peak` only (no saddles), in the top part of the terrain's elevation range
  (`peakTopFraction`; lower ones are hills in the valley) and with no higher named peak within `peakDominance`
  (foresummits and side peaks give way). Elevation (for the selection) is the mapped `ele`, else the terrain's;
  only a mapped `ele` is shown as subtitle.
- Priority: larger places first, places before peaks, higher peaks before lower ones.

`HtmlLabelView` (in `ThreeSceneRenderer`, updated after every render) draws each flag as one DOM element in an
overlay over the canvas: a half-transparent white pole upright on the screen, standing on the projected foot point,
`poleHeightFactor` times as high as the panel and at least `minPoleHeight` rem; the panel (translucent, blurred
backdrop, name and small elevation, the same for peaks and places) hangs at its top right. Up to `fullSizeDistance` from the camera a flag has its
full size, farther ones shrink with the distance down to `minScale`. Flags behind the camera, out of view or farther
than the distance of their label category are hidden (`labels.categoryMaxDistances.<category>`: peaks, places and medical
25 km, lift stations 10 km, restaurants, ski services, public transport and parking 3 km); `maxDistance` holds for hover and
selection flags and the stops of a shown bus line. There is no occlusion by the terrain and no declutter: both made flags flicker while
the camera moved; overlapping flags all show, nearer ones in front. Colours and type sizes are in `styles/labels.css` (rem). Peak and place flags carry a pin on their pole, centred on the title line (`Label.icon`: mountain for peaks, house
for villages, city for towns and cities; slate and blue). Hover and selection flags are hoisted instead: the pole grows up from the foot (`clip-path`, 0.25 s) carrying the
feature's pin at its top (`FeatureInfo.icon`: Temaki icons (CC0, `temaki-icons.ts`) for chair and combined lifts (chair), drag lifts, rope tows and magic carpets (pole), T-bars, J-bars and platters, Font Awesome's train for funiculars and railways, its cable car for other lifts, skier for runs, in the lift colour or the colour of
the run's highest piece; a restaurant raises its own pin instead), then the panel
unrolls to the right (0.15 s); they are lowered when they go, and a hovered flag becomes the selection flag in place
(`instant`). Other flags and pins fade in when shown
and out (0.2 s, `LABEL_FADE_MS`) before they are removed, e.g. the hover flag moving to another feature; nothing
fades while a flag passes its distance or leaves the view. Reduced motion (FR-SET-003) turns the fades off.

Peaks, places, restaurant pins, ski service pins, medical pins, lift station pins, public transport pins and parking pins (see Feature Info) are switched
separately in the layer panel (`SetLabelCategoriesUseCase` rebuilds the labels, restaurants, ski-services, medical, transport and lift-targets layers) and kept as `?labels=<category,…>`
(`UrlLabelCategoryStore`, left out for the default: all but ski services, medical, public transport and parking, which are off until chosen;
`?labels=` for none).

## Feature Info (M6)

Lifts, runs, restaurants, ski services, medical places and transport (bus stops, train stations, parking) can be hovered and selected (FR-FEAT-008,
[ADR-0028](adr/0028-feature-picking-in-screen-space.md)). The run layer carries its `FeatureTarget`s, built in
the worker with the geometry (`buildRunTargets`); the lift targets come from the `LiftTargetLayer`, which draws
nothing and loads the lifts and the buildings (`buildLiftTargets`, `buildLiftStationPins`), so the lifts themselves
show without waiting for the buildings; the buildings layer carries the lift station
outlines (`buildLiftStationOutlines`). The `RestaurantLayer` draws nothing; it loads the POIs and the buildings and
carries only the restaurant targets (`buildRestaurants`); the `SkiServiceLayer`, `MedicalLayer` and `TransportLayer`
likewise theirs (`buildSkiServices`, `buildMedical`, `buildTransport`). The restaurant, ski-service and medical layers
share how they load and hide their places (`loadPlaces`). All build on `buildPoiTargets`.

**Targets**
- A lift is one target. Aerial lifts: highlight lines are the two cables and every pylon (mast and crossbar), exactly
  as drawn (`cableLines`, `pylonLines`); picked by the line between the cables with a band of half the cable spacing
  to either side, so the space between the cables hits too. Surface lifts: the draped line, no band.
- Lift stations: a station building belongs to the lift whose end (centre line) is nearest to its footprint (0
  inside), at most 40 m; lifts whose ends are within 3 m of that distance share it. Highlighted as roof ring and
  corner edges, 0.5 m outside the block.
- Runs are grouped (`runPieces`): pieces with the same number (`ref`, case-insensitive) belong together within
  150 m of each other, whatever their names and difficulties; without a number the same name, likewise; unnamed
  pieces only where they touch (25 m) and have the same uses and difficulty. The number wins over the name
  (Obertauern: "Panorama" is 10a to 10d). A piece with several numbers (`41, 43`, also with `;` or `/`) belongs to every one of these runs;
  it is hit for the one with the longest way through it, and title and number are those of that run. Entries of the list without a
  digit (longer than two letters) are tours along many runs (Saalbach: `The Challenge`) and are left aside; a piece with a tour only
  goes by its name, without one by the tour. Pieces without number and name that start and end within 25 m of the same run are
  variants of it and belong to it, with their difficulty (Damüls: 2 "Uga"); those linking two different runs stay on their own. Only centre lines are targets: run areas and tunnels are left out (a large
  area may hold several runs, and switching between area and line while hovering was irritating). Picked by the
  centre lines with a band of half `runs.estimatedWidth`.

- Restaurants: gastronomy POIs (`restaurant`, `fast_food`, `cafe`, `bar`, `pub`, `biergarten`, `alpine_hut`; not
  `wilderness_hut`). Picked by a circle of 15 m around the location (a point with that band) and, where the
  restaurant has a house, anywhere on it (`pickAreas`: inside the screen hull of the block's corners on the ground
  and the roof; the flag stands on the roof centre, also when the circle is hit: `flagAnchor`). The house is the building with the POI's OSM id (mapped
  as a building) or the smallest building whose footprint is within 3 m of the point. Highlighted in the hut colour as
  the house outline (roof ring and corner edges, like lift stations), or as the circle on the ground without a house;
  the circle stays a hit zone either way.

- Transport, like restaurants (circle of 15 m, building, `flagAnchor`): bus stops (`highway=bus_stop`), train
  stations (`railway=station`) and parking lots (`amenity=parking`) from the `pois` layer. A bus stop is never joined
  with a building (not its own outline, e.g. a shelter, nor a house it lies in or next to): it is the circle on the
  ground, its pin and flag at the stop (`PoiMarker.standalone`); fuel stations and parking
  along the road (`parking=street_side`, `lane`, `on_kerb`, `half_on_kerb`, `shoulder`) are left out, as is parking
  that is not public (`access` other than none, `yes`, `public`, `permissive`; 107 of 406 in the OSM cache, mostly
  `customers`), except customer parking of a lift or railway (operator or name containing `bahn`, `lift`, `ÖBB`, …:
  `Bergbahnen Mellau`, `Bahnhof Langen`), whose customers are skiers and passengers, and so are guest
  parking lots whose name or operator names accommodation (`namesAccommodation`: `hotel` anywhere in a word, or a word
  starting with `apt`, `apart`, `appart`, `pension`, `garni`, `gästehaus`, `ferienwohnung`, `ferienhaus`, `chalet`,
  `residenz`, `residence`, `résidence`, `residenza`, `hostel`, `lodge`, `albergo`, `auberge`, `gîte`, `guesthouse`,
  `b&b`; 18 of 406 in the OSM cache), parking lots in or within 3 m of a building that is not their own outline
  (`PoiMarker.inBuilding`: hotel garages, often unnamed; a parking garage mapped as the building itself stays, as does
  parking in a lift station; about 26 more of the 406), and so are
  parking lots out of reach in winter (`withReachableParking`; OSM rarely tags winter closures): centre more than 60 m
  from every road (reached by a track only) or more than 1 km from every lift end (summer and village parking). Without
  roads or lifts that test is skipped. Bus stops of
  the same name (case-insensitive) within 80 m of another are one stop at their mean position (`groupBusStops`; OSM
  maps a stop once per direction). Highlighted in their pin colour (`transport.publicTransportColor` for bus stops and
  their bus lines, `transport.stationColor`, a shade apart, for train stations, `transport.parkingColor` for parking). A stop served by bus routes (FR-FEAT-020) carries the ways of each of
  its lines in the region (`FeatureTarget.busLines`, draped 2 m above the terrain), which are not part of its highlight
  and not picked: several lines at once would be confusing. One of them is shown from the details panel.

- Lift stations (like restaurants and their houses): the station buildings (category `lift-station`, mapped or
  made from station nodes) of aerial lifts; surface lifts lie flat on the ground and get none. A building belongs to
  the lift end (bottom or top of its longest pick line) nearest to its footprint, within 40 m; each end takes its
  nearest building (`buildLiftStationPins`). The building is hit as part of the lift (`pickAreas`), and while the
  label category `lift-stations` is shown it carries a pin on its roof centre (cable car, lift colour, ids
  `<lift>:bottom|top`, `targetId` the lift, always shown up to `labels.categoryMaxDistances.lift-stations`, 10 km; `pickPins`). Hovered on the
  building or pin, the lift's flag stands on the pin, raises it and is titled by the building's OSM `name` (e.g.
  `Talstation Uga-Express`), else, or when that name only repeats the lift's name (or the `;`-separated names of the
  lifts sharing the station), `<lift> – Bottom station` / `– Top station` (`stationTitle`; 475 of 628 station buildings
  in the OSM cache are named, many only after their lift). The lift's details panel does not list station names; hovered on the track, the flag follows the pointer and brings its own pin. Moving between station
  and track shows the flag anew. Pins are hit before areas and lines of their kind (within the tolerance plus
  `PIN_RADIUS_PX`).
- Restaurant pins (discoverability without hovering): while the label category `restaurants` is shown, every
  restaurant gets a pin (`Label` of kind `pin`, same id as its target): a round badge of 1.5 rem in the hut colour
  with a white Font Awesome icon by kind (utensils; house for mountain huts, mug for cafés, beer mug for bars, pubs
  and beer gardens, burger for fast food), centred on the roof centre or the location, no text. Scaled with the
  distance like the flags, shown up to `labels.categoryMaxDistances.restaurants` (3 km; Ski Arlberg has several hundred restaurants).
  The pin is hit too (`pickPins`, within the tolerance plus the pin radius, 12 px) and stays shown while its restaurant
  shows the hover or selection flag: it then rides up with the top of the hoisted pole (0.25 s, same easing), centred on the title line, drawn in front of the
  flag (`pin-raised`, CSS `translate` transition), and back down when the flag goes.
- Ski services (`SkiServiceLayer`, `buildSkiServices`): ski shops, ski rentals and ski schools from the `pois` layer,
  hovered and selected like the restaurants (circle of 15 m and their house), flag with name and kind (`Ski shop`,
  `Ski rental`, `Ski school`), details with opening hours, website, Facebook, phone (`tel:`), email (`mailto:`),
  address, rental (OSM `rental` values by name, e.g. `Skis, Ski boots`), repair, sports (`Lessons` for schools), brand,
  operator, wheelchair and elevation, each only where mapped. Pins while the label category `ski-services` is shown (off
  by default), in `skiServices.color` (purple): shop, tags (rental), graduation cap (school); wins over transport when
  both are under the pointer.
- Medical (`MedicalLayer`, `buildMedical`): doctors, pharmacies, defibrillators, first-aid and mountain-rescue posts (POI
  category `safety`), hovered and selected like the restaurants, flag with name and kind; details with the place of a
  defibrillator, opening hours, phone, website, Facebook, email, address, speciality, operator, indoors/outdoors, wheelchair
  and elevation, each only where mapped. Pins while the label category `medical` is shown (off by default), in
  `medical.color` (red): heart with pulse (defibrillator), first-aid kit, doctor, prescription bottle (pharmacy), ambulance
  (mountain rescue). They show from far away, up to `labels.categoryMaxDistances.medical` (25 km, like peaks and places).
- Transport pins: like the restaurant pins, while the label category `public-transport` (bus stops and train stations,
  green: bus, train) or `parking` (blue: a white P) is shown; up to their `labels.categoryMaxDistances` (3 km each).
- A hidden label category (`restaurants`, `ski-services`, `medical`, `public-transport`, `parking`) is not hovered or selected either: its layer
  carries no targets (lifts stay hoverable without their station pins).
- A result of the search (FR-SEARCH-023) brings its own target (`showFoundPlace`), so it is highlighted and flagged although no layer
  has it; it stays selected when layers are switched, until the terrain goes. A peak or place gets a flag like a selection
  (full size, in front, from any distance); the flag of the labels layer is hidden meanwhile.
  Pins at the same point (within 2 m, e.g. a restaurant in a lift station, or two lifts sharing a station) are fanned
  out side by side on the screen, 1.75 rem apart at full size (scaled like the pins), centred on the point and ordered
  by id; picking hits each where it is drawn (`HtmlLabelView.pinShiftPx`), pins of any kind before areas and lines (so a
  lift station's pin is hit although it lies in a restaurant's house), and a flag raising one stands under it.

**Picking** (`pickTarget`): in screen space against the pick lines of all targets, once per animation frame while
the mouse moves without a button pressed. Tolerance 8 px for the mouse, 20 px for a finger, plus the band of the
target converted to pixels at its distance. Restaurants win over transport, transport over lifts, lifts over runs. A line point more than 3 % + 30 m behind the
terrain point under the pointer is hidden. A click (mouse moved < 10 px) or a single tap selects; a tap waits
300 ms for a second one, so a double tap and drag (rotate, FR-CAM-001) selects nothing. Clicking beside every
feature or closing the panel (×, Escape) clears the selection.

**Highlight**: the lines of the hovered and of the selected target as fat lines over everything (render order
after all layers): a white halo (9 px) under a core (4 px) in the colour of every piece (lifts in the lift colour,
run pieces by their own difficulty), depth-tested with a polygon offset towards the camera (−4) so that the terrain
does not cut holes into them from afar. Highlight lines lie 1.5 m above the drawn ones. The ring of a restaurant or
transport stop without a house grows from its centre to its full size when shown (`FeatureTarget.growFrom`, 0.25 s,
ease-out like the flag's pole; scaled about the centre in all three axes, so on an even slope it stays on the terrain);
not when a hover becomes the selection, nor with reduced motion (FR-SET-003).

**Stacking** (`HtmlLabelView`): nearer labels in front of farther ones within a tier; the tiers from the back are
other flags and pins, focused pins (a shown bus line's stops), flags of features (the selection) and the hover flag on
top of everything; a raised pin stands just in front of the flag that raises it.

**Hover flag**: a flag like the peak flags (`HtmlLabelView`, kind `feature`, always full size) with the title and a
short subtitle (lift: type · seats · ride time; run: difficulties · length; restaurant: category; transport: kind · spaces), standing on the
picked point; a run's number stands before its name as in the details panel (`2 Uga`), not repeated where the title has it already (`Run 10`); it follows the pointer along the line (`move`). An unnamed restaurant or transport stop is titled by its
category, without the category in the subtitle.

**Transport category** (`transportCategory`): `Bus stop`, `Train station`, and for parking by `parking`:
`Underground parking`, `Parking garage` (`multi-storey`), `Rooftop parking`, else `Parking`.

**Restaurant category** (`restaurantCategory`, from the OSM tags only): `Mountain hut` (`tourism=alpine_hut`), else
for restaurants and fast food the first `cuisine` value with a name (e.g. `Italian restaurant`, `Pizzeria`,
`Regional cuisine`, `Burger restaurant`; unknown values are skipped), else the kind (`Restaurant`, `Fast food`,
`Café`, `Bar`, `Pub`, `Beer garden`). Names such as "…alm" or "…hütte" are not interpreted.

**Details panel** (`DomFeatureDetailsView`): title (a named lift or run after its number, `FeatureInfo.ref`; the number is
not repeated: a name that is only the number counts as no name, `Run 10` or `Chair lift 5`, and a name that has the number as a word, `5 Familienabfahrt`, stands alone), kind line (e.g. `Chair lift`, `Run · Easy / Intermediate`) and
round colour badges like the map's pins – one per colour, at most 3, ordered by height (the colour of the highest piece
first, on top, carrying the feature's pin icon `FeatureInfo.icon`), several overlapping diagonally – then the key figures of a lift or run (`FeatureInfo.keyFigures`, large, side by side as
in the ski-area card, in the header, so the peek of the sheet shows them too: seats, persons per cabin or persons
(drag lifts), ride time, vertical; for a run length, vertical, mean and max gradient), the tags and the facts, each with an icon (`fact-icons.ts`) and label:

| Lift | Run |
|------|-----|
| Length (along the slope), Stations (bottom → top), Capacity, Speed (length / ride time); as tags: `Heated seats`, `Weather hood`, `Detachable` | What an estimated difficulty comes from; as tags: grooming (e.g. `Groomed`), `Floodlit`; the heights are in the elevation profile |

Yes/no properties of every feature and a run's grooming are tags (`FeatureInfo.tags`, icon and text) in one line above the
facts, wrapping where needed. What is mapped as missing says so (`No terrace`, `Free of charge`, `No wheelchair access`); steps in
between too (`Limited wheelchair access`, `Some vegan dishes`).

In this panel the labels (with their icons) sit in one fixed column, a little wider than the longest
label, so the tables of all features line up (wide screens; in the sheet of phones, which shows one card at a time, as wide as needed); a longer label or value ends in an ellipsis and shows its full text as a tooltip.

A restaurant's panel shows its category and the elevation of the terrain at its location (badge in the hut colour with its pin icon).
A transport stop's panel likewise. A parking lot adds, where mapped: spaces, disabled spaces, fee (yes/no), price
(`charge`), opening hours, Park & Ride and operator. A bus stop or station adds: its lines (FR-FEAT-020), departures (live display, timetable, none), shelter, bench, lit, wheelchair
(yes, limited, no), operator and network (`network:short`, else `network`); the subtitle names the lines. A merged
bus stop has every line once, equipment found at any of its platforms, the best departures board and wheelchair access.
Lines come from the `bus-routes` layer (loaded only while public transport is shown; without it, from `route_ref`
alone): a route serves a stop that lists one of its platforms or stops within 30 m of one (`routesServing`; older routes
list only the stop position on the road). One fact per line number, `Line 40` – `Bezau / Faschina` (the `to` of its
directions, each once; routes without a number by their name), ordered by number (`2` before `10`); lines in
`route_ref` without a route follow as `Other lines`. Without a network of its own the stop takes the one all its
routes share. The label of a line with a route is a link: choosing it shows the line's panel instead of the stop's
(a back arrow in place of the badge returns to the stop): title `Line 40`, subtitle `Bus line · <stop>`, one button per direction (`→ Bezau`;
just the text with one direction) and the stops of the chosen direction in the region in route order as a list with a
dot per stop, the stop of the panel as a filled row, in bold with a large, ringed dot in the primary colour, and the route's `from` / `to` in italics before and after
when they lie beyond the region (`Bezau …`, `… Damüls`). An end is left out when it names one of the stops listed (case, accents and punctuation aside, every word of the shorter name is in the longer one). A route stop belongs to the bus stop listing it as a platform,
else to the nearest within 30 m; consecutive duplicates (stop position and platform) are one. The map shows that line's
ways (both directions) like a selection, in the stop's colour, alone (`HighlightBusLineUseCase` →
`SceneRenderer.highlightBusLine`), and pins on its stops (label layer `bus-line`, also when the transport pins are off):
larger with a thicker ring, up to `labels.maxDistance` and in front; all other pins are muted (35 % opacity, grey) and
a stop's own transport pin is hidden under its line pin (`HtmlLabelView.focusPins`). Back, another selection or closing
the panel removes line and pins. Hovering a stop of the list shows its hover flag on the map (`PreviewBusStopUseCase` →
`SceneRenderer.previewBusStop`, on its roof or line pin); clicking another stop selects it, the flag handing over in
place, keeps the line and shows the line's panel at that stop in the same direction (`SelectBusStopUseCase` →
`SceneRenderer.selectBusStop`, `FeatureDetailsView.showBusLine`).

Yes/no properties whose default is no (heating, hood, detachable grip, lights of a run) show only when yes. Highlight, facts and
elevation profile of a run follow the longest way down through the place hovered or selected (`longestDescents`), without forks: above and
below that place the way takes the longer branch. A forked run thus has one `FeatureTarget` per way; each is hit on the parts it is the longest
way through, so every part of the run can be selected and is in a profile; the trunk selects the longest way of all. Moving the pointer from one
way of a run to another changes the highlight, while the flag stays up. Pieces are ridden in the direction they are mapped (in OSM downhill; measured in seven Alpine ski
areas: right for 99 % of the pieces), so short rises do not end a way; a piece climbing more than 20 m is taken as mapped the wrong way
round. Trails taken both ways (all uses but downhill) lead from the higher to the lower end of every part instead. Pieces meeting within 1 m share their junction; gaps up to
150 m are bridged where more of the run follows than the gap is long (they count with their length, but are not highlighted). Title and number come from the whole
run, difficulty, colours, grooming and lights from the pieces on the way. Length is measured along the slope; the max gradient is the steepest
30 m window of the way.

**Elevation profile** (FR-FEAT-021, `elevationProfileChart`): an area chart below the facts of a run, inline SVG without
a chart library. It shows the heights along the selected way, top on the left, over the distance along the slope, so
it ends at the length in the facts (`FeatureInfo.elevationProfile`, at most 100 points). Heights are drawn twice
as large as lengths, the same for every run, so steepness can be compared; the plot gets as high as that takes, at most
10 rem (phones 12 rem): a steeper run is drawn narrower instead. An almost flat run gets room above it (the axis spans at
least 10 % of the length). The place read (pointer, finger, arrow keys) is
marked on the line, its height and gradient (mean over 30 m, ↘ down or ↗ up; the distance is on the axis) stand beside
the title; on touch, up and down still scrolls the panel. Chart and flag show the same place: selecting a run marks where
its flag stands, and reading the chart moves the flag along the
run (`FollowProfileUseCase` → `SceneRenderer.moveSelectionFlag`, by `FeatureTarget.track`); the camera follows on phones only
(FR-CAM-009). Both stay
there when the pointer leaves or the finger is lifted.

## Water

Two layers (ADR-0025): the `WaterLayer` (water areas and rivers: few features with a large visual effect, built
early) and the `StreamLayer` (streams: many small features with little visual weight, built late). Water areas and rivers
lie in shallow channels of the terrain (ADR-0049, see Terrain Mesh), which stay when the water is switched off; streams
lie on the ground as it is.

`buildWater(features, model, paint, shores)` returns one opaque `DrapedSurface` for the `WaterLayer` (style `water`: lakes
in `lakeColor`, rivers in `riverColor` as bands of `riverWidth` m; as shipped, lakes, rivers and streams share one light
blue: icy, as lakes freeze in winter, but blue enough to stand out from the snow). Water
areas get their
real shape (rings grouped into polygons with holes, `groupRings`); river lines are first simplified to half their
width (`simplifyPolyline`) and then widened to bands (`bandShape`). Like the run surfaces they are triangulated and
cut along the terrain triangles (`addDrapedPolygon` in `draped-surface.ts`, shared with the runs), so they lie
exactly on the grid or the low-poly facets and stay sharp at any zoom. Each layer lies at its own `offset` above the
terrain, below the runs' `offset`, so runs crossing water lie above it. The water also shows over the map-tile
modes. Water areas lie over the rivers, so a river mapped through a lake draws no line in it: their triangles come first
in the surface, and the renderer draws each pixel of a surface only once (stencil).

`buildStreamLines(features, model, style)` draws the streams as lines of constant screen width (style `streams`:
`color`, `width` CSS px, `opacity` so they do not stand out, `offset` m), hidden while the camera is farther than
`maxViewDistance` m from its target (zoomed out to an overview, `FeatureLayer.maxViewDistance`), sampled at the terrain spacing like the
run centre lines: no band polygons and no cutting along the terrain, so the layer takes a few milliseconds instead
of ≈ 150 ms for Obertauern. The layer comes after the water, so the parts of streams inside water areas are cut out
(`outsideRegions`); on islands they stay.

## Roads

`buildRoads(roads, model, style)` (FR-FEAT-014) draws the main roads (`roads` layer) and the minor roads
(`residential`, `unclassified`, `service` from the `paths` layer; `HttpRoadRepository` loads both) like the rivers: each line, simplified to
half its width, becomes a band of its class width (`bandShape`, style `roads.widths`) and is triangulated and cut
along the terrain triangles (`addDrapedPolygon`), as one opaque `DrapedSurface` in `roads.color`, a cleared-road
grey. The roads lie at `roads.offset` above the terrain: above the water, below the runs; high bridges leave it (below). Tunnels are
not drawn as bands, so pass roads do not run over the mountain; `Roads` keeps them apart from the roads on the surface,
so they cut no forest aisle either. OSM splits a road into ways wherever a tag
changes (speed limit, bridge, …) and every band ends flat, so a bend at such a point would stay open on its outer side:
`bandJoints` closes it with a wedge, also between roads of different width.

### Tunnels and galleries (FR-FEAT-022)

`buildRoadStructures(roads, tunnels, model, style)` draws them in `roads.structureColor`, with snow on top
(`roads.structureSnowCover`):

- **Tunnels**: pieces of one class with a common end are joined first, unless a road on the surface meets them there.
  Each end that meets a road on the surface gets a round portal, a concrete arch with a dark mouth, as wide as the road
  plus 1 m on both sides (none at the edge of the region or where a gallery goes on). Above the tunnel lies a dashed line
  in the road colour (`roads.tunnelDashM`, `tunnelLineWidth`), hidden beyond `roads.tunnelMaxViewDistance`, so that long
  tunnels (Arlberg, 10 km) do not cross the overview.
  A slope across the opening would cover it: the portal then starts up to 15 m instead of 3 m before the end of the
  tunnel, where the ground is most level, and where that is not enough it is raised so that at least 60 % of its height stay open
  above the highest ground in front of it; its walls and the dark mouth reach down to the lowest.
  It stands on the surface of the road or run (terrain at its front plus `roads.offset` or `runs.offset`), so that the whole
  opening shows.
- **Galleries** lie on the surface: the road band goes on, below a plain block with a flat roof and a dark opening at both
  ends, without pillars (decided by the maintainer 2026-12-24).
- Tunnels and galleries shorter than `roads.minTunnelLength` are left out.

`buildRunPortals` puts the same round portals (`runs.tunnelWidth` wide, as OSM has no size; narrower than the
20 m estimated for runs, which would look oversized) at both ends of runs through tunnels, as part of the runs layer; their
dashed line is described under Pistes. Surface lifts through tunnels have no portals: some are tagged as a whole, so the
mouths are unknown. A see-through tunnel tube was tried and rejected: it dominated the overview.

**By slope** (decided by the maintainer 2026-12-25): what a tunnel end looks like depends on the distance from the front of the
portal to where the terrain above the tunnel is as high as the ground above its roof (`findPortals`), so a portal is never higher
than the terrain behind it:

- **Steep** (up to 1.3 times that height, from about 38°): an upright portal.
- **Less steep** (up to 3 times, from about 18°): the same portal leans back, by up to 1 m per metre of height, and always less than
  the terrain. The terrain rises into such an opening, so the dark lies over it there. Where the ground is
  higher at one side, the dark starts where the opening leaves the ground, so no dark corner lies before the portal.
- **Level**, or a run or road crosses before (Wäldletunnel in Damüls): a **ramp**, a dark strip of 16 m on the surface (one colour:
  a gradient was tried and distracted), within a concrete kerb of up to 1.5 m; ramps of tubes side by side share one kerb.

The arch is 8 m high, or 2 m higher than a semicircle if that is more. Where the slope ends below its roof it is lower, down to
5.5 m or a semicircle; if that does not fit either, there is a ramp. Tubes side by side (ends within 45 m, same direction) always get the
same: portals if one has enough slope and the others up to 4 times the height, else ramps.

Runs and roads end 5 m behind the front of the portal or ramp (at most at the end of the tunnel), under the dark, so that no gap
shows where they meet it at an angle (`shortenRunsToPortals`, `shortenRoadsToPortals`). Farther in, their
bands would show beside the portals and cover the ramps. Ramps and dark openings are drawn with a polygon offset (`SolidMesh.onGround`), so the terrain does not
cover them from afar. Drawing the tunnel as a body from end to
end was tried and rejected: on level ground and side slopes it stood on the terrain as a dam, cut by every road across it.

Buildings whose centre lies on the road within 40 m before a road tunnel, or 8 m behind its end, are not drawn
(`withoutBuildingsInPortals`): they would stand in the opening.

Ground is added (`LayerGeometry.ground`), so that tunnels and galleries do not stand on the slope as blocks; the terrain hides
what lies below it:

- **Portals** of runs and roads: a mound of 4 m facets in the shape of the arch, with sides that fall at 1.2 m per metre. Above
  the tunnel it rises into the slope, at up to 60 % of the steepness of that, until the terrain is higher, and passes
  smoothly into it. From the front of the portal it rises
  steeply (at most 4 m per metre, and behind a leaning opening), so the opening stays free without a wall beside it; beside a run (for run
  tunnels) or road (for road tunnels) and at its outer edge it rises by at most 2.5 m per metre. Buildings are not looked at.
- **Galleries**: level from the roof to the slope beside it, on each side where that is as high within 20 m and no road lies
  between. The roof lies 6 m above the road, or more where the slope would lift the edge of the road band through it.

The renderer draws added ground with the material of the terrain and takes map coordinates, colour and light from the terrain
below each flat face, so it follows every surface and light setting. `terrainHeightAt` ignores it.

### Bridges (FR-FEAT-024)

OSM marks bridges, but has no heights; the terrain has no bridges either. `layBridges(roads, model, style)` therefore leads the
road straight from the terrain at one end to that at the other:

- Pieces of one class with a common end are joined first, unless a road on the ground meets them there.
- Where the ground (also below the edges of the road) is higher than that line, the road rises over it like a line pulled tight.
- At its ends the bridge is tilted across like the road on the terrain there, and becomes level within 30 m.
- A ramp ends at the height of the bridge it meets. Where the edge of the region cuts a bridge, it goes on level.
- Bridges that nowhere rise `roads.minBridgeHeight` above the drawn terrain stay roads on it. The default 0 draws all of them; at 3 m
  most of those over streams would be left out.

`buildBridges` draws the road as a `DrapedSurface` of its own and below it, in `roads.structureColor` with snow
(`roads.structureSnowCover`), a slab of 1.5 m with parapets of 1 m. Piers stand about every 45 m where the bridge is at least 6 m
high, but not on a road below. The types of bridges (arch, suspension, …) are not told apart, and bridges of tracks, paths,
railways and runs are not drawn. The forest keeps its aisle along the road below a bridge.

## Buildings (M4)

`buildBuildingBlocks(buildings, model, style, cableHeight)` returns one `SolidMesh` (non-indexed
triangles with sRGB colours by category):

- Footprints are extruded with a flat roof (`earcut`), walls and roof facing outwards whatever
  the ring orientation. Point lift stations become boxes `liftStation.length × width` along the
  lift bearing.
- Height: OSM `height`, else `levels × levelHeight`, else `liftStation.height` (points) or
  `defaultHeights[category]`. True metres, not exaggerated.
- The block reaches 1 m below its lowest ground point and at least 1 m above its highest;
  lift stations at least `lifts.cableHeight` above it, so they reach the cables.
  Lift stations are then made 10 % taller (height above the lowest ground point × 1.1), so
  that sloping cables do not clip through the roof.
- Buildings not entirely inside the terrain bounds are skipped.

## Dams (M8)

Dam walls (FR-FEAT-025, [ADR-0053](adr/0053-dam-walls-as-bodies.md)) are drawn as closed bodies, one solid for all:

- `layDams(dams, model, style)` finds their shape: the footprint is split at its two corners farthest apart into two long
  sides (without the short edges across the ends); the side with the higher ground beside it faces the reservoir. Both are
  smoothed, so small towers and stairs in the footprint leave no dents.
- The crown is level, `dams.crownWidth` wide, at the highest elevation on the middle half of the wall. The face towards the
  reservoir is upright; that towards the valley leans the same way all along, so its facets are even, and ends in the ground.
- `buildDamWalls` draws a wall in straight pieces of about `dams.pieceLength` (20 m), mitred at the joints, so that an arch shows few, flat facets.
  The shape, the lowered ground and roads on the crown use the finer sections (4 m).
- Dams below `dams.minHeight` (crown above the lowest ground beside it) or more than 1.2 times as thick as high stay terrain.
- The body reaches 12 m below the lowest place where the face towards the valley meets the ground (`DamWall.footM`). In a gorge that
  is well below the ground beside the footprint, e.g. 76 m at the Grande Dixence.
- The faces are divided into rows of about 20 m: a vertex takes the baked light of the ground below it, so on a face in one piece
  the shadow at its foot would reach up to the crown.
- Straight walls (the middle half bends less than an arch of 500 m radius) are made of blocks that
  differ by up to ± 5 % in brightness, without pillars (decided by the maintainer 2026-12-26). Arches show their facets without that.
- `layDamShores` leads the reservoir up to the wall: thin walls lie between two terrain samples, so the terrain already falls before
  them. Level pieces cover that dip, as water in the surface of the `WaterLayer` where a lake borders on them, else as added
  ground (`LayerGeometry.ground`).
- `clearDamGround` lowers the terrain samples the wall is smeared over to the ground on their side; without that the old wall
  would stick out. The mesh follows the ground there within 1 m.
- `layRoadsOnDams` leads roads that follow a wall for at least half its length over the crown, drawn like bridges.
- Colour `dams.color`, snow on the crown (`dams.snowCover`). Dams belong to the "Buildings" of the layer panel; the ground stays
  lowered while these are switched off.

## Forests (M5)

`buildForest(forests, clearings, model, style)` returns one `SolidMesh`
([ADR-0013](adr/0013-forest-canopy.md), mesh: [ADR-0041](adr/0041-low-poly-forest.md)):

- Forest polygons (land cover kind `forest`) are rasterised to a mask grid (`forest.cellSize`,
  at most 1024 points per side, coarser for large regions) and blurred with a [1,2,1] kernel.
- Clearings (`forestAisles`, shared with the land-cover texture) set the mask to 0: lifts
  (`liftClearingWidth`; not surface lifts through tunnels), runs (`runs.estimatedWidth`, real areas filled; not ski tours/hikes/tunnels),
  buildings (footprint + `buildingClearing`), roads (class width + `wayClearing` on both sides), rivers
  (`water.riverWidth` + `wayClearing` on both sides) and water areas. Streams cut nothing: they are so many that they
  would break up the forests.
  Roads and waterways in tunnels are not in the data, so the forest above them stays. Tracks and paths are not drawn
  and cut nothing; whether the layers are switched on does not matter. Bands (lifts, runs without area, building rings, roads, waterways) are at least 1.2 cells wide in the mask; a band narrower than a cell can miss every grid
  point and vanish or break up (at 20 m cells a lift aisle would be ≥ 24 m wide; the texture keeps the
  true width). The region border is cleared too.
- Steep faces have no forest (`steepGround`, shared with the land-cover texture): a canopy hung on them like a green wall, and OSM
  forests often include them. The ground steeper than `forest.maxSlopeDegrees` (default 50°, true elevations) is outlined on the terrain samples and
  set to 0 like a clearing. The slope is that of the face, smoothed over ≈ 25 m (`reliefSlopes`, as for the rock of the
  ground); steep patches and gentle islands in them under 3000 m² are ignored, so faces are not speckled. 90 = forest everywhere.
- Connected canopy patches (grid points ≥ 0.5, 4-neighbourhood) smaller than
  `forest.minPatchAreaM2` (default 500 m²) are cleared; they would stand as single pillars. The
  land-cover texture still shows them.
- Mask values closer than 0.05 to the threshold 0.5 are pushed away from it; otherwise an outline
  could touch itself in a grid point.
- Outlines ([ADR-0041](adr/0041-low-poly-forest.md), `mask-outline.ts`): marching squares at 0.5 give closed rings
  (saddles with a low centre are split), which are straightened: corners cutting off little area are
  dropped (up to `facetSize`² / 24, a third of that where the forest would grow into a clearing), as
  long as edges stay below 1.5 × `facetSize`, no other corner lies in between and the ground rises
  at most a quarter of `canopyHeight` above the edge.
- Canopy (`polygon-mesh.ts`): constrained Delaunay triangulation of each stand with its clearings and
  one inner point per `facetSize` cell, preferably a corner of the terrain mesh, else a random (hashed)
  point; not within 0.35 × `facetSize` of the outline. Corners and ridges of the terrain mesh
  closer than 0.4 × `canopyHeight` to the canopy become points as well, so the ground does not
  come through.
- Heights: ground + `canopyHeight` ± `heightVariation` (hash), 0.7 × that at the outline; walls down to
  1 m below the lowest ground along the edge, slightly darker. True metres above the (exaggerated)
  terrain; deterministic output.
- Every facet has one colour, ± 12 % brightness (hash). The mesh therefore is not indexed. Damüls-Mellau-Faschina
  (GLO-30): 71 k instead of 292 k triangles, 5.1 instead of 8.1 MB; Obertauern 15 k instead of 66 k
  (NFR-PERF-006).

## Single Trees (M5)

`buildTrees(trees, model, style)` returns one `SolidMesh` for OSM single trees and tree rows
(FR-FEAT-010):

- Conifers (`needleleaved`, also unknown leaf type): hexagonal cone with a closed base, radius
  0.22 × height, crown from 0.2 × height. Broadleaved: hexagonal double pyramid, radius 0.35 ×
  height, crown from 0.3 × height, widest at 40 % of the crown. Trunk: box from 1 m below the
  ground into the crown, at least 0.2 m wide.
- Height: OSM `height`, else `needleleavedHeight` / `broadleavedHeight` ± `heightVariation`
  (deterministic hash of the OSM id). True metres above the (exaggerated) terrain.
- Tree rows get a tree every `rowSpacing` m along the line (both ends included).
- Trees outside the terrain bounds are skipped; trees inside forest areas are kept.

## Avalanche Barriers (M5)

`buildAvalancheBarrierWalls(barriers, model, style)` returns one `SolidMesh` (FR-FEAT-011):

- Each line is clipped to the terrain bounds and resampled to pieces of at most 5 m, so the wall
  follows the ground.
- Closed wall of `thickness` m (mitred at bends, miter capped at 3 × half the thickness) from
  1 m below the ground (open bottom) to `height` true metres above it, with end caps; colour `color`.
- No posts, nets or downslope tilt; one generic shape for all barrier types.

## Rocks (M5)

`RockLayer` (`rocks`, FR-FEAT-012) uses the shared land cover and the `cliffs` layer; if the
cliffs fail, only the boulders are shown. It returns the cliff faces as a solid and the boulders as
small objects (see "Small Objects"):

- `buildBoulders(features, model, style)`: `rock` and `scree` areas are covered by a world-aligned
  grid (`rockSpacing` / `screeSpacing` m); each cell holds one boulder at a stable hash-based
  position, kept if it lies inside the area (even-odd) and the terrain and the ground there is at most 38° steep,
  so rock faces stay free. The even-odd test uses only
  the edges of the cell's grid row (`rowBands`), and hashes continue the state of the key prefix
  instead of building strings per cell (≈ 3.5× faster for Ski Arlberg, same boulders). Diameter `rockSize` /
  `screeSize` true metres ± `sizeVariation`. Shape: an irregular five-corner waist ring placed on
  the terrain per corner, a top above the highest and a bottom below the lowest corner (closed,
  convex); brightness ±12 % of `rocks.color`. Above `maxBoulders` a stable random selection is
  kept: the lowest hash-based ranks. Only cells below a rank limit estimated from the size of the areas are looked at; it
  is doubled until enough boulders are found (same boulders as with all cells).
- `buildCliffFaces(cliffs, model, style, ground, clearings)` (style section `cliffs`,
  [ADR-0051](adr/0051-sculpted-cliff-faces.md)): sculpted faces on the terrain. Cliffs
  continuing each other (end of one = start of the next, as OSM splits long cliffs) are joined
  into one line; lines are clipped to the terrain. The lower side is the right of the line direction. Stations lie
  unevenly about every `ribWidth` along the line (at least 0.8 terrain cells, at most twice `ribWidth`). Across each, the
  face starts at the first steep ground (≥ 40°) from 12 m above to 18 m below the line and ends where the steep ground
  ends, at most `maxReach` further (6 m without steep ground). Eight rows of points per station: behind the crest, crest, five
  inner ones with two ledges between them, foot; ribs and chimneys alternate and stand out by 24 % of the height, more on
  buttresses and less in bays of ≈ 70 m (at most `maxDepth` and 30 % of the reach). The inner points are shifted at random, along the wall
  too. Ends sink into the ground over 30 m; rings are closed; inside tight bends the foot is
  drawn in so that it does not cross. Faces stop above or in front of open ground (`clearings`: `forestAisles` without
  lifts, on a mask of ≥ 5 m cells) and go on behind it. Colour per facet: rock of the ground at that place
  (`rockColors`), darkened by `brightness` (0.85), more in chimneys than on ribs; this fades out over the lower half, so
  that the face passes into the ground. Snow on crests and ledges (`snowCover`).
- The ground along the cliffs is rock too (`CLIFF_COVER`, see Texture Modes), and the low-poly mesh follows it within `groundErrorM`.

## Snow on Solids

Winter look: snow lies on the upward faces of the building roofs (`buildings.snowCover`, default 0.9), the forest
canopy and the forest areas of the land-cover texture (`forest.snowCover`, 0.25, so the forest still reads as forest), the boulders (`rocks.snowCover`, 0.7), the crowns of dams (`dams.snowCover`, 0.6) and the crests and
ledges of the cliff faces (`cliffs.snowCover`, 0.85);
single trees (steep cones) and avalanche barriers stay free. `withSnow` (domain, `snow.ts`) marks the
`SolidMesh` with a `SnowCover` (amount, colour = `landCover.background`, the snow of the ground; full cover up to 25°
of slope, none above 50°); the small-object tiles keep it. The renderer mixes it in per face in the fragment shader
(`snow-shading.ts`, after `normal_fragment_begin`: flat-shading normal against the world's up axis, before the
lighting), so it costs no memory and stays sharp per facet. 0 = no snow.

## Small Objects

Boulders, single trees, buildings, avalanche barriers and lift pylons are hidden beyond a distance from the
camera where they would be only a few pixels (NFR-PERF-005); cliff faces, forest, pistes and lift cables stay,
they shape the view from afar.

- Their builders mark every object (`SolidBuilder.startObject`, `SolidMesh.objectStarts`).
  `tileSolid(mesh, tileSize, range)` groups whole objects into square tiles of the local frame by
  the centre of their bounding box (an object is never split) and keeps each tile's bounds;
  `LayerGeometry.smallObjects` carries the tiles. This runs with the layer build in the worker.
- Range per object kind (`ObjectRange`): boulders, trees and buildings stay visible for
  `…DistancePerMetre` × their size (largest bounding-box extent), so larger objects stay longer;
  they are grouped by size class (powers of two) as well, and a tile takes the range of its
  largest object. Avalanche barriers – long but low – use a fixed `avalancheBarrierDistance`,
  lift pylons – high but thin – a fixed `pylonDistance`.
- The renderer makes one mesh per tile and, before every frame, shows it only while
  `isTileInRange(tile, camera)`: the camera is within `maxDistance` of the tile's bounds. Tiles
  also let Three.js skip those outside the view.
- Defaults in `smallObjects`: boulders 1000 m per metre (5 m rock boulder → 5 km, 2.5 m scree
  boulder → 2.5 km), trees 300 m per metre (16 m spruce → ≈ 5 km), buildings 500 m per metre
  (7 m hut → 3.5 km, 17 m house → 8.5 km, 150 m complex → 75 km), avalanche barriers and
  lift pylons 5 km; tiles 500 m, for pylons 1 km (`PYLON_TILE_SIZE_M`), because they stand far apart: 78 instead of 165
  tiles for the 768 pylons of Ski Arlberg. Everything is still built and uploaded; building only near tiles is the LOD step (Q8).

## Rendering Style

Tunable parameters live in `RenderingStyle` (domain `rendering-style.ts`, defaults
`DEFAULT_RENDERING_STYLE`, shipped as `public/rendering-style.json`). There is one section per map layer, in layer
order, besides `terrain`, `landCover` (the texture) and `smallObjects`; sections `terrain` (`verticalExaggeration`, `slopeColors` as
`{ "<min degrees>": "#rrggbb" }` with a class at `"0"`; an override replaces all classes; `slopeGradient`
true/false; `creaseAngleDegrees` 0–180; `maxErrorM` m ≥ 0, 0 = full grid; `steepErrorM` m > 0, the same on steep ground; `calmShare` 0–1, 0 = every facet lit on its own; `sunAzimuthDegrees` 0–360, compass direction the sun shines from, 0 = north, 90 = east, 180 = south, 270 = west; `shadowStrength` and `occlusionStrength` 0–1, both 0 = no baked light), `runs` (`areaOpacity` for areas and bands,
`outlineOpacity`, `outlineWidth` px, `centerLineOpacity` (0 = off), `centerLineWidth` px, `tunnelDashM` m, `tunnelWidth` m,
`estimatedWidth` m, `offset` m, `coveredFraction`,
`colors.difficulty.<colour>` for `green`, `blue`, `red`, `black`, `orange` (which difficulty has which is set by the
run convention, not here), `colors.uses` / `colors.unknown`) and `lifts` (`color`, `lineWidth` px,
`cableHeight` m, `cableClearance` m, `pylonMinHeight` / `pylonMaxHeight` m, `pylonWidth` m,
`cableSpacing` m, `surfaceOffset` m, `tunnelDashM` m, `chairColor`, `cabinColor`, `vehicleDistance` m, 0 = no vehicles, `vehiclesMove` true/false) and `water` (`lakeColor`, `riverColor`, `riverWidth` m, `channelDepth` m, 0 = no channels, `offset` m) and
`roads` (`color`, `widths.<class>` m for `motorway`, `trunk`, `primary`, `secondary`, `tertiary`, `residential`,
`unclassified`, `service`, `offset` m, `minTunnelLength` m, `minBridgeHeight` m, `tunnelDashM` m, `tunnelLineWidth` px,
`tunnelMaxViewDistance` m, `structureColor`, `structureSnowCover` 0–1) and
`streams` (`color`, `width` px, `opacity` 0–1, `maxViewDistance` m, `offset` m) and `labels` (`peakTopFraction`
0–1, `peakDominance` m, `poleHeightFactor`, `minPoleHeight` rem, `fullSizeDistance` m, `minScale` 0–1,
`maxDistance` m, `categoryMaxDistances.<label category>` m) and `transport` (`publicTransportColor`, `stationColor`, `parkingColor`) and `skiServices`, `medical` (`color`) and `buildings` (`levelHeight` m, `snowCover` 0–1, `liftStation.length` /
`width` / `height` m, `colors.<category>`, `defaultHeights.<category>` m for the categories
`lift-station`, `hut`, `accommodation`, `religious`, `residential`, `outbuilding`, `other`) and
`landCover` (`background` = snow at the highest point, `valley` = snow at the lowest point, `snowShade` = snow turned away from the sun and in hollows, `groundRock` /
`groundRockWarm` / `groundRockDark` = rock of the ground, mapped or not, `groundTurf` = dry grass on
steep ground without snow, `ridgeBonusDegrees` = how much earlier ridges
show rock and how much later gullies do,
`rockThresholds` = list of `{ fromM, rockAboveDegrees }`: slope from which the ground shows rock by elevation (interpolated; a list replaces the default), `colors.<kind>` for `forest`, `scrub`, `grassland`,
`scree`, `glacier`, `metresPerPixel`)
and `forest` (`cellSize` m, `facetSize` m, `canopyHeight` m, `heightVariation` 0–1, `liftClearingWidth` m, `maxSlopeDegrees` 0–90 = steeper ground has no forest, `minPatchAreaM2` m²,
`buildingClearing` m, `wayClearing` m, `snowCover` 0–1, `colors.canopy`) and `trees` (`needleleavedHeight` / `broadleavedHeight` m,
`heightVariation` 0–1, `rowSpacing` m, `colors.needleleaved` / `.broadleaved` / `.trunk`) and
`avalancheBarriers` (`height` m, `thickness` m, `color`) and `dams` (`crownWidth` m, `pieceLength` m, `minHeight` m, `snowCover` 0–1, `color`) and `rocks` (`rockSpacing` /
`screeSpacing` m, `rockSize` / `screeSize` m, `sizeVariation` 0–1, `maxBoulders`, `snowCover` 0–1, `color`) and
`cliffs` (`ribWidth` m, `maxReach` m, `maxDepth` m, `groundErrorM` m, `snowCover` 0–1, `brightness`) and
`smallObjects` (`tileSize` m, `boulderDistancePerMetre` / `treeDistancePerMetre` /
`buildingDistancePerMetre`, `avalancheBarrierDistance` m, `pylonDistance` m).

- Loaded once at page start from `rendering-style.json` next to `index.html`
  (`apps/frontend/public/`, in the image `/app/public/rendering-style.json`) through the port
  `RenderingStyleRepository` / adapter `HttpRenderingStyleRepository` (`cache: 'no-cache'`).
  `index.html` starts the request in an inline script, so it runs while the app's code downloads;
  the adapter uses that response and requests the file again only if that request failed.
  Changes apply after a browser reload, no rebuild needed.
- Every key is optional; missing keys and colour-table entries come from the defaults. Colours are
  `"#rrggbb"`. `runs.colors.uses` may contain additional keys (other `piste:type` values).
- Validation: unknown keys (typos), opacities/fractions outside 0–1, non-positive widths and
  negative heights are errors. A missing file (404) means the defaults; an invalid file logs a
  `console.warn` and falls back to the defaults.
- **Single source of truth:** `apps/frontend/public/rendering-style.json`. It is bundled into the
  code as `DEFAULT_RENDERING_STYLE` (must set every key, checked at startup and in a test) and also
  served as file; change defaults only there. Tests that need specific values pass their own style.
