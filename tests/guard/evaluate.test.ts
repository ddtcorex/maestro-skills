import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { evaluateCall } from '../../plugins/maestro-guard/src/evaluate.js'
import { DEFAULT_CONFIG } from '../../plugins/maestro-guard/src/config.js'
import { defaultProtectedPaths } from '../../plugins/maestro-guard/src/paths.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function envWithUser(user: unknown): Promise<NodeJS.ProcessEnv> {
  const dir = await mkdtemp(join(tmpdir(), 'evaluate-'))
  dirs.push(dir)
  const userPath = join(dir, 'guard.json')
  if (user !== undefined) await writeFile(userPath, JSON.stringify(user))
  return { MAESTRO_GUARD_USER_CONFIG: userPath, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') }
}

const CREDENTIAL = defaultProtectedPaths('/home/u/.dsh')[0]
const GUARD_SETTINGS = DEFAULT_CONFIG.locked.find((p) => p.endsWith('settings.json')) ?? ''

describe('evaluateCall', () => {
  it('reports every rule matched by the command and takes the strictest level', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'gh pr merge 1 && git push origin master' }, cwd: '/repo' },
      { env: await envWithUser({}) },
    )
    expect(ev.level).toBe('ask')
    expect(ev.findings.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['merge', 'push-protected']))
  })

  it('does not let an allowed rule switch off another rule in the same command', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: `cat ${CREDENTIAL} && git push origin master` }, cwd: '/repo' },
      { env: await envWithUser({ rules: { 'read-secret': 'allow' } }) },
    )
    expect(ev.level).toBe('ask')
    expect(ev.findings.map((f) => f.ruleId)).toContain('push-protected')
  })

  it('does not let allowing protected pushes also allow a force push', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git push --force origin master' }, cwd: '/repo' },
      { env: await envWithUser({ rules: { 'push-protected': 'allow' } }) },
    )
    expect(ev.level).toBe('ask')
    expect(ev.findings.map((f) => f.ruleId)).toEqual(['push-force'])
  })

  it('keeps a guard file write a deny in a command that also merges', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: `echo x > ${GUARD_SETTINGS} && gh pr merge 1` }, cwd: '/repo' },
      { env: await envWithUser({}) },
    )
    expect(ev.level).toBe('deny')
    expect(ev.top.map((f) => f.ruleId)).toContain('locked')
  })

  it('returns allow with no finding for an ordinary command', async () => {
    const ev = await evaluateCall({ tool: 'bash', args: { command: 'ls' }, cwd: '/repo' }, { env: await envWithUser({}) })
    expect(ev.level).toBe('allow')
    expect(ev.findings).toEqual([])
  })

  it('keeps the strictest match when one rule matches twice', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'npm publish --dry-run && npm publish' }, cwd: '/repo' },
      { env: await envWithUser({}) },
    )
    expect(ev.level).toBe('ask')
  })

  it('asks for a force push of the current protected branch when force pushes are allowed', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git push --force' }, cwd: '/repo' },
      { env: await envWithUser({ rules: { 'push-force': 'allow' } }), branchOfFn: () => 'master' },
    )
    expect(ev.top.map((f) => f.ruleId)).toEqual(['push-protected'])
  })

  it('asks when a shell command reads a configured secret', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'cat /srv/app/config/keys.json' }, cwd: '/repo' },
      { env: await envWithUser({ secrets: ['/srv/app/config/keys.json'] }) },
    )
    expect(ev.top.map((f) => f.ruleId)).toEqual(['read-secret'])
  })

  it.each([
    ['R=/srv/app; git -C "$R" push origin fix/x', 'allow', []],
    ['R=/srv/app; git -C "$R" push origin --delete fix/x', 'allow', []],
    ['R=/srv/app; git -C "$R" push', 'allow', []],
    ['R=/srv/app; git -C "$R" push origin master', 'ask', ['push-protected']],
    ['B=master; git push origin $B', 'ask', ['push-protected']],
    ['F=--force; git push $F origin fix/x', 'ask', ['push-force']],
  ])('judges a push by the literal value of its variables: %s', async (command, level, rules) => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command }, cwd: '/repo' },
      { env: await envWithUser({}), branchOfFn: (dir) => (dir === '/srv/app' ? 'fix/x' : 'master') },
    )
    expect(ev.level).toBe(level)
    expect(ev.top.map((f) => f.ruleId)).toEqual(rules)
  })

  it('denies a write to a locked file named through a variable', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'F=/srv/app/lock.txt; echo x > "$F"' }, cwd: '/repo' },
      { env: await envWithUser({ locked: ['/srv/app/lock.txt'] }) },
    )
    expect(ev.level).toBe('deny')
  })
})
