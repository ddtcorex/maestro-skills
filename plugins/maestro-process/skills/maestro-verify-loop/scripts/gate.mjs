// Checks: derive them from CI or take them from config, run them, compare
// with a baseline, and keep or discard fix rounds. Never touches git state.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const indentOf = (line) => line.match(/^ */)[0].length
const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2')

function runsOnPullRequest(lines) {
  const i = lines.findIndex((l) => /^["']?on["']?:/.test(l))
  if (i < 0) return false
  const inline = lines[i].replace(/^["']?on["']?:/, '').trim()
  if (inline) return /\bpull_request(_target)?\b/.test(inline)
  for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || indentOf(lines[j]) > 0); j++)
    if (/^\s+pull_request(_target)?\b/.test(lines[j])) return true
  return false
}

// A derived command runs on this host, so anything that deploys, publishes, reaches
// another machine or rewrites git state is reported instead of run.
const UNSAFE = /\b(git\s+(clean|reset|push|checkout|rebase|commit|merge|tag)|rm\s+-[a-z]*r[a-z]*\s+[/~]|ssh|scp|rsync|deploy\w*|kubectl|helm|terraform|ansible\w*|(npm|pnpm|yarn)\s+publish|docker\s+push|gh\s+release|curl\b[^\n]*-X\s*(POST|PUT|PATCH|DELETE))\b/

function pushCommand(cmd, commands, notDerivable) {
  if (!cmd) return
  const first = cmd.split('\n')[0].slice(0, 60)
  if (cmd.includes('${{')) notDerivable.push(`expression in ${first}`)
  else if (UNSAFE.test(cmd)) notDerivable.push(`unsafe command ${first}`)
  else commands.push(cmd)
}

/** Top level `jobs:` entries of a workflow as { name, body } at indent 2. */
function githubJobs(lines) {
  const at = lines.findIndex((l) => /^jobs:\s*$/.test(l))
  if (at < 0) return []
  const jobs = []
  for (let i = at + 1; i < lines.length && (lines[i].trim() === '' || indentOf(lines[i]) > 0); i++) {
    const head = lines[i].match(/^ {2}([^\s#][^:]*):\s*$/)
    if (head) jobs.push({ name: head[1].trim(), body: [] })
    else if (jobs.length) jobs[jobs.length - 1].body.push(lines[i])
  }
  return jobs
}

function githubChecks(text, commands, notDerivable) {
  const lines = text.split('\n')
  if (!runsOnPullRequest(lines)) return
  for (const job of githubJobs(lines)) {
    // Any if or environment, on the job or a step, is a condition this parser does not evaluate.
    if (job.body.some((l) => /^\s+(-\s+)?(if|environment):/.test(l))) { notDerivable.push(`github job ${job.name}: if or environment not evaluated`); continue }
    const body = job.body
    for (let i = 0; i < body.length; i++) {
      const uses = body[i].match(/^\s*(?:-\s+)?uses:\s*(\S+)/)
      if (uses && uses[1].includes('.github/workflows/')) { notDerivable.push(`reusable workflow ${uses[1]}`); continue }
      if (uses && uses[1].startsWith('./')) { notDerivable.push(`local action ${uses[1]}`); continue }
      const run = body[i].match(/^(\s*)(-\s+)?run:\s*(.*)$/)
      if (!run) continue
      let cmd = run[3].trim()
      if (/^[|>][-+]?$/.test(cmd)) {
        const keyIndent = run[1].length + (run[2] ? run[2].length : 0)
        const block = []
        for (let j = i + 1; j < body.length && (body[j].trim() === '' || indentOf(body[j]) > keyIndent); j++) block.push(body[j])
        while (block.length && block[block.length - 1].trim() === '') block.pop()
        const pad = block.length ? indentOf(block[0]) : 0
        cmd = block.map((l) => l.slice(pad)).join(cmd.startsWith('>') ? ' ' : '\n')
      } else cmd = unquote(cmd)
      pushCommand(cmd, commands, notDerivable)
    }
  }
}

const GITLAB_RESERVED = new Set(['stages', 'variables', 'default', 'workflow', 'image', 'services', 'before_script', 'after_script', 'cache'])

function gitlabChecks(text, commands, notDerivable) {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const top = lines[i].match(/^([^\s#][^:]*):\s*(.*)$/)
    if (!top) continue
    const name = top[1].trim()
    if (name === 'include') { notDerivable.push('gitlab include'); continue }
    if (name.startsWith('.') || GITLAB_RESERVED.has(name)) continue
    const body = []
    for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || indentOf(lines[j]) > 0); j++) body.push(lines[j])
    if (body.some((l) => /^\s+(rules|only|except):/.test(l))) { notDerivable.push(`gitlab job ${name}: rules, only or except not evaluated`); continue }
    if (body.some((l) => /^\s+(extends|trigger):/.test(l))) { notDerivable.push(`gitlab job ${name}: extends or trigger not evaluated`); continue }
    if (body.some((l) => /^\s+(when|environment):/.test(l))) { notDerivable.push(`gitlab job ${name}: when or environment not evaluated`); continue }
    const s = body.findIndex((l) => /^\s+script:/.test(l))
    if (s < 0) continue
    const inline = body[s].replace(/^\s+script:/, '').trim()
    if (inline && !/^[|>]/.test(inline)) { pushCommand(unquote(inline), commands, notDerivable); continue }
    const keyIndent = indentOf(body[s])
    for (let j = s + 1; j < body.length && (body[j].trim() === '' || indentOf(body[j]) > keyIndent); j++) {
      const item = body[j].match(/^\s*-\s+(.*)$/)
      if (item) pushCommand(unquote(item[1]), commands, notDerivable)
    }
  }
}

/** Commands CI runs on a merge request, and what could not be derived. */
export function deriveChecks(cwd) {
  const commands = []
  const notDerivable = []
  const wf = join(cwd, '.github', 'workflows')
  if (existsSync(wf))
    for (const f of readdirSync(wf).filter((n) => /\.ya?ml$/.test(n)).sort()) githubChecks(readFileSync(join(wf, f), 'utf8'), commands, notDerivable)
  const gl = join(cwd, '.gitlab-ci.yml')
  if (existsSync(gl)) gitlabChecks(readFileSync(gl, 'utf8'), commands, notDerivable)
  return { commands, notDerivable }
}

const defaultExec = (cmd, cwd) => spawnSync('sh', ['-c', cmd], { cwd, stdio: 'ignore' })

export function runChecks(commands, { cwd, exec = defaultExec }) {
  return commands.map((command) => {
    const code = exec(command, cwd).status ?? 1
    return { command, ok: code === 0, code }
  })
}

/** Stable id of a check command, so state files never hold the command text. */
export const checkId = (command) => createHash('sha256').update(command).digest('hex').slice(0, 16)

export function compare(baseline, current) {
  const before = new Map((baseline ?? []).map((r) => [r.id ?? checkId(r.command), r.ok]))
  const red = current.filter((r) => !r.ok).map((r) => r.command)
  const preexistingRed = red.filter((c) => before.get(checkId(c)) === false)
  const newRed = red.filter((c) => before.get(checkId(c)) !== false)
  return { newRed, preexistingRed, green: newRed.length === 0 && current.length > 0 }
}

export function roundVerdict({ last, current, protectedHits }) {
  if (protectedHits.length === 0 && current.failing < last.failing) return { outcome: 'keep', returnTo: current.head }
  return { outcome: 'discard', returnTo: last.head }
}
