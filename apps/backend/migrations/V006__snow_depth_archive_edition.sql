-- When and in which edition the archive of a network was imported (ADR-0055). That is not known of the imports so far, so every
-- archive is imported once more.

DROP TABLE snow_depth_archive;

-- No row: not yet.
CREATE TABLE snow_depth_archive (
    network TEXT NOT NULL PRIMARY KEY, -- id of the SnowDepthSource
    imported_from TEXT NOT NULL, -- first day, e.g. 2016-08-01
    imported_at INTEGER NOT NULL, -- when the last complete import began, seconds since 1970, UTC
    edition TEXT, -- as the archive names it, e.g. 20251231; NULL: it has none
    checked_at INTEGER NOT NULL -- when the edition was last compared, seconds since 1970, UTC
) STRICT, WITHOUT ROWID;
