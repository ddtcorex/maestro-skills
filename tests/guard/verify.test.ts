import { describe, it, expect, afterEach, vi } from 'vitest'
import { chmod, mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { execFileSync, spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readReceipt, receiptDir, runVerify } from '../../plugins/maestro-guard/src/verify.js'
import { runCli } from '../../plugins/maestro-guard/src/cli.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'verify-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim()

async function makeRepo(steps: string[] | unknown, files: Record<string, string> = {}): Promise<string> {
  const repo = await tempDir()
  git(repo, 'init', '-q', '-b', 'main')
  await mkdir(join(repo, '.maestro'), { recursive: true })
  await writeFile(join(repo, '.maestro', 'guard.json'), JSON.stringify({ verify: steps }))
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(join(repo, rel, '..'), { recursive: true })
    await writeFile(join(repo, rel), content)
  }
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'init')
  return repo
}

function runner() {
  const lines: string[] = []
  return { lines, print: (l: string) => lines.push(l) }
}

async function run(repo: string, opts: { timeoutMs?: number } = {}) {
  const out = runner()
  const code = await runVerify(repo, { env: { ...process.env, MAESTRO_GUARD_USER_CONFIG: join(repo, 'no-user.json') }, print: out.print, ...opts })
  return { code, lines: out.lines, output: out.lines.join('\n') }
}

