#!/usr/bin/env node
export interface CliOptions {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    stdin?: string;
}
export interface CliResult {
    code: number;
    stdout: string;
    stderr: string;
}
/** Run one CLI invocation and return its streams and exit code. */
export declare function runCli(args: string[], opts?: CliOptions): Promise<CliResult>;
