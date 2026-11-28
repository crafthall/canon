// `upkeep: paused` in the front matter of the hub folder's own README.md (docs/crafthall/canon/README.md, or the legacy
// docs/product-hub/README.md) pauses the upkeep of every page and keeps them (Crafthall HQ ADR-0011).
//   unit      hubUpkeep: missing README / front matter / key → active; active, paused, quoted; an unknown value is a
//             `front-matter` problem of checkHub; the report carries `upkeep` and validates against the schema
//   property  for any value: paused iff the value is `paused`, a problem iff it is not active or paused
//   e2e       canon check and the plugin's check (separate Node processes) print the paused line, in the new and the
//             legacy hub folder, and print nothing more while upkeep is active
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Ajv from 'ajv';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { HUB_DIR, LEGACY_HUB_DIR, UPKEEP_STATES, checkHub, hubReport, hubUpkeep, memorySource, upkeepPausedNotice, type HubReport } from '../src/index';
import { nodeSource } from '../src/node';
import { fixtures } from './fixtures/index';

const LIB = join(import.meta.dirname, '..');
const CLI = join(LIB, 'src', 'cli.ts');
const PLUGIN_HUB = join(LIB, 'plugin', 'scripts', 'hub.mjs');
const SCHEMA = JSON.parse(readFileSync(join(LIB, 'schema', 'hub-check.schema.json'), 'utf8'));
const validate = new Ajv({ allErrors: true }).compile(SCHEMA);
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const ROOT_README = `${HUB_DIR}/README.md`;
const rootReadme = (front: string) => `---\n${front}---\n\n# Product hubs\n`;
const PAUSED_LINE = `Upkeep is paused (upkeep: paused in ${ROOT_README}) – pages are checked but not kept current.`;

describe('hubUpkeep and the report field', () => {
  const at = (files: Record<string, string>) => hubUpkeep(memorySource(files), HUB_DIR);

  it('active when the README, its front matter or the key is missing', () => {
    expect(at({})).toEqual({ upkeep: 'active', file: ROOT_README, problem: null });
    expect(at({ [ROOT_README]: '# Hubs\n' }).upkeep).toBe('active');
    expect(at({ [ROOT_README]: rootReadme('title: Hubs\n') }).upkeep).toBe('active');
  });

  it('reads active and paused, quoted or not, from the hub folder given (legacy folder too)', () => {
    expect(at({ [ROOT_README]: rootReadme('upkeep: active\n') }).upkeep).toBe('active');
    expect(at({ [ROOT_README]: rootReadme('upkeep: paused\n') })).toEqual({ upkeep: 'paused', file: ROOT_README, problem: null });
    expect(at({ [ROOT_README]: rootReadme('upkeep: "paused"\n') }).upkeep).toBe('paused');
    const legacy = hubUpkeep(memorySource({ [`${LEGACY_HUB_DIR}/README.md`]: rootReadme('upkeep: paused\n') }), LEGACY_HUB_DIR);
    expect(legacy).toEqual({ upkeep: 'paused', file: `${LEGACY_HUB_DIR}/README.md`, problem: null });
    expect(upkeepPausedNotice(ROOT_README)).toBe(PAUSED_LINE);
  });

  it('an unknown value is a front-matter problem of the structure check, with the allowed values', () => {
    const files = { [ROOT_README]: rootReadme('upkeep: frozen\n') };
    const problem = { rule: 'front-matter', file: ROOT_README, message: `${ROOT_README}: upkeep "frozen" is not one of active, paused (upkeep: paused pauses the upkeep of every page; remove the key to keep them current)` };
    expect(at(files)).toEqual({ upkeep: 'active', file: ROOT_README, problem });
    expect(checkHub(memorySource(files)).problems).toEqual([problem]);
    const r = hubReport(memorySource(files));
    expect([r.ok, r.upkeep, r.problems]).toEqual([false, 'active', [problem]]);
  });

  it('the report carries upkeep (active on every fixture hub) and a paused report validates against the schema', () => {
    for (const f of fixtures()) {
      expect(hubReport(nodeSource(f.root)).upkeep, f.name).toBe('active');
    }
    const r = hubReport(memorySource({ [ROOT_README]: rootReadme('upkeep: paused\n') }));
    expect(r.upkeep).toBe('paused');
    expect(validate(r), JSON.stringify(validate.errors)).toBe(true);
    expect(SCHEMA.properties.upkeep.enum).toEqual([...UPKEEP_STATES]);
    expect(SCHEMA.required).not.toContain('upkeep');
    const { upkeep: _, ...older } = r;
    expect(validate(older), 'a 0.4.x report without upkeep still validates').toBe(true);
    expect(validate({ ...r, upkeep: 'frozen' })).toBe(false);
  });

  it('property: paused iff the value is "paused"; a problem iff the value is neither active nor paused', () => {
    const value = fc.oneof(fc.constantFrom(...UPKEEP_STATES, 'Paused', 'pause', 'off', ''), fc.stringMatching(/^[a-z-]{1,12}$/));
    fc.assert(
      fc.property(value, (v) => {
        const u = at({ [ROOT_README]: rootReadme(`title: Hubs\nupkeep: ${v}\n`) });
        expect(u.upkeep).toBe(v === 'paused' ? 'paused' : 'active');
        expect(u.problem != null).toBe(!(UPKEEP_STATES as readonly string[]).includes(v));
      }),
      { numRuns: 200 },
    );
  });
});

