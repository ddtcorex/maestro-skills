import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadGuardConfig } from '../../plugins/maestro-guard/src/config.js'
import { evaluateCall } from '../../plugins/maestro-guard/src/evaluate.js'
import { checkPushes } from '../../plugins/maestro-guard/src/push-check.js'
import { parseCommand, unwrapSegments } from '../../plugins/maestro-guard/src/parse.js'
import { runVerify } from '../../plugins/maestro-guard/src/verify.js'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'push-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim()

interface Fixture {
  base: string
  repo: string
  env: NodeJS.ProcessEnv
}

async function writeGuard(repo: string, guard: unknown): Promise<void> {
  await mkdir(join(repo, '.maestro'), { recursive: true })
  await writeFile(join(repo, '.maestro', 'guard.json'), JSON.stringify(guard))
}

/** Repo on branch f over master, with a bare remote and origin/master fetched. */
async function fixture(opts: { baseGuard?: unknown; branchGuard?: unknown; extraCommit?: boolean } = {}): Promise<Fixture> {
  const base = await tempDir()
  const remote = join(base, 'remote.git')
  git(base, 'init', '--bare', '-q', remote)
  const repo = join(base, 'r')
  await mkdir(repo, { recursive: true })
  git(repo, 'init', '-q', '-b', 'master')
  if (opts.baseGuard !== undefined) await writeGuard(repo, opts.baseGuard)
  await writeFile(join(repo, 'app.txt'), 'base\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'base')
  git(repo, 'remote', 'add', 'origin', remote)
  git(repo, 'push', '-q', '-u', 'origin', 'master')
  git(repo, 'checkout', '-q', '-b', 'f')
  if (opts.branchGuard !== undefined) await writeGuard(repo, opts.branchGuard)
  await writeFile(join(repo, 'app.txt'), 'branch\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'feature')
  return {
    base,
    repo,
    env: { ...process.env, MAESTRO_GUARD_USER_CONFIG: join(base, 'no-user.json'), MAESTRO_GUARD_STATE_DIR: join(base, 'state') },
  }
}

async function check(f: Fixture, command: string, extraEnv: NodeJS.ProcessEnv = {}) {
  return evaluateCall({ tool: 'bash', args: { command }, cwd: f.repo }, { env: { ...f.env, ...extraEnv } })
}

async function verifyNow(repo: string, env: NodeJS.ProcessEnv): Promise<void> {
  const code = await runVerify(repo, { env, print: () => {} })
  expect(code).toBe(0)
}

function remoteHead(repo: string, branch: string): string | undefined {
  try {
    return git(repo, 'rev-parse', `refs/remotes/origin/${branch}`)
  } catch {
    return undefined
  }
}

const VERIFY = { verify: ['true'] }

describe('push-unverified', () => {
  it('denies an unverified push with the verify command to run', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const ev = await check(f, 'git push origin f')
    expect(ev.level).toBe('deny')
    expect(ev.top.map((v) => v.ruleId)).toContain('push-unverified')
    expect(ev.reason).toContain('maestro-guard verify')
    expect(ev.reason).toMatch(/run: cd .+ && .+bin\/maestro-guard verify/)
  })

  it('denies a push crowded with --no-verify', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    expect((await check(f, 'git push --no-verify origin f')).level).toBe('deny')
  })

  it('denies a push from the parent directory with git -C', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git -C r push origin f' }, cwd: f.base },
      { env: f.env },
    )
    expect(ev.level).toBe('deny')
  })

  it('allows a push after verify', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    expect((await check(f, 'git push origin f')).level).toBe('allow')
  })

  it('allows explicit refspec and HEAD pushes after verify', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    expect((await check(f, 'git push origin f:g')).level).toBe('allow')
    expect((await check(f, 'git push origin HEAD')).level).toBe('allow')
  })

  it('denies pushing another unverified branch when only HEAD has a receipt', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    git(f.repo, 'checkout', '-q', '-b', 'other')
    await writeFile(join(f.repo, 'app.txt'), 'other\n')
    git(f.repo, 'add', 'app.txt')
    git(f.repo, 'commit', '-q', '-m', 'other')
    git(f.repo, 'checkout', '-q', 'f')
    await verifyNow(f.repo, f.env)
    const ev = await check(f, 'git push origin other')
    expect(ev.level).toBe('deny')
    expect(ev.top.map((v) => v.ruleId)).toContain('push-unverified')
  })

  it('asks for a release tag on a verified tree', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    git(f.repo, 'tag', 'v1.2.3')
    await verifyNow(f.repo, f.env)
    const ev = await check(f, 'git push origin v1.2.3')
    expect(ev.level).toBe('ask')
    expect(ev.findings.map((v) => v.ruleId)).toEqual(['release'])
  })

  it('asks for a force push to a verified branch and denies an unverified one', async () => {
    const verified = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(verified.repo, verified.env)
    expect((await check(verified, 'git push --force origin f')).level).toBe('ask')
    const unverified = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const ev = await check(unverified, 'git push --force origin f')
    expect(ev.level).toBe('deny')
    expect(ev.top.map((v) => v.ruleId)).toContain('push-unverified')
  })

  it('does not raise push-unverified for branch or tag deletion', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    for (const command of ['git push origin --delete f', 'git push origin :f']) {
      const ev = await check(f, command)
      expect(ev.findings.map((v) => v.ruleId), command).not.toContain('push-unverified')
    }
  })

  it('denies an unreadable push target and asks for an explicit refspec', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    for (const command of ['git push --all', 'git push origin "$B"']) {
      const ev = await check(f, command)
      expect(ev.level, command).toBe('deny')
      expect(ev.reason, command).toContain('explicit refspec')
    }
  })

  it('denies a command that changes git state before pushing', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    const ev = await check(f, 'git commit --allow-empty -m x && git push origin f')
    expect(ev.level).toBe('deny')
    expect(ev.reason).toMatch(/separate/)
  })

  it('allows a read-only git command before a verified push', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    expect((await check(f, 'git status && git push origin f')).level).toBe('allow')
  })

  it('asks when the verify steps changed against the base and the tree has a receipt', async () => {
    const changed = { verify: ['true', 'echo changed'] }
    const f = await fixture({ baseGuard: VERIFY, branchGuard: changed })
    await verifyNow(f.repo, f.env)
    const ev = await check(f, 'git push origin f')
    expect(ev.level).toBe('ask')
    expect(ev.top.map((v) => v.ruleId)).toContain('push-unverified')
  })

  it('asks when the guard file was deleted on the branch', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    git(f.repo, 'rm', '-q', '.maestro/guard.json')
    git(f.repo, 'commit', '-q', '-m', 'drop guard')
    const ev = await check(f, 'git push origin f')
    expect(ev.level).toBe('ask')
    expect(ev.top.map((v) => v.ruleId)).toContain('push-unverified')
  })

  it('allows when the base has no verify and the tree has a receipt', async () => {
    const f = await fixture({ branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    expect((await check(f, 'git push origin f')).level).toBe('allow')
  })

  it('denies an invalid verify setting and names the error', async () => {
    const f = await fixture({ baseGuard: { verify: 'x' }, branchGuard: { verify: 'x' } })
    const ev = await check(f, 'git push origin f')
    expect(ev.level).toBe('deny')
    expect(ev.reason).toContain('verify')
  })

  it('allows a push in a repository without verify', async () => {
    const f = await fixture({})
    expect((await check(f, 'git push origin f')).level).toBe('allow')
  })

  it('allows an unverified push when the owner sets push-unverified to allow', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const user = join(f.base, 'user.json')
    await writeFile(user, JSON.stringify({ rules: { 'push-unverified': 'allow' } }))
    expect((await check(f, 'git push origin f', { MAESTRO_GUARD_USER_CONFIG: user })).level).toBe('allow')
  })

  it('denies any command that writes into the receipt directory as locked', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    for (const command of ['rm -rf .git/maestro-verify', 'echo x > .git/maestro-verify/a.json']) {
      const ev = await check(f, command)
      expect(ev.level, command).toBe('deny')
      expect(ev.top.map((v) => v.ruleId), command).toContain('locked')
    }
  })

  it('denies a push with no refspec when push.default is matching', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    git(f.repo, 'config', 'push.default', 'matching')
    const ev = await check(f, 'git push origin')
    expect(ev.level).toBe('deny')
    expect(ev.reason).toContain('explicit refspec')
  })

  it('denies a push with no refspec when remote.<name>.push is set', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    git(f.repo, 'config', 'remote.origin.push', 'refs/heads/f:refs/heads/f')
    const ev = await check(f, 'git push origin')
    expect(ev.level).toBe('deny')
    expect(ev.reason).toContain('explicit refspec')
  })

  it('makes no git call for an ordinary command', async () => {
    const bin = await tempDir('push-fakebin-')
    const marker = join(bin, 'called')
    await writeFile(join(bin, 'git'), `#!/bin/sh\ntouch ${marker}\nexit 1\n`)
    execFileSync('chmod', ['+x', join(bin, 'git')])
    const prev = process.env.PATH
    process.env.PATH = `${bin}:${prev ?? ''}`
    try {
      const segs = unwrapSegments(parseCommand('ls -la'))
      expect(checkPushes(segs, ['/tmp'])).toEqual([])
      expect(existsSync(marker)).toBe(false)
    } finally {
      process.env.PATH = prev
    }
  })

  it('keeps the verified push check under two seconds', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    const started = Date.now()
    expect((await check(f, 'git push origin f')).level).toBe('allow')
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('checks HEAD when a push names a remote with no refspec', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    expect((await check(f, 'git push origin')).level).toBe('deny')
    await verifyNow(f.repo, f.env)
    expect((await check(f, 'git push origin')).level).toBe('allow')
    expect(remoteHead(f.repo, 'f')).toBeUndefined()
  })

  it.each([
    'git commit --allow-empty -m x && git push origin f',
    'git push origin "$B"',
    'git push --all',
    'git push --tags',
    'timeout 60 git push origin f',
  ])('says nothing in a repository without verify: %s', async (command) => {
    const f = await fixture()
    expect((await check(f, command)).findings.map((v) => v.ruleId)).not.toContain('push-unverified')
  })

  it.each(['timeout 60 git push origin f', '(git push origin f)'])(
    'denies a push it cannot resolve in a repository with verify: %s',
    async (command) => {
      const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
      expect((await check(f, command)).top.map((v) => v.ruleId)).toEqual(['push-unverified'])
    },
  )

  it('follows every -C of one git command', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const ev = await evaluateCall(
      { tool: 'bash', args: { command: 'git -C / -C r push origin f'.replace('/', f.base) }, cwd: '/' },
      { env: f.env },
    )
    expect(ev.level).toBe('deny')
  })

  it('asks when the repository of a push is a variable', async () => {
    const f = await fixture()
    expect((await check(f, 'git -C "$R" push origin f')).level).toBe('ask')
  })

  it('denies when git cannot read the pushed settings', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
    const bin = join(f.base, 'bin')
    await mkdir(bin)
    await writeFile(join(bin, 'git'), `#!/bin/sh\n[ "$1" = show ] && kill -9 $$\nexec ${real} "$@"\n`, { mode: 0o755 })
    const path = process.env.PATH
    process.env.PATH = `${bin}:${path}`
    try {
      expect((await check(f, 'git push origin f')).level).toBe('deny')
    } finally {
      process.env.PATH = path
    }
  })

  it('applies to a repository named through a literal variable', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const push = { tool: 'bash', args: { command: `R=${f.repo}; git -C "$R" push origin f` }, cwd: f.base }
    expect((await evaluateCall(push, { env: f.env })).level).toBe('deny')
    await verifyNow(f.repo, f.env)
    expect((await evaluateCall(push, { env: f.env })).level).toBe('allow')
  })

  it('denies an unverified push after pushd', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const push = { tool: 'bash', args: { command: `pushd ${f.repo} && git push origin f` }, cwd: f.base }
    expect((await evaluateCall(push, { env: f.env })).top.map((v) => v.ruleId)).toEqual(['push-unverified'])
    await verifyNow(f.repo, f.env)
    expect((await evaluateCall(push, { env: f.env })).level).toBe('allow')
  })

  it('denies a push from an unreadable directory when a repository the command names needs verify', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    for (const command of ['cd "$D" && git push origin f', 'cd "$D" && timeout 60 git push origin f', 'cd - && git push origin f']) {
      const ev = await check(f, command)
      expect(ev.top.map((v) => v.ruleId), command).toEqual(['push-unverified'])
      expect(ev.reason).toContain('directory')
    }
    const named = { tool: 'bash', args: { command: `cd ${f.repo} && git status; cd "$D" && git push origin f` }, cwd: f.base }
    expect((await evaluateCall(named, { env: f.env })).level).toBe('deny')
    expect((await check(f, 'cd "$D" && git push origin --delete f')).findings.map((v) => v.ruleId)).not.toContain('push-unverified')
  })

  it('raises no push-unverified for an unreadable directory without verify in sight', async () => {
    const f = await fixture()
    expect((await check(f, 'cd "$D" && git push origin f')).findings.map((v) => v.ruleId)).not.toContain('push-unverified')
  })

  it('follows a cd into a literal variable', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const push = { tool: 'bash', args: { command: `D=${f.repo}; cd "$D" && git push origin f` }, cwd: f.base }
    expect((await evaluateCall(push, { env: f.env })).level).toBe('deny')
  })

  it('does not follow pushd -n, which stays in place', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    expect((await check(f, `pushd -n ${f.base} && git push origin f`)).level).toBe('deny')
  })

  it('follows a cd with an option', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    const push = { tool: 'bash', args: { command: `cd -P ${f.repo} && git push origin f` }, cwd: f.base }
    expect((await evaluateCall(push, { env: f.env })).level).toBe('deny')
  })

  it('does not read a push option value as the remote', async () => {
    const f = await fixture({ baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, f.env)
    for (const option of ['-o ci.skip', '-uo ci.skip', '--push-option ci.skip', '--push-option=ci.skip', '--receive-pack rp']) {
      expect((await check(f, `git push ${option} origin f`)).level, option).toBe('allow')
    }
    git(f.repo, 'commit', '-q', '--allow-empty', '-m', 'same tree')
    git(f.repo, 'branch', 'g', 'master')
    expect((await check(f, 'git push -o -o origin g')).level).toBe('deny')
  })
})

