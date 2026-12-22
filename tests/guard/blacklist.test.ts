import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCli } from '../../plugins/maestro-guard/src/cli.js'
import { scanBlacklist } from '../../plugins/maestro-guard/src/blacklist.js'

const WORD = 'guard-test-word'
const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'blacklist-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

async function writeFiles(root: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel)
    await mkdir(join(abs, '..'), { recursive: true })
    await writeFile(abs, content)
  }
}

async function envFor(dir: string, patterns?: string[]) {
  const user = join(dir, 'guard.json')
  await writeFile(user, JSON.stringify(patterns ? { blacklist: patterns } : {}))
  return { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') }
}

async function writeConfig(dir: string, config: Record<string, unknown>): Promise<string> {
  const path = join(dir, 'scanner.json')
  await writeFile(path, JSON.stringify(config))
  return path
}

describe('scanBlacklist', () => {
  it('finds a generic fake word in a root and counts scanned files', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    await writeFiles(root, { 'notes.txt': `mentions ${WORD} here\n`, 'clean.txt': 'nothing here\n' })
    const res = scanBlacklist({ roots: [root], patterns: [WORD], cwd: base })
    expect(res.hits).toHaveLength(1)
    expect(res.hits[0].file).toContain('notes.txt')
    expect(res.hits[0].pattern).toBe(WORD)
    expect(res.scanned).toBeGreaterThanOrEqual(2)
  })

  it('does not scan a word outside the roots', async () => {
    const base = await tempDir()
    const inside = join(base, 'inside')
    const outside = join(base, 'outside')
    await mkdir(inside, { recursive: true })
    await mkdir(outside, { recursive: true })
    await writeFiles(inside, { 'ok.txt': 'clean\n' })
    await writeFiles(outside, { 'hit.txt': `${WORD}\n` })
    const res = scanBlacklist({ roots: [inside], patterns: [WORD], cwd: base })
    expect(res.hits).toEqual([])
  })

  it('suppresses a hit named by an allowlist entry', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    await writeFiles(root, { 'allowed.txt': `${WORD}\n` })
    const res = scanBlacklist({
      roots: [root],
      patterns: [WORD],
      allowlist: [{ file: 'allowed.txt', pat: WORD }],
      cwd: base,
    })
    expect(res.hits).toEqual([])
  })

  it('catches a fake token with the built-in secret regex', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    const fakeToken = ['ghp', '_', 'A'.repeat(30)].join('')
    await writeFiles(root, { 'secrets.txt': `token ${fakeToken}\n` })
    const res = scanBlacklist({ roots: [root], patterns: [], cwd: base })
    expect(res.hits).toHaveLength(1)
    expect(res.hits[0].pattern).toMatch(/^secret:/)
  })

  it('honours exclude dirs and files', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    await writeFiles(root, {
      'vendor/leak.txt': `${WORD}\n`,
      'pnpm-lock.yaml': `${WORD}\n`,
    })
    const res = scanBlacklist({
      roots: [root],
      patterns: [WORD],
      excludes: { dirs: ['vendor'], files: ['pnpm-lock.yaml'] },
      cwd: base,
    })
    expect(res.hits).toEqual([])
  })
})

describe('maestro-guard blacklist CLI', () => {
  it('exits 1 on a hit and names the hit', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    await writeFiles(root, { 'notes.txt': `${WORD}\n` })
    const config = await writeConfig(base, { roots: ['repo'] })
    const res = await runCli(['blacklist', '--config', config], {
      cwd: base,
      env: await envFor(base, [WORD]),
    })
    expect(res.code).toBe(1)
    expect(res.stdout).toContain('notes.txt')
    expect(res.stdout).toContain(WORD)
  })

  it('exits 0 and reports clean when no hit remains', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    await writeFiles(root, { 'notes.txt': 'clean\n' })
    const config = await writeConfig(base, { roots: ['repo', 'absent'] })
    const res = await runCli(['blacklist', '--config', config], {
      cwd: base,
      env: await envFor(base, [WORD]),
    })
    expect(res.code).toBe(0)
    expect(res.stdout).toContain('0 hits')
  })

  it('--staged scans only staged files of the invoking repo', async () => {
    const dir = await tempDir('blacklist-staged-')
    const repo = join(dir, 'repo')
    await mkdir(repo, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
    await writeFiles(repo, { 'staged.txt': `${WORD}\n`, 'unstaged.txt': `${WORD}\n` })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', 'staged.txt'], { cwd: repo })
    const config = await writeConfig(dir, { roots: [repo] })
    const res = await runCli(['blacklist', '--config', config, '--staged'], {
      cwd: repo,
      env: await envFor(dir, [WORD]),
    })
    expect(res.code).toBe(1)
    expect(res.stdout).toContain('staged.txt')
    expect(res.stdout).not.toContain('unstaged.txt')
  })

  it('matches a staged allowlist entry against the meta-root-relative path', async () => {
    const meta = await tempDir()
    const repo = join(meta, 'repo')
    await mkdir(repo, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
    await writeFiles(repo, { 'plugins/example/fake.ts': `${WORD}\n` })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', 'plugins/example/fake.ts'], { cwd: repo })
    const config = await writeConfig(meta, {
      roots: ['repo'],
      allowlist: [{ file: 'repo/plugins/example/', pat: WORD }],
    })
    const env = await envFor(meta, [WORD])
    const res = await runCli(['blacklist', '--config', config, '--staged', '--staged-cwd', repo], { cwd: meta, env })
    expect(res.code).toBe(0)
    const openConfig = await writeConfig(meta, { roots: ['repo'] })
    const openRes = await runCli(['blacklist', '--config', openConfig, '--staged', '--staged-cwd', repo], { cwd: meta, env })
    expect(openRes.code).toBe(1)
    expect(openRes.stdout).toContain('repo/plugins/example/fake.ts')
  })

  it('--suggest prints candidate slugs from recent history', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root })
    await writeFiles(root, { 'a.txt': 'clean\n' })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', 'a.txt'], { cwd: root })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'add example-secret-slug'], { cwd: root })
    const config = await writeConfig(base, { roots: ['repo'] })
    const res = await runCli(['blacklist', '--config', config, '--suggest'], {
      cwd: base,
      env: await envFor(base, [WORD]),
    })
    expect(res.code).toBe(0)
    expect(res.stdout).toContain('[suggest]')
    expect(res.stdout).toContain('example-secret-slug')
  })

  it('exits 1 and says where to add words when the owner list is empty', async () => {
    const base = await tempDir()
    const root = join(base, 'repo')
    await mkdir(root, { recursive: true })
    await writeFiles(root, { 'notes.txt': `${WORD}\n` })
    const config = await writeConfig(base, { roots: ['repo'] })
    const res = await runCli(['blacklist', '--config', config], {
      cwd: base,
      env: await envFor(base),
    })
    expect(res.code).toBe(1)
    expect(res.stderr).toContain('blacklist')
  })

  it('without --config scans tracked files of the current repository and ignores untracked ones', async () => {
    const base = await tempDir()
    const repo = join(base, 'repo')
    await mkdir(repo, { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
    await writeFiles(repo, { 'tracked.txt': `${WORD}\n`, 'untracked.txt': `${WORD}\n` })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', 'tracked.txt'], { cwd: repo })
    const res = await runCli(['blacklist'], {
      cwd: repo,
      env: await envFor(base, [WORD]),
    })
    expect(res.code).toBe(1)
    expect(res.stdout).toContain('tracked.txt')
    expect(res.stdout).not.toContain('untracked.txt')
  })

})
