#!/usr/bin/env node
/**
 * `canon` – the Crafthall Canon command line (bin of @crafthall/canon):
 *   canon new <id> [--stage idea|validation|building|live] [--name "<Name>"] [--pitch "<one line>"] [--team <id>]
 *               [--app <nx-project>[:<role>]]... [--plan <business-plan-id>] [--issue <N>] [--dry-run] [--root <dir>]
 *   canon check <id>|--all [--json] [--root <dir>] [--hub-dir <dir>] [--plans-dir <dir>] [--today <YYYY-MM-DD>]
 *   canon init <id> [the canon new options] [--json] [--hq <file>] [--no-hq] [--no-agent-rules] [--agents <tools>] [--no-bootstrap]   (*               src/init.ts: canon new → bootstrap note → agent rules → Crafthall agents check offline → Optimize → summary)
 *   canon evidence <id> --results <junit.xml> [--results-revision <sha>] [--revision <sha>] [--json] [--root <dir>]
 *               (src/use-case-evidence.ts: test results per current use case for the revision under review, read-only)
 *   canon propose [--base <ref>] [--files <a,b>] [--summary "<text>"] [--ref <#N>] [--feature [<product>:]<slug>]... [--write] [--json]
 *               (src/propose.ts: the doc delta for a change – feature page, catalog row, hub changelog)
 *   canon build <id>|--all [--out <file.html>] [--root <dir>] [--hub-dir <dir>] [--today <YYYY-MM-DD>]
 *   canon view <id>|--all [--port <n>] [--host <address>] [--root <dir>] [--hub-dir <dir>] [--today <YYYY-MM-DD>]
 *               (src/view-node.ts: the canon build page served on this machine, reloaded when the hub changes)
 *               (src/static-view.ts: the hub as one static HTML file that opens offline)
 * Exit codes: 0 = OK (created, or no problem), 1 = refused or problems found, 2 = usage error, 3 = internal error
 * (an exception the command did not expect – a bug or an unreadable file; one line on stderr, no report on stdout, so
 * it never reads as "problems found"). A project package.json that is not JSON is a problem (rule package-json), not 3.
 * `--json` prints the report of report.ts (schemaVersion, problems, hub model) – the contract for the plugin and the
 * Crafthall module; its schema is schema/hub-check.schema.json. A host (Spark's npm scripts) calls `runNew` / `runCheck`
 * with its own labels and host-only options; the command line itself has none of them. `--today` (default: the real
 * date, UTC) is the date the experiments overdue rule compares `revisit-by` with – the core itself has no clock.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { legacyHubNotice, resolveHubDir, upkeepPausedNotice } from './model.ts';
import { checkHub, hubUpkeep } from './check.ts';
import { hubReport } from './report.ts';
import { isIsoDate } from './readers.ts';
import { describeAction, parseNewArgs, planNew, PLANS_DIR, subSource, type PlanNewOptions, type ScaffoldSummary } from './scaffold.ts';
import { overlaySource } from './source.ts';
import { applyPlan, BUNDLED_TEMPLATE_DIR, nodeSource, planReferences } from './node.ts';
import { findHq, listRepoFiles, nodeOptimize, runHqOffline } from './init-node.ts';
import { AGENT_TOOLS, parseAgentTools, type AgentTool } from './agent-targets.ts';
import { readUseCases } from './use-cases.ts';
import { formatEvidence, readJUnit, useCaseEvidence } from './use-case-evidence.ts';
import { checkChangeCoupled, changeCoupledProblems } from './change-coupled.ts';
import { taggedProjects } from './check.ts';
import { filesAfter, formatProposal, proposeDocUpdate, unifiedDiff } from './propose.ts';
import { renderStaticHub, staticHub } from './static-view.ts';
import { startView, type LiveView } from './view-node.ts';
import { formatInitSummary, initProject, type InitOptions, type InitPorts } from './init.ts';

export interface Io {
  log?: (s: string) => void;
  err?: (s: string) => void;
}

export const USAGE_NEW = 'usage: canon new <id> [--stage idea|validation|building|live] [--name "<Name>"] [--pitch "<one line>"] [--team <id>] [--app <nx-project>[:<role>]]... [--plan <business-plan-id>] [--issue <N>] [--dry-run] [--root <dir>]';
export const USAGE_CHECK = 'usage: canon check <id>|--all [--json] [--root <dir>] [--hub-dir <dir>] [--plans-dir <dir>] [--today <YYYY-MM-DD>]';
export const USAGE_INIT = 'usage: canon init <id> [the canon new options] [--json] [--hq <file>] [--no-hq] [--no-agent-rules] [--agents claude,codex,cursor,copilot,opencode|all] [--no-bootstrap]';
export const USAGE_EVIDENCE = 'usage: canon evidence <id> --results <junit.xml> [--results-revision <sha>] [--revision <sha>] [--json] [--root <dir>]';
export const USAGE_PROPOSE = 'usage: canon propose [--base <ref>] [--files <a,b>] [--summary "<text>"] [--ref <#N>] [--feature [<product>:]<slug>]... [--today <YYYY-MM-DD>] [--write] [--json] [--root <dir>]';
export const USAGE_BUILD = 'usage: canon build <id>|--all [--out <file.html>] [--root <dir>] [--hub-dir <dir>] [--today <YYYY-MM-DD>]';
export const USAGE_VIEW = 'usage: canon view <id>|--all [--port <n>] [--host <address>] [--root <dir>] [--hub-dir <dir>] [--today <YYYY-MM-DD>]';
const USAGE = `${USAGE_NEW}\n${USAGE_CHECK}\n${USAGE_INIT}\n${USAGE_EVIDENCE}\n${USAGE_PROPOSE}\n${USAGE_BUILD}\n${USAGE_VIEW}\nusage: canon --version`;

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
export const EXIT_INTERNAL = 3;

/** Runs a command; an unexpected exception becomes one stderr line and exit code 3. */
function guarded(label: string, err: (s: string) => void, run: () => number): number {
  try {
    return run();
  } catch (e) {
    err(`${label} – internal error: ${e instanceof Error ? e.message : String(e)}`);
    return EXIT_INTERNAL;
  }
}

