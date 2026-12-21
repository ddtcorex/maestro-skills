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
/** Map the previous DSH store document to a user guard config file. */
export declare function migrateStoreDocument(raw: unknown): Record<string, unknown>;
/** Run one CLI invocation and return its streams and exit code. */
export declare function runCli(args: string[], opts?: CliOptions): Promise<CliResult>;
