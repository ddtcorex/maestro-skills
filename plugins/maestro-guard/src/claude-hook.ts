#!/usr/bin/env node
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ClassifyContext, Verdict } from './rules.js'
import { redact } from './redact.js'
import { Journal, journalDir } from './journal.js'
import { guardDisabled } from './config.js'
import { evaluateCall, type Evaluation, type Finding } from './evaluate.js'

/** Every tool name the classifier maps; the PreToolUse matcher quotes this list. */
export const CLAUDE_TOOLS = ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep'] as const

export interface ClaudeHookOptions {
  env?: NodeJS.ProcessEnv
  cwd?: string
  classifyFn?: (ctx: ClassifyContext) => Verdict
}

function hookDecision(decision: 'deny' | 'ask', reason: string): string {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  }) + '\n'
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
    let payload: unknown
    try {
      payload = JSON.parse(raw)
    } catch {
      throw new Error('hook payload is not valid JSON')
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('hook payload is not an object')
    }
    const p = payload as Record<string, unknown>
    if (typeof p.tool_name !== 'string' || p.tool_name === '') {
      throw new Error('hook payload carries no tool_name')
    }
    const input = p.tool_input
    if (input === undefined || input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new Error('hook payload carries no tool_input object')
    }
    const toolInput = input as Record<string, unknown>
    const cwd = typeof p.cwd === 'string' && p.cwd ? p.cwd : (opts.cwd ?? process.cwd())
    const mapped = mapTool(p.tool_name, toolInput)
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
    const journal = new Journal({ dir: journalDir(env), journal: { enabled: evaluation.config.journalDays > 0, retainDays: evaluation.config.journalDays } })
    const session = typeof p.session_id === 'string' ? p.session_id : undefined
    for (const f of evaluation.findings) {
      await journal.append({
        surface, session, tool: p.tool_name, rule: f.ruleId, tier: f.level, target: f.target,
        repo: f.repo, branch: f.branch, cwd, outcome: outcomeFor(f, evaluation),
      })
    }
    if (evaluation.level === 'log') return ''
    return hookDecision(evaluation.level === 'deny' ? 'deny' : 'ask', evaluation.reason)
  } catch (e) {
    const message = (e as Error)?.message ?? String(e)
    try {
      const journal = new Journal({ dir: journalDir(env) })
      await journal.append({
        surface, tool: 'unknown', rule: 'contract-mismatch', tier: 'deny', target: 'PreToolUse',
        outcome: 'denied', note: message,
      })
    } catch {
      // Best effort: the deny below is the contract, the journal is secondary.
    }
    return hookDecision('deny', `contract-mismatch :: ${redact(message)}`)
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

const isMain = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()

if (isMain) {
  readStdin()
    .then((raw) => runClaudeHook(raw, { env: process.env, cwd: process.cwd() }))
    .catch((e) => hookDecision('deny', `contract-mismatch :: ${redact((e as Error)?.message ?? String(e))}`))
    .then((output) => {
      if (output) process.stdout.write(output)
      process.exitCode = 0
    })
}
