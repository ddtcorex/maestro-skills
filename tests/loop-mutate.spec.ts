import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hunkRanges, pickAdapter, strykerArgs, survivors } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/mutate.mjs'
import { git, loopScript, tmpRepo } from './helpers/loop'

const dirWith = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'loop-mutate-'))
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

describe('loop mutate', () => {
  it('hunkRanges reads only hunk headers, so added content that looks like a header is ignored', () => {
    const diff = ['diff --git a/x b/x', '--- a/x', '+++ b/x', '@@ -1,0 +2,3 @@', '+x', '+++ b/zzz', '+@@ -1 +99 @@', '@@ -10 +12 @@', '-old', '+new', '@@ -20,2 +21,0 @@', '-gone', '-gone'].join('\n')
    expect(hunkRanges(diff)).toEqual([[2, 4], [12, 12]])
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
    expect(survivors({ files: { 'src/a.ts': { mutants: [{ status: 'Survived', mutatorName: 'BlockStatement', location: { start: { line: 10 }, end: { line: 13 } } }] } } }, new Map([['src/a.ts', [[12, 12]]]])))
      .toEqual([{ file: 'src/a.ts', line: 10, mutator: 'BlockStatement', status: 'Survived' }])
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
    expect(JSON.parse(readFileSync(join(state, `mutate-${head}.json`), 'utf8'))).toEqual({ head, mergeBase: git(repo, 'merge-base', 'master', 'HEAD'), passed: false })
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

  // A repo with a fake stryker driven by FAKE_REPORT (JSON or 'none') and FAKE_EXIT.
  const FAKE = [
    '#!/usr/bin/env node',
    "const fs = require('node:fs')",
    "const at = process.argv.indexOf('--mutate')",
    "fs.writeFileSync('args.txt', process.argv[at + 1])",
    "if (process.env.FAKE_REPORT !== 'none') { fs.mkdirSync('reports/mutation', { recursive: true }); fs.writeFileSync('reports/mutation/mutation.json', process.env.FAKE_REPORT) }",
    "if (process.env.FAKE_TOUCH) fs.appendFileSync(process.env.FAKE_TOUCH, 'mutated\\n')",
    "process.exit(Number(process.env.FAKE_EXIT ?? 0))",
  ].join('\n')
  const strykerRepo = (files: Record<string, string>) => {
    const repo = tmpRepo()
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    writeFileSync(join(repo, 'package.json'), '{}')
    writeFileSync(join(repo, '.gitignore'), 'node_modules\nargs.txt\nreports\n')
    for (const [path, body] of Object.entries(files)) { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), body) }
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'base')
    mkdirSync(join(repo, 'node_modules/.bin'), { recursive: true })
    writeFileSync(join(repo, 'node_modules/.bin/stryker'), FAKE, { mode: 0o755 })
    git(repo, 'checkout', '-q', '-b', 'work')
    const change = (edits: Record<string, string | null>) => {
      for (const [path, body] of Object.entries(edits)) {
        if (body === null) git(repo, 'rm', '-q', path)
        else { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), body) }
      }
      git(repo, 'add', '-A')
      git(repo, 'commit', '-q', '-m', 'change')
    }
    const cli = (cmd: string, args: string[], fake: { report?: unknown, exit?: number, touch?: string } = {}) => JSON.parse(execFileSync('node', [loopScript, cmd, ...args], {
      cwd: repo, encoding: 'utf8',
      env: { ...process.env, MAESTRO_LOOP_STATE: state, MAESTRO_LOOP_USER_CONFIG: join(state, 'none.json'), FAKE_REPORT: fake.report === undefined ? 'none' : typeof fake.report === 'string' ? fake.report : JSON.stringify(fake.report), FAKE_EXIT: String(fake.exit ?? 0), FAKE_TOUCH: fake.touch ?? '' },
    }))
    return { repo, state, change, cli, args: () => readFileSync(join(repo, 'args.txt'), 'utf8') }
  }
  const killedIn = (...files: string[]) => ({ files: Object.fromEntries(files.map((f) => [f, { mutants: [{ status: 'Killed', mutatorName: 'X', location: { start: { line: 1 } } }] }])) })

  it('review 1: paths with spaces or non ASCII letters are mutated, never dropped', () => {
    const r = strykerRepo({ 'src/é.js': 'a\n', 'src/a b.js': 'a\n' })
    r.change({ 'src/é.js': 'b\n', 'src/a b.js': 'b\n' })
    const out = r.cli('mutate', ['--base', 'master'], { report: killedIn('src/é.js', 'src/a b.js') })
    expect(out.mutated.sort()).toEqual(['src/a b.js', 'src/é.js'])
    expect(out.passed).toBe(true)
    expect(r.args().split(',').sort()).toEqual(['src/a b.js:1-1', 'src/é.js:1-1'])
  })

  it('review 2: an added line that reads like a file header does not hide later hunks', () => {
    const r = strykerRepo({ 'src/m.js': Array.from({ length: 10 }, (_, n) => `l${n + 1}`).join('\n') + '\n' })
    r.change({ 'src/m.js': ['++ b/zzz', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8', 'changed9', 'l10'].join('\n') + '\n' })
    r.cli('mutate', ['--base', 'master'], { report: killedIn('src/m.js') })
    expect(r.args()).toBe('src/m.js:1-1,src/m.js:9-9')
  })

  it('review 3: a proof made against another base does not satisfy decide', () => {
    const r = strykerRepo({ 'src/a.js': 'a\n' })
    r.change({ 'src/a.js': 'b\n' })
    expect(r.cli('mutate', ['--base', 'HEAD'])).toMatchObject({ passed: true })
    expect(r.cli('decide', ['--base', 'master']).reasons).toContain('F10-proof')
    expect(r.cli('mutate', ['--base', 'master'], { report: killedIn('src/a.js') })).toMatchObject({ passed: true })
    expect(r.cli('decide', ['--base', 'master']).reasons).not.toContain('F10-proof')
  })

  it('review 4: a report left from an earlier run is never read, and is not deleted', () => {
    const r = strykerRepo({ 'src/a.js': 'a\n' })
    r.change({ 'src/a.js': 'b\n' })
    mkdirSync(join(r.repo, 'reports/mutation'), { recursive: true })
    writeFileSync(join(r.repo, 'reports/mutation/mutation.json'), '{"files":{}}')
    expect(r.cli('mutate', ['--base', 'master'], { exit: 1 })).toMatchObject({ passed: false, reasons: ['an earlier reports/mutation/mutation.json exists; move it away first'] })
    expect(readFileSync(join(r.repo, 'reports/mutation/mutation.json'), 'utf8')).toBe('{"files":{}}')
  })

  it('review 4: a failing stryker exit or a file missing from the report fails the proof', () => {
    const r = strykerRepo({ 'src/a.js': 'a\n', 'src/b.js': 'a\n' })
    r.change({ 'src/a.js': 'b\n', 'src/b.js': 'b\n' })
    expect(r.cli('mutate', ['--base', 'master'], { report: killedIn('src/a.js', 'src/b.js'), exit: 1 })).toMatchObject({ passed: false, reasons: ['stryker exit 1'] })
    expect(r.cli('mutate', ['--base', 'master'], { report: killedIn('src/a.js') })).toMatchObject({ passed: false, reasons: ['not in report src/b.js'] })
  })

  it('a src change that only deletes lines fails the proof: nothing proves the removal', () => {
    const r = strykerRepo({ 'src/a.js': 'a\nguard\n' })
    r.change({ 'src/a.js': 'a\n' })
    expect(r.cli('mutate', ['--base', 'master'])).toMatchObject({ passed: false, reasons: ['src/a.js only deletes lines'] })
    const d = strykerRepo({ 'docs/x.md': 'a\n' })
    d.change({ 'docs/x.md': 'b\n' })
    expect(d.cli('mutate', ['--base', 'master'])).toMatchObject({ passed: true, reasons: ['no src change'] })
  })

  it('ignored mutants on changed lines fail the proof and are listed with their reason', () => {
    const r = strykerRepo({ 'src/a.js': 'a\n' })
    r.change({ 'src/a.js': 'b\n' })
    const report = { files: { 'src/a.js': { mutants: [
      { status: 'Ignored', mutatorName: 'ArithmeticOperator', statusReason: 'adding zero is an equivalent mutant', location: { start: { line: 1 } } },
      { status: 'Killed', mutatorName: 'X', location: { start: { line: 1 } } },
    ] } } }
    expect(r.cli('mutate', ['--base', 'master'], { report })).toMatchObject({
      passed: false, reasons: ['ignored'], survived: [],
      ignored: [{ file: 'src/a.js', line: 1, mutator: 'ArithmeticOperator', reason: 'adding zero is an equivalent mutant' }],
    })
  })

  it('a path the mutation tool would read as a pattern is refused before running', () => {
    const r = strykerRepo({ 'src/a,b.js': 'a\n' })
    r.change({ 'src/a,b.js': 'b\n' })
    expect(r.cli('mutate', ['--base', 'master'])).toMatchObject({ passed: false, reasons: ['path the mutation tool cannot scope: src/a,b.js'] })
    expect(existsSync(join(r.repo, 'args.txt'))).toBe(false)
  })

  it('changes the tool leaves in the tree fail the proof and are left for a human', () => {
    const r = strykerRepo({ 'src/a.js': 'a\n' })
    r.change({ 'src/a.js': 'b\n' })
    expect(r.cli('mutate', ['--base', 'master'], { report: killedIn('src/a.js'), touch: 'src/a.js' }))
      .toMatchObject({ passed: false, reasons: ['the mutation tool left changes in the tree: src/a.js'] })
    expect(readFileSync(join(r.repo, 'src/a.js'), 'utf8')).toBe('b\nmutated\n')
  })

  it('review M2: a path with a colon, backslash or leading hash is refused', () => {
    const r = strykerRepo({ 'src/a:1-2.js': 'a\n' })
    r.change({ 'src/a:1-2.js': 'b\n' })
    expect(r.cli('mutate', ['--base', 'master'])).toMatchObject({ passed: false, reasons: ['path the mutation tool cannot scope: src/a:1-2.js'] })
  })

  it('review M4: an unreadable report still gets the tree check', () => {
    const r = strykerRepo({ 'src/a.js': 'a\n' })
    r.change({ 'src/a.js': 'b\n' })
    expect(r.cli('mutate', ['--base', 'master'], { report: 'not json {', touch: 'src/a.js' }))
      .toMatchObject({ passed: false, reasons: ['unreadable stryker report', 'the mutation tool left changes in the tree: src/a.js'] })
  })
})
