# ADR-0054: Snow Reliability at the Height of the Runs

- **Status:** accepted; the estimate from the stations (point 2) is replaced by [ADR-0056](0056-snow-reliability-by-kriging.md)
- **Date:** 2026-12-28

## Context
The rating is to answer one question: is there probably enough snow for a ski holiday? The usual yardstick, 100 days a season
with 30 cm of snow, also counts November and April, and the middle between the lowest and the highest point says little about
where the runs are: in ski areas with at least 20 km of runs in the Alps, 70 % of the length of the runs lie above a height
that is 100 m below that middle in the median, but the difference varies a lot.

## Decision
1. **Height of the runs.** `h70` is the height above which 70 % of the length of the downhill runs lie (OpenSkiData, without
   freeride and closed runs, every run split by height). As snow increases with height, at least 70 % of the runs have enough
   snow whenever there is enough at `h70`.
2. **Snow days at that height.** For each month from December to March: the share of days with at least 30 cm of snow, as the mean
   of the last ten winters. It is estimated for `h70` from the stations of the surroundings: a curve of the share over the
   elevation, fitted with more weight on near stations, corrected by what stations nearby and at a similar height differ from it.
   Stations count with at least six complete winters; a month is complete from 26 measured days on.
   - **No rating without a station nearby** (FR-SNOW-003): at least one within 30 km and 250 m of `h70`, and at least eight within
     80 km for the curve. The curve alone would be a guess.
3. **Rating.** The mean of the four months, weighted by their days, gives the snowflakes:

   | Snowflakes | Share of the days |
   |---|---|
   | 5 | from 90 % |
   | 4 | from 75 % |
   | 3 | from 50 % |
   | 2 | from 25 % |
   | 1 | below 25 % |

- Natural snow only: it is not known which ski areas make how much snow.
- Calculated in advance, not while somebody waits: in the background from the stored values ([ADR-0055](0055-snow-depths-in-sqlite.md)),
  after a start and when the ski areas or the past winters have changed. The result is kept in memory only, since a start can
  repeat it within seconds.
- **Season:** the chart shows the measured values of stations and names them, no estimate for the ski area, so that everybody can
  tell what it stands for. It may therefore differ from the rating. This winter always comes from the station whose current snow
  depth is on the same card, else both would contradict each other (maintainer, 2026-12-28).
- **Past winters of another station** stand in where that one has fewer than six, if both differ by at most 35 % on the days
  measured at both. Checked with 3,435 pairs of stations up to 30 km apart that both have the winters: among those up to 250 m of
  height apart the usual depths of half of the pairs that agree so well differ by less than about 20 %, of those that differ by
  more than 75 % by 76 %. Distance and height alone say much less.

## Consequences
- + The rating can be said in one sentence, and the months show when a trip pays off.
- + Checked by estimating 997 stations from 700 m on from the others: 10 percentage points off on average, the same
  number of snowflakes for 65 %, at most one off for 97 %. Between 1200 and 1800 m it is least exact (15 points, 46 %).
  With the archives of the SLF, GeoSphere Austria and the DWD (401 stations): 8 points, 73 % and 97 %, between 1200 and 1800 m 13 points and 48 %.
- + Little work: about 850 ski areas from 1,300 stations take a few seconds, in small batches between which visitors are served.
- − Ski areas without a station nearby at the height of their runs have no rating, whole countries until their archives are imported.
- − Ski areas with much snowmaking are rated lower than what skiers find there.
- − Where the runs are higher than all stations nearby, the value is extrapolated.

## Alternatives Considered
- **50 % of the runs:** half of them could be missing and the ski area would still look good.
- **90 % of the runs:** the runs down to the valley count almost fully, though a holiday works without them.
- **Elevation and latitude alone:** at 166 stations in the USA and Canada 36 days a season off on average.
- **Copernicus "Mountain tourism" indicators:** at 65 stations in Austria and Switzerland 29 days a season off on
  average, mostly too many.
