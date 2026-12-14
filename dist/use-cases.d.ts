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
export declare const USE_CASE_STATUSES: readonly ["current", "planned", "deferred", "retired"];
export type UseCaseStatus = (typeof USE_CASE_STATUSES)[number];
/** A use case id: an upper-case prefix and a number of at least two digits, e.g. UC-HQ-01. */
export declare const USE_CASE_ID: RegExp;
/** Feature statuses that must name their use cases (or `[]`). */
export declare const FEATURE_STATUSES_WITH_USE_CASES: readonly string[];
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
export declare function readUseCases(text: string | null | undefined): UseCase[];
/**
 * The `use-cases:` front matter value as a list of ids, or null when the key is missing. Accepts `[A, B]`, `[]` and
 * `A, B`.
 */
export declare function featureUseCases(raw: string | undefined): string[] | null;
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
/** Disagreements between use-cases.md and the feature pages. */
export declare function useCaseProblems(useCases: readonly UseCase[], features: readonly UseCaseFeature[]): UseCaseProblem[];
