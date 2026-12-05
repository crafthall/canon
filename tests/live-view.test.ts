// `canon view` (#223): the canon build page served locally and reloaded when the hub changes.
//   pure        withLiveReload adds one script before </body>; hubSignature changes exactly when a file is added,
//               edited or removed (property over random edit sequences)
//   end to end  startView on a copy of the `complete` fixture: the page lists the features, an edited feature page
//               sends `reload` to an open page and the next request shows the new title; a foreign Host is refused
//   CLI         `canon view` prints the URL and serves the page; usage errors exit 2
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { LIVE_EVENTS_PATH, renderStaticHub, staticHub, withLiveReload } from '../src/index';
import { nodeSource } from '../src/node';
import { hubSignature, startView, type LiveView } from '../src/view-node';

const COMPLETE = join(import.meta.dirname, 'fixtures/hubs/complete');
const HUB = 'docs/crafthall/canon';
const FEATURE = `${HUB}/acme-ledger/business-product/features/ledger-import.md`;
const TODAY = '2026-11-26';
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const copy = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'canon-view-')));
  dirs.push(dir);
  cpSync(COMPLETE, dir, { recursive: true });
  return dir;
};

/** One GET; resolves with status and body. `host` overrides the Host header. */
const get = (url: string, host?: string) =>
  new Promise<{ status: number; body: string }>((done, fail) => {
    const req = request(url, { headers: host ? { host } : {} }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', fail);
    req.end();
  });

/** Opens the event stream; `next()` resolves with the next `data:` line. */
const events = (url: string) =>
  new Promise<{ next: () => Promise<string>; close: () => void }>((done, fail) => {
    const waiting: ((s: string) => void)[] = [];
    const req = request(new URL(LIVE_EVENTS_PATH, url), (res) => {
      res.setEncoding('utf8');
      let buf = '';
      res.on('data', (c: string) => {
        buf += c;
        for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
          const msg = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = /^data: (.*)$/m.exec(msg);
          if (data) waiting.shift()?.(data[1]);
        }
      });
      done({ next: () => new Promise((r) => waiting.push(r)), close: () => req.destroy() });
    });
    req.on('error', (e) => ((e as NodeJS.ErrnoException).code === 'ECONNRESET' ? undefined : fail(e)));
    req.end();
  });

const until = async (ok: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe('pure parts', () => {
  it('withLiveReload: one script before </body>, the event path as a JS string; the build page has none', () => {
    const page = renderStaticHub(staticHub(nodeSource(COMPLETE), { only: 'acme-ledger', today: TODAY, generated: TODAY }));
    expect(page).not.toContain('<script');
    const live = withLiveReload(page);
    expect(live.match(/<script>/g)).toHaveLength(1);
    expect(live).toContain(`new EventSource("${LIVE_EVENTS_PATH}")`);
    expect(live.indexOf('<script>')).toBeLessThan(live.indexOf('</body>'));
    expect(live.replace(/<div id="canon-live"[\s\S]*<\/script>/, '')).toBe(page);
    expect(withLiveReload('<p>x</p>').match(/EventSource\(/g)).toEqual(['EventSource(']); // one connection, to its own server
  });

  it('property: hubSignature changes exactly when a file is added, edited or removed', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'canon-sig-')));
    dirs.push(dir);
    const files = new Map<string, string>();
    const step = fc.record({ name: fc.constantFrom('a.md', 'b.md', 'c.md'), op: fc.constantFrom('write', 'same', 'remove'), text: fc.string({ minLength: 1, maxLength: 12 }) });
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 12 }), (steps) => {
        for (const s of steps) {
          const before = hubSignature(dir);
          const p = join(dir, s.name);
          let changed = false;
          if (s.op === 'write') {
            // A new size always differs; same-size edits are told apart by mtime, which a fast test cannot rely on.
            const text = `${files.get(s.name) ?? ''}${s.text}`;
            writeFileSync(p, text);
            files.set(s.name, text);
            changed = true;
          } else if (s.op === 'remove' && files.has(s.name)) {
            unlinkSync(p);
            files.delete(s.name);
            changed = true;
          }
          if ((hubSignature(dir) !== before) !== changed) return false;
        }
        return true;
      }),
      { numRuns: 60 },
    );
  });
});

