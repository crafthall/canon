/**
 * The hub as one static HTML file (issue #223, Canon part): `canon build <id>|--all --out <file>` writes a page that
 * opens offline and lists, per product, its pitch, stage and completeness, the features (status, last update, what
 * each does), the decision records and the hub changelog. It works on its own, without Crafthall, Spark Hall or a
 * server. The file has no script, no external link, font or image, and inline CSS only, so it can be mailed, attached
 * to a pull request or opened from disk. Pure: it reads through a `HubSource` and returns the HTML.
 */
import { escapeHtml, featureSummary } from './readers.ts';
import { hubReport, type HubReport, type HubReportOptions } from './report.ts';
import type { HubSource } from './source.ts';

export interface StaticProduct {
  id: string;
  name: string;
  pitch: string | null;
  stage: string | null;
  completeness: number | null;
  features: { slug: string; title: string; status: string; updated: string | null; summary: string }[];
  decisions: { label: string; title: string; status: string; date: string | null }[];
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
export function changelogLines(readme: string | null): string[] {
  const lines = String(readme ?? '').split(/\r?\n/);
  const at = lines.findIndex((l) => /^##\s+Changelog\s*$/.test(l));
  if (at < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(at + 1)) {
    if (/^##?\s/.test(l)) break;
    const m = /^\s*[-*]\s+(.*\S)\s*$/.exec(l);
    if (m) out.push(m[1]);
  }
  return out;
}

/** The view model: the `--json` report's products plus each feature's summary and the hub changelog. */
export function staticHub(source: HubSource, o: HubReportOptions & { generated: string }): StaticHub {
  const report: HubReport = hubReport(source, o);
  return {
    hubDir: report.hubDir,
    generated: o.generated,
    problems: report.counts.problems,
    products: report.products.map((p) => ({
      id: p.id,
      name: p.name,
      pitch: p.pitch,
      stage: p.stageLabel ?? p.stage,
      completeness: p.completeness,
      features: p.features.map((f) => ({ slug: f.slug, title: f.title, status: f.status, updated: f.updated, summary: featureSummary(source.read(f.file) ?? '') })),
      decisions: p.adrs.map((a) => ({ label: a.label, title: a.title, status: a.status, date: a.date })),
      changelog: changelogLines(source.read(`${report.hubDir}/${p.id}/README.md`)),
    })),
  };
}

/** Inline Markdown that survives in the static page: `code`, **bold**, [text](link) shown as text. Escaped first. */
const inline = (s: string) =>
  escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');

const CSS = `
:root{color-scheme:light dark;--fg:#1d1d1f;--muted:#5f6368;--line:#d9dce1;--bg:#fff;--chip:#eef1f5}
@media (prefers-color-scheme:dark){:root{--fg:#ececf1;--muted:#a4a8b0;--line:#3a3d44;--bg:#16171a;--chip:#2a2d33}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:980px;margin:0 auto;padding:32px 24px 64px}h1{font-size:26px;margin:0 0 4px}h2{font-size:21px;margin:40px 0 4px}
h3{font-size:16px;margin:24px 0 8px}p.meta,.muted{color:var(--muted)}nav a{margin-right:12px}
table{width:100%;border-collapse:collapse;margin:4px 0 8px}th,td{text-align:left;vertical-align:top;padding:7px 10px;border-bottom:1px solid var(--line)}
th{font-size:13px;color:var(--muted);font-weight:600}.chip{display:inline-block;padding:1px 8px;border-radius:999px;background:var(--chip);font-size:12.5px;white-space:nowrap}
code{font:13px ui-monospace,Menlo,monospace}ul.log{padding-left:20px}ul.log li{margin:3px 0}section{border-top:1px solid var(--line);margin-top:32px}
`;

/** The page. Every text is escaped; no script and no external resource. */
export function renderStaticHub(h: StaticHub): string {
  const pct = (c: number | null) => (c == null ? 'not assessed' : `${Math.round(c * 100)} %`);
  const product = (p: StaticProduct) => {
    const features = p.features.length
      ? `<table><thead><tr><th>Feature</th><th>Status</th><th>Updated</th><th>What it does</th></tr></thead><tbody>${p.features.map((f) => `<tr id="${escapeHtml(`${p.id}-feature-${f.slug}`)}"><td>${escapeHtml(f.title)}</td><td><span class="chip">${escapeHtml(f.status)}</span></td><td>${escapeHtml(f.updated ?? '–')}</td><td>${inline(f.summary || '–')}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No feature page yet.</p>';
    const decisions = p.decisions.length
      ? `<table><thead><tr><th>Record</th><th>Decision</th><th>Status</th><th>Date</th></tr></thead><tbody>${p.decisions.map((d) => `<tr><td>${escapeHtml(d.label)}</td><td>${escapeHtml(d.title)}</td><td><span class="chip">${escapeHtml(d.status)}</span></td><td>${escapeHtml(d.date ?? '–')}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No decision record yet.</p>';
    const log = p.changelog.length ? `<ul class="log">${p.changelog.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>` : '<p class="muted">No changelog line yet.</p>';
    return `<section id="${escapeHtml(p.id)}"><h2>${escapeHtml(p.name)}</h2><p class="meta">${escapeHtml(p.id)} · ${escapeHtml(p.stage ?? 'no stage')} · completeness ${pct(p.completeness)}</p>${p.pitch ? `<p>${inline(p.pitch)}</p>` : ''}<h3>Features (${p.features.length})</h3>${features}<h3>Decisions (${p.decisions.length})</h3>${decisions}<h3>Changelog</h3>${log}</section>`;
  };
  const title = h.products.length === 1 ? `${h.products[0].name} – product docs` : 'Product docs';
  return [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>${CSS.trim()}</style>`,
    '</head><body><main>',
    `<h1>${escapeHtml(title)}</h1>`,
    `<p class="meta">${h.by === 'canon view' ? 'Live from' : 'Built by canon build from'} <code>${escapeHtml(h.hubDir)}</code> on ${escapeHtml(h.generated)} · ${h.products.length} product${h.products.length === 1 ? '' : 's'} · ${h.problems ? `${h.problems} check problem${h.problems === 1 ? '' : 's'} – run canon check` : 'canon check: no problem'}</p>`,
    h.products.length > 1 ? `<nav>${h.products.map((p) => `<a href="#${escapeHtml(p.id)}">${escapeHtml(p.name)}</a>`).join('')}</nav>` : '',
    ...h.products.map(product),
    '</main></body></html>',
    '',
  ].join('\n');
}

/** Where the live page of `canon view` listens for changes (server-sent events). */
export const LIVE_EVENTS_PATH = '/__canon/events';

/**
 * The page of `canon view` (#223): the static page plus one inline script that reloads it when the server sends
 * `reload` – the hub changed on disk. The event path is written literally (same origin, on 127.0.0.1), so a scan of the
 * shipped code sees that the page connects only back to the server that served it. Only the live view gets the script; `canon build` stays script-free. A "live" chip
 * in the corner says whether the page is connected, so a stopped server is visible rather than a silently stale page.
 */
export function withLiveReload(html: string): string {
  const script =
    '<div id="canon-live" style="position:fixed;right:12px;bottom:12px;padding:2px 10px;border-radius:999px;font:12px system-ui,sans-serif;background:#e6f4ea;color:#137333">live</div>' +
    `<script>(()=>{const chip=document.getElementById('canon-live');const es=new EventSource("/__canon/events");` +
    "es.onopen=()=>{chip.textContent='live';chip.style.background='#e6f4ea';chip.style.color='#137333'};" +
    "es.onerror=()=>{chip.textContent='disconnected – is canon view still running?';chip.style.background='#fce8e6';chip.style.color='#a50e0e'};" +
    "es.onmessage=(e)=>{if(e.data==='reload'){const y=scrollY;sessionStorage.setItem('canon-view-scroll',String(y));location.reload()}};" +
    "const y=Number(sessionStorage.getItem('canon-view-scroll'));if(y){sessionStorage.removeItem('canon-view-scroll');scrollTo(0,y)}})();</script>";
  const at = html.lastIndexOf('</body>');
  return at < 0 ? html + script : html.slice(0, at) + script + html.slice(at);
}
