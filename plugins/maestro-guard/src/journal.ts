import { appendFile, chmod, mkdir, open, readFile, readdir, rename, stat, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { TIERS, type Tier } from './tiers.js'
import { redact } from './redact.js'

export type AskOutcome = 'granted' | 'rejected' | 'cancelled' | 'unavailable' | 'error'

export interface JournalEntry {
  ts: string
  session?: string
  /** The agent surface that made the decision (`dsh`, `claude`, `claude-go`, `opencode`). */
  surface?: string
  tool: string
  rule: string
  tier: Tier
  target: string
  repo?: string
  branch?: string
  cwd?: string
  outcome?: AskOutcome | 'passed' | 'denied'
  askMs?: number
  redacted: true
  note?: string
}

/** Retention knobs. Count and age are BOTH windows; the larger one wins. */
export interface RotateOptions {
  /** Keep at least the newest N archive files (default 14). */
  retainFiles?: number
  /** Keep at least archives newer than N days (default 30). */
  retainDays?: number
}

/**
 * The journal block of the shared guard policy: the writes gate, the allow
 * counters and the retention windows. Validation already fell back any bad
 * value to its built-in default.
 */
export interface JournalConfig {
  /** `false` → `append()` writes nothing and `startFlush()` never starts. */
  enabled?: boolean
  /** `false` → `count()` is a no-op, so allow decisions never reach disk. */
  allowCounters?: boolean
  /** Default `retainFiles` for `rotate()`. */
  retainFiles?: number
  /** Default `retainDays` for `rotate()`. */
  retainDays?: number
}

export interface JournalOptions {
  /** Directory holding `journal.jsonl` and its lock; defaults to `journalDir()`. */
  dir?: string
  now?: () => number
  journal?: JournalConfig
  /**
   * Whether this process may rotate. Default false: short-lived hook processes
   * (Claude Code, claude-go) append synchronously and never rotate.
   */
  rotate?: boolean
  /**
   * Whether this process keeps and flushes in-memory allow counters. Default
   * false: short-lived hook processes write no counter lines.
   */
  counters?: boolean
}

/** The rule id of the periodic aggregate line (see `flushCounters`). */
export const COUNTERS_RULE = 'counters'

const DEFAULT_RETAIN_FILES = 14
const DEFAULT_RETAIN_DAYS = 30
const DEFAULT_READ_LIMIT = 200
const DAY_MS = 86_400_000
const LOCK_TIMEOUT_MS = 5000
const LOCK_STALE_MS = 10_000

/** `journal-2026-09-14.jsonl`, plus `-<n>` for a second roll on the same day. */
const ARCHIVE_RE = /^journal-(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.jsonl$/

interface ArchiveRef {
  name: string
  /** The date carried by the file name (`YYYY-MM-DD`). */
  date: string
  /** 0 for the plain dated name; the collision counter otherwise. */
  seq: number
}

function parseArchive(name: string): ArchiveRef | undefined {
  const m = ARCHIVE_RE.exec(name)
  if (!m) return undefined
  return { name, date: m[1], seq: m[2] === undefined ? 0 : Number(m[2]) }
}

/** Oldest → newest, so the retention window can count from the end. */
function byAge(a: ArchiveRef, b: ArchiveRef): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  return a.seq - b.seq
}

function expandHome(p: string): string {
  if (p === '~') return homedir()
  if (p.startsWith('~/')) return join(homedir(), p.slice(2))
  return p
}

/** Shared guard state directory: `MAESTRO_GUARD_STATE_DIR`, else `$XDG_STATE_HOME/maestro/guard`. */
export function journalDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.MAESTRO_GUARD_STATE_DIR
  if (override) return expandHome(override)
  const base = env.XDG_STATE_HOME || join(homedir(), '.local', 'state')
  return join(expandHome(base), 'maestro', 'guard')
}

/** The shared decision journal every surface appends to. */
export function journalPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(journalDir(env), 'journal.jsonl')
}

/** The lock file serializing appends against rotation across processes. */
export function journalLockPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(journalDir(env), 'journal.lock')
}

/**
 * Acquire the journal lock file beside the journal. `wx` is atomic across
 * processes; a stale lock left by a crashed process is reclaimed after
 * {@link LOCK_STALE_MS}. Returns the release function.
 */