describe('maestro-guard verify', () => {
  it('writes one receipt named by HEAD^{tree} for two passing steps', async () => {
    const repo = await makeRepo(['echo one', 'echo two'])
    const { code } = await run(repo)
    expect(code).toBe(0)
    const tree = git(repo, 'rev-parse', 'HEAD^{tree}')
    const files = (await readdir(receiptDir(repo))).filter((f) => f.endsWith('.json'))
    expect(files).toEqual([`${tree}.json`])
    const receipt = JSON.parse(await readFile(join(receiptDir(repo), `${tree}.json`), 'utf8'))
    expect(receipt).toMatchObject({ version: 1, tree })
    expect(receipt.steps.map((s: any) => s.run)).toEqual(['echo one', 'echo two'])
    expect(receipt.steps.every((s: any) => typeof s.ms === 'number')).toBe(true)
  })

  it('fails on the second step, writes no receipt, skips the third and prints the tail', async () => {
    const repo = await makeRepo(['echo one', 'echo boom-line >&2; exit 3', 'touch third'])
    const { code, output } = await run(repo)
    expect(code).toBe(1)
    expect(await readdir(receiptDir(repo)).catch(() => [])).not.toContain(`${git(repo, 'rev-parse', 'HEAD^{tree}')}.json`)
    await expect(readFile(join(repo, 'third'), 'utf8')).rejects.toThrow()
    expect(output).toContain('boom-line')
  })

  it('refuses an untracked file but runs with an ignored file present', async () => {
    const repo = await makeRepo(['true'], { '.gitignore': 'ignored.txt\n' })
    await writeFile(join(repo, 'untracked.txt'), 'x')
    expect((await run(repo)).code).toBe(2)
    await rm(join(repo, 'untracked.txt'))
    await writeFile(join(repo, 'ignored.txt'), 'x')
    expect((await run(repo)).code).toBe(0)
  })

  it('fails when a step edits a tracked file or commits', async () => {
    const dirtying = await makeRepo(['echo changed >> tracked.txt'], { 'tracked.txt': 'base\n' })
    expect((await run(dirtying)).code).toBe(1)
    const committing = await makeRepo(['git -c user.name=t -c user.email=t@t commit -q --allow-empty -m step'])
    expect((await run(committing)).code).toBe(1)
  })

  it('reports a pass after amend and not after a content change', async () => {
    const repo = await makeRepo(['true'], { 'app.txt': 'v1\n' })
    expect((await run(repo)).code).toBe(0)
    git(repo, 'commit', '-q', '--amend', '-m', 'reworded')
    const status = await runCli(['verify', '--status'], { cwd: repo, env: { MAESTRO_GUARD_USER_CONFIG: join(repo, 'none.json') } })
    expect(status.code).toBe(0)
    expect(status.stdout).toMatch(/pass/)
    expect(status.stdout).not.toMatch(/no pass/)
    await writeFile(join(repo, 'app.txt'), 'v2\n')
    git(repo, 'add', 'app.txt')
    git(repo, 'commit', '-q', '-m', 'change')
    const changed = await runCli(['verify', '--status'], { cwd: repo, env: { MAESTRO_GUARD_USER_CONFIG: join(repo, 'none.json') } })
    expect(changed.stdout).toMatch(/no pass/)
    expect(changed.code).toBe(1)
  })

  it('kills a step that outlives timeoutMs and leaves no child process', async () => {
    const repo = await makeRepo(['echo $$ > step.pid; sleep 30'])
    const pidFile = join(repo, 'step.pid')
    // The step runs in the repo and writes an untracked file, which fails the
    // run anyway; the point here is the timeout returning promptly.
    const started = Date.now()
    const { code } = await run(repo, { timeoutMs: 150 })
    expect(code).toBe(1)
    expect(Date.now() - started).toBeLessThan(5000)
    const pid = Number(await readFile(pidFile, 'utf8').catch(() => '0'))
    if (pid > 0) {
      await new Promise((r) => setTimeout(r, 100))
      expect(() => process.kill(pid, 0)).toThrow()
    }
  })

  it('a second worktree sees the receipt', async () => {
    const repo = await makeRepo(['true'])
    expect((await run(repo)).code).toBe(0)
    const tree = git(repo, 'rev-parse', 'HEAD^{tree}')
    const parent = await tempDir('verify-wt-')
    git(repo, 'worktree', 'add', '-q', join(parent, 'wt'), '-b', 'wt')
    expect(readReceipt(join(parent, 'wt'), tree, ['true'])).toBeDefined()
  })

  it('prunes the oldest receipt when a 51st is written', async () => {
    const repo = await makeRepo(['true'])
    const dir = receiptDir(repo)
    await mkdir(dir, { recursive: true })
    const base = Date.parse('2026-01-01T00:00:00Z')
    for (let i = 0; i < 50; i++) {
      const p = join(dir, `old-${String(i).padStart(2, '0')}.json`)
      await writeFile(p, JSON.stringify({ version: 1, tree: `old-${i}`, commit: 'x', at: new Date(base + i * 1000).toISOString(), steps: [] }))
      await utimes(p, new Date(base + i * 1000), new Date(base + i * 1000))
    }
    expect((await run(repo)).code).toBe(0)
    const files = (await readdir(dir)).filter((f) => f.endsWith('.json'))
    expect(files).toHaveLength(50)
    expect(files).not.toContain('old-00.json')
  })

  it('makes the plugin bin directory first on PATH for steps', async () => {
    const repo = await makeRepo(['command -v maestro-guard > found.txt'])
    // found.txt is written in the repo and leaves the tree dirty; use an
    // absolute path outside the repository instead.
    const target = join(await tempDir('verify-bin-'), 'found.txt')
    await writeFile(join(repo, '.maestro', 'guard.json'), JSON.stringify({ verify: [`command -v maestro-guard > ${target}`] }))
    git(repo, 'add', '.maestro/guard.json')
    git(repo, 'commit', '-q', '-m', 'path step')
    expect((await run(repo)).code).toBe(0)
    expect((await readFile(target, 'utf8')).trim()).toContain(join('maestro-guard', 'bin', 'maestro-guard'))
  })

  it('returns 2 with no verify setting and with an invalid one', async () => {
    const none = await makeRepo(undefined)
    expect((await run(none)).code).toBe(2)
    const bad = await makeRepo('make test')
    expect((await run(bad)).code).toBe(2)
  })

  it('readReceipt rejects a receipt whose steps differ', async () => {
    const repo = await makeRepo(['true'])
    const tree = git(repo, 'rev-parse', 'HEAD^{tree}')
    await mkdir(receiptDir(repo), { recursive: true })
    await writeFile(
      join(receiptDir(repo), `${tree}.json`),
      JSON.stringify({ version: 1, tree, commit: 'x', at: new Date().toISOString(), steps: [{ run: 'true', ms: 1 }] }),
    )
    expect(readReceipt(repo, tree, ['true'])).toBeDefined()
    expect(readReceipt(repo, tree, ['false'])).toBeUndefined()
  })

  it('does not wait for a background process a step leaves behind', async () => {
    const repo = await makeRepo(['setsid sleep 4 & echo done'])
    const started = Date.now()
    expect((await run(repo)).code).toBe(0)
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('prints each step while it runs, and stops the step when it is itself stopped', async () => {
    const repo = await makeRepo(['echo $$ > .git/step.pid; sleep 30'])
    const cli = fileURLToPath(new URL('../../plugins/maestro-guard/bin/maestro-guard', import.meta.url))
    const child = spawn(cli, ['verify'], { cwd: repo })
    let out = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    const exited = new Promise((r) => child.on('exit', r))
    await vi.waitFor(async () => expect(await readFile(join(repo, '.git', 'step.pid'), 'utf8')).toMatch(/\d/), 4000)
    expect(out).toContain('sleep 30: running')
    child.kill('SIGTERM')
    await exited
    const pid = Number(await readFile(join(repo, '.git', 'step.pid'), 'utf8'))
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 2000)
  })
})
