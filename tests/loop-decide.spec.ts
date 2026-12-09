import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ciState, decide } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/decide.mjs'
import { resolve } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/resolve.mjs'
import { git, loopScript, tmpRepo } from './helpers/loop'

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
  mutation: undefined as undefined | { head: string, passed: boolean },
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
    expect(only((i) => { i.classified.class = 'src'; i.mutation = { head: 'h1', passed: true } })).toEqual({ verdict: 'gated', reasons: ['F2-grant'] })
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

  it('F7-deploy: merge deploys', () => {
    expect(only((i) => { i.effective.deploysOnMerge = true })).toEqual({ verdict: 'gated', reasons: ['F7-deploy'] })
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
    expect(only((i) => { src(i); i.mutation = { head: 'h0', passed: true } })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(only((i) => { src(i); i.mutation = { head: 'h1', passed: false } })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(only((i) => { src(i); i.mutation = { head: 'h1', passed: true } })).toEqual({ verdict: 'merge', reasons: [] })
  })

  it('F10-proof: mutation off keeps the floor hit, and non src classes need no proof', () => {
    expect(only((i) => { src(i); i.mutation = { head: 'h1', passed: true }; i.effective.mutation = 'off' })).toEqual({ verdict: 'gated', reasons: ['F10-proof'] })
    expect(decide(good())).toEqual({ verdict: 'merge', reasons: [] })
  })
})
