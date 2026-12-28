# Requirements

Milestone in brackets indicates when a requirement is first expected to be met.

## Functional Requirements

### Region

| ID | Requirement | MS |
|----|-------------|----|
| FR-REGION-001 | The system MUST render only the terrain inside a given geographic bounding box (WGS84 lon/lat). | M1 |
| FR-REGION-002 | In M1 the bounding box MUST be provided by a hard-coded region definition (default: Damüls-Mellau). | M1 |
| FR-REGION-003 | The region source MUST be abstracted behind a port so another selection mechanism (ski-area search) can replace the hard-coded one without changing domain/application code. | M1 |
| ~~FR-REGION-004~~ | ~~The user SHOULD be able to select a rectangular region on an interactive 2D map (OSM-based).~~ Withdrawn, replaced by FR-SEARCH-* ([ADR-0007](adr/0007-ski-area-search-replaces-2d-map.md)). | – |
| FR-REGION-005 | The system MUST reject regions that exceed the maximum allowed area (see NFR-PERF-003) with a clear error message. | M1 |

### Ski-Area Search

| ID | Requirement | MS |
|----|-------------|----|
| FR-SEARCH-001 | The user MUST be able to search ski areas by name (case-, accent- and typo-tolerant, prefix matches first) and get suggestions while typing. | M3 |
| FR-SEARCH-002 | The catalog MUST contain only ski areas that are named and `operating`, worldwide by default; it can be limited to a configurable ISO 3166-1 country list. Downhill areas are ranked before nordic-only ones. | M3 |
| FR-SEARCH-003 | Each result MUST show name, country and region/locality, all of them for a ski area across a border. | M3 |
| FR-SEARCH-004 | Selecting a result MUST load and render its region; the region bbox is the extent of the ski area's lifts and runs plus a margin (default 1 km), grown by ski areas connected on skis in both directions up to 100 km² together. Neighbouring ski areas that are not connected and would be cut at the edge SHOULD be hidden (configurable, [ADR-0035](adr/0035-connected-ski-areas.md)). | M3 |
| FR-SEARCH-005 | If the derived bbox exceeds `RegionLimits`, it MUST be reduced to the lift extent plus margin or, if still too large, clipped to the maximum area centred on the lift centroid, and the UI MUST show that only an excerpt is displayed. | M3 |
| FR-SEARCH-006 | The selected ski area MUST be reflected in the URL (`?skiArea=<stableId>`) so a link opens it directly. | M3 |
| FR-SEARCH-007 | Ski-area IDs MUST be stable across catalog rebuilds (derived from OSM / Skimap.org source IDs). | M3 |
| FR-SEARCH-008 | The catalog MUST be refreshed by an import job at most once per day; a failed import MUST keep the previous catalog. | M3 |
| ~~FR-SEARCH-009~~ | ~~Opening the app without parameters redirects to the last shown ski area.~~ Withdrawn (2026-12-13) for a start screen; since 2026-12-27 part of FR-SEARCH-012. | – |
| FR-SEARCH-010 | The browser tab title MUST be `<ski area name> – SlopeScape` while a ski area is shown, `Browse ski areas – SlopeScape` on the list of ski areas, otherwise `SlopeScape`. | M3 |
| FR-SEARCH-011 | While the search field is focused and its text is too short to search, the suggestions SHOULD list the recently shown ski areas except the shown one (up to 5, most recent first, from the browser storage). | M3 |
| FR-SEARCH-012 | Without a selection (no `?skiArea=`, no valid `?bbox=`, no `?view=ski-areas`) the app SHOULD redirect: returning visitors to the ski area they viewed last (the first one of FR-SEARCH-011), new visitors to the map of ski areas (FR-SEARCH-017, with the last used filters, FR-SEARCH-018). The redirect replaces the history entry and keeps the other URL parameters. A ski area that has left the catalog is skipped; if it only cannot be loaded at the moment, it stays in the URL with the error, so a reload tries again. | M3 |
| FR-SEARCH-013 | While a ski area is shown, a card below the search field SHOULD show its name, location with a link to the website, the excerpt hint (FR-SEARCH-005), the length of the downhill runs by difficulty with their sum (runs without difficulty counted with their estimated one, Q11, else left out), the number of lifts and the elevation range (also as a bar on a scale that is the same for all ski areas); elevation and runs are sections with a heading each, like the snow reliability (FR-SNOW-001) and the weather (FR-WEATHER-003). Figures come from OpenSkiData's statistics; what they lack is computed from the loaded lifts and runs. The card stays as long as the ski area is shown and has no ×; the search field stays empty while it names the ski area. The details panel (FR-FEAT-008) is shown below it; on wide screens both together fill the height of the window: the ski-area card grows into the free room, or gets lower and scrolls. | M6 |
| FR-SEARCH-014 | On phones (less than 700 px wide, or touch screens less than 500 px high) the ski-area card and the details panel SHOULD share one bottom sheet, made for touch: peek (handle and card header with a one-line summary) and open (the whole card, at most 70 % of the screen, its body scrolling below the fixed header); dragging the handle or header follows the finger and snaps to the nearer state or the flick's direction, a tap toggles, a tap outside folds the open ski-area card to peek. A selected feature takes the sheet, open or, for a lift or run, in peek; × or pulling it down from peek closes it and returns to the ski area in peek. Layers and attribution stay above the peek. | M6 |
| FR-SEARCH-015 | A page of its own (`?view=ski-areas`, from the menu) SHOULD list all downhill ski areas of the catalog that have runs (with or without a difficulty) with name, location, run length by difficulty, lifts, elevation range and snow reliability (FR-SNOW-001), sortable by each of them and, on phones, by the vertical drop. It SHOULD filter by text (name, region), country, least snow reliability, run length, lifts, highest point, vertical drop and character of the slopes (mostly easy, challenging), offer ready-made filters and show how the ski areas are spread over the values. A ski area across a border is found under each of its countries, and by the text in each of its regions. Unknown figures come last when sorting and do not pass a filter on them. The list is a table, on phones cards; the filters are a bottom sheet on phones, a side sheet on medium widths (over the map without blocking it, except on touch screens) and on wide screens a panel at the left of list and map, with the text field right above these and the number of results in the panel. | M10 |
| FR-SEARCH-016 | Tab, filters and sorting of the list SHOULD be in the URL, so a filtered list can be shared, and going back from a ski area returns to the list as it was. | M10 |
| FR-SEARCH-017 | The page of FR-SEARCH-015 SHOULD show the filtered ski areas on a map too, in a second tab next to the list: a dot for each (larger from 20 km of runs on) and the names of as many as fit, the largest first, with the country borders as a quiet line below them. Choosing one shows its details (as on the ski-area card) with a button that opens it in 3D: in a sheet beside the map, over its left part if there is less room, on phones and tablets in a bottom sheet. Except there, details and filters SHOULD share one place, where the last one chosen shows, and the map SHOULD keep its size. The map moves to a chosen country and to results outside the shown part, else it stays where it is, also when coming back from the 3D view. | M10 |
| FR-SEARCH-018 | Opening the list of ski areas from the menu SHOULD show it with the last used tab, filters and sorting, kept in the browser's `localStorage` until they are reset. A link and back/forward show what is in their URL; opening one does not change what is remembered, changing its filters does. | M10 |
| FR-SEARCH-019 | When another ski area or region is opened, the 3D model of the previous one SHOULD go at once (with its layers and attributions), so it is not mistaken for the new one, whose card already shows, while that loads. Building the same region again (FR-SET-002/005) keeps the shown terrain until the new one is there. | M6 |
| FR-SEARCH-020 | On tablets and in medium windows (700 to 1199 px wide, touch or not) the ski-area card SHOULD be a side sheet that a handle at its edge opens and closes, closed at first, so it does not cover half of the map. While it is closed, a selected feature shows its details panel alone, at the same place at the bottom. From 1200 px on the card is always shown. | M13 |
| FR-SEARCH-021 | While a region is shown, the search field MUST also find what is in it: lifts and runs of all categories with a name or number, named peaks, main places and everything with a pin that has a name of its own (restaurants, ski services, medical places, public transport, parking, lift stations), whether the layer panel shows it or not. It searches by name, number and category (`restaurant` lists the named ones), case-, accent- and typo-tolerant; a single digit is enough for numbers (`5` finds runs 5 and 5a). | M13 |
| FR-SEARCH-022 | Results in the shown region MUST be listed above the ski areas (except for matching favourites, FR-FAV-004), under a caption of their own, each with the icon and colour of its pin on the map. They do not wait for the search of ski areas, and what is not loaded yet is added when it is there. | M13 |
| FR-SEARCH-023 | Selecting such a result MUST fly to it and select it as a click on the map does (highlight, flag, details panel), also while its category is hidden: then it alone shows, the category stays hidden. A peak or place shows its flag. A click beside it ends that. With reduced motion (FR-SET-003) the view changes at once. | M13 |

