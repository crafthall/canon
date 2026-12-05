// "Update the docs from this change" (#219). Unit tests of the proposal on an in-memory hub, a property check of the
// diff against `git apply` itself, and the flow end to end on the `complete` fixture repository: a feature change
// gives a proposal, and once applied (`git apply` of the printed diff, or `--write`) the change-coupled check passes
// and `canon check` stays green.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { addChangelogLine, checkChangeCoupled, filesAfter, memorySource, proposeDocUpdate, unifiedDiff } from '../src/index';

const HUB = 'docs/crafthall/canon/shop';
const page = (status: string, extra = '') => `---\nproduct: shop\npage: feature\nstatus: ${status}\nupdated: 2026-01-01\n---\n\n# Checkout\n\n## How it works\n\nEntry: \`libs/shop/src/pay.ts\`.\n${extra}`;
const SRC = {
  [`${HUB}/README.md`]: '# Shop\n\n## Status\n\n| a | b |\n|---|---|\n\n## Changelog\n\n- 2026-01-01 – Hub created.\n',
  [`${HUB}/business-product/features/README.md`]: '# Catalog\n\n| Feature | Status | Doc |\n|---|---|---|\n| Checkout | building | [checkout](checkout.md) |\n| Search | built | [search](search.md) |\n',
  [`${HUB}/business-product/features/checkout.md`]: page('built'),
  [`${HUB}/business-product/features/search.md`]: page('built').replace('pay.ts', 'find.ts').replace('# Checkout', '# Search'),
  [`${HUB}/business-product/features/candidates.md`]: '# Candidates\n',
};
const PROJECTS = [{ dir: 'libs/shop', product: 'shop' }];
const propose = (files: string[], extra: Partial<Parameters<typeof proposeDocUpdate>[0]> = {}) => proposeDocUpdate({ files, projects: PROJECTS, source: memorySource(SRC), today: '2026-12-05', summary: 'Pay by card', ref: '#7', ...extra });

describe('proposeDocUpdate', () => {
  it('finds the feature page that names the changed path; proposes the page, the catalog status and the hub changelog', () => {
    const p = propose(['libs/shop/src/pay.ts']);
    expect(p.products).toEqual([{ product: 'shop', features: ['checkout'], matchedBy: ['checkout: names libs/shop/src/pay.ts'], ask: null }]);
    expect(p.deltas.map((d) => d.file)).toEqual([`${HUB}/business-product/features/checkout.md`, `${HUB}/business-product/features/README.md`, `${HUB}/README.md`]);
    const [feature, catalog, readme] = p.deltas.map((d) => d.after);
    expect(feature).toContain('updated: 2026-12-05');
    expect(feature).toMatch(/## Changelog\n\n- 2026-12-05 – Pay by card – #7\n$/);
    expect(catalog).toContain('| Checkout | built | [checkout](checkout.md) |');
    expect(readme).toContain('## Changelog\n\n- 2026-12-05 – Pay by card – #7\n- 2026-01-01 – Hub created.');
    expect(checkChangeCoupled({ files: filesAfter(['libs/shop/src/pay.ts'], p), projects: PROJECTS }).ok).toBe(true);
  });

  it('the slug in a changed path counts too; no match asks for --feature and proposes nothing', () => {
    expect(propose(['libs/shop/src/search/index.ts']).products[0].features).toEqual(['search']);
    const none = propose(['libs/shop/src/util.ts']);
    expect(none.deltas).toEqual([]);
    expect(none.products[0].ask).toContain('give --feature <slug> (one of checkout, search)');
    expect(propose(['libs/shop/src/util.ts'], { features: ['search'] }).products[0]).toMatchObject({ features: ['search'], matchedBy: ['search: --feature'] });
  });

  it('nothing to propose for docs-only changes, code outside tagged projects, or a change that already updated its docs', () => {
    expect(propose(['README.md', 'libs/other/x.ts']).deltas).toEqual([]);
    const done = propose(['libs/shop/src/pay.ts', `${HUB}/business-product/features/checkout.md`, `${HUB}/README.md`]);
    expect(done.coupling.ok).toBe(true);
    expect(done.deltas).toEqual([]);
  });

  it('addChangelogLine: newest first under an existing heading, a new section otherwise', () => {
    expect(addChangelogLine('# A\n\n## Changelog\n\n- old\n', '- new')).toBe('# A\n\n## Changelog\n\n- new\n- old\n');
    expect(addChangelogLine('# A\n\nText.\n\n', '- new')).toBe('# A\n\nText.\n\n## Changelog\n\n- new\n');
    expect(addChangelogLine('## Changelog\n- old', '- new')).toBe('## Changelog\n\n- new\n- old');
  });
});

describe('unifiedDiff against git apply', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  it('property: git apply of the diff turns the old text into the new one', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'canon-diff-')));
    dirs.push(dir);
    spawnSync('git', ['init', '-q'], { cwd: dir });
    const line = fc.constantFrom('a', 'b', 'c', '', '- x', '## H');
    fc.assert(
      fc.property(fc.array(line, { minLength: 1, maxLength: 14 }), fc.array(line, { minLength: 1, maxLength: 14 }), (a, b) => {
        const before = `${a.join('\n')}${a.length % 2 ? '\n' : ''}`;
        const after = `${b.join('\n')}${b.length % 3 ? '\n' : ''}`;
        if (before === after) return true;
        writeFileSync(join(dir, 'f.md'), before);
        writeFileSync(join(dir, 'p.diff'), unifiedDiff('f.md', before, after));
        const r = spawnSync('git', ['apply', 'p.diff'], { cwd: dir, encoding: 'utf8' });
        return r.status === 0 && readFileSync(join(dir, 'f.md'), 'utf8') === after;
      }),
      { numRuns: 80 },
    );
  });
});

