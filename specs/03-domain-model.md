# Domain Model

All coordinates are **WGS84** (EPSG:4326) unless stated otherwise.
Longitude first (`lon, lat`), matching GeoJSON order.

## Backend Domain

### Value Objects

#### `GeoPoint`
- `lon: number` ∈ [-180, 180], `lat: number` ∈ [-90, 90]

#### `BoundingBox`
- `minLon, minLat, maxLon, maxLat`
- Invariants:
  - `minLon < maxLon`, `minLat < maxLat` (no antimeridian crossing support)
  - all values within WGS84 ranges
- Derived: `center(): GeoPoint`, `areaKm2(): number` (spherical approximation),
  `intersects(other)`, `union(other)`, `contains(point)`.
- Factory `BoundingBox.create(...)` throws `InvalidBoundingBoxError`.

#### `RegionLimits`
- `maxAreaKm2` (default 400), `maxGridSize` (default 1024)
- `maxSideKm` – longest side, 2.5 × √`maxAreaKm2` (50 km by default); beyond 85° latitude degrees count as wide as there.
- `accepts(bbox): boolean` – area and longest side are within the limits.
- `assertWithinLimits(bbox)` throws `RegionTooLargeError`.

#### `DemTileId`
- Identifies a 1° × 1° Copernicus tile by its south-west integer corner (`latFloor`, `lonFloor`).
- `DemTileId.coveringBox(bbox): DemTileId[]` – all tiles intersecting a bbox.
- Formatting of tile names/URLs is an **adapter** concern, not domain.

#### `GridSpec`
- `width`, `height` (sample counts), `bbox`
- Sample `(col,row)` → `GeoPoint` at cell **centre**; row 0 = north edge, col 0 = west edge.

### Entities / Aggregates

