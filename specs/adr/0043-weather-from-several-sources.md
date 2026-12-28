# ADR-0043: Weather From One Forecast and Several Measuring Networks

- **Status:** accepted
- **Date:** 2026-12-24; values of the networks also stored, and read once a day, since 2026-12-28 ([ADR-0055](0055-snow-depths-in-sqlite.md))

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
- Used are SLF, MeteoSwiss, GeoSphere Austria, the Austrian and South Tyrolean avalanche warning services with an open
  licence, Meteotrentino, DWD, Météo-France and SNOTEL. `SNOW_DEPTH_SOURCES` switches them. A further network is a further
  adapter.
- Values are named with station, elevation, distance, time and source, since they are not measured on the slopes.
- The backend asks when somebody looks, and keeps answers in memory (forecast 2 h, networks 15 min to 3 h). The two have
  endpoints of their own, so one can fail or be slow without the other. A network slower than 6 s counts as failed.
- **Load on the sources** (NFR-RESIL-002): networks that allow it are read as a whole and kept, so their requests do not
  grow with the visitors. The others are read per station and kept. Only the forecast depends on the ski area; a budget
  below the limits of Open-Meteo covers it. Nothing queues as for Overpass: somebody is waiting for the card.
- If a network fails, its values in the database stand in (ADR-0055). If that gives no station either, the answer is an error, not "no station".

## Consequences
- + Nobody but our server talks to the sources; they do not see the visitors' IP addresses.
- + Ski areas get stations automatically, also new ones.
- − No snow depth where no network with cleared terms is connected (e.g. stations of Vorarlberg and Bavaria, Japan).
- − DWD and Météo-France publish the values of a day on the next one.
- − The nearest station can lie on another side of the mountain. Single ski areas cannot be overridden yet.
- − Open-Meteo is free for non-commercial use only, below 10,000 calls a day per IP address (each elevation counts). With
  advertising or subscriptions an instance needs their paid plan.
- − Memory and budget start from zero after a restart; several instances behind one IP address share no budget.

## Alternatives Considered
- **Snow depth of a weather model:** everywhere, but misleading (see above).
- **ECMWF open data directly:** also for commercial use, but gigabytes of GRIB files to process.
- **OnTheSnow or similar reports:** depths on the slopes, but proprietary and paid (NFR-DATA-001).
- **NOAA GHCN-Daily for the USA:** the files per station lagged by up to two weeks; the daily ones need a Parquet reader.
- **Fetching all stations periodically:** much traffic for ski areas that nobody opens. Since ADR-0055 done once a day all the
  same, for the statistics.
