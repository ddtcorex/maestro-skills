import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, utimes, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Journal, shouldRotateAtBoot } from '../../plugins/maestro-guard/src/journal.js'

/** A fixed clock: the archives below are all dated in August 2026. */
const NOW = Date.parse('2026-09-14T00:00:00Z')
/** The same day, but NOT at midnight: a `retainDays: 0` window then really is empty. */
const NOON = Date.parse('2026-09-14T12:00:00Z')
const ORIGINAL_DSH_HOME = process.env.DSH_HOME
const live = (dir: string) => join(dir, 'journal.jsonl')

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'jr-'))
}

async function lines(dir: string): Promise<string[]> {
  const raw = await readFile(live(dir), 'utf8').catch(() => '')
  return raw.split('\n').filter(Boolean)
}

/**
 * The two timing seams no real clock can produce deterministically: an append
 * that lands between a roll's rename and the next roll's free-path probe, and a
 * chmod that fails after a successful rename. Every switch is off by default, so
 * the rest of the suite drives the real filesystem.
 */
const fsCtl = vi.hoisted(() => ({
  race: false,
  renames: 0,
  delayMs: 0,
  recreate: null as string | null,
  failChmod: false,
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: async (from: any, to: any) => {
      if (!fsCtl.race) return actual.rename(from, to)
      const n = (fsCtl.renames += 1)
      // Hold the FIRST rename so the second overlapping call is guaranteed to
      // probe its free archive path before the destination exists.
      if (n === 1 && fsCtl.delayMs > 0) await new Promise((r) => setTimeout(r, fsCtl.delayMs))
      await actual.rename(from, to)
      // …then simulate the concurrent append that re-creates the live file.
      if (n === 1 && fsCtl.recreate !== null) await actual.writeFile(from, fsCtl.recreate)
    },
    chmod: async (p: any, mode: any) => {
      if (fsCtl.failChmod) throw new Error('chmod denied')
      return actual.chmod(p, mode)
    },
  }
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  fsCtl.race = false
  fsCtl.renames = 0
  fsCtl.delayMs = 0
  fsCtl.recreate = null
  fsCtl.failChmod = false
  if (ORIGINAL_DSH_HOME === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = ORIGINAL_DSH_HOME
})

describe('journal counters and retention', () => {
  it('flushes allow counters as one aggregate line', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, rotate: true, counters: true })
    j.count('', 'allow')
    j.count('', 'allow')
    j.count('git.push.protected', 'ask')
    await j.flushCounters()
    const entry = JSON.parse((await readFile(live(dir), 'utf8')).trim().split('\n').pop()!)
    expect(entry).toMatchObject({ rule: 'counters', tier: 'allow', target: 'counters' })
    expect(entry.note).toBe('allow=2,ask=1')
    // The aggregate is an ordinary entry, so it inherits the journal choke point.
    expect(entry.redacted).toBe(true)
    expect(typeof entry.ts).toBe('string')
    // …and the map is cleared, so an idle flush writes nothing at all.
    await j.flushCounters()
    expect(await lines(dir)).toHaveLength(1)
  })

  it('rotates the current file into a dated archive', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true })
    await j.append({ tool: 'bash', rule: 'r', tier: 'ask', target: 'x', outcome: 'granted' })
    const removed = await j.rotate()
    // Nothing was beyond the retention window: the new archive is not a removal.
    expect(removed).toEqual([])
    const files = await readdir(dir)
    expect(files.some((f) => f.startsWith('journal-2026-09-14'))).toBe(true)
    // The live file was rolled away, not copied.
    expect(files).not.toContain('journal.jsonl')
    const archived = JSON.parse((await readFile(join(dir, files.find((f) => f.startsWith('journal-'))!), 'utf8')).trim())
    expect(archived).toMatchObject({ rule: 'r', tier: 'ask', outcome: 'granted' })
  })

  it('applies the retention window', async () => {
    const dir = await tempDir()
    const archives = dir
    await mkdir(archives, { recursive: true })
    for (let day = 1; day <= 20; day++) {
      await writeFile(join(archives, `journal-2026-08-${String(day).padStart(2, '0')}.jsonl`), '{}\n')
    }
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true })
    const removed = await j.rotate({ retainFiles: 14 })
    // Now = 2026-09-14, so the 30-day window reaches back to 2026-08-15: the
    // six archives outside BOTH windows go, the newest 14 stay.
    expect(removed.map((p) => basename(p))).toEqual([
      'journal-2026-08-01.jsonl',
      'journal-2026-08-02.jsonl',
      'journal-2026-08-03.jsonl',
      'journal-2026-08-04.jsonl',
      'journal-2026-08-05.jsonl',
      'journal-2026-08-06.jsonl',
    ])
    expect((await readdir(archives)).filter((f) => f.startsWith('journal-'))).toHaveLength(14)
    for (const p of removed) await expect(readFile(p, 'utf8')).rejects.toThrow()
  })

  it('keeps the newer of the file and day windows', async () => {
    const dir = await tempDir()
    const archives = dir
    await mkdir(archives, { recursive: true })
    for (let day = 7; day <= 20; day++) {
      await writeFile(join(archives, `journal-2026-08-${String(day).padStart(2, '0')}.jsonl`), '{}\n')
    }
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true })
    // retainFiles = 0 empties the file window, but the 30-day window still
    // reaches 2026-08-15 — the newer of the two windows is the one that keeps.
    const removed = await j.rotate({ retainFiles: 0, retainDays: 30 })
    expect(removed.map((p) => basename(p))).toEqual([
      'journal-2026-08-07.jsonl',
      'journal-2026-08-08.jsonl',
      'journal-2026-08-09.jsonl',
      'journal-2026-08-10.jsonl',
      'journal-2026-08-11.jsonl',
      'journal-2026-08-12.jsonl',
      'journal-2026-08-13.jsonl',
      'journal-2026-08-14.jsonl',
    ])
    expect((await readdir(archives)).filter((f) => f.startsWith('journal-'))).toHaveLength(6)
  })

  it('reads the newest archive and the live file, newest entry first', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true })
    await j.append({ tool: 'bash', rule: 'old', tier: 'journal', target: 'a', outcome: 'passed' })
    await j.rotate()
    await j.append({ tool: 'bash', rule: 'new', tier: 'ask', target: 'b', outcome: 'granted' })
    const entries = await j.read()
    expect(entries.map((e) => e.rule)).toEqual(['new', 'old'])
    expect(Date.parse(entries[0].ts)).toBeGreaterThanOrEqual(Date.parse(entries[1].ts))
    expect((await j.read(1)).map((e) => e.rule)).toEqual(['new'])
    // An empty journal location is not an error.
    expect(await new Journal({ dir: await tempDir() }).read()).toEqual([])
  })

  it('walks the archives newest to oldest instead of stopping at the newest', async () => {
    const dir = await tempDir()
    const archives = dir
    await mkdir(archives, { recursive: true })
    // Two archived days and no live file: the older day is only reachable by
    // walking past the newest archive.
    await writeFile(join(archives, 'journal-2026-09-12.jsonl'), '{"rule":"older"}\n')
    await writeFile(join(archives, 'journal-2026-09-13.jsonl'), '{"rule":"newer"}\n')
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true })
    expect((await j.read()).map((e) => e.rule)).toEqual(['newer', 'older'])
    // The limit still keeps the newest entries and stops the walk early.
    expect((await j.read(1)).map((e) => e.rule)).toEqual(['newer'])
    // A torn line inside an archive is skipped, not thrown, and the older
    // archive is still reached afterwards.
    await writeFile(join(archives, 'journal-2026-09-13.jsonl'), '{"rule":"newer"}\n{"rule":\n')
    expect((await j.read()).map((e) => e.rule)).toEqual(['newer', 'older'])
  })

  it('flushes on an interval and stops on dispose', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, rotate: true, counters: true })
    vi.useFakeTimers()
    const flush = vi.spyOn(j, 'flushCounters').mockResolvedValue(undefined)
    const stop = j.startFlush(1000)
    vi.advanceTimersByTime(3500)
    expect(flush).toHaveBeenCalledTimes(3)
    stop()
    stop() // idempotent
    vi.advanceTimersByTime(3500)
    expect(flush).toHaveBeenCalledTimes(3)
  })

  it('never prunes the archive it just created', async () => {
    const dir = await tempDir()
    const archives = dir
    await mkdir(archives, { recursive: true })
    await writeFile(join(archives, 'journal-2026-01-01.jsonl'), '{"rule":"ancient"}\n')
    const j = new Journal({ dir, now: () => NOON, rotate: true, counters: true })
    await j.append({ tool: 'bash', rule: 'rolled', tier: 'journal', target: 'a', outcome: 'passed' })
    // Both windows are empty: without the guard the call would unlink the whole
    // rolled history it just created, in the same call.
    const removed = await j.rotate({ retainFiles: 0, retainDays: 0 })
    expect(removed.map((p) => basename(p))).toEqual(['journal-2026-01-01.jsonl'])
    const files = await readdir(archives)
    expect(files).toContain('journal-2026-09-14.jsonl')
    expect(await readFile(join(archives, 'journal-2026-09-14.jsonl'), 'utf8')).toContain('"rule":"rolled"')
    await expect(readFile(join(archives, 'journal-2026-01-01.jsonl'), 'utf8')).rejects.toThrow()
  })

  it('serializes overlapping rotations so neither archive is lost', async () => {
    const dir = await tempDir()
    const archives = dir
    const j = new Journal({ dir, now: () => NOON, rotate: true, counters: true })
    await j.append({ tool: 'bash', rule: 'early', tier: 'journal', target: 'a', outcome: 'passed' })
    fsCtl.race = true
    fsCtl.renames = 0
    fsCtl.delayMs = 30
    fsCtl.recreate = '{"rule":"late"}\n'
    const first = j.rotate()
    const second = j.rotate()
    const results = await Promise.all([first, second])
    // Default retention removes nothing, so both calls report an empty removal.
    expect(results.flat()).toEqual([])
    const rolled = (await readdir(archives)).filter((f) => f !== 'journal.jsonl')
    expect(rolled).toHaveLength(2)
    const payloads = (await Promise.all(rolled.map((f) => readFile(join(archives, f), 'utf8')))).join('')
    expect(payloads).toContain('"rule":"early"')
    expect(payloads).toContain('"rule":"late"')
    // `read()` walks BOTH archives newest-first (the second roll lives in
    // `journal-2026-09-14-1.jsonl`), so neither day of history is invisible.
    expect((await j.read()).map((e) => e.rule)).toEqual(['late', 'early'])
  })

  it('keeps the collision fallback archive readable', async () => {
    const dir = await tempDir()
    const archives = dir
    await mkdir(archives, { recursive: true })
    for (let seq = 0; seq < 1000; seq++) {
      const name = seq === 0 ? 'journal-2026-09-14.jsonl' : `journal-2026-09-14-${seq}.jsonl`
      await writeFile(join(archives, name), '{}\n')
    }
    // A non-integer clock is what exposes the raw-interpolation fallback name.
    const j = new Journal({ dir, now: () => NOON + 0.5, rotate: true, counters: true })
    await j.append({ tool: 'bash', rule: 'fallback', tier: 'journal', target: 'a', outcome: 'passed' })
    await j.rotate({ retainFiles: 100_000, retainDays: 100_000 })
    expect((await j.read()).some((e) => e.rule === 'fallback')).toBe(true)
  })

  it('still prunes when the archive chmod fails', async () => {
    const dir = await tempDir()
    const archives = dir
    await mkdir(archives, { recursive: true })
    await writeFile(join(archives, 'journal-2026-01-01.jsonl'), '{}\n')
    const j = new Journal({ dir, now: () => NOON, rotate: true, counters: true })
    await j.append({ tool: 'bash', rule: 'rolled', tier: 'journal', target: 'a', outcome: 'passed' })
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    fsCtl.failChmod = true
    const removed = await j.rotate({ retainFiles: 0, retainDays: 0 })
    expect(removed.map((p) => basename(p))).toEqual(['journal-2026-01-01.jsonl'])
    // A failed chmod is logged, but it does not abandon the rotation outcome.
    expect(errors.mock.calls.some((c) => String(c[0]).includes('chmod'))).toBe(true)
    const files = await readdir(archives)
    expect(files.filter((f) => f.startsWith('journal-2026-'))).toHaveLength(1)
    expect(files).toContain('journal-2026-09-14.jsonl')
  })

  it('writes nothing and starts no flush when journal.enabled is false', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true, journal: { enabled: false } })
    await j.append({ tool: 'bash', rule: 'r', tier: 'journal', target: 'a', outcome: 'passed' })
    expect(existsSync(live(dir))).toBe(false)
    j.count('r', 'allow')
    await j.flushCounters()
    expect(existsSync(live(dir))).toBe(false)
    vi.useFakeTimers()
    const flush = vi.spyOn(j, 'flushCounters').mockResolvedValue(undefined)
    const stop = j.startFlush(1000)
    vi.advanceTimersByTime(3000)
    expect(flush).not.toHaveBeenCalled()
    stop()
  })

  it('makes count a no-op when allowCounters is false', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true, journal: { allowCounters: false } })
    j.count('r', 'allow')
    await j.flushCounters()
    expect(existsSync(live(dir))).toBe(false)
    // Only the counters are off: an ordinary journal-tier append still lands.
    await j.append({ tool: 'bash', rule: 'r', tier: 'journal', target: 'a', outcome: 'passed' })
    expect(await lines(dir)).toHaveLength(1)
  })

  it('uses the constructor retention knobs as the rotate defaults', async () => {
    const dir = await tempDir()
    const archives = dir
    await mkdir(archives, { recursive: true })
    for (let day = 1; day <= 5; day++) {
      await writeFile(join(archives, `journal-2026-08-${String(day).padStart(2, '0')}.jsonl`), '{}\n')
    }
    const j = new Journal({ dir, now: () => NOW, rotate: true, counters: true, journal: { retainFiles: 2, retainDays: 0 } })
    const removed = await j.rotate()
    expect(removed.map((p) => basename(p))).toEqual([
      'journal-2026-08-01.jsonl',
      'journal-2026-08-02.jsonl',
      'journal-2026-08-03.jsonl',
    ])
  })

  it('writes nothing when the journal is disabled', async () => {
    const home = await tempDir()
    const j = new Journal({ dir: home, now: () => NOW, rotate: true, counters: true, journal: { enabled: false } })
    await j.append({ tool: 'bash', rule: 'r', tier: 'deny', target: 'x' })
    expect(existsSync(live(home))).toBe(false)
  })
})

