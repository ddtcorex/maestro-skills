import { describe, it, expect } from 'vitest'
import { DEFAULT_CONFIG, normalizeRemote, parseVerify, resolveGuardConfig } from '../../plugins/maestro-guard/src/config.js'
import { defaultProtectedPaths, guardConfigPaths } from '../../plugins/maestro-guard/src/paths.js'

describe('guard defaults', () => {
  it('fills every key with safe defaults', () => {
    expect(DEFAULT_CONFIG.branches).toEqual(['master', 'main'])
    expect(DEFAULT_CONFIG.secrets).toEqual(defaultProtectedPaths())
    expect(DEFAULT_CONFIG.locked).toEqual(guardConfigPaths())
    expect(DEFAULT_CONFIG.rules['push-unverified']).toBe('deny')
    expect(DEFAULT_CONFIG.journalDays).toBe(30)
    expect(DEFAULT_CONFIG.blacklist).toEqual([])
    expect(DEFAULT_CONFIG.verify).toBeUndefined()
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
      user: { rules: { publish: 'deny' }, branches: ['trunk'], secrets: ['/x'], journalDays: 7 },
      project: { branches: ['release'] },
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

describe('parseVerify', () => {
  it('accepts a non-empty array of non-empty distinct strings', () => {
    expect(parseVerify(['make test', 'make build'])).toEqual({ steps: ['make test', 'make build'] })
  })

  it('rejects an empty array, a string and duplicates', () => {
    expect(parseVerify([])).toHaveProperty('error')
    expect(parseVerify('make test')).toHaveProperty('error')
    expect(parseVerify(['a', 'a'])).toHaveProperty('error')
  })
})

describe('normalizeRemote', () => {
  it.each([
    'git@git.example.com:group/app.git',
    'ssh://git@git.example.com:2222/group/app.git',
    'https://user:token@Git.example.com/group/app/',
    'git.example.com/group/app',
  ])('reads %s as one repository', (url) => {
    expect(normalizeRemote(url)).toBe('git.example.com/group/app')
  })
})