/** The hub folder of `root` (docs/crafthall/canon, or the legacy docs/product-hub with a notice on stderr). */
function hubDirOf(root: string, label: string, err: (line: string) => void): string {
  const { hubDir, legacy } = resolveHubDir((p) => nodeSource(root).isDir(p));
  if (legacy) err(`${label} – note: ${legacyHubNotice()}`);
  return hubDir;
}

/** `canon check`: returns the exit code. */
export function runCheck(argv: readonly string[], o: CheckHostOptions = {}): number {
  const { label = 'canon check', err = console.error } = o;
  return guarded(label, err, () => check(argv, o));
}

function check(argv: readonly string[], { root: defaultRoot = process.cwd(), label = 'canon check', usage = USAGE_CHECK, newCommand, today: defaultToday, log = console.log, err = console.error }: CheckHostOptions): number {
  let only: string | null = null;
  let all = false;
  let json = false;
  let root = defaultRoot;
  let hubDir: string | null = null;
  let plansDir: string | null = null;
  let today = defaultToday ?? new Date().toISOString().slice(0, 10);
  const fail = (msg: string) => {
    err(`${label} – ${msg} (${usage})`);
    return 2;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') all = true;
    else if (a === '--json') json = true;
    else if (a === '--root' || a === '--hub-dir' || a === '--plans-dir' || a === '--today') {
      const v = argv[++i];
      if (v == null || v.startsWith('--')) return fail(`${a} needs a value`);
      if (a === '--today') {
        if (!isIsoDate(v)) return fail(`--today must be a date YYYY-MM-DD, got "${v}"`);
        today = v;
      } else if (a === '--root') root = resolve(v);
      else if (a === '--hub-dir') hubDir = v.replace(/\/+$/, '');
      else plansDir = v.replace(/\/+$/, '');
    } else if (a.startsWith('--')) return fail(`unknown option ${a}`);
    else if (only == null) only = a;
    else return fail(`unexpected argument "${a}"`);
  }
  if (only && all) return fail('give a product id or --all, not both');
  if (!only && !all) return fail('missing <id> or --all');
  if (hubDir == null) hubDir = hubDirOf(root, label, err);
  if (only && !existsSync(join(root, hubDir, only))) {
    err(`${label} – no product folder ${hubDir}/${only} (${usage})`);
    return 2;
  }
  const source = nodeSource(root);
  if (json) {
    const report = hubReport(source, { hubDir, only, plansDir, newCommand, today, template: nodeSource(BUNDLED_TEMPLATE_DIR) });
    log(JSON.stringify(report, null, 2));
    return report.ok ? 0 : 1;
  }
  const { products, problems } = checkHub(source, { hubDir, only, newCommand, template: nodeSource(BUNDLED_TEMPLATE_DIR) });
  const upkeep = hubUpkeep(source, hubDir);
  const paused = upkeep.upkeep === 'paused' ? `\n${upkeepPausedNotice(upkeep.file)}` : '';
  if (problems.length) {
    err(`${label} – ${problems.length} problem(s):\n  - ${problems.map((p) => p.message).join('\n  - ')}${paused}`);
    return 1;
  }
  log(`${label} – OK (${only ? only : `${products} product folder(s)`}): structure, lifecycle files, links, catalog, ADR index, app tags, one topic per page.${paused}`);
  return 0;
}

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
export function runNew(argv: readonly string[], o: NewHostOptions = {}): number {
  const { label = 'canon new', err = console.error } = o;
  return guarded(label, err, () => scaffold(argv, o).code);
}

