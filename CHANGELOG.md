# Changelog

## Unreleased

- **`canon view`** (#223): `canon view <id>|--all [--port <n>]` serves the `canon build` page on this machine and reloads it in the browser when the hub changes (hot reload).
  - It needs no build step and no dependency.
  - Each request renders the page again from disk. A 400 ms poll of the hub folder sends `reload` to open pages over server-sent events.
  - A `live` / `disconnected` chip shows whether the page is still connected.
  - Local only: it listens only on 127.0.0.1, with no option to listen elsewhere, and refuses a foreign Host header. It is read-only.
  - A port in use is one stderr line and exit 1; usage errors exit 2.
  - Exports: `withLiveReload` and `LIVE_EVENTS_PATH` in the core; `startView` and `hubSignature` in `src/view-node.ts`.
- **`canon build`** (#223): `canon build <id>|--all [--out <file.html>]` writes the hub as one static HTML file that opens offline, with no script, external link, font or image (inline CSS, light and dark).
  - For each product it shows the pitch, stage and completeness; the features (status, last update, what each does); the decision records; and the hub changelog.
  - It works without Crafthall or a server, and it never changes the hub.
  - Core exports: `staticHub`, `renderStaticHub`, `changelogLines`.
  - A live `canon view` with hot reload is not built yet.
- **`canon propose`** (#219): this command updates the docs from a change.
  - It reads the changed files (`git diff --name-only <base>` plus untracked files, or `--files`).
  - For each product whose code changed without its docs (the change-coupled rule), it proposes the delta: the feature page (`updated:` and a `## Changelog` line), the catalog row's status when it differs from the page, and the hub README Changelog line `- YYYY-MM-DD – <summary> – <ref>`.
  - The feature is the page that names a changed path, or whose slug appears in one. When none matches, the command asks for `--feature`; it never guesses.
  - Without `--write` it prints a diff that `git apply` accepts. With `--write` it applies the diff and re-runs the change-coupled check.
  - Exit codes: 0 when there is nothing to do or the proposal is complete; 1 when a product needs `--feature` or the check still fails; 2 on a usage error.
  - Core exports: `proposeDocUpdate`, `addChangelogLine`, `unifiedDiff`, `formatProposal`, `filesAfter`.
- **Coding agents beyond Claude Code** (#222): `canon init --agents codex,cursor,copilot,opencode` (or `all`; default `claude`, unchanged) writes the agent rules for each tool. It does three things:
  - It adds the rules block to `AGENTS.md`, which Codex, Cursor, GitHub Copilot's coding agent and OpenCode read.
  - It adds a portable skill, `.agents/skills/canon-upkeep/SKILL.md`, with the steps to update the hub after a change.
  - For Cursor, it also adds `.cursor/rules/canon.mdc` (`alwaysApply: true`), which points to the same rules.

  Every file names the same hub folder, pages and check command as the Claude Code block, and a differential test keeps them equal. Nothing already there is overwritten. Core exports: `AGENT_TOOLS`, `parseAgentTools`, `planAgentFiles`, `portableSkill`, `cursorRule`.
- **`canon evidence`** (#251): `canon evidence <id> --results <junit.xml> [--results-revision <sha>] [--revision <sha>] [--json]` reads the JUnit XML of an existing test run. For each `current` use case it shows `passed`, `failed`, `skipped`, `partial` (some skipped), `missing`, `stale` (passed at another commit) or `unknown-revision`, with the matching tests and the commit.
  - A test belongs to a use case when the use case id is a whole word of its identifier.
  - Only a run that passes at the revision under review counts as verified. That revision is `--revision`, else HEAD.
  - Exit codes: 0 when every current use case is verified, 1 when one is not, 2 on a usage error.
  - It is read-only. `canon check` and free-text `Verified by` lines are unchanged.
  - Core exports: `readJUnit`, `useCaseEvidence`, `formatEvidence`, `sameRevision`.
  - Worked example: `tests/fixtures/evidence/`.
- **Nx tags from `project.json`** (#8): `canon check` reads a project's tags from `project.json` `"tags"` as well as `package.json` `"nx": { "tags" }` (the union, as Nx does), so a `product:<id>` tag kept in `project.json` is no longer reported missing. An `app` problem names every file that could hold the tag, `tagged-without-hub` names the file that has it, and a `project.json` that is not valid JSON is a `package-json` problem. `canon new --app` finds projects with only a `project.json` and writes the tags there when the project has one and its `package.json` has no `"nx"` block. `taggedProjects` entries gain `file`; new exports `projectTagSources`, `PROJECT_TAG_FILES`.
- **CLI operation feedback:** `canon` with no command or an unknown one says `canon – missing command` / `canon – unknown command "…"` (was `hub – …`); `canon --version` (also `-v`, `version`) prints the package version; an exception outside a command's own guard is one stderr line `canon – internal error: …` with exit 3, never a stack trace (new export `runCli`).
- **Product name: Crafthall, not Crafthall HQ** (Crafthall ADR-0015): `canon init`, the plugin and the `project-init` skill call the product plain Crafthall. The hub README Status row is now `Crafthall agents check` (was `Crafthall HQ team check`; an old row is replaced, not duplicated), and the skip message reads `Crafthall is not installed (…)`. How Crafthall is found is unchanged (`crafthall-hq` still counts).
- **Use cases** (`business-product/use-cases.md`, optional page, template in `template/`): one `## <ID> · <title>` section per use case (Status `current | planned | deferred | retired`, Actor, Goal, Acceptance, Source, Features, Verified by). Feature pages name theirs in the front matter, `use-cases: [UC-XX-01]` (`[]` for a supporting capability). With the page present, `canon check` reports the new rule `use-case`: a feature and the list disagree, a `building`/`built`/`partial` feature names no use case, a `current` use case has no feature or no Verified by line, an id is defined twice or a retired one is still named. Hubs without the page see no change. The `--json` rule enum gains `use-case` (additive, `schemaVersion` stays 1). Core exports `readUseCases`, `featureUseCases`, `useCaseProblems`, `USE_CASE_STATUSES`.
- **`canon init` finds and isolates Crafthall HQ under its new names:** the Claude Code plugin `crafthall` (entry `scripts/crafthall.mjs`) and `crafthall` on PATH are found, with `crafthall-hq` kept as a fallback; the offline HQ check removes every `CRAFTHALL_*` setting (`CRAFTHALL_KEY`, `CRAFTHALL_ENGINE_URL`, `CRAFTHALL_CONSENT`, … and the older `CRAFTHALL_HQ_*`) and sets the fresh config folder as both `CRAFTHALL_CONFIG_DIR` and `CRAFTHALL_HQ_CONFIG_DIR`. Before, a shell with `CRAFTHALL_KEY` set got an engine check with a consent prompt instead of the offline run.
- **`upkeep: paused`** (Crafthall HQ ADR-0011): the key `upkeep` (`active` default, `paused`) in the front matter of the hub folder's own README (`docs/crafthall/canon/README.md`, legacy `docs/product-hub/README.md`). `canon check` and the plugin's check print `Upkeep is paused (upkeep: paused in <file>) – pages are checked but not kept current.` after the verdict; the `--json` report has the new field `upkeep` (additive, `schemaVersion` stays 1, optional in the schema); another value is a `front-matter` problem. `canon new` / `canon init` write a minimal hub folder README (`upkeep: active`) when there is none. Skill `everything-as-code` does nothing but say upkeep is paused and how to resume.
- **Plugin name at run time:** `hub.mjs --plugin-name <name>` (or `CANON_PLUGIN_NAME`) relabels the plugin's check (`<name> canon-check`, `/<name>:canon-check`, `/<name>:project-init`) for a host plugin that bundles the scripts unchanged; the default output is unchanged.
- **Skills:** one-sentence descriptions (≤ 200 characters) with their trigger conditions; `project-init` and `bootstrap` only when the user asks; the details moved into the skill bodies. `bootstrap` carries the essential page formats in its body and works without `reference/pages.md`.
- **Command `check`:** `allowed-tools` adds `Bash(echo:*)` (Claude Code refused the `; echo` part in `-p` mode); the semantic-read hint names the skill `hub-check`.
- `CONTRIBUTING.md`: the repository is public (MIT) since 2026-11-27.
