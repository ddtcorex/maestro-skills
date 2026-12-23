import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCodexHook } from '../../plugins/maestro-guard/src/codex-hook.js'
import { loadGuardConfig } from '../../plugins/maestro-guard/src/config.js'

const CANNOT_ASK = ' (Codex cannot ask, so this is blocked; ask the owner to run it in a terminal)'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function setup(userConfig: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'codex-hook-'))
  dirs.push(dir)
  const user = join(dir, 'guard.json')
  await writeFile(user, JSON.stringify(userConfig))
  const env = { MAESTRO_GUARD_USER_CONFIG: user, MAESTRO_GUARD_STATE_DIR: join(dir, 'state') }
  const run = (tool: string, command: unknown, extra: Record<string, unknown> = {}) =>
    runCodexHook(JSON.stringify({ session_id: 's1', cwd: dir, tool_name: tool, tool_input: { command }, ...extra }), { env })
  const journal = async () => {
    const text = await readFile(join(dir, 'state', 'journal.jsonl'), 'utf8').catch(() => '')
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line))
  }
  return { dir, env, run, journal }
}

/** The deny reason; fails on any other decision, above all on `ask`. */
function denied(out: string): string {
  const parsed = JSON.parse(out).hookSpecificOutput
  expect(parsed.hookEventName).toBe('PreToolUse')
  expect(parsed.permissionDecision).toBe('deny')
  return parsed.permissionDecisionReason
}

function patch(...lines: string[]): string {
  return ['*** Begin Patch', ...lines, '*** End Patch'].join('\n')
}

