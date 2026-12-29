import { RULE_IDS } from './rules.mjs';
import { type Tier } from './tiers.mjs';
export type RuleId = (typeof RULE_IDS)[number];
/** A project's verification steps, or why the value could not be accepted. */
export type VerifySetting = {
    steps: string[];
} | {
    error: string;
};
export interface GuardConfig {
    branches: string[];
    secrets: string[];
    locked: string[];
    rules: Record<RuleId, Tier>;
    verify?: VerifySetting;
    journalDays: number;
    blacklist: string[];
}
/** Accepts a non-empty array of non-empty, distinct strings; anything else is an error. */
export declare function parseVerify(raw: unknown): VerifySetting;
/**
 * Built-in defaults. Protection is ON for everything that can be on: a missing,
 * unreadable or half-written config must never turn a gate off, so every
 * fallback path lands here rather than on an empty object.
 */
export declare const DEFAULT_CONFIG: GuardConfig;
export type ConfigSource = 'default' | 'user' | 'project' | 'surface';
export interface GuardResolution {
    config: GuardConfig;
    sources: Record<string, ConfigSource>;
    problems: string[];
}
export interface ProjectLayer {
    raw: unknown;
    root?: string;
}
export interface ResolveGuardConfigInput {
    base?: Partial<GuardConfig>;
    surface?: string;
    user?: unknown;
    project?: unknown;
    projectRoot?: string;
    projects?: ProjectLayer[];
}
/**
 * Merge the built-in defaults, an optional surface base, the user file and the
 * project files per field. A project layer can only tighten: rule tiers raise
 * the user's effective tier, lists union. Invalid keys are dropped per key with
 * a message; no layer can remove a default entry.
 */
export declare function resolveGuardConfig(input?: ResolveGuardConfigInput): GuardResolution;
/** Kill switch for tests and e2e control runs: `MAESTRO_GUARD_DISABLED=1`. */
export declare function guardDisabled(env?: NodeJS.ProcessEnv): boolean;
/** User policy path: `MAESTRO_GUARD_USER_CONFIG`, else `$XDG_CONFIG_HOME/maestro/guard.json`. */
export declare function userConfigPath(env?: NodeJS.ProcessEnv): string;
export declare function repoRoot(cwd: string): string | undefined;
/** `git@host:group/app.git`, `ssh://`, `https://` and `host/group/app` all give `host/group/app`. */
export declare function normalizeRemote(url: string): string;
/**
 * The verification steps the owner's file sets for this repository, matched by
 * the URL of any of its remotes. Undefined when it sets none. A file that
 * cannot be read as intended is an error, so a typo never turns the check off.
 */
export declare function ownerVerify(root: string, env?: NodeJS.ProcessEnv): VerifySetting | undefined;
/** Both lists must pass: the first one, then the steps only the second one has. */
export declare function addSteps(first: VerifySetting | undefined, second: VerifySetting | undefined): VerifySetting | undefined;
/** Project policy path at the repository root of `cwd`, or undefined outside a repository. */
export declare function projectConfigPath(cwd: string): string | undefined;
/** True when the project policy file is tracked by git (an untracked one is ignored). */
export declare function projectConfigTracked(cwd: string): boolean;
export interface LoadGuardConfigOptions {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    surface?: string;
    /** Extra project layers (one per repository a command targets). */
    projects?: ProjectLayer[];
}
/** Read one project config file as a layer, reporting untracked and invalid files. */
export declare function readProjectLayer(root: string, problems: string[]): ProjectLayer | undefined;
/**
 * Read both policy files and resolve the effective config. A missing or
 * unparseable file is reported in `problems` and leaves the layers below it in
 * force; an untracked project file is ignored.
 */
export declare function loadGuardConfig(options?: LoadGuardConfigOptions): Promise<GuardResolution>;
