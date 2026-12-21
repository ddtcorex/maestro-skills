import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_TIERS } from './rules.js'
import { defaultProtectedPaths, guardConfigPaths } from './paths.js'
import { TIERS, type Tier } from './tiers.js'

export interface GuardBlacklistConfig {
  patterns: string[]
  placeholders: Record<string, string>
}

/**
 * Schema v2 of the shared guard policy. Every decision the pipeline makes is a
 * lookup on this object: `classify` produces a rule id, `decide` maps it
 * through `rules`, and the lists feed the classifier's path/branch checks.
 */
export interface GuardConfigV2 {
  rules: Record<string, Tier>
  protectedBranches: string[]
  protectedPaths: string[]
  guardPaths: string[]
  journal: { enabled: boolean; retainDays: number; retainFiles: number; allowCounters: boolean }
  workingDirContainment: { enabled: boolean; spillReads: boolean }
  blacklist?: GuardBlacklistConfig
}

/**
 * Built-in defaults. Protection is ON for everything that can be on: a missing,
 * unreadable or half-written config must never turn a gate off, so every
 * fallback path lands here rather than on an empty object.
 */
export const DEFAULT_CONFIG: GuardConfigV2 = {
  rules: { ...DEFAULT_TIERS },
  protectedBranches: ['master', 'main'],
  protectedPaths: defaultProtectedPaths(),
  guardPaths: guardConfigPaths(),
  journal: { enabled: true, retainDays: 30, retainFiles: 14, allowCounters: true },
  workingDirContainment: { enabled: true, spillReads: true },
}

export type ConfigSource = 'default' | 'user' | 'project' | 'surface'

export interface GuardResolution {
  config: GuardConfigV2
  sources: Record<string, ConfigSource>
  problems: string[]
}

export interface ResolveGuardConfigInput {
  base?: Partial<GuardConfigV2>
  surface?: string
  user?: unknown
  project?: unknown
}

const TIER_RANK: Record<Tier, number> = { allow: 0, journal: 1, ask: 2, deny: 3 }
const TOP_KEYS = new Set(['rules', 'protectedBranches', 'protectedPaths', 'guardPaths', 'journal', 'workingDirContainment', 'blacklist'])

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function cloneConfig(c: GuardConfigV2): GuardConfigV2 {
  const out: GuardConfigV2 = {
    rules: { ...c.rules },
    protectedBranches: [...c.protectedBranches],
    protectedPaths: [...c.protectedPaths],
    guardPaths: [...c.guardPaths],
    journal: { ...c.journal },
    workingDirContainment: { ...c.workingDirContainment },
  }
  if (c.blacklist) {
    out.blacklist = { patterns: [...c.blacklist.patterns], placeholders: { ...c.blacklist.placeholders } }
  }
  return out
}

function unionInto(current: string[], additions: string[]): boolean {
  let changed = false
  for (const item of additions) {
    if (!current.includes(item)) {
      current.push(item)
      changed = true
    }
  }
  return changed
}

function readList(raw: unknown, key: string, scope: string, problems: string[]): string[] | undefined {
  if (!Array.isArray(raw)) {
    problems.push(`${scope} config ${key} must be an array of strings; ignored`)
    return undefined
  }
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string') out.push(item)
    else problems.push(`${scope} config ${key} entries must be strings; dropped non-string entry`)
  }
  return out
}

function positiveInt(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined
}

function applyRules(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfigV2,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (!isPlainObject(raw)) {
    problems.push(`${scope} config rules must be an object of rule id to tier; ignored`)
    return
  }
  let touched = false
  for (const [rule, value] of Object.entries(raw)) {
    if (typeof value !== 'string' || !TIERS.includes(value as Tier)) {
      problems.push(`${scope} config rules.${rule} must be one of allow|journal|ask|deny; ignored`)
      continue
    }
    const tier = value as Tier
    if (scope === 'user') {
      config.rules[rule] = tier
      touched = true
      continue
    }
    const effective = config.rules[rule] ?? DEFAULT_TIERS[rule] ?? 'allow'
    if (TIER_RANK[tier] > TIER_RANK[effective]) {
      config.rules[rule] = tier
      touched = true
    } else {
      problems.push(`project config rules.${rule}: ${tier} would not raise the effective tier ${effective}; ignored`)
    }
  }
  if (touched) sources.rules = scope
}