#### `ElevationGrid`
- `spec: GridSpec`
- `values: Float32Array` (length `width*height`, row-major, north→south, west→east, metres above the source's vertical datum, e.g. EGM2008)
- `noDataFill: 'zero' | 'nearest'` – how NoData was filled
- Derived: `minElevation`, `maxElevation`
- Invariant: `values.length === width*height`, no NaN after construction.

#### `SkiArea` (M3)
- `id: SkiAreaId` – stable, derived from upstream sources in priority order:
  OSM relation → OSM way → Skimap.org (`osm-relation-6940815`, `osm-way-123`, `skimap-2700`).
  OpenSkiData content-hash IDs are **not** used as identity (they change daily).
- `name`, `countryCode` (ISO 3166-1 alpha-2), `countryName`, `regionName?`, `locality?`
- `otherPlaces?` – further countries and regions of a ski area across a border (FR-SEARCH-015).
- `activities: ('downhill' | 'nordic')[]`
- `runConvention?: 'europe' | 'north_america' | 'japan'` – how runs are coloured by difficulty (FR-FEAT-003); European
  if missing.
- `anchor: GeoPoint` – centroid of lift coordinates (fallback: extent centre).
- `region: BoundingBox` – result of `deriveRegionBox`, grown by connected ski areas (`withConnectedRegions`,
  [ADR-0035](adr/0035-connected-ski-areas.md)); precomputed at import.
- `isExcerpt: boolean` – true if `RegionLimits` cut lifts or downhill runs off `region`, or anything of an area without any.
- `liftCount: number` – number of lifts assigned to the area (ranking tie-break, FR-SEARCH-013); the pieces of a
  funicular or railway of the same name count once.
- `website?: string` – the first valid http(s) URL from OpenSkiData.
- `runElevationM?: number` – the height above which 70 % of the length of the downhill runs lie, in steps of 10 m, without
  freeride, closed runs and those mapped as areas (`RunHeights`, `domain/run-heights.ts`, ADR-0054).
- `statistics?: SkiAreaStatistics` – from OpenSkiData (FR-SEARCH-013): `runLengthKm` (downhill runs by
  difficulty, `other` without one; only lengths > 0), `minElevationM?`/`maxElevationM?` (only both).
- The raw extent is only used during import and is not stored: extent of all lifts and runs
  assigned to the area; fallback: OpenSkiData `viewportHint` rectangle (degenerate hints are
  ignored); last resort: geometry point ± 2 km. The lift extent alone is the **core**.

#### Map features (M4+)
Lifts and runs of a ski area (`domain/ski-feature.ts`, frontend `domain/map-data/ski-feature.ts`), written by the OpenSkiData import, `SkiAreaFeatures` =
`{ lifts, runs }`. Coordinates are stored compactly as `Polyline` (`Int32Array` of micro-degrees, `toPolyline`).
- `SkiLift`: `name?`, `ref?`, `liftType?` (OSM `aerialway`/`railway` value: `chair_lift`, `gondola`, `t-bar`,
  `funicular`, …), `tunnel?`, `lines: Polyline[]`, `details?: LiftDetails` (`capacity` persons/h, `occupancy` per chair or cabin,
  `durationS`, `heating`, `bubble`, `detachable`; each only when mapped, FR-FEAT-008)
- `SkiRun`: `name?`, `ref?`, `uses` (OSM `piste:type` values), `difficulty?` (`piste:difficulty`), `tunnel?`,
  `isArea` (mapped as an area; `lines` are its outlines), `lines: Polyline[]`, `details?: RunDetails` (`grooming` =
  OSM `piste:grooming`, `lit`)
- Both have `neighbour?: 'shown' | 'cut'` if they belong to other ski areas only (ADR-0035).
- OSM map layers (buildings, land cover, trees, peaks, places, POIs, …) are not entities: each layer is a
  `MapLayerDefinition` (`domain/map-layer.ts`: `id`, `version`, OSM `selectors`, `toFeatures(elements, bbox)`) with its own
  feature type (ADR-0011).

### Domain Services (pure functions)
- `deriveRegionBox({ extent, core?, downhill? }, anchor, limits, marginM = 1000): { bbox, isExcerpt }` –
  1. `extent` + `marginM` on all sides if it fits `limits` → not an excerpt;
  2. otherwise `core` (lift extent) + `marginM` if it fits;
  3. otherwise the largest box of the same aspect ratio (capped to 2:1) within the limit,
     centred on `anchor`.

  In steps 2 and 3 the region is an excerpt unless it contains `downhill` (the extent of lifts and downhill runs).
  Long cross-country trails or wrongly assigned runs often inflate the full extent; step 2
  keeps the region on the lifts.
- `SkiConnections` (`domain/ski-connections.ts`) – ski areas a skier can combine: shared lift or run, or a way of ≤ 100 m
  without a climb in both directions; `connectedGroups` – also through others (ADR-0035).
- `withConnectedRegions(region, connected, limits)` – the region grown by the connected ones that fit.
- Weather (ADR-0043):
  - `selectSnowMeasurements(area, candidates, now)` – first the station that stands for the ski area: the best on the mountain by
    distance (10 km count as much as 100 m of height) and height above or below that of the runs. Without one on the mountain or if it is more
    than 500 m above the runs, the best farther away stands for it: at most 30 km from the lifts' centre and 250 m above or below the height of the
    runs. In both, one with values on at least half of the days of the season comes before others. Then the nearest in the valley, at least 150 m
    lower. Without any for the mountain only the best of the others.
    Suitable: at most 10 km from the lifts' centre or inside the region (except those farther away), from 100 m
    below to 100 m above the ski area, at most 54 h old, 0–1000 cm. A 0 is not believed (broken sensor) while a station
    within 20 km and at most 100 m higher has 20 cm or more.
  - `mountainAndValley(area, measurements)` – those for the mountain (upper half of the elevation range, at most 100 m below the
    height of the runs, or farther away as above) and in the valley; none if the range is unknown.
  - `snowCollectionArea(areas)` – where stations are read: 30 km around the ski areas, 80 km for the archive of a sparse network ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)).
  - `startOfWinters(now, count)` – 1 August before the given number of complete winters: how far back archives are imported.
  - `isRecordable(measurement, now)`, `measuringDay(measurement)` – what is stored, and for which day at the station
    ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)).
  - `forecastElevations(statistics)`, `toForecastDays(points)` – where to ask, and the days joined over the elevations.
  - `averageWinters(months, currentWinter)` – share of snow days at a station by month from December to March, the mean of its complete
    winters among the last ten; `estimateSnowReliability(place, elevationM, stations)` – the same for a ski area at the height
    of its runs (`SnowReliability`: `elevationM`, `snowDays`, `snowDaysByMonth`), by kriging, none if the expected error is too large ([ADR-0056](adr/0056-snow-reliability-by-kriging.md)).
  - `currentSeason(depths, now)` – `SnowSeason`: the snow depths since 1 November. `usualSeason(depths, now)` – `UsualSeason`: for 181 days the
    median, 20 % and 80 % quantile of the last ten winters, each day with the three before and after it; none if a day has values of fewer than six winters.
  - `differenceOf(a, b)` – how much two stations differ on common days with snow, as a share of the depth; needs 20 of them.
  - `distanceKm`, `boxAround` (`domain/geo-distance.ts`); `fromUtm` (`domain/projections/utm.ts`).
