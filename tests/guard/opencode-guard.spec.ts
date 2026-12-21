import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import opencodePlugin, { evaluatePermission } from '../../src/opencode.js'

const dirs: string[] = []
const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  saveEnv()
})

function saveEnv() {
  for (const key of ['MAESTRO_GUARD_USER_CONFIG', 'MAESTRO_GUARD_STATE_DIR']) {
    saved[key] = process.env[key]
  }
}

afterEach(async () => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'opencode-guard-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

interface EvalInput {
  sessionID?: string
  action: string
  resources?: string[]
  effect?: string
  message?: string
}

function mockCtx(options: Record<string, unknown> = {}, locationDir?: string) {
  const hooks: Array<{ name: string; callback: (input: EvalInput) => Promise<void> | void }> = []
  const ctx = {
    options,
    location: locationDir ? { directory: locationDir } : undefined,
    skill: { transform: vi.fn(async (cb: (e: { add: (s: unknown) => void }) => void) => { cb({ add: () => {} }); return { dispose: async () => {} } }) },
    session: { hook: vi.fn() },
    permission: {
      hook: vi.fn(async (name: string, callback: (input: EvalInput) => Promise<void> | void) => {
        hooks.push({ name, callback })
        return { dispose: async () => {} }
      }),
    },
    logger: { warn: vi.fn() },
  }
  return { ctx, hooks }
}

async function setupEnv(userConfig?: unknown) {
  const dir = await tempDir()
  const user = join(dir, 'guard.json')
  if (userConfig !== undefined) await writeFile(user, JSON.stringify(userConfig))
  process.env.MAESTRO_GUARD_USER_CONFIG = user
  process.env.MAESTRO_GUARD_STATE_DIR = join(dir, 'state')
  return { dir, stateDir: join(dir, 'state') }
}

describe('OpenCode guard permission hook', () => {
  it('registers an evaluate hook that asks for a protected push and journals it', async () => {
    const { stateDir } = await setupEnv()
    const { ctx, hooks } = mockCtx({}, await tempDir())
    await opencodePlugin.setup(ctx as never)
    expect(hooks.map((h) => h.name)).toEqual(['evaluate'])
    const input: EvalInput = {
      sessionID: 's1',
      action: 'shell',
      resources: ['git push origin master'],
      effect: 'allow',
    }
    await hooks[0].callback(input)
    expect(input.effect).toBe('ask')
    expect(input.message).toContain('git.push.protected')
    const entry = JSON.parse((await readFile(join(stateDir, 'journal.jsonl'), 'utf8')).trim())
    expect(entry).toMatchObject({ surface: 'opencode', rule: 'git.push.protected', tier: 'ask' })
  })

  it('sets deny for a rule configured at deny', async () => {
    const { stateDir } = await setupEnv({ rules: { 'git.push.protected': 'deny' } })
    const { ctx, hooks } = mockCtx({}, await tempDir())
    await opencodePlugin.setup(ctx as never)
    const input: EvalInput = { sessionID: 's1', action: 'shell', resources: ['git push origin master'], effect: 'allow' }
    await hooks[0].callback(input)
    expect(input.effect).toBe('deny')
    expect(input.message).toContain('git.push.protected')
    const entry = JSON.parse((await readFile(join(stateDir, 'journal.jsonl'), 'utf8')).trim())
    expect(entry).toMatchObject({ surface: 'opencode', rule: 'git.push.protected', tier: 'deny', outcome: 'denied' })
  })

  it('never lowers an existing deny', async () => {
    await setupEnv()
    const { ctx, hooks } = mockCtx({}, await tempDir())
    await opencodePlugin.setup(ctx as never)
    const input: EvalInput = { sessionID: 's1', action: 'shell', resources: ['git push origin master'], effect: 'deny', message: 'already denied' }
    await hooks[0].callback(input)
    expect(input.effect).toBe('deny')
    expect(input.message).toBe('already denied')
  })

  it('leaves a journal-tier call unchanged and records it', async () => {
    const { stateDir } = await setupEnv()
    const { ctx, hooks } = mockCtx({}, await tempDir())
    await opencodePlugin.setup(ctx as never)
    const input: EvalInput = { sessionID: 's1', action: 'shell', resources: ['gh pr merge 5 --squash'], effect: 'allow' }
    await hooks[0].callback(input)
    expect(input.effect).toBe('allow')
    const entry = JSON.parse((await readFile(join(stateDir, 'journal.jsonl'), 'utf8')).trim())
    expect(entry).toMatchObject({ surface: 'opencode', rule: 'git.merge.protected', tier: 'journal', outcome: 'passed' })
  })

  it('ignores non-shell actions', async () => {
    await setupEnv({ rules: { 'git.push.protected': 'deny' } })
    const { ctx, hooks } = mockCtx({}, await tempDir())
    await opencodePlugin.setup(ctx as never)
    const input: EvalInput = { sessionID: 's1', action: 'edit', resources: ['git push origin master'], effect: 'allow' }
    await hooks[0].callback(input)
    expect(input.effect).toBe('allow')
  })

  it('lets every call through when MAESTRO_GUARD_DISABLED=1', async () => {
    await setupEnv({ rules: { 'git.push.protected': 'deny' } })
    process.env.MAESTRO_GUARD_DISABLED = '1'
    try {
      const { ctx, hooks } = mockCtx({}, await tempDir())
      await opencodePlugin.setup(ctx as never)
      const input: EvalInput = { sessionID: 's1', action: 'shell', resources: ['git push origin master'], effect: 'allow' }
      await hooks[0].callback(input)
      expect(input.effect).toBe('allow')
    } finally {
      delete process.env.MAESTRO_GUARD_DISABLED
    }
  })

  it('denies a malformed shell payload instead of failing open', async () => {
    const { dir } = await setupEnv({ rules: { 'git.push.protected': 'deny' } })
    const missing: any = { action: 'shell', effect: 'allow' }
    await evaluatePermission(missing, { cwd: dir, env: process.env })
    expect(missing.effect).toBe('deny')
    expect(missing.message).toContain('contract-mismatch')

    const stringResources: any = { action: 'shell', resources: 'git push origin master', effect: 'allow' }
    await evaluatePermission(stringResources, { cwd: dir, env: process.env })
    expect(stringResources.effect).toBe('deny')

    await expect(evaluatePermission(null as any, { cwd: dir, env: process.env })).resolves.toBeUndefined()
  })

  it('takes the working directory from ctx.location.directory', async () => {
    const repo = await tempDir('opencode-repo-')
    execFileSync('git', ['init', '-q', '-b', 'master'], { cwd: repo })
    await mkdir(join(repo, '.maestro'), { recursive: true })
    await writeFile(join(repo, '.maestro', 'guard.json'), JSON.stringify({ rules: { 'git.push.protected': 'deny' } }))
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.maestro/guard.json'], { cwd: repo })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'guard'], { cwd: repo })
    await setupEnv()
    const { ctx, hooks } = mockCtx({}, repo)
    await opencodePlugin.setup(ctx as never)
    const input: EvalInput = { sessionID: 's1', action: 'shell', resources: ['git push origin master'], effect: 'allow' }
    await hooks[0].callback(input)
    expect(input.effect).toBe('deny')
  })

})
