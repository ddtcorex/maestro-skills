import { execFileSync } from 'node:child_process'
import { loadGuardConfig, type GuardConfigV2 } from './config.js'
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
  config: GuardConfigV2
  problems: string[]
}

export interface EvaluateOptions {
  surface?: string
  env?: NodeJS.ProcessEnv
  /** Pre-loaded config (adapters that already read it). */
  config?: GuardConfigV2
  problems?: string[]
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

const TIER_RANK: Record<Tier, number> = { allow: 0, journal: 1, ask: 2, deny: 3 }

/** The one evaluation every adapter calls: classify every rule, resolve each level, strictest wins. */
export async function evaluateCall(call: GuardCall, opts: EvaluateOptions = {}): Promise<Evaluation> {
  const env = opts.env ?? process.env
  const cwd = call.cwd ?? process.cwd()
  let config = opts.config
  let problems = opts.problems ?? []
  if (config === undefined) {
    const res = await loadGuardConfig({ cwd, env, surface: opts.surface })
    config = res.config
    problems = [...res.problems, ...problems]
  }
  const cfg = config
  const classifyFn = opts.classifyAllFn ?? classifyAll
  const verdicts = classifyFn({
    tool: call.tool,
    args: call.args,
    cwd: call.cwd,
    settings: {
      protectedBranches: cfg.protectedBranches,
      protectedPaths: cfg.protectedPaths,
      guardPaths: cfg.guardPaths,
      workingDirContainment: cfg.workingDirContainment,
    },
    branchOf: opts.branchOfFn ?? branchOf,
  })
  const seen = new Set<string>()
  const findings: Finding[] = []
  for (const verdict of verdicts) {
    if (seen.has(verdict.ruleId)) continue
    seen.add(verdict.ruleId)
    const { tier } = decide(verdict, cfg.rules)
    if (tier === 'allow') continue
    findings.push({ ...verdict, level: tier })
  }
  let level: Tier = 'allow'
  for (const f of findings) {
    if (TIER_RANK[f.level] > TIER_RANK[level]) level = f.level
  }
  const top = findings.filter((f) => f.level === level)
  const reason = top.map((f) => renderReason(f, redact)).join('; ')
  return { level, findings, top, reason, config: cfg, problems }
}
