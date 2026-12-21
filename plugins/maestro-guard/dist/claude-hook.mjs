#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classify } from './rules.mjs';
import { decide, renderReason } from './decide.mjs';
import { redact } from './redact.mjs';
import { Journal, journalDir } from './journal.mjs';
import { guardDisabled, loadGuardConfig } from './config.mjs';
/** Every tool name the classifier maps; the PreToolUse matcher quotes this list. */
export const CLAUDE_TOOLS = ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep'];
function hookDecision(decision, reason) {
    return JSON.stringify({
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: decision,
            permissionDecisionReason: reason,
        },
    }) + '\n';
}
function surfaceFor(env) {
    const dir = env.CLAUDE_CONFIG_DIR ?? '';
    return dir.replace(/\/+$/, '').endsWith('.claude-go') ? 'claude-go' : 'claude';
}
/** Map a Claude Code tool call to the classifier's lowercase tool name and args. */
function mapTool(toolName, input) {
    switch (toolName) {
        case 'Bash':
            return { tool: 'bash', args: input };
        case 'Read':
            return { tool: 'read', args: input };
        case 'Write':
            return { tool: 'write', args: input };
        case 'Edit':
        case 'MultiEdit':
            return { tool: 'edit', args: input };
        case 'NotebookEdit':
            return { tool: 'write', args: { ...input, file_path: input.file_path ?? input.notebook_path } };
        case 'Glob':
        case 'Grep':
            return { tool: 'read', args: { file_path: input.file_path ?? input.path ?? input.pattern } };
        default:
            return { tool: toolName.toLowerCase(), args: input };
    }
}
function branchOf(dir) {
    if (!dir)
        return undefined;
    try {
        return execFileSync('git', ['branch', '--show-current'], { cwd: dir, timeout: 800, encoding: 'utf-8' }).trim() || undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * Evaluate one Claude Code PreToolUse payload. Returns the hook JSON to print
 * (deny or ask), or an empty string for allow/journal. Every failure fails
 * closed: a malformed payload or an internal error returns deny JSON.
 */
export async function runClaudeHook(raw, opts = {}) {
    const env = opts.env ?? process.env;
    const surface = surfaceFor(env);
    if (guardDisabled(env))
        return '';
    try {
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
        if (input !== undefined && (input === null || typeof input !== 'object' || Array.isArray(input))) {
            throw new Error('hook tool_input is not an object');
        }
        const toolInput = (input ?? {});
        const cwd = typeof p.cwd === 'string' && p.cwd ? p.cwd : (opts.cwd ?? process.cwd());
        const res = await loadGuardConfig({ cwd, env, surface });
        const cfg = res.config;
        const mapped = mapTool(p.tool_name, toolInput);
        const classifyFn = opts.classifyFn ?? classify;
        const verdict = classifyFn({
            tool: mapped.tool,
            args: mapped.args,
            cwd,
            settings: {
                protectedBranches: cfg.protectedBranches,
                protectedPaths: cfg.protectedPaths,
                guardPaths: cfg.guardPaths,
                workingDirContainment: cfg.workingDirContainment,
            },
            branchOf,
        });
        const { tier } = decide(verdict, cfg.rules);
        if (tier === 'allow')
            return '';
        const journal = new Journal({ dir: journalDir(env), journal: cfg.journal });
        const session = typeof p.session_id === 'string' ? p.session_id : undefined;
        if (tier === 'journal') {
            await journal.append({
                surface, session, tool: p.tool_name, rule: verdict.ruleId, tier, target: verdict.target,
                repo: verdict.repo, branch: verdict.branch, cwd, outcome: 'passed',
            });
            return '';
        }
        const reason = renderReason(verdict, redact);
        if (tier === 'deny') {
            await journal.append({
                surface, session, tool: p.tool_name, rule: verdict.ruleId, tier, target: verdict.target, cwd, outcome: 'denied',
            });
            return hookDecision('deny', reason);
        }
        await journal.append({
            surface, session, tool: p.tool_name, rule: verdict.ruleId, tier, target: verdict.target,
            repo: verdict.repo, branch: verdict.branch, cwd,
        });
        return hookDecision('ask', reason);
    }
    catch (e) {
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
}
async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin)
        chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8');
}
const isMain = (() => {
    try {
        return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    }
    catch {
        return false;
    }
})();
if (isMain) {
    readStdin()
        .then((raw) => runClaudeHook(raw, { env: process.env, cwd: process.cwd() }))
        .catch((e) => hookDecision('deny', `contract-mismatch :: ${redact(e?.message ?? String(e))}`))
        .then((output) => {
        if (output)
            process.stdout.write(output);
        process.exitCode = 0;
    });
}
