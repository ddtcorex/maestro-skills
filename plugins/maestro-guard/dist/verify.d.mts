export interface Receipt {
    version: 1;
    tree: string;
    commit: string;
    at: string;
    steps: Array<{
        run: string;
        ms: number;
    }>;
}
/** `<git common dir>/maestro-verify`, shared by every worktree of the repository. */
export declare function receiptDir(repo: string): string;
export declare function readReceipt(repo: string, tree: string, steps: string[]): Receipt | undefined;
/**
 * Run a repository's verification steps and write a receipt keyed by the git
 * tree. Returns 0 pass, 1 a step failed or the tree changed, 2 cannot start.
 */
export declare function runVerify(repo: string, opts: {
    env: NodeJS.ProcessEnv;
    print: (line: string) => void;
    timeoutMs?: number;
}): Promise<number>;
/** Whether HEAD's tree has a pass. */
export declare function verifyStatus(repo: string, env?: NodeJS.ProcessEnv): {
    tree?: string;
    receipt?: Receipt;
    error?: string;
};
