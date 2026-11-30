/**
 * The Node ports of `canon init`: find Crafthall, run its team check offline, list the repository's files,
 * and the Crafthall Optimize step. Exported from `@crafthall/canon/node`; `runInit` in cli.ts wires them.
 *
 * Crafthall is found, in this order: `--hq <file>` (a host's own copy, e.g. Spark's committed plugin bundle);
 * the installed Claude Code plugin `crafthall` (`$CLAUDE_CONFIG_DIR` or `~/.claude`, `plugins/installed_plugins.json`
 * → its `.mcp.json` entry script; the plugin id before Crafthall's rename, `crafthall-hq`, still counts); `crafthall` or
 * `crafthall-hq` on PATH. None → the step is skipped with a message.
 * It always runs **offline**: every Crafthall setting (key, engine, consent, config folder) is removed from its environment
 * under both its names – `CRAFTHALL_*` since the rename, the older `CRAFTHALL_HQ_*` Crafthall still reads as a fallback – and
 * its config folder is a fresh empty temporary folder, so no sign-in session exists and Crafthall's mode
 * rule (`checkMode`: no session, engine, key or store → offline) picks the local check; a result that does not say
 * `offline: true` is refused. Nothing is sent and nothing is stored.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import type { HqOutcome, OptimizeOutcome } from './init.ts';

/** How long one Crafthall check may take (a hang guard: it reads a few files – Spark's 15 agents take about 2 s, far longer on a loaded machine). */
export const HQ_TIMEOUT_MS = 120_000;

/** Where Crafthall was found: the command to run (`node <script>` or the binary) and how it was found. */
export interface HqLocation {
  command: string;
  args: string[];
  via: 'flag' | 'plugin' | 'path';
  label: string;
}

/** Crafthall's plugin ids, command names and entry scripts: the current name first, then the one before the rename. */
const HQ_NAMES = ['crafthall', 'crafthall-hq'] as const;

/** The plugin's entry script from its `.mcp.json` (`node ${CLAUDE_PLUGIN_ROOT}/scripts/crafthall.mjs mcp`), else scripts/crafthall.mjs or scripts/crafthall-hq.mjs. */
function pluginScript(installPath: string): string | null {
  try {
    const mcp = JSON.parse(readFileSync(join(installPath, '.mcp.json'), 'utf8')) as { mcpServers?: Record<string, { command?: string; args?: string[] }> };
    for (const s of Object.values(mcp.mcpServers || {})) {
      const arg = (s.args || []).find((a) => /\.m?js$/.test(a));
      if (s.command === 'node' && arg) {
        const f = arg.replace('${CLAUDE_PLUGIN_ROOT}', installPath);
        if (existsSync(f)) return f;
      }
    }
  } catch {
    /* no or unreadable .mcp.json: fall through */
  }
  for (const name of HQ_NAMES) {
    const f = join(installPath, 'scripts', `${name}.mjs`);
    if (existsSync(f)) return f;
  }
  return null;
}

/** The skip message when no Crafthall is found. */
const HQ_MISSING = 'Crafthall is not installed (no Claude Code plugin crafthall, no crafthall on PATH, no --hq)';

const asCommand = (file: string): Pick<HqLocation, 'command' | 'args'> => (/\.(m|c)?js$/.test(file) ? { command: process.execPath, args: [file] } : { command: file, args: [] });

/** Finds Crafthall (see the file comment). `flag` = the `--hq` value, resolved against `cwd`. */
export function findHq({ flag = null, env = process.env, cwd = process.cwd() }: { flag?: string | null; env?: NodeJS.ProcessEnv; cwd?: string } = {}): HqLocation | { missing: string } {
  if (flag) {
    const f = resolve(cwd, flag);
    if (!existsSync(f)) return { missing: `--hq ${flag}: no such file` };
    return { ...asCommand(f), via: 'flag', label: flag };
  }
  const claudeDir = env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude');
  try {
    const installed = JSON.parse(readFileSync(join(claudeDir, 'plugins', 'installed_plugins.json'), 'utf8')) as { plugins?: Record<string, { installPath?: string }[]> };
    for (const [key, entries] of Object.entries(installed.plugins || {})) {
      if (!HQ_NAMES.some((name) => key.startsWith(`${name}@`))) continue;
      for (const e of entries || []) {
        const script = e.installPath ? pluginScript(e.installPath) : null;
        if (script) return { ...asCommand(script), via: 'plugin', label: `Claude Code plugin ${key}` };
      }
    }
  } catch {
    /* no plugins file: not installed as a plugin */
  }
  for (const d of (env.PATH || '').split(delimiter).filter(Boolean)) {
    for (const name of HQ_NAMES) {
      const f = join(d, name);
      if (existsSync(f) && statSync(f).isFile()) return { command: f, args: [], via: 'path', label: f };
    }
  }
  return { missing: HQ_MISSING };
}

