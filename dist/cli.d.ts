#!/usr/bin/env node
import { type PlanNewOptions, type ScaffoldSummary } from './scaffold.js';
import { type LiveView } from './view-node.js';
import { type InitOptions, type InitPorts } from './init.js';
export interface Io {
    log?: (s: string) => void;
    err?: (s: string) => void;
}
export declare const USAGE_NEW = "usage: canon new <id> [--stage idea|validation|building|live] [--name \"<Name>\"] [--pitch \"<one line>\"] [--team <id>] [--app <nx-project>[:<role>]]... [--plan <business-plan-id>] [--issue <N>] [--dry-run] [--root <dir>]";
export declare const USAGE_CHECK = "usage: canon check <id>|--all [--json] [--root <dir>] [--hub-dir <dir>] [--plans-dir <dir>] [--today <YYYY-MM-DD>]";
export declare const USAGE_INIT = "usage: canon init <id> [the canon new options] [--json] [--hq <file>] [--no-hq] [--no-agent-rules] [--agents claude,codex,cursor,copilot,opencode|all] [--no-bootstrap]";
export declare const USAGE_EVIDENCE = "usage: canon evidence <id> --results <junit.xml> [--results-revision <sha>] [--revision <sha>] [--json] [--root <dir>]";
export declare const USAGE_PROPOSE = "usage: canon propose [--base <ref>] [--files <a,b>] [--summary \"<text>\"] [--ref <#N>] [--feature [<product>:]<slug>]... [--today <YYYY-MM-DD>] [--write] [--json] [--root <dir>]";
export declare const USAGE_BUILD = "usage: canon build <id>|--all [--out <file.html>] [--root <dir>] [--hub-dir <dir>] [--today <YYYY-MM-DD>]";
export declare const USAGE_VIEW = "usage: canon view <id>|--all [--port <n>] [--root <dir>] [--hub-dir <dir>] [--today <YYYY-MM-DD>]";
export interface CheckHostOptions extends Io {
    /** Repo root when `--root` is not given (default: the working directory). */
    root?: string;
    /** Prefix of every printed line (default `canon check`). */
    label?: string;
    usage?: string;
    /** Command named in the "tagged without a hub" problem (default `canon new`). */
    newCommand?: string;
    /** Today as YYYY-MM-DD when `--today` is not given (default: the real date, UTC). */
    today?: string;
}
/** Exit code of an internal error (an unexpected exception): distinct from 1 = problems found. */
export declare const EXIT_INTERNAL = 3;
/** `canon check`: returns the exit code. */
export declare function runCheck(argv: readonly string[], o?: CheckHostOptions): number;
export interface NewHostOptions extends Io, Pick<PlanNewOptions, 'teams' | 'movedPathsFile' | 'plansDir' | 'hubDir'> {
    root?: string;
    /** Prefix of the printed lines and the command named in messages (default `canon new`). */
    label?: string;
    /** Command named in the changelog line and the "never overwrites" refusal (default `canon new`). */
    command?: string;
    usage?: string;
    /** How the closing check is named (default `canon check`). */
    checkLabel?: string;
    newCommand?: string;
    defaultTeam?: string | null;
    /** Prefixes of files to leave out of the "still names the old plan folder" list. */
    ignoreReferences?: readonly string[];
    /** The closing "Next:" line (default: write the drafts, run canon check). */
    next?: (summary: ScaffoldSummary) => string;
    today?: string;
}
/** `canon new`: returns the exit code. */
export declare function runNew(argv: readonly string[], o?: NewHostOptions): number;
export interface InitHostOptions extends NewHostOptions {
    /** Prefix of the printed lines (default `canon init`). */
    initLabel?: string;
    initUsage?: string;
    /** Agent-rules snippet: true (default) adds it; a string skips it with that reason (e.g. the repo's rules already hold it). */
    agentRules?: true | string;
    /** The check command the snippet names (default `canon check --all`). */
    checkCommand?: string;
    /** Bootstrap scope (default `repo`); `apps` = only the `--app` folders count as content. */
    bootstrap?: InitOptions['bootstrap'];
    bootstrapHint?: string;
    /** Crafthall file used when `--hq` is not given (a host's own copy); default: find the plugin or PATH. */
    hq?: string | null;
    hqCommand?: string;
    /** Ports a test or host replaces (default: the Node ones). */
    ports?: Partial<Pick<InitPorts, 'hq' | 'optimize' | 'files'>>;
    env?: NodeJS.ProcessEnv;
}
/** `canon init`: returns the exit code (0 initialised, 1 refused or a step failed, 2 usage error, 3 internal error). */
export declare function runInit(argv: readonly string[], o?: InitHostOptions): number;
/**
 * `canon evidence` (#251): the test results of one run laid over the product's current use cases. Read-only. Exit 0 when
 * every current use case has a passing test for the revision under review, 1 when one has not, 2 on a usage error.
 * The revision under review is `--revision`, else the repository's HEAD; the run's revision is `--results-revision`,
 * else the `revision` attribute of the XML. Without a use-cases page there is nothing to show: exit 2.
 */
export declare function runEvidence(argv: readonly string[], o?: Io & {
    root?: string;
}): number;
/**
 * `canon propose` (#219): the doc delta for the current change. The changed files are `--files`, else
 * `git diff --name-only <base>` (default HEAD: the uncommitted change) plus the untracked files. The summary is
 * `--summary`, else the subject of the last commit since the base. Without `--write` it prints the proposal (a diff
 * `git apply` accepts) and writes nothing; with `--write` it applies it and re-runs the change-coupled check.
 * Exit 0 = nothing to do, or a complete proposal (written and coupled with --write); 1 = a product needs `--feature`
 * (or the check still fails); 2 = usage error.
 */
export declare function runPropose(argv: readonly string[], o?: Io & {
    root?: string;
}): number;
/**
 * `canon build` (#223): writes the hub – one product or all – as one static HTML file (default `canon-hub.html` in the
 * working folder) that opens offline: features, decisions and changelog per product. Exit 0 written, 2 usage error.
 * It never changes the hub; check problems are named in the page, not a failure here.
 */
export declare function runBuild(argv: readonly string[], o?: Io & {
    root?: string;
}): number;
/**
 * `canon view` (#223): the `canon build` page served on this machine (default http://127.0.0.1:4321/) and reloaded in
 * the browser when a file of the hub changes. It runs until Ctrl+C. Returns 0 once the server is starting (a port
 * already in use is reported on stderr and sets exit code 1), 2 on a usage error. Read-only. `o.started` receives the
 * running server (tests, hosts).
 */
export declare function runView(argv: readonly string[], o?: Io & {
    root?: string;
    started?: (view: LiveView) => void;
    intervalMs?: number;
}): number;
/** The package version (`canon --version`): package.json sits one folder above src/ and dist/. */
export declare function packageVersion(): string;
/** `canon <command> …`: returns the exit code. */
export declare function main(argv: readonly string[], io?: Io): number;
/** `main` behind a top-level crash wrapper: an exception outside a command's own guard is one stderr line and exit 3, never a stack trace. */
export declare function runCli(argv: readonly string[], io?: Io): number;
