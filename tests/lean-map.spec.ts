import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildMap } from '../plugins/maestro-lean/map.mjs'

const map = join(__dirname, '..', 'plugins', 'maestro-lean', 'map.mjs')

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'lean-map-'))
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x'], { cwd: dir })
  return dir
}

describe('maestro-lean codebase map', () => {
  it('lists exported names by folder', () => {
    const dir = repo({
      'lib/util.mjs': 'export function slugify(s) {\n  return s.toLowerCase()\n}\n',
      'src/a.php': '<?php\ndeclare(strict_types=1);\nclass Cart {\n}\n',
    })
    const out = buildMap(dir)
    expect(out.startsWith('## Codebase map')).toBe(true)
    expect(out).toContain('slugify')
    expect(out).toContain('Cart')
  })

  it('skips tests and vendored dirs', () => {
    const dir = repo({
      'lib/keep.mjs': 'export function keptName() {}\n',
      'tests/x.test.mjs': 'export function testOnlyThing() {}\n',
      'node_modules/y.js': 'export function vendoredThing() {}\n',
    })
    const out = buildMap(dir)
    expect(out).toContain('keptName')
    expect(out).not.toContain('testOnlyThing')
    expect(out).not.toContain('vendoredThing')
  })

  it('respects the budget', () => {
    const files: Record<string, string> = {}
    for (let dir = 0; dir < 50; dir++)
      for (let file = 0; file < 6; file++)
        files[`src/d${dir}/f${file}.mjs`] = `export function fn${dir}_${file}() {}\n`
    const out = buildMap(repo(files), 500)
    expect(out.length).toBeGreaterThan(0)
    expect(out.length).toBeLessThanOrEqual(500)
  })

  it('is empty outside git', () => {
    const plain = mkdtempSync(join(tmpdir(), 'lean-map-plain-'))
    writeFileSync(join(plain, 'a.mjs'), 'export function outsideGit() {}\n')
    expect(buildMap(plain)).toBe('')
  })

  it('CLI exits 0 on a missing dir', () => {
    expect(() => execFileSync('node', [map, '/no/such/dir'], { encoding: 'utf8' })).not.toThrow()
  })
})
