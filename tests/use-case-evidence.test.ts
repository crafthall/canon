// Test evidence per use case (#251) on the worked example in tests/fixtures/evidence (README there): one use-cases page,
// four results files of the same suite. Unit tests of the reader and the states, a property test, and the CLI end to
// end in a temporary git repository (a consumer's own test output, read-only).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { formatEvidence, readJUnit, readUseCases, sameRevision, useCaseEvidence, type TestRun } from '../src/index';

const FIX = join(import.meta.dirname, 'fixtures', 'evidence');
const text = (f: string) => readFileSync(join(FIX, f), 'utf8');
const USE_CASES = readUseCases(text('use-cases.md'));
const HERE = '1111111aaaaaaa';
const states = (file: string, rev: string | null = HERE) => Object.fromEntries(useCaseEvidence(USE_CASES, readJUnit(text(file)), rev).useCases.map((e) => [e.id, e.state]));

describe('readJUnit', () => {
  it('reads every test case with its status, identifier and the run revision', () => {
    const run = readJUnit(text('failing.xml'));
    expect(run.revision).toBe(HERE);
    expect(run.tests).toEqual([
      { id: 'tests/sum.e2e.test.ts › UC-DEMO-01 · adds two numbers', status: 'failed' },
      { id: 'tests/sum.e2e.test.ts › UC-DEMO-01 · adds negative numbers', status: 'passed' },
      { id: 'tests/export.e2e.test.ts › UC-DEMO-02 · exports', status: 'failed' },
      { id: 'tests/share.e2e.test.ts › UC-DEMO-03 · shares a link', status: 'passed' },
    ]);
    expect(readJUnit(text('passing.xml')).tests[2].id).toBe('tests/export.e2e.test.ts › UC-DEMO-02 & CSV · exports');
  });

  it('no XML, no test case, no revision: an empty run, never a throw', () => {
    expect(readJUnit('not xml')).toEqual({ tests: [], revision: null });
    expect(readJUnit('<testsuite><testcase name="a"/></testsuite>')).toEqual({ tests: [{ id: 'a', status: 'passed' }], revision: null });
    expect(readJUnit('<!-- <testcase name="x"/> -->')).toEqual({ tests: [], revision: null });
  });
});

describe('the worked example', () => {
  it('passing at this revision: every current use case verified; a planned one is not checked', () => {
    const r = useCaseEvidence(USE_CASES, readJUnit(text('passing.xml')), HERE);
    expect(states('passing.xml')).toEqual({ 'UC-DEMO-01': 'passed', 'UC-DEMO-02': 'passed', 'UC-DEMO-03': 'passed' });
    expect(r.useCases[0].tests).toHaveLength(2);
    expect(r.useCases.flatMap((e) => e.tests).some((t) => t.id.includes('UC-DEMO-010'))).toBe(false);
    expect([r.verified, r.total]).toEqual([3, 3]);
  });

  it('a failing run shows the failures; a passing test next to a failing one does not verify', () => {
    expect(states('failing.xml')).toEqual({ 'UC-DEMO-01': 'failed', 'UC-DEMO-02': 'failed', 'UC-DEMO-03': 'passed' });
  });

  it('skipped, partly skipped and absent tests are told apart', () => {
    expect(states('skipped.xml')).toEqual({ 'UC-DEMO-01': 'skipped', 'UC-DEMO-02': 'partial', 'UC-DEMO-03': 'missing' });
  });

  it('a passing run of an earlier commit is stale, never verified; no revision at all is unknown', () => {
    expect(states('earlier.xml')).toEqual({ 'UC-DEMO-01': 'stale', 'UC-DEMO-02': 'stale', 'UC-DEMO-03': 'stale' });
    expect(states('passing.xml', null)['UC-DEMO-01']).toBe('unknown-revision');
    expect(states('passing.xml', '1111111')['UC-DEMO-01']).toBe('passed');
    expect(states('passing.xml', '111111')['UC-DEMO-01']).toBe('stale');
  });

  it('the text names each state, the tests and the free-text Verified by line when not verified', () => {
    const lines = formatEvidence(useCaseEvidence(USE_CASES, readJUnit(text('skipped.xml')), HERE)).join('\n');
    expect(lines).toContain('UC-DEMO-01 · Add two numbers: skipped – every matching test (1) was skipped');
    expect(lines).toContain('UC-DEMO-02 · Export the result: incomplete – 1 of 2 tests were skipped');
    expect(lines).toContain('UC-DEMO-03 · Share the result: no test names this use case in the results');
    expect(lines).toContain('Verified by (as written): manual check before each release');
    expect(lines).toContain('0 of 3 current use cases verified at this revision.');
    expect(formatEvidence(useCaseEvidence(USE_CASES, readJUnit(text('earlier.xml')), HERE)).join('\n')).toContain('passed at 0000000bbbbb, not at 1111111aaaaa – run the tests on this revision');
  });
});

