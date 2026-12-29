import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_TIERS, RENAMED_RULES, RULE_IDS } from './rules.js'
import { defaultProtectedPaths, guardConfigPaths } from './paths.js'
import { TIERS, type Tier } from './tiers.js'

export type RuleId = (typeof RULE_IDS)[number]

/** A project's verification steps, or why the value could not be accepted. */
export type VerifySetting = { steps: string[] } | { error: string }

export interface GuardConfig {
  branches: string[]
  secrets: string[]
  locked: string[]
  rules: Record<RuleId, Tier>
  verify?: VerifySetting
  journalDays: number
  blacklist: string[]
}

const OWNER_VERIFY_SHAPE = 'owner config verify must be an object of remote to commands'

/** Accepts a non-empty array of non-empty, distinct strings; anything else is an error. */
export function parseVerify(raw: unknown): VerifySetting {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'verify must be a non-empty array of commands' }
  const steps: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim() === '') return { error: 'verify steps must be non-empty strings' }
    if (steps.includes(item)) return { error: `verify lists the same step twice: ${item}` }
    steps.push(item)
  }
  return { steps }
}

/**
 * Built-in defaults. Protection is ON for everything that can be on: a missing,
 * unreadable or half-written config must never turn a gate off, so every
 * fallback path lands here rather than on an empty object.
 */
export const DEFAULT_CONFIG: GuardConfig = {
  rules: { ...DEFAULT_TIERS } as Record<RuleId, Tier>,
  branches: ['master', 'main'],
  secrets: defaultProtectedPaths(),
  locked: guardConfigPaths(),
  journalDays: 30,
  blacklist: [],
}

export type ConfigSource = 'default' | 'user' | 'project' | 'surface'

export interface GuardResolution {
  config: GuardConfig
  sources: Record<string, ConfigSource>
  problems: string[]
}

export interface ProjectLayer {
  raw: unknown
  root?: string
}

export interface ResolveGuardConfigInput {
  base?: Partial<GuardConfig>
  surface?: string
  user?: unknown
  project?: unknown
  projectRoot?: string
  projects?: ProjectLayer[]
}

const TIER_RANK: Record<Tier, number> = { allow: 0, log: 1, ask: 2, deny: 3 }
const TOP_KEYS = new Set(['branches', 'secrets', 'locked', 'rules', 'verify', 'journalDays', 'blacklist'])
const RETIRED_KEYS: Record<string, string> = {
  protectedBranches: 'branches',
  protectedPaths: 'secrets',
  guardPaths: 'locked',
  journal: 'journalDays',
  workingDirContainment: 'rules (write-outside)',
  cwdContainment: 'rules (write-outside)',
}
const RULE_ID_SET = new Set<string>(RULE_IDS)

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function cloneConfig(c: GuardConfig): GuardConfig {
  const out: GuardConfig = {
    rules: { ...c.rules },
    branches: [...c.branches],
    secrets: [...c.secrets],
    locked: [...c.locked],
    journalDays: c.journalDays,
    blacklist: [...c.blacklist],
  }
  if (c.verify) out.verify = 'steps' in c.verify ? { steps: [...c.verify.steps] } : { error: c.verify.error }
  return out
}

function expandHome(p: string): string {
  if (p === '~') return homedir()
  if (p.startsWith('~/')) return join(homedir(), p.slice(2))
  if (p.startsWith('$HOME/')) return join(homedir(), p.slice(6))
  if (p.startsWith('${HOME}/')) return join(homedir(), p.slice(8))
  return p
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

/** Project paths are relative to the repository root; `~` works in both files. */
function resolveEntry(item: string, scope: 'user' | 'project', projectRoot?: string): string {
  const expanded = expandHome(item)
  if (isAbsolute(expanded)) return expanded
  if (scope === 'project' && projectRoot) return resolve(projectRoot, expanded)
  return expanded
}

function applyRules(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfig,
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
      problems.push(`${scope} config rules.${rule} must be one of allow|log|ask|deny; ignored`)
      continue
    }
    if (rule === 'locked') {
      problems.push(`${scope} config rules.locked is not a rule: locked is always deny; ignored`)
      continue
    }
    if (!RULE_ID_SET.has(rule)) {
      const renamed = RENAMED_RULES[rule]
      problems.push(renamed !== undefined
        ? `${scope} config rules.${rule} is an old rule name; use ${renamed} instead; ignored`
        : `${scope} config rules.${rule} is not a known rule; ignored`)
      continue
    }
    const tier = value as Tier
    const id = rule as RuleId
    if (scope === 'user') {
      config.rules[id] = tier
      touched = true
      continue
    }
    const effective = config.rules[id] ?? DEFAULT_TIERS[id] ?? 'allow'
    if (TIER_RANK[tier] > TIER_RANK[effective]) {
      config.rules[id] = tier
      touched = true
    } else {
      problems.push(`project config rules.${rule}: ${tier} would not raise the effective tier ${effective}; ignored`)
    }
  }
  if (touched) sources.rules = scope
}

