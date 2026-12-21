#!/usr/bin/env node
import type { ClassifyContext, Verdict } from './rules.mjs';
/** Every tool name the classifier maps; the PreToolUse matcher quotes this list. */
export declare const CLAUDE_TOOLS: readonly ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep'];
export interface ClaudeHookOptions {
    env?: NodeJS.ProcessEnv;
    cwd?: string;
    classifyFn?: (ctx: ClassifyContext) => Verdict;
}
/**
 * Evaluate one Claude Code PreToolUse payload. Returns the hook JSON to print
 * (deny or ask), or an empty string for allow/journal. Every failure fails
 * closed: a malformed payload or an internal error returns deny JSON.
 */
export declare function runClaudeHook(raw: string, opts?: ClaudeHookOptions): Promise<string>;
