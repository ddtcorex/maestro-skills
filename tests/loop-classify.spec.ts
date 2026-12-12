import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { baseHasFor, classify, diffFiles, matchGlob } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/classify.mjs'
import { git, tmpRepo } from './helpers/loop'

type F = { path: string; oldPath?: string; status: 'A' | 'M' | 'D' | 'R'; added: number; deleted: number }
const f = (path: string, status: F['status'] = 'A', added = 1, deleted = 0, oldPath?: string): F => ({ path, status, added, deleted, oldPath })
const none = () => false
const all = () => true
const c = (files: F[], baseHas: (p: string) => boolean = none, protectedPaths: string[] = [], maxLines = 400) =>
  classify({ files, baseHas, protectedPaths, maxLines })

describe('loop classify', () => {
  it('docs only', () => {
    expect(c([f('README.md', 'M'), f('docs/a.md')]).class).toBe('docs')
  })

  it('new test file is test class', () => {
    expect(c([f('tests/x.spec.ts')]).class).toBe('test')
  })

  it('modified existing test is protected', () => {
    const r = c([f('tests/x.spec.ts', 'M')], all)
    expect(r.class).toBe('protected')
    expect(r.protectedHits).toEqual(['tests/x.spec.ts'])
  })

  it('deleted existing test is protected', () => {
    expect(c([f('src/a_test.go', 'D', 0, 3)], all).class).toBe('protected')
  })

  it('renamed existing test is protected', () => {
    const r = c([f('tests/y.spec.ts', 'R', 0, 0, 'tests/x.spec.ts')], (p) => p === 'tests/x.spec.ts')
    expect(r.class).toBe('protected')
    expect(r.protectedHits).toEqual(['tests/x.spec.ts'])
  })

  it('config file is config class', () => {
    expect(c([f('config/app.yml', 'M')]).class).toBe('config')
    expect(c([f('.editorconfig', 'M')]).class).toBe('config')
  })

  it('highest risk wins', () => {
    expect(c([f('README.md', 'M'), f('src/a.ts', 'M')]).class).toBe('src')
  })

  it('over maxLines is large', () => {
    const r = c([f('src/a.ts', 'M', 300, 101)])
    expect(r.lines).toBe(401)
    expect(r.class).toBe('large')
  })

  it('SKILL.md anywhere is protected', () => {
    expect(c([f('plugins/p/skills/s/SKILL.md', 'M')]).class).toBe('protected')
  })

  it('CI definitions and loop config are protected', () => {
    for (const p of ['.github/workflows/ci.yml', '.gitlab-ci.yml', '.maestro/loop.json', '.maestro/verification/web/features/login.md', 'AGENTS.md', 'sub/CLAUDE.md'])
      expect(c([f(p, 'M')]).class, p).toBe('protected')
  })

  it('a root maestro-loop.json is no longer protected by name', () => {
    expect(c([f('maestro-loop.json', 'M')]).class).toBe('config')
  })

  it('project protectedPaths add', () => {
    expect(c([f('plugins/maestro-process/x.ts', 'M')], none, ['plugins/maestro-process/**']).class).toBe('protected')
  })

  it('an empty diff is docs with no lines', () => {
    expect(c([])).toEqual({ class: 'docs', protectedHits: [], lines: 0 })
  })

  it('matchGlob', () => {
    expect(matchGlob('**/AGENTS.md', 'AGENTS.md')).toBe(true)
    expect(matchGlob('**/AGENTS.md', 'a/b/AGENTS.md')).toBe(true)
    expect(matchGlob('*.md', 'a/b.md')).toBe(false)
    expect(matchGlob('stryker.conf.*', 'stryker.conf.mjs')).toBe(true)
    expect(matchGlob('.github/workflows/**', '.github/workflows/ci.yml')).toBe(true)
  })

  it('diffFiles and baseHasFor read a real repo', () => {
    const repo = tmpRepo()
    mkdirSync(join(repo, 'tests'))
    writeFileSync(join(repo, 'tests', 'x.spec.ts'), 'a\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'add test')
    const base = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'checkout', '-q', '-b', 'work')
    git(repo, 'mv', 'tests/x.spec.ts', 'tests/y.spec.ts')
    writeFileSync(join(repo, 'README.md'), 'base\nmore\n')
    git(repo, 'commit', '-qam', 'work')
    const files = diffFiles(repo, base)
    expect(files).toContainEqual({ path: 'README.md', status: 'M', added: 1, deleted: 0 })
    expect(files).toContainEqual({ path: 'tests/y.spec.ts', oldPath: 'tests/x.spec.ts', status: 'R', added: 0, deleted: 0 })
    expect(classify({ files, baseHas: baseHasFor(repo, base), protectedPaths: [], maxLines: 400 }).class).toBe('protected')
  })

  it('review I6: what grades or instructs an agent is protected', () => {
    for (const p of ['package.json', 'composer.json', 'vitest.config.ts', 'jest.config.js', 'phpunit.xml', 'Jenkinsfile',
      '.github/actions/x/action.yml', 'GEMINI.md', '.github/copilot-instructions.md', '.claude/settings.json', 'conftest.py', 'tsconfig.json'])
      expect(c([f(p, 'M')]).class, p).toBe('protected')
  })

  it('review I6: pytest files are tests', () => {
    expect(c([f('app/test_foo.py')]).class).toBe('test')
    expect(c([f('app/test_foo.py', 'M')], all).class).toBe('protected')
  })

  it('lockfiles alone are deps', () => {
    expect(c([f('pnpm-lock.yaml', 'M'), f('composer.lock', 'M')]).class).toBe('deps')
  })

  it('minor: only prose extensions are docs, wherever they live', () => {
    expect(c([f('docs/a.md')]).class).toBe('docs')
    expect(c([f('docs/build.py')]).class).toBe('src')
    expect(c([f('public/robots.txt')]).class).toBe('src')
  })

  it('a dotfile with a code extension is src, not config', () => {
    expect(c([f('src/.helper.js', 'M')]).class).toBe('src')
    expect(c([f('lib/.loader.php', 'M')]).class).toBe('src')
    expect(c([f('.editorconfig', 'M')]).class).toBe('config')
  })

  it('review M1: hidden code is src for any common code extension, in any case', () => {
    for (const p of ['.run.sh', 'app/.x.java', 'app/.hook.phtml', '.Foo.JS', 'src/.k.kt']) expect(c([f(p, 'M')]).class, p).toBe('src')
  })
})
