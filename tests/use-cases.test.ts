import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CHECK_RULES, allowedFile, checkConsistency, featureUseCases, readUseCases, useCaseProblems, type UseCaseFeature } from '../src/index';

const uc = (id: string, { status = 'current', features = [] as string[], verified = 'tests/e2e/x.test.ts' } = {}) =>
  [`## ${id} · Title of ${id}`, '', `- **Status:** ${status}`, '- **Actor:** A builder', '- **Goal:** Something', `- **Features:** ${features.map((f) => `[${f}](features/${f}.md)`).join(', ')}`, ...(verified ? [`- **Verified by:** ${verified}`] : []), ''].join('\n');
const feature = (slug: string, useCases: string[] | null, status = 'built'): UseCaseFeature => ({ slug, status, useCases });

describe('readUseCases', () => {
  it('reads id, title, status, fields and feature links; skips other headings and fenced code', () => {
    const text = ['---', 'page: use-cases', '---', '# Use cases', '', '## How to read this', '- **Status:** ignored', '', uc('UC-HQ-01', { features: ['scan', 'map'] }), '```', '## UC-HQ-09 · inside a fence', '```', uc('UC-HQ-02', { status: 'planned', verified: '' })].join('\n');
    const read = readUseCases(text);
    expect(read.map((u) => [u.id, u.title, u.status, u.features])).toEqual([
      ['UC-HQ-01', 'Title of UC-HQ-01', 'current', ['scan', 'map']],
      ['UC-HQ-02', 'Title of UC-HQ-02', 'planned', []],
    ]);
    expect(read[0].fields['verified by']).toBe('tests/e2e/x.test.ts');
    expect(read[0].fields.actor).toBe('A builder');
  });

  it('accepts the separators · – - : after the id', () => {
    expect(readUseCases('## UC-A-01 – a\n## UC-A-02 - b\n## UC-A-03: c\n## UC-A-04 · d').map((u) => u.id)).toEqual(['UC-A-01', 'UC-A-02', 'UC-A-03', 'UC-A-04']);
  });
});

describe('featureUseCases', () => {
  it('parses the front matter value', () => {
    expect(featureUseCases(undefined)).toBeNull();
    expect(featureUseCases('[]')).toEqual([]);
    expect(featureUseCases('[UC-HQ-01, UC-HQ-02]')).toEqual(['UC-HQ-01', 'UC-HQ-02']);
    expect(featureUseCases('UC-HQ-01')).toEqual(['UC-HQ-01']);
  });
});

