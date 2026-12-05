// Agents beyond Claude Code (#222). Unit tests of the plans: AGENTS.md, the portable skill and the Cursor rule are
// added and never overwritten, and `claude` alone plans exactly as before. A differential check confirms every
// generated file names the same hub layout and check command as the Claude Code block. End to end: `canon init demo
// --agents codex,cursor --no-hq` in a clean git repository writes the files for Codex and Cursor, and `canon check`
// stays green.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { AGENTS_FILE, AGENT_RULES_START, CURSOR_RULE_FILE, PORTABLE_SKILL_FILE, agentRulesSnippet, cursorRule, memorySource, parseAgentTools, planAgentFiles, planAgentRules, portableSkill } from '../src/index';

/** The hub layout every agent file must name: the hub folder, the feature page and list, the changelog line, the escape, the check. */
const LAYOUT = (hubDir: string, check: string) => [`${hubDir}/<id>/`, 'business-product/features/<slug>.md', 'business-product/features/README.md', '- YYYY-MM-DD – what changed – <issue or PR>', 'no product doc change: <reason>', check, 'status: draft'];

describe('planAgentFiles', () => {
  it('claude alone plans exactly as planAgentRules (no change for existing users)', () => {
    for (const files of [{}, { 'AGENTS.md': '# Agents\n' }, { 'CLAUDE.md': 'x' }] as Record<string, string>[]) {
      const src = memorySource(files);
      expect(planAgentFiles(src, ['claude'])).toEqual([planAgentRules(src)]);
    }
  });

  it('codex and cursor: CLAUDE.md block, AGENTS.md block, the portable skill and the Cursor rule', () => {
    const plans = planAgentFiles(memorySource({}), ['claude', 'codex', 'cursor']);
    expect(plans.map((p) => [p.file, p.action])).toEqual([
      ['CLAUDE.md', 'create'],
      [AGENTS_FILE, 'create'],
      [PORTABLE_SKILL_FILE, 'create'],
      [CURSOR_RULE_FILE, 'create'],
    ]);
    expect(planAgentFiles(memorySource({}), ['codex']).map((p) => p.file)).toEqual([AGENTS_FILE, PORTABLE_SKILL_FILE]);
  });

  it('never overwrites: an AGENTS.md without the block gets it appended, files already there are left as they are', () => {
    const src = memorySource({ 'AGENTS.md': '# Our agents\nBe nice.', [PORTABLE_SKILL_FILE]: 'mine', [CURSOR_RULE_FILE]: 'mine too' });
    const plans = planAgentFiles(src, ['codex', 'cursor']);
    expect(plans[0]).toMatchObject({ file: AGENTS_FILE, action: 'append' });
    expect(plans[0].text.startsWith('# Our agents\nBe nice.\n\n')).toBe(true);
    expect(plans.slice(1).map((p) => [p.action, p.text])).toEqual([['present', 'mine'], ['present', 'mine too']]);
    const again = memorySource({ 'AGENTS.md': plans[0].text });
    expect(planAgentFiles(again, ['codex'])[0].action).toBe('present');
  });

  it('only AGENTS.md exists and claude is chosen with codex: the block goes there once', () => {
    const plans = planAgentFiles(memorySource({ 'AGENTS.md': '# A\n' }), ['claude', 'codex']);
    expect(plans.filter((p) => p.file === AGENTS_FILE)).toHaveLength(1);
    expect(plans.some((p) => p.file === 'CLAUDE.md')).toBe(false);
  });

  it('differential: every generated file names the same hub layout and check command as the Claude Code block', () => {
    for (const o of [{}, { hubDir: 'docs/hubs', checkCommand: 'npm run docs:check' }]) {
      const hubDir = o.hubDir ?? 'docs/crafthall/canon';
      const check = o.checkCommand ?? 'canon check --all';
      const block = agentRulesSnippet(o);
      for (const want of LAYOUT(hubDir, check)) {
        expect(block, want).toContain(want);
        expect(portableSkill(o), want).toContain(want);
      }
      expect(cursorRule(o)).toContain(`${hubDir}/<id>/`);
      expect(cursorRule(o)).toContain(check);
      expect(cursorRule(o)).toContain(`@${AGENTS_FILE}`);
      expect(portableSkill(o)).toMatch(/^---\nname: canon-upkeep\ndescription: .{20,300}\n---\n/);
    }
  });

  it('parseAgentTools: a comma list, all, and unknown names', () => {
    expect(parseAgentTools('codex, Cursor')).toEqual({ tools: ['codex', 'cursor'], unknown: [] });
    expect(parseAgentTools('all').tools).toEqual(['claude', 'codex', 'cursor', 'copilot', 'opencode']);
    expect(parseAgentTools('codex,vim').unknown).toEqual(['vim']);
  });
});

describe('canon init --agents end to end', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const CLI = join(import.meta.dirname, '../src/cli.ts');
  const repo = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'canon-agents-')));
    dirs.push(dir);
    spawnSync('git', ['init', '-q'], { cwd: dir });
    return dir;
  };
  const canon = (cwd: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it('writes the files for Codex and Cursor next to CLAUDE.md; the hub check stays green; a second run changes nothing', () => {
    const dir = repo();
    const r = canon(dir, 'init', 'demo', '--stage', 'idea', '--agents', 'claude,codex,cursor', '--no-hq');
    expect(r.code, r.out + r.err).toBe(0);
    expect(r.out).toContain('wrote the Canon agent rules for claude, codex, cursor (4 file(s))');
    for (const f of ['CLAUDE.md', AGENTS_FILE, PORTABLE_SKILL_FILE, CURSOR_RULE_FILE]) expect(existsSync(join(dir, f)), f).toBe(true);
    const agents = readFileSync(join(dir, AGENTS_FILE), 'utf8');
    expect(agents).toContain(AGENT_RULES_START);
    expect(agents).toBe(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'));
    expect(readFileSync(join(dir, PORTABLE_SKILL_FILE), 'utf8')).toBe(portableSkill());
    expect(canon(dir, 'check', '--all').code).toBe(0);
    const before = Object.fromEntries(['CLAUDE.md', AGENTS_FILE, PORTABLE_SKILL_FILE, CURSOR_RULE_FILE].map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
    writeFileSync(join(dir, PORTABLE_SKILL_FILE), `${before[PORTABLE_SKILL_FILE]}\nOur own note.\n`);
    canon(dir, 'init', 'second', '--stage', 'idea', '--agents', 'codex,cursor', '--no-hq');
    expect(readFileSync(join(dir, PORTABLE_SKILL_FILE), 'utf8')).toContain('Our own note.');
    expect(readFileSync(join(dir, AGENTS_FILE), 'utf8')).toBe(before[AGENTS_FILE]);
  });

  it('without --agents nothing but CLAUDE.md, as before; an unknown tool is a usage error', () => {
    const dir = repo();
    expect(canon(dir, 'init', 'demo', '--stage', 'idea', '--no-hq').code).toBe(0);
    expect(existsSync(join(dir, AGENTS_FILE))).toBe(false);
    expect(existsSync(join(dir, '.agents'))).toBe(false);
    const bad = canon(dir, 'init', 'x', '--agents', 'codex,vim', '--no-hq');
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('not vim');
  });
});
