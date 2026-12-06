const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const attr = (tag, name) => {
    const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
    return m ? decode(m[2] ?? m[3] ?? '') : null;
};
/**
 * The test cases of a JUnit XML file (the format most runners write: Vitest, Jest, pytest, Gradle, Go's gotestsum).
 * A `<failure>` or `<error>` child is a failure; a `<skipped>` child is a skip; otherwise it passed. The run's
 * revision is the `revision` attribute of the root `<testsuites>` or the first `<testsuite>`, when there is one.
 * Not XML or no test case → an empty list (the caller says so).
 */
export function readJUnit(xml) {
    const tests = [];
    const text = String(xml ?? '').replace(/<!--[\s\S]*?-->/g, '');
    const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
        const tag = m[1];
        const body = m[3] ?? '';
        const name = attr(tag, 'name') ?? '';
        const cls = attr(tag, 'classname');
        const status = /<(failure|error)\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed';
        tests.push({ id: cls ? `${cls} › ${name}` : name, status });
    }
    const root = /<testsuites?\b([^>]*)>/.exec(text)?.[1] ?? '';
    const revision = attr(root, 'revision');
    return { tests, revision: revision && revision.trim() ? revision.trim() : null };
}
const idPattern = (id) => new RegExp(`(?:^|[^A-Za-z0-9-])${id.replace(/[-]/g, '\\-')}(?![A-Za-z0-9]|-\\d)`);
/** Same commit: equal, or one is a prefix of the other of at least 7 characters (a short and a full SHA). */
export const sameRevision = (a, b) => {
    const x = a.trim().toLowerCase();
    const y = b.trim().toLowerCase();
    if (x === y)
        return true;
    const [s, l] = x.length < y.length ? [x, y] : [y, x];
    return s.length >= 7 && l.startsWith(s);
};
/** The evidence of every current use case. `revision`: the commit under review (null = unknown). */
export function useCaseEvidence(useCases, run, revision) {
    const rows = useCases
        .filter((uc) => uc.status === 'current')
        .map((uc) => {
        const re = idPattern(uc.id);
        const tests = run.tests.filter((t) => re.test(t.id));
        const skipped = tests.filter((t) => t.status === 'skipped').length;
        let state;
        if (!tests.length)
            state = 'missing';
        else if (tests.some((t) => t.status === 'failed'))
            state = 'failed';
        else if (skipped === tests.length)
            state = 'skipped';
        else if (skipped)
            state = 'partial';
        else if (!run.revision || !revision)
            state = 'unknown-revision';
        else
            state = sameRevision(run.revision, revision) ? 'passed' : 'stale';
        return { id: uc.id, title: uc.title, state, tests, revision: run.revision, verifiedBy: uc.fields['verified by'] ?? '' };
    });
    return { revision, runRevision: run.revision, useCases: rows, verified: rows.filter((r) => r.state === 'passed').length, total: rows.length };
}
const short = (r) => (r ? r.slice(0, 12) : 'unknown');
const SAY = {
    passed: (e, at) => `passed at ${short(at)} – ${e.tests.length} test${e.tests.length === 1 ? '' : 's'}`,
    failed: (e) => `failed – ${e.tests.filter((t) => t.status === 'failed').length} of ${e.tests.length} test${e.tests.length === 1 ? '' : 's'} failed`,
    skipped: (e) => `skipped – every matching test (${e.tests.length}) was skipped`,
    partial: (e) => `incomplete – ${e.tests.filter((t) => t.status === 'skipped').length} of ${e.tests.length} tests were skipped`,
    missing: () => 'no test names this use case in the results',
    stale: (e, at) => `passed at ${short(e.revision)}, not at ${short(at)} – run the tests on this revision`,
    'unknown-revision': () => 'passed, but the results name no commit – pass --results-revision',
};
/** The report as text: one line per current use case, its tests below it, then the total. */
export function formatEvidence(r) {
    const lines = [`Use case evidence at ${short(r.revision)} (results from ${short(r.runRevision)}):`];
    for (const e of r.useCases) {
        lines.push(`  ${e.id} · ${e.title}: ${SAY[e.state](e, r.revision)}`);
        for (const t of e.tests)
            lines.push(`    ${t.status.padEnd(7)} ${t.id}`);
        if (e.state !== 'passed' && e.verifiedBy)
            lines.push(`    Verified by (as written): ${e.verifiedBy}`);
    }
    lines.push(`${r.verified} of ${r.total} current use case${r.total === 1 ? '' : 's'} verified at this revision.`);
    return lines;
}