describe('properties', () => {
  const status = fc.constantFrom('passed', 'failed', 'skipped') as fc.Arbitrary<'passed' | 'failed' | 'skipped'>;
  const run: fc.Arbitrary<TestRun> = fc.record({
    tests: fc.array(fc.record({ id: fc.constantFrom('UC-DEMO-01 a', 'UC-DEMO-02 b', 'UC-DEMO-03 c', 'UC-DEMO-010 d', 'other'), status }), { maxLength: 12 }),
    revision: fc.option(fc.constantFrom(HERE, '0000000bbbbbbb'), { nil: null }),
  });
  it('verified only when every matching test passed at this revision; a failure always wins; deterministic', () => {
    fc.assert(
      fc.property(run, (r) => {
        const rep = useCaseEvidence(USE_CASES, r, HERE);
        return rep.useCases.every((e) => {
          const mine = r.tests.filter((t) => t.id.startsWith(`${e.id} `));
          if (e.tests.length !== mine.length) return false;
          if (mine.some((t) => t.status === 'failed')) return e.state === 'failed';
          const ok = mine.length > 0 && mine.every((t) => t.status === 'passed') && r.revision === HERE;
          return (e.state === 'passed') === ok;
        }) && JSON.stringify(useCaseEvidence(USE_CASES, r, HERE)) === JSON.stringify(rep);
      }),
      { numRuns: 300 },
    );
    expect(sameRevision('ABCDEF1234', 'abcdef1')).toBe(true);
  });
});

describe('canon evidence end to end (a consumer repository with its own test output)', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const CLI = join(import.meta.dirname, '../src/cli.ts');
  const repo = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'canon-evidence-')));
    dirs.push(dir);
    const git = (...a: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    mkdirSync(join(dir, 'docs/crafthall/canon/demo/business-product'), { recursive: true });
    writeFileSync(join(dir, 'docs/crafthall/canon/demo/business-product/use-cases.md'), text('use-cases.md'));
    mkdirSync(join(dir, 'reports'));
    for (const f of readdirSync(FIX).filter((f) => f.endsWith('.xml'))) writeFileSync(join(dir, 'reports', f), text(f));
    git('add', '-A');
    git('commit', '-q', '-m', 'fixture');
    return { dir, head: git('rev-parse', 'HEAD').stdout.trim() };
  };
  const canon = (cwd: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, 'evidence', ...args], { cwd, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it('a passing run of HEAD verifies (exit 0); an earlier commit, a failure or a skip does not (exit 1); nothing is written', () => {
    const { dir, head } = repo();
    const ok = canon(dir, 'demo', '--results', 'reports/passing.xml', '--results-revision', head);
    expect(ok.code, ok.err).toBe(0);
    expect(ok.out).toContain('3 of 3 current use cases verified at this revision.');
    const json = JSON.parse(canon(dir, 'demo', '--results', 'reports/passing.xml', '--results-revision', head, '--json').out);
    expect(json).toMatchObject({ schemaVersion: 1, product: 'demo', revision: head, verified: 3, total: 3 });
    const old = canon(dir, 'demo', '--results', 'reports/earlier.xml');
    expect(old.code).toBe(1);
    expect(old.out).toContain('passed at 0000000bbbbb, not at');
    expect(canon(dir, 'demo', '--results', 'reports/failing.xml', '--results-revision', head).code).toBe(1);
    expect(canon(dir, 'demo', '--results', 'reports/skipped.xml', '--results-revision', head).code).toBe(1);
    expect(spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).stdout).toBe('');
  });

  it('usage errors exit 2: no id, no results, unknown product, no use-cases page, no test case', () => {
    const { dir } = repo();
    expect(canon(dir).code).toBe(2);
    expect(canon(dir, 'demo').err).toContain('missing --results');
    expect(canon(dir, 'nope', '--results', 'reports/passing.xml').err).toContain('has no business-product/use-cases.md');
    writeFileSync(join(dir, 'empty.xml'), '<testsuites/>');
    expect(canon(dir, 'demo', '--results', 'empty.xml').err).toContain('holds no JUnit test case');
    expect(canon(dir, 'demo', '--results', 'missing.xml').err).toContain('no results file');
  });
});
