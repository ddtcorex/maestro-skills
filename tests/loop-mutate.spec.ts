import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { changedRanges, pickAdapter, strykerArgs, survivors } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/mutate.mjs'
import { git, loopScript, tmpRepo } from './helpers/loop'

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

  it('loop.mjs mutate runs the adapter on changed lines, records the proof and leaves the tree clean', () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    const fake = [
      '#!/usr/bin/env node',
      "const fs = require('node:fs')",
      "const at = process.argv.indexOf('--mutate')",
      "fs.writeFileSync('args.txt', process.argv[at + 1])",
      "fs.mkdirSync('reports/mutation', { recursive: true })",
      "fs.writeFileSync('reports/mutation/mutation.json', JSON.stringify({ files: { 'src/a.js': { mutants: [{ status: 'Survived', mutatorName: 'EqualityOperator', location: { start: { line: 2 } } }] } } }))",
    ].join('\n')
    writeFileSync(join(repo, 'package.json'), '{}')
    writeFileSync(join(repo, '.gitignore'), 'node_modules\nargs.txt\n')
    mkdirSync(join(repo, 'src'))
    writeFileSync(join(repo, 'src/a.js'), 'export const a = (x) =>\n  x > 1\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'base')
    mkdirSync(join(repo, 'node_modules/.bin'), { recursive: true })
    writeFileSync(join(repo, 'node_modules/.bin/stryker'), fake, { mode: 0o755 })
    git(repo, 'checkout', '-q', '-b', 'work')
    writeFileSync(join(repo, 'src/a.js'), 'export const a = (x) =>\n  x >= 1\n')
    git(repo, 'commit', '-qam', 'change')
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    const out = JSON.parse(execFileSync('node', [loopScript, 'mutate', '--base', 'master'], { cwd: repo, encoding: 'utf8', env }))
    expect(out).toMatchObject({ adapter: 'stryker', passed: false, mutated: ['src/a.js'], survived: [{ file: 'src/a.js', line: 2, status: 'Survived' }] })
    expect(readFileSync(join(repo, 'args.txt'), 'utf8')).toBe('src/a.js:2-2')
    expect(git(repo, 'status', '--porcelain')).toBe('')
    const head = git(repo, 'rev-parse', 'HEAD')
    expect(JSON.parse(readFileSync(join(state, `mutate-${head}.json`), 'utf8'))).toEqual({ head, passed: false })
  })

  it('loop.mjs mutate with mutation off records a failed proof without running', () => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeFileSync(join(repo, 'maestro-loop.json'), JSON.stringify({ mutation: 'off' }))
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'off')
    const env = { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json') }
    expect(JSON.parse(execFileSync('node', [loopScript, 'mutate', '--base', 'master'], { cwd: repo, encoding: 'utf8', env })))
      .toMatchObject({ passed: false, reasons: ['mutation off'] })
  })
})
