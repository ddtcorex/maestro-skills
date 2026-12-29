import { type Segment } from './parse.mjs';
import { type Verdict } from './rules.mjs';
/**
 * Check every `git push` in the command for a verification receipt on the
 * pushed commit's tree, for the project's steps and the owner's together.
 * Returns at most one verdict for the rule.
 *
 * A push from a directory that cannot be read is judged by `cwd` and every
 * directory the command does name: denied when one of them needs `verify`.
 */
export declare function checkPushes(segs: Segment[], dirs: Array<string | undefined>, branches?: string[], cwd?: string, env?: NodeJS.ProcessEnv): Verdict[];