### Favourites

| ID | Requirement | MS |
|----|-------------|----|
| FR-FAV-001 | The user SHOULD be able to mark ski areas (and only these) as favourites, as many as they like. They are kept in the browser's `localStorage` of this device, without an account; other open tabs follow at once. | M13 |
| FR-FAV-002 | A star SHOULD mark and unmark a favourite: on the ski-area card, in each row of the list of ski areas and in the details on its map (FR-SEARCH-013/015/017). On that map a favourite has a star instead of its dot, as large at every zoom. | M13 |
| FR-FAV-003 | The list and the map of ski areas SHOULD have a filter that shows only the favourites, combined with the other filters and kept like them (FR-SEARCH-016/018). A link with it shows the favourites of whoever opens it. Switching it on moves the map to them. | M13 |
| FR-FAV-004 | The search SHOULD offer the favourites: before anything is typed all of them, by name, below the recently shown ski areas (FR-SEARCH-011), as there may be many; for a search text up to three whose name has words beginning with it, above the results in the shown region (FR-SEARCH-022). The shown ski area is left out, and no ski area is listed twice. | M13 |
| FR-FAV-005 | The menu SHOULD list the favourites below the recently viewed ski areas (FR-MENU-004), without those listed there: the first five, all of them on request. Without any to list, the group is left out (but see FR-FAV-006). | M13 |
| FR-FAV-006 | As long as there are no favourites, a short placeholder SHOULD explain how to mark one and where to find it then: in the menu, in the search below the recently viewed ski areas (if there are any), and in the list and on the map of ski areas while only favourites are shown. | M13 |

