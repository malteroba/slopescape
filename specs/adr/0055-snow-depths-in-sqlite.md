# ADR-0055: Snow Depths in One SQLite Database

- **Status:** accepted
- **Date:** 2026-12-28

## Context
The snow reliability ([ADR-0054](0054-snow-reliability-at-the-height-of-the-runs.md)) and the chart of the season need snow
depths of many winters by day. So far the server kept only the latest values, in memory
([ADR-0043](0043-weather-from-several-sources.md)). Most networks have archives, but no archive was found for the avalanche
warning services: what is not stored there is lost. The files of the `BlobCache` suit neither queries over stations and days
nor values that are added one by one.

## Decision
- **One SQLite database** in one file (`DATABASE_FILE`), read and written with `node:sqlite`, which needs no dependency.
  Values collected by the server and values imported from archives lie in the same tables. How they are brought together is
  a matter of the import, not of the application.
- **Tables:** `station` (`network` = id of the `SnowDepthSource`, `code` = the operator's id, unique together; name, place,
  elevation, operator) and `snow_depth` (station, `day`, `depth_cm`, `measured_at`), one row per station and day.
  - No row means not measured, 0 means no snow.
  - `day` is the day at the station by the position of the sun (`measuringDay`), `measured_at` seconds since 1970 (UTC).
  - Of several values of a day the latest stays, so the newest row is also the current snow depth.
  - Depths outside 0–1000 cm and times in the future are not stored. A doubtful 0 is: only the stations nearby can tell.
- **Writing:** `RecordingSnowDepthSource` wraps every network and stores what it reads. If that fails, it is logged and the
  visitor still gets the values.
- **Reading:** if a network fails or is too slow for a visitor, its latest stored values stand in, with the time of the
  measurement as always and at most 54 hours old like any value shown. As long as the networks answer, the caches in memory
  decide how old a value may be (ADR-0043). The database does not replace them, since it does not know when a network was
  last asked, nor whether all stations of a place are stored.
- **Collecting:** once a day, at 11:00 UTC, the server reads every station within 30 km of a downhill ski area, each once.
  By then the observers in Europe have reported, and DWD and Météo-France have published the day before. Networks that fail
  are asked again up to three times, an hour apart. Nothing is read at the start, so restarts cost the networks nothing.
- **Load on the networks:** each gets one request at a time, over visitors and collection. No terms were found that allow
  more explicitly (DWD: FAQ and legal notice of the open data server, read 2026-12-28). A run ends for a network that answers
  403 or 429, or fails five times in a row (a missing file does not count), so that the server does not end up on a block list.
- **Migrations** are plain SQL files in `apps/backend/migrations/`, named as for Flyway (`V001__snow_depths.sql`). At the start
  the server runs those the file does not have yet, all or none; `PRAGMA user_version` holds the number of the last one. A
  database of a newer version is refused. A released migration is never changed, a further one is added.
- **Rollback journal** instead of a write-ahead log: the file can be copied to another computer and back on its own.

## Consequences
- + SQL answers questions over years and stations, and archives can be merged with plain SQL by `network` and `code`.
- + Repeated values write nothing.
- − The file is no cache: deleting it loses values that nobody else keeps. Backups are up to the operator, outside the app.
- − About 1,400 requests a day within three minutes, most of them to DWD, which has a file for each station (measured 2026-12-28).
- − Calls of `node:sqlite` block the server while they run, a few milliseconds for a whole network.
- − Networks number a station differently in their archives than in their current values in places (GeoSphere Austria,
  Météo-France); the import has to translate.
- − While the archive is imported on a copy of the file, the server's own values of that time are lost when it is copied back.

- − A day on which the server does not run at 11:00 UTC is missing, except for stations somebody looked at.

## Alternatives Considered
- **Storing only what visitors look at:** gaps on most days for most stations.
- **JSON files in the repository:** good to review, but daily values of thousands of stations are too many, and the server
  adds some every day.
- **Two databases, for the archive and for collected values:** the archive could be replaced at any time, but every query
  would have to know both.
- **Postgrator for the migrations:** the closest to Flyway for Node, with a table of the migrations run and checksums of their
  files. Not needed so far for one database with one writer; the SQL files could be taken over.
- **better-sqlite3:** a native dependency for what Node brings along.
- **PostgreSQL:** a second service to run for one writer and little data.