/**
 * Retention never ran: `rotate()` had no production
 * caller, so the live journal grew unbounded and `retainFiles`/`retainDays`
 * never took effect. `apply()` now rolls once at boot when the live file
 * predates today and schedules a daily roll, both under the same reversible
 * disposer discipline as the counter flush.
 */
describe('boot-time and daily retention', () => {
  const YESTERDAY_UTC = Date.parse('2026-09-13T12:00:00Z')
  const TODAY_UTC = Date.parse('2026-09-14T06:00:00Z')

  it('decides the boot roll from the live file mtime day', () => {
    // The live file carries no date in its name, so the day comes from mtime.
    expect(shouldRotateAtBoot(YESTERDAY_UTC, NOON)).toBe(true)
    expect(shouldRotateAtBoot(TODAY_UTC, NOON)).toBe(false)
    // A missing file (no mtime) is never a rotation: nothing to roll.
    expect(shouldRotateAtBoot(undefined, NOON)).toBe(false)
  })

  it('rolls a live file dated yesterday and leaves a current one alone', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOON, rotate: true, counters: true })

    // Missing: silent no-op — a boot with nothing recorded creates no archive.
    expect(await j.rotateIfStale()).toEqual([])
    expect(existsSync(live(dir))).toBe(false)

    // Last written yesterday: rolled into the dated archive, not copied.
    await j.append({ tool: 'bash', rule: 'stale', tier: 'journal', target: 'a', outcome: 'passed' })
    await utimes(live(dir), YESTERDAY_UTC / 1000, YESTERDAY_UTC / 1000)
    expect(await j.rotateIfStale()).toEqual([])
    expect(await readdir(dir)).toContain('journal-2026-09-14.jsonl')
    expect(existsSync(live(dir))).toBe(false)

    // Written today: untouched, so the archive and the live file both survive.
    await j.append({ tool: 'bash', rule: 'current', tier: 'journal', target: 'b', outcome: 'passed' })
    await utimes(live(dir), TODAY_UTC / 1000, TODAY_UTC / 1000)
    expect(await j.rotateIfStale()).toEqual([])
    expect(existsSync(live(dir))).toBe(true)
    expect((await j.read()).map((e) => e.rule)).toEqual(['current', 'stale'])
  })

  it('rotates nothing when the journal is disabled', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true })
    await writeFile(live(dir), '{"rule":"stale"}\n')
    await utimes(live(dir), YESTERDAY_UTC / 1000, YESTERDAY_UTC / 1000)
    const j = new Journal({ dir, now: () => NOON, rotate: true, counters: true, journal: { enabled: false } })
    expect(await j.rotateIfStale()).toEqual([])
    expect(existsSync(live(dir))).toBe(true)
  })

  it('rotates on a daily interval and stops on dispose', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, rotate: true, counters: true })
    vi.useFakeTimers()
    const rotate = vi.spyOn(j, 'rotate').mockResolvedValue([])
    const stop = j.startDailyRotation()
    vi.advanceTimersByTime(86_400_000 * 2 + 1)
    expect(rotate).toHaveBeenCalledTimes(2)
    stop()
    stop() // idempotent
    vi.advanceTimersByTime(86_400_000 * 2)
    expect(rotate).toHaveBeenCalledTimes(2)
  })

  it('starts no daily timer when the journal is disabled', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOON, rotate: true, counters: true, journal: { enabled: false } })
    vi.useFakeTimers()
    const rotate = vi.spyOn(j, 'rotate').mockResolvedValue([])
    const stop = j.startDailyRotation()
    vi.advanceTimersByTime(86_400_000 * 3)
    expect(rotate).not.toHaveBeenCalled()
    stop()
  })
})
