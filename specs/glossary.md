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
| **EGM2008** | Earth Gravitational Model 2008 – geoid used as vertical datum of Copernicus DEM. |
| **Elevation grid** | Regular 2D array of elevations covering a bbox. |
| **Hypsometric tinting** | Colouring terrain by elevation. |
| **Local projection / ENU** | Local East-North-Up metric coordinate frame centred on the region. |
| **NoData** | Grid cells without valid elevation. |
| **Overpass API** | Read-only query API for OpenStreetMap data. |
| **OpenSkiData** | Daily open dataset (ODbL) of ski areas, lifts and runs derived from OSM and Skimap.org; source of the search catalog. |
| **Excerpt** | Region clipped to `RegionLimits` because the ski area is larger than allowed. |
| **Overview** | Down-sampled resolution level inside a COG. |
| **Piste** | Ski run; OSM `piste:type`, difficulty in `piste:difficulty`. |
| **Region** | Named bbox (e.g. Damüls-Mellau). |
| **Ski area** | Resort as defined by OpenSkiData (clustered lifts and runs); has a stable ID such as `osm-relation-6940815`. |
| **Vertical exaggeration** | Factor applied to elevations for visual emphasis. |
