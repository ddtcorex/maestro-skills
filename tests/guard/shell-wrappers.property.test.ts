import { describe, it, expect } from 'vitest'
import { evaluateCall } from '../../plugins/maestro-guard/src/evaluate.js'
import { DEFAULT_CONFIG } from '../../plugins/maestro-guard/src/config.js'
import { defaultProtectedPaths } from '../../plugins/maestro-guard/src/paths.js'
import { classifyAll } from '../../plugins/maestro-guard/src/rules.js'

// The property: shell syntax around a command never changes which rule names it.
// Every wrapper is tried alone and around every other one.

const q = (s: string) => `'${s.replaceAll("'", "'\\''")}'`

/** Wrappers that take a simple command only, never a group or a keyword. */
const SIMPLE: Record<string, (s: string) => string> = {
  env: (s) => `env A=1 ${s}`,
  assignment: (s) => `A=1 ${s}`,
}
/** Wrappers whose result is itself a simple command. */
const COMMANDS: Record<string, (s: string) => string> = {
  'bash -c': (s) => `bash -c ${q(s)}`,
  'sh -lc': (s) => `sh -lc ${q(s)}`,
  timeout: (s) => `timeout 10 bash -c ${q(s)}`,
  nohup: (s) => `nohup bash -c ${q(s)}`,
}
const SYNTAX: Record<string, (s: string) => string> = {
  eval: (s) => `eval ${q(s)}`,
  subshell: (s) => `(${s})`,
  braces: (s) => `{ ${s}; }`,
  and: (s) => `true && ${s}`,
  or: (s) => `false || ${s}`,
  sequence: (s) => `echo hi; ${s}`,
  newline: (s) => `echo hi\n${s}`,
  if: (s) => `if true; then ${s}; fi`,
  for: (s) => `for i in 1; do ${s}; done`,
  case: (s) => `case a in a) ${s};; esac`,
  function: (s) => `f() { ${s}; }; f`,
  negation: (s) => `! ${s}`,
  substitution: (s) => `echo "$(${s})"`,
  'bare substitution': (s) => `echo $(${s})`,
  backticks: (s) => `echo \`${s}\``,
  'process substitution': (s) => `cat <(${s})`,
  pipe: (s) => `${s} | cat`,
  redirection: (s) => `${s} 2>&1`,
  background: (s) => `${s} &`,
  heredoc: (s) => `bash <<'EOF'\n${s}\nEOF`,
  xargs: (s) => `echo x | xargs -I{} bash -c ${q(s)}`,
}
const ALL = { ...SIMPLE, ...COMMANDS, ...SYNTAX }

function wrapped(command: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  for (const [outer, wrap] of Object.entries(ALL)) {
    out.push([outer, wrap(command)])
    for (const [inner, wrapInner] of Object.entries(ALL)) {
      if (outer in SIMPLE && inner in SYNTAX) continue
      if (outer === 'backticks' && inner === 'backticks') continue
      // Known gap: the `)` of a case pattern is read as the end of the substitution.
      if (outer.endsWith('substitution') && inner === 'case') continue
      out.push([`${outer} > ${inner}`, wrap(wrapInner(command))])
    }
  }
  return out
}

const { branches, locked } = DEFAULT_CONFIG
const secrets = defaultProtectedPaths('/home/u/.dsh')

function rulesOf(command: string): string[] {
  const settings = { branches, secrets, locked }
  return classifyAll({ tool: 'bash', args: { command }, cwd: '/repo', settings, branchOf: () => 'feature' }).map((v) => v.ruleId)
}

describe('shell syntax around a command', () => {
  it.each([
    ['git push origin master', 'push-protected'],
    ['git push --force origin feat/x', 'push-force'],
    ['gh pr merge 1', 'merge'],
    ['gh release create v1.2.3', 'release'],
    ['npm publish', 'publish'],
    [`cat ${secrets[0]}`, 'read-secret'],
  ])('does not hide %s', (command, rule) => {
    expect(rulesOf(command)).toContain(rule)
    const missed: string[] = []
    for (const [name, text] of wrapped(command)) {
      if (!rulesOf(text).includes(rule)) missed.push(name)
    }
    expect(missed).toEqual([])
  })

  it('does not raise a finding for a harmless command', () => {
    const command = 'git status'
    const raised: string[] = []
    for (const [name, text] of wrapped(command)) {
      if (rulesOf(text).length > 0) raised.push(name)
    }
    expect(raised).toEqual([])
  })

  it('keeps a commit message in a quoted heredoc as text', () => {
    const command = `git commit -m "$(cat <<'EOF'\nfix: never run \`git push origin master\` or $(npm publish)\nEOF\n)"`
    expect(rulesOf(command)).toEqual([])
  })

  it('reads a push in a substitution against the directory it runs in', async () => {
    const seen: string[] = []
    await evaluateCall(
      { tool: 'bash', args: { command: 'cd /a && git -C /b log "$(git push origin HEAD)"' }, cwd: '/repo' },
      { config: DEFAULT_CONFIG, branchOfFn: (dir) => { seen.push(dir); return 'feature' } },
    )
    expect(seen).toEqual(['/a'])
  })
})
