// Config resolution for the verification loop: defaults, then the user file
// (the ceiling), then the project file. One schema, unknown keys are errors.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { CLASSES, git } from './classify.mjs'

const MODES = ['gated', 'full']
export const USER_KEYS = ['mode', 'maxMode', 'autoMerge', 'floors', 'maxFixRounds', 'maxAutoMergeLines', 'deployRemotes']
export const PROJECT_KEYS = ['mode', 'checks', 'protectedPaths', 'deploysOnMerge', 'mutation']
const FLOOR_KEYS = ['clientPathPatterns', 'productionHosts']

function checkKeys(obj, allowed, scope) {
  if (obj === undefined) return
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(`invalid ${scope}: not an object`)
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) throw new Error(`unknown key ${scope}.${k}`)
}

function mode(value, scope) {
  if (value === undefined) return undefined
  if (!MODES.includes(value)) throw new Error(`invalid ${scope}: ${JSON.stringify(value)}`)
  return value
}

const rank = (m) => MODES.indexOf(m)

const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')
const isCount = (v, min) => Number.isInteger(v) && v >= min
const isGrants = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && Object.values(v).every((list) => isStrings(list) && list.every((c) => CLASSES.includes(c)))

function checkTypes(obj, rules, scope) {
  for (const [key, ok] of rules) if (obj?.[key] !== undefined && !ok(obj[key])) throw new Error(`invalid ${scope}.${key}`)
}

/** Effective loop config. Throws on any key or value outside the schema. */
export function resolve({ user, project, guard, guardPath, userPath, projectPath } = {}) {
  checkKeys(user, USER_KEYS, 'user')
  checkKeys(project, PROJECT_KEYS, 'project')
  checkKeys(user?.floors, FLOOR_KEYS, 'user.floors')
  checkTypes(user, [['autoMerge', isGrants], ['maxFixRounds', (v) => isCount(v, 1)], ['maxAutoMergeLines', (v) => isCount(v, 0)], ['deployRemotes', isStrings]], 'user')
  checkTypes(user?.floors, [['clientPathPatterns', isStrings], ['productionHosts', isStrings]], 'user.floors')
  checkTypes(project, [['protectedPaths', isStrings], ['deploysOnMerge', (v) => typeof v === 'boolean'], ['mutation', (v) => v === 'auto' || v === 'off']], 'project')

  const maxMode = mode(user?.maxMode, 'user.maxMode') ?? 'gated'
  const rejected = []
  let effective = 'gated'
  for (const [value, scope] of [[user?.mode, 'user.mode'], [project?.mode, 'project.mode']]) {
    const m = mode(value, scope)
    if (m === undefined) continue
    if (rank(m) > rank(maxMode)) { if (!rejected.includes('mode')) rejected.push('mode'); effective = maxMode }
    else effective = m
  }

  let checks
  if (project !== undefined && project !== null && Object.hasOwn(project, 'checks')) {
    checks = project.checks
    if (checks !== 'ci' && !(Array.isArray(checks) && checks.every((c) => typeof c === 'string'))) throw new Error('invalid project.checks')
  } else if (guard !== undefined && guard !== null && guard.verify !== undefined) {
    const verify = guard.verify
    if (!Array.isArray(verify) || verify.length === 0) throw new Error('invalid guard.verify')
    if (verify.some((s) => typeof s !== 'string' || s.trim() === '')) throw new Error('invalid guard.verify')
    if (new Set(verify).size !== verify.length) throw new Error('invalid guard.verify')
    checks = [...verify]
  } else {
    checks = []
  }

  return {
    mode: effective,
    maxMode,
    autoMerge: user?.autoMerge ?? {},
    floors: {
      clientPathPatterns: user?.floors?.clientPathPatterns ?? [],
      productionHosts: user?.floors?.productionHosts ?? [],
    },
    maxFixRounds: user?.maxFixRounds ?? 5,
    maxAutoMergeLines: user?.maxAutoMergeLines ?? 400,
    deployRemotes: (user?.deployRemotes ?? []).map((remote) => /^[a-z0-9.-]+\/[^\s]+$/i.test(remote) ? remote : normalizeRemote(remote)),
    checks,
    protectedPaths: project?.protectedPaths ?? [],
    deploysOnMerge: project?.deploysOnMerge ?? false,
    mutation: project?.mutation ?? 'auto',
    rejected,
    read: [userPath, projectPath, guardPath].filter((p, i) => p && [user, project, guard][i] !== undefined),
  }
}

function readJson(path) {
  if (!existsSync(path)) return undefined
  try { return JSON.parse(readFileSync(path, 'utf8')) }
  catch (e) { throw new Error(`invalid JSON in ${path}: ${e.message}`) }
}

export function userConfigPath(env = process.env) {
  if (env.MAESTRO_LOOP_USER_CONFIG) return env.MAESTRO_LOOP_USER_CONFIG
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'maestro', 'loop.json')
}

/** A staged file counts as tracked; an untracked config could differ per clone. */
export function assertTracked(cwd, rel) {
  try { git(cwd, ['ls-files', '--error-unmatch', '--', rel]) }
  catch { throw new Error(`${rel} is not tracked by git`) }
}

/** Both config files for a repo; a missing file is undefined. */
export function readConfigs(cwd, env = process.env) {
  const userPath = userConfigPath(env)
  const projectPath = join(cwd, '.maestro', 'loop.json')
  const guardPath = join(cwd, '.maestro', 'guard.json')
  if (existsSync(join(cwd, 'maestro-loop.json'))) throw new Error('maestro-loop.json moved to .maestro/loop.json')
  if (existsSync(projectPath)) assertTracked(cwd, '.maestro/loop.json')
  if (existsSync(guardPath)) assertTracked(cwd, '.maestro/guard.json')
  return { user: readJson(userPath), project: readJson(projectPath), guard: readJson(guardPath), userPath, projectPath, guardPath }
}

/** `host/owner/name` from an ssh or https remote URL. */
export function normalizeRemote(url) {
  let s = String(url).trim().replace(/\.git$/, '').replace(/\/$/, '')
  let host, path
  const scp = s.match(/^[^@/:]+@([^:/]+):(?!\d+\/)(.+)$/)
  if (scp) [, host, path] = scp
  else {
    const u = new URL(s)
    host = u.hostname
    path = u.pathname.replace(/^\//, '')
  }
  return `${host.toLowerCase()}/${path}`
}
