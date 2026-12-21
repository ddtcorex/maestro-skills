import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, utimes, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  Journal,
  journalDir,
  journalLockPath,
  journalPath,
} from '../../plugins/maestro-guard/src/journal.js'

const NOW = Date.parse('2026-09-14T00:00:00Z')
const dirs: string[] = []
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await Promise.all(dirs.splice(0).map(async (d) => {
    const { rm } = await import('node:fs/promises')
    await rm(d, { recursive: true, force: true })
  }))
})

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'jlock-'))
  dirs.push(dir)
  return dir
}

const live = (dir: string) => join(dir, 'journal.jsonl')

describe('shared journal location', () => {
  it('lives under XDG_STATE_HOME/maestro/guard', () => {
    const env = { XDG_STATE_HOME: '/state' }
    expect(journalDir(env)).toBe('/state/maestro/guard')
    expect(journalPath(env)).toBe('/state/maestro/guard/journal.jsonl')
    expect(journalLockPath(env)).toBe('/state/maestro/guard/journal.lock')
  })

  it('MAESTRO_GUARD_STATE_DIR overrides the state directory', () => {
    const env = { MAESTRO_GUARD_STATE_DIR: '/custom/guard', XDG_STATE_HOME: '/state' }
    expect(journalDir(env)).toBe('/custom/guard')
    expect(journalPath(env)).toBe('/custom/guard/journal.jsonl')
  })
})

describe('per-surface process model', () => {
  it('an entry carries its surface', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW })
    await j.append({ surface: 'claude', tool: 'bash', rule: 'secret.access', tier: 'deny', target: 'x', outcome: 'denied' })
    const line = JSON.parse((await readFile(live(dir), 'utf8')).trim())
    expect(line.surface).toBe('claude')
    expect((await j.read())[0].surface).toBe('claude')
  })

  it('counters: false writes no counter line and schedules no flush', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW })
    j.count('r', 'allow')
    await j.flushCounters()
    expect(existsSync(live(dir))).toBe(false)
    vi.useFakeTimers()
    const flush = vi.spyOn(j, 'flushCounters').mockResolvedValue(undefined)
    const stop = j.startFlush(1000)
    vi.advanceTimersByTime(5000)
    expect(flush).not.toHaveBeenCalled()
    stop()
  })

  it('rotate: false never renames', async () => {
    const dir = await tempDir()
    const j = new Journal({ dir, now: () => NOW })
    await j.append({ tool: 'bash', rule: 'r', tier: 'journal', target: 'x', outcome: 'passed' })
    expect(await j.rotate()).toEqual([])
    expect(await readdir(dir)).toEqual(['journal.jsonl'])
    await utimes(live(dir), NOW / 1000 - 86_400, NOW / 1000 - 86_400)
    expect(await j.rotateIfStale()).toEqual([])
    expect(await readdir(dir)).toEqual(['journal.jsonl'])
  })

  it('two instances appending while one rotates lose no decision line and leave one archive', async () => {
    const dir = await tempDir()
    const rotator = new Journal({ dir, now: () => NOW, rotate: true })
    const a = new Journal({ dir, now: () => NOW })
    const b = new Journal({ dir, now: () => NOW })
    await a.append({ tool: 'bash', rule: 'seed', tier: 'journal', target: 'seed', outcome: 'passed' })
    const writes: Promise<void>[] = []
    for (let i = 0; i < 20; i++) {
      writes.push(a.append({ tool: 'bash', rule: 'r', tier: 'journal', target: `a-${i}`, outcome: 'passed' }))
      writes.push(b.append({ tool: 'bash', rule: 'r', tier: 'journal', target: `b-${i}`, outcome: 'passed' }))
    }
    const rotation = rotator.rotate()
    await Promise.all([...writes, rotation])
    const archives = (await readdir(dir)).filter((f) => f.startsWith('journal-'))
    expect(archives).toHaveLength(1)
    const entries = await rotator.read(1000)
    expect(entries).toHaveLength(41)
    const targets = new Set(entries.map((e) => e.target))
    expect(targets.size).toBe(41)
    expect(targets.has('seed')).toBe(true)
    for (let i = 0; i < 20; i++) {
      expect(targets.has(`a-${i}`)).toBe(true)
      expect(targets.has(`b-${i}`)).toBe(true)
    }
    expect(existsSync(join(dir, 'journal.lock'))).toBe(false)
  })
})
