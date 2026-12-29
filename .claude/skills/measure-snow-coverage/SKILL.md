---
name: measure-snow-coverage
description: >
    Measures for how many ski areas SlopeScape has a snow reliability (rating)
    and a current snow depth, by country and length of the runs, also before and
    after a change. Use for "Abdeckung messen", "wie viele Skigebiete haben ein
    Rating", gaps in the snow data, and for the effect of a new snow source or a
    changed calculation.
---

# Measure the Snow Coverage

Always the same groups, so that numbers of different days can be compared:

- **Ski areas:** all of `GET /api/v1/ski-areas/list` (downhill, with runs), in
  the country named first.
- **More than 10 km of runs** is the figure that counts; **all sizes** stands
  beside it. Gaps of small ski areas in places with little snow are fine
  (maintainer, 2026-12-29).
- **Rating** = `snowReliability` is there, **current depth** = `snowDepth` is
  there.
- Countries with fewer than five ski areas over 10 km are summed up as "Others".

The log line `Rated the snow reliability of … of … ski areas` counts slightly
differently (every area with a known height of its runs). Use it as a
cross-check, not in a comparison with the table.

## Steps

1. **Take a copy of a database** with past winters. Never work on the
   maintainer's `apps/backend/.data/slopescape.db`, and copy it only while its
   server is stopped. In a cloud session look for a database in the project
   files or an earlier thread before importing all archives again: that takes
   most of an hour and asks every network for all its files. Say which networks
   the copy has, as missing ones look like gaps.
2. **Start a server of its own** from `apps/backend`, on a free port (not 3000
   or 5173), without asking any network:

    ```sh
    PORT=3100 DATABASE_FILE=<copy> CACHE_DIR=<scratch>/cache \
      SNOW_DEPTH_COLLECTION_ENABLED=false SNOW_DEPTH_ARCHIVE_ENABLED=false npx tsx src/main.ts
    ```

    The first start loads the ski areas (about a minute). Keep `CACHE_DIR` for
    the next one: OpenSkiData may be loaded once a day at most.

3. **Wait for the log line** `Rated the snow reliability of …`, then save the
   list and evaluate it from the repository root:

    ```sh
    curl -s localhost:3100/api/v1/ski-areas/list -o <scratch>/before.json
    node .claude/skills/measure-snow-coverage/scripts/coverage.mjs <scratch>/before.json
    ```

4. **For a before/after comparison** change one thing only, on a second copy of
   the same database with the same `CACHE_DIR`:
    - _New archive:_ start with
      `SNOW_DEPTH_ARCHIVE_ENABLED=true SNOW_DEPTH_ARCHIVES=<id>`, so that only
      this one is imported. Wait for
      `Imported … past snow depths of … stations of <id>` and the `Rated …` line
      **after** it.
    - _New current values:_ start once with
      `SNOW_DEPTH_COLLECTION_ENABLED=true SNOW_DEPTH_SOURCES=<id>`, so that only
      this network is read into the copy, then again as in step 2, which shows
      the stored values of all networks.
    - _Changed calculation:_ the same database with the code of `main` and of
      the branch.

    ```sh
    node .claude/skills/measure-snow-coverage/scripts/coverage.mjs <scratch>/after.json <scratch>/before.json
    ```

    It also lists new ratings over 10 km and every lost one. A lost rating needs
    an explanation.

5. **Stop the servers you started**, by their process id.

## Pitfalls

- A current depth is shown for 54 hours only. With an older copy of the database
  that column says nothing: leave it out.
- Before the rating is done, the list has none at all. The script then stops
  with an error instead of reporting 0 %.
- Ratings also change across a border (Czech stations gave ratings in Poland and
  Slovakia). Look at all countries.
- Numbers from before kriging (ADR-0056, 2026-12-29) cannot be compared with
  later ones.

## Report

Lead with the share over 10 km, before and after, then the countries that
changed, the largest gaps and well-known ski areas among the new ones. Name the
date and the networks in the database, and what is estimated rather than
measured.
