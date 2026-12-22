import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizeRemote, readConfigs, resolve } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/resolve.mjs'
import { git, loopScript, tmpRepo, writeLoopConfig } from './helpers/loop'

const run = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  JSON.parse(execFileSync('node', [loopScript, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } }))

describe('loop resolve', () => {
  it('defaults when both files are missing', () => {
    const e = resolve({})
    expect(e).toMatchObject({
      mode: 'gated', maxMode: 'gated', autoMerge: {}, maxFixRounds: 5, maxAutoMergeLines: 400,
      checks: [], protectedPaths: [], deploysOnMerge: false, rejected: [],
    })
    expect(e.floors).toEqual({ clientPathPatterns: [], productionHosts: [] })
  })

  it('project may raise mode up to maxMode', () => {
    const e = resolve({ user: { maxMode: 'full' }, project: { mode: 'full' } })
    expect(e.mode).toBe('full')
    expect(e.rejected).toEqual([])
  })

  it('project above maxMode is rejected', () => {
    const e = resolve({ user: { maxMode: 'gated' }, project: { mode: 'full' } })
    expect(e.mode).toBe('gated')
    expect(e.rejected).toEqual(['mode'])
  })

  it('user mode above maxMode is clamped', () => {
    const e = resolve({ user: { mode: 'full', maxMode: 'gated' } })
    expect(e.mode).toBe('gated')
    expect(e.rejected).toEqual(['mode'])
  })

  it('unknown user key throws', () => {
    expect(() => resolve({ user: { autoMergeRepos: [] } })).toThrow('unknown key user.autoMergeRepos')
  })

  it('deployRemotes is an owner list of normalized remotes that may auto merge a deploy', () => {
    expect(resolve({ user: { deployRemotes: ['github.com/acme/w'] } }).deployRemotes).toEqual(['github.com/acme/w'])
    expect(resolve({ user: { deployRemotes: ['git@github.com:ddtcorex/www.ddtcorex.com.git'] } }).deployRemotes).toEqual(['github.com/ddtcorex/www.ddtcorex.com'])
    expect(resolve({}).deployRemotes).toEqual([])
    expect(() => resolve({ user: { deployRemotes: 'github.com/acme/w' } })).toThrow('invalid user.deployRemotes')
    expect(() => resolve({ user: { deployRemotes: ['not a remote'] } })).toThrow()
  })

  it('project autoMerge throws', () => {
    expect(() => resolve({ project: { autoMerge: {} } })).toThrow('unknown key project.autoMerge')
  })

  it('unknown floors key throws', () => {
    expect(() => resolve({ user: { floors: { oneWayDoor: true } } })).toThrow('unknown key user.floors.oneWayDoor')
  })

  it('invalid mode value throws', () => {
    expect(() => resolve({ project: { mode: 'auto' } })).toThrow('invalid project.mode')
  })

  it('normalizeRemote accepts ssh and https forms', () => {
    expect(normalizeRemote('git@github.com:Acme/Widgets.git')).toBe('github.com/Acme/Widgets')
    expect(normalizeRemote('https://GitHub.com/Acme/Widgets')).toBe('github.com/Acme/Widgets')
    expect(normalizeRemote('ssh://git@gitlab.example.com:2222/group/sub/proj.git')).toBe('gitlab.example.com/group/sub/proj')
  })

  it('loop.mjs resolve prints JSON', () => {
    const repo = tmpRepo()
    const out = run(repo, ['resolve'], { MAESTRO_LOOP_USER_CONFIG: join(repo, 'missing.json') })
    expect(out.mode).toBe('gated')
  })

  it('reads .maestro/loop.json', () => {
    const repo = tmpRepo()
    writeLoopConfig(repo, { checks: ['make test'] })
    const cfg = readConfigs(repo)
    expect(cfg.project).toEqual({ checks: ['make test'] })
    expect(cfg.projectPath.endsWith('.maestro/loop.json')).toBe(true)
  })

  it('refuses a leftover root config', () => {
    const repo = tmpRepo()
    writeFileSync(join(repo, 'maestro-loop.json'), '{}')
    git(repo, 'add', 'maestro-loop.json')
    expect(() => readConfigs(repo)).toThrow('maestro-loop.json moved to .maestro/loop.json')
    writeLoopConfig(repo, { checks: ['true'] })
    expect(() => readConfigs(repo)).toThrow('maestro-loop.json moved to .maestro/loop.json')
  })

  it('refuses an untracked config', () => {
    const repo = tmpRepo()
    mkdirSync(join(repo, '.maestro'), { recursive: true })
    writeFileSync(join(repo, '.maestro', 'loop.json'), '{}')
    expect(() => readConfigs(repo)).toThrow('.maestro/loop.json is not tracked by git')
  })

  it('accepts a staged config', () => {
    const repo = tmpRepo()
    writeLoopConfig(repo, { checks: ['true'] })
    expect(readConfigs(repo).project).toEqual({ checks: ['true'] })
  })

  it('no config is fine', () => {
    expect(readConfigs(tmpRepo()).project).toBeUndefined()
  })

  it('outside a git repo names the tracking problem', () => {
    const dir = mkdtempSync(join(tmpdir(), 'loop-plain-'))
    mkdirSync(join(dir, '.maestro'), { recursive: true })
    writeFileSync(join(dir, '.maestro', 'loop.json'), '{}')
    expect(() => readConfigs(dir)).toThrow('.maestro/loop.json is not tracked by git')
  })

  it('invalid user JSON fails closed via loop.mjs', () => {
    const repo = tmpRepo()
    const bad = join(mkdtempSync(join(tmpdir(), 'loop-cfg-')), 'loop.json')
    writeFileSync(bad, '{ not json')
    const out = run(repo, ['resolve'], { MAESTRO_LOOP_USER_CONFIG: bad })
    expect(out.verdict).toBe('gated')
    expect(out.reasons).toEqual(['error'])
    expect(out.error).toContain(bad)
  })

  it('loop.mjs unknown command fails closed', () => {
    const out = run(tmpRepo(), ['nope'])
    expect(out).toMatchObject({ verdict: 'gated', reasons: ['error'] })
  })

  it('review I5: wrong value types throw instead of opening a floor', () => {
    expect(() => resolve({ user: { maxAutoMergeLines: 'x' } })).toThrow('invalid user.maxAutoMergeLines')
    expect(() => resolve({ user: { maxFixRounds: 0 } })).toThrow('invalid user.maxFixRounds')
    expect(() => resolve({ project: { deploysOnMerge: 'true' } })).toThrow('invalid project.deploysOnMerge')
    expect(() => resolve({ project: { protectedPaths: 'a/**' } })).toThrow('invalid project.protectedPaths')
    expect(() => resolve({ user: { floors: { productionHosts: 'x' } } })).toThrow('invalid user.floors.productionHosts')
    expect(() => resolve({ user: { autoMerge: { 'github.com/a/b': 'docs' } } })).toThrow('invalid user.autoMerge')
    expect(() => resolve({ user: { autoMerge: { 'github.com/a/b': ['everything'] } } })).toThrow('invalid user.autoMerge')
  })

  it('minor: resolve from a subdirectory reads the project config at the repo root', () => {
    const repo = tmpRepo()
    writeLoopConfig(repo, { checks: ['make test'] })
    mkdirSync(join(repo, 'src'))
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    expect(run(join(repo, 'src'), ['resolve'], { MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') })).toMatchObject({ checks: ['make test'] })
  })

  it('project mutation is auto or off, default auto', () => {
    expect(resolve({}).mutation).toBe('auto')
    expect(resolve({ project: { mutation: 'off' } }).mutation).toBe('off')
    expect(() => resolve({ project: { mutation: 'on' } })).toThrow('invalid project.mutation')
  })
})

describe('guard verify fallback', () => {
  it('uses guard verify when loop.json has no checks key', () => {
    expect(resolve({ guard: { verify: ['a'] } }).checks).toEqual(['a'])
  })

  it('keeps an explicit empty checks list', () => {
    expect(resolve({ project: { checks: [] }, guard: { verify: ['a'] } }).checks).toEqual([])
  })

  it('keeps an explicit "ci" checks value', () => {
    expect(resolve({ project: { checks: 'ci' }, guard: { verify: ['a'] } }).checks).toBe('ci')
  })

  it('throws on an invalid guard verify', () => {
    expect(() => resolve({ guard: { verify: 'make test' } })).toThrow('invalid guard.verify')
    expect(() => resolve({ guard: { verify: [] } })).toThrow('invalid guard.verify')
    expect(() => resolve({ guard: { verify: ['a', 'a'] } })).toThrow('invalid guard.verify')
  })

  it('refuses an untracked guard.json', () => {
    const repo = tmpRepo()
    mkdirSync(join(repo, '.maestro'), { recursive: true })
    writeFileSync(join(repo, '.maestro', 'guard.json'), '{}')
    expect(() => readConfigs(repo)).toThrow('.maestro/guard.json is not tracked by git')
  })

  it('reads a staged guard.json and uses its verify list', () => {
    const repo = tmpRepo()
    mkdirSync(join(repo, '.maestro'), { recursive: true })
    writeFileSync(join(repo, '.maestro', 'guard.json'), JSON.stringify({ verify: ['a', 'b'] }))
    git(repo, 'add', '.maestro/guard.json')
    expect(resolve(readConfigs(repo)).checks).toEqual(['a', 'b'])
  })
})
