import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCli } from '../../plugins/maestro-guard/src/cli.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'guard-cli-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

describe('maestro-guard show', () => {
  it('prints the effective config, source per field and every problem as JSON', async () => {
    const dir = await tempDir()
    const user = join(dir, 'guard.json')
    await writeFile(user, JSON.stringify({
      rules: { 'secret.access': 'deny' },
      cwdContainment: { enabled: false },
    }))
    const res = await runCli(['show', '--json'], {
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
    })
    expect(res.code).toBe(0)
    const out = JSON.parse(res.stdout)
    expect(out.config.rules['secret.access']).toBe('deny')
    expect(out.sources.rules).toBe('user')
    expect(out.problems.some((p: string) => p.includes('cwdContainment'))).toBe(true)
  })

  it('prints sources and problems in human mode', async () => {
    const dir = await tempDir()
    const user = join(dir, 'guard.json')
    await writeFile(user, JSON.stringify({ rules: { 'secret.access': 'allow' }, bogus: 1 }))
    const res = await runCli(['show'], {
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
    })
    expect(res.code).toBe(0)
    expect(res.stdout).toContain('sources')
    expect(res.stdout).toContain('secret.access')
    expect(res.stdout).toContain('bogus')
  })
})

describe('maestro-guard check', () => {
  it('evaluates a protected push and prints tier, ruleId, reason and target', async () => {
    const dir = await tempDir()
    execFileSync('git', ['init', '-q', '-b', 'master'], { cwd: dir })
    const input = JSON.stringify({ tool: 'bash', args: { command: 'git push origin master' }, cwd: dir })
    const res = await runCli(['check', '--input', input], {
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: join(dir, 'missing.json'), MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
    })
    expect(res.code).toBe(0)
    const out = JSON.parse(res.stdout)
    expect(out.ruleId).toBe('git.push.protected')
    expect(out.tier).toBe('ask')
    expect(out.reason).toContain('git.push.protected')
    expect(out.target).toContain('git push origin master')
  })

  it('reads the call from stdin with --input -', async () => {
    const dir = await tempDir()
    execFileSync('git', ['init', '-q', '-b', 'master'], { cwd: dir })
    const res = await runCli(['check', '--input', '-'], {
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: join(dir, 'missing.json'), MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
      stdin: JSON.stringify({ tool: 'bash', args: { command: 'git push origin master' }, cwd: dir }),
    })
    expect(res.code).toBe(0)
    expect(JSON.parse(res.stdout).ruleId).toBe('git.push.protected')
  })
})

describe('maestro-guard migrate', () => {
  const storeDoc = {
    version: 1,
    domains: {
      guard: {
        rules: { 'git.merge.protected': null, 'fs.write.outside': 'allow', 'secret.access': 'allow' },
        protectedBranches: ['master', 'main', 'develop', 'staging', 'preprod'],
        journal: { enabled: true, retainDays: 7, retainFiles: 3, allowCounters: false },
        workingDirContainment: { enabled: true, spillReads: false },
        cwdContainment: { enabled: false },
      },
      guardBlacklist: {
        patterns: ['example-word', 'second-example'],
        placeholders: { 'example-word': 'PLACEHOLDER' },
      },
    },
  }

  it('migrates a fixture store preserving branches, tier overrides and blacklist patterns', async () => {
    const dir = await tempDir()
    const from = join(dir, 'settings.json')
    const out = join(dir, 'guard.json')
    await writeFile(from, JSON.stringify(storeDoc))
    const res = await runCli(['migrate', '--from', from], {
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: out, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
    })
    expect(res.code).toBe(0)
    const migrated = JSON.parse(await readFile(out, 'utf8'))
    expect(migrated.protectedBranches).toEqual(['master', 'main', 'develop', 'staging', 'preprod'])
    expect(migrated.rules).toEqual({ 'fs.write.outside': 'allow', 'secret.access': 'allow' })
    expect(migrated.cwdContainment).toBeUndefined()
    expect(migrated.workingDirContainment).toEqual({ enabled: true, spillReads: false })
    expect(migrated.journal).toEqual({ enabled: true, retainDays: 7, retainFiles: 3, allowCounters: false })
    expect(migrated.blacklist).toEqual({
      patterns: ['example-word', 'second-example'],
      placeholders: { 'example-word': 'PLACEHOLDER' },
    })
  })

  it('reads the store from DSH_HOME by default', async () => {
    const dir = await tempDir()
    const dshHome = join(dir, 'dsh')
    await mkdir(join(dshHome, 'dsh-maestro-config'), { recursive: true })
    await writeFile(join(dshHome, 'dsh-maestro-config', 'settings.json'), JSON.stringify(storeDoc))
    const out = join(dir, 'guard.json')
    const res = await runCli(['migrate'], {
      cwd: dir,
      env: { DSH_HOME: dshHome, MAESTRO_GUARD_USER_CONFIG: out, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
    })
    expect(res.code).toBe(0)
    expect(JSON.parse(await readFile(out, 'utf8')).protectedBranches).toContain('preprod')
  })

  it('refuses to overwrite an existing user file without --force', async () => {
    const dir = await tempDir()
    const from = join(dir, 'settings.json')
    const out = join(dir, 'guard.json')
    await writeFile(from, JSON.stringify(storeDoc))
    await writeFile(out, JSON.stringify({ sentinel: true }))
    const env = { MAESTRO_GUARD_USER_CONFIG: out, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') }
    const refused = await runCli(['migrate', '--from', from], { cwd: dir, env })
    expect(refused.code).not.toBe(0)
    expect(refused.stderr).toMatch(/exists|force/i)
    expect(JSON.parse(await readFile(out, 'utf8'))).toEqual({ sentinel: true })
    const forced = await runCli(['migrate', '--from', from, '--force'], { cwd: dir, env })
    expect(forced.code).toBe(0)
    expect(JSON.parse(await readFile(out, 'utf8')).protectedBranches).toContain('preprod')
    expect(existsSync(out)).toBe(true)
  })
})