### Terrain

| ID | Requirement | MS |
|----|-------------|----|
| FR-TERRAIN-001 | The backend MUST fetch elevation data from Copernicus GLO-30 DEM (global fallback, see FR-TERRAIN-008). | M1 |
| FR-TERRAIN-002 | The backend MUST clip the DEM to the requested bounding box and return an elevation grid in the binary terrain format ([04-api.md](04-api.md)). | M1 |
| FR-TERRAIN-003 | The backend MUST be able to merge multiple DEM tiles when a bounding box crosses 1° tile borders. | M1 |
| FR-TERRAIN-004 | The backend MUST support optional down-sampling to a maximum grid size per axis. | M1 |
| FR-TERRAIN-005 | NoData cells (e.g. ocean / missing tiles) MUST be handled deterministically (filled with 0 m or nearest valid neighbour, documented in metadata). | M1 |
| FR-TERRAIN-006 | The frontend MUST render the grid as a 3D mesh with realistic horizontal-to-vertical proportions (metres), with a configurable vertical exaggeration (default 1.0). | M1 |
| FR-TERRAIN-007 | In M1 the terrain MUST be coloured by elevation (hypsometric tinting) and lit with a directional "sun" light. | M1 |
| FR-TERRAIN-008 | The backend SHOULD use the finest open elevation data of the region (Mapterhorn, which merges national models). If it does not cover the whole region or cannot be read, the whole region MUST come from GLO-30, in the latter case only for a short time. The backend itself MUST NOT mix sources within one region ([ADR-0022](adr/0022-finer-regional-elevation-sources.md), [ADR-0046](adr/0046-mapterhorn-elevation.md)). | M7 |
| FR-TERRAIN-010 | The terrain SHOULD be rendered low-poly: a simplified triangle mesh with large facets in even terrain and small ones only where the shape demands it, flat-shaded, deviating from the elevation grid by at most `terrain.maxErrorM`, on steep ground by at most `terrain.steepErrorM`; gentle ground (mostly snow) SHOULD look calm and steep ground (mostly rock) sharp ([ADR-0052](adr/0052-calm-gentle-ground.md)); everything on the terrain MUST lie on this mesh ([ADR-0023](adr/0023-low-poly-terrain-mesh.md)). | M8 |
| FR-TERRAIN-011 | The terrain SHOULD show the depth of the relief: cast shadows of ridges and cliffs in the fixed sun, and less sky light in valleys and gullies (ambient occlusion), on the terrain and on everything standing on it, baked once per terrain without a cost per frame; strengths `terrain.shadowStrength` and `terrain.occlusionStrength`, 0 = off ([ADR-0040](adr/0040-baked-terrain-light.md)). | M12 |
| FR-TERRAIN-012 | Rivers and water areas SHOULD lie in shallow channels of the terrain (`water.channelDepth` in metres, 0 = off); streams, which are too many, SHOULD NOT. The channels are a look: slope colours, estimated run difficulties and run lengths MUST NOT change with them, and a slow or failed map source MUST NOT keep the terrain from being shown ([ADR-0049](adr/0049-water-channels-in-the-terrain.md)). | M12 |
| FR-TERRAIN-013 | Terrain far behind the place the camera looks at SHOULD fade into a bluish haze, so that mountain ranges stand apart; that place and everything before it MUST stay clear. | M12 |
| FR-TERRAIN-009 | Elevation sources MUST be pluggable: each is one adapter of the port `ElevationSource`, their priority order is configured (`ELEVATION_SOURCES`), and the terrain response names the source used and its attribution. | M7 |

### Camera / Interaction