/** `canon new` returning its summary too (`canon init` builds on it); `summary` is null unless the code is 0. */
function scaffold(argv: readonly string[], o: NewHostOptions): { code: number; summary: ScaffoldSummary | null } {
  const r = (code: number, summary: ScaffoldSummary | null = null) => ({ code, summary });
  const { root: defaultRoot = process.cwd(), label = 'canon new', command = 'canon new', usage = USAGE_NEW, checkLabel = 'canon check', newCommand, defaultTeam = null, ignoreReferences = [], next, today, log = console.log, err = console.error, teams, movedPathsFile, plansDir = PLANS_DIR } = o;
  const parsed = parseNewArgs(argv, { defaultTeam });
  if (parsed.error != null) {
    err(`${label} – ${parsed.error}\n${usage}`);
    return r(2);
  }
  const { opts } = parsed;
  const root = opts.root ? resolve(opts.root) : defaultRoot;
  const hubDir = o.hubDir ?? hubDirOf(root, label, err);
  const source = nodeSource(root);
  // The repo's own template pages win, page by page; every page it does not have comes from the package's template.
  const own = source.isDir(`${hubDir}/_template`);
  const bundled = nodeSource(BUNDLED_TEMPLATE_DIR);
  const template = own ? overlaySource(subSource(source, `${hubDir}/_template`), bundled) : bundled;
  const templateLabel = own ? `${hubDir}/_template (over the @crafthall/canon template)` : '@crafthall/canon template';
  const plan = planNew(source, opts, { ...(today ? { today } : {}), hubDir, teams, plansDir, movedPathsFile, command, template, templateLabel });
  if (plan.errors.length) {
    err(`${label} – refused, nothing written:\n  - ${plan.errors.join('\n  - ')}`);
    return r(1);
  }
  const s = plan.summary as ScaffoldSummary;
  log(`${label} – ${opts.dryRun ? 'dry run, nothing written' : 'creating'} ${s.name} (${s.id}) at ${s.stageLabel} (status: ${s.status}):`);
  for (const a of plan.actions) log(`  ${describeAction(a)}`);
  if (opts.dryRun) return r(0, s);
  applyPlan(root, plan.actions);
  if (s.plan) {
    const refs = planReferences(root, `${plansDir}/${s.plan}`, [...(movedPathsFile ? [movedPathsFile] : []), ...ignoreReferences]);
    if (refs.length) log(`${label} – these files still name ${plansDir}/${s.plan}/ – point them at ${s.dir}/business-product/:\n  - ${refs.join('\n  - ')}`);
  }
  const { problems } = checkHub(nodeSource(root), { hubDir, only: s.id, newCommand, template: bundled });
  if (problems.length) {
    err(`${label} – created, but ${checkLabel} ${s.id} found ${problems.length} problem(s):\n  - ${problems.map((p) => p.message).join('\n  - ')}`);
    return r(1);
  }
  log(`${checkLabel} ${s.id} – OK.`);
  const nextLine = next ? next(s) : `Next: write the draft pages (they show as "requires review" until status: current), then run canon check ${s.id}.`;
  if (nextLine) log(nextLine);
  return r(0, s);
}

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
export function runInit(argv: readonly string[], o: InitHostOptions = {}): number {
  const { initLabel = 'canon init', err = console.error } = o;
  return guarded(initLabel, err, () => init(argv, o));
}