function applyList(
  raw: unknown,
  key: 'protectedBranches' | 'protectedPaths' | 'guardPaths',
  scope: 'user' | 'project',
  config: GuardConfigV2,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (raw === undefined) return
  const list = readList(raw, key, scope, problems)
  if (!list) return
  if (unionInto(config[key], list)) sources[key] = scope
}

function applySwitch(
  raw: unknown,
  key: string,
  scope: 'user' | 'project',
  current: boolean,
  set: (value: boolean) => void,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (typeof raw !== 'boolean') {
    problems.push(`${scope} config ${key} must be a boolean; ignored`)
    return
  }
  if (scope === 'user') {
    set(raw)
    sources[key] = 'user'
    return
  }
  if (!raw) {
    problems.push(`project config ${key} cannot turn a protection off; ignored`)
    return
  }
  if (!current) {
    set(true)
    sources[key] = 'project'
  }
}

function applyJournal(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfigV2,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (!isPlainObject(raw)) {
    problems.push(`${scope} config journal must be an object; ignored`)
    return
  }
  for (const key of Object.keys(raw)) {
    if (!['enabled', 'retainDays', 'retainFiles', 'allowCounters'].includes(key)) {
      problems.push(`${scope} config has unknown key journal.${key}; dropped`)
    }
  }
  if (raw.enabled !== undefined) {
    applySwitch(raw.enabled, 'journal.enabled', scope, config.journal.enabled, (v) => { config.journal.enabled = v }, sources, problems)
  }
  if (scope === 'project') {
    for (const key of ['retainDays', 'retainFiles', 'allowCounters'] as const) {
      if (raw[key] !== undefined) problems.push(`project config journal.${key} is user-only; ignored`)
    }
    return
  }
  if (raw.retainDays !== undefined) {
    const n = positiveInt(raw.retainDays)
    if (n === undefined) problems.push('user config journal.retainDays must be a positive integer; ignored')
    else {
      config.journal.retainDays = n
      sources['journal.retainDays'] = 'user'
    }
  }
  if (raw.retainFiles !== undefined) {
    const n = positiveInt(raw.retainFiles)
    if (n === undefined) problems.push('user config journal.retainFiles must be a positive integer; ignored')
    else {
      config.journal.retainFiles = n
      sources['journal.retainFiles'] = 'user'
    }
  }
  if (raw.allowCounters !== undefined) {
    if (typeof raw.allowCounters !== 'boolean') problems.push('user config journal.allowCounters must be a boolean; ignored')
    else {
      config.journal.allowCounters = raw.allowCounters
      sources['journal.allowCounters'] = 'user'
    }
  }
}

function applyContainment(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfigV2,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (!isPlainObject(raw)) {
    problems.push(`${scope} config workingDirContainment must be an object; ignored`)
    return
  }
  for (const key of Object.keys(raw)) {
    if (!['enabled', 'spillReads'].includes(key)) {
      problems.push(`${scope} config has unknown key workingDirContainment.${key}; dropped`)
    }
  }
  if (raw.enabled !== undefined) {
    applySwitch(raw.enabled, 'workingDirContainment.enabled', scope, config.workingDirContainment.enabled, (v) => { config.workingDirContainment.enabled = v }, sources, problems)
  }
  if (raw.spillReads !== undefined) {
    applySwitch(raw.spillReads, 'workingDirContainment.spillReads', scope, config.workingDirContainment.spillReads, (v) => { config.workingDirContainment.spillReads = v }, sources, problems)
  }
}

function applyBlacklist(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfigV2,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (scope === 'project') {
    problems.push('project config blacklist is user-only and never applied; put private words in the user config')
    return
  }
  if (!isPlainObject(raw)) {
    problems.push('user config blacklist must be an object with patterns and placeholders; ignored')
    return
  }
  const patterns: string[] = []
  const placeholders: Record<string, string> = {}
  let accepted = false
  for (const key of Object.keys(raw)) {
    if (key !== 'patterns' && key !== 'placeholders') problems.push(`user config has unknown key blacklist.${key}; dropped`)
  }
  if (raw.patterns !== undefined) {
    if (!Array.isArray(raw.patterns) || raw.patterns.some((p) => typeof p !== 'string')) {
      problems.push('user config blacklist.patterns must be an array of strings; ignored')
    } else {
      patterns.push(...(raw.patterns as string[]))
      accepted = true
    }
  }
  if (raw.placeholders !== undefined) {
    if (!isPlainObject(raw.placeholders) || Object.values(raw.placeholders).some((v) => typeof v !== 'string')) {
      problems.push('user config blacklist.placeholders must be an object of strings; ignored')
    } else {
      Object.assign(placeholders, raw.placeholders)
      accepted = true
    }
  }
  if (accepted) {
    config.blacklist = { patterns, placeholders }
    sources.blacklist = 'user'
  }
}

