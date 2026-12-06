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
import { type AgentRulesOptions, type AgentRulesPlan } from './agent-rules.js';
import type { HubSource } from './source.js';
/** The coding agents `canon init --agents` knows. `claude` is the default and the only one before #222. */
export declare const AGENT_TOOLS: readonly ["claude", "codex", "cursor", "copilot", "opencode"];
export type AgentTool = (typeof AGENT_TOOLS)[number];
export declare const AGENTS_FILE = "AGENTS.md";
export declare const PORTABLE_SKILL_FILE = ".agents/skills/canon-upkeep/SKILL.md";
export declare const CURSOR_RULE_FILE = ".cursor/rules/canon.mdc";
/** The tools of a `--agents` value (`codex,cursor`, `all`); an unknown name is returned in `unknown`. */
export declare function parseAgentTools(value: string): {
    tools: AgentTool[];
    unknown: string[];
};
/** The portable skill: when to use it and the steps to update the hub, with the same paths and check as the block. */
export declare function portableSkill({ hubDir, checkCommand }?: AgentRulesOptions): string;
/** The Cursor rule: always applied, pointing to the rules in AGENTS.md (one copy of the wording). */
export declare function cursorRule({ hubDir, checkCommand }?: AgentRulesOptions): string;
/**
 * Every agent file the chosen tools need, one plan per file, in a fixed order. `claude` alone is the plan of
 * `planAgentRules` (CLAUDE.md, or AGENTS.md when only that exists), as before #222.
 */
export declare function planAgentFiles(source: HubSource, tools: readonly AgentTool[], o?: AgentRulesOptions): AgentRulesPlan[];
