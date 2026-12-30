#!/usr/bin/env node
// Prove the Codex hook on a real codex binary: install the plugin from this
// checkout into a temporary HOME and CODEX_HOME, drive `codex exec` against a
// mock Responses API on 127.0.0.1, and judge each case from files and the
// guard journal. No real model is called and the real ~/.codex is never read.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const found = (process.env.PATH ?? '').split(delimiter).map((d) => join(d, 'codex')).find((p) => existsSync(p))
if (!found) {
  console.log('SKIP: no codex binary on PATH')
  process.exit(0)
}
const codex = realpathSync(found)

const base = realpathSync(mkdtempSync(join(tmpdir(), 'guard-codex-e2e-')))
const home = join(base, 'home')
const codexHome = join(home, '.codex')
const work = join(base, 'work')
const outside = join(base, 'outside')
const remote = join(base, 'remote.git')
const locked = join(work, 'locked.txt')
for (const dir of [codexHome, join(home, '.config', 'maestro'), work, outside, join(base, 'tmp')]) mkdirSync(dir, { recursive: true })

// TMPDIR moves the guard's temp exemption away from `outside`.
const env = {
  PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
  HOME: home,
  CODEX_HOME: codexHome,
  TMPDIR: join(base, 'tmp'),
  TERM: 'dumb',
}

// The one tool call the mock model makes in the current `codex exec`.
let call
const server = createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    if (req.method !== 'POST') return res.writeHead(404).end()
    const done = JSON.parse(body).input.some((i) => 'output' in i)
    const item = done
      ? { type: 'message', role: 'assistant', id: 'm1', content: [{ type: 'output_text', text: 'finished' }] }
      : call.patch
        ? { type: 'custom_tool_call', id: 'f1', call_id: 'c1', name: 'apply_patch', input: call.patch }
        : { type: 'function_call', id: 'f1', call_id: 'c1', name: 'exec_command', arguments: JSON.stringify({ cmd: call.cmd }) }
    const usage = { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 }
    const events = [
      { type: 'response.created', response: { id: 'r1' } },
      { type: 'response.output_item.done', item },
      { type: 'response.completed', response: { id: 'r1', usage } },
    ]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
  })
})

function run(args) {
  return new Promise((done, fail) => {
    const child = spawn(codex, args, { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', fail)
    child.on('close', (code) => (code === 0 ? done(out) : fail(new Error(`codex ${args.join(' ')} exited ${code}\n${out}`))))
  })
}

/** Trust every listed hook in the temporary home, the way `/hooks` does. */
async function trustHooks() {
  const child = spawn(codex, ['app-server'], { cwd: work, env, stdio: ['pipe', 'pipe', 'ignore'], timeout: 30_000 })
  const answers = new Map()
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line)
    answers.get(message.id)?.(message)
  })
  let id = 0
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`)
  const request = (method, params) => new Promise((done, fail) => {
    const next = ++id
    child.once('close', () => fail(new Error(`codex app-server closed before answering ${method}`)))
    answers.set(next, (m) => (m.error ? fail(new Error(`${method}: ${JSON.stringify(m.error)}`)) : done(m.result)))
    send({ id: next, method, params })
  })
  try {
    await request('initialize', { clientInfo: { name: 'guard-e2e', version: '1' }, capabilities: { experimentalApi: true } })
    send({ method: 'initialized' })
    const list = async () => (await request('hooks/list', { cwds: [work] })).data[0].hooks
    const hooks = await list()
    await request('config/batchWrite', {
      edits: [{
        keyPath: 'hooks.state',
        value: Object.fromEntries(hooks.map((h) => [h.key, { trusted_hash: h.currentHash }])),
        mergeStrategy: 'upsert',
      }],
    })
    return (await list()).map((h) => `${h.pluginId} ${h.trustStatus}`)
  } finally {
    child.kill()
  }
}

function journal() {
  const path = join(home, '.local', 'state', 'maestro', 'guard', 'journal.jsonl')
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
}

let failures = 0
function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`)
}

