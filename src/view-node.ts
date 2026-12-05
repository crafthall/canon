/**
 * `canon view` (issue #223, Canon part): the hub page of `canon build`, served on this machine and reloaded in the
 * browser when a file of the hub changes. Each request renders the page again from disk, so the page is never older
 * than the files. A poll of the hub folder's file list, sizes and modification times (default every 400 ms) finds a
 * change and sends `reload` to every open page over server-sent events. Polling, not fs.watch: the same on macOS,
 * Linux and Windows, and a docs folder is small.
 *
 * Local only: it listens on 127.0.0.1 by default and answers only requests whose Host is that address or localhost,
 * so a web page elsewhere cannot read the hub through DNS rebinding. Read-only: it never writes a file.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { escapeHtml } from './readers.ts';
import { LIVE_EVENTS_PATH, renderStaticHub, staticHub, withLiveReload } from './static-view.ts';
import { BUNDLED_TEMPLATE_DIR, nodeSource } from './node.ts';

/** A fingerprint of every file under `dir`: path, size and modification time. Equal fingerprints = no change seen. */
export function hubSignature(dir: string): string {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    let names: string[];
    try {
      names = readdirSync(d).sort();
    } catch {
      return;
    }
    for (const n of names) {
      if (n === '.git' || n === 'node_modules') continue;
      const p = join(d, n);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(p, `${rel}${n}/`);
      else out.push(`${rel}${n}\t${st.size}\t${st.mtimeMs}`);
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out.join('\n');
}

export interface ViewOptions {
  root: string;
  hubDir: string;
  /** One product, or null for every product of the hub. */
  only: string | null;
  /** The date the overdue rules compare with (default: today, UTC, read per request). */
  today?: string;
  /** 0 = any free port. Default 4321. */
  port?: number;
  host?: string;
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

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Starts the server; resolves when it listens (rejects when it cannot, e.g. the port is taken). */
export function startView(o: ViewOptions): Promise<LiveView> {
  const host = o.host ?? '127.0.0.1';
  const log = o.log ?? (() => {});
  const clients = new Set<ServerResponse>();
  const page = (): { status: number; html: string } => {
    const today = o.today ?? new Date().toISOString().slice(0, 10);
    try {
      const model = staticHub(nodeSource(o.root), { hubDir: o.hubDir, only: o.only, today, generated: today, template: nodeSource(BUNDLED_TEMPLATE_DIR) });
      if (!model.products.length) return { status: 404, html: withLiveReload(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>No product</title></head><body><p>No product folder in ${escapeHtml(o.hubDir)}${o.only ? ` named ${escapeHtml(o.only)}` : ''} yet. This page reloads when one appears.</p></body></html>`) };
      return { status: 200, html: withLiveReload(renderStaticHub({ ...model, by: 'canon view' })) };
    } catch (e) {
      // A half-saved page must not stop the server: show the error, reload when the file is fixed.
      return { status: 500, html: withLiveReload(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>canon view – error</title></head><body><p>The hub could not be read: ${escapeHtml(e instanceof Error ? e.message : String(e))}</p></body></html>`) };
    }
  };
  const allowed = (req: IncomingMessage) => {
    const h = String(req.headers.host ?? '').replace(/:\d+$/, '');
    return LOCAL_HOSTS.has(h) || h === host;
  };
  const server: Server = createServer((req, res) => {
    if (!allowed(req)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('canon view answers only on this machine\n');
      return;
    }
    const path = (req.url ?? '/').split('?')[0];
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    if (path === LIVE_EVENTS_PATH) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (path === '/' || path === '/index.html') {
      const { status, html } = page();
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found\n');
  });
  const hubAbs = join(o.root, ...o.hubDir.split('/'));
  let last = hubSignature(hubAbs);
  const timer = setInterval(() => {
    const now = hubSignature(hubAbs);
    if (now === last) return;
    last = now;
    for (const c of clients) c.write('data: reload\n\n');
    log(`hub changed – reloading ${clients.size} open page${clients.size === 1 ? '' : 's'}`);
  }, o.intervalMs ?? 400);
  // Keeps idle connections open through proxies and sleeping laptops.
  const ping = setInterval(() => {
    for (const c of clients) c.write(': ping\n\n');
  }, 15_000);
  timer.unref();
  ping.unref();
  return new Promise((resolveStart, rejectStart) => {
    server.once('error', (e) => {
      clearInterval(timer);
      clearInterval(ping);
      rejectStart(e);
    });
    server.listen(o.port ?? 4321, host, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : (o.port ?? 4321);
      const shown = host.includes(':') ? `[${host}]` : host;
      resolveStart({
        url: `http://${shown}:${port}/`,
        port,
        viewers: () => clients.size,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(timer);
            clearInterval(ping);
            for (const c of clients) c.end();
            clients.clear();
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}
