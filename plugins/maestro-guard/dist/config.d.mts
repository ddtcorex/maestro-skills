import type { Tier } from './tiers.mjs';
/**
 * Schema v2 of `domains.guard`. Every decision the pipeline makes is a lookup
 * on this object: `classify` produces a rule id, `decide` maps it through
 * `rules`, and the settings lists feed the classifier's path/branch checks.
 *
 * {@link mergeGuardConfig} reads a persisted v2 document.
 */
export interface GuardConfigV2 {
    rules: Record<string, Tier>;
    protectedBranches: string[];
    protectedPaths: string[];
    guardPaths: string[];
    journal: {
        enabled: boolean;
        retainDays: number;
        retainFiles: number;
        allowCounters: boolean;
    };
    workingDirContainment: {
        enabled: boolean;
        spillReads: boolean;
    };
}
/**
 * Built-in defaults. Protection is ON for everything that can be on: a missing,
 * unreadable or half-written config must never turn a gate off, so every
 * fallback path lands here rather than on an empty object.
 */
export declare const DEFAULT_CONFIG: GuardConfigV2;
/**
 * Merge the persisted `domains.guard` object onto the defaults. Only keys that
 * are actually present are overlaid, and `rules` merges per rule id, so a
 * partial config can neither drop the default tiers nor unset the protected
 * path lists.
 */
export declare function mergeGuardConfig(raw: unknown): GuardConfigV2;