describe('canon propose end to end on the complete fixture repository', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const CLI = join(import.meta.dirname, '../src/cli.ts');
  const FEATURES = 'docs/crafthall/canon/acme-ledger/business-product/features';
  const repo = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'canon-propose-')));
    dirs.push(dir);
    cpSync(join(import.meta.dirname, 'fixtures/hubs/complete'), dir, { recursive: true });
    const git = (...a: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-q', '-m', 'fixture');
    return { dir, git };
  };
  const add = (dir: string, file: string, text = 'export const x = 1;\n') => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const canon = (cwd: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it('a feature change: the proposal writes nothing; git apply of its diff makes the change coupled and the hub check passes', () => {
    const { dir, git } = repo();
    add(dir, 'apps/acme-ledger-web/src/ledger-import.ts');
    const shown = canon(dir, 'propose', '--summary', 'Import reads semicolon CSV', '--ref', '#7', '--today', '2026-12-05');
    expect(shown.code, shown.err).toBe(0);
    expect(shown.out).toContain('acme-ledger: 1 code file(s) changed – proposing features/ledger-import.md (ledger-import: slug in apps/acme-ledger-web/src/ledger-import.ts)');
    expect(git('status', '--porcelain').stdout.trim()).toBe('?? apps/acme-ledger-web/src/');
    const json = JSON.parse(canon(dir, 'propose', '--summary', 'Import reads semicolon CSV', '--ref', '#7', '--today', '2026-12-05', '--json').out);
    expect(json.coupling.ok).toBe(false);
    writeFileSync(join(dir, 'proposal.diff'), json.deltas.map((d: { diff: string }) => d.diff).join(''));
    const applied = git('apply', 'proposal.diff');
    expect(applied.status, applied.stderr).toBe(0);
    rmSync(join(dir, 'proposal.diff'));
    expect(readFileSync(join(dir, FEATURES, 'ledger-import.md'), 'utf8')).toContain('- 2026-12-05 – Import reads semicolon CSV – #7');
    const again = canon(dir, 'propose', '--today', '2026-12-05');
    expect(again.out).toContain('acme-ledger: docs already updated in this change');
    expect(canon(dir, 'check', 'acme-ledger', '--today', '2026-12-05').code).toBe(0);
  });

  it('no feature names the change: exit 1 with the ask; --feature with --write writes it and the re-run check passes', () => {
    const { dir } = repo();
    add(dir, 'apps/acme-ledger-web/src/util.ts');
    const ask = canon(dir, 'propose', '--summary', 'Rounding helper', '--today', '2026-12-05');
    expect(ask.code).toBe(1);
    expect(ask.out).toContain('give --feature <slug> (one of ledger-import, tax-export)');
    const w = canon(dir, 'propose', '--summary', 'Rounding helper for tax totals', '--feature', 'tax-export', '--write', '--today', '2026-12-05');
    expect(w.code, w.out + w.err).toBe(0);
    expect(w.out).toContain(`wrote ${FEATURES}/tax-export.md`);
    expect(w.out).toContain('Change-coupled check: OK');
    expect(canon(dir, 'check', 'acme-ledger', '--today', '2026-12-05').code).toBe(0);
  });

  it('usage errors exit 2', () => {
    const { dir } = repo();
    expect(canon(dir, 'propose', '--today', 'soon').code).toBe(2);
    expect(canon(dir, 'propose', 'extra').code).toBe(2);
    expect(canon(dir, 'propose', '--base', 'no-such-ref').code).toBe(2);
  });
});
