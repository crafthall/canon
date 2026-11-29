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
import { main, runCheck } from "./cli.js";
import { upkeepPausedNotice, hubRootReadme } from "./model.js";
/** The plugin this runner ships in by default, and the name of its check command there. */
export const PLUGIN_NAME = 'crafthall-canon';
/** Environment variable a host plugin may set instead of `--plugin-name` (the flag wins). */
export const PLUGIN_NAME_ENV = 'CANON_PLUGIN_NAME';
const PLUGIN_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The names for a plugin name (default crafthall-canon: exactly the 0.4.0 output). */
export function pluginNames(plugin = PLUGIN_NAME) {
    const checkCommand = plugin === PLUGIN_NAME ? 'check' : 'canon-check';
    return {
        plugin,
        checkCommand,
        checkLabel: `${plugin} ${checkCommand}`,
        checkUsage: `usage: /${plugin}:${checkCommand} [<id>|--all] [--json] [--root <dir>] [--hub-dir <dir>] [--plans-dir <dir>] [--today <YYYY-MM-DD>] (no <id> = --all)`,
    };
}
export const PLUGIN_CHECK_LABEL = pluginNames().checkLabel;
export const PLUGIN_CHECK_USAGE = pluginNames().checkUsage;
/**
 * The plugin name of a run: a leading `--plugin-name <name>` (removed from the arguments), else `CANON_PLUGIN_NAME`
 * from `env`, else crafthall-canon. A name that is not lowercase kebab-case is an error (usage error, exit 2).
 */
export function resolvePluginName(argv, env = {}) {
    let name = env[PLUGIN_NAME_ENV] || PLUGIN_NAME;
    let rest = [...argv];
    let source = PLUGIN_NAME_ENV;
    if (rest[0] === '--plugin-name') {
        const v = rest[1];
        if (v == null || v.startsWith('--'))
            return { name: PLUGIN_NAME, argv: rest, error: '--plugin-name needs a value' };
        name = v;
        rest = rest.slice(2);
        source = '--plugin-name';
    }
    if (!PLUGIN_NAME_RE.test(name))
        return { name: PLUGIN_NAME, argv: rest, error: `${source} "${name}" is not a plugin name (lowercase kebab-case, e.g. crafthall-hq)` };
    return { name, argv: rest, error: null };
}
/** Options of `canon check` that take a value (the next argument is not a product id). */
const VALUE_OPTIONS = new Set(['--root', '--hub-dir', '--plans-dir', '--today']);
/** The `canon check` arguments the plugin's check runs: the user's, with `--all` added when neither an id nor `--all` is given. */
export function pluginCheckArgs(argv) {
    let target = false;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (VALUE_OPTIONS.has(a))
            i++;
        else if (a === '--all' || !a.startsWith('--'))
            target = true;
    }
    return target ? [...argv] : ['--all', ...argv];
}
const pct = (c) => (c == null ? 'not assessed' : `completeness ${Math.round(c * 100)} %`);
/** The text report of a `canon check --json` report: verdict line, problems, then every product's findings. */
export function formatPluginReport(report, names = pluginNames()) {
    const label = names.checkLabel;
    const scope = report.scope === 'all' ? `${report.counts.products} product folder(s)` : report.scope;
    const { problems, findings } = report.counts;
    const lines = [
        problems
            ? `${label} – ${problems} problem(s), ${findings} finding(s) (${scope})`
            : `${label} – OK, ${findings} finding(s) (${scope}): structure, lifecycle files, links, catalog, ADR index, app tags, one topic per page.`,
    ];
    if (report.upkeep === 'paused')
        lines.push(upkeepPausedNotice(hubRootReadme(report.hubDir)));
    if (problems) {
        lines.push('', 'Problems (each fails the check):');
        for (const p of report.problems)
            lines.push(`  - ${p.message}`);
    }
    if (report.products.length)
        lines.push('', 'Products (findings are missing, stale or inconsistent pages; they do not fail the check):');
    for (const p of report.products) {
        const head = `  ${p.id} – ${p.stageLabel ?? p.stage ?? 'no stage'}, ${pct(p.completeness)}${p.health.assessed ? ` (${p.health.done}/${p.health.total})` : ''}`;
        lines.push(p.findings.length ? `${head}, ${p.findings.length} finding(s):` : `${head}, no findings`);
        for (const f of p.findings)
            lines.push(`    - [${f.kind}] ${f.area}: ${f.text} (${f.file})`);
    }
    if (!report.products.length && !problems)
        lines.push('', `No product hub under ${report.hubDir}/ – start one with /${names.plugin}:project-init (or canon new <id>).`);
    if (report.errors.length) {
        lines.push('', 'Not read:');
        for (const e of report.errors)
            lines.push(`  - ${e}`);
    }
    return lines.join('\n');
}
/** `/crafthall-canon:check` (or a host plugin's `/<name>:canon-check`): returns the exit code of `canon check` for the same arguments. */
export function runPluginCheck(argv, { log = console.log, err = console.error } = {}, names = pluginNames()) {
    const args = pluginCheckArgs(argv);
    const json = args.includes('--json');
    let out = '';
    const code = runCheck(json ? args : [...args, '--json'], { label: names.checkLabel, usage: names.checkUsage, log: (s) => (out += s), err });
    if (code !== 0 && code !== 1)
        return code;
    if (json)
        log(out);
    else
        log(formatPluginReport(JSON.parse(out), names));
    return code;
}
/**
 * The plugin's `hub`: `[--plugin-name <name>] <command> …`. `check` is the plugin's check; every other command is the
 * `canon` CLI. The plugin name (flag, else CANON_PLUGIN_NAME in `env`) only changes what the check prints.
 */
export function pluginMain(argv, io = {}, env = process.env) {
    const { name, argv: rest0, error } = resolvePluginName(argv, env);
    if (error) {
        (io.err ?? console.error)(`hub – ${error}`);
        return 2;
    }
    const [cmd, ...rest] = rest0;
    if (cmd === 'check')
        return runPluginCheck(rest, io, pluginNames(name));
    return main(rest0, io);
}
