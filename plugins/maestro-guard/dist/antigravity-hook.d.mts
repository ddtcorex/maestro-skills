#!/usr/bin/env node
import type { ClaudeHookOptions } from './claude-hook.mjs';
export interface AntigravityHookOptions extends ClaudeHookOptions {
    /** Time the checks may take; the root hooks.json gives the whole hook 10 s. */
    deadlineMs?: number;
}
/**
 * Evaluate one Antigravity PreToolUse payload. `ask` becomes `force_ask`; an
 * allowed or logged call answers `{}`, never `allow`. Never throws.
 */
export declare function runAntigravityHook(raw: string, opts?: AntigravityHookOptions): Promise<string>;
