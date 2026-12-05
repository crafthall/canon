/**
 * Test evidence for use cases (issue #251): which current use case has a passing test for the revision under review.
 * The input is a local test-result file from an existing test run (JUnit XML) and the commit that run tested. A test
 * belongs to a use case when the use case id is a whole word of its identifier (`classname` and `name`, for example
 * `UC-HQ-01 · the dashboard opens`). For each current use case, the result is one of:
 *   - passed: every matching test passed, and the run tested this revision;
 *   - failed: at least one matching test failed or errored;
 *   - skipped: all matching tests were skipped;
 *   - partial: some matching tests passed, others were skipped;
 *   - missing: no test names the use case;
 *   - stale: the tests passed, but the run tested another commit;
 *   - unknown-revision: the tests passed, but the run names no commit, so "this revision" cannot be shown.
 * Only `passed` counts as verified for the current revision. The result says which tests passed; it does not judge
 * their assertions. A free-text "Verified by" line stays valid and is shown as is: this file adds evidence and never
 * replaces the line. Pure: no file access, no clock; the caller reads the files and the current commit.
 */
import type { UseCase } from './use-cases.ts';

export type TestStatus = 'passed' | 'failed' | 'skipped';

export interface TestResult {
  /** The test's identifier: `classname` and `name` joined with " › " (the name alone without a classname). */
  id: string;
  status: TestStatus;
}

export interface TestRun {
  tests: TestResult[];
  /** The commit the run tested, from `--results-revision` or the XML's `revision` attribute; null when unknown. */
  revision: string | null;
}

const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decode(m[2] ?? m[3] ?? '') : null;
};

/**
 * The test cases of a JUnit XML file (the format most runners write: Vitest, Jest, pytest, Gradle, Go's gotestsum).
 * A `<failure>` or `<error>` child is a failure; a `<skipped>` child is a skip; otherwise it passed. The run's
 * revision is the `revision` attribute of the root `<testsuites>` or the first `<testsuite>`, when there is one.
 * Not XML or no test case → an empty list (the caller says so).
 */
export function readJUnit(xml: string): TestRun {
  const tests: TestResult[] = [];
  const text = String(xml ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const tag = m[1];
    const body = m[3] ?? '';
    const name = attr(tag, 'name') ?? '';
    const cls = attr(tag, 'classname');
    const status: TestStatus = /<(failure|error)\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed';
    tests.push({ id: cls ? `${cls} › ${name}` : name, status });
  }
  const root = /<testsuites?\b([^>]*)>/.exec(text)?.[1] ?? '';
  const revision = attr(root, 'revision');
  return { tests, revision: revision && revision.trim() ? revision.trim() : null };
}

export type EvidenceState = 'passed' | 'failed' | 'skipped' | 'partial' | 'missing' | 'stale' | 'unknown-revision';

export interface UseCaseEvidence {
  id: string;
  title: string;
  state: EvidenceState;
  /** The matching tests, in file order. */
  tests: TestResult[];
  /** The commit the run tested (null when unknown). */
  revision: string | null;
  /** The use case's own "Verified by" line, as written. */
  verifiedBy: string;
}

export interface EvidenceReport {
  /** The commit under review (null when the caller does not know it). */
  revision: string | null;
  runRevision: string | null;
  useCases: UseCaseEvidence[];
  /** Current use cases whose evidence is `passed` for this revision. */
  verified: number;
  /** Current use cases checked. */
  total: number;
}

const idPattern = (id: string) => new RegExp(`(?:^|[^A-Za-z0-9-])${id.replace(/[-]/g, '\\-')}(?![A-Za-z0-9]|-\\d)`);

/** Same commit: equal, or one is a prefix of the other of at least 7 characters (a short and a full SHA). */
export const sameRevision = (a: string, b: string): boolean => {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (x === y) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  return s.length >= 7 && l.startsWith(s);
};

/** The evidence of every current use case. `revision`: the commit under review (null = unknown). */
export function useCaseEvidence(useCases: readonly UseCase[], run: TestRun, revision: string | null): EvidenceReport {
  const rows: UseCaseEvidence[] = useCases
    .filter((uc) => uc.status === 'current')
    .map((uc) => {
      const re = idPattern(uc.id);
      const tests = run.tests.filter((t) => re.test(t.id));
      const skipped = tests.filter((t) => t.status === 'skipped').length;
      let state: EvidenceState;
      if (!tests.length) state = 'missing';
      else if (tests.some((t) => t.status === 'failed')) state = 'failed';
      else if (skipped === tests.length) state = 'skipped';
      else if (skipped) state = 'partial';
      else if (!run.revision || !revision) state = 'unknown-revision';
      else state = sameRevision(run.revision, revision) ? 'passed' : 'stale';
      return { id: uc.id, title: uc.title, state, tests, revision: run.revision, verifiedBy: uc.fields['verified by'] ?? '' };
    });
  return { revision, runRevision: run.revision, useCases: rows, verified: rows.filter((r) => r.state === 'passed').length, total: rows.length };
}

const short = (r: string | null) => (r ? r.slice(0, 12) : 'unknown');

const SAY: Record<EvidenceState, (e: UseCaseEvidence, at: string | null) => string> = {
  passed: (e, at) => `passed at ${short(at)} – ${e.tests.length} test${e.tests.length === 1 ? '' : 's'}`,
  failed: (e) => `failed – ${e.tests.filter((t) => t.status === 'failed').length} of ${e.tests.length} test${e.tests.length === 1 ? '' : 's'} failed`,
  skipped: (e) => `skipped – every matching test (${e.tests.length}) was skipped`,
  partial: (e) => `incomplete – ${e.tests.filter((t) => t.status === 'skipped').length} of ${e.tests.length} tests were skipped`,
  missing: () => 'no test names this use case in the results',
  stale: (e, at) => `passed at ${short(e.revision)}, not at ${short(at)} – run the tests on this revision`,
  'unknown-revision': () => 'passed, but the results name no commit – pass --results-revision',
};

/** The report as text: one line per current use case, its tests below it, then the total. */
export function formatEvidence(r: EvidenceReport): string[] {
  const lines = [`Use case evidence at ${short(r.revision)} (results from ${short(r.runRevision)}):`];
  for (const e of r.useCases) {
    lines.push(`  ${e.id} · ${e.title}: ${SAY[e.state](e, r.revision)}`);
    for (const t of e.tests) lines.push(`    ${t.status.padEnd(7)} ${t.id}`);
    if (e.state !== 'passed' && e.verifiedBy) lines.push(`    Verified by (as written): ${e.verifiedBy}`);
  }
  lines.push(`${r.verified} of ${r.total} current use case${r.total === 1 ? '' : 's'} verified at this revision.`);
  return lines;
}