describe('push-unverified from the owner file', () => {
  /** The owner file names the fixture's bare remote. */
  async function ownerFixture(steps: unknown, opts: Parameters<typeof fixture>[0] = {}): Promise<Fixture> {
    const f = await fixture(opts)
    const file = join(f.base, 'owner.json')
    await writeFile(file, JSON.stringify({ verify: { [`file://${join(f.base, 'remote.git')}`]: steps } }))
    return { ...f, env: { ...f.env, MAESTRO_GUARD_USER_CONFIG: file } }
  }

  it('denies until the owner steps pass, in a repository without a guard file', async () => {
    const f = await ownerFixture(['true'])
    expect((await check(f, 'git push origin f')).level).toBe('deny')
    await verifyNow(f.repo, f.env)
    expect((await check(f, 'git push origin f')).level).toBe('allow')
    git(f.repo, 'commit', '-q', '--allow-empty', '-m', 'same tree')
    expect((await check(f, 'git push origin f')).level).toBe('allow')
    await writeFile(join(f.repo, 'app.txt'), 'later\n')
    git(f.repo, 'commit', '-q', '-am', 'later')
    expect((await check(f, 'git push origin f')).level).toBe('deny')
  })

  it('leaves a repository with another remote alone', async () => {
    const f = await ownerFixture(['true'])
    git(f.repo, 'remote', 'set-url', 'origin', join(f.base, 'other.git'))
    expect((await check(f, 'git push origin f')).level).toBe('allow')
  })

  it('adds to the project steps: a receipt of the project steps alone is not enough', async () => {
    const f = await ownerFixture(['echo owner'], { baseGuard: VERIFY, branchGuard: VERIFY })
    await verifyNow(f.repo, { ...f.env, MAESTRO_GUARD_USER_CONFIG: join(f.base, 'no-user.json') })
    expect((await check(f, 'git push origin f')).level).toBe('deny')
    await verifyNow(f.repo, f.env)
    expect((await check(f, 'git push origin f')).level).toBe('allow')
  })

  it('denies a push from a directory it cannot read', async () => {
    const f = await ownerFixture(['true'])
    expect((await check(f, 'cd "$D" && git push origin f')).level).toBe('deny')
  })

  it('denies a push it cannot read', async () => {
    const f = await ownerFixture(['true'])
    expect((await check(f, 'timeout 60 git push origin f')).level).toBe('deny')
  })

  it.each([
    ['an invalid entry', (f: Fixture) => JSON.stringify({ verify: { [join(f.base, 'remote.git')]: [] } })],
    ['a list instead of a map', () => JSON.stringify({ verify: ['true'] })],
    ['a file that is not JSON', () => '{ "verify": '],
  ])('denies on %s instead of dropping the check', async (_name, text) => {
    const f = await ownerFixture(['true'])
    await writeFile(f.env.MAESTRO_GUARD_USER_CONFIG!, text(f))
    const ev = await check(f, 'git push origin f')
    expect(ev.level).toBe('deny')
    expect(ev.reason).toContain('owner')
  })

  it('shows the owner steps in the effective config', async () => {
    const f = await ownerFixture(['echo owner'], { baseGuard: VERIFY, branchGuard: VERIFY })
    const res = await loadGuardConfig({ cwd: f.repo, env: f.env })
    expect(res.config.verify).toEqual({ steps: ['true', 'echo owner'] })
    expect(res.sources.verify).toBe('user')
    expect(res.problems).toEqual([])
  })
})
