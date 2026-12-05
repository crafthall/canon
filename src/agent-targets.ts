/**
 * Agent files for coding agents other than Claude Code (issue #222). `canon init --agents codex,cursor,…` writes the
 * same agent rules as the Claude Code block into the files each tool reads, so any of them can keep the hub current.
 *   - `AGENTS.md`: the agent-rules block. Codex, Cursor, GitHub Copilot's coding agent and OpenCode read this file.
 *   - `.agents/skills/canon-upkeep/SKILL.md`: a portable skill (name and description front matter, Agent Skills
 *     format) holding the steps to update the hub after a change, for tools that load skills from `.agents/skills`.
 *   - `cursor` also gets `.cursor/rules/canon.mdc` (`alwaysApply: true`), which points to the same rules.
 * Every file carries the same hub folder, page names and check command as the Claude Code block. A test compares them.
 * Never rewrites what is there: a block or file already present is left as it is. Pure: it plans, the caller writes.
 */
import { AGENT_RULES_END, AGENT_RULES_START, agentRulesSnippet, planAgentRules, type AgentRulesOptions, type AgentRulesPlan } from './agent-rules.ts';
import { HUB_DIR } from './model.ts';
import type { HubSource } from './source.ts';

/** The coding agents `canon init --agents` knows. `claude` is the default and the only one before #222. */
export const AGENT_TOOLS = ['claude', 'codex', 'cursor', 'copilot', 'opencode'] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];

export const AGENTS_FILE = 'AGENTS.md';
export const PORTABLE_SKILL_FILE = '.agents/skills/canon-upkeep/SKILL.md';
export const CURSOR_RULE_FILE = '.cursor/rules/canon.mdc';

/** The tools of a `--agents` value (`codex,cursor`, `all`); an unknown name is returned in `unknown`. */
export function parseAgentTools(value: string): { tools: AgentTool[]; unknown: string[] } {
  const names = value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (names.includes('all')) return { tools: [...AGENT_TOOLS], unknown: [] };
  const unknown = names.filter((n) => !(AGENT_TOOLS as readonly string[]).includes(n));
  const tools = AGENT_TOOLS.filter((t) => names.includes(t));
  return { tools, unknown };
}

/** The portable skill: when to use it and the steps to update the hub, with the same paths and check as the block. */
export function portableSkill({ hubDir = HUB_DIR, checkCommand = 'canon check --all' }: AgentRulesOptions = {}): string {
  return [
    '---',
    'name: canon-upkeep',
    `description: Use after any change to a product's code or behaviour – update its Crafthall Canon docs in ${hubDir}/<id>/ in the same change and run ${checkCommand}.`,
    '---',
    '',
    '# Keep the product docs current (Crafthall Canon)',
    '',
    `Every product has one docs folder, \`${hubDir}/<id>/\`. Its README holds the status and the Changelog.`,
    '',
    '1. Find the product the change belongs to (the project tagged `product:<id>`, or the folder named in the hub README).',
    '2. Update `business-product/features/<slug>.md` of every feature the change adds or changes, and its row in `business-product/features/README.md`.',
    '3. A price, channel, gate or decision changed: update its page (`monetization.md`, `go-to-market.md`, `roadmap.md`, a decision record).',
    '4. Fix any page the change made untrue.',
    '5. Add one line to the hub README "Changelog": `- YYYY-MM-DD – what changed – <issue or PR>`.',
    '6. No product impact (a refactor, tooling): write `no product doc change: <reason>` in the commit message or the pull request body instead.',
    `7. Run \`${checkCommand}\` and fix every problem it reports. New pages stay \`status: draft\` until a person confirms them.`,
    '',
  ].join('\n');
}

/** The Cursor rule: always applied, pointing to the rules in AGENTS.md (one copy of the wording). */
export function cursorRule({ hubDir = HUB_DIR, checkCommand = 'canon check --all' }: AgentRulesOptions = {}): string {
  return ['---', `description: Crafthall Canon – keep ${hubDir}/<id>/ current with every change`, 'alwaysApply: true', '---', '', `Follow the "Product docs (Crafthall Canon)" rules in @${AGENTS_FILE}: update the product's pages in \`${hubDir}/<id>/\` and its Changelog in the same change, then run \`${checkCommand}\`.`, ''].join('\n');
}

/** The block in one given file: create it, append to it or leave it (a block already there). */
function blockIn(source: HubSource, file: string, o: AgentRulesOptions): AgentRulesPlan {
  const block = agentRulesSnippet(o);
  const text = source.read(file);
  if (text == null) return { file, action: 'create', text: block };
  if (text.includes(AGENT_RULES_START.replace(/ v\d+ -->$/, '')) || text.includes(AGENT_RULES_END)) return { file, action: 'present', text };
  const sep = text === '' ? '' : text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  return { file, action: 'append', text: `${text}${sep}${block}` };
}

const whole = (source: HubSource, file: string, text: string): AgentRulesPlan => (source.read(file) != null ? { file, action: 'present', text: source.read(file) as string } : { file, action: 'create', text });

/**
 * Every agent file the chosen tools need, one plan per file, in a fixed order. `claude` alone is the plan of
 * `planAgentRules` (CLAUDE.md, or AGENTS.md when only that exists), as before #222.
 */
export function planAgentFiles(source: HubSource, tools: readonly AgentTool[], o: AgentRulesOptions = {}): AgentRulesPlan[] {
  const plans: AgentRulesPlan[] = [];
  if (tools.includes('claude')) plans.push(planAgentRules(source, o));
  const others = tools.filter((t) => t !== 'claude');
  if (!others.length) return plans;
  if (!plans.some((p) => p.file === AGENTS_FILE)) plans.push(blockIn(source, AGENTS_FILE, o));
  plans.push(whole(source, PORTABLE_SKILL_FILE, portableSkill(o)));
  if (others.includes('cursor')) plans.push(whole(source, CURSOR_RULE_FILE, cursorRule(o)));
  return plans;
}
