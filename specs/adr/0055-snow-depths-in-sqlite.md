# ADR-0055: Snow Depths in One SQLite Database

- **Status:** accepted
- **Date:** 2026-12-28

## Context
The snow reliability ([ADR-0054](0054-snow-reliability-at-the-height-of-the-runs.md)) and the chart of the season need snow
depths of many winters by day. So far the server kept only the latest values, in memory
([ADR-0043](0043-weather-from-several-sources.md)). Most networks have archives, but some avalanche warning services publish
the last twelve months only: what is not stored there is lost. The files of the `BlobCache` suit neither queries over stations and days
nor values that are added one by one.

## Decision
- **One SQLite database** in one file (`DATABASE_FILE`), read and written with `node:sqlite`, which needs no dependency.
  Values collected by the server and values imported from archives lie in the same tables.
- **Tables:** `station` (`network` = id of the `SnowDepthSource`, `code` = the operator's id, unique together; name, place,
  elevation, operator) and `snow_depth` (station, `day`, `depth_cm`, `measured_at`), one row per station and day.
  - No row means not measured, 0 means no snow.
  - `day` is the day at the station by the position of the sun (`measuringDay`), `measured_at` seconds since 1970 (UTC).
  - Of several values of a day the latest stays, so the newest row is also the current snow depth.
  - Depths outside 0–1000 cm and times in the future are not stored. A doubtful 0 is: only the stations nearby can tell.
- **Reading:** what the app shows is the newest stored value of a station, with the time of its measurement and at most
  54 hours old. No visitor causes a request to a network. If nothing is found and a network of the place could not be read
  for 54 hours, the answer is an error, not "no station".
- **Collecting:** the server reads every station within 30 km of a downhill ski area, and those that can be shown for the
  other ski areas. Networks with new values every hour are read every three hours, those that publish once a day (DWD,
  Météo-France, SMHI, ČHMÚ, MET Norway) at 11:00 UTC. By then the observers in Europe have reported, and the others have published the day before.
  - `snow_depth_collection` holds when each network was last read completely. At the start and at every full hour those are
    read that have not been since their last time. So a start makes up for what was missed, and restarts cost the networks nothing.
  - A network that fails is asked again up to three times, an hour apart, then at its next time.
- **Past winters:** the server imports the archives itself in the background, one after the other, after it has read the
  current values (`SnowDepthArchive`, one per network). It takes the ten complete winters that count for the rating (ADR-0054) and
  the current one, for the stations it collects. An archive gives a station the same id, name and place as the `SnowDepthSource`.
  - Of a **sparse network** (`isSparse`: SNOTEL, GHCN-Daily, SMHI and MET Norway) the archive is read up to 80 km around the ski areas instead of 30 km, as far as stations
    count for the estimate ([ADR-0056](0056-snow-reliability-by-kriging.md); maintainer, 2026-12-29). In the Alps 30 km give enough stations, in the west
    of the USA often not. Current values are still read up to 30 km only, as none farther away is shown.
  - **MET Norway** needs a client ID of the operator (maintainer, 2026-12-29). It is optional: without it the network is left out, and
    setting it later brings the past winters too, as its archive counts as not imported yet.
  - **GHCN-Daily** (NOAA, USA) has the values of 15,600 stations around the ski areas, but only one in seven has measured for six
    winters. The others are not stored: they would almost double the values of this network and slow down the rating for nothing. The files are
    in the Parquet format, read with `hyparquet`: only the snow depths are loaded, as CSV all elements
    would have to be, about 2 GB.
  - `snow_depth_archive` holds how far back, when and in which edition a network has last been imported completely. An import that
    was interrupted starts again at the next start, one that failed a day later. Repeating it does no harm: what the server measured
    later that day stays.
  - An archive is **read again** once a winter has ended (in August), since many stations are only in the archive and get no values
    otherwise. eHYD is not, as nothing is added there between two yearbooks.
  - Every 30 days the server also asks the archives that show it for their **edition** (`readEdition`, one or two requests) and reads
    those with a new one again: eHYD (last year and date of the files), DWD (last day of the checked values), Météo-France (years in
    the names of the files) and MeteoSwiss (date of the files of past years). The files of the others grow every day or tell nothing.
  - Always all winters are read again, not only those that are missing: that closes older gaps too (stations that could not be read,
    ski areas added since) and takes over corrections.
  - The values are written in small batches, so that visitors are served in between.
