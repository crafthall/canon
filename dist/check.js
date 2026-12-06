/**
 * The structure check of a product hub (rules and layout: docs/layout.md). For a product folder <hubDir>/<id>/ it reports
 *   1. a file or folder that is not in the fixed layout (rule `layout`),
 *   2. a Markdown page without the front matter keys product, page, status, updated, or with a wrong product or date
 *      (`front-matter`),
 *   3. a relative (or repo-root) Markdown link whose target does not exist (`link`),
 *   4. a page the lifecycle stage requires that is missing (`lifecycle`; matrix: REQUIREMENTS in model.ts), and a hub
 *      README status outside the enum (`status`),
 *   5. a feature file without an enum status (`feature`), without a row in features/README.md, or a row without a file
 *      (`catalog`),
 *   6. a decision record missing from decisions/README.md (`adr-index`),
 *   7. an app named in the hub README that does not exist or lacks the Nx tag product:<id> (`app`),
 *   8. the same "## " topic heading as a main section of two pages, Changelog, Sources and History excepted; feature
 *      pages, decision records and the business plan are not compared (`topic`),
 *   9. a project in apps/ or libs/ tagged product:<id> without <hubDir>/<id>/README.md (`tagged-without-hub`), a
 *      product folder with a reserved name (`reserved-id`) and a stray file in <hubDir>/ (`hub-folder`),
 *  10. a project package.json or project.json in apps/ or libs/ that is not valid JSON, so its Nx tags cannot be read (`package-json`,
 *      reported as a problem, not a crash),
 *  11. an `upkeep` value in the front matter of <hubDir>/README.md other than active or paused (`front-matter`).
 *  12. a use case page (business-product/use-cases.md) that disagrees with the `use-cases:` front matter of the feature
 *      pages, or a built feature that names no use case (`use-case`; rules in use-cases.ts).
 * Pure: every read goes through a `HubSource` (or the callbacks of checkProduct / checkConsistency).
 */
import { featureTableRows } from "./readers.js";
import { featureUseCases, readUseCases, useCaseProblems } from "./use-cases.js";
import { FEATURE_STATUSES, FRONT_MATTER_KEYS, HUB_DIR, PRODUCT_STATUSES, REQUIREMENTS, RESERVED_IDS, STAGES, STAGE_OF_STATUS, UPKEEP_STATES, WORKFLOW_PAGES, hubRootReadme, resolveHubDir } from "./model.js";
import { joinPath } from "./source.js";
/** Rule ids of the structure check (stable: the `--json` contract carries them). */
export const CHECK_RULES = ['layout', 'front-matter', 'link', 'lifecycle', 'status', 'feature', 'catalog', 'adr-index', 'app', 'topic', 'tagged-without-hub', 'reserved-id', 'hub-folder', 'package-json', 'use-case'];
export const FRONT_KEYS = FRONT_MATTER_KEYS;
const KEBAB = '[a-z0-9]+(?:-[a-z0-9]+)*';
/**
 * The fixed layout: exact paths (`files`) and patterns for the open folders. A path inside a product folder is
 * allowed when it is listed or matches a pattern; folders are allowed when listed in `dirs`.
 */
