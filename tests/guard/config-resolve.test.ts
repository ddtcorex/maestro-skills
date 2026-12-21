import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_CONFIG,
  loadGuardConfig,
  projectConfigPath,
  projectConfigTracked,
  resolveGuardConfig,
  userConfigPath,
} from '../../plugins/maestro-guard/src/config.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'guard-cfg-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
}

describe('rules merge is safety-max', () => {
  it('lets the user lower a default tier', () => {
    const r = resolveGuardConfig({ user: { rules: { 'secret.access': 'allow' } } })
    expect(r.config.rules['secret.access']).toBe('allow')
    expect(r.sources.rules).toBe('user')
  })

  it('lets the project raise above the user effective tier', () => {
    const r = resolveGuardConfig({
      user: { rules: { 'secret.access': 'allow' } },
      project: { rules: { 'secret.access': 'ask' } },
    })
    expect(r.config.rules['secret.access']).toBe('ask')
  })

  it('ignores and reports a project tier lower than the user effective tier', () => {
    const r = resolveGuardConfig({
      user: { rules: { 'secret.access': 'deny' } },
      project: { rules: { 'secret.access': 'allow' } },
    })
    expect(r.config.rules['secret.access']).toBe('deny')
    expect(r.problems.some((p) => p.includes('secret.access'))).toBe(true)
  })
})

describe('list merge is a union', () => {
  it('keeps default and user protected branches', () => {
    const r = resolveGuardConfig({ user: { protectedBranches: ['master'] } })
    expect(r.config.protectedBranches).toEqual(expect.arrayContaining(['master', 'main']))
  })

  it('adds project protected branches and no layer removes an entry', () => {
    const r = resolveGuardConfig({
      user: { protectedBranches: ['develop'] },
      project: { protectedBranches: ['release/*'] },
    })
    expect(r.config.protectedBranches).toEqual(expect.arrayContaining(['master', 'main', 'develop', 'release/*']))
  })

  it('always unions guardPaths across defaults, user and project', () => {
    const r = resolveGuardConfig({
      user: { guardPaths: ['/user/guard.json'] },
      project: { guardPaths: ['/project/guard.json'] },
    })
    expect(r.config.guardPaths).toEqual(expect.arrayContaining([...DEFAULT_CONFIG.guardPaths, '/user/guard.json', '/project/guard.json']))
  })
})

describe('switches and user-only fields', () => {
  it('lets the user turn a default protection off', () => {
    const r = resolveGuardConfig({ user: { journal: { enabled: false }, workingDirContainment: { enabled: false } } })
    expect(r.config.journal.enabled).toBe(false)
    expect(r.config.workingDirContainment.enabled).toBe(false)
  })

  it('ignores and reports a project switch that tries to turn a protection off', () => {
    const r = resolveGuardConfig({
      user: { journal: { enabled: true }, workingDirContainment: { enabled: true } },
      project: { journal: { enabled: false }, workingDirContainment: { enabled: false, spillReads: false } },
    })
    expect(r.config.journal.enabled).toBe(true)
    expect(r.config.workingDirContainment.enabled).toBe(true)
    expect(r.config.workingDirContainment.spillReads).toBe(true)
    expect(r.problems.filter((p) => p.includes('journal.enabled') || p.includes('workingDirContainment'))).toHaveLength(3)
  })

  it('lets a project turn a protection on that the user turned off', () => {
    const r = resolveGuardConfig({
      user: { journal: { enabled: false } },
      project: { journal: { enabled: true } },
    })
    expect(r.config.journal.enabled).toBe(true)
  })

  it('reports journal numbers and blacklist in a project file and never applies them', () => {
    const r = resolveGuardConfig({
      project: {
        journal: { retainDays: 1, retainFiles: 1, allowCounters: false },
        blacklist: { patterns: ['example-word'], placeholders: { 'example-word': 'placeholder' } },
      },
    })
    expect(r.config.journal.retainDays).toBe(DEFAULT_CONFIG.journal.retainDays)
    expect(r.config.journal.retainFiles).toBe(DEFAULT_CONFIG.journal.retainFiles)
    expect(r.config.journal.allowCounters).toBe(DEFAULT_CONFIG.journal.allowCounters)
    expect(r.config.blacklist).toBeUndefined()
    for (const key of ['retainDays', 'retainFiles', 'allowCounters', 'blacklist']) {
      expect(r.problems.some((p) => p.includes(key)), key).toBe(true)
    }
  })

  it('accepts the blacklist in the user file only', () => {
    const r = resolveGuardConfig({
      user: { blacklist: { patterns: ['example-word'], placeholders: { 'example-word': 'placeholder' } } },
    })
    expect(r.config.blacklist).toEqual({ patterns: ['example-word'], placeholders: { 'example-word': 'placeholder' } })
  })
})

