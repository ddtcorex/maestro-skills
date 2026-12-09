import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { changedRanges, pickAdapter, strykerArgs, survivors } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/mutate.mjs'

const dirWith = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'loop-mutate-'))
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts',
  '@@ -1,0 +2,3 @@', '+x', '+y', '+z',
  '@@ -10 +12 @@', '-old', '+new',
  '@@ -20,2 +21,0 @@', '-gone', '-gone',
  'diff --git a/src/b.ts b/src/b.ts', 'deleted file mode 100644', '--- a/src/b.ts', '+++ /dev/null',
  '@@ -1,2 +0,0 @@', '-a', '-b',
  'diff --git a/src/c.ts b/src/d.ts', '--- a/src/c.ts', '+++ b/src/d.ts', '@@ -3 +3 @@', '-q', '+r',
].join('\n')

describe('loop mutate', () => {
  it('changedRanges keeps added lines per new path and drops pure deletions', () => {
    expect(Object.fromEntries(changedRanges(DIFF))).toEqual({ 'src/a.ts': [[2, 4], [12, 12]], 'src/d.ts': [[3, 3]] })
  })

  it('pickAdapter picks stryker only when installed, and names the gap otherwise', () => {
    expect(pickAdapter(dirWith({ 'package.json': '{}', 'node_modules/.bin/stryker': '' }))).toEqual({ id: 'stryker' })
    expect(pickAdapter(dirWith({ 'package.json': '{}' }))).toEqual({ id: null, reason: 'stryker not installed' })
    expect(pickAdapter(dirWith({ 'composer.json': '{}' }))).toEqual({ id: null, reason: 'php adapter not built' })
    expect(pickAdapter(dirWith({ 'Cargo.toml': '' }))).toEqual({ id: null, reason: 'rust adapter not built' })
    expect(pickAdapter(dirWith({ 'go.mod': '' }))).toEqual({ id: null, reason: 'no go adapter' })
    expect(pickAdapter(dirWith({ 'x.txt': '' }))).toEqual({ id: null, reason: 'no adapter' })
  })

  it('strykerArgs scopes --mutate to line ranges and adds a runner only without a stryker config', () => {
    const ranges = new Map([['src/a.ts', [[2, 4], [12, 12]]]])
    expect(strykerArgs(ranges, dirWith({ 'node_modules/@stryker-mutator/vitest-runner/package.json': '{}' })))
      .toEqual(['run', '--mutate', 'src/a.ts:2-4,src/a.ts:12-12', '--reporters', 'json', '--testRunner', 'vitest'])
    expect(strykerArgs(ranges, dirWith({ 'node_modules/@stryker-mutator/jest-runner/package.json': '{}' })).slice(-2)).toEqual(['--testRunner', 'jest'])
    expect(strykerArgs(ranges, dirWith({ 'stryker.config.mjs': '', 'node_modules/@stryker-mutator/vitest-runner/package.json': '{}' })))
      .toEqual(['run', '--mutate', 'src/a.ts:2-4,src/a.ts:12-12', '--reporters', 'json'])
  })

  it('survivors are Survived or NoCoverage mutants on changed lines only', () => {
    const m = (status: string, line: number, mutatorName = 'EqualityOperator') => ({ status, mutatorName, location: { start: { line } } })
    const report = { files: { 'src/a.ts': { mutants: [m('Survived', 3), m('NoCoverage', 12, 'BlockStatement'), m('Killed', 3), m('Survived', 7), m('Timeout', 2)] }, 'src/z.ts': { mutants: [m('Survived', 1)] } } }
    expect(survivors(report, new Map([['src/a.ts', [[2, 4], [12, 12]]]]))).toEqual([
      { file: 'src/a.ts', line: 3, mutator: 'EqualityOperator', status: 'Survived' },
      { file: 'src/a.ts', line: 12, mutator: 'BlockStatement', status: 'NoCoverage' },
    ])
  })
})
