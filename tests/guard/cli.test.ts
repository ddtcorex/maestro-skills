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
      rules: { 'read-secret': 'deny' },
      cwdContainment: { enabled: false },
    }))
    const res = await runCli(['show', '--json'], {
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
    })
    expect(res.code).toBe(0)
    const out = JSON.parse(res.stdout)
    expect(out.config.rules['read-secret']).toBe('deny')
    expect(out.sources.rules).toBe('user')
    expect(out.problems.some((p: string) => p.includes('cwdContainment'))).toBe(true)
  })

  it('prints sources and problems in human mode', async () => {
    const dir = await tempDir()
    const user = join(dir, 'guard.json')
    await writeFile(user, JSON.stringify({ rules: { 'read-secret': 'allow' }, bogus: 1 }))
    const res = await runCli(['show'], {
      cwd: dir,
      env: { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') },
    })
    expect(res.code).toBe(0)
    expect(res.stdout).toContain('sources')
    expect(res.stdout).toContain('read-secret')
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
    expect(out.ruleId).toBe('push-protected')
    expect(out.tier).toBe('ask')
    expect(out.reason).toContain('push-protected')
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
    expect(JSON.parse(res.stdout).ruleId).toBe('push-protected')
  })
})

describe('maestro-guard migrate', () => {
  it('prints the usage and exits 1', async () => {
    const dir = await tempDir()
    const res = await runCli(['migrate'], { cwd: dir, env: { MAESTRO_GUARD_USER_CONFIG: join(dir, 'guard.json') } })
    expect(res.code).toBe(1)
    expect(res.stderr).toContain('usage')
  })
})