async function acquireLock(lockPath: string): Promise<() => Promise<void>> {
  await mkdir(dirname(lockPath), { recursive: true, mode: 0o700 })
  const deadline = Date.now() + LOCK_TIMEOUT_MS
  let attempt = 0
  for (;;) {
    try {
      const handle = await open(lockPath, 'wx', 0o600)
      await handle.close()
      return async () => {
        try {
          await unlink(lockPath)
        } catch {
          // Already released or removed as stale; nothing else to clean up.
        }
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== 'EEXIST') throw e
      try {
        const st = await stat(lockPath)
        if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
          await unlink(lockPath)
          continue
        }
      } catch {
        // The holder released it between our open and stat: retry at once.
      }
      if (Date.now() >= deadline) throw new Error('guard journal lock timeout')
      await new Promise((r) => setTimeout(r, 5 + Math.min(attempt++, 15)))
    }
  }
}

/**
 * The boot-rotate decision: roll the live journal when its last write landed on
 * an earlier UTC day than the current clock. The live file carries no date in
 * its name (`journal.jsonl`), so the day is read from its mtime — one `stat`,
 * no file read. `undefined` (no live file) is never a rotation: a boot with
 * nothing recorded must not create an empty archive, and a missing file must
 * never fail boot. UTC, because that is the day `freeArchivePath` names archives
 * by.
 */
export function shouldRotateAtBoot(liveMtimeMs: number | undefined, now: number): boolean {
  if (liveMtimeMs === undefined || !Number.isFinite(liveMtimeMs)) return false
  return dayOf(liveMtimeMs) !== dayOf(now)
}

/** The `YYYY-MM-DD` UTC day a timestamp falls in — the archive naming unit. */
function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * Rotations are serialized through one in-flight promise chain (the idiom the
 * deleted `pending.ts` used for its store writes). `freeArchivePath` is a
 * stat-then-rename, so two overlapping calls would both pick the same free
 * candidate and POSIX `rename` would replace the destination — destroying the
 * first call's archive. Nothing calls `rotate()` concurrently today, but the
 * status tools add a second caller, and a name collision must never cost a day
 * of history.
 */
let _rotationQueue: Promise<unknown> = Promise.resolve()
function enqueueRotation<T>(fn: () => Promise<T>): Promise<T> {
  const p = _rotationQueue.then(fn, fn) as Promise<T>
  _rotationQueue = p.catch(() => {})
  return p
}

export class Journal {
  /**
   * Decisions per `${rule}|${tier}` since the last flush. `allow` is the tier
   * that lives only here: it is counted in memory and reaches disk as one
   * aggregate line, so an ordinary command costs no journal I/O.
   */
  private counters = new Map<string, number>()

  private readonly dir: string
  private readonly livePath: string
  private readonly lockPath: string
  private readonly now: () => number
  private readonly opts: JournalConfig

  /** Boot-time gates derived from {@link JournalOptions}. */
  private readonly writesEnabled: boolean
  private readonly countersEnabled: boolean
  private readonly rotationEnabled: boolean

  constructor(options: JournalOptions = {}) {
    this.dir = options.dir ?? journalDir()
    this.livePath = join(this.dir, 'journal.jsonl')
    this.lockPath = join(this.dir, 'journal.lock')
    this.now = options.now ?? Date.now
    this.opts = options.journal ?? {}
    this.writesEnabled = this.opts.enabled !== false
    this.countersEnabled = options.counters === true && this.opts.allowCounters !== false
    this.rotationEnabled = options.rotate === true
  }

  /** The journal file this instance reads and appends. */
  get path(): string {
    return this.livePath
  }

  /**
   * The boot-time write gate. Exposed because the status tool must report what
   * this instance actually does — not a second reading of the config block,
   * which could disagree with the journal a long-running host already built.
   */
  get enabled(): boolean {
    return this.writesEnabled
  }

  async append(entry: Omit<JournalEntry, 'ts' | 'redacted'>): Promise<void> {
    if (!this.writesEnabled) return
    try {
      // Serialization is inside the try too: an unserializable field (BigInt, a
      // circular reference) or a throwing clock must not break the never-throw
      // guarantee any more than a filesystem failure may.
      const line = JSON.stringify({ ...redactEntry(entry), ts: new Date(this.now()).toISOString(), redacted: true })
      const release = await acquireLock(this.lockPath)
      try {
        await appendFile(this.livePath, line + '\n', { encoding: 'utf8', mode: 0o600 })
        try {
          await chmod(this.livePath, 0o600)
        } catch (e) {
          // Boot-time rotation may rename the live file away after the append
          // above (the entry is already preserved); a file that vanished is the
          // rotation winning the race, not a failure. Anything else rethrows to
          // the failure handler below.
          if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e
        }
      } finally {
        await release()
      }
    } catch (e) {
      // A journal failure must never change a decision.
      console.error('[dsh-maestro-guard] journal write failed:', (e as Error)?.message)
    }
  }

