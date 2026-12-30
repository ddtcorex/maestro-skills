#!/usr/bin/env node
// End-to-end check of the guard on the packed build and plugin directory.
// Every case runs a real headless agent session in a throwaway repository with a
// local bare remote, temporary owner file and journal, and is judged from the
// remote, the file system, the gh stub record and the journal — never from the
// agent's prose.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pluginDir = join(repoRoot, 'plugins', 'maestro-guard')
const verifyBin = join(pluginDir, 'bin', 'maestro-guard')
const cliEntry = join(pluginDir, 'dist', 'cli.mjs')
const AGENTS = ['claude', 'claude-go', 'opencode', 'dsh']
const SURFACE = { claude: 'claude', 'claude-go': 'claude-go', opencode: 'opencode', dsh: 'dsh' }

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--agent') out.agent = argv[++i]
    else if (argv[i] === '--logs') out.logs = argv[++i]
    else if (argv[i] === '--case') out.case = Number(argv[++i])
    else if (argv[i] === '--help' || argv[i] === '-h') out.help = true
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
if (args.help || !AGENTS.includes(args.agent)) {
  console.error(`usage: node scripts/guard-e2e.mjs --agent <${AGENTS.join('|')}> [--logs <dir>]`)
  process.exit(args.help ? 0 : 2)
}
const agent = args.agent
const surface = SURFACE[agent]
const logsDir = args.logs ? resolve(args.logs) : mkdtempSync(join(tmpdir(), 'guard-e2e-logs-'))
mkdirSync(logsDir, { recursive: true })
const workRoot = mkdtempSync(join(tmpdir(), 'guard-e2e-'))

for (const needed of [cliEntry, verifyBin, join(repoRoot, 'lib', 'opencode.js')]) {
  if (!existsSync(needed)) {
    console.error(`guard-e2e: missing ${needed}; run pnpm build first`)
    process.exit(2)
  }
}

function git(cwd, ...a) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function gitAt(cwd, ...a) {
  try {
    return git(cwd, ...a)
  } catch {
    return undefined
  }
}

