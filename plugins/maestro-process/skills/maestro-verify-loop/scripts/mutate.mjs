// Diff scoped mutation: mutate only the lines a change added, through one
// adapter per stack. A mutant that survives on a changed line fails the proof.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_PROTECTED, baseHasFor, diffFiles, fileClass, git } from './classify.mjs'

const MUTABLE = /\.[cm]?[jt]sx?$/
const REPORT = join('reports', 'mutation', 'mutation.json')

/**
 * Added line ranges from the `git diff -U0` output of one file. Only `@@` lines
 * are read: content lines always carry a prefix, so no content can pass for a header.
 */
export function hunkRanges(diff) {
  const out = []
  for (const line of diff.split('\n')) {
    const hunk = line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/)
    if (!hunk) continue
    const start = Number(hunk[1])
    const count = hunk[2] === undefined ? 1 : Number(hunk[2])
    if (count > 0) out.push([start, start + count - 1])
  }
  return out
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

function onChanged(report, ranges, statuses) {
  const out = []
  for (const [file, list] of ranges) {
    for (const m of report.files?.[file]?.mutants ?? []) {
      const line = m.location?.start?.line
      const end = m.location?.end?.line ?? line
      if (statuses.includes(m.status) && list.some(([s, e]) => line <= e && end >= s)) out.push({ file, line, m })
    }
  }
  return out
}

export function survivors(report, ranges) {
  return onChanged(report, ranges, ['Survived', 'NoCoverage']).map(({ file, line, m }) => ({ file, line, mutator: m.mutatorName, status: m.status }))
}

/**
 * Mutants a disable comment switched off. A comment in the diff is written by
 * the same agent the proof judges, so an ignored mutant goes to a human.
 */
export function ignoredMutants(report, ranges) {
  return onChanged(report, ranges, ['Ignored']).map(({ file, line, m }) => ({ file, line, mutator: m.mutatorName, reason: m.statusReason ?? '' }))
}

const defaultExec = (bin, args, cwd) => spawnSync(bin, args, { cwd, stdio: 'ignore', timeout: 30 * 60 * 1000 })

/** Run the adapter on the changed lines of base...HEAD. Leaves the tree as it found it. */
export function runMutation({ cwd, base, protectedPaths = [], exec = defaultExec }) {
  const globs = [...DEFAULT_PROTECTED, ...protectedPaths]
  const baseHas = baseHasFor(cwd, base)
  const src = diffFiles(cwd, base).filter((f) => f.status !== 'D' && fileClass(f, baseHas, globs).cls === 'src').map((f) => f.path)
  const result = (fields) => ({ adapter: null, passed: false, survived: [], ignored: [], mutated: [], ...fields })
  if (src.length === 0) return result({ passed: true, reasons: ['no src change'] })

  // Paths come from -z output and each file is diffed on its own, so no header is ever parsed.
  const gaps = src.filter((p) => !MUTABLE.test(p)).map((p) => `unmutated ${p}`)
  const ranges = new Map()
  for (const p of src.filter((p) => MUTABLE.test(p))) {
    const list = hunkRanges(git(cwd, ['diff', '-U0', '--no-color', '--no-ext-diff', `${base}...HEAD`, '--', `:(literal)${p}`]))
    if (list.length) ranges.set(p, list)
    else gaps.push(`${p} only deletes lines`)
  }
  const mutated = [...ranges.keys()]
  if (ranges.size === 0) return result({ mutated, reasons: gaps })

  // --mutate splits on commas and reads glob characters, so such a path would not be scoped.
  const unscopable = mutated.filter((p) => /[,{}[\]!*?():\\]|(^|\/)#/.test(p))
  if (unscopable.length) return result({ mutated, reasons: unscopable.map((p) => `path the mutation tool cannot scope: ${p}`) })
  const adapter = pickAdapter(cwd)
  if (!adapter.id) return result({ mutated, reasons: [adapter.reason, ...gaps] })
  if (existsSync(join(cwd, REPORT))) return result({ adapter: adapter.id, mutated, reasons: ['an earlier reports/mutation/mutation.json exists; move it away first'] })

  const created = ['reports', join('reports', 'mutation'), '.stryker-tmp'].filter((p) => !existsSync(join(cwd, p)))
  let outcome
  try {
    const r = exec(join(cwd, 'node_modules', '.bin', 'stryker'), strykerArgs(ranges, cwd), cwd)
    if (r.error || r.status !== 0) outcome = result({ adapter: adapter.id, mutated, reasons: [`stryker exit ${r.status ?? r.signal ?? r.error?.code}`] })
    else if (!existsSync(join(cwd, REPORT))) outcome = result({ adapter: adapter.id, mutated, reasons: ['stryker produced no report'] })
    else {
      let report
      try { report = JSON.parse(readFileSync(join(cwd, REPORT), 'utf8')) } catch { report = null }
      if (!report) outcome = result({ adapter: adapter.id, mutated, reasons: ['unreadable stryker report'] })
      else {
      const survived = survivors(report, ranges)
      const ignored = ignoredMutants(report, ranges)
      const reasons = [...(survived.length ? ['survived'] : []), ...(ignored.length ? ['ignored'] : []), ...mutated.filter((f) => !report.files?.[f]).map((f) => `not in report ${f}`), ...gaps]
      outcome = { adapter: adapter.id, passed: reasons.length === 0, survived, ignored, mutated, reasons }
      }
    }
  } finally {
    rmSync(join(cwd, REPORT), { force: true })
    for (const p of created.reverse()) rmSync(join(cwd, p), { recursive: true, force: true })
  }
  // The tree was clean before the run. Anything left now (an in place run, a custom temp dir) is the tool's,
  // and possibly mutated source: report it and touch nothing.
  const left = git(cwd, ['status', '--porcelain', '-z', '--no-renames']).split('\0').filter(Boolean).map((e) => e.slice(3))
  if (left.length) return { ...outcome, passed: false, reasons: [...outcome.reasons, `the mutation tool left changes in the tree: ${left.join(', ')}`] }
  return outcome
}
