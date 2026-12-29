#!/usr/bin/env node
// Verification loop CLI. Every command prints one JSON object on stdout.
// Any error fails closed: verdict gated, reason error, exit 0.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { baseHasFor, classify, diffFiles, git } from './classify.mjs'
import { checkPromises, ciState, decide } from './decide.mjs'
import { checkId, compare, deriveChecks, roundVerdict, runChecks } from './gate.mjs'
import { appendRun, enqueue, label, queue, readLines, readState, removeState, report, shouldSample, stateDir, writeState } from './record.mjs'
import { runMutation } from './mutate.mjs'
import { staleness } from './stale.mjs'
import { assertTracked, normalizeRemote, readConfigs, resolve } from './resolve.mjs'

function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = {}
  const args = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (!a.startsWith('--')) { args.push(a); continue }
    const next = rest[i + 1]
    if (next === undefined || next.startsWith('--')) flags[a.slice(2)] = true
    else { flags[a.slice(2)] = next; i++ }
  }
  return { command, flags, args }
}

/** Facts about the repo every command shares. Read only. */
function repoFacts(cwd, base) {
  const read = (args) => git(cwd, args).trim()
  if (typeof base !== 'string') throw new Error('missing --base <ref>')
  let remote = 'none'
  try { remote = normalizeRemote(read(['remote', 'get-url', 'origin'])) } catch { /* no origin: logged as none */ }
  if (read(['status', '--porcelain']) !== '') throw new Error('working tree has uncommitted changes; commit or stash them, the loop judges commits only')
  const top = read(['rev-parse', '--show-toplevel'])
  const branch = read(['rev-parse', '--abbrev-ref', 'HEAD'])
  return {
    remote, branch,
    head: read(['rev-parse', 'HEAD']),
    mergeBase: read(['merge-base', base, 'HEAD']),
    key: `${createHash('sha1').update(top).digest('hex').slice(0, 12)}-${branch.replace(/[^\w.-]/g, '_')}`,
  }
}

function classified(cwd, base, eff) {
  return classify({ files: diffFiles(cwd, base), baseHas: baseHasFor(cwd, base), protectedPaths: eff.protectedPaths, maxLines: eff.maxAutoMergeLines })
}

function gate({ cwd, flags }) {
  const eff = resolve(readConfigs(cwd))
  const repo = repoFacts(cwd, flags.base)
  const dir = stateDir()
  const { commands, notDerivable } = eff.checks === 'ci' ? deriveChecks(cwd) : { commands: eff.checks, notDerivable: [] }
  const results = runChecks(commands, { cwd })
  const failing = results.filter((r) => !r.ok).length

  if (flags.baseline) {
    if (typeof flags.promises === 'string') {
      const hash = checkId(readFileSync(promisesPath(cwd, flags.promises), 'utf8'))
      const earlier = readState(dir, `promises-${repo.key}.json`)
      if (repo.head !== repo.mergeBase) throw new Error('promises register only before the work: HEAD must be the merge base')
      if (earlier && earlier.hash !== hash) throw new Error('promises already registered for this branch with different content')
      writeState(dir, `promises-${repo.key}.json`, { hash })
    }
    writeState(dir, `gate-${repo.head}.json`, { head: repo.head, results: results.map((r) => ({ id: checkId(r.command), ok: r.ok })) })
    return { head: repo.head, results, notDerivable, newRed: [], preexistingRed: results.filter((r) => !r.ok).map((r) => r.command), green: failing === 0 && results.length > 0 && notDerivable.length === 0 }
  }

  const baseline = readState(dir, `gate-${repo.mergeBase}.json`)?.results
  const cmp = compare(baseline, results)
  const reasons = [
    ...(results.length === 0 ? ['no-checks'] : []),
    ...(notDerivable.length ? ['not-derivable'] : []),
    ...(cmp.newRed.length ? ['new-red'] : []),
  ]
  const green = cmp.green && notDerivable.length === 0
  const cls = classified(cwd, flags.base, eff)
  const out = { head: repo.head, results, notDerivable, ...cmp, green, reasons, baseline: Boolean(baseline) }

  if (flags.round !== undefined) {
    const n = Number(flags.round)
    if (!Number.isInteger(n) || n < 1) throw new Error('--round needs a positive integer')
    if (n > eff.maxFixRounds) throw new Error(`round ${n} exceeds maxFixRounds ${eff.maxFixRounds}`)
    // The reference is the last kept point: seeded from the gate run before round 1, moved only on keep.
    let last = readState(dir, `round-${repo.key}.json`)
    if (!last) {
      const prior = readState(dir, `gate-head-${repo.key}.json`)
      if (!prior) throw new Error('no earlier gate run on this branch to compare the round with')
      last = { head: prior.head, failing: prior.failing }
      writeState(dir, `round-${repo.key}.json`, last)
    }
    Object.assign(out, { round: n, ...roundVerdict({ last, current: { head: repo.head, failing }, protectedHits: cls.protectedHits }) })
    if (out.outcome === 'keep') writeState(dir, `round-${repo.key}.json`, { head: repo.head, failing })
  } else removeState(dir, `round-${repo.key}.json`)

  writeState(dir, `gate-head-${repo.key}.json`, { head: repo.head, green, failing })
  appendRun(dir, {
    kind: 'gate', at: new Date().toISOString(), remote: repo.remote, branch: repo.branch, head: repo.head, mode: eff.mode,
    class: cls.class, verdict: green ? 'pass' : 'fail', reasons, round: out.round, outcome: out.outcome,
  })
  return out
}

