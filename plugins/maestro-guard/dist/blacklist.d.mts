export interface AllowEntry {
    file: string;
    pat: string;
}
export interface BlacklistHit {
    repo: string;
    file: string;
    pattern: string;
    line: number;
    snippet: string;
}
export interface Excludes {
    dirs?: string[];
    files?: string[];
}
export interface ScanBlacklistOptions {
    roots: string[];
    patterns: string[];
    allowlist?: AllowEntry[] | Record<string, string[]>;
    excludes?: string[] | Excludes;
    stagedOnly?: boolean;
    /** Where the invoking git repo lives when stagedOnly is true (defaults to cwd). */
    stagedCwd?: string;
    secretPatterns?: Array<RegExp | string>;
    cwd?: string;
}
export interface ScanBlacklistResult {
    hits: BlacklistHit[];
    scanned: number;
}
/** Scan the configured public roots (or staged files) for private words and secret-like tokens. */
export declare function scanBlacklist(opts: ScanBlacklistOptions): ScanBlacklistResult;
/** Clean and parse the first-column backtick groups of a blacklist markdown table. */
export declare function parsePatternsMarkdown(content: string): string[];
/** Candidate slugs from recent commit history of the configured roots. */
export declare function suggestFromHistory(roots: string[], cwd: string, existing: string[]): Array<[string, number]>;
export declare function cleanPatterns(patterns: unknown): string[];