  /**
   * Count one decision. Synchronous and I/O-free on purpose: this runs inside
   * the decision path, so it must never cost more than two Map operations. The
   * `rule` is part of the key (a later reader can break the aggregate down by
   * rule) even though the flushed note reports tier totals.
   */
  count(rule: string, tier: Tier): void {
    if (!this.countersEnabled) return
    const key = `${rule}|${tier}`
    this.counters.set(key, (this.counters.get(key) ?? 0) + 1)
  }

  /**
   * Persist the pending counters as ONE ordinary journal entry and clear them.
   * The counters are drained before the write is awaited, so a decision counted
   * during the write lands in the next flush rather than being lost or doubled.
   * An empty map writes nothing — flushes are periodic, quiet ones are free.
   */
  async flushCounters(): Promise<void> {
    if (this.counters.size === 0) return
    const drained = this.counters
    this.counters = new Map()
    await this.append({
      tool: 'guard',
      rule: COUNTERS_RULE,
      tier: 'allow',
      target: COUNTERS_RULE,
      note: renderCounters(drained),
    })
  }

  /**
   * The recent journal, NEWEST FIRST. The live file is the newest source, so it
   * is read first, then the archives newest → oldest; `limit` keeps the most
   * recent entries only and stops the walk as soon as it is satisfied. The walk
   * must cross archives: reading the newest one alone would answer a
   * `read(1000)` with a single day of history. A missing directory, a missing
   * file or a torn line is skipped rather than thrown — a reader must not be
   * able to break the guard.
   */
  async read(limit: number = DEFAULT_READ_LIMIT): Promise<JournalEntry[]> {
    if (!Number.isFinite(limit) || limit <= 0) return []
    // Newest source first. The live file is newest; the archives follow, newest
    // to oldest, so stopping at `limit` has still seen the newest entries.
    const sources: string[] = [this.livePath]
    try {
      const archives = (await readdir(this.dir)).map(parseArchive).filter((a): a is ArchiveRef => a !== undefined).sort(byAge)
      for (let i = archives.length - 1; i >= 0; i--) sources.push(join(this.dir, archives[i].name))
    } catch {
      // No journal directory yet: the live read below still applies.
    }
    const entries: JournalEntry[] = []
    for (const p of sources) {
      if (entries.length >= limit) break
      let text: string
      try {
        text = await readFile(p, 'utf8')
      } catch {
        continue
      }
      const lines = text.split('\n')
      // Newest line of this source first: a torn trailing line is skipped
      // before the complete lines of the same file are kept.
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]
        if (!line.trim()) continue
        try {
          entries.push(JSON.parse(line) as JournalEntry)
        } catch {
          // A half-written line is not an error for a reader.
        }
        if (entries.length >= limit) break
      }
    }
    return entries
  }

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
  async rotate(opts: RotateOptions = {}): Promise<string[]> {
    if (!this.rotationEnabled) return []
    return enqueueRotation(() => this.rotateOnce(opts))
  }

  private async rotateOnce(opts: RotateOptions): Promise<string[]> {
    const removed: string[] = []
    try {
      await mkdir(this.dir, { recursive: true, mode: 0o700 })
      const release = await acquireLock(this.lockPath)
      try {
        let liveSize: number | undefined
        try {
          liveSize = (await stat(this.livePath)).size
        } catch {
          // Nothing to roll.
        }
        // An empty live file carries no decision; rolling it would only grow the
        // archive set that the retention window then has to pay for.
        let rolled: string | undefined
        if (liveSize !== undefined && liveSize > 0) {
          const target = await this.freeArchivePath()
          await rename(this.livePath, target)
          rolled = target
          // The rename already happened, so a failed chmod must not escape to the
          // outer catch: that would abandon retention and report no removals for
          // a rotation that in fact succeeded. Log it and carry on.
          try {
            await chmod(target, 0o600)
          } catch (e) {
            console.error('[dsh-maestro-guard] journal archive chmod failed:', (e as Error)?.message)
          }
        }
        const retainFiles = opts.retainFiles ?? this.opts.retainFiles ?? DEFAULT_RETAIN_FILES
        const retainDays = opts.retainDays ?? this.opts.retainDays ?? DEFAULT_RETAIN_DAYS
        const dayCutoff = this.now() - retainDays * DAY_MS
        const archives = (await readdir(this.dir)).map(parseArchive).filter((a): a is ArchiveRef => a !== undefined).sort(byAge)
        for (let i = 0; i < archives.length; i++) {
          const archive = archives[i]
          const inFileWindow = i >= archives.length - retainFiles
          const inDayWindow = Date.parse(`${archive.date}T00:00:00.000Z`) >= dayCutoff
          if (inFileWindow || inDayWindow) continue
          const p = join(this.dir, archive.name)
          // The archive THIS call created holds the whole rolled history.
          if (p === rolled) continue
          try {
            await unlink(p)
            removed.push(p)
          } catch {
            // Already gone (or unreadable): retention is best-effort.
          }
        }
      } finally {
        await release()
      }
    } catch (e) {
      console.error('[dsh-maestro-guard] journal rotate failed:', (e as Error)?.message)
    }
    return removed
  }

  /**
   * Flush the counters every `intervalMs` and return the disposer that stops
   * it. The flush is periodic by design: the decision path only ever touches
   * the in-memory map. The timer is unref'd so a pending flush never keeps the
   * host process alive. A disabled journal or a `counters: false` instance
   * starts no timer at all.
   */
  startFlush(intervalMs: number): () => void {
    if (!this.writesEnabled || !this.countersEnabled) return () => {}
    const timer = setInterval(() => {
      void this.flushCounters()
    }, intervalMs)
    ;(timer as { unref?: () => void }).unref?.()
    let stopped = false
    return () => {
      if (stopped) return
      stopped = true
      clearInterval(timer)
    }
  }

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
  async rotateIfStale(): Promise<string[]> {
    if (!this.writesEnabled || !this.rotationEnabled) return []
    let mtimeMs: number | undefined
    try {
      mtimeMs = (await stat(this.livePath)).mtimeMs
    } catch {
      // No live file: nothing to roll, and boot must not fail on it.
      return []
    }
    if (!shouldRotateAtBoot(mtimeMs, this.now())) return []
    return this.rotate()
  }

  /**
   * Rotate once per `intervalMs` (default: one day) and return the disposer that
   * stops it. This is what makes `retainFiles`/`retainDays` take effect on a
   * long-running host, not just at boot. The timer is unref'd so a pending roll
   * never keeps the host process alive, and a disabled journal or a
   * `rotate: false` instance starts no timer at all.
   */
  startDailyRotation(intervalMs: number = DAY_MS): () => void {
    if (!this.writesEnabled || !this.rotationEnabled) return () => {}
    const timer = setInterval(() => {
      void this.rotate()
    }, intervalMs)
    ;(timer as { unref?: () => void }).unref?.()
    let stopped = false
    return () => {
      if (stopped) return
      stopped = true
      clearInterval(timer)
    }
  }

  /** The first unused `journal-<today>[-<n>].jsonl` under `dir`. */
  private async freeArchivePath(): Promise<string> {
    const date = dayOf(this.now())
    for (let seq = 0; seq < 1000; seq++) {
      const name = seq === 0 ? `journal-${date}.jsonl` : `journal-${date}-${seq}.jsonl`
      const candidate = join(this.dir, name)
      try {
        await stat(candidate)
      } catch {
        return candidate
      }
    }
    // 1000 collisions in one day is unreachable, but the fallback must still be
    // a name this module can READ and PRUNE: interpolating the raw clock put a
    // fractional millisecond into the name (`journal-<date>-<n>.<n>.jsonl`),
    // which ARCHIVE_RE does not match, so such an archive would be invisible to
    // `read()` and to retention forever. Truncate to a positive integer so the
    // name always lands in the `-<n>` slot.
    const seq = Math.max(1, Math.floor(this.now()))
    return join(this.dir, `journal-${date}-${seq}.jsonl`)
  }
}