- **Load on the networks:** each gets one request at a time. No terms were found that allow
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
- + All snow depths are at hand at once, also to show and filter them in the list of ski areas.
- − Values are up to three hours older than those of the network. The database has to be filled before anything is shown,
  which takes up to five minutes after the first start.
- − About 2,200 requests a day, 1,300 of them to DWD at 11:00 UTC, which has a file for each station.
- − Calls of `node:sqlite` block the server while they run, a few milliseconds for a whole network.
- − Networks number a station differently in their archives than in their current values in places (GeoSphere Austria,
  Météo-France); the import has to translate. GeoSphere Austria: by place, at most 300 m and 20 m of height apart. Stations
  only in the archive are stored as `klima-<id>`. Météo-France: by the number of the archive, which the files of the current values
  hold too; stations only in the archive are stored under its eight digits. MeteoSwiss has observers and automatic
  stations with the same code: the observers, which are only in the archive so far, are stored as `nime-<code>`.
- − Observers and sensors of one station can differ by more than a metre: on the glacier in the Pitztal 230 cm and 120 cm. Since the
  winter 2026/27, the first one collected, the archive of GeoSphere Austria therefore takes only the sensors, as the current values do.
- + A network without current values can be an archive only, with an id of its own (eHYD, whose values end in summer 2023): its
  stations count for the rating, but are never shown as the current snow depth.
- + A new yearbook of eHYD reaches the database within 30 days. Without it the stations would have fewer than six of the last ten
  winters from August 2028 on and no longer count for the rating.
- − Values that an archive takes back stay in the database.
- − A season that Meteotrentino cannot read out is missing for that station, until an import after it has been repaired.
- − Of the avalanche warning services only those of Tyrol and South Tyrol have files with many winters. In Salzburg (Obertauern),
  Styria, Carinthia and at the hydrographic service of Tyrol a station gets the current winter, but counts for the rating only
  after six complete winters in the database.
- + A new server builds its database by itself, and a network whose archive is added later follows with the next version.
- − Every instance reads the archives once a year and with each new edition, a computer of a developer too. Collection and archives can be switched off
  separately (`SNOW_DEPTH_COLLECTION_ENABLED`, `SNOW_DEPTH_ARCHIVE_ENABLED`), and each archive on its own (`SNOW_DEPTH_ARCHIVES`).
- − Days on which the server does not run are missing until the archive of the network is read again after the winter.

## Alternatives Considered
- **Asking the networks for visitors, with the database for failures:** newer values by up to three hours, but visitors wait
  for the networks, and the list of ski areas cannot show snow depths.
- **Looking for missing days in the database** to import only those: a day that was not measured looks the same as one that is not
  published yet, so closed stations would be asked for again and again.
- **Importing only the winters since the last import:** saves little, as DWD, Météo-France and the SLF have whole files only, and
  eHYD and MeteoSwiss still need requests for each station.
- **Storing only what visitors look at:** gaps on most days for most stations.
- **Import by a script on another computer**, on a copy of the server's file: nothing to do for the server, but the file has to
  be copied there and back while it is stopped, and values collected meanwhile are lost.
- **JSON files in the repository:** good to review, but daily values of thousands of stations are too many, and the server
  adds some every day.
- **Two databases, for the archive and for collected values:** the archive could be replaced at any time, but every query
  would have to know both.
- **Postgrator for the migrations:** the closest to Flyway for Node, with a table of the migrations run and checksums of their
  files. Not needed so far for one database with one writer; the SQL files could be taken over.
- **better-sqlite3:** a native dependency for what Node brings along.
- **PostgreSQL:** a second service to run for one writer and little data.
