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
import type { UseCase } from './use-cases.js';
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
/**
 * The test cases of a JUnit XML file (the format most runners write: Vitest, Jest, pytest, Gradle, Go's gotestsum).
 * A `<failure>` or `<error>` child is a failure; a `<skipped>` child is a skip; otherwise it passed. The run's
 * revision is the `revision` attribute of the root `<testsuites>` or the first `<testsuite>`, when there is one.
 * Not XML or no test case → an empty list (the caller says so).
 */
export declare function readJUnit(xml: string): TestRun;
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
/** Same commit: equal, or one is a prefix of the other of at least 7 characters (a short and a full SHA). */
export declare const sameRevision: (a: string, b: string) => boolean;
/** The evidence of every current use case. `revision`: the commit under review (null = unknown). */
export declare function useCaseEvidence(useCases: readonly UseCase[], run: TestRun, revision: string | null): EvidenceReport;
/** The report as text: one line per current use case, its tests below it, then the total. */
export declare function formatEvidence(r: EvidenceReport): string[];
