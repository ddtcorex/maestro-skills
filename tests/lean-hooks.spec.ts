import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const plugin = join(__dirname, '..', 'plugins', 'maestro-lean')
const hooks = join(plugin, 'hooks', 'hooks.json')
const session = join(plugin, 'hooks', 'session-start')
const subagent = join(plugin, 'hooks', 'subagent-start')
const BASH = execFileSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).trim()

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'lean-hook-'))
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x'], { cwd: dir })
  return dir
}

function run(script: string, cwd: string, env = process.env) {
  const out = execFileSync(BASH, [script], { cwd, encoding: 'utf8', env })
  return JSON.parse(out) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } }
}

describe('maestro-lean Claude hooks', () => {
  it('declares SessionStart and SubagentStart', () => {
    const declared = JSON.parse(readFileSync(hooks, 'utf8')) as {
      hooks: Record<string, { matcher: string; hooks: Record<string, unknown>[] }[]>
    }
    const start = declared.hooks.SessionStart[0]
    expect(start.matcher).toBe('startup|resume|clear|compact')
    expect(start.hooks).toHaveLength(1)
    expect(start.hooks[0].command).toBe('${CLAUDE_PLUGIN_ROOT}/hooks/session-start')
    expect(Number(start.hooks[0].timeout)).toBe(15)
    const sub = declared.hooks.SubagentStart[0]
    expect(sub.hooks).toHaveLength(1)
    expect(sub.hooks[0].command).toBe('${CLAUDE_PLUGIN_ROOT}/hooks/subagent-start')
    expect(Number(sub.hooks[0].timeout)).toBe(15)
    for (const script of [session, subagent]) expect(statSync(script).mode & 0o111, script).toBeTruthy()
  })

  it('session-start emits rules then the map in a git repo', () => {
    const dir = repo({ 'lib/util.mjs': 'export function slugify(s) {\n  return s\n}\n' })
    const parsed = run(session, dir)
    expect(parsed.hookSpecificOutput.hookEventName).toBe('SessionStart')
    const ctx = parsed.hookSpecificOutput.additionalContext
    expect(ctx.startsWith('# Smallest complete change')).toBe(true)
    expect(ctx).toContain('## Codebase map')
    expect(ctx).toContain('slugify')
  })

  it('session-start still emits rules without node', () => {
    const dir = repo({ 'lib/util.mjs': 'export function slugify(s) {\n  return s\n}\n' })
    const parsed = run(session, dir, { ...process.env, PATH: '/nonexistent' })
    expect(parsed.hookSpecificOutput.hookEventName).toBe('SessionStart')
    const ctx = parsed.hookSpecificOutput.additionalContext
    expect(ctx.startsWith('# Smallest complete change')).toBe(true)
    expect(ctx).not.toContain('## Codebase map')
  })

  it('subagent-start emits rules only', () => {
    const dir = repo({ 'lib/util.mjs': 'export function slugify(s) {\n  return s\n}\n' })
    const parsed = run(subagent, dir)
    expect(parsed.hookSpecificOutput.hookEventName).toBe('SubagentStart')
    const ctx = parsed.hookSpecificOutput.additionalContext
    expect(ctx.startsWith('# Smallest complete change')).toBe(true)
    expect(ctx).not.toContain('## Codebase map')
  })

  it('never fails when rules.md is unreadable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lean-hook-copy-'))
    const copy = join(dir, 'maestro-lean')
    cpSync(plugin, copy, { recursive: true })
    rmSync(join(copy, 'rules.md'))
    const parsed = run(join(copy, 'hooks', 'session-start'), dir)
    expect(parsed.hookSpecificOutput.hookEventName).toBe('SessionStart')
    expect(parsed.hookSpecificOutput.additionalContext.length).toBeGreaterThan(0)
  })
})
