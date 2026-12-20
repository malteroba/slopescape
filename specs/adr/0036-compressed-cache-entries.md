# ADR-0036: Compress Cache Entries with Zstandard

- **Status:** accepted
- **Date:** 2026-12-20

## Context
The file cache stored every entry as it came. Most of it is JSON, above all the OSM tiles of the extract import
([ADR-0020](0020-osm-tile-cache-from-extracts.md)): about 5 GB for the ski areas of the Alps, more than twice the size of
the extract itself (2.3 GB). Importing a good part of the ski areas worldwide would take well over 10 GB, on the
developer machine, for the copy to the server and on the server.

Measured on 440 OSM tiles (40 per layer, 113.8 MB):

| Format | Size | Write | Read |
|--------|------|-------|------|
| gzip, level 6 | 25.8 MB | 2.5 s | 0.29 s |
| gzip, level 9 | 25.4 MB | 13.9 s | 0.24 s |
| Brotli, level 5 | 23.2 MB | 2.7 s | 0.24 s |
| **Zstandard, level 3** | **25.7 MB** | **0.5 s** | **0.15 s** |

Parsing the JSON afterwards takes 0.87 s, so reading gets only slightly slower.

## Decision
- `FileSystemBlobCache` compresses entries with Zstandard (built into Node, default level 3). The `BlobCache` port and its
  users do not change: `put` takes and `get` returns the uncompressed data.
- Compressed are the entries whose format is not compressed itself, told by the key: `.json` (OSM tiles, map layers,
  ski-area catalog, lifts and runs, texture sources) and `.f32` (terrain grids). All others stay as they are: DEM tiles
  and blocks (compressed GeoTIFF, read in parts), map tiles and textures (PNG, JPEG, WebP), OpenSkiData files (gzip).
- A compressed entry is the file `<key>.zst`; `<key>.meta.json` keeps its name and stays uncompressed
  ([ADR-0018](0018-cache-age-checked-on-read.md)). The file can be read with `zstdcat`.
- Uncompressed entries of earlier versions are not read any more and there is no conversion: the only existing cache was
  converted once by hand, and it replaces the one on the server.

## Consequences
- + OSM tiles take less than a quarter of the space, also when copied to the server.
- Terrain grids gain little, as Float32 elevations compress poorly (about 14 % with gzip,
  [ADR-0004](0004-server-side-terrain-processing.md)).
- − Compressed entries are read into memory as a whole. Their users did that before already.
- − Earlier versions do not see compressed entries: deploy the new version together with the converted cache, and expect
  a cold cache after going back to an older version.
- − Files are no longer readable with a plain text editor.

## Alternatives Considered
- **gzip:** same size, but five times slower to write and twice as slow to read.
- **Extracts (`.osm.pbf`) on the server, cut per ski area on first request:** needs no import, but more space than the
  whole compressed cache (about 30 GB for the worldwide packages), osmium in the image, and 40–50 s and 3 GB of memory
  to cut one ski area out of the Alps extract (measured on the developer machine).
- **Compression by the file system (Btrfs, ZFS):** depends on the server and does not make the copy smaller.
- **Compress every entry:** no gain for formats that are compressed already, and DEM tiles could no longer be read in
  parts.
- **A database or one archive per layer:** fewer files, but a larger change to a cache that works.
