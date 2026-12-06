import { type HubReportOptions } from './report.js';
import type { HubSource } from './source.js';
export interface StaticProduct {
    id: string;
    name: string;
    pitch: string | null;
    stage: string | null;
    completeness: number | null;
    features: {
        slug: string;
        title: string;
        status: string;
        updated: string | null;
        summary: string;
    }[];
    decisions: {
        label: string;
        title: string;
        status: string;
        date: string | null;
    }[];
    /** Hub README Changelog lines, as written (newest first in the template). */
    changelog: string[];
}
export interface StaticHub {
    hubDir: string;
    generated: string;
    problems: number;
    products: StaticProduct[];
    /** The command named in the page header (default `canon build`; `canon view` for the live page). */
    by?: string;
}
/** The bullet lines of a `## Changelog` section, without the bullet. */
export declare function changelogLines(readme: string | null): string[];
/** The view model: the `--json` report's products plus each feature's summary and the hub changelog. */
export declare function staticHub(source: HubSource, o: HubReportOptions & {
    generated: string;
}): StaticHub;
/** The page. Every text is escaped; no script and no external resource. */
export declare function renderStaticHub(h: StaticHub): string;
/** Where the live page of `canon view` listens for changes (server-sent events). */
export declare const LIVE_EVENTS_PATH = "/__canon/events";
/**
 * The page of `canon view` (#223): the static page plus one inline script that reloads it when the server sends
 * `reload` – the hub changed on disk. The event path is written literally (same origin, on 127.0.0.1), so a scan of the
 * shipped code sees that the page connects only back to the server that served it. Only the live view gets the script; `canon build` stays script-free. A "live" chip
 * in the corner says whether the page is connected, so a stopped server is visible rather than a silently stale page.
 */
export declare function withLiveReload(html: string): string;
