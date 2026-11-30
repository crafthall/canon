/**
 * Use cases of a product hub (`business-product/use-cases.md`, optional page; rules in docs/layout.md "Use cases").
 * The page holds one `## <ID> · <title>` section per use case with a field list:
 *   - **Status:** current | planned | deferred | retired
 *   - **Actor:** …   - **Goal:** …   - **Acceptance:** …   - **Source:** …
 *   - **Features:** [slug](features/slug.md), …
 *   - **Verified by:** …
 * Feature pages name their use cases in the front matter: `use-cases: [UC-HQ-01, UC-HQ-02]` (`[]` for a supporting
 * capability no user would name). The two sides must agree, so the list moves with the features (rule `use-case`).
 * Pure: no file access.
 */

/** Use case statuses: `current` = a user can do it today; `retired` keeps the id so it is never reused. */
export const USE_CASE_STATUSES = ['current', 'planned', 'deferred', 'retired'] as const;
export type UseCaseStatus = (typeof USE_CASE_STATUSES)[number];

/** A use case id: an upper-case prefix and a number of at least two digits, e.g. UC-HQ-01. */
export const USE_CASE_ID = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-\d{2,}$/;

/** Feature statuses that must name their use cases (or `[]`). */
export const FEATURE_STATUSES_WITH_USE_CASES: readonly string[] = ['building', 'built', 'partial'];

export interface UseCase {
  id: string;
  title: string;
  /** Raw status text ('' when missing). */
  status: string;
  /** Field values by lower-case label (actor, goal, acceptance, source, features, verified by, …). */
  fields: Record<string, string>;
  /** Feature slugs linked from the Features field, in order. */
  features: string[];
  /** 1-based line of the heading. */
  line: number;
}

/** Use case sections of a use-cases.md text, in order. A `## ` heading that is not `<ID> · <title>` is skipped. */
export function readUseCases(text: string | null | undefined): UseCase[] {
  const out: UseCase[] = [];
  let current: UseCase | null = null;
  let fence = false;
  String(text ?? '').split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) return;
    const h = /^##\s+([A-Z][A-Z0-9-]*\d)\s*[·\-–—:]\s+(.+?)\s*$/.exec(line);
    if (/^##\s/.test(line)) {
      current = h && USE_CASE_ID.test(h[1]) ? { id: h[1], title: h[2], status: '', fields: {}, features: [], line: i + 1 } : null;
      if (current) out.push(current);
      return;
    }
    if (!current) return;
    const f = /^\s*[-*]\s+\*\*([^*:]+):?\*\*:?\s*(.*)$/.exec(line);
    if (!f) return;
    const label = f[1].trim().toLowerCase();
    const value = f[2].trim();
    current.fields[label] = value;
    if (label === 'status') current.status = value.replace(/[`*_]/g, '').split(/\s/)[0]?.toLowerCase() ?? '';
    if (label === 'features') current.features = [...value.matchAll(/\]\((?:\.\/)?features\/([a-z0-9-]+)\.md(?:#[^)]*)?\)/g)].map((m) => m[1]);
  });
  return out;
}

/**
 * The `use-cases:` front matter value as a list of ids, or null when the key is missing. Accepts `[A, B]`, `[]` and
 * `A, B`.
 */
export function featureUseCases(raw: string | undefined): string[] | null {
  if (raw == null) return null;
  return raw.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
}

export interface UseCaseFeature {
  slug: string;
  status: string | undefined;
  /** `use-cases:` of the feature page, or null when it has no such key. */
  useCases: string[] | null;
}

/** One problem of the use case check: the file it is about (relative to the product folder) and the message. */
export interface UseCaseProblem {
  file: string;
  message: string;
}

const PAGE = 'business-product/use-cases.md';

/** Disagreements between use-cases.md and the feature pages. */
export function useCaseProblems(useCases: readonly UseCase[], features: readonly UseCaseFeature[]): UseCaseProblem[] {
  const problems: UseCaseProblem[] = [];
  const add = (file: string, message: string) => problems.push({ file, message });
  const byId = new Map<string, UseCase>();
  for (const uc of useCases) {
    if (byId.has(uc.id)) add(PAGE, `${uc.id} is defined twice (lines ${byId.get(uc.id)?.line} and ${uc.line}) – an id is never reused`);
    else byId.set(uc.id, uc);
    if (!(USE_CASE_STATUSES as readonly string[]).includes(uc.status)) add(PAGE, `${uc.id}: status "${uc.status || 'none'}" – use one of ${USE_CASE_STATUSES.join(', ')}`);
  }
  // Which features name each use case in their front matter.
  const named = new Map<string, Set<string>>();
  for (const f of features) {
    const file = `business-product/features/${f.slug}.md`;
    if (f.useCases == null) {
      if (f.status && FEATURE_STATUSES_WITH_USE_CASES.includes(f.status)) add(file, `feature "${f.status}" names no use case – add \`use-cases: [<id>]\` (ids in ${PAGE}), or \`use-cases: []\` for a supporting capability`);
      continue;
    }
    for (const id of f.useCases) {
      const uc = byId.get(id);
      if (!uc) add(file, `use case ${id} is not in ${PAGE}`);
      else if (uc.status === 'retired' && f.status !== 'removed') add(file, `use case ${id} is retired – name the use case that replaced it`);
      if (!named.has(id)) named.set(id, new Set());
      named.get(id)?.add(f.slug);
    }
  }
  for (const uc of byId.values()) {
    const fromFeatures = named.get(uc.id) ?? new Set<string>();
    const listed = new Set(uc.features);
    const missing = [...fromFeatures].filter((s) => !listed.has(s)).sort();
    const extra = [...listed].filter((s) => !fromFeatures.has(s)).sort();
    if (missing.length) add(PAGE, `${uc.id}: features name it but its Features line does not link them: ${missing.join(', ')}`);
    if (extra.length) add(PAGE, `${uc.id}: Features line links ${extra.join(', ')}, whose front matter does not name ${uc.id}`);
    if (uc.status === 'current') {
      if (!listed.size && !fromFeatures.size) add(PAGE, `${uc.id}: current use case without a feature`);
      if (!(uc.fields['verified by'] ?? '').trim()) add(PAGE, `${uc.id}: current use case without a "Verified by" line (the test that shows a user can do it)`);
    }
  }
  return problems;
}
