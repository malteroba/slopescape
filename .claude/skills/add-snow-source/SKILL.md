---
name: add-snow-source
description: >
    Connects a new source of snow depths to SlopeScape: a measuring network with
    current values, an archive of past winters, or both. Covers terms of use,
    data quality, adapter, tests, coverage before and after, docs and pull
    request. Use for "neue Schneedaten-Quelle", "Wetterdienst X anbinden",
    "Archiv importieren", and to judge whether such a source is worth it.
---

# Add a Source of Snow Depths

One pull request for each source. Read ADR-0055 (database, collection,
archives), ADR-0056 (which stations count) and "Measured snow depth" in
`specs/05-data-sources.md` first; sources that were looked at and not used are
listed there with the reason.

## 1. Terms of use, before any code

- Read the terms **at the operator**, not in a search result, for exactly this
  dataset: licence, attribution, commercial use, request limits, account or key.
  Note link and date. A collection may hold data of others with terms of their
  own (GHCN-Daily outside the USA, MeteoHub, avalanche.report): check each
  operator.
- Terms missing, unclear or in need of consent: do not connect it. Tell the
  maintainer and record it under "Not used".
- An account, key or client ID needs the maintainer's yes. It is then an
  optional setting: without it the network is left out, the log says so and
  everything else works (`MET_NORWAY_CLIENT_ID`). Never ask for the value in the
  chat.
- A host blocked in a cloud session: name it and ask for access, do not fall
  back on second-hand information.

## 2. Is it worth it?

Look at real answers of the interface before building:

- **Stations:** how many near ski areas, at which heights? Places and elevations
  plausible? (MeteoHub had some 700 m off; compare with the Copernicus DEM.)
- **Past winters:** a rating needs stations with at least six complete winters
  (December to March, 26 measured days a month) of the last ten. How many have
  them? Where does the archive end?
- **Values:** unit, time of the measurement and time zone, codes for "no snow"
  and "no value" (often different ones), quality flags, artificial snow, false
  zeros, single peaks.
- **Overlap:** stations that another network already has are left out in one of
  them.

Estimate the ski areas gained, over 10 km of runs above all, and say so before a
large import or a source that brings only a few.

## 3. Build

Copy the pattern of a similar network in
`apps/backend/src/adapters/out/snow-depth/`:

| Like                                             | Example                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| Current values and archive, one file per station | `smhi-*`, `chmi-*`                                                   |
| Current values and archive, API with an ID       | `met-norway-*`                                                       |
| Archive only                                     | `lombardy-snow-depth-archive.ts`, `ghcn-daily-snow-depth-archive.ts` |
| Current values only, elevations to be corrected  | `meteohub-snow-depth-source.ts`                                      |

- Ports: `SnowDepthSource` (`readLatest`) and `SnowDepthArchive` (`read`, in
  parts). What both share goes to `<network>-stations.ts`.
- A station has the **same id, name and place** in both. An archive without
  current values has an id of its own.
- `readEdition` if the archive names its edition; `hasOnlyEditions` if nothing
  is added between two; `isSparse` if its stations are far apart (then read up
  to 80 km around the ski areas).
- No value is no measurement, never 0. Doubtful values by the operator's flag
  are left out.
- One request at a time to each network: one `networkOptions()` shared by source
  and archive in `weather-composition.ts`.
- Register the ids in `config/config.ts` (`SNOW_DEPTH_SOURCE_IDS`,
  `SNOW_DEPTH_ARCHIVE_IDS`) and in `weather-composition.ts`.
- Load only what is needed (end of a file with `Range`, one element instead of
  all), and skip stations closed before the ten winters.
- No migration for a new network. A new runtime dependency needs the
  maintainer's approval.
- **Tests** in `apps/backend/test/adapters/out/snow-depth/` with small made-up
  answers in the real format, never over the network: units, the codes for no
  snow and no value, quality flags, time zone, closed stations, same id in
  source and archive.

Push early and open the pull request as a draft.

## 4. Try it with real data

- Import into a copy of a database and compare the coverage: skill
  `measure-snow-coverage`.
- Note: stations, stations with at least six complete winters, values, requests,
  duration, growth of the database, duration of the rating.
- Compare some stations with the website of the operator or with neighbours. No
  rating may get lost without an explanation.
- Without the real run (e.g. no client ID yet) the pull request stays a draft.

## 5. Docs, in the same pull request

- `specs/05-data-sources.md`: row in the table of sources and/or archives
  (address, how it is read, unit, codes, licence with link and date), edition if
  it has one, "Not used" for what was left out
- `specs/10-configuration.md`: ids in `SNOW_DEPTH_SOURCES` and
  `SNOW_DEPTH_ARCHIVES`, networks read once a day, new variables (then
  `.env.example` too)
- `specs/09-deployment.md`: hosts for servers with restricted network access,
  duration of the import, growth of the database
- `specs/02-architecture.md`: list of the adapters
- `specs/07-roadmap.md`: M14, with the measured numbers
- `specs/adr/0055-snow-depths-in-sqlite.md`: only where the lists or rules there
  change
- `README.md` ("Data and Attribution") and the About dialog in
  `apps/frontend/index.html`: **attribution**, as the operator wants it

Then the docs check of `AGENTS.md`.

## 6. Pull request and report

Title: `Add the snow depths of <operator>` or
`Import the past snow depths of <operator>`. The description names:

- **Effect:** ski areas with a rating or a current depth before and after, by
  country, over 10 km and all, with some well-known names
- **Licence** with link, **quality** with the number of usable stations, **last
  winter** in the archive
- **Performance:** import once in the background, requests a day, growth of the
  database; whether loading a ski area changes
- What operators have to do, updated docs

Several of these pull requests touch the same lists: branch each from `main`,
not from each other, and merge `main` into the next one after each merge.