- `normalizeSearchText(s)` – lower case, strip diacritics (`Damüls` → `damuls`), collapse
  punctuation/whitespace.
- `rankSkiAreas(query, areas, limit)` – score: exact > prefix > word-prefix > substring >
  fuzzy (Damerau-Levenshtein ≤ 1 for queries ≥ 4 chars, ≤ 2 for ≥ 8); tie-break: downhill
  before nordic-only, then larger lift count.
- Grid operations (`domain/grid-operations.ts`):
  - `sampleBilinear(grid, point): number | undefined` – bilinear lookup in a grid.
  - `mosaic(windows: ElevationGrid[], target: GridSpec, fill = 'zero'): ElevationGrid` –
    samples the tile windows into one target grid; uncovered samples are filled.
  - `fillNoData(values, width, height, noDataValue, strategy)`.
- `computeTargetGridSpec(bbox, resolution: NativeResolution, limits, maxSize?): GridSpec`
  (`domain/grid-spec.ts`) – native resolution (`{ arcSec }` per axis, or `{ metres }` converted at
  the bbox's mid latitude) capped to `maxGridSize` (or the smaller requested `maxSize`) per axis, preserving
  aspect. Computed per elevation source (ADR-0022); a source with coarser data returns fewer samples (ADR-0046).
- Projections (`domain/projections/`, M7): interface `Projection` (`epsg`, `forward(GeoPoint): {x, y}`);
  `WEB_MERCATOR` (EPSG:3857). Further CRS are added as further projections.
- `sampleSpacing(spec)` – distance between neighbouring samples in metres; `coarsenGridSpec(spec, spacingM)` – the same
  region with samples at least that far apart, for data coarser than the grid.
- `ProjectedRaster` (M7): `origin` (outer corner of the north-west pixel), `pixelSizeM`, `width`,
  `height`, `values: Float32Array`, `noData` – a window of a source in its own CRS.
- `resampleProjected(rasters, projection, target: GridSpec): ElevationGrid | undefined` (M7) –
  bilinear sample at the geographic cell centres of `target`, each from the first raster with data
  there (several tiles); between the outermost pixel centres and the raster edge the edge pixels
  are used; `undefined` if any sample hits NoData in every raster or lies outside all of them.

## Frontend Domain

`apps/frontend/src/domain/` is split into folders by topic. Neither files nor folders depend on each other in a
circle: a folder only imports from folders above it in this table. Types used in many places have small files of their own
(`shared/point.ts`, `shared/color.ts`, `geometry/solid-mesh.ts`, `geometry/line-segments.ts`).

| Folder | Content |
|---|---|
| `shared/` | `GeoPoint`, `BBox`, `Vec3`, `Point2`, `HexColor`, `Rgb`, units, hashes, noise |
| `map-data/` | What the API delivers for a region: buildings, roads, land cover, points of interest, lifts and runs, … |
| `geometry/` | Polylines, polygons, masks and mesh builders, `LocalProjection` |
| `terrain/` | `TerrainModel` with mesh, light and relief; draping on it |
| `style/` | `RenderingStyle`, slope colours |
| `feature-info/` | What can be hovered and selected, its facts, labels and elevation profile |
| `map-features/` | Geometry and targets of the map layers except lifts and runs |
| `ski/` | Lifts and runs: geometry, targets, colours, difficulty estimate |
| `layers/` | `LayerBuild` → `LayerGeometry`, for all layers |
| `map-search/` | Search in the shown region: entries from targets and labels, matching and ranking |
| `ski-areas/` | Ski areas: search result, list, map, figures, weather, favourites, country borders |
| `view/` | Camera and view state |
| `settings/` | Settings, object categories, texture modes |
| `legal/` | Attributions, legal pages |

#### `LocalProjection`
- Built from a bbox centre (`origin: GeoPoint`).
- `toLocal(p: GeoPoint, elevation): Vec3` → metres in a local ENU tangent plane,
  mapped to Three.js axes: **x = east, y = up, z = south** (so −z = north, right-handed).
- Uses an equirectangular approximation (`x = R·Δλ·cos φ₀`, `z = −R·Δφ`), adequate
  for regions ≤ ~25 km (error < 0.1 %). See [ADR-0005](adr/0005-local-metric-coordinate-system.md).

#### `TerrainModel`
- Derived from `ElevationGrid` + `LocalProjection` + `verticalExaggeration`.
- Holds grid dimensions (`width`, `height`) and plain arrays (`positions: Float32Array`,
  `indices: Uint32Array`, `uvs: Float32Array`, `colors: Float32Array`) – **no Three.js
  types**. The Three.js adapter turns these into `BufferGeometry` and computes normals.
- M8 ([ADR-0023](adr/0023-low-poly-terrain-mesh.md)): the per-sample arrays stay for analyses (slope colours,
  ground image, crests); `surface` tells what `indices` render: `'grid'` (two triangles per cell) or
  `'simplified'` (`simplifyTerrainModel(model, mesh)`: the triangles of `buildTerrainMesh` over the grid
  vertices, plus `triangleIndex`, a bucket index of these triangles). `buildTerrainMesh(elevations, width,
  height, maxErrorM)` returns `{ samples, indices }` (Delaunay greedy insertion, every sample within
  `maxErrorM` true metres, grid edges kept). `buildTerrainMeshFrom(input)` does so with less error on steep ground (`steepErrorM`) and adds
  `calmNormals`, the normals gentle ground is shaded with, from `slopeFaces` ([ADR-0052](adr/0052-calm-gentle-ground.md)).
- `terrainHeightAt(model, x, z): number` – lookup in the rendered mesh triangle in local coordinates, clamped
  to the grid edge (used for camera collision and draping features).
- `channelDepths` – how far each sample was lowered under rivers and lakes (`carveWater`, ADR-0049) and dams
  (`clearDamGround`, ADR-0053), if at all;
  `naturalElevation(model, sample)` and `naturalElevationAt(model, x, z)` give the true elevation without it,
  from the grid samples also where the low-poly surface deviates from them.
- `base: TerrainBase` – side walls and bottom (`buildTerrainBase`, `baseYFor`) that
  close the surface into a solid block.

#### Plane geometry and runs
- `geometry/polygon-2d.ts`: shared plane-polygon helpers in local x/z metres – `Region` (outer ring, holes,
  bounding box), area, point in ring/region, segment crossing and distance, `outsideRegions` (the parts of a
  polyline outside given regions, with a border tolerance), `simplifyPolyline` (Douglas–Peucker). Used by pistes,
  bands, water, masks and boulders.
- `terrain/draped-surface.ts`: `DrapedSurface` and `DrapedSurfaceBuilder`, `addDrapedPolygon` (triangulate a polygon and cut
  it along the terrain triangles), `groupRings`; shared by the runs and the water (ADR-0025).
- `map-features/water-surfaces.ts`: `buildWater` – water areas and waterway bands as one draped surface.
- `map-features/water-channels.ts`: `carveWater` – lowers the elevation grid under rivers and lakes (ADR-0049).
- `map-features/cliff-faces.ts`: `buildCliffFaces` – sculpted rock faces along cliffs; `map-features/cliff-ground.ts`: the ground
  along them as rock (`markCliffs`) and the samples the terrain mesh follows closely (`cliffFineSamples`, ADR-0051).
- `geometry/band-polygon.ts`: `bandShape(points, width)` turns a run line into fill polygons and their outline
  (see 06-rendering, Pistes); `bandJoints` closes the gaps between bands ending at the same point (roads).
- `map-features/tunnel-structures.ts`: `buildRoadStructures`, `buildRunPortals` – portals, ramps, galleries and added ground of tunnels;
  `shortenRunsToPortals` and `shortenRoadsToPortals` cut runs and roads at them, `withoutBuildingsInPortals` leaves out buildings in front of them
  (FR-FEAT-022, see 06-rendering, Roads). `Roads` holds `roads` (galleries and bridges marked) and `tunnels` apart.
- `map-features/bridges.ts`: `layBridges` – the bridges to draw and the way of the road over them; `buildBridges` – their
  road, slab, parapets and piers (FR-FEAT-024).
- `map-features/dam-walls.ts`: `layDams` – the shape of dam walls from their footprint and the elevations; `buildDamWalls` – their
  bodies; `clearDamGround` – lowers the elevation grid under them; `layRoadsOnDams` – roads over their crown (FR-FEAT-025, ADR-0053).
- `map-features/dam-shores.ts`: `layDamShores` – level pieces that lead the reservoir up to the walls; `damShoreGround` – those
  that are ground (the others are water, `buildWater`).
- `ski/run-category.ts`: maps runs to the categories of FR-FEAT-013 (`runCategories`, `withRunCategories`).
- `ski/difficulty-estimate.ts`: `withEstimatedDifficulties(features, model)` – estimated `difficulty` for downhill runs
  without one, marked in the frontend `SkiRun.difficultyEstimate` (`area` | `run` | `neighbours` | `gradient`; Q11,
  ADR-0032, see 06-rendering).

#### Ski-area figures (FR-SEARCH-013)
- `ski-areas/ski-area-figures.ts`: `skiAreaFigures` – rows for the ski-area card (run lengths from the easiest to the hardest,
  without `other`, see Q11; colours of the run style; their sum; elevation range), taking from a computed
  fallback only what the statistics lack, adding the lengths of runs with an estimated difficulty (Q11);
  `isCompleteStatistics`; `computeSkiAreaStatistics` – slope length of the downhill runs mapped as lines (no tunnels)
  by difficulty, the part of estimated difficulties also on its own (`estimatedRunLengthKm`), and the elevation range
  of lifts and runs, both only inside the terrain.

#### Weather (FR-WEATHER-001/002, FR-TEX-008)
- `ski-areas/weather.ts`: `WeatherForecast`, `SnowMeasurement`; `skyOf` – the sky of a day (`snow` from 1 cm and `rain` from 1 mm at either elevation,
  `rain and snow` if both, else `sunny` below 30 % clouds, `partly cloudy` below 70 %, `cloudy`); `totalSnowfallCm`; `describeTimes`;
  `AirTemperature` – the temperature of the free air at a height, several for each day; `zeroDegreeLevel` – where these have 0 °C; `celsiusAt` – the temperature at a height.
- `style/temperature.ts`: `temperatureColor` – the colour of a temperature in steps of 2 °C, one range below 0 °C and one above.

#### Snow reliability (FR-SNOW-001 to 004, [ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md))
- `ski-areas/snow-reliability.ts`: `SnowReliability` (`snowDaysPercent`); `snowflakesOf` – 1 to 5 (from 25, 50, 75 and 90 %), with their
  `snowRatingName`; `describeSnowDays` – the share in rounded words ("about 7 of 10 days"); `SnowSeason` with `seasonDate`, `seasonMonths`, `seasonGaps` and `interpolatedDepth`.

#### Favourites (FR-FAV-001 to 007)
- `ski-areas/favourites.ts`: `FavouriteSkiArea` (ID, name and location, enough to list and open it without a request); `sortFavourites`;
  `searchFavourites` – by the beginnings of the words of the name. The filter for them is part of `SkiAreaFilter`.

#### Feature info (FR-FEAT-008, [ADR-0028](adr/0028-feature-picking-in-screen-space.md))
- `feature-info/feature-info.ts`: `FeatureTarget` (`info`, highlight `lines` + `lineColors`, `pickLines` + `pickHalfWidthM`,
  optional `pickAreas`: solids hit inside the screen hull of their corners, the flag on their `anchor`; optional `flagAnchor`, a
  fixed foot of the flag wherever the target is hit; a run's `track`, the way down on the map, and its `runId`, shared by the ways of a forked run) and
  `FeatureInfo` (title, number `ref`, flag subtitle, panel category, colours, `keyFigures`, `tags`, a run's `elevationProfile`, `facts` with a `FactIcon`, the icon's meaning, mapped to a Font Awesome icon in the DOM adapter).
- `ski/ski-targets.ts`: `buildLiftTargets`: one per lift; `buildRunTargets`: one per longest way through a run (`runPieces`, `longestDescents`), picked on the parts it is the longest way through; `stationEdgesOf`: the station outlines of a lift.
- `ski/run-pieces.ts`: `runPieces` – the runs made of the pieces OSM splits them into, for selecting them; a piece with several numbers is in each of
  these runs, unnamed variants belong to their run. `groupRuns` – the stricter grouping by one number or name, for estimating difficulties.
- `ski/run-descent.ts`: `longestDescents` – for every part of a run the longest way down through it, each way once, without forks (graph of the pieces, joins
  up to 150 m, pieces meeting within 1 m share a node, edges in riding direction, loops opened at their highest node, longest paths in one pass over the nodes per direction),
  with its measures, its `path`, its `parts` and those of them it is the longest way through (`ownParts`).
- `feature-info/feature-tags.ts`: `yesNoTag`, `wheelchairTag`, `withTags` – the tags of a `FeatureInfo` (yes/no properties); `factList`
  – collects its facts, leaving out those without a value.
- `feature-info/elevation-profile.ts`: `elevationProfile` – heights over the distance along that path, thinned out to 100 points;
  `elevationAt`, `gradientAt` – height and gradient at a distance (FR-FEAT-021).
- `feature-info/descent-track.ts`: `positionOnTrack`, `distanceOnTrack` – from a distance on the elevation profile to the place on the map
  and back, by the run's `FeatureTarget.track`.
- `view/centre-view.ts`: `centreShift`, `approach` – the shift of the view that brings a flag to the centre of the visible map, and
  its part per frame (FR-CAM-009).
- `view/haze.ts`: `hazeFor` – start and reach of the haze for the distance of the camera from its target (FR-TERRAIN-013).
- `view/compass.ts`: `headingDegrees`, `compassDirection` – the direction the camera looks in, clockwise from north, and the nearest of
  the eight directions (FR-CAM-010).
- `feature-info/feature-picking.ts`: `pickTarget` – the target under the pointer in screen space.
- `map-features/building-blocks.ts`: `buildLiftStationOutlines` – roof ring and corner edges of the station blocks;
  `buildBuildingOutlines` – the same for any building, with id, roof height and corners.
- `map-features/poi-targets.ts`: `buildPoiTargets` – targets of points of interest (`PoiMarker`): a circle around the location
  and the house it lies in, and a pin each where wanted; shared by restaurants, ski services, medical places and transport.
- `map-features/restaurants.ts`: `isRestaurant` (gastronomy POIs except wilderness huts), `restaurantCategory` (name of the
  category from the OSM tags), `buildRestaurants`.
- `map-features/ski-services.ts`: `isSkiService` (`shop=ski`, `amenity=ski_rental`, `ski_school`), `skiServiceCategory`
  (`Ski shop`, `Ski rental`, `Ski school`), `skiServiceFacts`, `buildSkiServices`.
- `map-features/medical.ts`: `isMedical` (POI category `safety`: mountain rescue, defibrillators, first aid, doctors, pharmacies),
  `medicalFacts`, `buildMedical`.
- `map-features/transport.ts`: `isTransport` (bus stops, train stations, parking lots except along the road and guest parking of
  hotels by name or operator, `namesAccommodation`; no fuel stations; parking in a building other than its own
  or a lift station is dropped in `buildTransport`),
  `transportCategory`, `groupBusStops` (stops of one name within 80 m are one), `withReachableParking`
  (parking by a road and within 1 km of a lift), `routesServing` (the bus routes listing a platform of a stop or
  stopping within 30 m of one), `stopLines` (one line per number with its destinations), `buildTransport`.
- `map-data/bus-route.ts`: `BusRoute` (`id`, `ref?`, `name?`, `from?`, `to?`, `operator?`, `network?`, `colour?`, `stops`,
  `lines`), one direction of a bus line as far as it runs through the region (FR-FEAT-020).
- `map-data/poi.ts`: `Poi` (`category`, `kind`, `position`, `name?`, `cuisines?`, `website?`, `phone?`, `outdoorSeating?`,
  `vegetarian?`, `vegan?`, `parkingType?`, `capacity?`, `fee?`, `openingHours?`, `operator?`, `wheelchair?`, …).
- `ski/lift-vehicles.ts`: `buildLiftVehicles` – chairs and cabins of an aerial lift with their way, speed and number;
  `placeVehicles` – where they are at a time (FR-FEAT-023).
- `ski/lifts.ts`: `buildLifts`; `cableLines`, `pylonLines` – the cables and pylons as drawn, shared by drawing and highlight.

#### `HypsometricPalette`
- Ordered colour stops by elevation (e.g. valley green → rock grey → snow white).
- `colorAt(elevation): RGB`.

#### `ViewState`
- `cameraPosition: Vec3`, `target: Vec3` – initial view computed from terrain bounds
  (`initialViewFor(terrainModel)`).