describe('per-key validation', () => {
  it('drops an unknown key and a wrong type per key while neighbours apply', () => {
    const r = resolveGuardConfig({
      user: {
        unknownKey: true,
        protectedBranches: 'master',
        protectedPaths: ['/user/protected'],
        rules: { 'pkg.publish': 'bogus', 'secret.access': 'journal' },
        workingDirContainment: { enabled: 'yes', spillReads: false },
      },
    })
    expect(r.config.protectedBranches).toEqual(DEFAULT_CONFIG.protectedBranches)
    expect(r.config.protectedPaths).toEqual(expect.arrayContaining(['/user/protected']))
    expect(r.config.rules['pkg.publish']).toBe(DEFAULT_CONFIG.rules['pkg.publish'])
    expect(r.config.rules['secret.access']).toBe('journal')
    expect(r.config.workingDirContainment.enabled).toBe(DEFAULT_CONFIG.workingDirContainment.enabled)
    expect(r.config.workingDirContainment.spillReads).toBe(false)
    expect(r.problems.length).toBeGreaterThanOrEqual(4)
  })

  it('rejects cwdContainment with a message naming workingDirContainment', () => {
    const r = resolveGuardConfig({ user: { cwdContainment: { enabled: false } } })
    expect(r.problems.some((p) => p.includes('cwdContainment') && p.includes('workingDirContainment'))).toBe(true)
  })

  it('falls back to defaults for unparseable user JSON', async () => {
    const dir = await tempDir()
    const user = join(dir, 'guard.json')
    await writeFile(user, '{ not json')
    const r = await loadGuardConfig({ cwd: dir, env: { MAESTRO_GUARD_USER_CONFIG: user } })
    expect(r.config).toEqual(DEFAULT_CONFIG)
    expect(r.problems.some((p) => p.toLowerCase().includes('json'))).toBe(true)
  })
})

describe('config files', () => {
  it('MAESTRO_GUARD_USER_CONFIG selects the user file', async () => {
    const dir = await tempDir()
    const user = join(dir, 'custom.json')
    await writeFile(user, JSON.stringify({ rules: { 'secret.access': 'deny' } }))
    const r = await loadGuardConfig({ cwd: dir, env: { MAESTRO_GUARD_USER_CONFIG: user } })
    expect(r.config.rules['secret.access']).toBe('deny')
    expect(r.sources.rules).toBe('user')
    expect(userConfigPath({ MAESTRO_GUARD_USER_CONFIG: user })).toBe(user)
  })

  it('userConfigPath defaults under XDG_CONFIG_HOME/maestro/guard.json', () => {
    expect(userConfigPath({ XDG_CONFIG_HOME: '/x/config' })).toBe('/x/config/maestro/guard.json')
  })

  it('reports an untracked project file as a problem', async () => {
    const dir = await tempDir()
    git(dir, 'init', '-q', '-b', 'main')
    await mkdir(join(dir, '.maestro'), { recursive: true })
    await writeFile(join(dir, '.maestro', 'guard.json'), JSON.stringify({ rules: { 'secret.access': 'deny' } }))
    expect(projectConfigPath(dir)).toBe(join(dir, '.maestro', 'guard.json'))
    expect(projectConfigTracked(dir)).toBe(false)
    const r = await loadGuardConfig({
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: join(dir, 'missing-user.json') },
    })
    expect(r.problems.some((p) => p.toLowerCase().includes('untracked'))).toBe(true)
    expect(r.config.rules['secret.access']).toBe(DEFAULT_CONFIG.rules['secret.access'])
  })

  it('applies a tracked project file on top of the user file', async () => {
    const dir = await tempDir()
    const user = join(dir, 'user.json')
    await writeFile(user, JSON.stringify({ rules: { 'secret.access': 'allow' } }))
    git(dir, 'init', '-q', '-b', 'main')
    await mkdir(join(dir, '.maestro'), { recursive: true })
    await writeFile(join(dir, '.maestro', 'guard.json'), JSON.stringify({ rules: { 'secret.access': 'ask' } }))
    git(dir, 'add', '.maestro/guard.json')
    git(dir, 'commit', '-q', '-m', 'add guard config')
    expect(projectConfigTracked(dir)).toBe(true)
    const r = await loadGuardConfig({ cwd: dir, env: { MAESTRO_GUARD_USER_CONFIG: user } })
    expect(r.config.rules['secret.access']).toBe('ask')
    expect(r.sources.rules).toBe('project')
  })
})
