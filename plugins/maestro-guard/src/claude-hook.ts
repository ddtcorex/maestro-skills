#!/usr/bin/env node
import type { ClassifyContext, Verdict } from './rules.js'
import { Journal, journalDir } from './journal.js'
import { guardDisabled } from './config.js'
import { evaluateCall, type Evaluation, type Finding } from './evaluate.js'
import { contractMismatch, hookDecision, parseHookPayload, runHookMain } from './hook-common.js'

/** Every tool name the classifier maps; the PreToolUse matcher quotes this list. */
export const CLAUDE_TOOLS = ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep'] as const

export interface ClaudeHookOptions {
  env?: NodeJS.ProcessEnv
  cwd?: string
  classifyFn?: (ctx: ClassifyContext) => Verdict
}

function surfaceFor(env: NodeJS.ProcessEnv): 'claude' | 'claude-go' {
  const dir = env.CLAUDE_CONFIG_DIR ?? ''
  return dir.replace(/\/+$/, '').endsWith('.claude-go') ? 'claude-go' : 'claude'
}

/** Map a Claude Code tool call to the classifier's lowercase tool name and args. */
function mapTool(toolName: string, input: Record<string, unknown>): { tool: string; args: unknown } {
  switch (toolName) {
    case 'Bash':
      return { tool: 'bash', args: input }
    case 'Read':
      return { tool: 'read', args: input }
    case 'Write':
      return { tool: 'write', args: input }
    case 'Edit':
    case 'MultiEdit':
      return { tool: 'edit', args: input }
    case 'NotebookEdit':
      return { tool: 'write', args: { ...input, file_path: input.file_path ?? input.notebook_path } }
    case 'Glob':
    case 'Grep':
      return { tool: 'read', args: { file_path: input.file_path ?? input.path ?? input.pattern } }
    default:
      return { tool: toolName.toLowerCase(), args: input }
  }
}

function outcomeFor(f: Finding, evaluation: Evaluation): 'passed' | 'denied' | undefined {
  if (f.level === 'log') return 'passed'
  if (f.level === 'deny') return 'denied'
  return evaluation.level === 'deny' ? 'denied' : undefined
}

/**
 * Evaluate one Claude Code PreToolUse payload. Returns the hook JSON to print
 * (deny or ask), or an empty string for allow/journal. Every failure fails
 * closed: a malformed payload or an internal error returns deny JSON.
 */
export async function runClaudeHook(raw: string, opts: ClaudeHookOptions = {}): Promise<string> {
  const env = opts.env ?? process.env
  const surface = surfaceFor(env)
  if (guardDisabled(env)) return ''
  try {
    const p = parseHookPayload(raw)
    const cwd = p.cwd ?? opts.cwd ?? process.cwd()
    const mapped = mapTool(p.toolName, p.toolInput)
    const classifyFn = opts.classifyFn as ((ctx: ClassifyContext) => Verdict) | undefined
    const evaluation = await evaluateCall(
      { tool: mapped.tool, args: mapped.args, cwd },
      {
        surface,
        env,
        ...(classifyFn ? { classifyAllFn: (ctx: ClassifyContext) => [classifyFn(ctx)] } : {}),
      },
    )
    if (evaluation.level === 'allow') return ''
    const journal = new Journal({ dir: journalDir(env), journal: { journalDays: evaluation.config.journalDays } })
    for (const f of evaluation.findings) {
      await journal.append({
        surface, session: p.session, tool: p.toolName, rule: f.ruleId, tier: f.level, target: f.target,
        repo: f.repo, branch: f.branch, cwd, outcome: outcomeFor(f, evaluation),
      })
    }
    if (evaluation.level === 'log') return ''
    return hookDecision(evaluation.level === 'deny' ? 'deny' : 'ask', evaluation.reason)
  } catch (e) {
    return contractMismatch(surface, env, e)
  }
}

runHookMain(import.meta.url, (raw) => runClaudeHook(raw, { env: process.env, cwd: process.cwd() }))