function applyLayer(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfigV2,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (raw === undefined) return
  if (!isPlainObject(raw)) {
    problems.push(`${scope} config must be a JSON object; ignored`)
    return
  }
  for (const key of Object.keys(raw)) {
    if (key === 'cwdContainment') {
      problems.push(`${scope} config uses cwdContainment; rename it to workingDirContainment`)
    } else if (!TOP_KEYS.has(key)) {
      problems.push(`${scope} config has unknown key ${key}; dropped`)
    }
  }
  if (raw.rules !== undefined) applyRules(raw.rules, scope, config, sources, problems)
  if (raw.protectedBranches !== undefined) applyList(raw.protectedBranches, 'protectedBranches', scope, config, sources, problems)
  if (raw.protectedPaths !== undefined) applyList(raw.protectedPaths, 'protectedPaths', scope, config, sources, problems)
  if (raw.guardPaths !== undefined) applyList(raw.guardPaths, 'guardPaths', scope, config, sources, problems)
  if (raw.journal !== undefined) applyJournal(raw.journal, scope, config, sources, problems)
  if (raw.workingDirContainment !== undefined) applyContainment(raw.workingDirContainment, scope, config, sources, problems)
  if (raw.blacklist !== undefined) applyBlacklist(raw.blacklist, scope, config, sources, problems)
}

/**
 * Merge the built-in defaults, an optional surface base, the user file and the
 * project file per field. A project layer can only tighten: rule tiers raise
 * the user's effective tier, lists union, switches turn on. Invalid keys are
 * dropped per key with a message; no layer can remove a default entry.
 */
export function resolveGuardConfig(input: ResolveGuardConfigInput = {}): GuardResolution {
  const config = cloneConfig(DEFAULT_CONFIG)
  const sources: Record<string, ConfigSource> = {
    rules: 'default',
    protectedBranches: 'default',
    protectedPaths: 'default',
    guardPaths: 'default',
    'journal.enabled': 'default',
    'journal.retainDays': 'default',
    'journal.retainFiles': 'default',
    'journal.allowCounters': 'default',
    'workingDirContainment.enabled': 'default',
    'workingDirContainment.spillReads': 'default',
  }
  const problems: string[] = []
  if (input.base && isPlainObject(input.base)) {
    const base = input.base as Partial<GuardConfigV2>
    if (isPlainObject(base.rules)) {
      Object.assign(config.rules, base.rules)
      sources.rules = 'surface'
    }
    for (const key of ['protectedBranches', 'protectedPaths', 'guardPaths'] as const) {
      if (Array.isArray(base[key])) {
        config[key] = [...base[key]!]
        sources[key] = 'surface'
      }
    }
    if (isPlainObject(base.journal)) {
      Object.assign(config.journal, base.journal)
      if (base.journal.enabled !== undefined) sources['journal.enabled'] = 'surface'
      if (base.journal.retainDays !== undefined) sources['journal.retainDays'] = 'surface'
      if (base.journal.retainFiles !== undefined) sources['journal.retainFiles'] = 'surface'
      if (base.journal.allowCounters !== undefined) sources['journal.allowCounters'] = 'surface'
    }
    if (isPlainObject(base.workingDirContainment)) {
      Object.assign(config.workingDirContainment, base.workingDirContainment)
      if (base.workingDirContainment.enabled !== undefined) sources['workingDirContainment.enabled'] = 'surface'
      if (base.workingDirContainment.spillReads !== undefined) sources['workingDirContainment.spillReads'] = 'surface'
    }
    if (base.blacklist !== undefined) {
      config.blacklist = { patterns: [...base.blacklist.patterns], placeholders: { ...base.blacklist.placeholders } }
      sources.blacklist = 'surface'
    }
  }
  applyLayer(input.user, 'user', config, sources, problems)
  applyLayer(input.project, 'project', config, sources, problems)
  return { config, sources, problems }
}

