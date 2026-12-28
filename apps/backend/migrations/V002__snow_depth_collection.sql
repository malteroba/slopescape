-- When the server last read a network completely (ADR-0055). No row: never.

CREATE TABLE snow_depth_collection (
    network TEXT NOT NULL PRIMARY KEY, -- id of the SnowDepthSource
    collected_at INTEGER NOT NULL -- seconds since 1970, UTC
) STRICT, WITHOUT ROWID;
