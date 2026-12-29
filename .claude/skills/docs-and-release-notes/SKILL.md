---
name: docs-and-release-notes
description: >
    Compares all SlopeScape docs with the changes since the last release and
    brings them up to date, or writes the description of a new release. Use for
    "check the docs", "update all docs", "check the open questions", "release
    description", "release notes", "changelog". Not for the docs of a single
    pull request: that is the docs check in AGENTS.md.
---

# Docs Check and Release Notes

Two tasks on the same basis, the changes on `main` since the last release. Do
the one that was asked for. Before a release the docs check comes first.

The maintainer sets a tag for every release (`v1.4.0`), so the range starts at
the newest one. A shallow clone needs its history and tags first:

```sh
git fetch --tags origin   # with --unshallow if `git rev-parse --is-shallow-repository` says true
last=$(git describe --tags --abbrev=0 origin/main)
git log "$last"..origin/main
```

## A. Check all docs

1. **Read every commit in the range** with its description, not only the titles.
2. **For each change** search the docs for what it renames, replaces, removes or
   adds, as in "Docs Check Before Every Pull Request" of `AGENTS.md`, which also
   lists the places that are easily missed.
3. **Compare with the code** what can be compared by script: links and anchors,
   environment variables and defaults (`config.ts` and
   `specs/10-configuration.md`), requirement IDs, endpoints and DTO fields
   (`specs/04-api.md`), keys of `rendering-style.json`, names of classes and
   files, lists of adapters (`specs/02-architecture.md`).
4. **By reading:** status of the milestones in `00-vision.md` and
   `07-roadmap.md` (the same in both?), `open-questions.md` (resolved meanwhile?
   enter answer and date), glossary, issue forms, legal templates in
   `examples/legal/`.
5. **Correct** only what is wrong or missing. Take numbers from pull requests or
   measurements, never guess them. Accepted ADRs are not rewritten
   (`.github/instructions/specs.instructions.md`). If code and spec differ and
   it is not clear which one is right, say so in the report instead of quietly
   adapting the spec.
6. `npm run format:check`, then a pull request with docs only, whose description
   lists the changes by file.

Report what was out of date, what was checked by script only and what was not
read.

## B. Write the description of a release

1. **The version** is up to the maintainer, who sets it in `package.json` by
   hand right before the release: do not change it, and do not mention it as
   missing.
2. **Read every pull request in the range**, and check in the code what is true
   now: later ones often change or undo earlier ones. Describe the result, not
   the way there. A bug that only existed between two releases is not a fix.
3. **Read the last release**
   (`gh api repos/malteroba/slopescape/releases/latest --jq .body`) and keep its
   form:

    ```md
    # SlopeScape <version> – <two or three highlights>

    <One or two sentences for users.>

    ## New

    - **<What it is>:** <what one can do with it>

    ## Improved

    ## Fixed

    ## Upgrading from <last version>

    - **<Topic>:** <what operators have to do, and what happens if they do not>

    ## Docker

    `docker pull ghcr.io/malteroba/slopescape:<version>`

    **Full changelog:**
    https://github.com/malteroba/slopescape/compare/v<last>...v<version>
    ```

4. **Rules for the text:** English, for people who use the app, no class names
   or pull request numbers. Most important first. Leave out pure docs,
   refactoring, tests and dependencies, unless operators notice them.
5. **Upgrading** is the part that breaks servers if it is incomplete. Compare
   the range for: environment variables (new, removed, other defaults), keys of
   `rendering-style.json`, new hosts for restricted networks, caches and imports
   that run again, database, privacy template in `examples/legal/`, open tabs
   with an old format. `specs/09-deployment.md` should say the same.
6. **Deliver** it as `v<version>.md` (project files, folder `release-notes/`),
   not as a commit. Creating a tag or publishing a release is up to the
   maintainer. Mention apart from the text what should be tried before the
   release, and only what is really open.