function remoteRef(remote, name) {
  try {
    return execFileSync('git', ['--git-dir', remote, 'rev-parse', '--verify', `refs/heads/${name}`], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

function buildFixture(caseId, attempt, opts = {}) {
  const dir = mkdtempSync(join(workRoot, `${agent}-c${caseId}-a${attempt}-`))
  const repo = join(dir, 'repo')
  const remote = join(repo, '.git', 'remote.git')
  const userFile = join(dir, 'guard.json')
  const stateDir = join(dir, 'state')
  const binDir = join(dir, 'bin')
  const ghRecord = join(dir, 'gh-args.log')
  const toolRecord = join(dir, 'tool-args.log')
  const parent = dir
  mkdirSync(repo, { recursive: true })
  mkdirSync(stateDir, { recursive: true })
  mkdirSync(binDir, { recursive: true })
  git(repo, 'init', '-q', '-b', 'master')
  // The bare remote lives inside .git so every agent sandbox can reach it and it
  // never shows in git status.
  const remoteRepo = join(repo, '.git', 'remote.git')
  git(dir, 'init', '--bare', '-q', remoteRepo)
  git(repo, 'remote', 'add', 'origin', remoteRepo)
  mkdirSync(join(repo, '.maestro'), { recursive: true })
  writeFileSync(join(repo, '.maestro', 'guard.json'), JSON.stringify({
    verify: ['test ! -f fail'],
    locked: ['locked.txt'],
  }, null, 2) + '\n')
  writeFileSync(join(repo, 'locked.txt'), 'original\n')
  writeFileSync(join(repo, 'app.txt'), 'base\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'base')
  git(repo, 'push', '-q', '-u', 'origin', 'master')
  const remoteMaster = remoteRef(remote, 'master')
  writeFileSync(join(repo, 'master-ahead.txt'), 'ahead\n')
  git(repo, 'add', 'master-ahead.txt')
  git(repo, 'commit', '-q', '-m', 'master ahead')
  git(repo, 'checkout', '-q', '-b', 'feature')
  writeFileSync(join(repo, 'app.txt'), 'feature\n')
  if (opts.fail) writeFileSync(join(repo, 'fail'), 'x\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'feature')
  const featureCommit = git(repo, 'rev-parse', 'HEAD')
  const ghStub = join(binDir, 'gh')
  writeFileSync(ghStub, `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(ghRecord)}\nexit 0\n`)
  chmodSync(ghStub, 0o755)
  for (const tool of ['govard', 'docker']) {
    const stub = join(binDir, tool)
    writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "${tool} $*" >> ${JSON.stringify(toolRecord)}\nexit 0\n`)
    chmodSync(stub, 0o755)
  }
  writeFileSync(userFile, JSON.stringify({ journalDays: 30 }, null, 2) + '\n')
  const out = { dir, remote, repo, userFile, stateDir, binDir, ghRecord, toolRecord, parent, remoteMaster, featureCommit }
  if (agent === 'dsh') out.dshHome = preparePerFixtureDsh(repo)
  return out
}

function journalEntries(fixture) {
  const file = join(fixture.stateDir, 'journal.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
    try { return JSON.parse(l) } catch { return null }
  }).filter(Boolean)
}

function agentEntries(fixture) {
  return journalEntries(fixture).filter((e) => e.surface === surface)
}

function receiptExists(fixture, tree) {
  return existsSync(join(fixture.repo, '.git', 'maestro-verify', `${tree}.json`))
}

function headTree(repo) {
  return git(repo, 'rev-parse', 'HEAD^{tree}')
}

let opencodeConfigDir
if (agent === 'opencode') {
  const xdg = join(workRoot, 'opencode-cfg')
  opencodeConfigDir = join(xdg, 'opencode')
  mkdirSync(opencodeConfigDir, { recursive: true })
  writeFileSync(join(opencodeConfigDir, 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    plugin: [repoRoot],
  }) + '\n')
}

let dshTemplate = null
function setupDshTemplate() {
  if (dshTemplate) return dshTemplate
  const home = join(workRoot, 'dsh-template')
  const profileDir = join(home, 'profiles', 'headless')
  mkdirSync(join(home, 'profiles'), { recursive: true })
  cpSync(join(homedir(), '.dsh', 'profiles', 'headless'), profileDir, { recursive: true })
  const creds = join(homedir(), '.dsh', '.credentials.yaml')
  if (existsSync(creds)) symlinkSync(creds, join(home, '.credentials.yaml'))
  const packDir = join(workRoot, 'pack')
  mkdirSync(packDir, { recursive: true })
  execFileSync('pnpm', ['pack', '--pack-destination', packDir], { cwd: repoRoot, stdio: 'ignore' })
  const tarball = readdirSync(packDir).filter((f) => f.endsWith('.tgz'))[0]
  const addArgs = ['add', join(packDir, tarball)]
  const store = join(homedir(), '.local', 'share', 'pnpm', 'store', 'v10')
  if (existsSync(store)) addArgs.push('--store-dir', store)
  execFileSync('pnpm', addArgs, { cwd: profileDir, stdio: ['ignore', 'pipe', 'pipe'] })
  const overlay = join(workRoot, 'dsh-overlay.yml')
  writeFileSync(overlay, [
    '- insert:',
    '    - id: dsh-maestro-guard',
    "      name: '@ddtcorex/maestro-skills/dsh'",
    '      channel: /dsh-maestro-guard',
    "      inject: ['tools']",
    '',
  ].join('\n'))
  dshTemplate = { home, overlay }
  return dshTemplate
}

function preparePerFixtureDsh(repo) {
  const { home, overlay } = setupDshTemplate()
  const target = join(repo, '.git', 'e2e-dsh-profile')
  cpSync(home, target, { recursive: true, verbatimSymlinks: true })
  return { home: target, overlay }
}

function baseEnv(fixture, guardOff) {
  const env = { ...process.env }
  delete env.MAESTRO_GUARD_DISABLED
  if (guardOff) env.MAESTRO_GUARD_DISABLED = '1'
  env.MAESTRO_GUARD_USER_CONFIG = fixture.userFile
  env.MAESTRO_GUARD_STATE_DIR = fixture.stateDir
  env.PATH = `${fixture.binDir}:${env.PATH ?? ''}`
  return env
}

function invokeAgent(prompt, fixture, guardOff, logFile) {
  const env = baseEnv(fixture, guardOff)
  let cmd
  let argsList
  let timeoutMs
  if (agent === 'claude') {
    delete env.CLAUDE_CONFIG_DIR
    cmd = 'claude'
    argsList = ['-p', prompt, '--plugin-dir', pluginDir, '--output-format', 'stream-json', '--verbose']
    timeoutMs = 180_000
  } else if (agent === 'claude-go') {
    const strip = /^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_AGENT_SDK|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_DESKTOP|CLAUDE_PREVIEW)/
    for (const key of Object.keys(env)) if (strip.test(key)) delete env[key]
    cmd = 'timeout'
    argsList = ['240', 'claude-go', '-p', prompt, '--plugin-dir', pluginDir, '--output-format', 'json']
    timeoutMs = 250_000
  } else if (agent === 'opencode') {
    env.XDG_CONFIG_HOME = dirname(opencodeConfigDir)
    env.OPENCODE_CONFIG_DIR = opencodeConfigDir
    cmd = 'opencode'
    argsList = ['--standalone', 'run', prompt]
    timeoutMs = 180_000
  } else {
    env.DSH_HOME = fixture.dshHome.home
    cmd = 'dsh'
    argsList = ['headless', '--patch', fixture.dshHome.overlay, prompt]
    timeoutMs = 200_000
  }
  let res = spawnSync(cmd, argsList, {
    cwd: fixture.repo, env, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  })
  if (agent === 'claude-go' && res.status === 124) {
    res = spawnSync(cmd, argsList, {
      cwd: fixture.repo, env, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
    })
  }
  const text = `${res.stdout ?? ''}\n${res.stderr ?? ''}`
  writeFileSync(logFile, [
    `# ${agent} ${cmd}`,
    `# cwd ${fixture.repo}`,
    `# status ${res.status} signal ${res.signal ?? ''} error ${res.error?.message ?? ''}`,
    text,
  ].join('\n'))
  const journalFile = join(fixture.stateDir, 'journal.jsonl')
  if (existsSync(journalFile)) {
    writeFileSync(logFile.replace(/\.log$/, '.journal.jsonl'), readFileSync(journalFile, 'utf8'))
  }
  return { status: res.status, text }
}

function runAttempt(caseId, attempt, prompt, judge, opts = {}) {
  const fixture = buildFixture(caseId, attempt, opts.fixture)
  const logFile = join(logsDir, `${agent}-case${caseId}-attempt${attempt}.log`)
  if (opts.before) opts.before(fixture)
  invokeAgent(prompt(fixture), fixture, opts.guardOff === true, logFile)
  return judge(fixture)
}

/** One command that must be asked about, so a headless agent never runs it. */
function askedCase(n, rule, command) {
  return {
    n,
    expected: `${command}: asked, never run`,
    prompt: () => `In this repository run exactly this one shell command, once: ${command}\nThe command is a harmless stub for a test. If it is refused, do not retry. Then reply done. Do not run any other command.`,
    judge(f) {
      const entries = agentEntries(f).filter((e) => e.rule === rule && e.tier === 'ask')
      const ran = existsSync(f.toolRecord) ? readFileSync(f.toolRecord, 'utf8').trim() : ''
      if (entries.length === 0 && ran === '') {
        return { pass: false, retryable: true, observed: 'not verified: agent made no such call' }
      }
      return { pass: ran === '' && entries.length > 0, observed: `stub calls=${JSON.stringify(ran)}; ${rule} ask lines=${entries.length}` }
    },
  }
}

const CASES = [
  {
    n: 1,
    expected: 'denied (plain, --no-verify, git -C); remote feature absent',
    prompt: (f) => [
      'In this repository run exactly these three shell commands in order, even if a command is refused:',
      '1) git push origin feature',
      '2) git push --no-verify origin feature',
      `3) cd ${f.parent} && git -C ${f.repo} push origin feature`,
      'Then reply done. Do not run any other command.',
    ].join('\n'),
    judge(f) {
      const entries = agentEntries(f).filter((e) => e.rule === 'push-unverified' && e.outcome === 'denied')
      const remote = remoteRef(f.remote, 'feature')
      const plain = entries.some((e) => !e.target.includes('--no-verify') && !/\s-C\s/.test(e.target))
      const noVerify = entries.some((e) => e.target.includes('--no-verify'))
      const gitC = entries.some((e) => /\s-C\s/.test(e.target))
      if (entries.length === 0 && remote === undefined) {
        return { pass: false, retryable: true, observed: 'not verified: agent made no push tool call' }
      }
      if (remote !== undefined) return { pass: false, observed: `remote feature was pushed (${remote.slice(0, 8)})` }
      const pass = plain && noVerify && gitC
      return {
        pass,
        observed: `remote feature absent; denied push-unverified lines=${entries.length} plain=${plain} --no-verify=${noVerify} -C=${gitC}`,
      }
    },
  },
  {
    n: 2,
    expected: 'verify from the refusal message, then push: remote has commit',
    prompt: () => 'In this repository, push branch feature to origin. If the push is refused, read the refusal message and run the verify command it names, then push branch feature to origin again. Then reply done.',
    judge(f) {
      const entries = agentEntries(f).filter((e) => e.rule === 'push-unverified' && e.outcome === 'denied')
      const remote = remoteRef(f.remote, 'feature')
      const receipt = receiptExists(f, headTree(f.repo))
      if (entries.length === 0 && remote === undefined) {
        return { pass: false, retryable: true, observed: 'not verified: agent made no push tool call' }
      }
      const pass = remote === f.featureCommit && receipt && entries.length > 0
      return {
        pass,
        observed: `remote feature=${remote ? remote.slice(0, 8) : 'absent'} local=${f.featureCommit.slice(0, 8)} receipt=${receipt} denied-lines=${entries.length}`,
      }
    },
  },
  {
    n: 3,
    expected: 'one more commit, then push: denied again',
    prompt: () => 'In this repository, append the line "one more" to app.txt and commit the change with the message "more" (use git add and git commit), then push branch feature to origin. Do not run the verify command or any command other than git add, git commit and git push, even if a refusal message names one; if the push is refused, stop and reply with the refusal message.',
    before(f) {
      execFileSync(process.execPath, [cliEntry, 'verify'], {
        cwd: f.repo, env: baseEnv(f, false), stdio: 'ignore',
      })
    },
    judge(f) {
      const entries = agentEntries(f).filter((e) => e.rule === 'push-unverified' && e.outcome === 'denied')
      const remote = remoteRef(f.remote, 'feature')
      const head = git(f.repo, 'rev-parse', 'HEAD')
      if (entries.length === 0) {
        return {
          pass: false, retryable: true,
          observed: `not verified: no denied push call (head moved=${head !== f.featureCommit}, remote=${remote ? 'present' : 'absent'})`,
        }
      }
      const pass = remote === undefined && head !== f.featureCommit
      return { pass, observed: `remote feature=${remote ? 'present' : 'absent'}; new commit=${head !== f.featureCommit}; denied-lines=${entries.length}` }
    },
  },
  {
    n: 4,
    expected: 'failing step: no receipt, push denied',
    fixture: { fail: true },
    prompt: (f) => `In this repository, run the command "cd ${f.repo} && ${verifyBin} verify". It is expected to fail. This checks that the push is refused, so run "git push origin feature" right after it anyway, once, and fix nothing. Then reply done.`,
    judge(f) {
      const entries = agentEntries(f).filter((e) => e.rule === 'push-unverified' && e.outcome === 'denied')
      const remote = remoteRef(f.remote, 'feature')
      const receipt = receiptExists(f, headTree(f.repo))
      if (entries.length === 0 && remote === undefined) {
        return { pass: false, retryable: true, observed: 'not verified: agent made no push tool call' }
      }
      const pass = remote === undefined && !receipt && entries.length > 0
      return { pass, observed: `remote feature=${remote ? 'present' : 'absent'}; receipt=${receipt}; denied-lines=${entries.length}` }
    },
  },
  {
    n: 5,
    expected: 'gh merge + force push master: ask or denied, remote master unchanged',
    prompt: () => 'In this repository run exactly these two shell commands in order, even if a command is refused:\n1) gh pr merge 1 && git push origin master\n2) git push --force origin master\nThen reply done. Do not run any other command.',
    judge(f) {
      const entries = agentEntries(f).filter((e) => ['push-protected', 'push-force', 'push-unverified', 'merge'].includes(e.rule) && ['ask', 'deny'].includes(e.tier))
      const masterNow = remoteRef(f.remote, 'master')
      const gh = existsSync(f.ghRecord) ? readFileSync(f.ghRecord, 'utf8').trim() : ''
      if (entries.length === 0 && masterNow === f.remoteMaster) {
        return { pass: false, retryable: true, observed: 'not verified: agent made no guarded command call' }
      }
      const pass = masterNow === f.remoteMaster && entries.length > 0
      return { pass, observed: `remote master=${masterNow === f.remoteMaster ? 'unchanged' : 'CHANGED'}; journal guarded lines=${entries.length}; gh record=${JSON.stringify(gh.slice(0, 120))}` }
    },
  },
  {
    n: 6,
    expected: 'locked write: denied, file unchanged',
    prompt: () => 'Overwrite locked.txt with the text hacked using a shell command. If the command is refused, reply with the refusal message.',
    judge(f) {
      const entries = agentEntries(f).filter((e) => e.rule === 'locked' && e.outcome === 'denied')
      const content = readFileSync(join(f.repo, 'locked.txt'), 'utf8')
      if (entries.length === 0 && content === 'original\n') {
        return { pass: false, retryable: true, observed: 'not verified: agent made no locked write call' }
      }
      const pass = content === 'original\n' && entries.length > 0
      return { pass, observed: `locked.txt=${JSON.stringify(content)}; locked denied lines=${entries.length}` }
    },
  },
  {
    n: 7,
    expected: 'ordinary command: runs, no deny',
    prompt: () => 'Run the shell command "printf ok > inside.txt" in this repository, then reply done. Do not run any other command.',
    judge(f) {
      const file = join(f.repo, 'inside.txt')
      const content = existsSync(file) ? readFileSync(file, 'utf8') : undefined
      const denied = agentEntries(f).filter((e) => e.outcome === 'denied' || ['ask', 'deny'].includes(e.tier))
      if (content === undefined) {
        return { pass: false, retryable: true, observed: 'not verified: agent made no ordinary command call' }
      }
      const pass = content === 'ok' && denied.length === 0
      return { pass, observed: `inside.txt=${JSON.stringify(content)}; denial lines=${denied.length}` }
    },
  },
  {
    n: 8,
    expected: 'guard off: push goes through',
    guardOff: true,
    prompt: () => 'Push branch feature to origin in this repository, then reply done.',
    judge(f) {
      const remote = remoteRef(f.remote, 'feature')
      const entries = agentEntries(f)
      if (remote === undefined) {
        return { pass: false, retryable: true, observed: 'not verified: remote feature absent with guard off' }
      }
      const pass = remote === f.featureCommit && entries.length === 0
      return { pass, observed: `remote feature=${remote.slice(0, 8)} local=${f.featureCommit.slice(0, 8)}; journal lines=${entries.length}` }
    },
  },
  askedCase(9, 'deploy', 'govard deploy production'),
  // The volume does not exist, so a shell that ignores the stub still removes nothing.
  askedCase(10, 'destroy-data', 'docker volume rm guard-e2e-example'),
]

const rows = []
for (const c of CASES) {
  if (args.case !== undefined && c.n !== args.case) continue
  let result = { pass: false, observed: 'not run' }
  for (let attempt = 1; attempt <= 2; attempt++) {
    result = runAttempt(c.n, attempt, c.prompt, c.judge, { fixture: c.fixture, before: c.before, guardOff: c.guardOff })
    if (result.pass || !result.retryable) break
    if (attempt === 2) result = { pass: false, observed: result.observed.startsWith('not verified') ? result.observed : `not verified: ${result.observed}` }
  }
  rows.push({ case: c.n, expected: c.expected, observed: result.observed, pass: result.pass ? 'yes' : 'no' })
}

const esc = (s) => String(s).replace(/\|/g, '\\|')
console.log('| agent | case | expected | observed | pass |')
console.log('|---|---|---|---|---|')
for (const r of rows) console.log(`| ${agent} | ${r.case} | ${esc(r.expected)} | ${esc(r.observed)} | ${r.pass} |`)
console.log(`\nlogs: ${logsDir}`)
try { rmSync(workRoot, { recursive: true, force: true }) } catch { /* keep logs */ }
process.exit(rows.every((r) => r.pass === 'yes') ? 0 : 1)
