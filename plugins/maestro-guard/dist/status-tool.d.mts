import type { Context } from '@deepseek-ai/cordis';
import { type Journal, type JournalEntry } from './journal.mjs';
import type { GuardConfigV2 } from './config.mjs';
import type { Tier } from './tiers.mjs';
/** How many recent decisions `maestro_guard_status` returns. */
export declare const RECENT_LIMIT = 20;
/**
 * How many journal entries `maestro_guard_stats` folds. `Journal.read` walks
 * the archives newest → oldest, so this really is the last N decisions rather
 * than whatever the newest archive happens to hold.
 */
export declare const STATS_LIMIT = 1000;
export interface StatusResult {
    ok: true;
    recent: JournalEntry[];
    rules: Record<string, Tier>;
    journalPath: string;
    enabled: boolean;
}
export interface StatsResult {
    ok: true;
    byRule: Record<string, number>;
    byTier: Record<string, number>;
    byOutcome: Record<string, number>;
    askMs: {
        p50: number;
        p90: number;
        max: number;
    };
    /** Timestamp of the oldest folded entry — the start of the counted window. */
    since?: string;
}
export interface StatusDeps {
    journal: Journal;
    config: () => Promise<GuardConfigV2>;
}
/**
 * The two READ-ONLY journal tools. Every result is a fresh plain object built
 * from leaf fields (never a live `Journal`), every failure is swallowed into an
 * empty-but-`ok` answer, and neither tool can write, approve or re-decide
 * anything: an operator can inspect the guard without being able to change it.
 */
export declare function createStatusTools(deps: StatusDeps): {
    status(): Promise<StatusResult>;
    stats(): Promise<StatsResult>;
};
/**
 * Register the read-only journal tools on the host tool registry. Each
 * registration is its own reversible effect, matching `full-scan-tool.ts`;
 * neither tool declares parameters, and both carry the `output: { schema,
 * render }` pair the registry requires (a definition without it fails to
 * register).
 */
export declare function applyStatusTools(ctx: Context, deps: StatusDeps): void;
