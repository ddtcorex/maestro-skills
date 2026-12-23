#!/usr/bin/env node
import { Journal, journalDir } from './journal.mjs';
import { guardDisabled } from './config.mjs';
import { evaluateCall } from './evaluate.mjs';
import { redact } from './redact.mjs';
import { runHookMain } from './hook-common.mjs';
const SURFACE = 'antigravity';
/** `{}` means no objection; `allow` would approve the call for the user. */
function decision(kind, reason) {
    return JSON.stringify({ decision: kind, reason }) + '\n';
}
function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function parsePayload(raw) {
    let payload;
    try {
        payload = JSON.parse(raw);
    }
    catch {
        throw new Error('hook payload is not valid JSON');
    }
    if (!isObject(payload))
        throw new Error('hook payload is not an object');
    const toolCall = payload.toolCall;
    if (!isObject(toolCall))
        throw new Error('hook payload carries no toolCall object');
    if (typeof toolCall.name !== 'string' || toolCall.name === '')
        throw new Error('toolCall carries no name');
    if (!isObject(toolCall.args))
        throw new Error('toolCall carries no args object');
    return {
        toolName: toolCall.name,
        args: toolCall.args,
        cwd: typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : undefined,
        session: typeof payload.conversationId === 'string' ? payload.conversationId : undefined,
    };
}
/** Map one Antigravity tool call to the classifier's tool name and args. */
function callFor(p, fallbackCwd) {
    const cwd = p.cwd ?? fallbackCwd;
    switch (p.toolName) {
        case 'run_command': {
            const command = p.args.CommandLine;
            if (typeof command !== 'string')
                throw new Error('run_command carries no string CommandLine');
            const workdir = typeof p.args.Cwd === 'string' && p.args.Cwd ? p.args.Cwd : cwd;
            return { tool: 'bash', args: { command }, cwd: workdir };
        }
        case 'read_file':
        case 'write_file':
        case 'edit_file': {
            const path = p.args.Path;
            if (typeof path !== 'string' || path === '')
                throw new Error(`${p.toolName} carries no string Path`);
            const tool = p.toolName === 'read_file' ? 'read' : p.toolName === 'write_file' ? 'write' : 'edit';
            return { tool, args: { file_path: path }, cwd };
        }
        default:
            throw new Error(`unknown tool ${p.toolName}`);
    }
}
async function withDeadline(work, deadline) {
    let timer;
    try {
        const result = await Promise.race([
            work,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('guard deadline exceeded')), Math.max(0, deadline - Date.now()));
            }),
        ]);
        // A synchronous check blocks the timer, so the deadline is also checked after it returns.
        if (Date.now() > deadline)
            throw new Error('guard deadline exceeded');
        return result;
    }
    finally {
        if (timer !== undefined)
            clearTimeout(timer);
    }
}
/** Margin kept for process exit; a second journal write this close to the deadline can time the hook out. */
const JOURNAL_MARGIN_MS = 500;
async function failClosed(env, e, journalIt) {
    const message = e?.message ?? String(e);
    if (journalIt) {
        try {
            const journal = new Journal({ dir: journalDir(env) });
            await journal.append({
                surface: SURFACE, tool: 'unknown', rule: 'contract-mismatch', tier: 'deny', target: 'PreToolUse',
                outcome: 'denied', note: message,
            });
        }
        catch {
            // Best effort: the deny below is the contract, the journal is secondary.
        }
    }
    return decision('deny', `contract-mismatch :: ${redact(message)}`);
}
async function evaluate(raw, opts, env) {
    const p = parsePayload(raw);
    const cwd = p.cwd ?? opts.cwd ?? process.cwd();
    const call = callFor(p, cwd);
    const { classifyFn } = opts;
    const evaluation = await evaluateCall(call, {
        surface: SURFACE,
        env,
        namesFromDirs: true,
        ...(classifyFn ? { classifyAllFn: (ctx) => [classifyFn(ctx)] } : {}),
    });
    if (evaluation.level === 'allow')
        return '{}\n';
    const journal = new Journal({ dir: journalDir(env), journal: { journalDays: evaluation.config.journalDays } });
    for (const f of evaluation.findings) {
        const outcome = f.level === 'log' ? 'passed' : f.level === 'deny' ? 'denied' : undefined;
        await journal.append({
            surface: SURFACE, session: p.session, tool: p.toolName, rule: f.ruleId, tier: f.level, target: f.target,
            repo: f.repo, branch: f.branch, cwd, outcome,
        });
    }
    if (evaluation.level === 'log')
        return '{}\n';
    return decision(evaluation.level === 'deny' ? 'deny' : 'force_ask', evaluation.reason);
}
/**
 * Evaluate one Antigravity PreToolUse payload. `ask` becomes `force_ask`; an
 * allowed or logged call answers `{}`, never `allow`. Never throws.
 */
export async function runAntigravityHook(raw, opts = {}) {
    const env = opts.env ?? process.env;
    if (guardDisabled(env))
        return '{}\n';
    const deadline = Date.now() + (opts.deadlineMs ?? 5000);
    try {
        return await withDeadline(evaluate(raw, opts, env), deadline);
    }
    catch (e) {
        return failClosed(env, e, Date.now() + JOURNAL_MARGIN_MS < deadline);
    }
}
runHookMain(import.meta.url, (raw) => runAntigravityHook(raw, { env: process.env, cwd: process.cwd() }));