function applyList(
  raw: unknown,
  key: 'branches' | 'secrets' | 'locked',
  scope: 'user' | 'project',
  config: GuardConfig,
  sources: Record<string, ConfigSource>,
  problems: string[],
  projectRoot?: string,
): void {
  if (raw === undefined) return
  const list = readList(raw, key, scope, problems)
  if (!list) return
  const entries = key === 'branches' ? list : list.map((item) => resolveEntry(item, scope, projectRoot))
  if (unionInto(config[key], entries)) sources[key] = scope
}

function applyVerify(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfig,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (scope === 'user') {
    // Applied per repository by ownerVerify(); only the mistakes are reported here.
    if (!isPlainObject(raw)) {
      problems.push(OWNER_VERIFY_SHAPE)
      return
    }
    for (const [remote, steps] of Object.entries(raw)) {
      const parsed = parseVerify(steps)
      if ('error' in parsed) problems.push(`owner config verify for ${remote}: ${parsed.error}`)
    }
    return
  }
  config.verify = parseVerify(raw)
  sources.verify = 'project'
}

function applyJournalDays(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfig,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (scope === 'project') {
    problems.push('project config journalDays is user-only; ignored')
    return
  }
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    problems.push('user config journalDays must be a non-negative integer; ignored')
    return
  }
  config.journalDays = raw
  sources.journalDays = 'user'
}

function applyBlacklist(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfig,
  sources: Record<string, ConfigSource>,
  problems: string[],
): void {
  if (scope === 'project') {
    problems.push('project config blacklist is user-only and never applied; put private words in the user config')
    return
  }
  if (!Array.isArray(raw) || raw.some((p) => typeof p !== 'string')) {
    problems.push('user config blacklist must be an array of strings; ignored')
    return
  }
  config.blacklist = [...(raw as string[])]
  sources.blacklist = 'user'
}

function applyLayer(
  raw: unknown,
  scope: 'user' | 'project',
  config: GuardConfig,
  sources: Record<string, ConfigSource>,
  problems: string[],
  projectRoot?: string,
): void {
  if (raw === undefined) return
  if (!isPlainObject(raw)) {
    problems.push(`${scope} config must be a JSON object; ignored`)
    return
  }
  for (const key of Object.keys(raw)) {
    if (!TOP_KEYS.has(key)) {
      const retired = RETIRED_KEYS[key]
      problems.push(retired !== undefined
        ? `${scope} config uses retired key ${key}; use ${retired} instead`
        : `${scope} config has unknown key ${key}; dropped`)
    }
  }
  if (raw.rules !== undefined) applyRules(raw.rules, scope, config, sources, problems)
  if (raw.branches !== undefined) applyList(raw.branches, 'branches', scope, config, sources, problems, projectRoot)
  if (raw.secrets !== undefined) applyList(raw.secrets, 'secrets', scope, config, sources, problems, projectRoot)
  if (raw.locked !== undefined) applyList(raw.locked, 'locked', scope, config, sources, problems, projectRoot)
  if (raw.verify !== undefined) applyVerify(raw.verify, scope, config, sources, problems)
  if (raw.journalDays !== undefined) applyJournalDays(raw.journalDays, scope, config, sources, problems)
  if (raw.blacklist !== undefined) applyBlacklist(raw.blacklist, scope, config, sources, problems)
}

