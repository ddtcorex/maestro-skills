import type { Tier } from './tiers.mjs';
/**
 * The closed set of rule ids the classifier can emit (the empty id is the
 * allow verdict, deliberately not listed — there is no allow "rule").
 * Rule ids are the stable contract: config overrides, journal entries and
 * approval reasons all key on them, so they are never renamed casually.
 */
export declare const RULE_IDS: readonly ['push-protected', 'push-force', 'push-unverified', 'merge', 'release', 'publish', 'unprotect-branch', 'read-secret', 'write-outside', 'run-remote', 'deploy', 'destroy-data'];
/** Rule ids renamed in 7.0.0, old name to new name, for config problem messages. */
export declare const RENAMED_RULES: Record<string, string>;
/** Default tier per rule id, before any config override (see `decide`). */
export declare const DEFAULT_TIERS: Record<string, Tier>;
export interface RuleSettings {
    branches: string[];
    secrets: string[];
    locked: string[];
    /** Repository roots the configured paths may be spelled relative to. */
    roots?: string[];
}
export interface Verdict {
    ruleId: string;
    tier: Tier;
    target: string;
    repo?: string;
    branch?: string;
    detail?: Record<string, string>;
    /** Extra one-line explanation rendered after the target. */
    message?: string;
}
export interface ClassifyContext {
    tool: string;
    args: unknown;
    cwd?: string;
    /** Working directory of each parsed segment (`segmentDirs`); read from the command text when absent. */
    dirs?: Array<string | undefined>;
    settings: RuleSettings;
    branchOf?: (dir: string) => string | undefined;
}
export declare const RAW_GIT_PUSH: RegExp;
/**
 * Classify one tool call into a rule id + default tier.
 *
 * Precision rule: only a real ACCESS is gated. A shell command is judged on its
 * parsed segments' argv (a mention-only verb is never an access, and a heredoc
 * body is data); a non-shell tool is judged on the path it targets, never on its
 * content — a document that *discusses* a protected path, or a write that happens
 * to contain secret-looking text, is not an access.
 *
 * `locked` is the deliberate exception on one count: it is the only deny
 * rule and the spec treats deny as unappealable self-protection. It therefore
 * judges the segment that EDITS a guard path, not only the resolved rule shapes
 * — but it is still scoped to an edit (a mutating verb or a write redirection
 * targeting a guard path), never to a bare mention. A read of the journal must
 * fall through, because the guard's own deny text says "see the guard journal".
 */
export declare function classifyAll(ctx: ClassifyContext): Verdict[];
export declare function classify(ctx: ClassifyContext): Verdict;
