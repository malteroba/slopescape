# ADR-0056: Snow Reliability by Kriging

- **Status:** accepted; replaces the estimate of [ADR-0054](0054-snow-reliability-at-the-height-of-the-runs.md) (point 2), its rating stays
- **Date:** 2026-12-29

## Context
ADR-0054 fits a parabola of the snow days over the elevation and corrects it by stations nearby. With more networks its weak spots showed:

- Above the highest station the parabola goes anywhere: 95 % snow days for Killington, whose stations nearby have at most 54 %, and
  6 % for Big Moose Mountain, with 62 % at a station 9 km away and lower.
- The fixed limits (30 km, 250 m, eight stations) leave out large ski areas that the stations around describe well, such as KitzSki
  with 193 stations within 80 km.

## Decision
Kriging: the value at the runs is a weighted mean of the stations within 80 km (at most the 60 most alike), with the weights that make the
expected error smallest. How alike two places are falls with their distance and their difference in height.

- **On the logit scale**, where the share of snow days increases about evenly with the elevation and levels off towards 0 and 100 %.
- **Assumptions** (`MODEL` in `snow-reliability.ts`): about 4 logits more for 1000 m, places become unlike over 100 km and 600 m, and each
  station differs from its surroundings by wind, forest or slope. Stations next to each other thus share their weight.
- **Rating only if the expected error is small enough** (FR-SNOW-003): the standard error that kriging gives is at most 0.9 logits, with
  at least five stations. This replaces the limits in kilometres and metres.
- The chart through the season keeps its limits of 30 km and 250 m, as it shows measured values.

## Checks
Stations estimated from the others, in percentage points off / same number of snowflakes / two or more off:

| Case | Stations | Parabola | Kriging |
|---|---|---|---|
| All others known | 2,154 | 9.1 / 64 % / 3.3 % | 8.0 / 68 % / 2.8 % |
| Without those within 30 km and 250 m | 2,508 | 10.9 / 58 % / 6.0 % | 9.1 / 65 % / 3.9 % |
| Only those more than 100 m lower | 1,890 | 15.7 / 55 % / 13.0 % | 9.5 / 64 % / 5.6 % |

- The parameters were chosen on one half of the regions and checked on the other; 90 combinations differ by less than a percentage point.
- The expected error is meaningful: 8 points off below 0.5 logits, 11 between 0.8 and 0.9, 14 above 1.1.
- 240 stations with only three to five winters, used nowhere else: 12.4 instead of 12.7 points off, so hardly better. At the 22 in the French
  mountains above 1300 m, mostly ski areas, 77 instead of 55 % have the same number of snowflakes.

## Consequences
- + 2,346 instead of 2,062 of 4,133 ski areas have a rating, 841 instead of 716 of the 1,199 with at least 10 km of runs. None loses it.
- + 83 % of the ratings so far keep their snowflakes, 17 % change by one, two ski areas by two.
- + As fast as before: about 14 s for all ski areas in the background.
- − Harder to explain than a curve; the one sentence about the rating stays the same.
- − A ski area with a rating may have no station for the chart.
- − Few stations that are not typical still mislead: in the eastern Pyrenees Ax 3 Domaines gets 29 %, mostly from one dry station at 1495 m,
  while snow reports name 60 to 100 cm on average, though with snowmaking. More stations there would help.

## Alternatives Considered
- **Only wider limits** (50 km, 350 m, five stations): 2,312 ski areas, but 12 instead of 9 points off for the new ones.
- **A logistic curve** instead of the parabola, corrected as before: 8.4 / 9.9 / 10.3 points off in the three cases, and no measure of the error.
- **Kriging without the logit scale:** 8.7 / 10.3 / 10.7 points off.
- **Stations with four winters or more:** 29 more ski areas, not more accurate.
