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
const GUARD_SETTINGS = DEFAULT_CONFIG.guardPaths.find((p) => p.endsWith('settings.json')) ?? ''

describe('evaluateCall', () => {
  it('reports every rule matched by the command and takes the strictest level', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'gh pr merge 1 && git push origin master' }, cwd: '/repo' },
      { env: await envWithUser({}) },
    )
    expect(ev.level).toBe('ask')
    expect(ev.findings.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['git.merge.protected', 'git.push.protected']))
  })

  it('does not let an allowed rule switch off another rule in the same command', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: `cat ${CREDENTIAL} && git push origin master` }, cwd: '/repo' },
      { env: await envWithUser({ rules: { 'secret.access': 'allow' } }) },
    )
    expect(ev.level).toBe('ask')
    expect(ev.findings.map((f) => f.ruleId)).toContain('git.push.protected')
  })

  it('does not let allowing protected pushes also allow a force push', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git push --force origin master' }, cwd: '/repo' },
      { env: await envWithUser({ rules: { 'git.push.protected': 'allow' } }) },
    )
    expect(ev.level).toBe('ask')
    expect(ev.findings.map((f) => f.ruleId)).toEqual(['git.push.force'])
  })

  it('keeps a guard file write a deny in a command that also merges', async () => {
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: `echo x > ${GUARD_SETTINGS} && gh pr merge 1` }, cwd: '/repo' },
      { env: await envWithUser({}) },
    )
    expect(ev.level).toBe('deny')
    expect(ev.top.map((f) => f.ruleId)).toContain('guard.tamper')
  })

  it('returns allow with no finding for an ordinary command', async () => {
    const ev = await evaluateCall({ tool: 'bash', args: { command: 'ls' }, cwd: '/repo' }, { env: await envWithUser({}) })
    expect(ev.level).toBe('allow')
    expect(ev.findings).toEqual([])
  })
})