| ID | Requirement | MS |
|----|-------------|----|
| FR-CAM-001 | The user MUST be able to rotate (orbit) the model with the mouse (right drag) or touch (two-finger drag, or double tap and drag with one finger). | M1 |
| FR-CAM-002 | The user MUST be able to zoom (mouse wheel / pinch). | M1 |
| FR-CAM-003 | The user MUST be able to pan/move the camera target (left mouse / one-finger drag). | M1 |
| FR-CAM-004 | The camera SHOULD be prevented from going below the terrain surface. | M1 |
| FR-CAM-005 | The user SHOULD be able to move the camera with keyboard (WASD / arrow keys, Q/E for up/down). | M2 |
| ~~FR-CAM-006~~ | ~~A "reset view" action MUST restore the initial camera position.~~ Withdrawn: FR-CAM-008 keeps the terrain in view, so there is nothing to reset. | – |
| FR-CAM-007 | After a reload the camera position and rotation SHOULD be restored when the same region is shown again (browser `localStorage`, saved when the camera comes to rest); implausible views fall back to the initial view. | M2 |
| FR-CAM-008 | Camera movement MUST be limited so that part of the rendered terrain always stays in view: the orbit target stays inside the terrain's bounding box (pan, zoom to cursor, keyboard). | M5 |
| FR-CAM-009 | On phones and touch screens, selecting a feature (on release of the tap) and reading a run's elevation profile SHOULD move the view smoothly so that the flag is in the centre of the map left visible between search field and bottom sheet, or beside the cards; angle and zoom stay. Larger screens with a mouse keep the view. | M6 |
| FR-CAM-010 | The 3D view SHOULD show a compass: a strip of the directions along the top edge that turns with the camera, the viewing direction in its centre. | M13 |

### Map Texture

| ID | Requirement | MS |
|----|-------------|----|
| FR-TEX-001 | The system SHOULD drape a 2D map raster (e.g. OSM-based or topographic) over the terrain as a texture. | M2 |
| FR-TEX-002 | The user SHOULD be able to toggle between hypsometric colouring and map texture. | M2 |
| FR-TEX-003 | Required attributions of texture sources MUST be visible in the UI (place: FR-ATTR-001). | M2 |
| FR-TEX-004 | The aerial texture MUST use, at every point, the highest-resolution open provider with imagery there (national and regional orthophotos: Austria, Bavaria, Baden-Württemberg, South Tyrol, France, Czechia, Slovakia, Poland, Spain, Switzerland, USA, Japan; Sentinel-2 cloudless 2016 elsewhere), also for regions crossing a border (ADR-0033). Since M5 the default texture mode is the land cover (FR-FEAT-009). | M2 |
| ~~FR-TEX-005~~ | ~~The user SHOULD be able to add the OpenSnowMap piste overlay on top of the aerial texture.~~ Withdrawn (2026-12-14): runs and lifts are drawn as 3D vector geometry (FR-FEAT-003), the overlay was removed. | – |
| FR-TEX-006 | The system SHOULD offer a slope-angle texture computed from the DEM (configurable slope classes). | M2 |
| FR-TEX-007 | The chosen texture mode SHOULD be kept in the URL (`?texture=<mode>`, left out for the default) so that a link or a reload shows the same surface; switching does not add a history entry. | M5 |

### Map Features

