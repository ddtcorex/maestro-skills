import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runClaudeHook } from '../../plugins/maestro-guard/src/claude-hook.js'
import { defaultProtectedPaths } from '../../plugins/maestro-guard/src/paths.js'

const plugin = fileURLToPath(new URL('../../plugins/maestro-guard/', import.meta.url))
const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function tempDir(prefix = 'claude-hook-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

async function envWithUser(dir: string, userConfig?: unknown) {
  const user = join(dir, 'guard.json')
  if (userConfig !== undefined) await writeFile(user, JSON.stringify(userConfig))
  return { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') }
}

describe('Claude Code guard hook', () => {
  it('denies a protected push with the rule reason and journals the surface', async () => {
    const dir = await tempDir()
    execFileSync('git', ['init', '-q', '-b', 'master'], { cwd: dir })
    const env = await envWithUser(dir, { rules: { 'git.push.protected': 'deny' } })
    const out = await runClaudeHook(JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: 'git push origin master' },
      cwd: dir,
      session_id: 's1',
    }), { env })
    const parsed = JSON.parse(out)
    expect(parsed.hookSpecificOutput.hookEventName).toBe('PreToolUse')
    expect(parsed.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toContain('git.push.protected')
    const entry = JSON.parse((await readFile(join(dir, 'state', 'journal.jsonl'), 'utf8')).trim().split('\n').pop()!)
    expect(entry).toMatchObject({ surface: 'claude', rule: 'git.push.protected', tier: 'deny', outcome: 'denied' })
  })

  it('returns empty output for a journal-tier call and records it', async () => {
    const dir = await tempDir()
    const env = await envWithUser(dir)
    const out = await runClaudeHook(JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: 'gh pr merge 5 --squash' },
      cwd: dir,
    }), { env })
    expect(out).toBe('')
    const entry = JSON.parse((await readFile(join(dir, 'state', 'journal.jsonl'), 'utf8')).trim())
    expect(entry).toMatchObject({ surface: 'claude', rule: 'git.merge.protected', tier: 'journal', outcome: 'passed' })
  })

  it('asks with the reason for a protected-path read', async () => {
    const dir = await tempDir()
    const env = await envWithUser(dir)
    const out = await runClaudeHook(JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: `cat ${defaultProtectedPaths()[0]}` },
      cwd: dir,
    }), { env })
    const parsed = JSON.parse(out)
    expect(parsed.hookSpecificOutput.permissionDecision).toBe('ask')
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toContain('secret.access')
  })

  it('denies malformed stdin with a deny JSON instead of failing open', async () => {
    const dir = await tempDir()
    const env = await envWithUser(dir)
    const out = await runClaudeHook('{ not json', { env })
    const parsed = JSON.parse(out)
    expect(parsed.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toMatch(/contract-mismatch|adapter-error/)
  })

  it('denies a payload with no tool_input instead of allowing it', async () => {
    const dir = await tempDir()
    const env = await envWithUser(dir, { rules: { 'git.push.protected': 'deny' } })
    const out = await runClaudeHook(JSON.stringify({ tool_name: 'Bash', cwd: dir }), { env })
    const parsed = JSON.parse(out)
    expect(parsed.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toMatch(/contract-mismatch/)
  })

  it('denies when the classifier throws', async () => {
    const dir = await tempDir()
    const env = await envWithUser(dir)
    const out = await runClaudeHook(JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      cwd: dir,
    }), { env, classifyFn: () => { throw new Error('classifier exploded') } })
    const parsed = JSON.parse(out)
    expect(parsed.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toMatch(/contract-mismatch|adapter-error/)
  })

  it('records claude-go as the surface when CLAUDE_CONFIG_DIR ends in .claude-go', async () => {
    const dir = await tempDir()
    const env = {
      ...(await envWithUser(dir)),
      CLAUDE_CONFIG_DIR: '/tmp/profile/.claude-go',
    }
    const out = await runClaudeHook(JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: 'gh pr merge 5 --squash' },
      cwd: dir,
    }), { env })
    expect(out).toBe('')
    const entry = JSON.parse((await readFile(join(dir, 'state', 'journal.jsonl'), 'utf8')).trim())
    expect(entry.surface).toBe('claude-go')
  })

  it('lets every call through when MAESTRO_GUARD_DISABLED=1', async () => {
    const dir = await tempDir()
    execFileSync('git', ['init', '-q', '-b', 'master'], { cwd: dir })
    const env = { ...(await envWithUser(dir, { rules: { 'git.push.protected': 'deny' } })), MAESTRO_GUARD_DISABLED: '1' }
    const out = await runClaudeHook(JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: 'git push origin master' },
      cwd: dir,
    }), { env })
    expect(out).toBe('')
  })

  it('registers hooks.json with every classifier tool name and the committed dist hook', async () => {
    const raw = await readFile(join(plugin, 'hooks', 'hooks.json'), 'utf8')
    const declared = JSON.parse(raw) as {
      hooks: { PreToolUse: { matcher: string; hooks: Record<string, unknown>[] }[] }
    }
    const group = declared.hooks.PreToolUse[0]
    for (const tool of ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep']) {
      expect(group.matcher.split('|')).toContain(tool)
    }
    // The command and args are separate fields: a single `node ${...}` command
    // string made Claude Code run nothing usable and let the call through.
    expect(group.hooks[0].command).toBe('node')
    expect(group.hooks[0].args).toEqual(['${CLAUDE_PLUGIN_ROOT}/dist/claude-hook.mjs'])
  })
})
