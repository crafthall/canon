// The hub as one static HTML file (#223, Canon part). On the `complete` fixture: the page lists every feature and
// decision of the `--json` report and the changelog (differential against hubReport). It opens offline: no script, no
// external URL, no link or image tag. Every page text is escaped. End to end: `canon build` in a git repository
// writes the file and changes nothing else.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { changelogLines, escapeHtml, hubReport, memorySource, renderStaticHub, staticHub, type StaticHub } from '../src/index';
import { nodeSource } from '../src/node';

const COMPLETE = join(import.meta.dirname, 'fixtures/hubs/complete');
const TODAY = '2026-11-26';

describe('the static page on the complete fixture', () => {
  const source = nodeSource(COMPLETE);
  const model = staticHub(source, { only: 'acme-ledger', today: TODAY, generated: TODAY });
  const html = renderStaticHub(model);

  it('lists every feature and decision of the --json report, and the changelog', () => {
    const report = hubReport(source, { only: 'acme-ledger', today: TODAY });
    const p = report.products[0];
    expect(p.features.length).toBeGreaterThan(0);
    expect(p.adrs.length).toBeGreaterThan(0);
    for (const f of p.features) {
      expect(html).toContain(escapeHtml(f.title));
      expect(html).toContain(`id="acme-ledger-feature-${f.slug}"`);
    }
    for (const a of p.adrs) expect(html).toContain(escapeHtml(a.title));
    expect(html).toContain('Hub reviewed after the first import release.');
    expect(html).toContain('Reads a bank&#39;s CSV export and turns each line into a ledger entry.');
    expect(html).toContain('<span class="chip">built</span>');
  });

  it('opens offline: no script, no external resource, inline CSS only', () => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).not.toMatch(/<script|<link|<img|<iframe|src=|url\(|@import|https?:\/\//i);
  });
});

describe('pure parts', () => {
  it('changelogLines: the bullets of the Changelog section only', () => {
    expect(changelogLines('# A\n\n## Changelog\n\n- 2026-01-02 – b\n* 2026-01-01 – a\n\n## Next\n- not this')).toEqual(['2026-01-02 – b', '2026-01-01 – a']);
    expect(changelogLines(null)).toEqual([]);
  });

  it('property: any text in the hub is escaped – no tag from a page reaches the HTML', () => {
    const evil = fc.string({ minLength: 1, maxLength: 40 }).map((s) => `${s}<script>x</script>"'&`);
    fc.assert(
      fc.property(evil, evil, evil, (name, title, line) => {
        const h: StaticHub = { hubDir: 'docs', generated: TODAY, problems: 0, products: [{ id: 'p', name, pitch: line, stage: null, completeness: null, features: [{ slug: 's', title, status: 'built', updated: null, summary: line }], decisions: [{ label: 'ADR-1', title, status: 'accepted', date: null }], changelog: [line] }] };
        const out = renderStaticHub(h);
        return !out.includes('<script>') && !/<[a-z]+[^>]*\son\w+=/i.test(out);
      }),
      { numRuns: 200 },
    );
  });

  it('a hub with no product folder gives a page with no product (the CLI refuses it)', () => {
    expect(staticHub(memorySource({}), { generated: TODAY }).products).toEqual([]);
  });
});

describe('canon build end to end', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const CLI = join(import.meta.dirname, '../src/cli.ts');
  const repo = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'canon-build-')));
    dirs.push(dir);
    cpSync(COMPLETE, dir, { recursive: true });
    const git = (...a: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-q', '-m', 'fixture');
    return { dir, git };
  };
  const canon = (cwd: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, 'build', ...args], { cwd, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it('writes one file and nothing else; --all names every product; usage errors exit 2', () => {
    const { dir, git } = repo();
    const r = canon(dir, 'acme-ledger', '--out', 'site/hub.html', '--today', TODAY);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toMatch(/wrote .*site\/hub\.html \(1 product, 2 features, 1 decisions\)/);
    const html = readFileSync(join(dir, 'site/hub.html'), 'utf8');
    expect(html).toContain('Ledger import');
    expect(git('status', '--porcelain').stdout.trim()).toBe('?? site/');
    expect(canon(dir, '--all', '--today', TODAY).code).toBe(0);
    expect(existsSync(join(dir, 'canon-hub.html'))).toBe(true);
    expect(canon(dir).code).toBe(2);
    expect(canon(dir, 'nope').code).toBe(2);
    expect(canon(dir, 'acme-ledger', '--all').code).toBe(2);
  });
});