export const LAYOUT = {
    files: new Set([
        'README.md',
        'business-product/overview.md',
        'business-product/business-plan.md',
        'business-product/business-model.json',
        'business-product/value-proposition.md',
        'business-product/competitive-index.md',
        'business-product/competition-landscape.md',
        'business-product/go-to-market.md',
        'business-product/monetization.md',
        'business-product/marketing.md',
        'business-product/brand.md',
        'business-product/roadmap.md',
        'business-product/experiments.md',
        'business-product/features/README.md',
        'business-product/features/candidates.md',
        'business-product/use-cases.md',
        'architecture-engineering/overview.md',
        'architecture-engineering/components-and-data-flows.md',
        'architecture-engineering/technology-stack.md',
        'architecture-engineering/decisions/README.md',
        'ai-development-workflow/agent-instructions.md',
        'ai-development-workflow/documentation-rules.md',
        'ai-development-workflow/definition-of-done.md',
        'ai-development-workflow/documentation-skills.md',
    ]),
    patterns: [
        new RegExp(`^business-product\\/releases\\/${KEBAB}\\.md$`),
        new RegExp(`^business-product\\/features\\/${KEBAB}\\.md$`),
        new RegExp(`^architecture-engineering\\/decisions\\/\\d{4}-${KEBAB}\\.md$`),
        new RegExp(`^architecture-engineering\\/technical\\/${KEBAB}\\.md$`),
        /^architecture-engineering\/technical\/potential-problems\.grades\.json$/,
        new RegExp(`^architecture-engineering\\/technical\\/rules\\/(?:README\\.md|${KEBAB}\\.md|notes\\.json)$`),
        /^architecture-engineering\/technical\/rule-registry\.json$/,
    ],
    dirs: new Set(['business-product', 'business-product/releases', 'business-product/features', 'architecture-engineering', 'architecture-engineering/decisions', 'architecture-engineering/technical', 'architecture-engineering/technical/rules', 'ai-development-workflow']),
};
/** Whether a path (relative to a product folder) is a file the layout allows. */
export const allowedFile = (p) => LAYOUT.files.has(p) || LAYOUT.patterns.some((re) => re.test(p));
/** Top-level `key: value` lines of a page's front matter as raw strings, or null when there is no front matter. */
export function frontKeys(text) {
    const m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    if (!m)
        return null;
    const out = {};
    for (const line of m[1].split(/\r?\n/)) {
        const k = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
        if (k)
            out[k[1]] = k[2].trim();
    }
    return out;
}
/** Relative and repo-root link targets of a Markdown text (fenced code and inline code skipped). */
export function linkTargets(text) {
    const out = [];
    let fence = false;
    for (const line of String(text).split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) {
            fence = !fence;
            continue;
        }
        if (fence)
            continue;
        for (const [, target] of line.replace(/`[^`]*`/g, '').matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
            if (/^(https?:|mailto:|#)/.test(target))
                continue;
            out.push(target);
        }
    }
    return out;
}
/** Normalises a "/"-separated path like path.posix.normalize (no file system). */
export function normalizePath(p) {
    const abs = p.startsWith('/');
    const out = [];
    for (const part of p.split('/')) {
        if (part === '' || part === '.')
            continue;
        if (part === '..') {
            if (out.length && out[out.length - 1] !== '..')
                out.pop();
            else if (!abs)
                out.push('..');
        }
        else
            out.push(part);
    }
    if (!out.length)
        return abs ? '/' : p.endsWith('/') ? './' : '.';
    return (abs ? '/' : '') + out.join('/') + (p.endsWith('/') ? '/' : '');
}
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');
/** Layout, front matter and link problems of one product folder (`entries` = every file and folder, relative). */
export function checkProduct(id, entries, { read, exists, base = `${HUB_DIR}/${id}` }) {
    const problems = [];
    const add = (rule, file, message) => problems.push({ rule, file, message });
    for (const e of entries) {
        if (e.dir) {
            if (!LAYOUT.dirs.has(e.path))
                add('layout', `${base}/${e.path}/`, `${base}/${e.path}/: folder not in the product hub layout`);
            continue;
        }
        const file = `${base}/${e.path}`;
        if (!allowedFile(e.path)) {
            // A file inside an unknown folder is reported once, through its folder.
            if (!entries.some((d) => d.dir && e.path.startsWith(`${d.path}/`) && !LAYOUT.dirs.has(d.path)))
                add('layout', file, `${file}: file not in the product hub layout`);
            continue;
        }
        if (!e.path.endsWith('.md'))
            continue;
        const text = read(e.path);
        const keys = frontKeys(text);
        if (!keys)
            add('front-matter', file, `${file}: no front matter (${FRONT_KEYS.join(', ')})`);
        else {
            const missing = FRONT_KEYS.filter((k) => !keys[k]);
            if (missing.length)
                add('front-matter', file, `${file}: front matter misses ${missing.join(', ')}`);
            if (keys.product && id !== '_template' && keys.product !== id)
                add('front-matter', file, `${file}: front matter says product "${keys.product}" in folder "${id}"`);
            if (keys.updated && id !== '_template' && !/^\d{4}-\d{2}-\d{2}$/.test(keys.updated))
                add('front-matter', file, `${file}: "updated" must be a date YYYY-MM-DD`);
        }
        for (const target of linkTargets(text)) {
            const f = decodeURI(target.split('#')[0]);
            if (!f)
                continue;
            const repoPath = f.startsWith('/') ? f.slice(1) : normalizePath(`${base}/${dirOf(e.path)}/${f}`);
            if (repoPath.startsWith('..') || !exists(repoPath.replace(/\/$/, '')))
                add('link', file, `${file}: broken link "${target}"`);
        }
    }
    return problems;
}
/**
 * Lifecycle files: which file(s) meet each requirement of the matrix (REQUIREMENTS). A requirement is met when every
 * file of one alternative exists.
 */
export const REQUIREMENT_FILES = {
    overview: [['business-product/overview.md']],
    value: [['business-product/value-proposition.md']],
    'business-plan': [['business-product/business-plan.md', 'business-product/business-model.json']],
    catalog: [['business-product/features/README.md']],
    roadmap: [['business-product/roadmap.md']],
    experiments: [['business-product/experiments.md']],
    gtm: [['business-product/go-to-market.md'], ['business-product/marketing.md']],
    monetization: [['business-product/monetization.md']],
    brand: [['business-product/brand.md']],
    architecture: [['architecture-engineering/overview.md']],
    components: [['architecture-engineering/components-and-data-flows.md']],
    stack: [['architecture-engineering/technology-stack.md']],
    adr: [['architecture-engineering/decisions/README.md']],
    technical: [],
    metrics: [['architecture-engineering/technical/testing.md']],
    'ai-workflow': [WORKFLOW_PAGES.map((k) => `ai-development-workflow/${k}.md`)],
};
/** "## " headings that are expected in many pages (templates), so they are not a topic in two files. */
export const SHARED_HEADINGS = new Set(['changelog', 'sources', 'history']);
const normHeading = (h) => h.toLowerCase().replace(/^\d+[a-z]?[.)]?\s*/, '').replace(/[`*_]/g, '').replace(/\s*\(.*\)\s*$/, '').trim();
/**
 * Consistency problems of one product folder beyond the structure: lifecycle files, feature catalog, ADR index, app
 * tags and topic headings. `files` = paths relative to the folder.
 */
