import { type Tier } from './tiers.mjs';
export type AskOutcome = 'granted' | 'rejected' | 'cancelled' | 'unavailable' | 'error';
export interface JournalEntry {
    ts: string;
    session?: string;
    /** The agent surface that made the decision (`dsh`, `claude`, `claude-go`, `opencode`). */
    surface?: string;
    tool: string;
    rule: string;
    tier: Tier;
    target: string;
    repo?: string;
    branch?: string;
    cwd?: string;
    outcome?: AskOutcome | 'passed' | 'denied';
    askMs?: number;
    redacted: true;
    note?: string;
}
/** Retention knobs. Count and age are BOTH windows; the larger one wins. */
export interface RotateOptions {
    /** Keep at least the newest N archive files (default 14). */
    retainFiles?: number;
    /** Keep at least archives newer than N days (default 30). */
    retainDays?: number;
}
/**
 * The journal block of the shared guard policy: the writes gate, the allow
 * counters and the retention windows. Validation already fell back any bad
 * value to its built-in default.
 */
export interface JournalConfig {
    /** `false` → `append()` writes nothing and `startFlush()` never starts. */
    enabled?: boolean;
    /** `false` → `count()` is a no-op, so allow decisions never reach disk. */
    allowCounters?: boolean;
    /** Default `retainFiles` for `rotate()`. */
    retainFiles?: number;
    /** Default `retainDays` for `rotate()`. */
    retainDays?: number;
}
export interface JournalOptions {
    /** Directory holding `journal.jsonl` and its lock; defaults to `journalDir()`. */
    dir?: string;
    now?: () => number;
    journal?: JournalConfig;
    /**
     * Whether this process may rotate. Default false: short-lived hook processes
     * (Claude Code, claude-go) append synchronously and never rotate.
     */
    rotate?: boolean;
    /**
     * Whether this process keeps and flushes in-memory allow counters. Default
     * false: short-lived hook processes write no counter lines.
     */
    counters?: boolean;
}
/** The rule id of the periodic aggregate line (see `flushCounters`). */
export declare const COUNTERS_RULE = "counters";
/** Shared guard state directory: `MAESTRO_GUARD_STATE_DIR`, else `$XDG_STATE_HOME/maestro/guard`. */
export declare function journalDir(env?: NodeJS.ProcessEnv): string;
/** The shared decision journal every surface appends to. */
export declare function journalPath(env?: NodeJS.ProcessEnv): string;
/** The lock file serializing appends against rotation across processes. */
export declare function journalLockPath(env?: NodeJS.ProcessEnv): string;
/**
 * The boot-rotate decision: roll the live journal when its last write landed on
 * an earlier UTC day than the current clock. The live file carries no date in
 * its name (`journal.jsonl`), so the day is read from its mtime — one `stat`,
 * no file read. `undefined` (no live file) is never a rotation: a boot with
 * nothing recorded must not create an empty archive, and a missing file must
 * never fail boot. UTC, because that is the day `freeArchivePath` names archives
 * by.
 */
export declare function shouldRotateAtBoot(liveMtimeMs: number | undefined, now: number): boolean;
export declare class Journal {
    /**
     * Decisions per `${rule}|${tier}` since the last flush. `allow` is the tier
     * that lives only here: it is counted in memory and reaches disk as one
     * aggregate line, so an ordinary command costs no journal I/O.
     */
    private counters;
    private readonly dir;
    private readonly livePath;
    private readonly lockPath;
    private readonly now;
    private readonly opts;
    /** Boot-time gates derived from {@link JournalOptions}. */
    private readonly writesEnabled;
    private readonly countersEnabled;
    private readonly rotationEnabled;
    constructor(options?: JournalOptions);
    /** The journal file this instance reads and appends. */
    get path(): string;
    /**
     * The boot-time write gate. Exposed because the status tool must report what
     * this instance actually does — not a second reading of the config block,
     * which could disagree with the journal a long-running host already built.
     */
    get enabled(): boolean;
    append(entry: Omit<JournalEntry, 'ts' | 'redacted'>): Promise<void>;
    /**
     * Count one decision. Synchronous and I/O-free on purpose: this runs inside
     * the decision path, so it must never cost more than two Map operations. The
     * `rule` is part of the key (a later reader can break the aggregate down by
     * rule) even though the flushed note reports tier totals.
     */
    count(rule: string, tier: Tier): void;
    /**
     * Persist the pending counters as ONE ordinary journal entry and clear them.
     * The counters are drained before the write is awaited, so a decision counted
     * during the write lands in the next flush rather than being lost or doubled.
     * An empty map writes nothing — flushes are periodic, quiet ones are free.
     */
    flushCounters(): Promise<void>;
    /**
     * The recent journal, NEWEST FIRST. The live file is the newest source, so it
     * is read first, then the archives newest → oldest; `limit` keeps the most
     * recent entries only and stops the walk as soon as it is satisfied. The walk
     * must cross archives: reading the newest one alone would answer a
     * `read(1000)` with a single day of history. A missing directory, a missing
     * file or a torn line is skipped rather than thrown — a reader must not be
     * able to break the guard.
     */
    read(limit?: number): Promise<JournalEntry[]>;
    /**
     * Roll `journal.jsonl` into a dated archive, then enforce retention and
     * return the REMOVED archive paths (the new archive is not a removal).
     * Retention keeps an archive that is inside the file window OR inside the day
     * window — i.e. the newer of the two — so a quiet month never prunes a busy
     * fortnight. Never throws. An instance constructed without `rotate: true`
     * never renames anything.
     *
     * Overlapping calls are serialized (see {@link enqueueRotation}) and the
     * archive a call just created is never a retention candidate: with both
     * windows empty the call would otherwise unlink the entire rolled history it
     * had just renamed into place.
     */
    rotate(opts?: RotateOptions): Promise<string[]>;
    private rotateOnce;
    /**
     * Flush the counters every `intervalMs` and return the disposer that stops
     * it. The flush is periodic by design: the decision path only ever touches
     * the in-memory map. The timer is unref'd so a pending flush never keeps the
     * host process alive. A disabled journal or a `counters: false` instance
     * starts no timer at all.
     */
    startFlush(intervalMs: number): () => void;
    /**
     * The BOOT roll: rotate when the live file's last write predates today, so
     * the archive set — and the retention windows that prune it — advances even
     * on a host that restarts daily. One `stat` is the only I/O; a missing live
     * file, or one already written today, is a silent no-op. A disabled journal
     * or a `rotate: false` instance rolls nothing.
     *
     * The roll is named by the rotation clock (today), like every other rotation;
     * the file's contents are whatever accumulated since the last roll, so the
     * archive day is the day the archive was made, never a claim about its
     * contents.
     */
    rotateIfStale(): Promise<string[]>;
    /**
     * Rotate once per `intervalMs` (default: one day) and return the disposer that
     * stops it. This is what makes `retainFiles`/`retainDays` take effect on a
     * long-running host, not just at boot. The timer is unref'd so a pending roll
     * never keeps the host process alive, and a disabled journal or a
     * `rotate: false` instance starts no timer at all.
     */
    startDailyRotation(intervalMs?: number): () => void;
    /** The first unused `journal-<today>[-<n>].jsonl` under `dir`. */
    private freeArchivePath;
}
