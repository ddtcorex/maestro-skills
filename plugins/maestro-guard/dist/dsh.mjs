import { execSync } from 'node:child_process';
import { Journal } from './journal.mjs';
import { redact } from './redact.mjs';
import { classify } from './rules.mjs';
import { decide, renderReason } from './decide.mjs';
import { DEFAULT_CONFIG, guardDisabled, loadGuardConfig } from './config.mjs';
import { apply as applyFullScan } from './full-scan-tool.mjs';
import { applyStatusTools } from './status-tool.mjs';
import { makePreExecuteGuard } from './self-kill-guard.mjs';
/** DSH row id and channel declared by the profile patch. */
export const GUARD_ROW_ID = 'dsh-maestro-guard';
export const GUARD_CHANNEL = '/dsh-maestro-guard';
export const DSH_SURFACE = 'dsh';
/** The rule id of the `tools/pre-execute` contract denial (spec §8). */
export const CONTRACT_MISMATCH_RULE = 'contract-mismatch';
/**
 * The DSH `tools/pre-execute` contract the guard reads: a tool NAME and an
 * arguments field. The guard accepts both spellings of each (`name`/`tool`,
 * `args`/`arguments`), but a payload carrying neither is a DSH upgrade that
 * renames a field — and a renamed `args` silently disables EVERY command rule,
 * because `extractCommandText(undefined)` yields no command to classify.
 * Spec §8: an unknown payload is a denial, never a pass.
 *
 * A `null` argument list counts as ABSENT, not as an empty one: `??` already
 * falls through on null, so treating it as present would let a null `args`
 * reach `extractCommandText` and allow a command the rules never saw.
 */
export function contractMismatch(exec) {
    if (exec === null || typeof exec !== 'object')
        return 'pre-execute payload is not an object';
    const e = exec;
    const name = typeof e.name === 'string' && e.name !== ''
        ? e.name
        : typeof e.tool === 'string' && e.tool !== '' ? e.tool : undefined;
    if (name === undefined)
        return 'pre-execute payload carries no tool name (`name`/`tool`)';
    if ((e.args === undefined || e.args === null) && (e.arguments === undefined || e.arguments === null)) {
        return 'pre-execute payload carries no arguments (`args`/`arguments`)';
    }
    return undefined;
}
/**
 * Outcome vocabulary for the deny message. `unavailable` is the fail-closed
 * case that matters most: no answerer is attached to this session, so the
 * operation cannot be approved and must not silently proceed.
 *
 * `rejected` names BOTH causes on purpose. DSH's approval service resolves a
 * session whose policy is `never` to `rejected` deterministically, before any
 * answerer is dispatched (`packages/interaction/user-approval`), so the guard
 * cannot tell a policy rejection from a human one — and a bare "the user
 * rejected this" would be a lie in a session with no human in the loop. The
 * message therefore carries the fix either way (spec §5.6/§8).
 */
const EXPLAIN = {
    granted: 'granted once',
    rejected: 'not approved — the user rejected it, or this session does not prompt (a `never` approval policy rejects every ask); start a session under a preset that prompts (danger-full-access now asks in this deployment) or switch the preset in the picker',
    cancelled: 'the approval prompt was cancelled',
    unavailable: 'no approval channel is available for this session (start a session under a preset that prompts — danger-full-access now asks in this deployment)',
    error: 'the approval request failed (see the guard journal)',
};
/**
 * The guard pipeline: classify the call into a rule id, resolve the rule's tier,
 * journal the decision, then act — `next()` for allow/journal, a deny decision
 * for deny, and for ask a NATIVE approval request to DSH's `approval` service.
 *
 * Every branch journals before it returns, and the journal is optional in the
 * failure direction only: a journal write that fails is logged and changes no
 * decision (see `Journal.append`).
 */