function init(argv: readonly string[], o: InitHostOptions): number {
  const { initLabel = 'canon init', initUsage = USAGE_INIT, log = console.log, err = console.error, env = process.env, newCommand } = o;
  let json = false;
  let hqFlag: string | null = o.hq ?? null;
  let noHq = false;
  let agentRules: true | string = o.agentRules ?? true;
  let bootstrap: InitOptions['bootstrap'] = o.bootstrap ?? 'repo';
  let agents: AgentTool[] = ['claude'];
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') json = true;
    else if (a === '--no-hq') noHq = true;
    else if (a === '--no-agent-rules') agentRules = 'turned off (--no-agent-rules)';
    else if (a === '--no-bootstrap') bootstrap = { skip: 'turned off (--no-bootstrap)' };
    else if (a === '--agents') {
      const v = argv[++i];
      const parsedTools = v == null || v.startsWith('--') ? null : parseAgentTools(v);
      if (!parsedTools || parsedTools.unknown.length || !parsedTools.tools.length) {
        err(`${initLabel} – --agents needs a list of ${AGENT_TOOLS.join(', ')} or all${parsedTools?.unknown.length ? `, not ${parsedTools.unknown.join(', ')}` : ''} (${initUsage})`);
        return 2;
      }
      agents = parsedTools.tools;
    } else if (a === '--hq') {
      const v = argv[++i];
      if (v == null || v.startsWith('--')) {
        err(`${initLabel} – --hq needs a file (${initUsage})`);
        return 2;
      }
      hqFlag = v;
    } else rest.push(a);
  }
  const parsed = parseNewArgs(rest, { defaultTeam: o.defaultTeam ?? null });
  if (parsed.error != null) {
    err(`${initLabel} – ${parsed.error}\n${initUsage}`);
    return 2;
  }
  const root = parsed.opts.root ? resolve(parsed.opts.root) : (o.root ?? process.cwd());
  // Resolved once here, so scaffold (called with the same options) does not print the legacy notice a second time.
  const hubDir = o.hubDir ?? hubDirOf(root, initLabel, err);
  o = { ...o, hubDir };
  const today = o.today ?? new Date().toISOString().slice(0, 10);
  const captured: string[] = [];
  const ports: InitPorts = {
    scaffold: () => {
      const r = scaffold(rest, { ...o, root, label: o.label ?? initLabel, command: o.command ?? 'canon init', next: () => '', log: (l) => captured.push(...l.split('\n')), err: (l) => captured.push(...l.split('\n')) });
      return { code: r.code, summary: r.summary, lines: captured.filter((l) => l.trim()) };
    },
    files: o.ports?.files ?? (() => listRepoFiles(root)),
    source: () => nodeSource(root),
    write: (p, text) => {
      const f = join(root, p);
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, text);
    },
    hq:
      o.ports?.hq ??
      (() => {
        if (noHq) return { kind: 'missing', message: 'turned off (--no-hq)' };
        const loc = findHq({ flag: hqFlag, env, cwd: o.root ?? process.cwd() });
        return 'missing' in loc ? { kind: 'missing', message: loc.missing } : runHqOffline(root, loc, env);
      }),
    optimize: o.ports?.optimize ?? nodeOptimize,
    check: (id) => {
      const report = hubReport(nodeSource(root), { hubDir, only: id, newCommand, today });
      const p = report.products.find((x) => x.id === id);
      return { problems: report.problems.map((x) => x.message), completeness: p?.completeness ?? null, findings: (p?.findings || []).map((f) => f.text) };
    },
  };
  const summary = initProject(ports, { today, dryRun: parsed.opts.dryRun, agentRules, agents, bootstrap, bootstrapHint: o.bootstrapHint, hqCommand: o.hqCommand, hubDir, checkCommand: o.checkCommand, label: initLabel });
  if (json) log(JSON.stringify(summary, null, 2));
  else (summary.ok ? log : err)(formatInitSummary(summary, initLabel));
  return summary.ok ? 0 : 1;
}

