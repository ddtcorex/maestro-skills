import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import guardPlugin from '../../plugins/maestro-guard/src/dsh.js'
import { journalPath } from '../../plugins/maestro-guard/src/journal.js'

/**
 * `apply()` was only reachable through the live host, so the
 * fail-closed matrix lived in an unexported closure with no test: dropping the
 * `tools/pre-execute` registration, or any one of the four denial branches, left
 * the suite green. This suite drives the REAL `apply()` against a minimal fake
 * ctx and pins the actionable message of every fail-closed path rather than
 * leaving it incidental.
 *
 * The boot-time config read goes through the real in-repo store (`src/host/store`)
 * (this file does not mock it, unlike `config.test.ts`), so `DSH_HOME` points at a
 * private temp dir: an absent store resolves to the built-in defaults and the
 * journal lands there too.
 */
let home: string
let previousState: string | undefined
let previousUser: string | undefined
const originalCwd = process.cwd()
const envFor = (stateDir: string) => ({ MAESTRO_GUARD_STATE_DIR: stateDir })

beforeAll(async () => {
  previousState = process.env.MAESTRO_GUARD_STATE_DIR
  previousUser = process.env.MAESTRO_GUARD_USER_CONFIG
  home = await mkdtemp(join(tmpdir(), 'guard-apply-'))
  process.env.MAESTRO_GUARD_STATE_DIR = home
  process.env.MAESTRO_GUARD_USER_CONFIG = join(home, 'user-guard.json')
  // An execution with no agent is evaluated from process.cwd(); keep it outside
  // any checkout so this repository's .maestro/guard.json cannot decide it.
  process.chdir(home)
})

afterAll(() => {
  process.chdir(originalCwd)
  if (previousState === undefined) delete process.env.MAESTRO_GUARD_STATE_DIR
  else process.env.MAESTRO_GUARD_STATE_DIR = previousState
  if (previousUser === undefined) delete process.env.MAESTRO_GUARD_USER_CONFIG
  else process.env.MAESTRO_GUARD_USER_CONFIG = previousUser
})

interface FakeCtx {
  tools: { register(def: unknown): () => void }
  get(name: string): unknown
  on(event: string, handler: (...args: any[]) => unknown): () => void
  effect(fn: () => unknown, label?: string): () => void
}

/** The smallest ctx `apply()` needs: a tool registry, `get`, `on` and `effect`. */
function fakeCtx(approval?: unknown) {
  const listeners = new Map<string, Array<(...args: any[]) => unknown>>()
  const tools: any[] = []
  const labels: string[] = []
  const ctx: FakeCtx = {
    tools: { register: (def: unknown) => { tools.push(def); return () => {} } },
    get: (name: string) => (name === 'approval' ? approval : undefined),
    on: (event, handler) => {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
      return () => { const i = list.indexOf(handler); if (i >= 0) list.splice(i, 1) }
    },
    effect: (fn, label) => { labels.push(label ?? ''); const d = fn(); return typeof d === 'function' ? (d as () => void) : () => {} },
  }
  return { ctx, listeners, tools, labels }
}

/** Run the real `apply()` and hand back the registered pre-execute handlers. */
async function applied(approval?: unknown) {
  const fake = fakeCtx(approval)
  await (guardPlugin as any).apply(fake.ctx)
  const handlers = fake.listeners.get('tools/pre-execute') ?? []
  return { ...fake, handlers, handler: handlers[0]! }
}

const next = async () => ({ kind: 'allow' as const })
const pushCall = (agent: unknown) => ({ name: 'bash', args: { command: 'git push origin master' }, agent } as any)
const withAgent = { session: { id: 's1', header: { cwd: '/repo' } } }

/** The newest journal line, which is the decision this call just made. */
async function lastEntry(): Promise<any> {
  const lines = (await readFile(journalPath(envFor(home)), 'utf8')).trim().split('\n').filter(Boolean)
  return JSON.parse(lines[lines.length - 1] ?? '{}')
}

