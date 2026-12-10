// Merge verdict from floors. Pure: every input is passed in.
// Each floor has a stable id that tests pin; all hits are reported.
import { spawnSync } from 'node:child_process'
import { matchGlob } from './classify.mjs'

const STOP = new Set(['F5-client', 'F6-prodhost'])

export function decide({ effective, remote, cwd, classified, text, ci, lastGate, head, mergeBase, mutation, promises }) {
  const floors = [
    ['F1-mode', effective.mode !== 'full'],
    ['F2-grant', !(effective.autoMerge[remote] ?? []).includes(classified.class)],
    ['F3-protected', classified.class === 'protected'],
    ['F4-large', classified.class === 'large'],
    ['F5-client', effective.floors.clientPathPatterns.some((p) => matchGlob(p, cwd))],
    ['F6-prodhost', effective.floors.productionHosts.some((h) => text.toLowerCase().includes(h.toLowerCase()))],
    ['F7-deploy', effective.deploysOnMerge === true && !(effective.deployRemotes ?? []).includes(remote)],
    ['F8-ci', ci !== 'green'],
    ['F9-gate', !lastGate || lastGate.head !== head || lastGate.green !== true],
    ['F10-proof', classified.class === 'src' && (effective.mutation === 'off' || mutation?.head !== head || mutation?.mergeBase !== mergeBase || mutation?.passed !== true)],
    ['F12-entry', effective.mode === 'full' && promises?.ok !== true],
    ['F13-runbook', effective.mode === 'full' && effective.deploysOnMerge === true && (effective.deployRemotes ?? []).includes(remote) && promises?.runbook !== true],
  ]
  const reasons = floors.filter(([, hit]) => hit).map(([id]) => id)
  const verdict = reasons.some((r) => STOP.has(r)) ? 'stop' : reasons.length ? 'gated' : 'merge'
  return { verdict, reasons }
}

/**
 * Every promise must name a check the gate runs or a runbook feature file, so
 * "done" is something the loop can point at. Existence only: F9 proves the checks.
 */
export function checkPromises(doc, { commands, exists }) {
  const list = Array.isArray(doc?.promises) ? doc.promises : []
  if (list.length === 0) return { ok: false, missing: ['no promises'] }
  const missing = []
  list.forEach((p, n) => {
    if (typeof p?.check === 'string') { if (!commands.includes(p.check)) missing.push(`check ${p.check}`) }
    else if (typeof p?.runbook === 'string' && typeof p?.feature === 'string') {
      const rel = `${p.runbook}/features/${p.feature}.md`
      if (rel.startsWith('/') || rel.split('/').includes('..')) missing.push(`runbook ${p.runbook} feature ${p.feature} escapes the repository`)
      else if (!exists(rel)) missing.push(`runbook ${p.runbook} feature ${p.feature}`)
    } else missing.push(`promise ${n + 1} names no check or runbook feature`)
  })
  return { ok: missing.length === 0, missing }
}

const defaultExec = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8' })

const GREEN = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED'])
const RED = new Set(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR'])
const PENDING = new Set(['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'])

// An empty rollup or a missing pipeline is ambiguous right after a push, so it is unknown.
function github(rollup) {
  if (rollup.length === 0) return 'unknown'
  const states = rollup.map((c) => (c.status && c.status !== 'COMPLETED' ? c.status : c.conclusion || c.state || ''))
  if (states.some((s) => RED.has(s))) return 'red'
  if (states.some((s) => PENDING.has(s) || s === '')) return 'pending'
  return states.every((s) => GREEN.has(s)) ? 'green' : 'unknown'
}

function gitlab(pipeline) {
  if (!pipeline) return 'unknown'
  const s = pipeline.status
  if (s === 'success') return 'green'
  if (s === 'failed' || s === 'canceled') return 'red'
  if (['running', 'pending', 'created', 'waiting_for_resource', 'preparing', 'scheduled'].includes(s)) return 'pending'
  return 'unknown'
}

/** CI state of the open PR or MR, only when its head is local HEAD; anything uncertain is unknown. */
export function ciState(cwd, remote, { exec = defaultExec, head } = {}) {
  if (!remote || remote === 'none' || !head) return 'unknown'
  try {
    const isGithub = remote.startsWith('github.com/')
    const r = isGithub
      ? exec('gh', ['pr', 'view', '--json', 'statusCheckRollup,headRefOid'], cwd)
      : exec('glab', ['mr', 'view', '--output', 'json'], cwd)
    if (r.error || r.status !== 0) return 'unknown'
    const data = JSON.parse(r.stdout)
    if ((isGithub ? data.headRefOid : data.sha) !== head) return 'unknown'
    return isGithub ? github(data.statusCheckRollup ?? []) : gitlab(data.head_pipeline)
  } catch {
    return 'unknown'
  }
}
