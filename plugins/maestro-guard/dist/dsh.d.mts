import type { Context } from '@deepseek-ai/cordis';
import { Journal, type AskOutcome } from './journal.mjs';
import { type GuardConfigV2 } from './config.mjs';
import type { GuardToolExecution, GuardPreToolDecision } from './augment.mjs';
/** DSH row id and channel declared by the profile patch. */
export declare const GUARD_ROW_ID = "dsh-maestro-guard";
export declare const GUARD_CHANNEL = "/dsh-maestro-guard";
export declare const DSH_SURFACE = "dsh";
export interface GuardDeps {
    journal: Journal;
    readConfig: (cwd?: string) => Promise<GuardConfigV2>;
    branchOf?: (dir: string) => string | undefined;
    requestApproval: (req: {
        agent?: unknown;
        toolName: string;
        callId?: string;
        reason: string;
        signal?: AbortSignal;
    }) => Promise<AskOutcome | ApprovalResult>;
    now?: () => number;
    surface?: string;
    disabled?: () => boolean;
}
/**
 * What the approval transport observed, plus why when it failed. A transport
 * that only knows the outcome may return the bare {@link AskOutcome} string; one
 * that caught an error returns this shape so the message reaches the journal.
 */
export interface ApprovalResult {
    outcome: AskOutcome;
    /** The thrown message, journaled (and redacted) with the `error` outcome. */
    note?: string;
}
/** The rule id of the `tools/pre-execute` contract denial (spec §8). */
export declare const CONTRACT_MISMATCH_RULE = "contract-mismatch";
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
export declare function contractMismatch(exec: unknown): string | undefined;
/**
 * The guard pipeline: classify the call into a rule id, resolve the rule's tier,
 * journal the decision, then act — `next()` for allow/journal, a deny decision
 * for deny, and for ask a NATIVE approval request to DSH's `approval` service.
 *
 * Every branch journals before it returns, and the journal is optional in the
 * failure direction only: a journal write that fails is logged and changes no
 * decision (see `Journal.append`).
 */
export declare function createGuardHandler(deps: GuardDeps): (exec: GuardToolExecution, next: () => Promise<GuardPreToolDecision>) => Promise<GuardPreToolDecision>;
/**
 * Branch of the repo a command targets. The caller resolves the repo directory
 * itself (`git -C` / `cd` handling lives in `rules.ts`); an EMPTY directory is
 * the "no resolvable repo" sentinel and must never be turned into
 * `git -C ""`, which would silently resolve to the session cwd and re-create
 * the false positives the repo resolution exists to remove.
 */
export declare function branchOf(dir: string): string | undefined;
declare const _default: {
    inject: readonly ['tools'];
    apply(ctx: Context): Promise<void>;
};
export default _default;