/** Every setting Crafthall reads starts with this prefix; the older `CRAFTHALL_HQ_*` names start with it too. */
const HQ_SETTING_PREFIX = 'CRAFTHALL_';

/**
 * The environment Crafthall runs in: every Crafthall setting removed, a fresh config folder under both names (no sign-in session →
 * offline). Both names are set because Crafthall reads `CRAFTHALL_CONFIG_DIR` first and an older Crafthall only `CRAFTHALL_HQ_CONFIG_DIR`.
 */
export function offlineHqEnv(env: NodeJS.ProcessEnv, configDir: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!k.startsWith(HQ_SETTING_PREFIX)) out[k] = v;
  out.CRAFTHALL_CONFIG_DIR = configDir;
  out.CRAFTHALL_HQ_CONFIG_DIR = configDir;
  return out;
}

interface HqJson {
  verdict?: unknown;
  exitCode?: unknown;
  offline?: unknown;
  scope?: { hqVersion?: unknown; agents?: unknown };
  result?: { rulesBuild?: unknown; quality?: { findings?: { title?: unknown; evidence?: { file?: unknown; line?: unknown }[] }[] } };
}

/** Reads Crafthall's `--json` answer into an outcome (pure; exported for tests). */
export function hqOutcome(status: number | null, stdout: string, stderr: string): HqOutcome {
  const firstLine = (s: string) => s.split('\n').map((l) => l.trim()).find(Boolean) || '';
  if (status === 3) return { kind: 'nothing-checked', message: firstLine(stderr) || firstLine(stdout) || 'Crafthall found no Claude Code agent team (.claude/agents/*.md) – nothing checked' };
  if (status !== 0 && status !== 1) return { kind: 'failed', message: `Crafthall exited with ${status ?? 'a signal'}${firstLine(stderr) ? `: ${firstLine(stderr)}` : ''}` };
  let j: HqJson;
  try {
    j = JSON.parse(stdout) as HqJson;
  } catch {
    return { kind: 'failed', message: 'Crafthall did not print a JSON result' };
  }
  if (j.offline !== true) return { kind: 'failed', message: 'Crafthall did not run offline' };
  if (typeof j.verdict !== 'string') return { kind: 'failed', message: 'Crafthall printed no verdict' };
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const hints = (j.result?.quality?.findings || []).slice(0, 5).map((f) => {
    const e = (f.evidence || [])[0];
    return `${String(f.title ?? 'hint')}${e?.file ? ` – ${String(e.file)}${e.line != null ? `:${String(e.line)}` : ''}` : ''}`;
  });
  return { kind: 'checked', exitCode: status as 0 | 1, verdict: j.verdict, version: str(j.scope?.hqVersion), rulesBuild: str(j.result?.rulesBuild), agents: typeof j.scope?.agents === 'number' ? j.scope.agents : null, hints };
}

/** Runs the Crafthall agents check on `root`, offline. */
export function runHqOffline(root: string, loc: HqLocation, env: NodeJS.ProcessEnv = process.env): HqOutcome {
  const config = mkdtempSync(join(tmpdir(), 'hub-init-hq-'));
  try {
    const r = spawnSync(loc.command, [...loc.args, root, '--json'], { cwd: root, env: offlineHqEnv(env, config), encoding: 'utf8', timeout: HQ_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'] });
    if (r.error) return { kind: 'failed', message: `could not start Crafthall (${loc.label}): ${r.error.message}` };
    return hqOutcome(r.status, r.stdout, r.stderr);
  } finally {
    rmSync(config, { recursive: true, force: true });
  }
}

/** Repo-relative files: `git ls-files` (tracked + untracked, not ignored); without git a walk that skips .git and node_modules. */
export function listRepoFiles(root: string): string[] {
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
    return out.split('\0').filter(Boolean);
  } catch {
    const out: string[] = [];
    const walk = (rel: string) => {
      for (const name of readdirSync(join(root, rel))) {
        if (name === '.git' || name === 'node_modules') continue;
        const p = rel ? `${rel}/${name}` : name;
        if (statSync(join(root, p)).isDirectory()) walk(p);
        else out.push(p);
        if (out.length > 10_000) return;
      }
    };
    walk('');
    return out;
  }
}

/**
 * The Crafthall Optimize step. Optimize (`apps/optimize`, CLI `crafthall-optimize`) has no free, offline baseline
 * command today: its `compare` measures with paid model runs and `import-usage` needs the user's own `/usage` rows,
 * so the init never runs it and says so.
 */
export const OPTIMIZE_NOTE = 'Crafthall Optimize has no free, offline baseline command yet (its compare makes paid model runs); record the baseline with Optimize once the product has tasks to measure';
export const nodeOptimize = (): OptimizeOutcome => ({ kind: 'missing', note: OPTIMIZE_NOTE });
