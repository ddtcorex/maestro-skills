import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, utimes, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Journal, shouldRotateAtBoot } from '../../plugins/maestro-guard/src/journal.js'

const NOW = Date.parse('2026-09-14T00:00:00Z')
const NOON = Date.parse('2026-09-14T12:00:00Z')
const YESTERDAY_UTC = Date.parse('2026-09-13T12:00:00Z')
const TODAY_UTC = Date.parse('2026-09-14T06:00:00Z')
const ORIGINAL_DSH_HOME = process.env.DSH_HOME
const live = (dir: string) => join(dir, 'journal.jsonl')

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'jr-'))
}

async function lines(dir: string): Promise<string[]> {
  const raw = await readFile(live(dir), 'utf8').catch(() => '')
  return raw.split('\n').filter(Boolean)
}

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
      if (n === 1 && fsCtl.delayMs > 0) await new Promise((r) => setTimeout(r, fsCtl.delayMs))
      await actual.rename(from, to)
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
    const j = new Journal({ dir, counters: true })
    j.count('', 'allow')
    j.count('', 'allow')
    j.count('push-protected', 'ask')
    await j.flushCounters()
    const entry = JSON.parse((await readFile(live(dir), 'utf8')).trim().split('\n').pop()!)
    expect(entry).toMatchObject({ rule: 'counters', tier: 'allow', target: 'counters' })
    expect(entry.note).toBe('allow=2,ask=1')
    expect(entry.redacted).toBe(true)
    await j.flushCounters()
    expect(await lines(dir)).toHaveLength(1)
  })

  it('rotates the current file into a dated archive', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, counters: true })
    await j.append({ tool: 'bash', rule: 'r', tier: 'ask', target: 'x', outcome: 'granted' })
    const removed = await j.rotate()
    expect(removed).toEqual([])
    const files = await readdir(dir)
    expect(files.some((f) => f.startsWith('journal-2026-09-14'))).toBe(true)
    expect(files).not.toContain('journal.jsonl')
    const archived = JSON.parse((await readFile(join(dir, files.find((f) => f.startsWith('journal-'))!), 'utf8')).trim())
    expect(archived).toMatchObject({ rule: 'r', tier: 'ask', outcome: 'granted' })
  })

  it('a hook append rotates a live journal dated yesterday', async () => {
    const dir = await tempDir()
    const first = new Journal({ dir, now: () => YESTERDAY_UTC })
    await first.append({ tool: 'bash', rule: 'old', tier: 'log', target: 'a', outcome: 'passed' })
    await utimes(live(dir), YESTERDAY_UTC / 1000, YESTERDAY_UTC / 1000)
    const hook = new Journal({ dir, now: () => NOON, journal: { journalDays: 30 } })
    await hook.append({ tool: 'bash', rule: 'new', tier: 'log', target: 'b', outcome: 'passed' })
    const files = await readdir(dir)
    expect(files).toContain('journal-2026-09-14.jsonl')
    expect((await readFile(live(dir), 'utf8')).trim().split('\n')).toHaveLength(1)
    expect((await fileLines(join(dir, 'journal-2026-09-14.jsonl')))).toContain('"rule":"old"')
    expect((await hook.read()).map((e) => e.rule)).toEqual(['new', 'old'])
  })

  it('deletes archives older than journalDays and keeps newer ones', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true })
    // 2026-09-14 minus 31 days = 2026-08-14; minus 29 days = 2026-08-16.
    await writeFile(join(dir, 'journal-2026-08-14.jsonl'), '{}\n')
    await writeFile(join(dir, 'journal-2026-08-16.jsonl'), '{}\n')
    const j = new Journal({ dir, now: () => NOW, journal: { journalDays: 30 } })
    const removed = await j.rotate()
    expect(removed.map((p) => basename(p))).toEqual(['journal-2026-08-14.jsonl'])
    expect((await readdir(dir)).filter((f) => f.startsWith('journal-'))).toEqual(['journal-2026-08-16.jsonl'])
  })

  it('reads the newest archive and the live file, newest entry first', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, counters: true })
    await j.append({ tool: 'bash', rule: 'old', tier: 'log', target: 'a', outcome: 'passed' })
    await j.rotate()
    await j.append({ tool: 'bash', rule: 'new', tier: 'ask', target: 'b', outcome: 'granted' })
    const entries = await j.read()
    expect(entries.map((e) => e.rule)).toEqual(['new', 'old'])
    expect(Date.parse(entries[0].ts)).toBeGreaterThanOrEqual(Date.parse(entries[1].ts))
    expect((await j.read(1)).map((e) => e.rule)).toEqual(['new'])
    expect(await new Journal({ dir: await tempDir() }).read()).toEqual([])
  })

  it('walks the archives newest to oldest instead of stopping at the newest', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'journal-2026-09-12.jsonl'), '{"rule":"older"}\n')
    await writeFile(join(dir, 'journal-2026-09-13.jsonl'), '{"rule":"newer"}\n')
    const j = new Journal({ dir, now: () => NOW })
    expect((await j.read()).map((e) => e.rule)).toEqual(['newer', 'older'])
    expect((await j.read(1)).map((e) => e.rule)).toEqual(['newer'])
    await writeFile(join(dir, 'journal-2026-09-13.jsonl'), '{"rule":"newer"}\n{"rule":\n')
    expect((await j.read()).map((e) => e.rule)).toEqual(['newer', 'older'])
  })

  it('flushes on an interval and stops on dispose', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, counters: true })
    vi.useFakeTimers()
    const flush = vi.spyOn(j, 'flushCounters').mockResolvedValue(undefined)
    const stop = j.startFlush(1000)
    vi.advanceTimersByTime(3500)
    expect(flush).toHaveBeenCalledTimes(3)
    stop()
    stop()
    vi.advanceTimersByTime(3500)
    expect(flush).toHaveBeenCalledTimes(3)
  })

  it('never prunes the archive it just created', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'journal-2026-01-01.jsonl'), '{"rule":"ancient"}\n')
    const j = new Journal({ dir, now: () => NOON, counters: true, journal: { journalDays: 30 } })
    await j.append({ tool: 'bash', rule: 'rolled', tier: 'log', target: 'a', outcome: 'passed' })
    const removed = await j.rotate()
    expect(removed.map((p) => basename(p))).toEqual(['journal-2026-01-01.jsonl'])
    const files = await readdir(dir)
    expect(files).toContain('journal-2026-09-14.jsonl')
    expect(await readFile(join(dir, 'journal-2026-09-14.jsonl'), 'utf8')).toContain('"rule":"rolled"')
    await expect(readFile(join(dir, 'journal-2026-01-01.jsonl'), 'utf8')).rejects.toThrow()
  })

  it('serializes overlapping rotations so neither archive is lost', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOON, counters: true })
    await j.append({ tool: 'bash', rule: 'early', tier: 'log', target: 'a', outcome: 'passed' })
    fsCtl.race = true
    fsCtl.renames = 0
    fsCtl.delayMs = 30
    fsCtl.recreate = '{"rule":"late"}\n'
    const first = j.rotate()
    const second = j.rotate()
    const results = await Promise.all([first, second])
    expect(results.flat()).toEqual([])
    const rolled = (await readdir(dir)).filter((f) => f !== 'journal.jsonl')
    expect(rolled).toHaveLength(2)
    const payloads = (await Promise.all(rolled.map((f) => readFile(join(dir, f), 'utf8')))).join('')
    expect(payloads).toContain('"rule":"early"')
    expect(payloads).toContain('"rule":"late"')
    expect((await j.read()).map((e) => e.rule)).toEqual(['late', 'early'])
  })

  it('keeps the collision fallback archive readable', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true })
    for (let seq = 0; seq < 1000; seq++) {
      const name = seq === 0 ? 'journal-2026-09-14.jsonl' : `journal-2026-09-14-${seq}.jsonl`
      await writeFile(join(dir, name), '{}\n')
    }
    const j = new Journal({ dir, now: () => NOON + 0.5, counters: true })
    await j.append({ tool: 'bash', rule: 'fallback', tier: 'log', target: 'a', outcome: 'passed' })
    await j.rotate({ journalDays: 100_000 })
    expect((await j.read()).some((e) => e.rule === 'fallback')).toBe(true)
  })

  it('still prunes when the archive chmod fails', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'journal-2026-01-01.jsonl'), '{}\n')
    const j = new Journal({ dir, now: () => NOON, counters: true, journal: { journalDays: 30 } })
    await j.append({ tool: 'bash', rule: 'rolled', tier: 'log', target: 'a', outcome: 'passed' })
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    fsCtl.failChmod = true
    const removed = await j.rotate()
    expect(removed.map((p) => basename(p))).toEqual(['journal-2026-01-01.jsonl'])
    expect(errors.mock.calls.some((c) => String(c[0]).includes('chmod'))).toBe(true)
    const files = await readdir(dir)
    expect(files.filter((f) => f.startsWith('journal-2026-'))).toHaveLength(1)
    expect(files).toContain('journal-2026-09-14.jsonl')
  })

  it('writes nothing and starts no timer when journalDays is 0', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, counters: true, journal: { journalDays: 0 } })
    await j.append({ tool: 'bash', rule: 'r', tier: 'log', target: 'a', outcome: 'passed' })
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

  it('keeps counters in the DSH process only', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW, counters: false })
    j.count('r', 'allow')
    await j.flushCounters()
    expect(existsSync(live(dir))).toBe(false)
    await j.append({ tool: 'bash', rule: 'r', tier: 'log', target: 'a', outcome: 'passed' })
    expect(await lines(dir)).toHaveLength(1)
  })
})

