/**
 * "Update the docs from this change" (issue #219). From the files a change touched, `canon propose` finds each
 * product whose code changed without its docs (the change-coupled rule) and proposes the delta to its hub:
 *   - the feature page: `updated:` set to today, and a line in its `## Changelog` (the section is added when missing);
 *   - the catalog row in `business-product/features/README.md` when its status differs from the page's `status`;
 *   - the hub README "Changelog": `- YYYY-MM-DD – <summary> – <ref>`, newest first.
 * The feature is the one named with `--feature`. Otherwise it is the feature page that names a changed path, or whose
 * slug is a part of a changed path. When none matches, the proposal names the product and asks for `--feature`; it
 * never guesses. The proposal is a unified diff that `git apply` accepts. The person or the agent reads it, applies it
 * (`--write`) and rewrites the summary line into the product's words; then the change-coupled check passes. It never
 * touches a page the change already updated. Pure: no file access, no clock.
 */
import { type ChangeCoupledResult, type TaggedProject } from './change-coupled.js';
import type { HubSource } from './source.js';
export interface ProposeInput {
    /** Changed repo-relative paths. */
    files: readonly string[];
    projects: readonly TaggedProject[];
    source: HubSource;
    today: string;
    /** What changed, in one line (the changelog text). */
    summary: string;
    /** Issue or pull request, e.g. `#12` (optional). */
    ref?: string | null;
    /** Feature slug per product, from `--feature` (`<slug>` alone when one product changed, or `<product>:<slug>`). */
    features?: readonly string[];
    hubDir?: string;
}
export interface FileDelta {
    file: string;
    before: string;
    after: string;
    /** What the delta does, in one line. */
    why: string;
}
export interface ProductProposal {
    product: string;
    /** The feature page slugs the delta updates; empty when none could be found. */
    features: string[];
    /** How each feature was found: `--feature`, `names <path>` or `slug in <path>`. */
    matchedBy: string[];
    /** Set when no feature was found: what the person gives to go on. */
    ask: string | null;
}
export interface Proposal {
    coupling: ChangeCoupledResult;
    products: ProductProposal[];
    deltas: FileDelta[];
}
/** Adds a line as the first bullet of a `## Changelog` section (newest first); adds the section at the end when missing. */
export declare function addChangelogLine(text: string, line: string): string;
/** The proposal for one change. */
export declare function proposeDocUpdate(input: ProposeInput): Proposal;
/** The changed paths once the proposal is applied: the change's own files and the pages the proposal writes. */
export declare const filesAfter: (files: readonly string[], p: Proposal) => string[];
/** A unified diff of one file (`git apply` format, 3 lines of context). Line-based LCS; pages are small. */
export declare function unifiedDiff(file: string, before: string, after: string): string;
/** The proposal as text: what was found per product, then the diff of every file. */
export declare function formatProposal(p: Proposal): string[];
