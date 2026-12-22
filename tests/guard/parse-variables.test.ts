import { describe, it, expect } from 'vitest'
import { parseCommand } from '../../plugins/maestro-guard/src/parse.js'

const last = (command: string) => parseCommand(command).at(-1)!

describe('literal variables', () => {
  it.each([
    ['R=/srv/app; git -C "$R" push origin fix/x', '/srv/app'],
    ['set -e\nR="/srv/app"\ngit -C ${R} push origin fix/x', '/srv/app'],
    ['ROOT=/srv; R=$ROOT/app; git -C $R push origin fix/x', '/srv/app'],
    ['R=/srv/app && git -C "$R" push origin fix/x', '/srv/app'],
    ['R=~/app; git -C "$R" push origin fix/x', '~/app'],
  ])('reads the value assigned in the same command: %s', (command, dir) => {
    const seg = last(command)
    expect(seg.argv.slice(0, 4)).toEqual(['git', '-C', dir, 'push'])
    expect(seg.ambiguous).toBe(false)
  })

  it.each([
    ['set by a command', 'R=$(cat dir); git -C "$R" push origin fix/x'],
    ['never set', 'git -C "$R" push origin fix/x'],
    ['set twice', 'R=/a; R=/b; git -C "$R" push origin fix/x'],
    ['a loop variable', 'R=/a; for R in /b /c; do true; done; git -C "$R" push origin fix/x'],
    ['read from input', 'R=/a; read R < f; git -C "$R" push origin fix/x'],
    ['set only when a command succeeds', 'test -d /a && R=/a; git -C "$R" push origin fix/x'],
    ['set only when a command fails', 'test -d /b ||\nR=/a; git -C "$R" push origin fix/x'],
    ['set inside a condition', 'if test -d /a; then\nR=/a\nfi\ngit -C "$R" push origin fix/x'],
    ['set in a subshell', '(true; R=/a); git -C "$R" push origin fix/x'],
    ['set in a pipeline', 'R=/a | true; git -C "$R" push origin fix/x'],
    ['set in the background', 'R=/a & git -C "$R" push origin fix/x'],
    ['set in a function', 'f() {\nR=/a\n}\ngit -C "$R" push origin fix/x'],
    ['a prefix of the same command', 'R=/a git -C "$R" push origin fix/x'],
    ['possibly changed by a sourced file', 'R=/a; . ./env.sh; git -C "$R" push origin fix/x'],
    ['possibly changed by eval', 'R=/a; eval "$X"; git -C "$R" push origin fix/x'],
    ['several words', 'R="/a b"; git -C $R push origin fix/x'],
    ['a glob', 'R=/a/*; git -C $R push origin fix/x'],
    ['used before it is set', 'git -C "$R" push origin fix/x; R=/a'],
    ['unset later', 'R=/a; unset R; git -C "$R" push origin fix/x'],
  ])('does not guess a value that is %s', (_name, command) => {
    const seg = parseCommand(command).find((s) => s.argv.includes('push'))!
    expect(seg.ambiguous).toBe(true)
  })

  it('leaves a single-quoted or escaped name alone', () => {
    expect(last("R=/a; echo '$R'").argv[1]).toBe('$R')
    expect(last('R=/a; echo \\$R').argv[1]).toBe('$R')
  })
})
