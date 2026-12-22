import { type Segment } from './parse.mjs';
import { type Verdict } from './rules.mjs';
/**
 * Check every `git push` in the command for a verification receipt on the
 * pushed commit's tree. Returns at most one verdict for the rule.
 */
export declare function checkPushes(segs: Segment[], dirs: Array<string | undefined>, branches?: string[]): Verdict[];