export function checkConsistency(id, files, { read, appTags, appFiles = () => ['package.json'], base = `${HUB_DIR}/${id}` }) {
    const problems = [];
    const add = (rule, file, message) => problems.push({ rule, file, message });
    const has = (p) => files.has(p);
    const readme = has('README.md') ? read('README.md') : '';
    const meta = frontKeys(readme) || {};
    // 1. Pages the lifecycle stage requires.
    const stage = STAGE_OF_STATUS[meta.status];
    const si = STAGES.findIndex((s) => s.id === stage);
    if (meta.status && !PRODUCT_STATUSES.includes(meta.status))
        add('status', `${base}/README.md`, `${base}/README.md: status "${meta.status}" is not one of ${PRODUCT_STATUSES.join(', ')}`);
    if (si >= 0) {
        for (const r of REQUIREMENTS) {
            if (r.levels[si] !== 'R')
                continue;
            const alts = REQUIREMENT_FILES[r.id] || [];
            if (r.id === 'metrics' && /^##\s+product metrics/im.test(readme))
                continue;
            if (alts.length && !alts.some((alt) => alt.every(has)))
                add('lifecycle', base, `${base}: ${r.label} is required at ${STAGES[si].label} – add ${alts.map((a) => a.join(' + ')).join(' or ')}`);
        }
    }
    // 2. Feature files: a status from the enum and a row in the catalog.
    const features = [...files].filter((p) => /^business-product\/features\/[a-z0-9-]+\.md$/.test(p) && !/\/(README|candidates)\.md$/.test(p)).sort();
    const catalog = has('business-product/features/README.md') ? read('business-product/features/README.md') : '';
    const listed = new Set(featureTableRows(catalog, { sameFolder: true }).flatMap((r) => r.docs));
    for (const f of features) {
        const slug = f.split('/').pop().replace(/\.md$/, '');
        const status = (read(f).match(/^status:\s*(\S+)/m) || [])[1];
        if (!FEATURE_STATUSES.includes(status))
            add('feature', `${base}/${f}`, `${base}/${f}: feature status "${status || 'none'}" – use one of ${FEATURE_STATUSES.join(', ')}`);
        if (catalog && !listed.has(slug))
            add('catalog', `${base}/${f}`, `${base}/${f}: not in the feature catalog (business-product/features/README.md)`);
    }
    for (const slug of listed)
        if (!has(`business-product/features/${slug}.md`))
            add('catalog', `${base}/business-product/features/README.md`, `${base}/business-product/features/README.md: catalog row links ${slug}.md, which does not exist`);
    // 2b. Use cases: business-product/use-cases.md and the `use-cases:` front matter of the feature pages agree.
    if (has('business-product/use-cases.md')) {
        const useCases = readUseCases(read('business-product/use-cases.md'));
        const featureList = features.map((f) => {
            const meta = frontKeys(read(f)) || {};
            return { slug: f.split('/').pop().replace(/\.md$/, ''), status: meta.status, useCases: featureUseCases(meta['use-cases']) };
        });
        for (const p of useCaseProblems(useCases, featureList))
            add('use-case', `${base}/${p.file}`, `${base}/${p.file}: ${p.message}`);
    }
    // 3. Every decision record is in the decisions index.
    const index = has('architecture-engineering/decisions/README.md') ? read('architecture-engineering/decisions/README.md') : null;
    for (const f of [...files].filter((p) => /^architecture-engineering\/decisions\/\d{4}-[^/]+\.md$/.test(p))) {
        const name = f.split('/').pop();
        if (index == null)
            add('adr-index', `${base}/${f}`, `${base}/${f}: decision record without architecture-engineering/decisions/README.md`);
        else if (!index.includes(`](${name})`) && !index.includes(`](./${name})`))
            add('adr-index', `${base}/${f}`, `${base}/${f}: not linked from the decisions index (architecture-engineering/decisions/README.md)`);
    }
    // 4. Apps named in the hub README exist and carry product:<id>.
    if (id !== '_template') {
        // A link from the README to the repo root climbs one `../` per segment of the product folder (4 under docs/crafthall/canon, 3 in the legacy docs/product-hub).
        const up = base.split('/').filter(Boolean).length;
        const apps = new Set([...readme.matchAll(new RegExp(`\\]\\((?:\\.\\./){${up}}(apps/[a-z0-9-]+)/`, 'g'))].map((m) => m[1]));
        if (meta.app && meta.app !== 'none' && /^apps\//.test(meta.app))
            apps.add(meta.app.replace(/\/$/, ''));
        for (const app of apps) {
            let tags;
            try {
                tags = appTags(app);
            }
            catch (e) {
                if (!(e instanceof ProjectJsonError))
                    throw e;
                add('package-json', e.file, packageJsonMessage(e.file));
                continue;
            }
            if (!tags)
                add('app', `${base}/README.md`, `${base}/README.md: names ${app}, which does not exist`);
            else if (!tags.includes(`product:${id}`)) {
                const files = appFiles(app);
                // A package.json-only project keeps the fixed wording; with a project.json the line names each file.
                const where = files.length && files.some((f) => f !== 'package.json') ? files.map((f) => (f === 'project.json' ? `${app}/project.json "tags"` : `${app}/package.json "nx": { "tags" }`)).join(' or ') : '"nx": { "tags" }';
                add('app', `${app}/${files[0] || 'package.json'}`, `${(files.length ? files : ['package.json']).map((f) => `${app}/${f}`).join(', ')}: named in ${base}/README.md but has no "product:${id}" Nx tag (add it to ${where} – Canon docs, layout.md "App tags")`);
            }
        }
    }
    // 5. One topic in one file: the same "## " heading as a main section of two pages. Feature pages, decision records and
    // the business plan are left out: the plan is a standalone document moved in whole (offer, money, channel …), and the
    // topic pages link its numbers instead of copying them.
    const pages = [...files].filter((p) => p.endsWith('.md') && !/^business-product\/features\/|^architecture-engineering\/decisions\/|^business-product\/business-plan\.md$/.test(p));
    const seen = new Map();
    for (const p of pages) {
        // A section that only points to the page holding the topic ("Moved … to [page](…)") is not a second copy.
        let fence = false;
        let cur = null;
        const sections = [];
        for (const line of read(p).split('\n')) {
            if (/^\s*(```|~~~)/.test(line))
                fence = !fence;
            const m = !fence && line.match(/^##\s+(.+?)\s*$/);
            if (m)
                sections.push((cur = { h: normHeading(m[1]), body: '' }));
            else if (cur)
                cur.body += line + '\n';
        }
        for (const s of sections) {
            if (!s.h || SHARED_HEADINGS.has(s.h) || /^moved\b/i.test(s.body.trim()))
                continue;
            if (!seen.has(s.h))
                seen.set(s.h, new Set());
            seen.get(s.h).add(p);
        }
    }
    for (const [h, where] of seen)
        if (where.size > 1)
            add('topic', base, `${base}: topic "${h}" is a main section in ${[...where].sort().join(' and ')} – keep it in one page and link from the others`);
    return problems;
}
/** Every file and folder under `dir` (repo-relative), relative to it, sorted per folder; .DS_Store skipped. */
export function walkHub(source, dir, prefix = '') {
    const out = [];
    for (const name of source.list(dir).sort()) {
        if (name === '.DS_Store')
            continue;
        const abs = joinPath(dir, name);
        const path = prefix ? `${prefix}/${name}` : name;
        if (source.isDir(abs))
            out.push({ path, dir: true }, ...walkHub(source, abs, path));
        else
            out.push({ path, dir: false });
    }
    return out;
}
/** A project's package.json that is not valid JSON (`file` is its repo-relative path). */
export class ProjectJsonError extends Error {
    file;
    constructor(file) {
        super(`${file} is not valid JSON`);
        this.name = 'ProjectJsonError';
        this.file = file;
    }
}
/** The `package-json` problem line (no parser detail: it differs between JavaScript engines, and the contract is fixed). */
const packageJsonMessage = (file) => `${file}: not valid JSON – its Nx tags cannot be read; fix the file`;
/** The files of a project that can hold Nx tags, in the order Nx reads them. */
export const PROJECT_TAG_FILES = ['package.json', 'project.json'];
/**
 * Nx tags of a project: the union of package.json "nx.tags" and project.json "tags" (Nx merges both), with the files
 * that exist and the file each tag comes from (the first that has it). Null when the project has neither file. Throws a
 * `ProjectJsonError` when one of them is not valid JSON.
 */
export const projectTagSources = (source) => (projectDir) => {
    const files = [];
    const from = new Map();
    for (const name of PROJECT_TAG_FILES) {
        const file = joinPath(projectDir, name);
        const text = source.read(file);
        if (text == null)
            continue;
        files.push(name);
        let json;
        try {
            json = JSON.parse(text);
        }
        catch {
            throw new ProjectJsonError(file);
        }
        const tags = name === 'package.json' ? json?.nx?.tags : json?.tags;
        if (Array.isArray(tags))
            for (const t of tags)
                if (typeof t === 'string' && !from.has(t))
                    from.set(t, name);
    }
    return files.length ? { tags: [...from.keys()], files, from } : null;
};
/**
 * Nx tags of a project (package.json "nx.tags" and project.json "tags"), or null when the project has neither file.
 * Throws a `ProjectJsonError` when one of them is not valid JSON.
 */
export const projectTags = (source) => (projectDir) => projectTagSources(source)(projectDir)?.tags ?? null;
/** The project's existing tag files (package.json, project.json); [] when it has neither or one is not valid JSON. */
const projectTagFiles = (source) => (projectDir) => {
    try {
        return projectTagSources(source)(projectDir)?.files ?? [];
    }
    catch (e) {
        if (e instanceof ProjectJsonError)
            return [];
        throw e;
    }
};
/** Every project folder in apps/ and libs/ with its Nx tags (null: no package.json or project.json) or `broken` (one is not JSON). */
function projects(source) {
    const out = [];
    const tagsOf = projectTagSources(source);
    for (const area of ['apps', 'libs']) {
        if (!source.isDir(area))
            continue;
        for (const d of source.list(area).sort()) {
            const dir = `${area}/${d}`;
            try {
                const found = tagsOf(dir);
                out.push({ dir, tags: found?.tags ?? null, from: found?.from ?? new Map(), broken: null });
            }
            catch (e) {
                if (!(e instanceof ProjectJsonError))
                    throw e;
                out.push({ dir, tags: null, from: new Map(), broken: e.file });
            }
        }
    }
    return out;
}
/**
 * Projects in apps/ and libs/ with a product:<id> tag: [{ dir, product, file }] (package.json "nx.tags" or project.json
 * "tags"; `file` = the one that has the tag). A package.json or project.json that is not valid JSON is skipped here; checkHub reports it as `package-json`.
 */
export function taggedProjects(source) {
    const out = [];
    for (const { dir, tags, from } of projects(source))
        for (const t of tags || [])
            if (t.startsWith('product:'))
                out.push({ dir, product: t.slice('product:'.length), file: `${dir}/${from.get(t) || 'package.json'}` });
    return out;
}
/**
 * Upkeep of a hub folder (UPKEEP_STATES): the `upkeep` key of `<hubDir>/README.md`'s front matter. `active` when the
 * README, its front matter or the key is missing; an unknown value is reported as `problem` and counts as `active`.
 */
export function hubUpkeep(source, hubDir) {
    const file = hubRootReadme(hubDir);
    const raw = frontKeys(source.read(file))?.upkeep;
    if (raw == null)
        return { upkeep: 'active', file, problem: null };
    const value = raw.replace(/^(["'])(.*)\1$/, '$2').trim();
    if (UPKEEP_STATES.includes(value))
        return { upkeep: value, file, problem: null };
    return { upkeep: 'active', file, problem: { rule: 'front-matter', file, message: `${file}: upkeep "${value}" is not one of ${UPKEEP_STATES.join(', ')} (upkeep: paused pauses the upkeep of every page; remove the key to keep them current)` } };
}
/** Checks every product folder under `hubDir` (or only `only`). `products` counts product folders ("_" folders not). */
export function checkHub(source, { hubDir = resolveHubDir((p) => source.isDir(p)).hubDir, only = null, newCommand = 'canon new', template = null } = {}) {
    if (!source.isDir(hubDir))
        return { products: 0, problems: [] };
    const problems = [];
    let products = 0;
    const exists = (p) => source.read(p) != null || source.isDir(p);
    const upkeep = hubUpkeep(source, hubDir).problem;
    if (upkeep)
        problems.push(upkeep);
    for (const name of source.list(hubDir).sort()) {
        const abs = joinPath(hubDir, name);
        if (!source.isDir(abs)) {
            if (name !== 'README.md' && name !== '.DS_Store')
                problems.push({ rule: 'hub-folder', file: `${hubDir}/${name}`, message: `${hubDir}/${name}: only README.md and product folders belong in ${hubDir}/` });
            continue;
        }
        if (only && name !== only)
            continue;
        if (RESERVED_IDS.includes(name)) {
            problems.push({ rule: 'reserved-id', file: `${hubDir}/${name}/`, message: `${hubDir}/${name}/: "${name}" is a reserved name (the hub viewer uses it for its own page, not a product) – rename the product folder` });
            continue;
        }
        products += name.startsWith('_') ? 0 : 1;
        const entries = walkHub(source, abs);
        const read = (p) => source.read(joinPath(abs, p));
        // In the repository's template, a page it does not override comes from `template` (see CheckHubOptions.template).
        const inTemplate = (p) => {
            const rel = p.startsWith(`${abs}/`) ? p.slice(abs.length + 1) : null;
            return !!template && rel != null && (template.read(rel) != null || template.isDir(rel));
        };
        const existsHere = name === '_template' && template ? (p) => exists(p) || inTemplate(p) : exists;
        problems.push(...checkProduct(name, entries, { read, exists: existsHere, base: abs }));
        if (!name.startsWith('_'))
            problems.push(...checkConsistency(name, new Set(entries.filter((e) => !e.dir).map((e) => e.path)), { read, appTags: projectTags(source), appFiles: projectTagFiles(source), base: abs }));
    }
    // A project tagged for a product needs that product's hub (the reverse – a hub naming an app – is checkConsistency).
    for (const { product, file } of taggedProjects(source)) {
        if (only && product !== only)
            continue;
        if (source.read(joinPath(hubDir, product, 'README.md')) == null)
            problems.push({ rule: 'tagged-without-hub', file, message: `${file}: tagged product:${product}, but ${hubDir}/${product}/README.md does not exist – create it with ${newCommand} ${product}` });
    }
    // A package.json that is not JSON hides its tags: reported once (a hub README naming the app may have reported it).
    for (const { broken: file } of projects(source)) {
        if (file && !problems.some((p) => p.rule === 'package-json' && p.file === file))
            problems.push({ rule: 'package-json', file, message: packageJsonMessage(file) });
    }
    return { products, problems };
}
