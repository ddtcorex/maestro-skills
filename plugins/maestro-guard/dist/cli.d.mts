#!/usr/bin/env node
export interface CliOptions {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    stdin?: string;
    /** Receives verify's lines as they happen instead of at the end. */
    print?: (line: string) => void;
}
export interface CliResult {
    code: number;
    stdout: string;
    stderr: string;
}
/** Run one CLI invocation and return its streams and exit code. */
export declare function runCli(args: string[], opts?: CliOptions): Promise<CliResult>;
/** Run the command line in this process. */
export declare function main(): Promise<void>;