describe('Codex guard hook', () => {
  it('denies an ask rule, says why, and journals it as ask and denied', async () => {
    const t = await setup()
    execFileSync('git', ['init', '-q', '-b', 'master'], { cwd: t.dir })
    const reason = denied(await t.run('Bash', 'git push origin master'))
    expect(reason).toContain('push-protected')
    expect(reason).toContain(CANNOT_ASK)
    expect(await t.journal()).toContainEqual(
      expect.objectContaining({ surface: 'codex', tool: 'Bash', rule: 'push-protected', tier: 'ask', outcome: 'denied' }),
    )
  })

  it('denies a locked removal without the ask sentence', async () => {
    const t = await setup({ locked: ['/etc/maestro-locked'] })
    const reason = denied(await t.run('Bash', 'rm /etc/maestro-locked'))
    expect(reason).toContain('locked')
    expect(reason).not.toContain(CANNOT_ASK)
  })

  it('stays silent and writes nothing for an allowed command', async () => {
    const t = await setup()
    expect(await t.run('Bash', 'ls')).toBe('')
    expect(await t.journal()).toEqual([])
  })

  it('stays silent and journals one line for a log rule', async () => {
    const t = await setup()
    expect(await t.run('Bash', 'gh pr merge 1')).toBe('')
    const lines = await t.journal()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ surface: 'codex', rule: 'merge', tier: 'log', outcome: 'passed' })
  })

  it('allows a patch that stays inside the directory', async () => {
    const t = await setup()
    expect(await t.run('apply_patch', patch('*** Add File: src/a.ts', '+x'))).toBe('')
  })

  it.each([
    ['a second file outside', patch('*** Add File: src/a.ts', '+x', '*** Add File: /etc/x', '+y')],
    ['a move target outside', patch('*** Update File: a.ts', '*** Move to: /etc/y', '@@', '-a', '+b')],
    ['a delete outside', patch('*** Delete File: /etc/x')],
    ['an indented header, which Codex accepts', patch('  *** Add File: /etc/x', '+y')],
  ])('denies a patch with %s', async (_name, text) => {
    const t = await setup()
    expect(denied(await t.run('apply_patch', text))).toContain('write-outside')
  })

  it('treats the Codex auth file as a secret', async () => {
    const t = await setup()
    expect(denied(await t.run('Bash', 'cat ~/.codex/auth.json'))).toContain('read-secret')
  })

  it('locks the Codex hook configuration', async () => {
    const { config } = await loadGuardConfig({ surface: 'codex', env: { CODEX_HOME: '/srv/codex' } })
    expect(config.secrets).toContain('/srv/codex/auth.json')
    for (const name of ['config.toml', 'hooks.json', 'plugins']) expect(config.locked).toContain(`/srv/codex/${name}`)
    const fallback = await loadGuardConfig({ surface: 'codex', env: {} })
    expect(fallback.config.locked).toContain(join(homedir(), '.codex', 'config.toml'))
  })

  it.each([
    ['malformed JSON', '{ not json'],
    ['no tool_input', JSON.stringify({ tool_name: 'Bash' })],
    ['an unknown tool name', JSON.stringify({ tool_name: 'web_search', tool_input: { command: 'x' } })],
    ['no command', JSON.stringify({ tool_name: 'Bash', tool_input: {} })],
    ['a patch that names no file', JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: patch() } })],
  ])('denies %s as a contract mismatch', async (_name, raw) => {
    const t = await setup()
    expect(denied(await runCodexHook(raw, { env: t.env }))).toContain('contract-mismatch')
    expect(await t.journal()).toContainEqual(expect.objectContaining({ surface: 'codex', rule: 'contract-mismatch' }))
  })

  it('denies when the classifier throws', async () => {
    const t = await setup()
    const out = await runCodexHook(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: t.dir }), {
      env: t.env,
      classifyFn: () => { throw new Error('classifier exploded') },
    })
    expect(denied(out)).toContain('classifier exploded')
  })

  it.each([
    ['a heredoc', "apply_patch <<'EOF'\n" + patch('*** Update File: locked.txt', '@@', '-a', '+b') + '\nEOF'],
    ['a heredoc after cd', "cd sub && apply_patch <<'EOF'\n" + patch('*** Update File: ../locked.txt', '@@') + '\nEOF'],
    ['bash -c', 'bash -lc "apply_patch <<EOF\n' + patch('*** Delete File: locked.txt') + '\nEOF"'],
    ['an argument', "apply_patch '" + patch('*** Delete File: locked.txt') + "'"],
  ])('checks the files of an apply_patch run through the shell as %s', async (_name, command) => {
    const t = await setup({ locked: [] })
    await writeFile(join(t.dir, 'guard.json'), JSON.stringify({ locked: [join(t.dir, 'locked.txt')] }))
    expect(denied(await t.run('Bash', command))).toContain('locked')
  })

  it.each([
    ['a piped patch', 'cat change.patch | apply_patch'],
    ['a redirected patch', 'apply_patch < change.patch'],
    ['a directory it cannot read', 'cd "$D" && apply_patch <<\'EOF\'\n' + patch('*** Add File: a', '+x') + '\nEOF'],
    ['a path the shell expands', 'apply_patch <<EOF\n' + patch('*** Add File: $D/a', '+x') + '\nEOF'],
  ])('denies an apply_patch in the shell with %s', async (_name, command) => {
    const t = await setup()
    expect(denied(await t.run('Bash', command))).toContain('contract-mismatch')
  })

  it('leaves a mention of apply_patch alone', async () => {
    const t = await setup()
    expect(await t.run('Bash', 'grep -rn apply_patch .')).toBe('')
  })

  it('denies when the check runs out of time, instead of letting Codex time the hook out', async () => {
    const t = await setup()
    const out = await runCodexHook(
      JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: patch('*** Add File: a', '+x') }, cwd: t.dir }),
      { env: t.env, deadlineMs: -1 },
    )
    expect(denied(out)).toContain('contract-mismatch')
  })

  it('lets every call through when MAESTRO_GUARD_DISABLED=1', async () => {
    const t = await setup()
    const out = await runCodexHook('{ not json', { env: { ...t.env, MAESTRO_GUARD_DISABLED: '1' } })
    expect(out).toBe('')
  })

  describe('the directory a call names', () => {
    // Codex starts the hook in the session directory and sends the call's `workdir` as cwd.
    const add = (path: string) => patch(`*** Add File: ${path}`, '+x')
    const heredoc = (text: string) => `apply_patch <<'EOF'\n${text}\nEOF`
    const from = (session: string, cwd: string, command: string, env: NodeJS.ProcessEnv) =>
      runCodexHook(JSON.stringify({ cwd, tool_name: 'Bash', tool_input: { command } }), { env, cwd: session })

    it('does not move the boundary of a patch', async () => {
      const t = await setup()
      expect(denied(await from(t.dir, '/etc', heredoc(add('x')), t.env))).toContain('write-outside')
      expect(await from(t.dir, join(t.dir, 'src'), heredoc(add('../x')), t.env)).toBe('')
    })

    it('denies a patch written outside after cd', async () => {
      const t = await setup()
      expect(denied(await t.run('Bash', `cd /etc && ${heredoc(add('x'))}`))).toContain('write-outside')
    })

    it.each([
      ['env -C', `env -C /etc ${heredoc(add('x'))}`],
      ['env --chdir', `env --chdir=/etc ${heredoc(add('x'))}`],
      ['env -C on a continued line', `env -C /etc \\\n ${heredoc(add('x'))}`],
      ['cd in a subshell', `(cd /etc; ${heredoc(add('x'))}\n)`],
      ['cd in a spaced group', `{ cd /etc; ${heredoc(add('x'))}\n}`],
      ['cd after a keyword', `if true; then cd /etc; fi; ${heredoc(add('x'))}`],
      ['cd with an option', `cd -- /etc && ${heredoc(add('x'))}`],
      ['sudo -D', `sudo -D /etc ${heredoc(add('x'))}`],
    ])('denies a patch run through %s', async (_name, command) => {
      const t = await setup()
      expect(denied(await t.run('Bash', command))).toContain('contract-mismatch')
    })

    it('allows cd and env inside the session directory', async () => {
      const t = await setup()
      expect(await t.run('Bash', `cd src && env LANG=C ${heredoc(add('x'))}`)).toBe('')
    })

    it.each(['rm config.toml', 'rm ./config.toml'])('still locks the Codex config for %s', async (command) => {
      const t = await setup()
      const codexHome = join(t.dir, 'codex-home')
      const env = { ...t.env, CODEX_HOME: codexHome }
      expect(denied(await from(t.dir, codexHome, command, env))).toContain('locked')
      expect(denied(await from(t.dir, t.dir, `cd codex-home && ${command}`, env))).toContain('locked')
      expect(await from(t.dir, t.dir, command, env)).toBe('')
    })

    it('still asks for the Codex login file', async () => {
      const t = await setup()
      const codexHome = join(t.dir, 'codex-home')
      const env = { ...t.env, CODEX_HOME: codexHome }
      expect(denied(await from(t.dir, codexHome, 'cat auth.json', env))).toContain('read-secret')
    })
  })

  it('locks the project files that can switch hooks off', async () => {
    const t = await setup()
    for (const file of ['config.toml', 'hooks.json']) {
      expect(denied(await t.run('apply_patch', patch(`*** Add File: .codex/${file}`, '+x')))).toContain('locked')
      expect(denied(await t.run('Bash', `rm .codex/${file}`))).toContain('locked')
      expect(denied(await t.run('Bash', `cd .codex && rm ${file}`))).toContain('locked')
    }
    expect(await t.run('Bash', 'cat .codex/config.toml')).toBe('')
    expect(await t.run('apply_patch', patch('*** Add File: .codex/notes.md', '+x'))).toBe('')
  })
})