/**
 * Merge the built-in defaults, an optional surface base, the user file and the
 * project files per field. A project layer can only tighten: rule tiers raise
 * the user's effective tier, lists union. Invalid keys are dropped per key with
 * a message; no layer can remove a default entry.
 */
export function resolveGuardConfig(input: ResolveGuardConfigInput = {}): GuardResolution {
  const config = cloneConfig(DEFAULT_CONFIG)
  const sources: Record<string, ConfigSource> = {
    rules: 'default',
    branches: 'default',
    secrets: 'default',
    locked: 'default',
    journalDays: 'default',
    blacklist: 'default',
  }
  const problems: string[] = []
  if (input.base && isPlainObject(input.base)) {
    const base = input.base as Partial<GuardConfig>
    if (isPlainObject(base.rules)) {
      Object.assign(config.rules, base.rules)
      sources.rules = 'surface'
    }
    for (const key of ['branches', 'secrets', 'locked'] as const) {
      if (Array.isArray(base[key])) {
        unionInto(config[key], base[key]!)
        sources[key] = 'surface'
      }
    }
    if (base.verify !== undefined) {
      config.verify = base.verify
      sources.verify = 'surface'
    }
    if (typeof base.journalDays === 'number') {
      config.journalDays = base.journalDays
      sources.journalDays = 'surface'
    }
    if (Array.isArray(base.blacklist)) {
      config.blacklist = [...base.blacklist]
      sources.blacklist = 'surface'
    }
  }
  applyLayer(input.user, 'user', config, sources, problems)
  const layers: ProjectLayer[] = input.projects ?? (input.project !== undefined ? [{ raw: input.project, root: input.projectRoot }] : [])
  for (const layer of layers) applyLayer(layer.raw, 'project', config, sources, problems, layer.root)
  return { config, sources, problems }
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

export function repoRoot(cwd: string): string | undefined {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return out || undefined
  } catch {
    return undefined
  }
}

/** `git@host:group/app.git`, `ssh://`, `https://` and `host/group/app` all give `host/group/app`. */
export function normalizeRemote(url: string): string {
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i
  const bare = scheme.test(url)
    ? url.replace(scheme, '').replace(/^[^/]*@/, '').replace(/^([^/:]+):\d+/, '$1')
    : url.replace(/^[^/@]*@/, '').replace(/^([^/:]+):/, '$1/')
  return bare.replace(/\/+$/, '').replace(/\.git$/, '').toLowerCase()
}

/**
 * The verification steps the owner's file sets for this repository, matched by
 * the URL of any of its remotes. Undefined when it sets none. A file that
 * cannot be read as intended is an error, so a typo never turns the check off.
 */
