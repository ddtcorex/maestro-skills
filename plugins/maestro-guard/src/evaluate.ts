import { execFileSync } from 'node:child_process'
import { loadGuardConfig, readProjectLayer, type GuardConfig, type ProjectLayer } from './config.js'
import { hiddenDirs, targetRepos } from './repos.js'
import { checkPushes } from './push-check.js'
import { extractCommandText, parseCommand, unwrapSegments, withHidden } from './parse.js'
import { classifyAll, type ClassifyContext, type Verdict } from './rules.js'
import { decide, renderReason } from './decide.js'
import { redact } from './redact.js'
import type { Tier } from './tiers.js'

export interface GuardCall {
  tool: string
  args: unknown
  cwd?: string
}

export interface Finding extends Verdict {
  level: Tier
}

export interface Evaluation {
  /** `allow` when findings is empty. */
  level: Tier
  /** Every finding with level above allow. */
  findings: Finding[]
  /** The findings at `level`. */
  top: Finding[]
  /** Names every rule in `top`. */
  reason: string
  config: GuardConfig
  problems: string[]
}

export interface EvaluateOptions {
  surface?: string
  env?: NodeJS.ProcessEnv
  /** Pre-loaded config (adapters that already read it). */
  config?: GuardConfig
  problems?: string[]
  /** Also read `secrets` and `locked` names relative to the directories the command runs in. */
  namesFromDirs?: boolean
  branchOfFn?: (dir: string) => string | undefined
  classifyAllFn?: (ctx: ClassifyContext) => Verdict[]
}

/** Branch of the repository at `dir`; undefined when unreadable or empty. */
export function branchOf(dir: string): string | undefined {
  if (!dir) return undefined
  try {
    return execFileSync('git', ['branch', '--show-current'], { cwd: dir, timeout: 800, encoding: 'utf-8' }).trim() || undefined
  } catch {
    return undefined
  }
}

const TIER_RANK: Record<Tier, number> = { allow: 0, log: 1, ask: 2, deny: 3 }

/** The one evaluation every adapter calls: classify every rule, resolve each level, strictest wins. */
export async function evaluateCall(call: GuardCall, opts: EvaluateOptions = {}): Promise<Evaluation> {
  const env = opts.env ?? process.env
  const cwd = call.cwd ?? process.cwd()
  const repos = targetRepos({ tool: call.tool, args: call.args, cwd })
  let config = opts.config
  let problems = opts.problems ?? []
  if (config === undefined) {
    const projectProblems: string[] = []
    const projects: ProjectLayer[] = []
    for (const root of repos) {
      const layer = readProjectLayer(root, projectProblems)
      if (layer) projects.push(layer)
    }
    const res = await loadGuardConfig({ cwd, env, surface: opts.surface, projects })
    config = res.config
    problems = [...res.problems, ...projectProblems, ...problems]
  }
  const cfg = config
  const classifyFn = opts.classifyAllFn ?? classifyAll
  const command = extractCommandText(call.args)
  const written = command === undefined ? [] : unwrapSegments(parseCommand(command))
  const segs = withHidden(written)
  const dirs = hiddenDirs(written, cwd)
  const verdicts = classifyFn({
    tool: call.tool,
    args: call.args,
    cwd: call.cwd,
    dirs,
    settings: {
      branches: cfg.branches,
      secrets: cfg.secrets,
      locked: cfg.locked,
      roots: opts.namesFromDirs ? [...repos, ...dirs.filter((dir) => dir !== undefined)] : repos,
    },
    branchOf: opts.branchOfFn ?? branchOf,
  })
  verdicts.push(...checkPushes(segs, dirs, cfg.branches, cwd, env))
  // One finding per rule: its strictest match in the command.
  const byRule = new Map<string, Finding>()
  for (const verdict of verdicts) {
    const { tier } = decide(verdict, cfg.rules)
    if (tier === 'allow') continue
    const known = byRule.get(verdict.ruleId)
    if (known === undefined || TIER_RANK[tier] > TIER_RANK[known.level]) byRule.set(verdict.ruleId, { ...verdict, level: tier })
  }
  const findings = [...byRule.values()]
  let level: Tier = 'allow'
  for (const f of findings) {
    if (TIER_RANK[f.level] > TIER_RANK[level]) level = f.level
  }
  const top = findings.filter((f) => f.level === level)
  let reason = top.map((f) => renderReason(f, redact)).join('; ')
  if ((level === 'ask' || level === 'deny') && problems.length > 0) {
    reason += ` — config: ${problems[0]}`
    if (problems.length > 1) reason += '; run maestro-guard show for more'
  }
  return { level, findings, top, reason, config: cfg, problems }
}