export function createGuardHandler(deps) {
    const now = deps.now ?? Date.now;
    const surface = deps.surface ?? DSH_SURFACE;
    const disabled = deps.disabled ?? (() => guardDisabled());
    return async (exec, next) => {
        if (disabled())
            return next();
        // The runtime contract first: a payload the guard cannot read must be denied
        // and journaled, never allowed — a renamed field would otherwise silence
        // every command rule (spec §8).
        const mismatch = contractMismatch(exec);
        if (mismatch !== undefined) {
            const label = typeof exec?.name === 'string'
                ? exec.name
                : 'unknown';
            await deps.journal.append({
                surface, tool: label, rule: CONTRACT_MISMATCH_RULE, tier: 'deny',
                target: 'tools/pre-execute', outcome: 'denied', note: mismatch,
            });
            return { kind: 'deny', reason: `${CONTRACT_MISMATCH_RULE} :: ${mismatch}` };
        }
        const tool = exec.name ?? exec.tool ?? '';
        const args = exec.args ?? exec.arguments;
        const cwd = exec.agent?.session?.header?.cwd;
        const session = exec.agent?.session?.id;
        const cfg = await deps.readConfig(cwd).catch(() => DEFAULT_CONFIG);
        const settings = {
            protectedBranches: cfg.protectedBranches,
            protectedPaths: cfg.protectedPaths,
            guardPaths: cfg.guardPaths,
            // Part of the per-call read (unlike the boot-time journal block), so a
            // `workingDirContainment` change takes effect on the next tool call.
            workingDirContainment: cfg.workingDirContainment,
        };
        const verdict = classify({ tool, args, cwd, settings, branchOf: deps.branchOf });
        const { tier } = decide(verdict, cfg.rules);
        if (tier === 'allow') {
            // In-memory only: the count is what the periodic flush below persists, so
            // an ordinary command stays off the journal's I/O path (see `startFlush`).
            deps.journal.count(verdict.ruleId, tier);
            return next();
        }
        if (tier === 'journal') {
            await deps.journal.append({ surface, session, tool, rule: verdict.ruleId, tier, target: verdict.target, repo: verdict.repo, branch: verdict.branch, cwd, outcome: 'passed' });
            return next();
        }
        const reason = renderReason(verdict, redact);
        if (tier === 'deny') {
            await deps.journal.append({ surface, session, tool, rule: verdict.ruleId, tier, target: verdict.target, cwd, outcome: 'denied' });
            return { kind: 'deny', reason };
        }
        const t0 = now();
        const raw = await deps.requestApproval({
            agent: exec.agent, toolName: tool, callId: exec.callId, reason, signal: exec.signal,
        });
        const { outcome, note } = typeof raw === 'string' ? { outcome: raw, note: undefined } : raw;
        await deps.journal.append({
            surface, session, tool, rule: verdict.ruleId, tier, target: verdict.target, repo: verdict.repo,
            branch: verdict.branch, cwd, outcome, askMs: now() - t0,
            // The deny text tells the human to see the journal, so the thrown reason
            // has to be IN it; `Journal.append` redacts every string field.
            ...(note === undefined ? {} : { note }),
        });
        // A granted ask returns `next()` rather than a bare allow so the remaining
        // pre-execute listeners still run (a bare allow would short-circuit them).
        return outcome === 'granted' ? next() : { kind: 'deny', reason: `${reason} — ${EXPLAIN[outcome]}` };
    };
}
/**
 * Branch of the repo a command targets. The caller resolves the repo directory
 * itself (`git -C` / `cd` handling lives in `rules.ts`); an EMPTY directory is
 * the "no resolvable repo" sentinel and must never be turned into
 * `git -C ""`, which would silently resolve to the session cwd and re-create
 * the false positives the repo resolution exists to remove.
 */
export function branchOf(dir) {
    if (!dir)
        return undefined;
    try {
        return execSync('git branch --show-current', { cwd: dir, timeout: 800, encoding: 'utf-8' }).trim() || undefined;
    }
    catch {
        return undefined;
    }
}
export default {
    inject: ['tools'],
    async apply(ctx) {
        // The journal block is boot-time: it decides whether the journal writes at
        // all and which retention defaults `rotate()` uses, so it is read once
        // here — unlike the per-call rule config, a settings change needs a host
        // restart.
        const bootConfig = (await loadGuardConfig({ surface: DSH_SURFACE }).catch(() => ({ config: DEFAULT_CONFIG }))).config;
        const journal = new Journal({ journal: bootConfig.journal, rotate: true, counters: true });
        const requestApproval = async (req) => {
            const approval = ctx.get('approval');
            if (!approval || req.agent === undefined)
                return { outcome: 'unavailable' };
            try {
                const outcome = await approval.request({
                    agent: req.agent, toolName: req.toolName, callId: req.callId, reason: req.reason, signal: req.signal,
                });
                return { outcome: outcome === 'allowed-once' ? 'granted' : outcome };
            }
            catch (e) {
                // The thrown reason is what the human needs (an idle ask rejects with
                // "outside an open turn"), so it travels with the outcome instead of
                // being dropped on the floor with only a stderr note.
                const message = e?.message ?? String(e);
                console.error('[dsh-maestro-guard] approval request failed:', message);
                return { outcome: 'error', note: message };
            }
        };
        const readConfig = async (cwd) => (await loadGuardConfig({ cwd: cwd ?? process.cwd(), surface: DSH_SURFACE })).config;
        const handler = createGuardHandler({ journal, readConfig, branchOf, requestApproval, surface: DSH_SURFACE });
        ctx.effect(() => ctx.on('tools/pre-execute', handler));
        // DSH-only self-kill guard: deny shell commands that would kill or restart
        // the dsh web process this session runs inside; the model uses
        // dsh_web_restart instead. It shares the guard parser and its kill switch.
        const selfKill = makePreExecuteGuard();
        ctx.effect(() => ctx.on('tools/pre-execute', (async (exec, next) => guardDisabled() ? next() : selfKill(exec, next))));
        // Allow counters are in-memory; one aggregate line per interval keeps them
        // off the decision path. The effect disposes the timer on unload, and a
        // journal disabled by config starts no timer at all (`startFlush` is a no-op).
        ctx.effect(() => { const stop = journal.startFlush(60_000); return () => stop(); }, 'guard-journal-counter-flush');
        // The boot roll advances the archive day when the host was down across
        // midnight; the daily roll keeps a long-running host on the same schedule.
        // Both are reversible, and a disabled journal schedules nothing.
        ctx.effect(() => {
            void journal.rotateIfStale();
            const stop = journal.startDailyRotation();
            return () => stop();
        }, 'guard-journal-rotation');
        applyFullScan(ctx, {});
        // Read-only introspection of the journal the handler above writes: the
        // recent decisions plus the aggregate counters. Registered after the flush
        // wiring, each registration its own reversible effect (see the module).
        applyStatusTools(ctx, { journal, config: async () => (await loadGuardConfig({ surface: DSH_SURFACE })).config });
    },
};
