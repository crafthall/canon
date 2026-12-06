/** A fingerprint of every file under `dir`: path, size and modification time. Equal fingerprints = no change seen. */
export declare function hubSignature(dir: string): string;
export interface ViewOptions {
    root: string;
    hubDir: string;
    /** One product, or null for every product of the hub. */
    only: string | null;
    /** The date the overdue rules compare with (default: today, UTC, read per request). */
    today?: string;
    /** 0 = any free port. Default 4321. */
    port?: number;
    /** How often the hub folder is compared, in milliseconds. Default 400. */
    intervalMs?: number;
    log?: (line: string) => void;
}
export interface LiveView {
    url: string;
    port: number;
    /** Open pages right now. */
    viewers: () => number;
    close: () => Promise<void>;
}
/** Starts the server; resolves when it listens (rejects when it cannot, e.g. the port is taken). */
export declare function startView(o: ViewOptions): Promise<LiveView>;