/**
 * `canon evidence` (#251): the test results of one run laid over the product's current use cases. Read-only. Exit 0 when
 * every current use case has a passing test for the revision under review, 1 when one has not, 2 on a usage error.
 * The revision under review is `--revision`, else the repository's HEAD; the run's revision is `--results-revision`,
 * else the `revision` attribute of the XML. Without a use-cases page there is nothing to show: exit 2.
 */
export function runEvidence(argv: readonly string[], o: Io & { root?: string } = {}): number {
  const err = o.err ?? console.error;
  const log = o.log ?? console.log;
  const label = 'canon evidence';
  return guarded(label, err, () => {
    let id: string | null = null;
    let results: string | null = null;
    let runRev: string | null = null;
    let rev: string | null = null;
    let json = false;
    let root = o.root ?? process.cwd();
    const fail = (msg: string) => {
      err(`${label} – ${msg} (${USAGE_EVIDENCE})`);
      return 2;
    };
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--json') json = true;
      else if (a === '--results' || a === '--results-revision' || a === '--revision' || a === '--root') {
        const v = argv[++i];
        if (v == null || v.startsWith('--')) return fail(`${a} needs a value`);
        if (a === '--results') results = v;
        else if (a === '--results-revision') runRev = v;
        else if (a === '--revision') rev = v;
        else root = resolve(v);
      } else if (a.startsWith('--')) return fail(`unknown option ${a}`);
      else if (id == null) id = a;
      else return fail(`unexpected argument "${a}"`);
    }
    if (!id) return fail('missing <id>');
    if (!results) return fail('missing --results <junit.xml>');
    const hubDir = hubDirOf(root, label, err);
    const page = join(root, hubDir, id, 'business-product', 'use-cases.md');
    if (!existsSync(page)) {
      err(`${label} – ${hubDir}/${id} has no business-product/use-cases.md: no use case to show evidence for (${USAGE_EVIDENCE})`);
      return 2;
    }
    const file = resolve(root, results);
    if (!existsSync(file)) return fail(`no results file ${results}`);
    const run = readJUnit(readFileSync(file, 'utf8'));
    if (!run.tests.length) return fail(`${results} holds no JUnit test case`);
    if (runRev) run.revision = runRev;
    if (!rev) {
      try {
        rev = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
      } catch {
        rev = null;
      }
    }
    const report = useCaseEvidence(readUseCases(readFileSync(page, 'utf8')), run, rev);
    if (json) log(JSON.stringify({ schemaVersion: 1, product: id, ...report }, null, 2));
    else log(formatEvidence(report).join('\n'));
    return report.verified === report.total ? 0 : 1;
  });
}

