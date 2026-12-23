#!/usr/bin/env node
import { resolve } from 'node:path'
import type { ClassifyContext } from './rules.js'
import { Journal, journalDir } from './journal.js'
import { guardDisabled } from './config.js'
import { evaluateCall, type Evaluation, type Finding, type GuardCall } from './evaluate.js'
import { EXEC_WRAPPERS, OPAQUE_VERBS, parseCommand, unwrapSegments, type Segment } from './parse.js'
import { segmentDirs } from './repos.js'
import type { Tier } from './tiers.js'
import type { ClaudeHookOptions } from './claude-hook.js'
import { contractMismatch, hookDecision, parseHookPayload, runHookMain } from './hook-common.js'

export interface CodexHookOptions extends ClaudeHookOptions {
  /** Time the checks may take; hooks/codex.json gives the whole hook 10 s. */
  deadlineMs?: number
}

const CANNOT_ASK = ' (Codex cannot ask, so this is blocked; ask the owner to run it in a terminal)'
const TIER_RANK: Record<Tier, number> = { allow: 0, log: 1, ask: 2, deny: 3 }
/** Codex accepts leading blanks before a header. */
const PATCH_HEADER = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$/
const APPLY_PATCH = /(^|\/)(apply_patch|applypatch)$/
/** `env -C DIR apply_patch` and `sudo -D DIR apply_patch` write somewhere `segmentDirs` does not follow. */
const MOVED_PATCH = /\b(env|sudo)\b[^;&|\n]*\s(-[A-Za-z]*[CD]|--chdir)[^;&|\n]*(apply_patch|applypatch)/

/** One file call per path a patch names, read from `dir` and judged against the session's `cwd`. */
function patchCalls(patch: string, cwd: string, dir = cwd): GuardCall[] {
  const calls: GuardCall[] = []
  for (const line of patch.split('\n')) {
    const header = PATCH_HEADER.exec(line.trim())
    if (!header) continue
    const path = header[2].trim()
    const file_path = dir === cwd || path.startsWith('~') ? path : resolve(dir, path)
    calls.push({ tool: header[1] === 'Update File' ? 'edit' : 'write', args: { file_path }, cwd })
  }
  if (calls.length === 0) throw new Error('apply_patch names no file')
  return calls
}

/** A `cd` that `segmentDirs` does not follow: in a group, after a keyword, or with an option. */
function hidesCd(seg: Segment): boolean {
  if (seg.verb === 'cd') return seg.argv[1]?.startsWith('-') ?? false
  return seg.argv.some((word, i) => /^[({]*(cd|pushd|popd)$/.test(word) && (i === 0 || /^([({!]+|if|then|else|elif|do|while|until|builtin|command)$/.test(seg.argv[i - 1])))
}

function runsApplyPatch(seg: Segment): boolean {
  const verb = seg.verb ?? ''
  if (APPLY_PATCH.test(verb)) return true
  const name = verb.slice(verb.lastIndexOf('/') + 1)
  return (EXEC_WRAPPERS.has(name) || OPAQUE_VERBS.has(name)) && seg.argv.some((word) => APPLY_PATCH.test(word))
}

/** The files of every `apply_patch` a shell command runs; a patch that cannot be read throws. */
function shellPatchCalls(command: string, workdir: string, cwd: string): GuardCall[] {
  const segs = unwrapSegments(parseCommand(command))
  const dirs = segmentDirs(segs, workdir)
  const moved = segs.some(hidesCd) || MOVED_PATCH.test(command.replace(/\\\n/g, ' '))
  const quotedHeredoc = /<<-?\s*['"\\]/.test(command)
  return segs.flatMap((seg, i) => {
    if (!runsApplyPatch(seg)) return []
    const patch = seg.heredoc ?? seg.argv.find((word) => word.includes('*** Begin Patch'))
    const dir = dirs[i]
    if (patch === undefined) throw new Error('the patch given to apply_patch cannot be read')
    if (dir === undefined || moved) throw new Error('the directory apply_patch runs in cannot be read')
    const calls = patchCalls(patch, cwd, dir)
    if (!quotedHeredoc && calls.some((c) => /[$`]/.test((c.args as { file_path: string }).file_path))) {
      throw new Error('a patch path is expanded by the shell')
    }
    return calls
  })
}

/** Codex sends a call's own `workdir`; the hook itself starts in the session directory, `cwd`. */
function callsFor(toolName: string, command: unknown, workdir: string, cwd: string): GuardCall[] {
  if (toolName !== 'Bash' && toolName !== 'apply_patch') throw new Error(`unknown tool ${toolName}`)
  if (typeof command !== 'string') throw new Error('hook payload carries no command')
  if (toolName === 'apply_patch') return patchCalls(command, cwd, workdir)
  return [{ tool: 'bash', args: { command }, cwd: workdir }, ...shellPatchCalls(command, workdir, cwd)]
}

/**
 * Evaluate one Codex PreToolUse payload. Returns deny JSON or an empty string.
 * Codex stops a tool on `deny` only, so `ask` and every failure are answered `deny`.
 */
export async function runCodexHook(raw: string, opts: CodexHookOptions = {}): Promise<string> {
  const env = opts.env ?? process.env
  const surface = 'codex'
  if (guardDisabled(env)) return ''
  try {
    const p = parseHookPayload(raw)
    const cwd = p.cwd ?? opts.cwd ?? process.cwd()
    const { classifyFn } = opts
    const deadline = Date.now() + (opts.deadlineMs ?? 5000)
    const evaluations: Evaluation[] = []
    for (const call of callsFor(p.toolName, p.toolInput.command, cwd, opts.cwd ?? cwd)) {
      // A hook Codex times out lets the tool run, so give up first.
      if (Date.now() > deadline) throw new Error('too much to check in one call; split it')
      evaluations.push(await evaluateCall(call, {
        surface,
        env,
        namesFromDirs: true,
        ...(classifyFn ? { classifyAllFn: (ctx: ClassifyContext) => [classifyFn(ctx)] } : {}),
      }))
    }
    // One finding per rule: its strictest match over every file.
    const byRule = new Map<string, Finding>()
    for (const f of evaluations.flatMap((e) => e.findings)) {
      const known = byRule.get(f.ruleId)
      if (known === undefined || TIER_RANK[f.level] > TIER_RANK[known.level]) byRule.set(f.ruleId, f)
    }
    if (byRule.size === 0) return ''
    const level = evaluations.reduce<Tier>((top, e) => (TIER_RANK[e.level] > TIER_RANK[top] ? e.level : top), 'allow')
    const journal = new Journal({ dir: journalDir(env), journal: { journalDays: evaluations[0]!.config.journalDays } })
    for (const f of byRule.values()) {
      await journal.append({
        surface, session: p.session, tool: p.toolName, rule: f.ruleId, tier: f.level, target: f.target,
        repo: f.repo, branch: f.branch, cwd, outcome: f.level === 'log' ? 'passed' : 'denied',
      })
    }
    if (level === 'log') return ''
    const reason = [...new Set(evaluations.filter((e) => e.level === level).map((e) => e.reason))].join('; ')
    return hookDecision('deny', level === 'ask' ? reason + CANNOT_ASK : reason)
  } catch (e) {
    return contractMismatch(surface, env, e)
  }
}

runHookMain(import.meta.url, (raw) => runCodexHook(raw, { env: process.env, cwd: process.cwd() }))
