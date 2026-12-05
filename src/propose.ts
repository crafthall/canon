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
import { checkChangeCoupled, type ChangeCoupledResult, type TaggedProject } from './change-coupled.ts';
import { HUB_DIR } from './model.ts';
import type { HubSource } from './source.ts';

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

const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '');

function setUpdated(text: string, today: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return text;
  const fm = /^updated:.*$/m.test(m[1]) ? m[1].replace(/^updated:.*$/m, `updated: ${today}`) : `${m[1]}\nupdated: ${today}`;
  return text.replace(m[0], m[0].replace(m[1], fm));
}

/** Adds a line as the first bullet of a `## Changelog` section (newest first); adds the section at the end when missing. */
export function addChangelogLine(text: string, line: string): string {
  const lines = text.split('\n');
  const log = lines.findIndex((l) => /^##\s+Changelog\s*$/.test(l));
  if (log < 0) {
    const body = text.replace(/\n+$/, '');
    return `${body}\n\n## Changelog\n\n${line}\n`;
  }
  let first = log + 1;
  while (first < lines.length && lines[first].trim() === '') first++;
  if (first === log + 1) lines.splice(first++, 0, '');
  lines.splice(first, 0, line);
  return lines.join('\n');
}

const statusOf = (text: string) => /^---\r?\n[\s\S]*?^status:\s*([a-z-]+)/m.exec(text)?.[1] ?? null;

/** The catalog row of a feature (a table row linking `<slug>.md`) with the page's status, or the text unchanged. */
function syncCatalog(catalog: string, slug: string, status: string): string {
  return catalog
    .split('\n')
    .map((row) => {
      if (!row.startsWith('|') || !new RegExp(`\\]\\((?:\\./)?${slug}\\.md(?:#[^)]*)?\\)`).test(row)) return row;
      const cells = row.split('|');
      // | Feature | Status | Doc |  → cells: ['', ' Feature ', ' Status ', ' Doc ', '']
      if (cells.length < 4) return row;
      if (cells[2].trim() === status) return row;
      cells[2] = ` ${status} `;
      return cells.join('|');
    })
    .join('\n');
}

/** Feature page slugs of a product, without the catalog and the candidates page. */
function featureSlugs(source: HubSource, base: string): string[] {
  return source
    .list(`${base}/business-product/features`)
    .filter((f) => f.endsWith('.md') && f !== 'README.md' && f !== 'candidates.md')
    .map((f) => f.replace(/\.md$/, ''))
    .sort();
}

/** The proposal for one change. */
export function proposeDocUpdate(input: ProposeInput): Proposal {
  const hubDir = norm(input.hubDir ?? HUB_DIR);
  const files = input.files.map(norm);
  const coupling = checkChangeCoupled({ files, projects: input.projects, hubDir });
  const products: ProductProposal[] = [];
  const deltas: FileDelta[] = [];
  const pending = coupling.products.filter((p) => !p.coupled);
  const ref = input.ref?.trim() ? ` – ${input.ref.trim()}` : '';
  const line = `- ${input.today} – ${input.summary.trim()}${ref}`;
  const touch = (file: string, why: string, edit: (t: string) => string) => {
    const existing = deltas.find((d) => d.file === file);
    const before = existing?.after ?? input.source.read(file);
    if (before == null) return;
    const after = edit(before);
    if (after === before) return;
    if (existing) {
      existing.after = after;
      existing.why += `; ${why}`;
    } else deltas.push({ file, before, after, why });
  };
  for (const p of pending) {
    const base = `${hubDir}/${p.product}`;
    const slugs = featureSlugs(input.source, base);
    const named = (input.features ?? []).flatMap((f) => (f.includes(':') ? (f.startsWith(`${p.product}:`) ? [f.slice(p.product.length + 1)] : []) : pending.length === 1 ? [f] : []));
    let chosen: string[] = [];
    const matchedBy: string[] = [];
    if (named.length) {
      chosen = named.filter((s) => slugs.includes(s));
      for (const s of chosen) matchedBy.push(`${s}: --feature`);
      for (const s of named.filter((x) => !slugs.includes(x))) matchedBy.push(`${s}: no page ${base}/business-product/features/${s}.md`);
    } else if (!p.features.length) {
      for (const s of slugs) {
        const text = input.source.read(`${base}/business-product/features/${s}.md`) ?? '';
        const path = p.code.find((f) => text.includes(f));
        const inPath = p.code.find((f) => f.split(/[/.]/).includes(s) || f.includes(`/${s}/`) || f.includes(`${s}.`));
        if (path) matchedBy.push(`${s}: names ${path}`);
        else if (inPath) matchedBy.push(`${s}: slug in ${inPath}`);
        if (path || inPath) chosen.push(s);
      }
    }
    const ask = !chosen.length && !p.features.length ? `no feature page of ${p.product} names the changed code (${p.code.slice(0, 3).join(', ')}${p.code.length > 3 ? ', …' : ''}) – give --feature ${pending.length > 1 ? `${p.product}:` : ''}<slug> (one of ${slugs.join(', ') || 'none yet'})` : null;
    products.push({ product: p.product, features: chosen, matchedBy, ask });
    for (const slug of p.features.length ? [] : chosen) {
      const file = `${base}/business-product/features/${slug}.md`;
      touch(file, `updated: ${input.today} and a Changelog line`, (t) => addChangelogLine(setUpdated(t, input.today), line));
      const status = statusOf(input.source.read(file) ?? '');
      if (status) touch(`${base}/business-product/features/README.md`, `catalog row of ${slug} shows status ${status}`, (t) => syncCatalog(t, slug, status));
    }
    if (!p.changelog && (chosen.length || p.features.length)) touch(`${base}/README.md`, 'hub Changelog line', (t) => addChangelogLine(t, line));
  }
  return { coupling, products, deltas };
}

/** The changed paths once the proposal is applied: the change's own files and the pages the proposal writes. */
export const filesAfter = (files: readonly string[], p: Proposal): string[] => [...new Set([...files.map(norm), ...p.deltas.map((d) => d.file)])];

// --- unified diff ----------------------------------------------------------------------------------------------

/** A unified diff of one file (`git apply` format, 3 lines of context). Line-based LCS; pages are small. */
export function unifiedDiff(file: string, before: string, after: string): string {
  // A text ending in a newline has no empty last line; one without gets git's "No newline" marker.
  const linesOf = (t: string) => (t === '' ? [] : t.endsWith('\n') ? t.slice(0, -1).split('\n') : t.split('\n'));
  const a = linesOf(before);
  const b = linesOf(after);
  const noNlA = before !== '' && !before.endsWith('\n');
  const noNlB = after !== '' && !after.endsWith('\n');
  const n = a.length;
  const m = b.length;
  // A last line without its newline differs from the same text with one.
  const eq = (i: number, j: number) => a[i] === b[j] && (i === n - 1 && noNlA) === (j === m - 1 && noNlB);
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = eq(i, j) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const ops: { t: ' ' | '-' | '+'; s: string; ai: number; bi: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && eq(i, j)) ops.push({ t: ' ', s: a[i], ai: i++, bi: j++ });
    else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) ops.push({ t: '+', s: b[j], ai: i, bi: j++ });
    else ops.push({ t: '-', s: a[i], ai: i++, bi: j });
  }
  const out = [`--- a/${file}`, `+++ b/${file}`];
  const C = 3;
  let k = 0;
  while (k < ops.length) {
    if (ops[k].t === ' ') {
      k++;
      continue;
    }
    const start = Math.max(0, k - C);
    let end = k;
    // Extend the hunk while changes are within 2*C lines of each other.
    for (let x = k; x < ops.length; x++) {
      if (ops[x].t !== ' ') end = x;
      else if (x - end > 2 * C) break;
    }
    const stop = Math.min(ops.length, end + C + 1);
    const hunk = ops.slice(start, stop);
    const aStart = hunk[0].ai;
    const bStart = hunk[0].bi;
    const aLen = hunk.filter((o) => o.t !== '+').length;
    const bLen = hunk.filter((o) => o.t !== '-').length;
    out.push(`@@ -${aLen ? aStart + 1 : aStart},${aLen} +${bLen ? bStart + 1 : bStart},${bLen} @@`);
    for (const o of hunk) {
      out.push(`${o.t}${o.s}`);
      const lastA = o.t !== '+' && o.ai === n - 1 && noNlA;
      const lastB = o.t !== '-' && o.bi === m - 1 && noNlB;
      if (lastA || lastB) out.push('\\ No newline at end of file');
    }
    k = stop;
  }
  return `${out.join('\n')}\n`;
}

/** The proposal as text: what was found per product, then the diff of every file. */
export function formatProposal(p: Proposal): string[] {
  const lines: string[] = [];
  if (!p.coupling.products.length) return ['No product code changed: nothing to propose.'];
  for (const c of p.coupling.products) {
    const pp = p.products.find((x) => x.product === c.product);
    if (c.coupled) lines.push(`${c.product}: docs already updated in this change (${c.features.join(', ')} and the changelog).`);
    else if (pp?.ask) lines.push(`${c.product}: ${pp.ask}`);
    else lines.push(`${c.product}: ${c.code.length} code file(s) changed – proposing ${pp?.features.length ? pp.features.map((s) => `features/${s}.md`).join(', ') : 'the changelog'}${pp?.matchedBy.length ? ` (${pp.matchedBy.join('; ')})` : ''}`);
  }
  for (const d of p.deltas) lines.push('', `# ${d.file}: ${d.why}`, unifiedDiff(d.file, d.before, d.after).replace(/\n$/, ''));
  return lines;
}
