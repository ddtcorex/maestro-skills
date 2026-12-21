import { describe, it, expect } from 'vitest'
import { DEFAULT_CONFIG, resolveGuardConfig } from '../../plugins/maestro-guard/src/config.js'

describe('guard defaults', () => {
  it('fills every schema field with safe defaults', () => {
    expect(DEFAULT_CONFIG.protectedBranches).toEqual(['master', 'main'])
    expect(DEFAULT_CONFIG.rules['guard.tamper']).toBe('deny')
    expect(DEFAULT_CONFIG.journal).toEqual({ enabled: true, retainDays: 30, retainFiles: 14, allowCounters: true })
    expect(DEFAULT_CONFIG.workingDirContainment).toEqual({ enabled: true, spillReads: true })
  })

  it('resolveGuardConfig({}) returns the defaults without aliasing them', () => {
    const r = resolveGuardConfig({})
    expect(r.config).toEqual(DEFAULT_CONFIG)
    expect(r.config).not.toBe(DEFAULT_CONFIG)
    expect(r.config.rules).not.toBe(DEFAULT_CONFIG.rules)
    expect(r.problems).toEqual([])
  })

  it('never mutates the exported defaults', () => {
    const before = JSON.parse(JSON.stringify(DEFAULT_CONFIG))
    resolveGuardConfig({
      user: { rules: { 'pkg.publish': 'deny' }, protectedBranches: ['trunk'], protectedPaths: ['/x'], journal: { retainDays: 7 } },
      project: { protectedBranches: ['release'] },
    })
    expect(DEFAULT_CONFIG).toEqual(before)
  })

  it('drops retired v1 keys and keeps defaults', () => {
    const r = resolveGuardConfig({
      user: { gitProtection: { enabled: false }, publishBlocked: false, credentialPaths: ['/legacy'] },
    })
    expect(r.config).toEqual(DEFAULT_CONFIG)
    expect(r.problems.length).toBeGreaterThan(0)
  })
})

describe('journal retention windows are validated', () => {
  it('falls back to the built-in windows for an invalid value', () => {
    for (const bad of ['30', NaN, 0, -1, Infinity, null, {}, true, 0.5] as unknown[]) {
      const r = resolveGuardConfig({ user: { journal: { retainDays: bad, retainFiles: bad } } })
      expect(r.config.journal.retainDays, `retainDays=${String(bad)}`).toBe(DEFAULT_CONFIG.journal.retainDays)
      expect(r.config.journal.retainFiles, `retainFiles=${String(bad)}`).toBe(DEFAULT_CONFIG.journal.retainFiles)
      expect(r.problems.length).toBeGreaterThan(0)
    }
  })

  it('keeps a valid window and the journal booleans', () => {
    const r = resolveGuardConfig({ user: { journal: { enabled: false, allowCounters: false, retainDays: 7, retainFiles: 3 } } })
    expect(r.config.journal).toEqual({ enabled: false, allowCounters: false, retainDays: 7, retainFiles: 3 })
  })

  it('replaces only the window that was supplied', () => {
    const r = resolveGuardConfig({ user: { journal: { retainDays: 7 } } })
    expect(r.config.journal.retainDays).toBe(7)
    expect(r.config.journal.retainFiles).toBe(DEFAULT_CONFIG.journal.retainFiles)
  })

  it('falls back for a non-boolean enabled/allowCounters', () => {
    const r = resolveGuardConfig({ user: { journal: { enabled: 'no', allowCounters: 0 } } })
    expect(r.config.journal.enabled).toBe(DEFAULT_CONFIG.journal.enabled)
    expect(r.config.journal.allowCounters).toBe(DEFAULT_CONFIG.journal.allowCounters)
  })
})
