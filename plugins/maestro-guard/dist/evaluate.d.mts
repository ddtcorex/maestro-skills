import { type GuardConfig } from './config.mjs';
import { type ClassifyContext, type Verdict } from './rules.mjs';
import type { Tier } from './tiers.mjs';
export interface GuardCall {
    tool: string;
    args: unknown;
    cwd?: string;
}
export interface Finding extends Verdict {
    level: Tier;
}
export interface Evaluation {
    /** `allow` when findings is empty. */
    level: Tier;
    /** Every finding with level above allow. */
    findings: Finding[];
    /** The findings at `level`. */
    top: Finding[];
    /** Names every rule in `top`. */
    reason: string;
    config: GuardConfig;
    problems: string[];
}
export interface EvaluateOptions {
    surface?: string;
    env?: NodeJS.ProcessEnv;
    /** Pre-loaded config (adapters that already read it). */
    config?: GuardConfig;
    problems?: string[];
    /** Also read `secrets` and `locked` names relative to the directories the command runs in. */
    namesFromDirs?: boolean;
    branchOfFn?: (dir: string) => string | undefined;
    classifyAllFn?: (ctx: ClassifyContext) => Verdict[];
}
/** Branch of the repository at `dir`; undefined when unreadable or empty. */
export declare function branchOf(dir: string): string | undefined;
/** The one evaluation every adapter calls: classify every rule, resolve each level, strictest wins. */
export declare function evaluateCall(call: GuardCall, opts?: EvaluateOptions): Promise<Evaluation>;
