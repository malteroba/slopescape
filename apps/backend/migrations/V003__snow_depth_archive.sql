-- How far back the archive of a network has been imported completely (ADR-0055). No row: not yet.

CREATE TABLE snow_depth_archive (
    network TEXT NOT NULL PRIMARY KEY, -- id of the SnowDepthSource
    imported_from TEXT NOT NULL -- first day, e.g. 2016-08-01
) STRICT, WITHOUT ROWID;
