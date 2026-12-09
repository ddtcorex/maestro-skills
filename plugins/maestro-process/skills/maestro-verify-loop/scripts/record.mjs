// Run log, review queue and human labels. Private files outside every repo.
// Only decision metadata is written: no message text, no config values.
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const RUN_KEYS = ['kind', 'at', 'remote', 'branch', 'head', 'mode', 'class', 'verdict', 'reasons', 'round', 'outcome']
const QUEUE_KEYS = ['id', 'at', 'remote', 'head', 'class', 'verdict', 'by']
const CATEGORY = /^[a-z0-9-]{1,40}$/

export function stateDir(env = process.env) {
  if (env.MAESTRO_LOOP_STATE) return env.MAESTRO_LOOP_STATE
  return join(env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'maestro', 'loop')
}

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]))

function privateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
}

function append(dir, file, obj) {
  privateDir(dir)
  const path = join(dir, file)
  appendFileSync(path, JSON.stringify(obj) + '\n', { mode: 0o600 })
  chmodSync(path, 0o600)
}

/** Replace one small JSON state file. */
export function writeState(dir, file, obj) {
  privateDir(dir)
  const path = join(dir, file)
  writeFileSync(path, JSON.stringify(obj), { mode: 0o600 })
  chmodSync(path, 0o600)
}

export function removeState(dir, file) {
  rmSync(join(dir, file), { force: true })
}

export function readState(dir, file) {
  const path = join(dir, file)
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
}

export function readLines(dir, file) {
  const path = join(dir, file)
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}

export function appendRun(dir, run) { append(dir, 'runs.jsonl', pick(run, RUN_KEYS)) }

export function enqueue(dir, item) {
  const id = `${String(item.head).slice(0, 7)}-${readLines(dir, 'queue.jsonl').length + 1}`
  append(dir, 'queue.jsonl', pick({ ...item, id }, QUEUE_KEYS))
  return id
}

export const shouldSample = (n) => n > 0 && n % 5 === 0

export function label(dir, id, value, { terminal = false } = {}) {
  const ok = value === 'ok' || (value.startsWith('defect:') && CATEGORY.test(value.slice(7)))
  if (!ok) throw new Error(`invalid label ${JSON.stringify(value)}; use ok or defect:<lowercase-slug>`)
  if (!readLines(dir, 'queue.jsonl').some((q) => q.id === id)) throw new Error(`unknown queue id ${id}`)
  append(dir, 'labels.jsonl', { id, value, terminal, at: new Date().toISOString() })
}

// An agent runs without a terminal, so only labels a person typed in one count.
const humanLabels = (dir) => readLines(dir, 'labels.jsonl').filter((l) => l.terminal === true)

export function report(dir) {
  const rows = new Map()
  const row = (remote, cls) => {
    const key = `${remote}\u0000${cls}`
    if (!rows.has(key)) rows.set(key, { remote, class: cls, runs: 0, merge: 0, gated: 0, stop: 0, kept: 0, discarded: 0, labelled: 0, defects: 0 })
    return rows.get(key)
  }
  for (const r of readLines(dir, 'runs.jsonl')) {
    const x = row(r.remote, r.class)
    if (r.kind !== 'gate') {
      x.runs++
      if (r.verdict in x) x[r.verdict]++
    }
    if (r.outcome === 'keep') x.kept++
    if (r.outcome === 'discard') x.discarded++
  }
  const latest = new Map(humanLabels(dir).map((l) => [l.id, l.value]))
  for (const q of readLines(dir, 'queue.jsonl')) {
    const v = latest.get(q.id)
    if (v === undefined) continue
    const x = row(q.remote, q.class)
    x.labelled++
    if (v !== 'ok') x.defects++
  }
  // The design's proposed grant condition, after Hamel's 20 to 50 review range; a hint, never a grant.
  return [...rows.values()].map((x) => ({ ...x, eligible: x.labelled >= 20 && x.defects === 0 }))
}

/** Queue items with no label yet, oldest first. */
export function queue(dir) {
  const labelled = new Set(humanLabels(dir).map((l) => l.id))
  return readLines(dir, 'queue.jsonl').filter((q) => !labelled.has(q.id))
}
