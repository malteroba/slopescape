# ADR-0035: Connected Ski Areas Share a Region

- **Status:** accepted
- **Date:** 2026-12-20

## Context
The region of a ski area is the extent of its own lifts and runs plus 1 km. Lifts and runs of neighbouring ski areas
reaching into it were drawn as well and ended at the edge of the model (921 of 5 693 ski areas). Some neighbours are one
ski area in practice (Hachi Kita / Hachi Kogen, Pitztaler Gletscher / Rifflsee), others are only close on the map
(Sölden, behind the ridge of the Pitztaler Gletscher). What matters to a skier: can I ski both in one day, ski passes
aside? Neither OSM nor OpenSkiData says so in general.

## Decision
- The import derives **connections** (domain `SkiConnections`): two ski areas are connected if they share an operating
  lift or downhill run, or if one can change over **in both directions**: from a point of a run or the top of a lift to a
  point of a run or the bottom of a lift of the other area, at most 100 m away and at most 15 m higher. The elevations
  come from OpenSkiData.
- The region grows by the regions of **directly** connected ski areas, the one adding the least first, as long as it
  stays within 100 km² (`withConnectedRegions`). Excerpts neither grow nor are added.
- Lifts and runs of other ski areas are marked in the feature files: `cut` if their ski areas are not connected (not
  even through others) and reach beyond the region, else `shown`. `cut` ones are left out of the response if
  `SKI_HIDE_CUT_NEIGHBOURS` is true (default); the filter runs on delivery, so changing it needs a restart, no import.
- Lifts and runs without a ski area are always shown.
- The API marks features of other ski areas (`neighbour`), so the ski-area card computes its figures from the own ones.

## Consequences
- + Connected ski areas are complete in the model; unconnected ones no longer end at its edge.
- − Connected neighbours that do not fit into 100 km² (large networks such as Ski amadé) are still cut.
- − Ski buses and longer walks are not recognised, and only the change-over is checked, not the time it takes.
- − Connected ski areas show nearly the same model but stay separate in the search.
- 289 of 5 745 regions grow (median factor 1.5). Worldwide they need no OSM tiles beyond those of the neighbours' own
  regions, so an OSM import (ADR-0020) does not get larger.

## Alternatives Considered
- **Same Skimap.org ID** (a common piste map): also joins ski areas without a ski connection (Grindelwald-First and
  Männlichen).
- **Distance on the map only:** ignores ridges and one-way descents.
- **Growing the region by up to 500 m to fit cut runs:** touches even more runs of the neighbour (Sölden).
