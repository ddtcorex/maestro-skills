import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from '../src/frontmatter.ts'
import { AREAS } from '../src/areas.ts'
import { repoRoot, skillPath } from './helpers/skills'

const PROCESS = AREAS['maestro-process'] ?? []
const PLUGIN = join(repoRoot, 'plugins', 'maestro-process')
// Claude Code re-attaches a skill cut at 20,000 characters after compaction, so a longer file loses its tail.
const MAX_BYTES = 20_000

describe('maestro-process contract', () => {
  it('ships exactly the seven process skills', () => {
    expect([...PROCESS].sort()).toEqual(['maestro-brainstorming', 'maestro-execute', 'maestro-plan', 'maestro-project-verifier', 'maestro-skill-improve', 'maestro-tdd', 'maestro-verify-loop'])
  })

  it('AGENTS.md states the deploy grant and runbook promise required by the loop', () => {
    const raw = readFileSync(join(repoRoot, 'AGENTS.md'), 'utf8')
    expect(raw).toContain('deployRemotes')
    expect(raw).toContain('runbook promise')
    expect(raw).not.toContain('A merge that deploys to production may proceed only under the same')
  })

  it('maestro-skill-improve pins both modes, fix order and always gated', () => {
    const raw = readFileSync(skillPath('maestro-skill-improve', 'SKILL.md'), 'utf8')
    for (const token of ['mine', 'blade', 'architecture', 'types', 'lint', 'test', 'docs', 'evidence count two or more', 'at most one pull request', 'never merges', 'passes immediately is vacuous', 'stops at the pull request and waits for a human', 'invoked on demand', 'an enforcer now covers', 'A/B run', 'the human selects'])
      expect(raw, token).toContain(token)
    expect(raw).not.toContain('fifth step')
    expect(raw).not.toMatch(/agent\.inject|read_image|agent\.model\.select|dsh plugin|cordis/)
  })

  it('maestro-verify-loop delegates mechanics to the CLI', () => {
    const raw = readFileSync(skillPath('maestro-verify-loop', 'SKILL.md'), 'utf8')
    for (const token of ['scripts/loop.mjs', 'resolve', 'gate --baseline', 'gate --round', 'decide', 'label', 'stays gated', 'one way door', 'mutate --base', '--promises', 'stale <runbook>', 'queue', 'registers the promises', 'disable comment'])
      expect(raw, token).toContain(token)
    for (const gone of ['autoMergeRepos', 'samplingReview', 'clientPathPatterns', 'oneWayDoor']) expect(raw, gone).not.toContain(gone)
    expect(raw).not.toMatch(/F\d+-/)
  })

  it('the loop is agent neutral', () => {
    const scripts = skillPath('maestro-verify-loop', 'scripts')
    const files = [skillPath('maestro-verify-loop', 'SKILL.md'), ...readdirSync(scripts).map((f) => join(scripts, f))]
    for (const file of files)
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/CLAUDE_|CODEX_|CLAUDE_PLUGIN_ROOT|~\/\.claude|~\/\.codex|\$HOME\/\.claude|homedir\(\), '\.claude|read_image|agent\.inject|agent\.model\.select|dsh plugin|cordis/)
  })

  it('every floor id in decide.mjs has a test case', () => {
    const ids = readFileSync(skillPath('maestro-verify-loop', 'scripts', 'decide.mjs'), 'utf8').match(/F\d+-[a-z]+/g) ?? []
    expect(ids.length).toBeGreaterThan(0)
    const spec = readFileSync(join(__dirname, 'loop-decide.spec.ts'), 'utf8')
    for (const id of new Set(ids)) expect(spec, id).toContain(`'${id}`)
  })

  it('maestro-project-verifier pins the six sections and the on demand caveat', () => {
    const raw = readFileSync(skillPath('maestro-project-verifier', 'SKILL.md'), 'utf8')
    for (const section of ['Launch', 'Doctor', 'Drive', 'Evidence', 'Cleanup', 'Helpers']) expect(raw, section).toContain(section)
    expect(raw).toMatch(/read on demand/i)
    for (const token of ['verified-at', 'sources']) expect(raw, token).toContain(token)
    for (const token of ['empty data dir', 'not ready', 'Never weaken a journey', 'stand-in']) expect(raw, token).toContain(token)
    expect(raw).not.toMatch(/agent\.inject|read_image|agent\.model\.select|dsh plugin|cordis/)
  })

  it('every scenario fixture belongs to a shipped skill', () => {
    const fixtures = readdirSync(join(__dirname, 'fixtures', 'process'))
    expect(fixtures.sort()).toEqual([...PROCESS].sort())
  })

  it('ships one SessionStart hook and no bootstrap skill', () => {
    const hooks = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')) as {
      hooks: { SessionStart: { matcher: string; hooks: Record<string, unknown>[] }[] }
    }
    expect(hooks.hooks.SessionStart).toHaveLength(1)
    const group = hooks.hooks.SessionStart[0]
    // Not resume: a resumed session still holds the injected text, and a second copy is paid for twice.
    expect(group.matcher).toBe('startup|clear|compact')
    expect(group.hooks).toHaveLength(1)
    const handler = group.hooks[0]
    expect(handler.type).toBe('command')
    expect(handler.command).toBe('${CLAUDE_PLUGIN_ROOT}/hooks/session-start')
    expect(handler.args).toEqual([])
    expect(Number(handler.timeout)).toBeLessThanOrEqual(10)
    expect(existsSync(join(PLUGIN, 'skills', 'using-maestro-process'))).toBe(false)
    const manifest = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')) as Record<string, unknown>
    expect(manifest.hooks).toBeUndefined()
  })

  it('the SessionStart script is executable, and emits valid JSON naming every shipped process skill', () => {
    const script = join(PLUGIN, 'hooks', 'session-start')
    expect(statSync(script).mode & 0o111).toBeTruthy()
    const out = execFileSync('bash', [script], { encoding: 'utf8' })
    const parsed = JSON.parse(out) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } }
    expect(parsed.hookSpecificOutput.hookEventName).toBe('SessionStart')
    const ctx = parsed.hookSpecificOutput.additionalContext
    for (const skill of PROCESS) expect(ctx, skill).toContain(skill)
    expect(Buffer.byteLength(ctx, 'utf8')).toBeLessThan(4000)
  })

  it('bootstrap routes design questions to brainstorming', () => {
    const out = execFileSync('bash', [join(PLUGIN, 'hooks', 'session-start')], { encoding: 'utf8' })
    const parsed = JSON.parse(out) as { hookSpecificOutput: { additionalContext: string } }
    const ctx = parsed.hookSpecificOutput.additionalContext
    const line = ctx.split('\n').find((l) => l.includes('design question'))
    expect(line).toBeDefined()
    expect(line).toContain('maestro-brainstorming')
    expect(Buffer.byteLength(ctx, 'utf8')).toBeLessThan(4000)
  })

  it('rules/AGENTS.md is a real copy of hooks/bootstrap.md for Antigravity', () => {
    const copy = join(PLUGIN, 'rules', 'AGENTS.md')
    expect(existsSync(copy), 'rules/AGENTS.md is missing').toBe(true)
    expect(lstatSync(copy).isSymbolicLink()).toBe(false)
    expect(readFileSync(copy)).toEqual(readFileSync(join(PLUGIN, 'hooks', 'bootstrap.md')))
  })

  it('carries the MIT notice and the exact upstream ref it was forked from', () => {
    const notice = readFileSync(join(PLUGIN, 'THIRD-PARTY-NOTICES.md'), 'utf8')
    expect(notice).toMatch(/obra\/superpowers/)
    expect(notice).toMatch(/v7\.0\.2/)
    expect(notice).toMatch(/22f0b46/)
    expect(notice).toMatch(/MIT/)
  })

  for (const skill of PROCESS) {
    describe(skill, () => {
      const raw = () => readFileSync(skillPath(skill, 'SKILL.md'), 'utf8')

      it('has a single-line situation-first description and declares dsh', () => {
        const { metadata, body } = parseFrontmatter(raw())
        expect(metadata.name).toBe(skill)
        expect(metadata.description).toMatch(/^Use when /)
        expect(metadata.description).not.toContain('\n')
        expect(metadata.compatibility?.split(',').map((s) => s.trim())).toContain('dsh')
        expect(body.split('\n').length).toBeLessThan(500)
      })

      it(`stays under ${MAX_BYTES} bytes, in every file of the skill`, () => {
        const walk = (dir: string): string[] =>
          readdirSync(dir).flatMap((e) => (statSync(join(dir, e)).isDirectory() ? walk(join(dir, e)) : [join(dir, e)]))
        for (const file of walk(skillPath(skill))) expect(statSync(file).size, file).toBeLessThan(MAX_BYTES)
      })

      it('keeps the description a plain YAML scalar: no colon inside an unquoted value', () => {
        // DSH parses frontmatter with a real YAML parser and silently skips a skill whose
        // description breaks it; two skills were invisible there until this test existed.
        const fm = raw().split('---')[1]
        const line = fm.split('\n').find((l) => l.startsWith('description:'))
        expect(line, skill).toBeDefined()
        const value = line!.slice('description:'.length).trim()
        if (!/^["'|>]/.test(value)) expect(value).not.toMatch(/:\s/)
      })

      it('opens with a size gate that says when the skill does not apply', () => {
        expect(raw()).toMatch(/^## When not to use/im)
      })

      it('never invokes another skill or creates a worktree', () => {
        expect(raw()).not.toMatch(/REQUIRED SUB-SKILL|superpowers:/)
        expect(raw()).not.toMatch(/git worktree add/)
      })
    })
  }

  it('maestro-execute keeps the stops, the fix-round breaker and one final review', () => {
    const raw = readFileSync(skillPath('maestro-execute', 'SKILL.md'), 'utf8')
    for (const stop of [/merge/i, /tag/i, /publish/i, /protected branch/i]) expect(raw).toMatch(stop)
    expect(raw).toMatch(/five rounds/i)
    expect(raw).toMatch(/one (fresh[- ]context )?review/i)
    for (const token of ['command and its output', 'rerun before it is kept', 'intent the finding breaks', 'two fixes that share one premise']) expect(raw, token).toContain(token)
  })

  it('maestro-tdd keeps the rebuttals that stop test-first from eroding', () => {
    const raw = readFileSync(skillPath('maestro-tdd', 'SKILL.md'), 'utf8')
    expect(raw).toMatch(/pass immediately/i)
    expect(raw).toMatch(/run the project's (whole )?(test )?suite/i)
  })

  it('maestro-tdd ties edge-case tests to branches the code takes, not a fixed checklist', () => {
    const raw = readFileSync(skillPath('maestro-tdd', 'SKILL.md'), 'utf8')
    expect(raw).toContain('Same branch is not a new test')
    expect(raw).not.toMatch(/Edge cases of the rule are covered: empty, limits, invalid input, unauthorised/)
  })

  it('a blocked step never stops the work: tdd and execute say what to do and what to report', () => {
    const tdd = readFileSync(skillPath('maestro-tdd', 'SKILL.md'), 'utf8')
    const exec = readFileSync(skillPath('maestro-execute', 'SKILL.md'), 'utf8')
    // A test command that cannot run (no approval, no runner) must not leave the code unwritten.
    expect(tdd).toMatch(/cannot run the tests/i)
    expect(tdd).toMatch(/not watched/i)
    // A branch or a commit that is blocked leaves the work in the tree, with the blocked command named.
    expect(exec).toMatch(/blocked/i)
    expect(exec).toMatch(/exact command/i)
  })

  it('maestro-brainstorming has a non-interactive path and keeps the approval gate', () => {
    const raw = readFileSync(skillPath('maestro-brainstorming', 'SKILL.md'), 'utf8')
    expect(raw).toMatch(/non-interactive/i)
    expect(raw).toMatch(/approv/i)
  })

  it('maestro-plan records decisions and checks its own proportion', () => {
    const raw = readFileSync(skillPath('maestro-plan', 'SKILL.md'), 'utf8')
    expect(raw).toMatch(/decisions, not code/i)
    expect(raw).toMatch(/proportion/i)
  })

  it('the plan names the language skills and execute loads them', () => {
    const plan = readFileSync(skillPath('maestro-plan', 'SKILL.md'), 'utf8')
    const exec = readFileSync(skillPath('maestro-execute', 'SKILL.md'), 'utf8')
    // A language skill never fired from its description alone, so the plan header carries its name.
    expect(plan).toContain('`Skills:` line')
    expect(plan).toMatch(/exact names from this session's skill list/i)
    expect(exec).toMatch(/`Skills:` line[^\n]*before the first task/)
    // A skill missing on the executing surface must not stop the run.
    expect(exec).toMatch(/not installed[^\n]*go on/i)
  })

  it('superpowers 7.1 lessons: plan files without line numbers, execute closes the loop on its own record', () => {
    const plan = readFileSync(skillPath('maestro-plan', 'SKILL.md'), 'utf8')
    const exec = readFileSync(skillPath('maestro-execute', 'SKILL.md'), 'utf8')
    // Line ranges go stale as soon as an earlier task edits the file.
    expect(plan).not.toMatch(/line ranges/i)
    expect(plan).toMatch(/never by line number/i)
    // The plan's own closing checks and Review focus run before the final review, not instead of it.
    expect(exec).toMatch(/Review focus/)
    // The reviewer reads the rulings where they live: full commit messages.
    expect(exec).toMatch(/full commit messages/i)
    // Rulings and deferred minors survive the session in the pull request body.
    expect(exec).toMatch(/pull request body/i)
    expect(exec).not.toMatch(/Minor findings go to the final message and nowhere else/)
    // A tail alone hides a failure printed earlier: keep the exit status and the log path.
    expect(exec).toMatch(/exit status/i)
  })

  const role = (name: string) => readFileSync(skillPath('maestro-execute', 'references', `${name}.md`), 'utf8')

  it('the reviewer and verifier briefs are surface neutral and share the evidence rules', () => {
    for (const name of ['reviewer', 'verifier']) {
      const raw = role(name)
      expect(raw, name).not.toMatch(/claude|codex|opencode|antigravity|\bdsh\b|\bagy\b|subagent|spawn_agent|opus|sonnet|haiku|\bgpt\b|gemini/i)
      for (const token of ['head SHA', 'exit status', 'scratch folder', 'Never edit source, never commit, never push, never change branches']) expect(raw, `${name}: ${token}`).toContain(token)
    }
  })

  it('a reviewer finding carries its proof, and no findings is an answer', () => {
    const raw = role('reviewer')
    for (const token of ['file:line', 'exact command', 'output seen', 'output the intent requires', 'Leave out anything you did not run', 'No findings', 'full commit messages']) expect(raw, token).toContain(token)
  })

  it('the verifier has exactly five verdicts and never fixes', () => {
    const raw = role('verifier')
    expect([...raw.matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1])).toEqual(['live', 'tests-only', 'static-only', 'blocked', 'failed'])
    for (const token of ['Never fix', 'not checked', '.maestro/verification/']) expect(raw, token).toContain(token)
  })

  it('maestro-execute starts both roles, in order, on every surface', () => {
    const raw = readFileSync(skillPath('maestro-execute', 'SKILL.md'), 'utf8')
    for (const token of ['references/reviewer.md', 'references/verifier.md', '`Agent`', '`subagent`', '`spawn_agent`', '`invoke_subagent`', 'git status --porcelain --branch', 'A `failed` verdict is not done', 'a second command can read', 'the verifier\'s verdict with its head SHA', 'an alias is not proof of the model', 'another family', 'There is no second review'])
      expect(raw, token).toContain(token)
    expect([...raw.matchAll(/^\d\. (?:Run the (reviewer|verifier)|Make one (fix pass))/gm)].map((m) => m[1] ?? m[2])).toEqual(['reviewer', 'fix pass', 'verifier'])
  })

  it('the README explains every skill, both roles and all verdicts, and its links resolve', () => {
    const raw = readFileSync(join(PLUGIN, 'README.md'), 'utf8')
    for (const name of PROCESS) expect(raw, name).toContain(`(skills/${name}/SKILL.md)`)
    const verdicts = [...role('verifier').matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1])
    expect([...raw.matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1])).toEqual(verdicts)
    for (const [, link] of raw.matchAll(/\]\(((?!https?:|#)[^)#]+)\)/g)) expect(existsSync(join(PLUGIN, link)), link).toBe(true)
    expect(readFileSync(join(repoRoot, 'README.md'), 'utf8')).toContain('(plugins/maestro-process/README.md)')
  })
})
