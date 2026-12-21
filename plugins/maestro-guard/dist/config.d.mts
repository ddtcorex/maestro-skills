import { type Tier } from './tiers.mjs';
export interface GuardBlacklistConfig {
    patterns: string[];
    placeholders: Record<string, string>;
}
/**
 * Schema v2 of the shared guard policy. Every decision the pipeline makes is a
 * lookup on this object: `classify` produces a rule id, `decide` maps it
 * through `rules`, and the lists feed the classifier's path/branch checks.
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
    blacklist?: GuardBlacklistConfig;
}
/**
 * Built-in defaults. Protection is ON for everything that can be on: a missing,
 * unreadable or half-written config must never turn a gate off, so every
 * fallback path lands here rather than on an empty object.
 */
export declare const DEFAULT_CONFIG: GuardConfigV2;
export type ConfigSource = 'default' | 'user' | 'project' | 'surface';
export interface GuardResolution {
    config: GuardConfigV2;
    sources: Record<string, ConfigSource>;
    problems: string[];
}
export interface ResolveGuardConfigInput {
    base?: Partial<GuardConfigV2>;
    surface?: string;
    user?: unknown;
    project?: unknown;
}
/**
 * Merge the built-in defaults, an optional surface base, the user file and the
 * project file per field. A project layer can only tighten: rule tiers raise
 * the user's effective tier, lists union, switches turn on. Invalid keys are
 * dropped per key with a message; no layer can remove a default entry.
 */
export declare function resolveGuardConfig(input?: ResolveGuardConfigInput): GuardResolution;
/** Kill switch for tests and e2e control runs: `MAESTRO_GUARD_DISABLED=1`. */
export declare function guardDisabled(env?: NodeJS.ProcessEnv): boolean;
/** User policy path: `MAESTRO_GUARD_USER_CONFIG`, else `$XDG_CONFIG_HOME/maestro/guard.json`. */
export declare function userConfigPath(env?: NodeJS.ProcessEnv): string;
/** Project policy path at the git root of `cwd`, or undefined outside a repository. */
export declare function projectConfigPath(cwd: string): string | undefined;
/** True when the project policy file is tracked by git (an untracked one is ignored). */
export declare function projectConfigTracked(cwd: string): boolean;
export interface LoadGuardConfigOptions {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    surface?: string;
}
/**
 * Read both policy files and resolve the effective config. A missing or
 * unparseable file is reported in `problems` and leaves the layers below it in
 * force; an untracked project file is ignored.
 */
export declare function loadGuardConfig(options?: LoadGuardConfigOptions): Promise<GuardResolution>;