describe('startView end to end', () => {
  it('serves the page, reloads an open page when a feature page changes, shows the new title', async () => {
    const root = copy();
    const view: LiveView = await startView({ root, hubDir: HUB, only: 'acme-ledger', today: TODAY, port: 0, intervalMs: 30 });
    try {
      expect(view.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      const first = await get(view.url);
      expect(first.status).toBe(200);
      expect(first.body).toContain('Ledger import');
      expect(first.body).toContain('EventSource');
      expect(first.body).toContain('Live from <code>docs/crafthall/canon</code>');
      const stream = await events(view.url);
      await until(() => view.viewers() === 1);
      const reload = stream.next();
      const file = join(root, FEATURE);
      writeFileSync(file, readFileSync(file, 'utf8').replace('# Ledger import', '# Ledger import from CSV'));
      expect(await reload).toBe('reload');
      expect((await get(view.url)).body).toContain('Ledger import from CSV');
      stream.close();
      await until(() => view.viewers() === 0);
    } finally {
      await view.close();
    }
  });

  it('answers only local hosts; other paths are 404; a broken product id shows a page, not a crash', async () => {
    const root = copy();
    const view = await startView({ root, hubDir: HUB, only: 'acme-ledger', today: TODAY, port: 0, intervalMs: 1000 });
    try {
      expect((await get(view.url, 'evil.example')).status).toBe(403);
      expect((await get(view.url, `localhost:${view.port}`)).status).toBe(200);
      expect((await get(new URL('/../package.json', view.url).href)).status).toBe(404);
    } finally {
      await view.close();
    }
    const none = await startView({ root, hubDir: HUB, only: 'no-such', today: TODAY, port: 0 });
    try {
      const r = await get(none.url);
      expect(r.status).toBe(404);
      expect(r.body).toContain('No product folder');
    } finally {
      await none.close();
    }
  });

  it('a port in use rejects', async () => {
    const root = copy();
    const a = await startView({ root, hubDir: HUB, only: null, port: 0 });
    try {
      await expect(startView({ root, hubDir: HUB, only: null, port: a.port })).rejects.toMatchObject({ code: 'EADDRINUSE' });
    } finally {
      await a.close();
    }
  });
});

describe('canon view CLI', () => {
  const CLI = join(import.meta.dirname, '../src/cli.ts');
  const canon = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [CLI, 'view', ...args], { cwd, encoding: 'utf8', timeout: 10_000 });

  it('prints the URL and serves the page until stopped', async () => {
    const root = copy();
    const child = spawn(process.execPath, [CLI, 'view', '--all', '--port', '0', '--today', TODAY], { cwd: root });
    try {
      let out = '';
      child.stdout.setEncoding('utf8').on('data', (c) => (out += c));
      await until(() => /http:\/\/127\.0\.0\.1:\d+\//.test(out), 8000);
      const url = /(http:\/\/127\.0\.0\.1:\d+\/)/.exec(out)![1];
      expect(out).toContain('every product');
      const r = await get(url);
      expect(r.status).toBe(200);
      expect(r.body).toContain('Ledger import');
    } finally {
      child.kill('SIGTERM');
    }
  });

  it('usage errors exit 2 and start nothing', () => {
    const root = copy();
    for (const args of [[], ['nope'], ['acme-ledger', '--all'], ['--all', '--port', 'x'], ['--all', '--port', '70000'], ['--all', '--wat'], ['--all', '--host', '0.0.0.0']]) {
      const r = canon(root, ...args);
      expect(r.status, `${args.join(' ')}: ${r.stderr}`).toBe(2);
      expect(r.stderr).toContain('usage: canon view');
    }
  });
});
