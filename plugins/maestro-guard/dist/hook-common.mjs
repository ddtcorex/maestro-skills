import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { redact } from './redact.mjs';
import { Journal, journalDir } from './journal.mjs';
/** The `PreToolUse` JSON that Claude Code and Codex both read. */
export function hookDecision(decision, reason) {
    return JSON.stringify({
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: decision,
            permissionDecisionReason: reason,
        },
    }) + '\n';
}
/** Throws on anything that is not a tool call, so the caller denies it. */
export function parseHookPayload(raw) {
    let payload;
    try {
        payload = JSON.parse(raw);
    }
    catch {
        throw new Error('hook payload is not valid JSON');
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('hook payload is not an object');
    }
    const p = payload;
    if (typeof p.tool_name !== 'string' || p.tool_name === '') {
        throw new Error('hook payload carries no tool_name');
    }
    const input = p.tool_input;
    if (input === undefined || input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new Error('hook payload carries no tool_input object');
    }
    return {
        toolName: p.tool_name,
        toolInput: input,
        cwd: typeof p.cwd === 'string' && p.cwd ? p.cwd : undefined,
        session: typeof p.session_id === 'string' ? p.session_id : undefined,
    };
}
/** The fail-closed answer for a payload or internal error, journalled when it can be. */
export async function contractMismatch(surface, env, e) {
    const message = e?.message ?? String(e);
    try {
        const journal = new Journal({ dir: journalDir(env) });
        await journal.append({
            surface, tool: 'unknown', rule: 'contract-mismatch', tier: 'deny', target: 'PreToolUse',
            outcome: 'denied', note: message,
        });
    }
    catch {
        // Best effort: the deny below is the contract, the journal is secondary.
    }
    return hookDecision('deny', `contract-mismatch :: ${redact(message)}`);
}
async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin)
        chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8');
}
function isMain(moduleUrl) {
    try {
        return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl));
    }
    catch {
        return false;
    }
}
/** When the module at `moduleUrl` is the process entry, answer one payload from stdin. */
export function runHookMain(moduleUrl, run) {
    if (!isMain(moduleUrl))
        return;
    readStdin()
        .then(run)
        .catch((e) => hookDecision('deny', `contract-mismatch :: ${redact(e?.message ?? String(e))}`))
        .then((output) => {
        if (output)
            process.stdout.write(output);
        process.exitCode = 0;
    });
}
