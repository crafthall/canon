# Changelog

## Unreleased

- **`upkeep: paused`** (Crafthall HQ ADR-0011): the key `upkeep` (`active` default, `paused`) in the front matter of the hub folder's own README (`docs/crafthall/canon/README.md`, legacy `docs/product-hub/README.md`). `canon check` and the plugin's check print `Upkeep is paused (upkeep: paused in <file>) – pages are checked but not kept current.` after the verdict; the `--json` report has the new field `upkeep` (additive, `schemaVersion` stays 1, optional in the schema); another value is a `front-matter` problem. `canon new` / `canon init` write a minimal hub folder README (`upkeep: active`) when there is none. Skill `everything-as-code` does nothing but say upkeep is paused and how to resume.
- **Plugin name at run time:** `hub.mjs --plugin-name <name>` (or `CANON_PLUGIN_NAME`) relabels the plugin's check (`<name> canon-check`, `/<name>:canon-check`, `/<name>:project-init`) for a host plugin that bundles the scripts unchanged; the default output is unchanged.
- **Skills:** one-sentence descriptions (≤ 200 characters) with their trigger conditions; `project-init` and `bootstrap` only when the user asks; the details moved into the skill bodies. `bootstrap` carries the essential page formats in its body and works without `reference/pages.md`.
- **Command `check`:** `allowed-tools` adds `Bash(echo:*)` (Claude Code refused the `; echo` part in `-p` mode); the semantic-read hint names the skill `hub-check`.
- `CONTRIBUTING.md`: the repository is public (MIT) since 2026-11-27.
