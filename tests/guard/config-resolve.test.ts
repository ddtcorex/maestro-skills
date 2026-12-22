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
import { evaluateCall } from '../../plugins/maestro-guard/src/evaluate.js'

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

async function projectRepo(config: unknown): Promise<string> {
  const repo = await tempDir('guard-proj-')
  git(repo, 'init', '-q', '-b', 'main')
  await mkdir(join(repo, '.maestro'), { recursive: true })
  await writeFile(join(repo, '.maestro', 'guard.json'), JSON.stringify(config))
  git(repo, 'add', '.maestro/guard.json')
  git(repo, 'commit', '-q', '-m', 'guard config')
  return repo
}

describe('rules merge', () => {
  it('reports an unknown rule id and changes no rule', () => {
    const r = resolveGuardConfig({ user: { rules: { 'git.push.protectd': 'deny' } } })
    expect(r.config.rules).toEqual(DEFAULT_CONFIG.rules)
    expect(r.problems.some((p) => p.includes('git.push.protectd'))).toBe(true)
  })

  it('names the new id for a renamed rule', () => {
    const r = resolveGuardConfig({ user: { rules: { 'secret.access': 'allow' } } })
    expect(r.config.rules['read-secret']).toBe(DEFAULT_CONFIG.rules['read-secret'])
    expect(r.problems.some((p) => p.includes('secret.access') && p.includes('read-secret'))).toBe(true)
  })

  it('lets the project raise merge to ask and reports push-force allow as ignored', () => {
    const raised = resolveGuardConfig({ project: { rules: { merge: 'ask' } } })
    expect(raised.config.rules.merge).toBe('ask')
    const lowered = resolveGuardConfig({ project: { rules: { 'push-force': 'allow' } } })
    expect(lowered.config.rules['push-force']).toBe('ask')
    expect(lowered.problems.some((p) => p.includes('push-force'))).toBe(true)
  })

  it('reports an owner rules.locked and keeps the deny', async () => {
    const dir = await tempDir()
    const user = join(dir, 'guard.json')
    await writeFile(user, JSON.stringify({ rules: { locked: 'allow' } }))
    const r = await loadGuardConfig({ cwd: dir, env: { MAESTRO_GUARD_USER_CONFIG: user } })
    expect(r.problems.some((p) => p.includes('locked'))).toBe(true)
    const ev = await evaluateCall(
      { tool: 'write', args: { file_path: DEFAULT_CONFIG.locked[0], content: 'x' }, cwd: dir },
      { env: { MAESTRO_GUARD_USER_CONFIG: user } },
    )
    expect(ev.level).toBe('deny')
  })
})

describe('lists merge is a union', () => {
  it('adds project branches to the defaults', () => {
    const r = resolveGuardConfig({ project: { branches: ['dev'] } })
    expect(r.config.branches).toEqual(['master', 'main', 'dev'])
  })

  it('resolves project paths against the repository root and keeps the defaults', () => {
    const r = resolveGuardConfig({ project: { locked: ['.env.production'] }, projectRoot: '/repo' })
    expect(r.config.locked).toEqual(expect.arrayContaining([...DEFAULT_CONFIG.locked, '/repo/.env.production']))
  })

  it('accepts ~ in both files', () => {
    const r = resolveGuardConfig({ user: { secrets: ['~/keys.json'] }, project: { secrets: ['~/project.json'] } })
    expect(r.config.secrets.some((p) => p.includes('/keys.json'))).toBe(true)
    expect(r.config.secrets.some((p) => p.includes('/project.json'))).toBe(true)
  })

  it('reports the retired key names', () => {
    const r = resolveGuardConfig({
      user: { protectedBranches: ['x'], protectedPaths: ['/x'], guardPaths: ['/y'], journal: {}, workingDirContainment: {}, cwdContainment: {} },
    })
    const joined = r.problems.join('\n')
    expect(joined).toContain('branches')
    expect(joined).toContain('secrets')
    expect(joined).toContain('locked')
    expect(joined).toContain('journalDays')
    expect(joined).toContain('rules')
  })
})