export function ownerVerify(root: string, env: NodeJS.ProcessEnv = process.env): VerifySetting | undefined {
  const path = userConfigPath(env)
  if (!existsSync(path)) return undefined
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    return { error: `owner config ${path} is not valid JSON: ${(e as Error).message}` }
  }
  const verify = isPlainObject(raw) ? raw.verify : undefined
  if (verify === undefined) return undefined
  if (!isPlainObject(verify)) return { error: OWNER_VERIFY_SHAPE }
  let urls: string
  try {
    urls = execFileSync('git', ['config', '--get-regexp', '^remote\\..*\\.(push)?url$'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return undefined // no remote
  }
  const remotes = new Set(urls.split('\n').map((line) => normalizeRemote(line.slice(line.indexOf(' ') + 1))))
  let found: VerifySetting | undefined
  for (const [remote, value] of Object.entries(verify)) {
    if (!remotes.has(normalizeRemote(remote))) continue
    const parsed = parseVerify(value)
    if ('error' in parsed) return { error: `owner config verify for ${remote}: ${parsed.error}` }
    found = addSteps(found, parsed)
  }
  return found
}

/** Both lists must pass: the first one, then the steps only the second one has. */
export function addSteps(first: VerifySetting | undefined, second: VerifySetting | undefined): VerifySetting | undefined {
  if (first === undefined || second === undefined) return first ?? second
  if ('error' in first) return first
  if ('error' in second) return second
  return { steps: [...new Set([...first.steps, ...second.steps])] }
}

/** Project policy path at the repository root of `cwd`, or undefined outside a repository. */
export function projectConfigPath(cwd: string): string | undefined {
  const root = repoRoot(cwd)
  return root ? join(root, '.maestro', 'guard.json') : undefined
}

/** True when the project policy file is tracked by git (an untracked one is ignored). */
export function projectConfigTracked(cwd: string): boolean {
  const root = repoRoot(cwd)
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
 * secrets and its host's hook configuration plus the engine's own files to the
 * locked paths.
 */
function surfaceDefaults(surface: string, env: NodeJS.ProcessEnv): Partial<GuardConfig> {
  const home = homedir()
  const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const secrets = [...DEFAULT_CONFIG.secrets]
  const locked = [...guardConfigPaths(undefined, env), userConfigPath(env), pluginRoot]
  if (surface === 'claude' || surface === 'claude-go') {
    secrets.push(
      join(home, '.claude', '.credentials.json'),
      join(home, '.claude-go', '.credentials.json'),
      join(home, '.claude-go', 'settings.json'),
    )
    for (const profile of ['.claude', '.claude-go']) {
      const dir = join(home, profile)
      locked.push(
        join(dir, 'settings.json'),
        join(dir, 'settings.local.json'),
        join(dir, 'plugins'),
      )
    }
  }
  if (surface === 'opencode') {
    secrets.push(join(home, '.local', 'share', 'opencode', 'auth.json'))
    const configDir = join(env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode')
    locked.push(
      join(configDir, 'opencode.jsonc'),
      join(configDir, 'opencode.json'),
      join(configDir, 'node_modules', '@ddtcorex', 'maestro-skills'),
    )
  }
  if (surface === 'codex') {
    const dir = env.CODEX_HOME || join(home, '.codex')
    secrets.push(join(dir, 'auth.json'))
    // config.toml holds the plugin switch and the hook trust; a project's own copy can turn hooks off.
    locked.push(join(dir, 'config.toml'), join(dir, 'hooks.json'), join(dir, 'plugins'), '.codex/config.toml', '.codex/hooks.json')
  }
  if (surface === 'antigravity') {
    secrets.push(join(home, '.config', 'antigravity'))
    // plugins.json and the hook switches decide what loads and what runs; a project's own copy can turn hooks off.
    locked.push(
      join(home, '.gemini', 'config', 'plugins.json'),
      join(home, '.gemini', 'config', 'hooks.json'),
      join(home, '.gemini', 'config', 'config.json'),
      join(home, '.gemini', 'config', 'plugins'),
      '.agents/hooks.json',
      '.agents/plugins.json',
      '.agents/plugins',
    )
  }
  return { secrets, locked }
}

export interface LoadGuardConfigOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  surface?: string
  /** Extra project layers (one per repository a command targets). */
  projects?: ProjectLayer[]
}

/** Read one project config file as a layer, reporting untracked and invalid files. */
export function readProjectLayer(root: string, problems: string[]): ProjectLayer | undefined {
  const projectPath = join(root, '.maestro', 'guard.json')
  if (!existsSync(projectPath)) return undefined
  if (!projectConfigTracked(root)) {
    problems.push(`project config ${projectPath} is untracked by git; ignored`)
    return undefined
  }
  try {
    return { raw: JSON.parse(readFileSync(projectPath, 'utf8')), root }
  } catch (e) {
    problems.push(`project config ${projectPath} is not valid JSON (${(e as Error).message}); ignored`)
    return undefined
  }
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
  const layers: ProjectLayer[] = options.projects ? [...options.projects] : []
  let owner: VerifySetting | undefined
  if (!options.projects) {
    const root = repoRoot(cwd)
    if (root) {
      owner = ownerVerify(root, env)
      const layer = readProjectLayer(root, problems)
      if (layer) layers.push(layer)
    }
  }
  const resolved = resolveGuardConfig({
    base: options.surface ? surfaceDefaults(options.surface, env) : undefined,
    surface: options.surface,
    user,
    projects: layers,
  })
  if (owner !== undefined) {
    resolved.config.verify = addSteps(resolved.config.verify, owner)
    resolved.sources.verify = 'user'
  }
  return { ...resolved, problems: [...problems, ...resolved.problems] }
}
