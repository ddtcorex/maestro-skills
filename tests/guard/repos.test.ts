import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { evaluateCall } from '../../plugins/maestro-guard/src/evaluate.js'
import { repoRoot } from '../../plugins/maestro-guard/src/config.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'repos-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })

async function repoAt(dir: string, guard?: unknown): Promise<void> {
  await mkdir(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'master')
  if (guard !== undefined) {
    await mkdir(join(dir, '.maestro'), { recursive: true })
    await writeFile(join(dir, '.maestro', 'guard.json'), JSON.stringify(guard))
    git(dir, 'add', '.maestro/guard.json')
    git(dir, 'commit', '-q', '-m', 'guard')
  }
}

describe('target repos', () => {
  it('reads the project file of the repository git -C names', async () => {
    const parent = await tempDir()
    const r = join(parent, 'r')
    await repoAt(r, { branches: ['dev'] })
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git -C r push origin dev' }, cwd: parent },
      { env: { MAESTRO_GUARD_USER_CONFIG: join(parent, 'missing.json') } },
    )
    expect(ev.level).toBe('ask')
  })

  it('reads the project file after cd', async () => {
    const parent = await tempDir()
    const r = join(parent, 'r')
    await repoAt(r, { branches: ['dev'] })
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'cd r && git push origin dev' }, cwd: parent },
      { env: { MAESTRO_GUARD_USER_CONFIG: join(parent, 'missing.json') } },
    )
    expect(ev.level).toBe('ask')
  })

  it('accepts a quoted git -C directory', async () => {
    const parent = await tempDir()
    const r = join(parent, 'r')
    await repoAt(r, { branches: ['dev'] })
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git -C "r" push origin dev' }, cwd: parent },
      { env: { MAESTRO_GUARD_USER_CONFIG: join(parent, 'missing.json') } },
    )
    expect(ev.level).toBe('ask')
  })

  it('does not apply r settings to another repository', async () => {
    const parent = await tempDir()
    await repoAt(join(parent, 'r'), { branches: ['dev'] })
    await repoAt(join(parent, 'other'))
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git -C other push origin dev' }, cwd: parent },
      { env: { MAESTRO_GUARD_USER_CONFIG: join(parent, 'missing.json') } },
    )
    expect(ev.level).toBe('allow')
  })

  it('reads the project file of the repository holding a file tool path', async () => {
    const parent = await tempDir()
    const r = join(parent, 'r')
    await repoAt(r, { locked: ['locked.txt'] })
    const ev = await evaluateCall(
      { tool: 'write', args: { file_path: 'r/locked.txt', content: 'x' }, cwd: parent },
      { env: { MAESTRO_GUARD_USER_CONFIG: join(parent, 'missing.json') } },
    )
    expect(ev.level).toBe('deny')
  })

  it('keeps an unreadable cd target unprovable', async () => {
    const parent = await tempDir()
    await repoAt(join(parent, 'r'), { branches: ['dev'] })
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'cd "$D" && git push' }, cwd: parent },
      { env: { MAESTRO_GUARD_USER_CONFIG: join(parent, 'missing.json') } },
    )
    expect(ev.level).toBe('ask')
  })

  it('resolves the repository root of a path', async () => {
    const repo = await tempDir()
    await repoAt(repo)
    expect(repoRoot(repo)).toBe(repo)
  })
})
