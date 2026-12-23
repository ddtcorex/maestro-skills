/** The `PreToolUse` JSON that Claude Code and Codex both read. */
export declare function hookDecision(decision: 'deny' | 'ask', reason: string): string;
export interface HookPayload {
    toolName: string;
    toolInput: Record<string, unknown>;
    cwd?: string;
    session?: string;
}
/** Throws on anything that is not a tool call, so the caller denies it. */
export declare function parseHookPayload(raw: string): HookPayload;
/** The fail-closed answer for a payload or internal error, journalled when it can be. */
export declare function contractMismatch(surface: string, env: NodeJS.ProcessEnv, e: unknown): Promise<string>;
/** When the module at `moduleUrl` is the process entry, answer one payload from stdin. */
export declare function runHookMain(moduleUrl: string, run: (raw: string) => Promise<string>): void;