describe('apply() wiring', () => {
  it('denies a contract mismatch and journals no entry when the user config disables the journal', async () => {
    const quiet = await mkdtemp(join(tmpdir(), 'guard-apply-quiet-'))
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(quiet, 'user-guard.json'), JSON.stringify({ journalDays: 0 }))
    const prevState = process.env.MAESTRO_GUARD_STATE_DIR
    const prevUser = process.env.MAESTRO_GUARD_USER_CONFIG
    process.env.MAESTRO_GUARD_STATE_DIR = quiet
    process.env.MAESTRO_GUARD_USER_CONFIG = join(quiet, 'user-guard.json')
    try {
      const { handler } = await applied({ request: async () => 'allowed-once' })
      const res: any = await handler({ name: 'bash' }, next)
      expect(res.kind).toBe('deny')
      const { existsSync } = await import('node:fs')
      expect(existsSync(journalPath(envFor(quiet)))).toBe(false)
    } finally {
      process.env.MAESTRO_GUARD_STATE_DIR = prevState
      process.env.MAESTRO_GUARD_USER_CONFIG = prevUser
    }
  })

  it('registers the tools/pre-execute handler', async () => {
    const { listeners, handler } = await applied({ request: async () => 'allowed-once' })
    expect(typeof handler).toBe('function')
    expect([...listeners.keys()]).toEqual(['tools/pre-execute'])
  })

  it('registers the DSH self-kill guard as the second pre-execute handler', async () => {
    const { handlers } = await applied({ request: async () => 'allowed-once' })
    expect(handlers).toHaveLength(2)
    const selfKill = handlers[1]!
    const denied: any = await selfKill({ name: 'bash', args: { command: 'systemctl --user restart dsh-web' } }, next)
    expect(denied.kind).toBe('deny')
    expect(String(denied.reason)).toContain('dsh_web_restart')
    expect(await selfKill({ name: 'bash', args: { command: 'ls -la' } }, next)).toEqual({ kind: 'allow' })
  })

  it('lets the self-kill guard pass under MAESTRO_GUARD_DISABLED=1', async () => {
    const prev = process.env.MAESTRO_GUARD_DISABLED
    process.env.MAESTRO_GUARD_DISABLED = '1'
    try {
      const { handlers } = await applied({ request: async () => 'allowed-once' })
      expect(await handlers[1]!({ name: 'bash', args: { command: 'systemctl --user restart dsh-web' } }, next)).toEqual({ kind: 'allow' })
    } finally {
      if (prev === undefined) delete process.env.MAESTRO_GUARD_DISABLED
      else process.env.MAESTRO_GUARD_DISABLED = prev
    }
  })

  it('registers the three read-only tools and their reversible effects', async () => {
    const { tools, labels } = await applied({ request: async () => 'allowed-once' })
    expect(tools.map((t) => t.name).sort()).toEqual(['maestro_guard_stats', 'maestro_guard_status'])
    expect(labels).toContain('guard-journal-counter-flush')
    expect(labels).toContain('guard-journal-rotation')
  })
})

describe('apply() fail-closed matrix (spec §9.4)', () => {
  it('denies with the actionable message when no approval service is composed', async () => {
    const { handler } = await applied(undefined)
    const res: any = await handler(pushCall(withAgent), next)
    expect(res.kind).toBe('deny')
    expect(String(res.reason)).toMatch(/push-protected/)
    expect(String(res.reason)).toMatch(/no approval channel is available/i)
    expect(String(res.reason)).toMatch(/danger-full-access/)
    expect(await lastEntry()).toMatchObject({ rule: 'push-protected', tier: 'ask', outcome: 'unavailable' })
  })

  it('denies when the execution carries no agent, even with a service present', async () => {
    const { handler } = await applied({ request: async () => 'allowed-once' })
    const res: any = await handler(pushCall(undefined), next)
    expect(res.kind).toBe('deny')
    expect(String(res.reason)).toMatch(/no approval channel is available/i)
    expect(String(res.reason)).toMatch(/danger-full-access/)
    expect(await lastEntry()).toMatchObject({ outcome: 'unavailable' })
  })

  it('denies and journals the thrown message when request() rejects', async () => {
    const { handler } = await applied({
      request: async () => { throw new Error('approval.request() outside an open turn') },
    })
    const res: any = await handler(pushCall(withAgent), next)
    expect(res.kind).toBe('deny')
    expect(String(res.reason)).toMatch(/the approval request failed/i)
    // The deny text points at the journal, so the record must actually carry it.
    expect(String(res.reason)).toMatch(/see the guard journal/i)
    const entry = await lastEntry()
    expect(entry).toMatchObject({ tier: 'ask', outcome: 'error' })
    expect(entry.note).toContain('outside an open turn')
  })

  it("denies an approval-policy `never` session with the preset fix in the message", async () => {
    // DSH's approval service resolves `never` deterministically to `rejected`,
    // before any answerer is dispatched, so the guard observes a rejection. The
    // message must still name the fix, or a `never` session gets a bare "the
    // user rejected this" with no human anywhere in the loop.
    const { handler } = await applied({ request: async () => 'rejected' })
    const res: any = await handler(pushCall(withAgent), next)
    expect(res.kind).toBe('deny')
    expect(String(res.reason)).toMatch(/push-protected/)
    expect(String(res.reason)).toMatch(/danger-full-access/)
    expect(await lastEntry()).toMatchObject({ tier: 'ask', outcome: 'rejected' })
  })

  it('lets a granted ask run the tool and calls next()', async () => {
    const { handler } = await applied({ request: async () => 'allowed-once' })
    const res: any = await handler(pushCall(withAgent), next)
    expect(res).toEqual({ kind: 'allow' })
    expect(await lastEntry()).toMatchObject({ tier: 'ask', outcome: 'granted' })
  })
})

describe('guard apply() project settings', () => {
  it('applies the settings of the repository a command works on, not of the session directory', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'guard-apply-repo-'))
    await mkdir(join(repo, '.maestro'))
    await writeFile(join(repo, '.maestro', 'guard.json'), JSON.stringify({ branches: ['dev'] }))
    execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: repo })
    execFileSync('git', ['add', '.'], { cwd: repo })
    const { handler } = await applied()
    const call = (command: string) => handler({ name: 'bash', args: { command }, agent: { session: { header: { cwd: home } } } }, next)
    expect(await call(`git -C ${repo} push origin dev`)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('push-protected') })
    expect(await call('git push origin dev')).toEqual({ kind: 'allow' })
  })
})
