# ADR-0043: Weather From One Forecast and Several Measuring Networks

- **Status:** accepted
- **Date:** 2026-12-24; snow depths collected regularly instead of on request since 2026-12-28 ([ADR-0055](0055-snow-depths-in-sqlite.md))

## Context
Skiers want to know the snow depth, the expected new snow and the clouds of a ski area. The vision listed weather as a
non-goal; the maintainer lifted that. There is no free source worldwide for the depths that ski areas report themselves.
Weather models give a snow depth everywhere, but for the same places they differed by a factor of up to six
(Zermatt, 2026-12-24: 2.76 m and 0.46 m). National networks measure it, each with its own API and licence.

## Decision
- **Forecast** from Open-Meteo (port `WeatherForecastSource`), one request for the highest and the lowest point.
- **Snow depth** only as measured, never from a model. Every network is a `SnowDepthSource` with a coverage box; all
  that cover the surroundings are asked and their stations compete. `domain/snow-depth.ts` chooses by distance,
  elevation, age and plausibility. No table assigns stations or networks to ski areas.
- **Height before distance** (since 2026-12-28): without a station on the mountain one up to 30 km away at the height of the runs (± 250 m)
  stands for the ski area, before one nearby in the valley. Compared were the depths of 6,400 pairs of stations in the Alps in the
  winters since 2019/20; the median difference, relative to their mean:

  | Distance | Up to 150 m of height apart | 300–450 m | 450–600 m | 600–750 m |
  |---|---|---|---|---|
  | under 5 km | 22 % | 44 % | 64 % | 84 % |
  | 5–10 km | 38 % | 66 % | 60 % | 79 % |
  | 15–20 km | 40 % | 54 % | 74 % | 89 % |
  | 25–30 km | 38 % | 56 % | 77 % | 92 % |

  A station on the mountain itself still comes first up to 500 m above the runs: it is the one skiers know.
- Used are SLF, MeteoSwiss, GeoSphere Austria, the Austrian and South Tyrolean avalanche warning services with an open
  licence, Meteotrentino, DWD, Météo-France and SNOTEL. `SNOW_DEPTH_SOURCES` switches them. A further network is a further
  adapter.
- Values are named with station, elevation, distance, time and source, since they are not measured on the slopes.
- The backend asks for the forecast when somebody looks, and keeps it in memory for 2 h. The snow depths are collected
  regularly and shown from the database ([ADR-0055](0055-snow-depths-in-sqlite.md)). The two have endpoints of their own, so one can fail or be slow
  without the other.
- **Load on the sources** (NFR-RESIL-002): the requests to the networks do not depend on the visitors. Only the forecast depends on the
  ski area; a budget below the limits of Open-Meteo covers it. Nothing queues as for Overpass: somebody is waiting for the card.
- If nothing is found and a network could not be read lately, the answer is an error, not "no station".

## Consequences
- + Nobody but our server talks to the sources; they do not see the visitors' IP addresses.
- + Ski areas get stations automatically, also new ones.
- − No snow depth where no network with cleared terms is connected (e.g. stations of Vorarlberg and Bavaria, Japan).
- − DWD and Météo-France publish the values of a day on the next one.
- + Another 500 of the listed ski areas have a snow depth for their mountain, 1,299 instead of 788 (2026-12-28).
- − The chosen station can lie on another side of the mountain or in the next valley. Single ski areas cannot be overridden yet.
- − Open-Meteo is free for non-commercial use only, below 10,000 calls a day per IP address (each elevation counts, since FR-TEX-008 as 1.5 calls). With
  advertising or subscriptions an instance needs their paid plan.
- − Memory and budget start from zero after a restart; several instances behind one IP address share no budget.

## Alternatives Considered
- **Snow depth of a weather model:** everywhere, but misleading (see above).
- **ECMWF open data directly:** also for commercial use, but gigabytes of GRIB files to process.
- **OnTheSnow or similar reports:** depths on the slopes, but proprietary and paid (NFR-DATA-001).
- **NOAA GHCN-Daily for the USA:** the files per station lagged by up to two weeks; the daily ones need a Parquet reader.
- **Fetching all stations periodically:** rejected at first as much traffic for ski areas that nobody opens. Done since ADR-0055,
  for the statistics and the list of ski areas.