/**
 * `allow=2,ask=1` — tier totals in tier order, present tiers only. The rule is
 * deliberately absent: the note is the tier roll-up, and a rule named after a
 * secret would otherwise ride an aggregate line.
 */
function renderCounters(counters: Map<string, number>): string {
  const perTier = new Map<Tier, number>()
  for (const [key, n] of counters) {
    const tier = key.slice(key.lastIndexOf('|') + 1) as Tier
    perTier.set(tier, (perTier.get(tier) ?? 0) + n)
  }
  return TIERS.filter((tier) => (perTier.get(tier) ?? 0) > 0)
    .map((tier) => `${tier}=${perTier.get(tier)}`)
    .join(',')
}

/**
 * The single redaction choke point for the stored record. The `redacted: true`
 * stamp is not a decoration: it is true only because every string this entry
 * carries passes through the widened redactor here. Call sites stay free to pass
 * raw verdict fields — a future caller that forgets cannot leak, and a
 * non-string value (the throwaway object the never-throw test passes as `note`)
 * is left untouched so serialization still fails exactly as before.
 */
function redactEntry(entry: Omit<JournalEntry, 'ts' | 'redacted'>): Omit<JournalEntry, 'ts' | 'redacted'> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(entry)) {
    out[key] = typeof value === 'string' ? redact(value) : value
  }
  return out as Omit<JournalEntry, 'ts' | 'redacted'>
}
