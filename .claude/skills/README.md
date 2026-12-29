# Project Skills

Procedures for AI coding agents, one folder each with a `SKILL.md`. Claude Code
finds them by itself, other agents can read them like any other document.
`AGENTS.md` applies in all of them and wins where they differ.

| Skill                                                                                                                       | For                                                                               |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`add-snow-source`](add-snow-source/SKILL.md)                                                                               | Connecting a measuring network or an archive of snow depths                       |
| [`measure-snow-coverage`](measure-snow-coverage/SKILL.md)                                                                   | Share of the ski areas with a snow reliability, by country and length of the runs |
| [`show-ui-drafts`](show-ui-drafts/SKILL.md)                                                                                 | Showing variants of a design before building one                                  |
| [`docs-and-release-notes`](docs-and-release-notes/SKILL.md)                                                                 | Checking all docs against the code, writing the description of a release          |
| [`ponytail`](ponytail/SKILL.md), [`ponytail-review`](ponytail-review/SKILL.md), [`ponytail-audit`](ponytail-audit/SKILL.md) | Smallest change that works; review of a change; review of the whole repository    |

## Third-Party Skills

The `ponytail` skills are by Dietrich Gebert, MIT licence (`LICENSE` in each
folder), copied from
[DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) at commit
`c01848810e995f356b91dfcf5d1d24fa8c5dda67` (2026-12-14).

- Changed: only the `description` of `ponytail`, which made it apply to every
  coding task; here it applies when asked for.
- Left out: the plugin with its hooks and scripts, and the skills
  `ponytail-task-to-pr` (pushes and posts on GitHub by itself), `ponytail-debt`,
  `ponytail-gain` and `ponytail-help`.
- To update: read the new version completely, copy the files, restore the
  description above and change the commit here.
