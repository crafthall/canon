/**
 * Runner of the standalone Claude Code plugin `crafthall-canon` (ADR-0002 release form 2). The plugin's
 * `/crafthall-canon:check` command runs `check`; `new`, `init` and `help` go to the `canon` CLI unchanged, so the
 * plugin's skills can run `canon init` and `canon check` from the plugin with no package installed.
 *
 * `check` is `canon check` with two differences only, both in what is printed, never in what is found:
 * - no `<id>` and no `--all` means `--all` (a slash command with no arguments checks the whole repository);
 * - the text mode prints the health findings (missing, stale, inconsistent) of every product besides the problems,
 *   because the plugin's user asks "what is missing or stale" – plain `canon check` prints only the problems.
 * Every argument, the validation, the exit codes (0 no problem, 1 problems, 2 usage error, 3 internal error) and the
 * findings come from `runCheck --json` of cli.ts itself: the text is a rendering of that report, and `--json` prints
 * it as is. The plugin's bundle (plugin/scripts/hub-core.mjs, built by scripts/build-plugin.mjs) holds this file and
 * the CLI; a launcher (plugin/scripts/hub.mjs) calls `pluginMain`.
 *
 * A host plugin that bundles hub.mjs and hub-core.mjs unchanged (Crafthall HQ) passes its own name with a leading
 * `--plugin-name <name>` (or CANON_PLUGIN_NAME): the check then prints `<name> canon-check – …` and names
 * `/<name>:canon-check` and `/<name>:project-init`. Without it the output is crafthall-canon's, byte for byte.
 */
import { type Io } from './cli.js';
import type { HubReport } from './report.js';
/** The plugin this runner ships in by default, and the name of its check command there. */
export declare const PLUGIN_NAME = "crafthall-canon";
/** Environment variable a host plugin may set instead of `--plugin-name` (the flag wins). */
export declare const PLUGIN_NAME_ENV = "CANON_PLUGIN_NAME";
/**
 * The names the runner prints: the plugin (`/<plugin>:…`), its check command and the label of every check line. A host
 * plugin that bundles these scripts (Crafthall HQ) runs `hub.mjs --plugin-name <its name> check …`: the check command is
 * then `canon-check` (its own `/crafthall-hq:canon-check`), the skills keep their names (`/<name>:project-init`).
 */
export interface PluginNames {
    plugin: string;
    /** The check command's name inside the plugin: `check` in crafthall-canon, `canon-check` in a host plugin. */
    checkCommand: string;
    /** Prefix of every check line, e.g. `crafthall-canon check`. */
    checkLabel: string;
    checkUsage: string;
}
/** The names for a plugin name (default crafthall-canon: exactly the 0.4.0 output). */
export declare function pluginNames(plugin?: string): PluginNames;
export declare const PLUGIN_CHECK_LABEL: string;
export declare const PLUGIN_CHECK_USAGE: string;
/**
 * The plugin name of a run: a leading `--plugin-name <name>` (removed from the arguments), else `CANON_PLUGIN_NAME`
 * from `env`, else crafthall-canon. A name that is not lowercase kebab-case is an error (usage error, exit 2).
 */
export declare function resolvePluginName(argv: readonly string[], env?: Record<string, string | undefined>): {
    name: string;
    argv: string[];
    error: string | null;
};
/** The `canon check` arguments the plugin's check runs: the user's, with `--all` added when neither an id nor `--all` is given. */
export declare function pluginCheckArgs(argv: readonly string[]): string[];
/** The text report of a `canon check --json` report: verdict line, problems, then every product's findings. */
export declare function formatPluginReport(report: HubReport, names?: PluginNames): string;
/** `/crafthall-canon:check` (or a host plugin's `/<name>:canon-check`): returns the exit code of `canon check` for the same arguments. */
export declare function runPluginCheck(argv: readonly string[], { log, err }?: Io, names?: PluginNames): number;
/**
 * The plugin's `hub`: `[--plugin-name <name>] <command> …`. `check` is the plugin's check; every other command is the
 * `canon` CLI. The plugin name (flag, else CANON_PLUGIN_NAME in `env`) only changes what the check prints.
 */
export declare function pluginMain(argv: readonly string[], io?: Io, env?: Record<string, string | undefined>): number;