| ID | Requirement | MS |
|----|-------------|----|
| FR-FEAT-001 | The backend SHOULD provide map features for the region: lifts and pistes from the OpenSkiData import ([ADR-0008](adr/0008-openskidata-import.md)); further OSM layers (buildings, M5: land cover) via the Overpass API ([ADR-0011](adr/0011-map-layers.md)). | M4 |
| FR-FEAT-002 | Lifts SHOULD be rendered in 3D: surface lifts draped to the terrain, aerial lifts as two parallel straight cables carried by pylons (mast + crossbar) whose heights keep a minimum clearance above the terrain. | M4 |
| FR-FEAT-003 | Pistes SHOULD be rendered as vector geometry with their width (areas with their real shape, other line runs as fainter bands of an estimated width) coloured by difficulty (`piste:difficulty`) in the convention of the ski area (Europe, North America, Japan), on top of every texture mode. | M4 |
| FR-FEAT-004 | Buildings from OSM SHOULD be rendered as flat-roofed blocks with their footprint and height (OSM `height`, else `building:levels`, else a default per category), coloured by category (lift station, hut, accommodation, religious, residential, outbuilding, other). Lift stations mapped only as a node become boxes along the lift and reach at least up to the lift cables. | M4 |
| FR-FEAT-005 | Forest areas SHOULD be rendered as a low-poly 3D canopy following the terrain; runs, lifts, buildings, roads and water (rivers, lakes) cut clearings; faces steeper than `forest.maxSlopeDegrees` (50°) show the ground instead, in the land-cover texture too. | M5 |
| FR-FEAT-006 | Each map layer SHOULD be individually toggleable. Besides runs (FR-FEAT-013) and labels (FR-FEAT-019), the layer panel has switches for forests (with single trees), buildings (with dams), water (with streams), roads, rocks and avalanche barriers, all on by default and kept in the URL; the land-cover texture stays as it is. Lifts are always shown. | M6 |
| FR-FEAT-007 | Lifts (name, type), lift stations and huts SHOULD be labelled with 3D markers; peaks and services SHOULD get markers too. | M6 |
| FR-FEAT-008 | Hovering a lift or run SHOULD highlight it (a run with the longest way through the place pointed at, without forks, a lift with its cables, pylons and stations) and show a flag with its name (a run after its number) and short facts that follows the pointer along it; clicking or tapping it SHOULD open a details panel with its facts from OpenSkiData (lift: ride time, length, stations, capacity, seats, speed, equipment; run: number, length, gradient and vertical drop of that way, grooming and lights as tags in one line; its heights are in the elevation profile, FR-FEAT-021). Restaurants (huts, cafés, bars included) SHOULD be hovered within a circle around their location and on their house, if one is mapped, with a flag showing name and category (mountain hut, cuisine such as Italian, else the kind; `Restaurant` when OSM tells no more) and a details panel with what OSM tells (opening hours, website opened in a new tab, phone, terrace, vegetarian and vegan dishes, wheelchair access) and the elevation; nearby restaurants SHOULD show a small icon pin (switchable with the labels). Bus stops, train stations and parking lots (no fuel stations, no parking along the road, of hotels or not public, none reached by tracks only or far from the lifts) SHOULD be hovered the same way, with a flag showing name and kind (and the spaces of a parking lot) and pins switchable as public transport and parking (both off by default). Ski shops, ski rentals and ski schools SHOULD be hovered the same way, with a flag showing name and kind and a details panel with all OSM tells (opening hours, website, Facebook, phone, email, address, what is rented out, repair, sports taught, brand, operator, wheelchair access) and the elevation; their pins are switchable as ski services (off by default). Doctors, pharmacies, defibrillators, first-aid and mountain-rescue posts SHOULD be hovered the same way, with a details panel with all OSM tells (place and indoors or outdoors of a defibrillator, opening hours, contact, address, speciality, operator, wheelchair access) and the elevation; their pins are switchable as medical (off by default). | M6 |
| FR-FEAT-009 | The default texture SHOULD be a stylised land-cover map from OSM (forest, scrub, grassland, rock, scree, glacier) in flat colours on snow ground, drawn in the browser, with sharp edges at any zoom (ADR-0050); water (lakes, rivers and streams) lies on top as sharp surfaces of the water layer (ADR-0025). Unmapped ground SHOULD show relief derived from the DEM: the snow tinted slightly by elevation (`landCover.valley` at the lowest point → `background` at the highest) and rock where snow does not stay: on steep faces, by elevation (`landCover.rockThresholds`), earlier on ridges and later in gullies, in coherent faces rather than single facets, with layers and shades of rock. Mapped rock, scree and grassland are part of this ground (ADR-0042). | M5 |
| FR-FEAT-010 | Single trees (`natural=tree`) and tree rows (`natural=tree_row`) from OSM SHOULD be rendered as low-poly 3D trees: conifers as cones, broadleaved trees as double pyramids by `leaf_type` (unknown → conifer), with OSM `height` or a default height per type. | M5 |
| FR-FEAT-011 | Avalanche barriers mapped as ways in OSM (`fence=avalanche`, `man_made=avalanche_protection`, `avalanche_protection=*`) SHOULD be rendered as thin 3D walls of a configurable height following the terrain. | M5 |
| FR-FEAT-012 | Rocks SHOULD be rendered in 3D: low-poly boulders scattered in bare-rock and scree areas where they could rest, and sculpted rock faces along OSM cliffs (`natural=cliff`) on their lower side, as high as the terrain is steep there, in the rock colours of the ground but darker, so that they stand out; the ground along them is rock. Faces MUST leave runs, buildings, roads and water free ([ADR-0051](adr/0051-sculpted-cliff-faces.md)). | M5 |
| FR-FEAT-013 | Runs SHOULD be shown or hidden by category in the layer panel: pistes (downhill, connection, playground), freeride (downhill runs with difficulty `freeride` or `extreme`), snow park, nordic, ski touring, sledding, winter hiking, other. Pistes and snow parks are shown by default; lifts are always shown. The choice is kept in the URL (`?runs=<category,…>`, `?runs=` for none, left out for the default) so that a reload shows the same runs. | M6 |
| FR-FEAT-014 | Main roads from OSM (`highway=motorway`, `trunk`, `primary`, `secondary`, `tertiary` and their `*_link` ramps) and minor roads (`residential`, `unclassified`, `service`, from FR-FEAT-018) SHOULD be rendered as bands of a configurable width per class, draped on the terrain below the runs; tunnels and galleries: FR-FEAT-022, bridges: FR-FEAT-024. Tracks and paths are not shown as roads. | M8 |
| FR-FEAT-015 | The backend SHOULD provide peaks and saddles from OSM (`natural=peak`, `natural=saddle` nodes) with name and elevation (`ele`) if mapped, for markers and labels (FR-FEAT-007). | M6 |
| FR-FEAT-016 | The backend SHOULD provide named places from OSM (`place=city`, `town`, `village`, `hamlet`, `isolated_dwelling`, `locality` nodes) for labels. | M6 |
| FR-FEAT-017 | The backend SHOULD provide points of interest from OSM in the categories gastronomy (restaurants, cafés, bars, huts), ski services (ski shops, rental, ski schools), transport (parking, fuel, bus stops, stations) and safety (mountain rescue, defibrillators, first aid, doctors, pharmacies); areas are given by their centre, private ones are left out. Accommodation and information boards are not included. | M6 |
| FR-FEAT-018 | The backend SHOULD provide minor roads, tracks and paths from OSM (`highway=residential`, `unclassified`, `service`, `track`, `path`, `footway`) without parking aisles and driveways; tunnels and galleries only of residential and unclassified roads (FR-FEAT-022), bridges marked (FR-FEAT-024). | M6 |
| FR-FEAT-019 | Peaks and main places SHOULD be named by flags on the terrain, few enough not to clutter the view; peaks and places SHOULD be switchable separately in the layer panel and kept in the URL. Every label category (flags and pins) SHOULD have its own visibility distance in `rendering-style.json`. | M6 |
| FR-FEAT-020 | A bus stop's details panel SHOULD list the bus lines serving it from OSM route relations (`route=bus`), one line per number with the destinations of its directions (e.g. `Line 40` – `Bezau / Faschina`), lines mapped at the stop only (`route_ref`) after them; choosing a line there SHOULD open the line's panel instead (its directions and stops in the region in order, the current stop marked, back to the stop) and show its way and stops through the region, with all other pins in the background (hovering the stop does not highlight its lines). Timetables are out of scope. | M6 |
| FR-FEAT-021 | A run's details panel SHOULD show the elevation profile of the selected way (the longest one through the place selected, the way its length is measured on; every part of a forked run can be selected so) as a chart below the facts, in the same scale for every run (heights 2 : 1), so steepness can be compared; pointing at it, moving a finger across it or the arrow keys read height and gradient at a place and move the run's flag there; selecting a run marks the place of its flag. | M6 |
| FR-FEAT-022 | Tunnels of roads (FR-FEAT-014) SHOULD show a round portal at both ends and a dashed line on the surface above them, hidden when zoomed out; galleries (roofed roads on the surface) a plain block over the road; runs through tunnels the same portals besides their dashed line; portals and galleries embedded in added ground; portals upright on steep slopes, leaning back on less steep ones, never higher than the terrain behind them; a flat ramp instead of a portal on level ground, visible from afar too. Left out: tunnels and galleries under a configurable length, passages through buildings, those of service roads (mostly rescue tunnels and garages), tracks and paths, and culverts of waterways. | M8 |
| FR-FEAT-023 | Chairs, gondolas and cable cars SHOULD hang on the cables of aerial lifts near the camera and, where switched on (`lifts.vehiclesMove`, off by default), move along them, at real speed and spacing (from ride time, capacity and occupancy in OSM, else typical values): chairs and gondolas circulate, a cable car has two cabins going back and forth. With reduced motion (FR-SET-003) they stand still. | M12 |
| FR-FEAT-024 | Bridges of roads (FR-FEAT-014) SHOULD be drawn as a simple shape: the road leads straight from one end to the other, on a slab with parapets and, where high enough, piers; those that nowhere rise `roads.minBridgeHeight` above the terrain (default 0: none) stay roads on it. | M8 |
| FR-FEAT-025 | Dam walls mapped with their footprint in OSM (`waterway=dam` as an area) SHOULD be drawn as solid bodies with a level crown, upright towards the reservoir and leaning towards the valley, instead of the jagged wall in the elevation data; roads along them run over the crown. The water reaches up to the wall, and straight walls show blocks in slightly different shades, so that they do not look like one flat plane. Embankments, low dams and dams mapped as a line stay as the terrain shows them ([ADR-0053](adr/0053-dam-walls-as-bodies.md)). | M12 |

