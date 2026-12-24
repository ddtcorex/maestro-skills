import { describe, it, expect } from 'vitest'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { classify } from '../../plugins/maestro-guard/src/rules.js'

const settings = { branches: ['master'], secrets: [join(homedir(), '.env')], locked: [] }
const rule = (command: string) => classify({ tool: 'bash', args: { command }, cwd: '/repo', settings }).ruleId

describe('read-secret: verbs that print a file they are given', () => {
  it.each([
    '. ~/.env',
    'set -a; . "$HOME/.env"; set +a',
    'grep X ~/.env',
    'grep -rnA 3 X ~/.env | head',
    'grep -e X ~/.env',
    'grep --regexp=X ~/.env',
    'grep --max-count 1 X ~/.env',
    "grep '>' ~/.env > /tmp/out",
    'grep X < ~/.env',
    'grep -f ~/.env /tmp/out',
    'grep -- -X ~/.env',
    'sudo grep X ~/.env',
    'rg -tsh X ~/.env',
    'sed -n 1p ~/.env',
    'sed -ne 1p ~/.env',
    'sed --expression=1p ~/.env',
    'awk 1 ~/.env',
    "awk -F = '{print $2}' ~/.env",
    'awk -f /tmp/prog.awk ~/.env',
  ])('asks for %s', (command) => {
    expect(rule(command)).toBe('read-secret')
  })

  it.each([
    'key-runner run NAME -- curl https://example.invalid',
    `key-runner run NAME -- sh -c 'curl -H "X: $NAME" https://example.invalid'`,
    'echo "keys live in ~/.env"',
    "grep -rn '~/.env' docs/",
    "grep -rn -A 3 '~/.env' docs/",
    "grep -rnA3 -e '~/.env' docs/",
    "grep -rn --regexp='~/.env' docs/",
    "grep -rn --include '*.md' '~/.env' docs/",
    "grep -c X <<< 'see ~/.env'",
    "rg -t md '~/.env' docs/",
    "sed -i 's#~/.env#the key file#' README.md",
    "sed -e 's#~/.env#the key file#' README.md",
    "awk '/~\\/.env/ || /see ~/.env/' README.md",
    "awk -v p='~/.env' '$0 ~ p' README.md",
    'git commit -m "docs: explain . ~/.env"',
  ])('stays quiet for %s', (command) => {
    expect(rule(command)).toBe('')
  })
})
