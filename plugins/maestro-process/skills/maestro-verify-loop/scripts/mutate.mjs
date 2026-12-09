// Diff scoped mutation: mutate only the lines a change added, through one
// adapter per stack. A mutant that survives on a changed line fails the proof.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_PROTECTED, baseHasFor, diffFiles, fileClass, git } from './classify.mjs'

const MUTABLE = /\.[cm]?[jt]sx?$/
const REPORT = join('reports', 'mutation', 'mutation.json')

/** Added line ranges per new path from `git diff -U0` output. */
export function changedRanges(diff) {
  const ranges = new Map()
  let path = null
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) { path = line === '+++ /dev/null' ? null : line.slice(6); continue }
    const hunk = line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/)
    if (!hunk || !path) continue
    const start = Number(hunk[1])
    const count = hunk[2] === undefined ? 1 : Number(hunk[2])
    if (count === 0) continue
    if (!ranges.has(path)) ranges.set(path, [])
    ranges.get(path).push([start, start + count - 1])
  }
  return ranges
}

export function pickAdapter(cwd) {
  const has = (p) => existsSync(join(cwd, p))
  if (has('package.json')) return has('node_modules/.bin/stryker') ? { id: 'stryker' } : { id: null, reason: 'stryker not installed' }
  if (has('composer.json')) return { id: null, reason: 'php adapter not built' }
  if (has('Cargo.toml')) return { id: null, reason: 'rust adapter not built' }
  if (has('go.mod')) return { id: null, reason: 'no go adapter' }
  return { id: null, reason: 'no adapter' }
}

export function strykerArgs(ranges, cwd) {
  const mutate = [...ranges].flatMap(([file, list]) => list.map(([s, e]) => `${file}:${s}-${e}`)).join(',')
  const args = ['run', '--mutate', mutate, '--reporters', 'json']
  const hasConfig = readdirSync(cwd).some((f) => /^stryker\.(conf|config)\./.test(f))
  if (hasConfig) return args
  for (const runner of ['vitest', 'jest']) {
    if (existsSync(join(cwd, 'node_modules', '@stryker-mutator', `${runner}-runner`))) return [...args, '--testRunner', runner]
  }
  return args
}

export function survivors(report, ranges) {
  const out = []
  for (const [file, list] of ranges) {
    for (const m of report.files?.[file]?.mutants ?? []) {
      const line = m.location?.start?.line
      if ((m.status === 'Survived' || m.status === 'NoCoverage') && list.some(([s, e]) => line >= s && line <= e)) {
        out.push({ file, line, mutator: m.mutatorName, status: m.status })
      }
    }
  }
  return out
}

const defaultExec = (bin, args, cwd) => spawnSync(bin, args, { cwd, stdio: 'ignore', timeout: 30 * 60 * 1000 })

/** Run the adapter on the changed lines of base...HEAD. Leaves the tree as it found it. */
export function runMutation({ cwd, base, protectedPaths = [], exec = defaultExec }) {
  const globs = [...DEFAULT_PROTECTED, ...protectedPaths]
  const baseHas = baseHasFor(cwd, base)
  const src = diffFiles(cwd, base).filter((f) => f.status !== 'D' && fileClass(f, baseHas, globs).cls === 'src').map((f) => f.path)
  const unmutated = src.filter((p) => !MUTABLE.test(p)).map((p) => `unmutated ${p}`)
  const all = changedRanges(git(cwd, ['diff', '-U0', '-M', `${base}...HEAD`]))
  const ranges = new Map([...all].filter(([p]) => src.includes(p) && MUTABLE.test(p)))
  const mutated = [...ranges.keys()]
  if (ranges.size === 0) return { adapter: null, passed: unmutated.length === 0, survived: [], mutated, reasons: unmutated.length ? unmutated : ['no mutable lines'] }

  const adapter = pickAdapter(cwd)
  if (!adapter.id) return { adapter: null, passed: false, survived: [], mutated, reasons: [adapter.reason, ...unmutated] }

  const created = ['reports', join('reports', 'mutation'), '.stryker-tmp'].filter((p) => !existsSync(join(cwd, p)))
  try {
    const r = exec(join(cwd, 'node_modules', '.bin', 'stryker'), strykerArgs(ranges, cwd), cwd)
    if (!existsSync(join(cwd, REPORT))) return { adapter: adapter.id, passed: false, survived: [], mutated, reasons: [`stryker produced no report (exit ${r.status ?? 'signal'})`] }
    const survived = survivors(JSON.parse(readFileSync(join(cwd, REPORT), 'utf8')), ranges)
    return { adapter: adapter.id, passed: survived.length === 0 && unmutated.length === 0, survived, mutated, reasons: [...(survived.length ? ['survived'] : []), ...unmutated] }
  } finally {
    rmSync(join(cwd, REPORT), { force: true })
    for (const p of created.reverse()) rmSync(join(cwd, p), { recursive: true, force: true })
  }
}
