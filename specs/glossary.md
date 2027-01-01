# Glossary

| Term | Meaning |
|------|---------|
| **Aerialway** | OSM key for lifts (`chair_lift`, `gondola`, `t-bar`, …). |
| **BBox / Bounding Box** | Rectangle in WGS84 lon/lat defining the rendered region. |
| **COG** | Cloud Optimized GeoTIFF – GeoTIFF with internal tiling and overviews, readable via HTTP range requests. |
| **Copernicus DEM GLO-30** | Global DSM with 1 arc-second (~30 m) spacing by the EU Copernicus programme. |
| **DEM / DSM / DTM** | Digital Elevation / Surface / Terrain Model. DSM includes vegetation & buildings, DTM is bare earth. Copernicus is a DSM. |
| **Driving port (in)** | Interface through which the outside world uses the application (use cases). |
| **Driven port (out)** | Interface through which the application uses the outside world (repositories, gateways). |
| **Mapterhorn** | Open-source project that merges open elevation models worldwide into one tile set ([ADR-0046](adr/0046-mapterhorn-elevation.md)). |
| **EGM2008** | Earth Gravitational Model 2008 – geoid used as vertical datum of Copernicus DEM. |
| **Elevation grid** | Regular 2D array of elevations covering a bbox. |
| **Freezing level** | Height above sea level at which the air has 0 °C. |
| **Height of the runs** | Height above which 70 % of the length of the downhill runs of a ski area lie (`runElevationM`, `h70` in [ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md)). |
| **Hypsometric tinting** | Colouring terrain by elevation. |
| **Inversion** | Warm air above cold air, so that a valley can be colder than the mountain. |
| **Kriging** | Estimate for a place as a weighted mean of the stations around it, with the expected error; used for the snow reliability ([ADR-0056](adr/0056-snow-reliability-by-kriging.md)). |
| **Local projection / ENU** | Local East-North-Up metric coordinate frame centred on the region. |
| **Measuring network** | Stations of one operator that measure the snow depth; a `SnowDepthSource` (ADR-0043). |
| **New snow** | Snow expected to fall on a day (forecast), in cm. |
| **NoData** | Grid cells without valid elevation. |
| **Overpass API** | Read-only query API for OpenStreetMap data. |
| **OpenSkiData** | Daily open dataset (ODbL) of ski areas, lifts and runs derived from OSM and Skimap.org; source of the search catalog. |
| **Excerpt** | Region without all lifts and downhill runs because the ski area is larger than `RegionLimits` allows; for an area without any, a region without all its trails. |
| **Overview** | Down-sampled resolution level inside a COG. |
| **Piste** | Ski run; OSM `piste:type`, difficulty in `piste:difficulty`. |
| **Region** | Named bbox (e.g. Damüls-Mellau). |
| **Ski area** | Resort as defined by OpenSkiData (clustered lifts and runs); has a stable ID such as `osm-relation-6940815`. |
| **Snow depth archive** | Past winters of a measuring network, imported into the database; a `SnowDepthArchive`. A new **edition** has newly checked values and is read again ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)). |
| **Snow depth** | Height of the snow on the ground, measured at a station, not on the slopes. |
| **Snow reliability** | Share of the days from December to March on which most runs of a ski area have enough natural snow, shown as snowflakes ([ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md)). |
| **Vertical exaggeration** | Factor applied to elevations for visual emphasis. |