### Weather

| ID | Requirement | MS |
|----|-------------|----|
| FR-WEATHER-001 | For a ski area the app SHOULD show a forecast of seven days: new snow at the highest and the lowest point (one value if they are less than 150 m apart), sky (sunny, partly cloudy, cloudy, snow) and freezing level by day (means of 8:00 to 16:00), and the sum of new snow at the highest point. | M11 |
| FR-WEATHER-002 | For a ski area the app SHOULD show the snow depth at up to two measuring stations nearby at different elevations, with station, elevation, distance, time and source. Values of models MUST NOT be shown as snow depth; without a suitable station the app says so ([ADR-0043](adr/0043-weather-from-several-sources.md)). | M11 |
| FR-WEATHER-003 | Both SHOULD be sections at the end of the ski-area card, next to the 3D model (FR-SEARCH-013) and on the map of ski areas (FR-SEARCH-017). They MUST load only once they can be seen (on phones when the bottom sheet is opened), with placeholders meanwhile, and independently: if one fails, it offers to try again and the other stays. They follow the units (FR-SET-004) and name and link their sources. | M11 |

### Snow Reliability

| ID | Requirement | MS |
|----|-------------|----|
| FR-SNOW-001 | For a ski area the app SHOULD answer whether there is probably enough snow for a ski holiday, as a rating of one to five snowflakes: the share of the days from December to March on which at least 70 % of the length of its runs have at least 30 cm of natural snow. Five from 90 %, four from 75 %, three from 50 %, two from 25 %, otherwise one ([ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md)). | M14 |
| FR-SNOW-002 | The rating MUST count natural snow only and say so, since snowmaking is not known. Its reason SHOULD be given in words with rounded values, and the share SHOULD be available for each of the four months. | M14 |
| FR-SNOW-003 | Without enough measurements for a ski area the app MUST NOT show a rating instead of guessing one. In the list of ski areas such ones have a dash and come last when sorted by it. | M14 |
| FR-SNOW-004 | On demand the app SHOULD show the snow depth through the season at one measuring station near the runs, if possible one whose current snow depth is shown (FR-WEATHER-002), by day from November to April: the usual one of the past ten winters (median and the range of six of ten winters) and that of this winter. It MUST name the station with its elevation, distance, winters and source, and leave gaps where nothing was measured. | M14 |