describe('end to end: canon check and the plugin print the paused line', () => {
  const complete = fixtures().find((f) => f.name === 'complete')!;
  const repo = (legacy = false) => {
    const d = realpathSync(mkdtempSync(join(tmpdir(), 'hub-upkeep-')));
    dirs.push(d);
    cpSync(complete.root, d, { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: d });
    if (legacy) {
      mkdirSync(join(d, 'docs'), { recursive: true });
      renameSync(join(d, HUB_DIR), join(d, LEGACY_HUB_DIR));
    }
    return d;
  };
  const run = (cwd: string, file: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it('while active nothing is printed about upkeep', () => {
    const d = repo();
    writeFileSync(join(d, ROOT_README), rootReadme('upkeep: active\n'));
    expect(run(d, CLI, 'check', '--all').out).not.toMatch(/[Uu]pkeep/);
    expect(run(d, PLUGIN_HUB, 'check').out).not.toMatch(/[Uu]pkeep/);
  });

  it('paused: the line follows the verdict in canon check and in the plugin; the pages are still checked', () => {
    const d = repo();
    writeFileSync(join(d, ROOT_README), rootReadme('upkeep: paused\n'));
    const cli = run(d, CLI, 'check', '--all');
    expect(cli.code).toBe(0);
    expect(cli.out.trimEnd().split('\n')).toEqual([expect.stringMatching(/^canon check – OK /), PAUSED_LINE]);
    const plugin = run(d, PLUGIN_HUB, 'check');
    expect(plugin.code).toBe(0);
    expect(plugin.out.split('\n').slice(0, 2)).toEqual([expect.stringMatching(/^crafthall-canon check – OK, /), PAUSED_LINE]);
    const json = JSON.parse(run(d, CLI, 'check', '--all', '--json').out) as HubReport;
    expect(json.upkeep).toBe('paused');
    expect(json.counts.products).toBe(1);
  });

  it('paused in the legacy docs/product-hub/README.md; an unknown value fails the check (exit 1)', () => {
    const d = repo(true);
    writeFileSync(join(d, LEGACY_HUB_DIR, 'README.md'), rootReadme('upkeep: paused\n'));
    expect(run(d, CLI, 'check', '--all').out).toContain(`Upkeep is paused (upkeep: paused in ${LEGACY_HUB_DIR}/README.md)`);
    writeFileSync(join(d, LEGACY_HUB_DIR, 'README.md'), rootReadme('upkeep: frozen\n'));
    const bad = run(d, CLI, 'check', '--all');
    expect(bad.code).toBe(1);
    expect(bad.err).toContain(`${LEGACY_HUB_DIR}/README.md: upkeep "frozen" is not one of active, paused`);
  });
});
