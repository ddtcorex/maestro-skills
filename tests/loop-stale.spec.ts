import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseRunbook } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/stale.mjs'
import { git, loopScript, tmpRepo } from './helpers/loop'

const RUNBOOK = 'docs/verification/web/SKILL.md'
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
  mkdirSync(join(repo, 'docs/verification/web'), { recursive: true })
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
    expect(stale(tmpRepo(), 'docs/verification/none/SKILL.md')).toMatchObject({ verdict: 'gated', reasons: ['error'] })
  })
})
