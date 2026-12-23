#!/usr/bin/env node
import type { ClaudeHookOptions } from './claude-hook.mjs';
export interface CodexHookOptions extends ClaudeHookOptions {
    /** Time the checks may take; hooks/codex.json gives the whole hook 10 s. */
    deadlineMs?: number;
}
/**
 * Evaluate one Codex PreToolUse payload. Returns deny JSON or an empty string.
 * Codex stops a tool on `deny` only, so `ask` and every failure are answered `deny`.
 */
export declare function runCodexHook(raw: string, opts?: CodexHookOptions): Promise<string>;