/**
 * `canon propose` (#219): the doc delta for the current change. The changed files are `--files`, else
 * `git diff --name-only <base>` (default HEAD: the uncommitted change) plus the untracked files. The summary is
 * `--summary`, else the subject of the last commit since the base. Without `--write` it prints the proposal (a diff
 * `git apply` accepts) and writes nothing; with `--write` it applies it and re-runs the change-coupled check.
 * Exit 0 = nothing to do, or a complete proposal (written and coupled with --write); 1 = a product needs `--feature`
 * (or the check still fails); 2 = usage error.
 */
export function runPropose(argv: readonly string[], o: Io & { root?: string } = {}): number {
  const err = o.err ?? console.error;
  const log = o.log ?? console.log;
  const label = 'canon propose';
  return guarded(label, err, () => {
    let base = 'HEAD';
    let files: string[] | null = null;
    let summary: string | null = null;
    let ref: string | null = null;
    const features: string[] = [];
    let today = new Date().toISOString().slice(0, 10);
    let write = false;
    let json = false;
    let root = o.root ?? process.cwd();
    const fail = (msg: string) => {
      err(`${label} – ${msg} (${USAGE_PROPOSE})`);
      return 2;
    };
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--write') write = true;
      else if (a === '--json') json = true;
      else if (['--base', '--files', '--summary', '--ref', '--feature', '--today', '--root'].includes(a)) {
        const v = argv[++i];
        if (v == null || (v.startsWith('--') && a !== '--summary')) return fail(`${a} needs a value`);
        if (a === '--base') base = v;
        else if (a === '--files') files = v.split(',').map((f) => f.trim()).filter(Boolean);
        else if (a === '--summary') summary = v;
        else if (a === '--ref') ref = v;
        else if (a === '--feature') features.push(v);
        else if (a === '--today') {
          if (!isIsoDate(v)) return fail(`--today must be a date YYYY-MM-DD, got "${v}"`);
          today = v;
        } else root = resolve(v);
      } else return fail(a.startsWith('--') ? `unknown option ${a}` : `unexpected argument "${a}"`);
    }
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (!files) {
      try {
        files = [...git('diff', '--name-only', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')].map((f) => f.trim()).filter(Boolean);
      } catch (e) {
        return fail(`git diff against ${base} failed: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
      }
    }
    if (summary == null && base !== 'HEAD') {
      try {
        summary = git('log', '-1', '--format=%s', `${base}..HEAD`).trim() || null;
      } catch {
        summary = null;
      }
    }
    const hubDir = hubDirOf(root, label, err);
    const source = nodeSource(root);
    const projects = taggedProjects(source).map(({ dir, product }) => ({ dir, product }));
    const proposal = proposeDocUpdate({ files, projects, source, today, summary: summary ?? "<what changed, in the product's words>", ref, features, hubDir });
    const asks = proposal.products.filter((p) => p.ask);
    if (proposal.deltas.length && summary == null) err(`${label} – note: no --summary; the changelog lines say "<what changed, …>" – rewrite them before you commit`);
    if (!write) {
      if (json) log(JSON.stringify({ schemaVersion: 1, ok: !asks.length, products: proposal.products, coupling: proposal.coupling, deltas: proposal.deltas.map((d) => ({ file: d.file, why: d.why, diff: unifiedDiff(d.file, d.before, d.after) })) }, null, 2));
      else log(formatProposal(proposal).join('\n'));
      return asks.length ? 1 : 0;
    }
    for (const d of proposal.deltas) writeFileSync(join(root, d.file), d.after);
    const after = checkChangeCoupled({ files: filesAfter(files, proposal), projects, hubDir });
    const problems = changeCoupledProblems(after, hubDir);
    if (json) log(JSON.stringify({ schemaVersion: 1, ok: after.ok, written: proposal.deltas.map((d) => d.file), products: proposal.products, coupling: after }, null, 2));
    else {
      for (const d of proposal.deltas) log(`wrote ${d.file} – ${d.why}`);
      for (const p of asks) log(`${p.product}: ${p.ask}`);
      log(after.ok ? 'Change-coupled check: OK – every product whose code changed has its feature page and changelog in this change.' : `Change-coupled check: still failing\n${problems.map((l) => `  ${l}`).join('\n')}`);
    }
    return after.ok ? 0 : 1;
  });
}

/**
 * `canon build` (#223): writes the hub – one product or all – as one static HTML file (default `canon-hub.html` in the
 * working folder) that opens offline: features, decisions and changelog per product. Exit 0 written, 2 usage error.
 * It never changes the hub; check problems are named in the page, not a failure here.
 */
export function runBuild(argv: readonly string[], o: Io & { root?: string } = {}): number {
  const err = o.err ?? console.error;
  const log = o.log ?? console.log;
  const label = 'canon build';
  return guarded(label, err, () => {
    let only: string | null = null;
    let all = false;
    let out = 'canon-hub.html';
    let root = o.root ?? process.cwd();
    let hubDir: string | null = null;
    let today = new Date().toISOString().slice(0, 10);
    const fail = (msg: string) => {
      err(`${label} – ${msg} (${USAGE_BUILD})`);
      return 2;
    };
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--all') all = true;
      else if (a === '--out' || a === '--root' || a === '--hub-dir' || a === '--today') {
        const v = argv[++i];
        if (v == null || v.startsWith('--')) return fail(`${a} needs a value`);
        if (a === '--out') out = v;
        else if (a === '--root') root = resolve(v);
        else if (a === '--hub-dir') hubDir = v.replace(/\/+$/, '');
        else {
          if (!isIsoDate(v)) return fail(`--today must be a date YYYY-MM-DD, got "${v}"`);
          today = v;
        }
      } else if (a.startsWith('--')) return fail(`unknown option ${a}`);
      else if (only == null) only = a;
      else return fail(`unexpected argument "${a}"`);
    }
    if (only && all) return fail('give a product id or --all, not both');
    if (!only && !all) return fail('missing <id> or --all');
    if (hubDir == null) hubDir = hubDirOf(root, label, err);
    if (only && !existsSync(join(root, hubDir, only))) return fail(`no product folder ${hubDir}/${only}`);
    const model = staticHub(nodeSource(root), { hubDir, only, today, generated: today, template: nodeSource(BUNDLED_TEMPLATE_DIR) });
    if (!model.products.length) return fail(`no product folder in ${hubDir}`);
    const file = resolve(root, out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, renderStaticHub(model));
    log(`${label} – wrote ${file} (${model.products.length} product${model.products.length === 1 ? '' : 's'}, ${model.products.reduce((n, p) => n + p.features.length, 0)} features, ${model.products.reduce((n, p) => n + p.decisions.length, 0)} decisions); open it in a browser, no server needed`);
    return 0;
  });
}

/**
 * `canon view` (#223): the `canon build` page served on this machine (default http://127.0.0.1:4321/) and reloaded in
 * the browser when a file of the hub changes. It runs until Ctrl+C. Returns 0 once the server is starting (a port
 * already in use is reported on stderr and sets exit code 1), 2 on a usage error. Read-only. `o.started` receives the
 * running server (tests, hosts).
 */
export function runView(argv: readonly string[], o: Io & { root?: string; started?: (view: LiveView) => void; intervalMs?: number } = {}): number {
  const err = o.err ?? console.error;
  const log = o.log ?? console.log;
  const label = 'canon view';
  return guarded(label, err, () => {
    let only: string | null = null;
    let all = false;
    let port = 4321;
    let host = '127.0.0.1';
    let root = o.root ?? process.cwd();
    let hubDir: string | null = null;
    let today: string | undefined;
    const fail = (msg: string) => {
      err(`${label} – ${msg} (${USAGE_VIEW})`);
      return 2;
    };
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--all') all = true;
      else if (['--port', '--host', '--root', '--hub-dir', '--today'].includes(a)) {
        const v = argv[++i];
        if (v == null || v.startsWith('--')) return fail(`${a} needs a value`);
        if (a === '--port') {
          if (!/^\d+$/.test(v) || Number(v) > 65535) return fail(`--port must be a number 0–65535, got "${v}"`);
          port = Number(v);
        } else if (a === '--host') host = v;
        else if (a === '--root') root = resolve(v);
        else if (a === '--hub-dir') hubDir = v.replace(/\/+$/, '');
        else {
          if (!isIsoDate(v)) return fail(`--today must be a date YYYY-MM-DD, got "${v}"`);
          today = v;
        }
      } else if (a.startsWith('--')) return fail(`unknown option ${a}`);
      else if (only == null) only = a;
      else return fail(`unexpected argument "${a}"`);
    }
    if (only && all) return fail('give a product id or --all, not both');
    if (!only && !all) return fail('missing <id> or --all');
    if (hubDir == null) hubDir = hubDirOf(root, label, err);
    if (only && !existsSync(join(root, hubDir, only))) return fail(`no product folder ${hubDir}/${only}`);
    if (!existsSync(join(root, hubDir))) return fail(`no hub folder ${hubDir}`);
    startView({ root, hubDir, only, today, port, host, intervalMs: o.intervalMs, log: (l) => log(`${label} – ${l}`) }).then(
      (view) => {
        log(`${label} – ${only ? `${only}` : 'every product'} at ${view.url} – reloads when ${hubDir} changes; Ctrl+C to stop`);
        const stop = () => void view.close().then(() => process.exit(0));
        if (!o.started) {
          process.once('SIGINT', stop);
          process.once('SIGTERM', stop);
        }
        o.started?.(view);
      },
      (e: NodeJS.ErrnoException) => {
        err(`${label} – cannot listen on ${host}:${port}: ${e.code === 'EADDRINUSE' ? 'the port is in use – pass --port <n>' : e.message}`);
        process.exitCode = 1;
      },
    );
    return 0;
  });
}

/** The package version (`canon --version`): package.json sits one folder above src/ and dist/. */
export function packageVersion(): string {
  return (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
}

/** `canon <command> …`: returns the exit code. */
export function main(argv: readonly string[], io: Io = {}): number {
  const [cmd, ...rest] = argv;
  const err = io.err ?? console.error;
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
    (io.log ?? console.log)(packageVersion());
    return 0;
  }
  if (cmd === 'new') return runNew(rest, io);
  if (cmd === 'check') return runCheck(rest, io);
  if (cmd === 'init') return runInit(rest, io);
  if (cmd === 'evidence') return runEvidence(rest, io);
  if (cmd === 'propose') return runPropose(rest, io);
  if (cmd === 'build') return runBuild(rest, io);
  if (cmd === 'view') return runView(rest, io);
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    (io.log ?? console.log)(USAGE);
    return 0;
  }
  err(`canon – ${cmd ? `unknown command "${cmd}"` : 'missing command'}\n${USAGE}`);
  return 2;
}

const invoked = (() => {
  try {
    return !!process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
/** `main` behind a top-level crash wrapper: an exception outside a command's own guard is one stderr line and exit 3, never a stack trace. */
export function runCli(argv: readonly string[], io: Io = {}): number {
  return guarded('canon', io.err ?? console.error, () => main(argv, io));
}

if (invoked) process.exitCode = runCli(process.argv.slice(2));
