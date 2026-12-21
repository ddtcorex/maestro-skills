/**
 * Secret families redacted from every copy the guard persists (the decision
 * journal). Redaction applies to the stored copy only — the guard never
 * rewrites the arguments a tool actually executes.
 *
 * The journal is the only persistent sink left: `Journal.append` is the single
 * choke point that redacts every string field of every entry, so no call site
 * can persist an unredacted value by forgetting to call `redact` itself.
 *
 * The table is split in two on purpose. `SECRET_PATTERNS` are full-replace
 * patterns: the whole match becomes `[REDACTED]`. `PREFIX_KEEPING_PATTERNS` are
 * patterns whose leading capture groups must stay readable (a variable name, an
 * auth scheme); `keepGroups` says how many leading groups are copied verbatim.
 * Nothing infers that decision from a pattern's source text.
 */
export declare const SECRET_PATTERNS: readonly RegExp[];
/** A secret pattern whose leading capture groups are kept verbatim. */
export interface PrefixKeepingPattern {
    readonly re: RegExp;
    /** Number of leading capture groups preserved; the matched value is redacted. */
    readonly keepGroups: number;
}
export declare const PREFIX_KEEPING_PATTERNS: readonly PrefixKeepingPattern[];
export declare function containsSecret(text: string): boolean;
export declare function redact(text: string): string;