### App Menu

| ID | Requirement | MS |
|----|-------------|----|
| FR-MENU-001 | A menu button in the left end of the search field, on the list of ski areas before its title, SHOULD open a menu sliding in from the left over the page, with a ski area shown and on the list of ski areas. The menu covers the search field and the cards completely and is there only for a moment: it closes with ×, Escape, a click beside it or choosing an entry. | M9 |
| FR-MENU-002 | The menu MUST link the legal notice (Impressum, § 5 DDG) and the privacy policy (DSGVO) if the operator provides them (and only then, ADR-0034), and SHOULD offer the list of ski areas (FR-SEARCH-015), `About & data sources` (a dialog with a short introduction, the data sources and the same links) and the source code on GitHub. Pages outside the app open in a new tab. | M9 |
| FR-MENU-003 | The legal notice and the privacy policy MUST be pages of their own (`/legal/legal-notice`, `/legal/privacy`), reachable without JavaScript and WebGL, rendered from the operator's Markdown files in `LEGAL_DIR`, unless the operator names pages hosted elsewhere (`LEGAL_NOTICE_URL`, `PRIVACY_URL`), which are linked instead (ADR-0034). | M9 |
| FR-MENU-004 | The menu SHOULD list the recently viewed ski areas too (the same ones as FR-SEARCH-011), so they can be reached where there is no search field, as on the list of ski areas (FR-SEARCH-015). Without any, the group is left out. | M9 |

### Settings

| ID | Requirement | MS |
|----|-------------|----|
| FR-SET-001 | The menu SHOULD offer a settings dialog. Every choice applies at once to the shown region and is kept in the browser's `localStorage` for this device (not in the URL). What belongs to the shown map (texture, runs, labels) stays in the layer panel. | M9 |
| FR-SET-002 | Graphics quality: `Automatic` (default, by the device), `Low` or `High`; sets the size of the elevation grid and the textures and the sharpness of the picture. | M9 |
| FR-SET-003 | Animations, the moving lifts (FR-FEAT-023) included: `System` (default, `prefers-reduced-motion`), `Reduced` or `Full`. | M9 |
| FR-SET-004 | Units: metric (default) or imperial (ft, mi, ft/min) for all lengths, elevations and speeds shown on the map and in the cards. | M9 |
| FR-SET-005 | Vertical exaggeration of the terrain: 1× (true), 1.25×, 1.5× or 2×, and the one of `rendering-style.json`, which is the default. Shown elevations, lengths and slopes stay true; the camera view is kept. | M9 |
| FR-SET-006 | Appearance: `System` (default, `prefers-color-scheme`), `Light` or `Dark`; colours the user interface, the labels on the map and the sky with its haze, not the terrain. Run colours are the same in both. | M9 |
| FR-SET-007 | Performance stats: `Off` (default) or `On`; shows a panel with frame rate, triangles and memory use on the map. `?stats` in the URL switches the setting on. | M9 |

