-- Measured snow depths (ADR-0055). No row: not measured; 0: no snow.

CREATE TABLE station (
    id INTEGER PRIMARY KEY,
    network TEXT NOT NULL, -- id of the SnowDepthSource
    code TEXT NOT NULL, -- the operator's id of the station
    name TEXT NOT NULL,
    lon REAL NOT NULL,
    lat REAL NOT NULL,
    elevation_m REAL NOT NULL,
    provider_name TEXT NOT NULL,
    provider_url TEXT NOT NULL,
    UNIQUE (network, code)
) STRICT;

CREATE TABLE snow_depth (
    station_id INTEGER NOT NULL REFERENCES station (id),
    day TEXT NOT NULL, -- at the station, e.g. 2026-12-28
    depth_cm INTEGER NOT NULL,
    measured_at INTEGER NOT NULL, -- seconds since 1970, UTC
    PRIMARY KEY (station_id, day)
) STRICT, WITHOUT ROWID;

-- When the server last read a network completely. No row: never.
CREATE TABLE snow_depth_collection (
    network TEXT NOT NULL PRIMARY KEY, -- id of the SnowDepthSource
    collected_at INTEGER NOT NULL -- seconds since 1970, UTC
) STRICT, WITHOUT ROWID;

-- What the server last imported completely from the archive of a network. No row: nothing yet.
CREATE TABLE snow_depth_archive (
    network TEXT NOT NULL PRIMARY KEY, -- id of the SnowDepthArchive
    imported_from TEXT NOT NULL, -- first day, e.g. 2016-08-01
    imported_at INTEGER NOT NULL, -- when the import began, seconds since 1970, UTC
    edition TEXT, -- as the archive names it, e.g. 20251231; NULL: it has none
    checked_at INTEGER NOT NULL -- when the edition was last compared, seconds since 1970, UTC
) STRICT, WITHOUT ROWID;
