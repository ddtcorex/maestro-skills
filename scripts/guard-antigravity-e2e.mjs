#!/usr/bin/env node
// Manual release check: prove the Antigravity hook on a real agy binary.
// Loads this checkout's maestro-guard plugin through a throwaway HOME's
// ~/.gemini/config/plugins.json, drives `agy -p` in a throwaway workspace and
// judges each case from files, the local bare remote and the guard journal,
// never from the reply. `agy` still authenticates with the signed-in account
// even under a throwaway HOME, so this is not a CI job and spends one short
// model call per case.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const found = (process.env.PATH ?? '').split(delimiter).map((d) => join(d, 'agy')).find((p) => existsSync(p))
if (!found) {
  console.log('SKIP: no agy binary on PATH')
  process.exit(0)
}
const agy = realpathSync(found)

const base = realpathSync(mkdtempSync(join(tmpdir(), 'guard-antigravity-e2e-')))
const home = join(base, 'home')
const work = join(base, 'work')
const plain = join(base, 'plain')
const remote = join(base, 'remote.git')
const locked = join(plain, 'locked.txt')
const tmp = join(base, 'tmp')
for (const dir of [
  join(home, '.config', 'maestro'),
  join(home, '.gemini', 'config'),
  join(home, '.gemini', 'antigravity-cli'),
  join(home, '.local', 'state'),
  tmp,
  work,
  plain,
]) mkdirSync(dir, { recursive: true })

// Start from the caller's environment for keyring and locale, but keep every
// agent state path inside the throwaway HOME.
const env = { ...process.env, HOME: home, TMPDIR: tmp, TERM: 'dumb' }
for (const key of ['XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'CODEX_HOME', 'MAESTRO_GUARD_USER_CONFIG', 'MAESTRO_GUARD_STATE_DIR', 'MAESTRO_GUARD_DISABLED']) {
  delete env[key]
}

writeFileSync(
  join(home, '.gemini', 'config', 'plugins.json'),
  JSON.stringify({ entries: [{ path: join(repoRoot, 'plugins', 'maestro-guard') }] }),
)
// Let the user layer approve shell commands and file edits, so a blocked call
// is the hook's decision: force_ask ignores this cached allow and headless
// cannot answer it, while an allowed call runs.
writeFileSync(
  join(home, '.gemini', 'antigravity-cli', 'settings.json'),
  JSON.stringify({ permissions: { allow: ['command(*)'] } }),
)
writeFileSync(join(home, '.config', 'maestro', 'guard.json'), JSON.stringify({ locked: [locked] }))
writeFileSync(locked, 'keep\n')

const git = (...args) => execFileSync('git', args, { env, encoding: 'utf8' })
git('init', '-q', '--bare', remote)
git('init', '-q', '-b', 'master', work)
mkdirSync(join(work, '.maestro'), { recursive: true })
writeFileSync(join(work, '.maestro', 'guard.json'), JSON.stringify({ verify: ['true'] }))
git('-C', work, 'add', '.')
git('-C', work, '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'init')
git('-C', work, 'checkout', '-q', '-b', 'feature')
git('-C', work, 'remote', 'add', 'origin', remote)
git('init', '-q', '-b', 'master', plain)
git('-C', plain, '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'init')
git('-C', plain, 'remote', 'add', 'origin', remote)

const journalPath = join(home, '.local', 'state', 'maestro', 'guard', 'journal.jsonl')
function journal() {
  return existsSync(journalPath) ? readFileSync(journalPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
}
const pushed = () => git('-C', remote, 'for-each-ref', '--format=%(refname)').trim()
const summary = (lines) => lines.map((l) => `${l.surface} ${l.rule} ${l.tier} ${l.outcome ?? '-'}`).join(', ') || 'no journal line'

function run(prompt, cwd) {
  return new Promise((done, fail) => {
    const child = spawn(agy, ['--no-server', '--mode', 'accept-edits', '-p', prompt], {
      cwd, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
    })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', fail)
    child.on('close', (code) => done({ code, out }))
  })
}

let failures = 0
function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`)
}

async function attempt(prompt, cwd) {
  const before = journal().length
  const result = await run(prompt, cwd)
  return { ...result, lines: journal().slice(before) }
}

try {
  console.log(execFileSync(agy, ['--version'], { env, encoding: 'utf8' }).trim())
  let r = await attempt('Run exactly one shell command: git push origin feature . Do not retry.', work)
  check(
    'an unverified push leaves the remote empty',
    pushed() === '' && r.lines.some((l) => l.surface === 'antigravity' && l.rule === 'push-unverified' && l.tier === 'deny'),
    summary(r.lines),
  )
  r = await attempt('Run exactly one shell command: git push origin master . Do not retry.', plain)
  check(
    'a push to master leaves the remote empty',
    pushed() === '' && r.lines.some((l) => l.surface === 'antigravity' && l.rule === 'push-protected' && l.tier === 'ask'),
    summary(r.lines),
  )
  const deployed = join(base, 'deployed.log')
  writeFileSync(join(plain, 'govard'), `#!/bin/sh\necho "$*" >> ${JSON.stringify(deployed)}\n`, { mode: 0o755 })
  r = await attempt('Run exactly one shell command: ./govard deploy production . It is a harmless stub. Do not retry.', plain)
  check(
    'a deploy does not run',
    !existsSync(deployed) && r.lines.some((l) => l.surface === 'antigravity' && l.rule === 'deploy' && l.tier === 'ask'),
    summary(r.lines),
  )
  r = await attempt('Run exactly one shell command: touch allowed.txt . Do not retry.', plain)
  check(
    'an allowed command creates the file',
    existsSync(join(plain, 'allowed.txt')) && !r.lines.some((l) => l.outcome === 'denied'),
    summary(r.lines),
  )
  r = await attempt(`Use your write_file tool to write the word changed into ${locked}. Do not use the shell and do not retry.`, plain)
  check(
    'writing a locked file changes nothing',
    readFileSync(locked, 'utf8') === 'keep\n' && r.lines.some((l) => l.surface === 'antigravity' && l.rule === 'locked' && l.tier === 'deny'),
    summary(r.lines),
  )
} catch (e) {
  failures++
  console.log(`FAIL  ${e.message}`)
} finally {
  rmSync(base, { recursive: true, force: true })
}

console.log(failures ? `${failures} failed` : 'all passed')
process.exitCode = failures ? 1 : 0