### Attribution

| ID | Requirement | MS |
|----|-------------|----|
| FR-ATTR-001 | The UI MUST attribute all data sources in use. Sources whose terms ask for it (OSM, OpenSkiData, some texture providers) MUST be displayed permanently on the map; the others (e.g. Copernicus, Mapterhorn, most orthophotos) MAY be listed in the About dialog, which the permanent attribution bar MUST open. | M1 |

## Non-Functional Requirements

| ID | Requirement |
|----|-------------|
| NFR-ARCH-001 | Backend and frontend MUST each follow hexagonal architecture (see [02-architecture.md](02-architecture.md)). |
| NFR-ARCH-002 | Domain code MUST NOT import frameworks or I/O libraries (Fastify, Three.js, geotiff, fetch, fs, DOM). |
| NFR-LANG-001 | All code MUST be TypeScript with `strict: true`. |
| NFR-PERF-001 | For the default region, the terrain request (warm cache) SHOULD respond in < 500 ms; cold cache < 10 s. |
| NFR-PERF-002 | The scene SHOULD render at ≥ 50 FPS on a mid-range laptop (integrated GPU) for the default region. |
| NFR-PERF-003 | The maximum region area MUST be configurable; default 400 km². Max grid size default 1024 × 1024 samples. |
| NFR-CACHE-001 | The backend MUST cache downloaded DEM tiles and OSM responses on disk (configurable directory, default `.cache/`). |
| NFR-CACHE-002 | Cache entries for OSM data SHOULD expire: raw Overpass responses after 365 days, derived map-layer features after 14 days, or at once when the layer's `version` changes (part of the cache folder, `layers/<id>-v<version>/`; rebuilt from the cached responses), both configurable (`OSM_ELEMENTS_CACHE_DAYS`, `MAP_LAYER_CACHE_DAYS`); the age is checked on read, so changed lifetimes apply to existing entries ([ADR-0018](adr/0018-cache-age-checked-on-read.md)). GLO-30 tiles do not expire, Mapterhorn tiles after `TERRAIN_CACHE_DAYS`. |
| NFR-CACHE-003 | Cache entries in formats that are not compressed themselves (JSON, terrain grids) SHOULD be stored compressed ([ADR-0036](adr/0036-compressed-cache-entries.md)). |
| NFR-RESIL-001 | Calls to external services (Overpass, OpenSkiData, tile servers) MUST use timeouts and retry transient failures (HTTP 429/502/503/504, network errors) with exponential backoff and jitter; Overpass MUST support a configurable list of mirror endpoints tried in order, MUST NOT ask an endpoint again earlier than 30 s (or its `Retry-After`, if longer) after an HTTP 429, SHOULD wait for a free slot reported by the endpoint's `/api/status` before querying, and MUST NOT run more than one request at a time. |
| NFR-RESIL-002 | Requests to weather services MUST stay below the limits of their terms whatever visitors or robots ask for: a budget for calls that depend on the ski area, whole networks read at once where possible, one request at a time to each measuring network, and a pause after HTTP 429 ([ADR-0043](adr/0043-weather-from-several-sources.md)). |
| NFR-PERF-004 | Ski-area search SHOULD respond in < 100 ms (served from the in-memory catalog, no external calls). |
| NFR-PERF-005 | Small objects (boulders, single trees, buildings, avalanche barriers, lift pylons) SHOULD not be drawn beyond a configurable distance from the camera; heavy geometry and the ground SHOULD be built off the main thread (ADR-0021, ADR-0045). |
| NFR-PERF-006 | Rendering SHOULD be light on phones: diffuse-only materials, no unused vertex attributes, a reduced pixel ratio while the camera moves and a smaller surface texture on touch devices. |
| NFR-PERF-007 | The 3D renderer with Three.js SHOULD be loaded as a chunk of its own, in parallel with the page start and the first data requests, so that the search and the list of ski areas do not wait for it ([ADR-0044](adr/0044-scene-renderer-in-own-chunk.md)). |
| NFR-DATA-001 | Only free/open data sources may be used; their licences and usage policies MUST be respected (rate limits, User-Agent, attribution). The terms of every API and data source MUST be read at the provider and recorded in [Data Sources](05-data-sources.md) before it is connected; without clear terms it MUST NOT be used. |
| NFR-TEST-001 | Domain and application layers MUST be unit tested with Vitest; adapters SHOULD have integration tests with small synthetic data built in the test or local fixtures (no network, see [08-testing.md](08-testing.md)). |
| NFR-CFG-001 | Configuration (ports, cache dir, data source URLs, limits) MUST come from environment variables with documented defaults. |
| NFR-BROWSER-001 | The frontend MUST support current Chrome, Firefox, Safari, Edge with WebGL2. |
