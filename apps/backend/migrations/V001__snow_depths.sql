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
