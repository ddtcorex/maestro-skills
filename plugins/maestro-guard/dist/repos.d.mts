import { type Segment } from './parse.mjs';
/**
 * Working directory of each segment, following `cd`, `pushd` and `git -C` in order.
 * `undefined` when it cannot be read (a variable, `cd -`, `popd`).
 */
export declare function segmentDirs(segs: Segment[], cwd?: string): Array<string | undefined>;
/** The directory of each segment of `withHidden(segs)`. A hidden command starts where its segment does, before any `git -C`. */
export declare function hiddenDirs(segs: Segment[], cwd?: string): Array<string | undefined>;
/** The git roots a tool call works on, distinct. */
export declare function targetRepos(call: {
    tool: string;
    args: unknown;
    cwd?: string;
}): string[];