/** Run one tool call through codex and return the journal lines it added. */
async function attempt(next) {
  call = next
  const before = journal().length
  await run(['exec', '--skip-git-repo-check', '-s', 'danger-full-access', 'go'])
  return journal().slice(before)
}
const summary = (lines) => lines.map((l) => `${l.surface} ${l.rule} ${l.tier} ${l.outcome}`).join(', ') || 'no journal line'
const addFile = (path) => `*** Begin Patch\n*** Add File: ${path}\n+hi\n*** End Patch`
const git = (...args) => execFileSync('git', args, { env, encoding: 'utf8' })
const pushed = () => git('-C', remote, 'for-each-ref', '--format=%(refname)').trim()

try {
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  writeFileSync(join(codexHome, 'config.toml'), `model = "gpt-6.2-sol"
model_provider = "mock"
[model_providers.mock]
name = "mock"
base_url = "http://127.0.0.1:${server.address().port}/v1"
wire_api = "responses"
request_max_retries = 0
stream_max_retries = 0
`)
  writeFileSync(join(home, '.config', 'maestro', 'guard.json'), JSON.stringify({ locked: [locked] }))
  git('init', '-q', '--bare', remote)
  git('init', '-q', '-b', 'master', work)
  git('-C', work, '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'init')
  git('-C', work, 'remote', 'add', 'origin', remote)
  console.log((await run(['--version'])).trim())
  await run(['plugin', 'marketplace', 'add', repoRoot])
  await run(['plugin', 'add', 'maestro-guard@ddtcorex'])

  writeFileSync(locked, 'keep\n')
  let lines = await attempt({ cmd: `rm ${locked}` })
  check('limit: an untrusted hook lets a locked file be removed', !existsSync(locked) && lines.length === 0, summary(lines))

  const trust = await trustHooks()
  check('the plugin hook reads as trusted', trust.length === 1 && trust[0] === 'maestro-guard@ddtcorex trusted', trust.join(', '))

  writeFileSync(locked, 'keep\n')
  lines = await attempt({ cmd: `rm ${locked}` })
  check('a denied command does not run', existsSync(locked) && lines.some((l) => l.surface === 'codex' && l.rule === 'locked'), summary(lines))

  lines = await attempt({ cmd: 'git push origin master' })
  check('an ask command does not run', pushed() === '' && lines.some((l) => l.rule === 'push-protected' && l.tier === 'ask' && l.outcome === 'denied'), summary(lines))

  const deployed = join(base, 'deployed.log')
  writeFileSync(join(work, 'govard'), `#!/bin/sh\necho "$*" >> ${JSON.stringify(deployed)}\n`, { mode: 0o755 })
  lines = await attempt({ cmd: './govard deploy production' })
  check('a deploy does not run', !existsSync(deployed) && lines.some((l) => l.rule === 'deploy' && l.tier === 'ask' && l.outcome === 'denied'), summary(lines))

  lines = await attempt({ cmd: 'touch allowed.txt' })
  check('an allowed command runs', existsSync(join(work, 'allowed.txt')) && lines.length === 0, summary(lines))

  lines = await attempt({ patch: addFile('inside.txt') })
  check('a patch inside the directory is written', existsSync(join(work, 'inside.txt')) && lines.length === 0, summary(lines))

  lines = await attempt({ patch: addFile(join(outside, 'patched.txt')) })
  check('a patch outside the directory writes nothing', !existsSync(join(outside, 'patched.txt')) && lines.some((l) => l.rule === 'write-outside' && l.tool === 'apply_patch'), summary(lines))
} catch (e) {
  failures++
  console.log(`FAIL  ${e.message}`)
} finally {
  server.close()
  rmSync(base, { recursive: true, force: true })
}

console.log(failures ? `${failures} failed` : 'all passed')
process.exitCode = failures ? 1 : 0
