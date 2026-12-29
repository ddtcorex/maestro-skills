import { execFileSync, spawn } from 'node:child_process'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { mkdir, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { addSteps, ownerVerify, parseVerify, type VerifySetting } from './config.js'

export interface Receipt {
  version: 1
  tree: string
  commit: string
  at: string
  steps: Array<{ run: string; ms: number }>
}

const MAX_RECEIPTS = 50
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000

function gitLine(cwd: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

/** `<git common dir>/maestro-verify`, shared by every worktree of the repository. */
export function receiptDir(repo: string): string {
  const common = gitLine(repo, ['rev-parse', '--git-common-dir'])
  const base = common ? resolve(repo, common) : resolve(repo, '.git')
  return join(base, 'maestro-verify')
}

export function readReceipt(repo: string, tree: string, steps: string[]): Receipt | undefined {
  let raw: string
  try {
    raw = readFileSync(join(receiptDir(repo), `${tree}.json`), 'utf8')
  } catch {
    return undefined
  }
  let receipt: unknown
  try {
    receipt = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (receipt === null || typeof receipt !== 'object') return undefined
  const r = receipt as Receipt
  if (r.version !== 1 || r.tree !== tree || !Array.isArray(r.steps)) return undefined
  if (r.steps.length !== steps.length) return undefined
  if (r.steps.some((s, i) => s === null || typeof s !== 'object' || s.run !== steps[i])) return undefined
  return r
}

interface StepResult {
  ok: boolean
  timedOut: boolean
  tail: string[]
}

function runStep(step: string, root: string, env: NodeJS.ProcessEnv, timeoutMs: number, logPath: string): Promise<StepResult> {
  return new Promise((resolvePromise) => {
    // The log file is the child's own output: a pipe would stay open, and the
    // run would hang, for as long as a daemon the step started keeps it.
    const log = openSync(logPath, 'a')
    const child = spawn('sh', ['-c', step], {
      cwd: root, env, detached: true, stdio: ['ignore', log, log],
    })
    closeSync(log)
    let timedOut = false
    const killGroup = () => {
      if (child.pid === undefined) return
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    }
    const timer = setTimeout(() => {
      timedOut = true
      killGroup()
    }, timeoutMs)
    // The step has its own process group, so a stopped verify must take it along.
    const stop = () => {
      killGroup()
      process.exit(1)
    }
    process.once('SIGINT', stop).once('SIGTERM', stop)
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      process.off('SIGINT', stop).off('SIGTERM', stop)
      const tail = ok ? '' : readFileSync(logPath, 'utf8').slice(-4000)
      resolvePromise({ ok, timedOut, tail: tail.split('\n').filter((l) => l.trim() !== '').slice(-20) })
    }
    child.on('error', () => finish(false))
    child.on('exit', (code) => finish(code === 0 && !timedOut))
  })
}

async function pruneReceipts(dir: string): Promise<void> {
  let names: string[]
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.json'))
  } catch {
    return
  }
  if (names.length <= MAX_RECEIPTS) return
  const entries: Array<{ name: string; mtimeMs: number }> = []
  for (const name of names) {
    try {
      entries.push({ name, mtimeMs: (await stat(join(dir, name))).mtimeMs })
    } catch {
      // Disappeared concurrently; nothing to prune.
    }
  }
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name))
  for (const entry of entries.slice(0, entries.length - MAX_RECEIPTS)) {
    try {
      await unlink(join(dir, entry.name))
    } catch {
      // Best effort.
    }
  }
}

/** The project's steps in the working copy, or undefined when it sets none. */
function readProjectVerify(root: string): VerifySetting | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(root, '.maestro', 'guard.json'), 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return undefined
    return { error: `.maestro/guard.json is not valid JSON: ${(e as Error).message}` }
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { error: '.maestro/guard.json must be a JSON object' }
  const verify = (raw as Record<string, unknown>).verify
  return verify === undefined ? undefined : parseVerify(verify)
}

function readVerify(root: string, env: NodeJS.ProcessEnv): VerifySetting {
  return addSteps(readProjectVerify(root), ownerVerify(root, env))
    ?? { error: 'no verify steps in .maestro/guard.json, and none for this remote in the owner config' }
}

/**
 * Run a repository's verification steps and write a receipt keyed by the git
 * tree. Returns 0 pass, 1 a step failed or the tree changed, 2 cannot start.
 */
export async function runVerify(
  repo: string,
  opts: { env: NodeJS.ProcessEnv; print: (line: string) => void; timeoutMs?: number },
): Promise<number> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const root = gitLine(repo, ['rev-parse', '--show-toplevel'])
  if (!root) {
    opts.print('verify: not a git repository')
    return 2
  }
  const verify = readVerify(root, opts.env)
  if ('error' in verify) {
    opts.print(`verify: ${verify.error}`)
    return 2
  }
  const dirty = gitLine(root, ['status', '--porcelain', '--untracked-files=normal'])
  if (dirty === undefined) {
    opts.print('verify: not a git repository')
    return 2
  }
  if (dirty !== '') {
    opts.print('verify: working tree is not clean (commit or remove untracked files first)')
    return 2
  }
  const head = gitLine(root, ['rev-parse', 'HEAD'])
  const tree = gitLine(root, ['rev-parse', 'HEAD^{tree}'])
  if (!head || !tree) {
    opts.print('verify: no HEAD commit')
    return 2
  }
  const dir = receiptDir(root)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const logPath = join(dir, 'last.log')
  await writeFile(logPath, '')
  const binDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'bin')
  const stepEnv = { ...opts.env, PATH: `${binDir}:${opts.env.PATH ?? ''}` }
  const timings: Receipt['steps'] = []
  for (const step of verify.steps) {
    const started = Date.now()
    opts.print(`${step}: running`)
    const result = await runStep(step, root, stepEnv, timeoutMs, logPath)
    const ms = Date.now() - started
    timings.push({ run: step, ms })
    if (!result.ok) {
      opts.print(`${step}: failed (${ms}ms${result.timedOut ? ', timed out' : ''})`)
      for (const line of result.tail) opts.print(`  ${line}`)
      return 1
    }
    opts.print(`${step}: ok (${ms}ms)`)
  }
  const afterDirty = gitLine(root, ['status', '--porcelain', '--untracked-files=normal'])
  const afterHead = gitLine(root, ['rev-parse', 'HEAD'])
  if (afterDirty !== '' || afterHead !== head) {
    opts.print('verify: working tree or HEAD changed while the steps ran')
    return 1
  }
  const receipt: Receipt = { version: 1, tree, commit: head, at: new Date().toISOString(), steps: timings }
  const finalPath = join(dir, `${tree}.json`)
  const tempPath = `${finalPath}.tmp-${process.pid}`
  await writeFile(tempPath, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 })
  await rename(tempPath, finalPath)
  await pruneReceipts(dir)
  opts.print(`verified ${tree}`)
  return 0
}

/** Whether HEAD's tree has a pass. */
export function verifyStatus(repo: string, env: NodeJS.ProcessEnv = process.env): { tree?: string; receipt?: Receipt; error?: string } {
  const root = gitLine(repo, ['rev-parse', '--show-toplevel'])
  if (!root) return { error: 'not a git repository' }
  const tree = gitLine(root, ['rev-parse', 'HEAD^{tree}'])
  if (!tree) return { error: 'no HEAD commit' }
  const verify = readVerify(root, env)
  if ('error' in verify) return { tree }
  return { tree, receipt: readReceipt(root, tree, verify.steps) }
}