/** A file every clone has: on disk and tracked by git. */
function isTracked(cwd, rel) {
  try { assertTracked(cwd, rel) } catch { return false }
  return existsSync(join(cwd, rel))
}

const promisesPath = (cwd, path) => (isAbsolute(path) ? path : join(cwd, path))

/** Promises must be the ones registered at the baseline: written before the work, not after the results. */
function readPromises(cwd, path, eff, registered) {
  if (typeof path !== 'string') return { ok: false, missing: ['no --promises file'] }
  let raw, doc
  try { raw = readFileSync(promisesPath(cwd, path), 'utf8'); doc = JSON.parse(raw) } catch { return { ok: false, missing: ['unreadable promises file'] } }
  const commands = eff.checks === 'ci' ? deriveChecks(cwd).commands : eff.checks
  const { missing } = checkPromises(doc, { commands, exists: (p) => isTracked(cwd, p) })
  if (!registered) missing.push('promises not registered at gate --baseline')
  else if (registered.hash !== checkId(raw)) missing.push('promises changed since gate --baseline')
  const runbook = Array.isArray(doc?.promises) && doc.promises.some((p) => typeof p?.runbook === 'string' && typeof p?.feature === 'string')
  return { ok: missing.length === 0, missing, runbook }
}

function decideCommand({ cwd, flags }) {
  const eff = resolve(readConfigs(cwd))
  const repo = repoFacts(cwd, flags.base)
  const dir = stateDir()
  const cls = classified(cwd, flags.base, eff)
  const promises = readPromises(cwd, flags.promises, eff, readState(dir, `promises-${repo.key}.json`))
  const range = `${repo.mergeBase}..HEAD`
  const text = git(cwd, ['log', '--format=%B', range]) + git(cwd, ['diff', `${repo.mergeBase}...HEAD`])
  const out = decide({
    effective: eff, remote: repo.remote, cwd, classified: cls, text,
    ci: ciState(cwd, repo.remote, { head: repo.head }), lastGate: readState(dir, `gate-head-${repo.key}.json`), head: repo.head,
    mutation: readState(dir, `mutate-${repo.head}.json`), mergeBase: repo.mergeBase,
    promises,
  })
  const at = new Date().toISOString()
  appendRun(dir, { kind: 'decide', at, remote: repo.remote, branch: repo.branch, head: repo.head, mode: eff.mode, class: cls.class, ...out })
  const decided = readLines(dir, 'runs.jsonl').filter((r) => r.kind === 'decide').length
  const by = out.verdict === 'merge' ? 'decide' : shouldSample(decided) ? 'sample' : undefined
  const queued = by && enqueue(dir, { at, remote: repo.remote, head: repo.head, class: cls.class, verdict: out.verdict, by })
  return { ...out, promiseGaps: promises.missing, class: cls.class, protectedHits: cls.protectedHits, lines: cls.lines, mode: eff.mode, rejected: eff.rejected, queued }
}

function mutateCommand({ cwd, flags }) {
  const eff = resolve(readConfigs(cwd))
  const repo = repoFacts(cwd, flags.base)
  const out = eff.mutation === 'off'
    ? { adapter: null, passed: false, survived: [], mutated: [], reasons: ['mutation off'] }
    : runMutation({ cwd, base: flags.base, protectedPaths: eff.protectedPaths })
  writeState(stateDir(), `mutate-${repo.head}.json`, { head: repo.head, mergeBase: repo.mergeBase, passed: out.passed })
  return { head: repo.head, ...out }
}

const commands = {
  resolve: ({ cwd }) => resolve(readConfigs(cwd)),
  gate,
  decide: decideCommand,
  mutate: mutateCommand,
  report: () => ({ rows: report(stateDir()) }),
  queue: () => ({ items: queue(stateDir()) }),
  stale: ({ cwd, args: [runbook] }) => {
    if (!runbook) throw new Error('usage: stale <runbook SKILL.md>')
    return staleness(cwd, runbook)
  },
  label: ({ args: [id, value] }) => {
    if (!id || !value) throw new Error('usage: label <queue id> ok|defect:<slug>')
    const terminal = process.stdin.isTTY === true
    label(stateDir(), id, value, { terminal })
    return terminal ? { labelled: id, value, counted: true } : { labelled: id, value, counted: false, note: 'not run from a terminal: recorded, but report and queue count only labels a person typed' }
  },
}

export async function main(argv, { cwd = process.cwd() } = {}) {
  try {
    const { command, flags, args } = parseArgs(argv)
    const fn = commands[command]
    if (!fn) throw new Error(`unknown command ${command ?? '(none)'}; expected one of ${Object.keys(commands).join(', ')}`)
    // Project config, checks and CI files live at the repo root, wherever the agent stands.
    let root = cwd
    try { root = git(cwd, ['rev-parse', '--show-toplevel']).trim() } catch { /* not a repo: commands that need one fail later */ }
    return await fn({ cwd: root, flags, args })
  } catch (e) {
    return { verdict: 'gated', reasons: ['error'], error: e.message }
  }
}

const out = await main(process.argv.slice(2))
process.stdout.write(JSON.stringify(out) + '\n')