describe('useCaseProblems', () => {
  it('agreeing page and features → no problem; [] marks a supporting capability', () => {
    const ucs = readUseCases(uc('UC-HQ-01', { features: ['scan'] }));
    expect(useCaseProblems(ucs, [feature('scan', ['UC-HQ-01']), feature('engine', []), feature('idea', null, 'specified')])).toEqual([]);
  });

  it('reports each disagreement', () => {
    const ucs = readUseCases([uc('UC-HQ-01', { features: ['scan', 'map'] }), uc('UC-HQ-01'), uc('UC-HQ-02', { status: 'live' }), uc('UC-HQ-03', { verified: '' }), uc('UC-HQ-04', { status: 'retired' })].join('\n'));
    const messages = useCaseProblems(ucs, [feature('scan', ['UC-HQ-01', 'UC-HQ-99']), feature('report', ['UC-HQ-01', 'UC-HQ-04']), feature('loose', null), feature('old', ['UC-HQ-04'], 'removed')]).map((p) => `${p.file}: ${p.message}`);
    expect(messages).toEqual([
      'business-product/use-cases.md: UC-HQ-01 is defined twice (lines 1 and 9) – an id is never reused',
      'business-product/use-cases.md: UC-HQ-02: status "live" – use one of current, planned, deferred, retired',
      'business-product/features/scan.md: use case UC-HQ-99 is not in business-product/use-cases.md',
      'business-product/features/report.md: use case UC-HQ-04 is retired – name the use case that replaced it',
      'business-product/features/loose.md: feature "built" names no use case – add `use-cases: [<id>]` (ids in business-product/use-cases.md), or `use-cases: []` for a supporting capability',
      'business-product/use-cases.md: UC-HQ-01: features name it but its Features line does not link them: report',
      'business-product/use-cases.md: UC-HQ-01: Features line links map, whose front matter does not name UC-HQ-01',
      'business-product/use-cases.md: UC-HQ-03: current use case without a feature',
      'business-product/use-cases.md: UC-HQ-03: current use case without a "Verified by" line (the test that shows a user can do it)',
      'business-product/use-cases.md: UC-HQ-04: features name it but its Features line does not link them: old, report',
    ]);
  });

  it('property: a page generated from the features front matter always agrees with them', () => {
    const slug = fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/);
    fc.assert(
      fc.property(fc.uniqueArray(slug, { minLength: 1, maxLength: 8 }), fc.integer({ min: 1, max: 6 }), fc.infiniteStream(fc.nat()), (slugs, n, picks) => {
        const ids = Array.from({ length: n }, (_, i) => `UC-T-${String(i + 1).padStart(2, '0')}`);
        const it = picks[Symbol.iterator]();
        const features = slugs.map((s) => feature(s, ids.filter(() => (it.next().value as number) % 2 === 0)));
        const text = ids.map((id) => uc(id, { status: features.some((f) => f.useCases?.includes(id)) ? 'current' : 'planned', features: features.filter((f) => f.useCases?.includes(id)).map((f) => f.slug) })).join('\n');
        expect(useCaseProblems(readUseCases(text), features)).toEqual([]);
      }),
    );
  });

  it('property: dropping one feature link from the page is always reported', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.stringMatching(/^[a-z][a-z0-9]{0,6}$/), { minLength: 1, maxLength: 6 }), fc.nat(), (slugs, k) => {
        const dropped = slugs[k % slugs.length];
        const text = uc('UC-T-01', { features: slugs.filter((s) => s !== dropped) });
        const problems = useCaseProblems(readUseCases(text), slugs.map((s) => feature(s, ['UC-T-01'])));
        expect(problems.some((p) => p.message.includes(`do not link them: ${dropped}`) || p.message.endsWith(`does not link them: ${dropped}`))).toBe(true);
      }),
    );
  });
});

describe('use-case rule in checkConsistency', () => {
  const fm = (page: string, extra = '') => `---\nproduct: demo\npage: ${page}\nstatus: current\nupdated: 2026-11-30\n${extra}---\n`;
  const run = (files: Record<string, string>) => checkConsistency('demo', new Set(Object.keys(files)), { read: (f) => files[f], appTags: () => null });
  const base = {
    'README.md': fm('hub-index').replace('status: current', 'status: idea'),
    'business-product/features/README.md': fm('feature-catalog') + '| Feature | Status | Doc |\n|---|---|---|\n| Scan | built | [scan](scan.md) |\n',
  };

  it('is a known rule and the page is in the layout', () => {
    expect(CHECK_RULES).toContain('use-case');
    expect(allowedFile('business-product/use-cases.md')).toBe(true);
  });

  it('runs only when the hub has use-cases.md', () => {
    const files = { ...base, 'business-product/features/scan.md': fm('feature').replace('status: current', 'status: built') };
    expect(run(files).filter((p) => p.rule === 'use-case')).toEqual([]);
    const withPage = { ...files, 'business-product/use-cases.md': fm('use-cases') + '\n# Use cases\n\n' + uc('UC-D-01') };
    expect(run(withPage).filter((p) => p.rule === 'use-case').map((p) => p.message)).toEqual([
      'docs/crafthall/canon/demo/business-product/features/scan.md: feature "built" names no use case – add `use-cases: [<id>]` (ids in business-product/use-cases.md), or `use-cases: []` for a supporting capability',
      'docs/crafthall/canon/demo/business-product/use-cases.md: UC-D-01: current use case without a feature',
    ]);
    const linked = { ...withPage, 'business-product/features/scan.md': fm('feature', 'use-cases: [UC-D-01]\n').replace('status: current', 'status: built'), 'business-product/use-cases.md': fm('use-cases') + '\n' + uc('UC-D-01', { features: ['scan'] }) };
    expect(run(linked).filter((p) => p.rule === 'use-case')).toEqual([]);
  });
});
