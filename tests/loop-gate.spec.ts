import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compare, deriveChecks, roundVerdict, runChecks } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/gate.mjs'
import { git, loopScript, loopScripts, tmpRepo } from './helpers/loop'

const r = (command: string, ok: boolean) => ({ command, ok, code: ok ? 0 : 1 })

function withFile(rel: string, body: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'loop-ci-'))
  mkdirSync(join(dir, rel, '..'), { recursive: true })
  writeFileSync(join(dir, rel), body)
  return dir
}

describe('loop gate', () => {
  it('deriveChecks reads a pull_request workflow', () => {
    const dir = withFile('.github/workflows/ci.yml', [
      'on:', '  pull_request:', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    steps:',
      '      - uses: actions/checkout@v4', '      - run: pnpm install', '      - name: test', '        run: pnpm test', '',
    ].join('\n'))
    expect(deriveChecks(dir)).toEqual({ commands: ['pnpm install', 'pnpm test'], notDerivable: [] })
  })

  it('deriveChecks ignores a workflow that does not run on pull requests', () => {
    const dir = withFile('.github/workflows/release.yml', 'on:\n  push:\n    tags: ["v*"]\njobs:\n  r:\n    steps:\n      - run: pnpm publish\n')
    expect(deriveChecks(dir)).toEqual({ commands: [], notDerivable: [] })
  })

  it('deriveChecks reports a reusable workflow and an expression', () => {
    const dir = withFile('.github/workflows/ci.yml', [
      'on: [pull_request]', 'jobs:', '  a:', '    uses: org/repo/.github/workflows/x.yml@v1',
      '  b:', '    steps:', '      - run: echo ${{ matrix.node }}', '',
    ].join('\n'))
    const out = deriveChecks(dir)
    expect(out.commands).toEqual([])
    expect(out.notDerivable).toHaveLength(2)
  })

  it('deriveChecks reads a multi line run block as one command', () => {
    const dir = withFile('.github/workflows/ci.yml', 'on: pull_request\njobs:\n  a:\n    steps:\n      - run: |\n          pnpm build\n          pnpm test\n')
    expect(deriveChecks(dir).commands).toEqual(['pnpm build\npnpm test'])
  })

  it('deriveChecks reads GitLab scripts and reports what it cannot evaluate', () => {
    const dir = withFile('.gitlab-ci.yml', [
      'stages: [test]', 'lint:', '  script:', '    - composer lint', 'unit:', '  script: composer test',
      'deploy:', '  rules:', '    - if: $CI_COMMIT_BRANCH == "main"', '  script:', '    - ./deploy.sh', '.hidden:', '  script: nope', '',
    ].join('\n'))
    const out = deriveChecks(dir)
    expect(out.commands).toEqual(['composer lint', 'composer test'])
    expect(out.notDerivable).toEqual(['gitlab job deploy: rules, only or except not evaluated'])
  })

  it('deriveChecks reports a GitLab include', () => {
    const dir = withFile('.gitlab-ci.yml', 'include:\n  - project: g/ci\nunit:\n  script: make test\n')
    expect(deriveChecks(dir).notDerivable).toEqual(['gitlab include'])
  })

  it('runChecks records ok and exit code through the injected exec', () => {
    const exec = (cmd: string) => ({ status: cmd === 'bad' ? 2 : 0 })
    expect(runChecks(['good', 'bad'], { cwd: '/', exec })).toEqual([r('good', true), { command: 'bad', ok: false, code: 2 }])
  })

  it('compare separates preexisting red', () => {
    const out = compare([r('a', false), r('b', true)], [r('a', false), r('b', false)])
    expect(out).toEqual({ newRed: ['b'], preexistingRed: ['a'], green: false })
  })

  it('compare without a baseline treats every red as new', () => {
    expect(compare(undefined, [r('a', false)])).toEqual({ newRed: ['a'], preexistingRed: [], green: false })
  })

  it('an empty checks list is not green', () => {
    expect(compare([], []).green).toBe(false)
  })

  it('roundVerdict keeps a strict improvement', () => {
    expect(roundVerdict({ last: { head: 'h0', failing: 2 }, current: { head: 'h1', failing: 1 }, protectedHits: [] })).toEqual({ outcome: 'keep', returnTo: 'h1' })
  })

  it('roundVerdict discards an equal count', () => {
    expect(roundVerdict({ last: { head: 'h0', failing: 1 }, current: { head: 'h1', failing: 1 }, protectedHits: [] })).toEqual({ outcome: 'discard', returnTo: 'h0' })
  })

  it('roundVerdict discards on a protected hit even when better', () => {
    expect(roundVerdict({ last: { head: 'h0', failing: 2 }, current: { head: 'h1', failing: 0 }, protectedHits: ['tests/x.spec.ts'] })).toEqual({ outcome: 'discard', returnTo: 'h0' })
  })

  it('no script calls a destructive git command', () => {
    const bad = /(git\(\s*\w+,\s*\[|execFileSync\('git',\s*\[)\s*'(reset|checkout|clean|push|merge|rebase|commit)'/
    for (const file of readdirSync(loopScripts)) expect(readFileSync(join(loopScripts, file), 'utf8'), file).not.toMatch(bad)
  })

  it('loop.mjs gate runs baseline, then reports new red and keeps or discards rounds', () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeFileSync(join(repo, 'maestro-loop.json'), JSON.stringify({ checks: ['test -f ok', 'test ! -f broken'] }))
    writeFileSync(join(repo, 'ok'), '')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'config')
    git(repo, 'checkout', '-q', '-b', 'work')
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    const cli = (...a: string[]) => JSON.parse(execFileSync('node', [loopScript, 'gate', '--base', 'master', ...a], { cwd: repo, encoding: 'utf8', env }))

    expect(cli('--baseline')).toMatchObject({ green: true, newRed: [] })

    writeFileSync(join(repo, 'broken'), '')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'break')
    const red = cli()
    expect(red).toMatchObject({ green: false, newRed: ['test ! -f broken'] })

    git(repo, 'rm', '-q', 'broken')
    git(repo, 'commit', '-q', '-m', 'fix')
    const head = git(repo, 'rev-parse', 'HEAD')
    expect(cli('--round', '1')).toMatchObject({ outcome: 'keep', returnTo: head, green: true })

    writeFileSync(join(repo, 'README.md'), 'touched\n')
    git(repo, 'commit', '-qam', 'no gain')
    expect(cli('--round', '2')).toMatchObject({ outcome: 'discard', returnTo: head })

    expect(cli('--round', '6')).toMatchObject({ verdict: 'gated', reasons: ['error'] })
  })

  it('review C1: a job guarded by if or environment is not derived', () => {
    const dir = withFile('.github/workflows/ci.yml', [
      'on: [push, pull_request]', 'jobs:', '  test:', '    steps:', '      - run: pnpm test',
      '  deploy:', "    if: github.ref == 'refs/heads/main'", '    steps:', '      - run: ./deploy.sh production',
      '  stage:', '    environment: staging', '    steps:', '      - run: ./stage.sh', '',
    ].join('\n'))
    const out = deriveChecks(dir)
    expect(out.commands).toEqual(['pnpm test'])
    expect(out.notDerivable).toEqual(['github job deploy: if or environment not evaluated', 'github job stage: if or environment not evaluated'])
  })

  it('review C1: a step guarded by if takes its whole job out', () => {
    const dir = withFile('.github/workflows/ci.yml', 'on: pull_request\njobs:\n  a:\n    steps:\n      - run: pnpm test\n      - if: always()\n        run: ./cleanup.sh\n')
    const out = deriveChecks(dir)
    expect(out.commands).toEqual([])
    expect(out.notDerivable).toEqual(['github job a: if or environment not evaluated'])
  })

  it('review C1: a manual or environment GitLab job is not derived', () => {
    const dir = withFile('.gitlab-ci.yml', 'unit:\n  script: make test\nship:\n  when: manual\n  script:\n    - rsync -a dist/ prod:/srv\nprod:\n  environment: production\n  script: ./deploy.sh\n')
    const out = deriveChecks(dir)
    expect(out.commands).toEqual(['make test'])
    expect(out.notDerivable).toHaveLength(2)
  })

  it('review C1: a derived destructive or remote command is not run', () => {
    const dir = withFile('.github/workflows/ci.yml', 'on: pull_request\njobs:\n  a:\n    steps:\n      - run: git clean -fdx\n      - run: pnpm test\n      - run: scp a b:/c\n')
    const out = deriveChecks(dir)
    expect(out.commands).toEqual(['pnpm test'])
    expect(out.notDerivable).toHaveLength(2)
  })

  it('review I6: a local composite action is not derivable', () => {
    const dir = withFile('.github/workflows/ci.yml', 'on: pull_request\njobs:\n  a:\n    steps:\n      - uses: ./.github/actions/test\n')
    expect(deriveChecks(dir).notDerivable).toEqual(['local action ./.github/actions/test'])
  })

  it('review C2: gate on a dirty working tree fails closed', () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeFileSync(join(repo, 'maestro-loop.json'), JSON.stringify({ checks: ['true'] }))
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    const out = JSON.parse(execFileSync('node', [loopScript, 'gate', '--base', 'master'], { cwd: repo, encoding: 'utf8', env }))
    expect(out).toMatchObject({ verdict: 'gated', reasons: ['error'] })
    expect(out.error).toContain('uncommitted')
  })

  const roundRepo = () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeFileSync(join(repo, 'maestro-loop.json'), JSON.stringify({ checks: ['test ! -f a', 'test ! -f b'] }))
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'config')
    git(repo, 'checkout', '-q', '-b', 'work')
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    const cli = (...a: string[]) => JSON.parse(execFileSync('node', [loopScript, 'gate', '--base', 'master', ...a], { cwd: repo, encoding: 'utf8', env }))
    const commit = (file: string, msg: string) => { writeFileSync(join(repo, file), msg); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', msg) }
    return { repo, state, cli, commit }
  }

  it('minor: a round after a discard compares with the last kept point, not the discarded commit', () => {
    const { repo, cli, commit } = roundRepo()
    cli('--baseline')
    commit('a', 'a'); commit('b', 'b')
    cli()
    const red = git(repo, 'rev-parse', 'HEAD')
    commit('README.md', 'no gain 1')
    expect(cli('--round', '1')).toMatchObject({ outcome: 'discard', returnTo: red })
    commit('README.md', 'no gain 2')
    expect(cli('--round', '2')).toMatchObject({ outcome: 'discard', returnTo: red })
  })

  it('minor: a plain gate run starts a new round series', () => {
    const { repo, cli, commit } = roundRepo()
    cli('--baseline')
    commit('a', 'a'); commit('b', 'b')
    cli()
    git(repo, 'rm', '-q', 'b'); git(repo, 'commit', '-q', '-m', 'fix b')
    expect(cli('--round', '1')).toMatchObject({ outcome: 'keep' })
    commit('b', 'b again')
    cli()
    git(repo, 'rm', '-q', 'b'); git(repo, 'commit', '-q', '-m', 'fix b again')
    expect(cli('--round', '1')).toMatchObject({ outcome: 'keep' })
  })

  it('minor: gate state keeps no check command text', () => {
    const { repo, state, cli } = roundRepo()
    cli('--baseline')
    const head = git(repo, 'rev-parse', 'HEAD')
    expect(readFileSync(join(state, `gate-${head}.json`), 'utf8')).not.toContain('test ! -f')
  })
})