function expandHome(p: string): string {
  if (p === '~') return homedir()
  if (p.startsWith('~/')) return join(homedir(), p.slice(2))
  return p
}

/** Kill switch for tests and e2e control runs: `MAESTRO_GUARD_DISABLED=1`. */
export function guardDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MAESTRO_GUARD_DISABLED === '1' || env.MAESTRO_GUARD_DISABLED === 'true'
}

/** User policy path: `MAESTRO_GUARD_USER_CONFIG`, else `$XDG_CONFIG_HOME/maestro/guard.json`. */
export function userConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.MAESTRO_GUARD_USER_CONFIG
  if (override) return expandHome(override)
  const base = env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(expandHome(base), 'maestro', 'guard.json')
}

function gitRoot(cwd: string): string | undefined {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return out || undefined
  } catch {
    return undefined
  }
}

/** Project policy path at the git root of `cwd`, or undefined outside a repository. */
export function projectConfigPath(cwd: string): string | undefined {
  const root = gitRoot(cwd)
  return root ? join(root, '.maestro', 'guard.json') : undefined
}

/** True when the project policy file is tracked by git (an untracked one is ignored). */
export function projectConfigTracked(cwd: string): boolean {
  const root = gitRoot(cwd)
  if (!root) return false
  try {
    const out = execFileSync('git', ['-C', root, 'ls-files', '--', '.maestro/guard.json'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return out.length > 0
  } catch {
    return false
  }
}

/**
 * Per-surface defaults. Each adapter adds its own credential file to the
 * protected paths and its host's hook configuration plus the engine's own
 * files to the tamper paths.
 */
function surfaceDefaults(surface: string, env: NodeJS.ProcessEnv): Partial<GuardConfigV2> {
  const home = homedir()
  const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const protectedPaths = [...DEFAULT_CONFIG.protectedPaths]
  const guardPaths = [...guardConfigPaths(undefined, env), userConfigPath(env), pluginRoot]
  if (surface === 'claude' || surface === 'claude-go') {
    protectedPaths.push(
      join(home, '.claude', '.credentials.json'),
      join(home, '.claude-go', '.credentials.json'),
      join(home, '.claude-go', 'settings.json'),
    )
    for (const profile of ['.claude', '.claude-go']) {
      const dir = join(home, profile)
      guardPaths.push(
        join(dir, 'settings.json'),
        join(dir, 'settings.local.json'),
        join(dir, 'plugins'),
      )
    }
  }
  if (surface === 'opencode') {
    protectedPaths.push(join(home, '.local', 'share', 'opencode', 'auth.json'))
    const configDir = join(env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode')
    guardPaths.push(
      join(configDir, 'opencode.jsonc'),
      join(configDir, 'opencode.json'),
      join(configDir, 'node_modules', '@ddtcorex', 'maestro-skills'),
    )
  }
  return { protectedPaths, guardPaths }
}

export interface LoadGuardConfigOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  surface?: string
}

/**
 * Read both policy files and resolve the effective config. A missing or
 * unparseable file is reported in `problems` and leaves the layers below it in
 * force; an untracked project file is ignored.
 */
export async function loadGuardConfig(options: LoadGuardConfigOptions = {}): Promise<GuardResolution> {
  const cwd = options.cwd ?? process.cwd()
  const env = options.env ?? process.env
  const problems: string[] = []
  let user: unknown
  const userPath = userConfigPath(env)
  if (existsSync(userPath)) {
    try {
      user = JSON.parse(readFileSync(userPath, 'utf8'))
    } catch (e) {
      problems.push(`user config ${userPath} is not valid JSON (${(e as Error).message}); built-in defaults stay in force`)
    }
  }
  let project: unknown
  const projectPath = projectConfigPath(cwd)
  if (projectPath && existsSync(projectPath)) {
    if (!projectConfigTracked(cwd)) {
      problems.push(`project config ${projectPath} is untracked by git; ignored`)
    } else {
      try {
        project = JSON.parse(readFileSync(projectPath, 'utf8'))
      } catch (e) {
        problems.push(`project config ${projectPath} is not valid JSON (${(e as Error).message}); ignored`)
      }
    }
  }
  const resolved = resolveGuardConfig({
    base: options.surface ? surfaceDefaults(options.surface, env) : undefined,
    surface: options.surface,
    user,
    project,
  })
  return { ...resolved, problems: [...problems, ...resolved.problems] }
}