describe('boot-time and daily retention', () => {
  it('decides the boot roll from the live file mtime day', () => {
    expect(shouldRotateAtBoot(YESTERDAY_UTC, NOON)).toBe(true)
    expect(shouldRotateAtBoot(TODAY_UTC, NOON)).toBe(false)
    expect(shouldRotateAtBoot(undefined, NOON)).toBe(false)
  })

  it('rolls a live file dated yesterday and leaves a current one alone', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOON, counters: true })
    expect(await j.rotateIfStale()).toEqual([])
    expect(existsSync(live(dir))).toBe(false)
    await j.append({ tool: 'bash', rule: 'stale', tier: 'log', target: 'a', outcome: 'passed' })
    await utimes(live(dir), YESTERDAY_UTC / 1000, YESTERDAY_UTC / 1000)
    expect(await j.rotateIfStale()).toEqual([])
    expect(await readdir(dir)).toContain('journal-2026-09-14.jsonl')
    expect(existsSync(live(dir))).toBe(false)
    await j.append({ tool: 'bash', rule: 'current', tier: 'log', target: 'b', outcome: 'passed' })
    await utimes(live(dir), TODAY_UTC / 1000, TODAY_UTC / 1000)
    expect(await j.rotateIfStale()).toEqual([])
    expect(existsSync(live(dir))).toBe(true)
    expect((await j.read()).map((e) => e.rule)).toEqual(['current', 'stale'])
  })

  it('rotates nothing when journalDays is 0', async () => {
    const dir = await tempDir()
    await mkdir(dir, { recursive: true })
    await writeFile(live(dir), '{"rule":"stale"}\n')
    await utimes(live(dir), YESTERDAY_UTC / 1000, YESTERDAY_UTC / 1000)
    const j = new Journal({ dir, now: () => NOON, counters: true, journal: { journalDays: 0 } })
    expect(await j.rotateIfStale()).toEqual([])
    expect(existsSync(live(dir))).toBe(true)
  })

  it('rotates on a daily interval and stops on dispose', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, counters: true })
    vi.useFakeTimers()
    const rotate = vi.spyOn(j, 'rotate').mockResolvedValue([])
    const stop = j.startDailyRotation()
    vi.advanceTimersByTime(86_400_000 * 2 + 1)
    expect(rotate).toHaveBeenCalledTimes(2)
    stop()
    stop()
    vi.advanceTimersByTime(86_400_000 * 2)
    expect(rotate).toHaveBeenCalledTimes(2)
  })

  it('starts no daily timer when journalDays is 0', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOON, counters: true, journal: { journalDays: 0 } })
    vi.useFakeTimers()
    const rotate = vi.spyOn(j, 'rotate').mockResolvedValue([])
    const stop = j.startDailyRotation()
    vi.advanceTimersByTime(86_400_000 * 3)
    expect(rotate).not.toHaveBeenCalled()
    stop()
  })
})

async function fileLines(path: string): Promise<string> {
  return readFile(path, 'utf8').catch(() => '')
}