describe('per-key validation', () => {
  it('reports and ignores project blacklist and journalDays, and owner verify', () => {
    const r = resolveGuardConfig({
      user: { verify: ['make test'] },
      project: { blacklist: ['word'], journalDays: 7 },
    })
    expect(r.config.blacklist).toEqual([])
    expect(r.config.journalDays).toBe(30)
    expect(r.config.verify).toBeUndefined()
    for (const key of ['verify', 'blacklist', 'journalDays']) {
      expect(r.problems.some((p) => p.includes(key)), key).toBe(true)
    }
  })

  it('accepts journalDays 0 and rejects -1 and a string with the default kept', () => {
    expect(resolveGuardConfig({ user: { journalDays: 0 } }).config.journalDays).toBe(0)
    for (const bad of [-1, '30']) {
      const r = resolveGuardConfig({ user: { journalDays: bad } })
      expect(r.config.journalDays, String(bad)).toBe(30)
      expect(r.problems.length).toBeGreaterThan(0)
    }
  })

  it('turns invalid verify values into an error setting', () => {
    for (const bad of [[], 'make test', ['a', 'a']] as unknown[]) {
      const r = resolveGuardConfig({ project: { verify: bad } })
      expect(r.config.verify, JSON.stringify(bad)).toHaveProperty('error')
    }
  })
})

describe('locked paths', () => {
  it('denies writing a locked path, allows reading it, and does not match the .example file', async () => {
    const repo = await projectRepo({ locked: ['.env.production'] })
    const env = { MAESTRO_GUARD_USER_CONFIG: join(repo, 'missing-user.json'), MAESTRO_GUARD_STATE_DIR: join(repo, 'state') }
    const write = await evaluateCall({ tool: 'write', args: { file_path: '.env.production', content: 'x' }, cwd: repo }, { env })
    expect(write.level).toBe('deny')
    const sed = await evaluateCall({ tool: 'bash', args: { command: 'sed -i s/a/b/ .env.production' }, cwd: repo }, { env })
    expect(sed.level).toBe('deny')
    const read = await evaluateCall({ tool: 'read', args: { file_path: '.env.production' }, cwd: repo }, { env })
    expect(read.level).toBe('allow')
    const example = await evaluateCall({ tool: 'write', args: { file_path: '.env.production.example', content: 'x' }, cwd: repo }, { env })
    expect(example.level).toBe('allow')
  })

  it('appends the first problem to an ask reason and points to show for more', async () => {
    const dir = await tempDir()
    const user = join(dir, 'guard.json')
    await writeFile(user, JSON.stringify({ rules: { 'git.push.protectd': 'deny', bogus: 1 } }))
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git push origin master' }, cwd: dir },
      { env: { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') } },
    )
    expect(ev.level).toBe('ask')
    expect(ev.reason).toContain('run maestro-guard show')
    expect(ev.reason).toContain('git.push.protectd')
  })
})

describe('config files', () => {
  it('MAESTRO_GUARD_USER_CONFIG selects the user file', async () => {
    const dir = await tempDir()
    const user = join(dir, 'custom.json')
    await writeFile(user, JSON.stringify({ rules: { 'read-secret': 'deny' } }))
    const r = await loadGuardConfig({ cwd: dir, env: { MAESTRO_GUARD_USER_CONFIG: user } })
    expect(r.config.rules['read-secret']).toBe('deny')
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
    await writeFile(join(dir, '.maestro', 'guard.json'), JSON.stringify({ rules: { 'read-secret': 'deny' } }))
    expect(projectConfigPath(dir)).toBe(join(dir, '.maestro', 'guard.json'))
    expect(projectConfigTracked(dir)).toBe(false)
    const r = await loadGuardConfig({
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: join(dir, 'missing-user.json') },
    })
    expect(r.problems.some((p) => p.toLowerCase().includes('untracked'))).toBe(true)
    expect(r.config.rules['read-secret']).toBe(DEFAULT_CONFIG.rules['read-secret'])
  })

  it('applies a tracked project file on top of the user file', async () => {
    const repo = await tempDir()
    const user = join(repo, 'user.json')
    await writeFile(user, JSON.stringify({ rules: { 'read-secret': 'allow' } }))
    git(repo, 'init', '-q', '-b', 'main')
    await mkdir(join(repo, '.maestro'), { recursive: true })
    await writeFile(join(repo, '.maestro', 'guard.json'), JSON.stringify({ rules: { 'read-secret': 'ask' } }))
    git(repo, 'add', '.maestro/guard.json')
    git(repo, 'commit', '-q', '-m', 'add guard config')
    expect(projectConfigTracked(repo)).toBe(true)
    const r = await loadGuardConfig({ cwd: repo, env: { MAESTRO_GUARD_USER_CONFIG: user } })
    expect(r.config.rules['read-secret']).toBe('ask')
    expect(r.sources.rules).toBe('project')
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
