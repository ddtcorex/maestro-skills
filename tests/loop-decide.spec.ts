import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkPromises, ciState, decide } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/decide.mjs'
import { resolve } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/resolve.mjs'
import { git, loopScript, tmpRepo, writeLoopConfig } from './helpers/loop'

const REMOTE = 'github.com/acme/w'
const good = () => ({
  effective: resolve({
    user: { mode: 'full', maxMode: 'full', autoMerge: { [REMOTE]: ['docs'] }, floors: { clientPathPatterns: ['/work/client/**'], productionHosts: ['shop.example.com'] } },
  }),
  remote: REMOTE,
  cwd: '/work/own/w',
  classified: { class: 'docs', protectedHits: [], lines: 3 },
  text: 'docs: fix a typo',
  ci: 'green',
  lastGate: { head: 'h1', green: true },
  head: 'h1',
  mergeBase: 'm1',
  mutation: undefined as undefined | { head: string, mergeBase: string, passed: boolean },
  promises: { ok: true, missing: [] as string[] } as undefined | { ok: boolean, missing: string[], runbook?: boolean },
})
type Input = ReturnType<typeof good>
const only = (change: (i: Input) => void) => { const i = good(); change(i); return decide(i) }

describe('loop decide', () => {
  it('merges when every floor passes', () => {
    expect(decide(good())).toEqual({ verdict: 'merge', reasons: [] })
  })

  it('F1-mode: effective mode is not full', () => {
    expect(only((i) => { i.effective.mode = 'gated' })).toEqual({ verdict: 'gated', reasons: ['F1-mode'] })
  })

  it('F2-grant: no grant for the class', () => {
    expect(only((i) => { i.classified.class = 'src'; i.mutation = { head: 'h1', mergeBase: 'm1', passed: true } })).toEqual({ verdict: 'gated', reasons: ['F2-grant'] })
  })

  it('F2-grant: no grant for the remote', () => {
    expect(only((i) => { i.remote = 'github.com/other/w' })).toEqual({ verdict: 'gated', reasons: ['F2-grant'] })
  })

  it('F3-protected: protected path hit', () => {
    expect(only((i) => { i.classified.class = 'protected'; i.effective.autoMerge[REMOTE].push('protected') })).toEqual({ verdict: 'gated', reasons: ['F3-protected'] })
  })

  it('F4-large: diff over the line cap', () => {
    expect(only((i) => { i.classified.class = 'large'; i.effective.autoMerge[REMOTE].push('large') })).toEqual({ verdict: 'gated', reasons: ['F4-large'] })
  })

  it('F5-client: working directory under a client path stops', () => {
    expect(only((i) => { i.cwd = '/work/client/shop' })).toEqual({ verdict: 'stop', reasons: ['F5-client'] })
  })

  it('F6-prodhost: production host named stops', () => {
    expect(only((i) => { i.text = 'point the cache at shop.example.com' })).toEqual({ verdict: 'stop', reasons: ['F6-prodhost'] })
  })

  it('F7-deploy: merge deploys only without a deploy grant', () => {
    expect(only((i) => { i.effective.deploysOnMerge = true })).toEqual({ verdict: 'gated', reasons: ['F7-deploy'] })
    expect(only((i) => {
      i.effective.deploysOnMerge = true
      i.effective.deployRemotes = [REMOTE]
      i.promises = { ok: true, missing: [], runbook: true }
    })).toEqual({ verdict: 'merge', reasons: [] })
  })

  it('F13-runbook: a deploying auto merge needs a runbook promise', () => {
    expect(only((i) => { i.effective.deploysOnMerge = true; i.effective.deployRemotes = [REMOTE] })).toEqual({ verdict: 'gated', reasons: ['F13-runbook'] })
  })

  it('deploy grant does not open src class or skip mutation proof', () => {
    expect(only((i) => {
      i.effective.deploysOnMerge = true
      i.effective.deployRemotes = [REMOTE]
      i.promises = { ok: true, missing: [], runbook: true }
      i.classified.class = 'src'
    })).toEqual({ verdict: 'gated', reasons: ['F2-grant', 'F10-proof'] })
  })

  it('F8-ci: unknown or pending CI', () => {
    expect(only((i) => { i.ci = 'unknown' })).toEqual({ verdict: 'gated', reasons: ['F8-ci'] })
    expect(only((i) => { i.ci = 'pending' })).toEqual({ verdict: 'gated', reasons: ['F8-ci'] })
  })

  it('F9-gate: last gate ran on another head, or was red, or never ran', () => {
    expect(only((i) => { i.lastGate = { head: 'h0', green: true } })).toEqual({ verdict: 'gated', reasons: ['F9-gate'] })
    expect(only((i) => { i.lastGate = { head: 'h1', green: false } })).toEqual({ verdict: 'gated', reasons: ['F9-gate'] })
    expect(only((i) => { i.lastGate = undefined as unknown as Input['lastGate'] })).toEqual({ verdict: 'gated', reasons: ['F9-gate'] })
  })

  it('reports every hit', () => {
    const out = only((i) => { i.effective.mode = 'gated'; i.ci = 'red'; i.cwd = '/work/client/x' })
    expect(out.verdict).toBe('stop')
    expect(out.reasons).toEqual(['F1-mode', 'F5-client', 'F8-ci'])
  })

  it('ciState maps a GitHub rollup', () => {
    const gh = (rollup: unknown[]) => ({ head: 'h1', exec: () => ({ status: 0, stdout: JSON.stringify({ headRefOid: 'h1', statusCheckRollup: rollup }) }) })
    expect(ciState('/', REMOTE, gh([]))).toBe('unknown')
    expect(ciState('/', REMOTE, gh([{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { state: 'SUCCESS' }, { status: 'COMPLETED', conclusion: 'SKIPPED' }]))).toBe('green')
    expect(ciState('/', REMOTE, gh([{ status: 'COMPLETED', conclusion: 'FAILURE' }]))).toBe('red')
    expect(ciState('/', REMOTE, gh([{ status: 'IN_PROGRESS', conclusion: '' }]))).toBe('pending')
  })

  it('ciState maps a GitLab head pipeline', () => {
    const gl = (status: string | null) => ({ head: 'h1', exec: () => ({ status: 0, stdout: JSON.stringify({ sha: 'h1', head_pipeline: status && { status } }) }) })
    expect(ciState('/', 'gitlab.example.com/g/p', gl('success'))).toBe('green')
    expect(ciState('/', 'gitlab.example.com/g/p', gl('failed'))).toBe('red')
    expect(ciState('/', 'gitlab.example.com/g/p', gl('running'))).toBe('pending')
    expect(ciState('/', 'gitlab.example.com/g/p', gl('manual'))).toBe('unknown')
    expect(ciState('/', 'gitlab.example.com/g/p', gl(null))).toBe('unknown')
  })

  it('ciState unknown when gh is missing', () => {
    const exec = () => { throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }) }
    expect(ciState('/', REMOTE, { exec, head: 'h1' })).toBe('unknown')
  })

  it('ciState unknown when gh is not authenticated', () => {
    expect(ciState('/', REMOTE, { head: 'h1', exec: () => ({ status: 1, stdout: '' }) })).toBe('unknown')
  })

  it('ciState unknown without a remote', () => {
    expect(ciState('/', 'none', { head: 'h1', exec: () => ({ status: 0, stdout: '{}' }) })).toBe('unknown')
  })

  it('loop.mjs decide in a repo without config gates and logs the run', () => {
    const repo = tmpRepo()
    git(repo, 'checkout', '-q', '-b', 'work')
    writeFileSync(join(repo, 'README.md'), 'changed\n')
    git(repo, 'commit', '-qam', 'docs')
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    const out = JSON.parse(execFileSync('node', [loopScript, 'decide', '--base', 'master'], { cwd: repo, encoding: 'utf8', env }))
    expect(out.verdict).toBe('gated')
    expect(out.reasons).toEqual(expect.arrayContaining(['F1-mode', 'F2-grant', 'F8-ci', 'F9-gate']))
    expect(out.class).toBe('docs')
    const runs = readFileSync(join(state, 'runs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ kind: 'decide', verdict: 'gated', class: 'docs', remote: 'none' })
  })

  it('loop.mjs decide without --base fails closed', () => {
    const out = JSON.parse(execFileSync('node', [loopScript, 'decide'], { cwd: tmpRepo(), encoding: 'utf8' }))
    expect(out).toMatchObject({ verdict: 'gated', reasons: ['error'] })
  })

  it('review C2: decide on a dirty working tree fails closed', () => {
    const repo = tmpRepo()
    writeFileSync(join(repo, 'README.md'), 'uncommitted\n')
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    const out = JSON.parse(execFileSync('node', [loopScript, 'decide', '--base', 'master'], { cwd: repo, encoding: 'utf8', env }))
    expect(out).toMatchObject({ verdict: 'gated', reasons: ['error'] })
    expect(out.error).toContain('uncommitted')
  })

  it('review I3: CI for a different head than local HEAD is unknown', () => {
    const exec = () => ({ status: 0, stdout: JSON.stringify({ headRefOid: 'other', statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }] }) })
    expect(ciState('/', REMOTE, { exec, head: 'h1' })).toBe('unknown')
    const same = () => ({ status: 0, stdout: JSON.stringify({ headRefOid: 'h1', statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }] }) })
    expect(ciState('/', REMOTE, { exec: same, head: 'h1' })).toBe('green')
    const gl = () => ({ status: 0, stdout: JSON.stringify({ sha: 'other', head_pipeline: { status: 'success' } }) })
    expect(ciState('/', 'gitlab.example.com/g/p', { exec: gl, head: 'h1' })).toBe('unknown')
  })

  it('review I4: an unlisted check conclusion is unknown, not green', () => {
    const exec = () => ({ status: 0, stdout: JSON.stringify({ headRefOid: 'h1', statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'STALE' }] }) })
    expect(ciState('/', REMOTE, { exec, head: 'h1' })).toBe('unknown')
  })

  it('minor: F6 matches a production host in any letter case', () => {
    expect(only((i) => { i.text = 'point the cache at SHOP.Example.COM' })).toEqual({ verdict: 'stop', reasons: ['F6-prodhost'] })
  })

  const src = (i: Input) => { i.classified = { class: 'src', protectedHits: [], lines: 3 }; i.effective.autoMerge[REMOTE] = ['src'] }

  it('F10-proof: a src change needs a passed mutation proof for this HEAD', () => {
    expect(only((i) => { src(i) })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(only((i) => { src(i); i.mutation = { head: 'h0', mergeBase: 'm1', passed: true } })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(only((i) => { src(i); i.mutation = { head: 'h1', mergeBase: 'm1', passed: false } })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(only((i) => { src(i); i.mutation = { head: 'h1', mergeBase: 'm0', passed: true } })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(only((i) => { src(i); i.mutation = { head: 'h1', mergeBase: 'm1', passed: true } })).toEqual({ verdict: 'merge', reasons: [] })
  })

  it('F10-proof: mutation off keeps the floor hit, and non src classes need no proof', () => {
    expect(only((i) => { src(i); i.mutation = { head: 'h1', mergeBase: 'm1', passed: true }; i.effective.mutation = 'off' })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(decide(good())).toEqual({ verdict: 'merge', reasons: [] })
  })

  it('F12-entry: full mode needs promises that all resolve', () => {
    expect(only((i) => { i.promises = undefined })).toEqual({ verdict: 'gated', reasons: ['F12-entry'] })
    expect(only((i) => { i.promises = { ok: false, missing: ['check make e2e'] } })).toEqual({ verdict: 'gated', reasons: ['F12-entry'] })
    expect(only((i) => { i.promises = undefined; i.effective.mode = 'gated' })).toEqual({ verdict: 'gated', reasons: ['F1-mode'] })
  })

  it('checkPromises resolves checks against the gate commands and runbook features against files', () => {
    const ctx = { commands: ['pnpm test', 'pnpm build'], exists: (p: string) => p === 'docs/verification/web/features/login.md' }
    expect(checkPromises({ promises: [{ text: 'tests pass', check: 'pnpm test' }, { text: 'login works', runbook: 'docs/verification/web', feature: 'login' }] }, ctx)).toEqual({ ok: true, missing: [] })
    expect(checkPromises({ promises: [{ text: 'e2e', check: 'make e2e' }, { text: 'x', runbook: 'docs/verification/web', feature: 'cart' }, { text: 'vague' }] }, ctx))
      .toEqual({ ok: false, missing: ['check make e2e', 'runbook docs/verification/web feature cart', 'promise 3 names no check or runbook feature'] })
    expect(checkPromises({ promises: [] }, ctx)).toEqual({ ok: false, missing: ['no promises'] })
    expect(checkPromises(null, ctx)).toEqual({ ok: false, missing: ['no promises'] })
  })

  it('loop.mjs decide reads --promises in full mode and names the gaps', () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeFileSync(join(state, 'user.json'), JSON.stringify({ mode: 'full', maxMode: 'full' }))
    writeLoopConfig(repo, { checks: ['true'] })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'config')
    git(repo, 'checkout', '-q', '-b', 'work')
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'user.json') }
    const run = (cmd: string, ...a: string[]) => JSON.parse(execFileSync('node', [loopScript, cmd, '--base', 'master', ...a], { cwd: repo, encoding: 'utf8', env }))
    const p = join(state, 'p.json')
    expect(run('decide')).toMatchObject({ promiseGaps: ['no --promises file'] })
    expect(run('decide').reasons).toContain('F12-entry')
    writeFileSync(p, JSON.stringify({ promises: [{ text: 'checks pass', check: 'true' }] }))
    expect(run('decide', '--promises', p).promiseGaps).toEqual(['promises not registered at gate --baseline'])
    run('gate', '--baseline', '--promises', p)
    const ok = run('decide', '--promises', p)
    expect(ok.reasons).not.toContain('F12-entry')
    expect(ok.promiseGaps).toEqual([])
    writeFileSync(p, JSON.stringify({ promises: [{ text: 'checks pass, weaker', check: 'true' }] }))
    expect(run('decide', '--promises', p)).toMatchObject({ promiseGaps: ['promises changed since gate --baseline'] })
  })

  it('a runbook promise must name a feature file git tracks', () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeFileSync(join(state, 'user.json'), JSON.stringify({ mode: 'full', maxMode: 'full' }))
    writeLoopConfig(repo, { checks: ['true'] })
    writeFileSync(join(repo, '.gitignore'), 'rb/\n')
    mkdirSync(join(repo, 'rb', 'features'), { recursive: true })
    writeFileSync(join(repo, 'rb', 'features', 'login.md'), 'log in\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'config')
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'user.json') }
    const run = (cmd: string, ...a: string[]) => JSON.parse(execFileSync('node', [loopScript, cmd, '--base', 'master', ...a], { cwd: repo, encoding: 'utf8', env }))
    const p = join(state, 'p.json')
    writeFileSync(p, JSON.stringify({ promises: [{ text: 'login works', runbook: 'rb', feature: 'login' }] }))
    run('gate', '--baseline', '--promises', p)
    expect(run('decide', '--promises', p)).toMatchObject({ promiseGaps: ['runbook rb feature login'], reasons: expect.arrayContaining(['F12-entry']) })
    git(repo, 'add', '-f', 'rb')
    git(repo, 'commit', '-q', '-m', 'runbook')
    run('gate', '--baseline', '--promises', p)
    expect(run('decide', '--promises', p).promiseGaps).toEqual([])
  })

  it('a runbook promise cannot point outside the repository', () => {
    const ctx = { commands: [], exists: () => true }
    expect(checkPromises({ promises: [{ text: 'x', runbook: '.', feature: '../package' }, { text: 'y', runbook: '/etc', feature: 'passwd' }] }, ctx))
      .toEqual({ ok: false, missing: ['runbook . feature ../package escapes the repository', 'runbook /etc feature passwd escapes the repository'] })
  })

  it('review I1: promises register only before the work, and never change once registered', () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeLoopConfig(repo, { checks: ['true'] })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'config')
    git(repo, 'checkout', '-q', '-b', 'work')
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    const run = (...a: string[]) => JSON.parse(execFileSync('node', [loopScript, 'gate', '--baseline', '--base', 'master', ...a], { cwd: repo, encoding: 'utf8', env }))
    const p = join(state, 'p.json')
    writeFileSync(p, JSON.stringify({ promises: [{ text: 'a', check: 'true' }] }))
    expect(run('--promises', p)).toMatchObject({ green: true })
    expect(run('--promises', p)).toMatchObject({ green: true })
    writeFileSync(p, JSON.stringify({ promises: [{ text: 'b', check: 'true' }] }))
    expect(run('--promises', p)).toMatchObject({ verdict: 'gated', reasons: ['error'], error: 'promises already registered for this branch with different content' })
    writeFileSync(join(repo, 'a.txt'), 'work\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'work')
    expect(run('--promises', p)).toMatchObject({ verdict: 'gated', reasons: ['error'], error: 'promises register only before the work: HEAD must be the merge base' })
  })
})
