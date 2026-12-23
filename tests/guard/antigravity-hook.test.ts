import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAntigravityHook } from '../../plugins/maestro-guard/src/antigravity-hook.js'
import { loadGuardConfig } from '../../plugins/maestro-guard/src/config.js'
import type { ClassifyContext, Verdict } from '../../plugins/maestro-guard/src/rules.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function setup(userConfig: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'antigravity-hook-'))
  dirs.push(dir)
  const user = join(dir, 'guard.json')
  await writeFile(user, JSON.stringify(userConfig))
  const env = { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') }
  const run = (name: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    runAntigravityHook(JSON.stringify({
      toolCall: { id: 'call-1', name, args },
      conversationId: 'conv-1',
      cwd: dir,
      ...extra,
    }), { env })
  const journal = async () => {
    const text = await readFile(join(dir, 'state', 'journal.jsonl'), 'utf8').catch(() => '')
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line))
  }
  return { dir, env, run, journal }
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })

describe('Antigravity guard hook', () => {
  it('denies a push to a repository with an unverified verify list', async () => {
    const t = await setup()
    git(t.dir, 'init', '-q', '-b', 'master')
    await mkdir(join(t.dir, '.maestro'), { recursive: true })
    await writeFile(join(t.dir, '.maestro', 'guard.json'), JSON.stringify({ verify: ['true'] }))
    git(t.dir, 'add', '.maestro/guard.json')
    git(t.dir, 'commit', '-q', '-m', 'init')
    const parsed = JSON.parse(await t.run('run_command', { CommandLine: 'git push origin master' }))
    expect(parsed.decision).toBe('deny')
    expect(parsed.reason).toContain('push-unverified')
  })

  it('turns an ask rule into force_ask', async () => {
    const t = await setup()
    git(t.dir, 'init', '-q', '-b', 'master')
    const parsed = JSON.parse(await t.run('run_command', { CommandLine: 'git push origin master' }))
    expect(parsed.decision).toBe('force_ask')
    expect(parsed.reason).toContain('push-protected')
  })

  it('answers {} for an ordinary command', async () => {
    const t = await setup()
    expect(await t.run('run_command', { CommandLine: 'echo ok' })).toBe('{}\n')
  })

  it('answers {} for a log rule and journals it', async () => {
    const t = await setup()
    expect(await t.run('run_command', { CommandLine: 'gh pr merge 1' })).toBe('{}\n')
    const lines = await t.journal()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ surface: 'antigravity', rule: 'merge', tier: 'log', outcome: 'passed' })
  })

  it('guards the file tools', async () => {
    const t = await setup()
    const locked = join(t.dir, 'locked.txt')
    const secret = join(t.dir, 'creds')
    await writeFile(join(t.dir, 'guard.json'), JSON.stringify({ locked: [locked], secrets: [secret] }))
    const lockedWrite = JSON.parse(await t.run('write_file', { Path: locked, Content: 'x' }))
    expect(lockedWrite.decision).toBe('deny')
    expect(lockedWrite.reason).toContain('locked')
    const lockedEdit = JSON.parse(await t.run('edit_file', { Path: locked, Target: 'a', Replacement: 'b' }))
    expect(lockedEdit.decision).toBe('deny')
    expect(lockedEdit.reason).toContain('locked')
    const readSecret = JSON.parse(await t.run('read_file', { Path: secret }))
    expect(readSecret.decision).toBe('force_ask')
    expect(readSecret.reason).toContain('read-secret')
  })

  it('asks about a read in the Antigravity credential directory', async () => {
    const t = await setup()
    const parsed = JSON.parse(await t.run('read_file', { Path: join(homedir(), '.config', 'antigravity', 'auth.json') }))
    expect(parsed.decision).toBe('force_ask')
    expect(parsed.reason).toContain('read-secret')
  })

  it('denies what it cannot read', async () => {
    const t = await setup()
    const cases = [
      '{ not json',
      JSON.stringify({ cwd: t.dir }),
      JSON.stringify({ toolCall: { name: 'run_command', args: {} }, cwd: t.dir }),
      JSON.stringify({ toolCall: { name: 'write_file', args: {} }, cwd: t.dir }),
      JSON.stringify({ toolCall: { name: 'web_search', args: {} }, cwd: t.dir }),
    ]
    for (const raw of cases) {
      const parsed = JSON.parse(await runAntigravityHook(raw, { env: t.env }))
      expect(parsed.decision).toBe('deny')
      expect(parsed.reason).toContain('contract-mismatch')
    }
    expect(await t.journal()).toContainEqual(expect.objectContaining({ surface: 'antigravity', rule: 'contract-mismatch' }))
  })

  it('gives up before the hook timeout', async () => {
    const t = await setup()
    const slow = (() => {
      const end = Date.now() + 50
      while (Date.now() < end) {
        // busy-wait like a slow synchronous check
      }
      return { ruleId: '', tier: 'allow', target: '' } as Verdict
    }) as (ctx: ClassifyContext) => Verdict
    const out = await runAntigravityHook(
      JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'echo ok' } }, cwd: t.dir }),
      { env: t.env, deadlineMs: 1, classifyFn: slow },
    )
    expect(JSON.parse(out).decision).toBe('deny')
  })

  it('does not journal after the deadline', async () => {
    const t = await setup()
    const slow = (() => {
      const end = Date.now() + 50
      while (Date.now() < end) {
        // busy-wait like a slow synchronous check
      }
      return { ruleId: '', tier: 'allow', target: '' } as Verdict
    }) as (ctx: ClassifyContext) => Verdict
    const out = await runAntigravityHook(
      JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'echo ok' } }, cwd: t.dir }),
      { env: t.env, deadlineMs: 1, classifyFn: slow },
    )
    expect(JSON.parse(out).decision).toBe('deny')
    expect(await t.journal()).toEqual([])
  })

  it('does nothing when the guard is disabled', async () => {
    const t = await setup()
    const out = await runAntigravityHook('{ not json', { env: { ...t.env, MAESTRO_GUARD_DISABLED: '1' } })
    expect(out).toBe('{}\n')
  })

  it('locks its own switches', async () => {
    const t = await setup()
    const pluginsJson = join(homedir(), '.gemini', 'config', 'plugins.json')
    expect(JSON.parse(await t.run('write_file', { Path: pluginsJson, Content: '{}' })).decision).toBe('deny')
    expect(JSON.parse(await t.run('write_file', { Path: '.agents/hooks.json', Content: '{}' })).decision).toBe('deny')
  })

  it('uses a run_command Cwd when it is a string', async () => {
    const t = await setup()
    const sub = join(t.dir, 'sub')
    await mkdir(sub, { recursive: true })
    git(t.dir, 'init', '-q', '-b', 'master')
    const parsed = JSON.parse(await t.run('run_command', { CommandLine: 'git push origin master', Cwd: t.dir }, { cwd: sub }))
    expect(parsed.decision).toBe('force_ask')
    expect(parsed.reason).toContain('push-protected')
  })

  it('adds Antigravity secrets and locked paths for its surface', async () => {
    const { config } = await loadGuardConfig({ surface: 'antigravity', env: {} })
    expect(config.secrets).toContain(join(homedir(), '.config', 'antigravity'))
    for (const p of [
      join(homedir(), '.gemini', 'config', 'plugins.json'),
      join(homedir(), '.gemini', 'config', 'hooks.json'),
      join(homedir(), '.gemini', 'config', 'config.json'),
      join(homedir(), '.gemini', 'config', 'plugins'),
      '.agents/hooks.json',
      '.agents/plugins.json',
      '.agents/plugins',
    ]) expect(config.locked).toContain(p)
  })
})
