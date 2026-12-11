import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseRunbook } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/stale.mjs'
import { git, loopScript, tmpRepo } from './helpers/loop'

const RUNBOOK = '.maestro/verification/web/SKILL.md'
const stale = (repo: string, path = RUNBOOK) => {
  const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
  return JSON.parse(execFileSync('node', [loopScript, 'stale', path], { cwd: repo, encoding: 'utf8', env: { ...process.env, MAESTRO_LOOP_STATE: state } }))
}
const withRunbook = (front: (head: string) => string) => {
  const repo = tmpRepo()
  mkdirSync(join(repo, 'src'))
  writeFileSync(join(repo, 'src/app.ts'), 'export const a = 1\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'app')
  mkdirSync(join(repo, '.maestro/verification/web'), { recursive: true })
  writeFileSync(join(repo, RUNBOOK), `---\nname: web\n${front(git(repo, 'rev-parse', 'HEAD'))}---\n\n# Web runbook\n`)
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'runbook')
  return repo
}

describe('loop stale', () => {
  it('parseRunbook reads verified-at and sources as a block or inline list', () => {
    expect(parseRunbook('---\nverified-at: abc123\nsources:\n  - src/**\n  - "package.json"\n---\nbody')).toEqual({ verifiedAt: 'abc123', sources: ['src/**', 'package.json'] })
    expect(parseRunbook("---\nsources: [src/**, 'app/*.php']\nverified-at: def\n---\n")).toEqual({ verifiedAt: 'def', sources: ['src/**', 'app/*.php'] })
    expect(parseRunbook('# no frontmatter')).toEqual({ verifiedAt: undefined, sources: [] })
  })

  it('fresh until a source changes since verified-at, committed or not', () => {
    const repo = withRunbook((head) => `verified-at: ${head}\nsources:\n  - src/**\n`)
    expect(stale(repo)).toEqual({ stale: false, changed: [], reasons: [] })
    writeFileSync(join(repo, 'README.md'), 'not a source\n')
    git(repo, 'commit', '-qam', 'readme')
    expect(stale(repo)).toMatchObject({ stale: false })
    writeFileSync(join(repo, 'src/app.ts'), 'export const a = 2\n')
    expect(stale(repo)).toEqual({ stale: true, changed: ['src/app.ts'], reasons: ['sources changed'] })
    writeFileSync(join(repo, 'src/new.ts'), 'export const b = 1\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'src')
    expect(stale(repo).changed).toEqual(['src/app.ts', 'src/new.ts'])
  })

  it('missing keys or an unknown verified-at is stale', () => {
    expect(stale(withRunbook(() => ''))).toEqual({ stale: true, changed: [], reasons: ['no verified-at', 'no sources'] })
    expect(stale(withRunbook(() => 'verified-at: 0000000000000000000000000000000000000000\nsources: [src/**]\n'))).toEqual({ stale: true, changed: [], reasons: ['unknown verified-at'] })
  })

  it('a missing runbook fails closed', () => {
    expect(stale(tmpRepo(), '.maestro/verification/none/SKILL.md')).toMatchObject({ verdict: 'gated', reasons: ['error'] })
  })

  it('refuses an untracked runbook', () => {
    const repo = tmpRepo()
    mkdirSync(join(repo, '.maestro/verification/web'), { recursive: true })
    writeFileSync(join(repo, RUNBOOK), `---\nname: web\nverified-at: ${git(repo, 'rev-parse', 'HEAD')}\nsources: [src/**]\n---\n`)
    expect(stale(repo)).toMatchObject({ verdict: 'gated', reasons: ['error'], error: `${RUNBOOK} is not tracked by git` })
  })

  it('review 5: quoted paths and files renamed out of a source glob make it stale', () => {
    const repo = withRunbook((head) => `verified-at: ${head}\nsources:\n  - src/**\n`)
    mkdirSync(join(repo, 'lib'))
    git(repo, 'mv', 'src/app.ts', 'lib/app.ts')
    git(repo, 'commit', '-q', '-m', 'move')
    expect(stale(repo)).toEqual({ stale: true, changed: ['src/app.ts'], reasons: ['sources changed'] })
    const other = withRunbook((head) => `verified-at: ${head}\nsources:\n  - src/**\n`)
    writeFileSync(join(other, 'src/é.ts'), 'x\n')
    expect(stale(other).changed).toEqual(['src/é.ts'])
  })

  it('review 6: verified-at must be a full commit sha, never a ref', () => {
    expect(stale(withRunbook(() => 'verified-at: HEAD\nsources: [src/**]\n'))).toEqual({ stale: true, changed: [], reasons: ['verified-at is not a full commit sha'] })
  })

  it('review 7: a source glob that matches no file is stale; a trailing comment is not part of the glob', () => {
    expect(stale(withRunbook((head) => `verified-at: ${head}\nsources:\n  - src/**\n  - srcc/**\n`))).toEqual({ stale: true, changed: [], reasons: ['source srcc/** matches no file'] })
    expect(stale(withRunbook((head) => `verified-at: ${head}\nsources:\n  - "src/**"  # app code\n`))).toEqual({ stale: false, changed: [], reasons: [] })
  })
})
