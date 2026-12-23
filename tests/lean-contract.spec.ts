import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..')
const plugin = join(root, 'plugins', 'maestro-lean')
const rules = join(plugin, 'rules.md')
const notice = join(plugin, 'THIRD-PARTY-NOTICES.md')

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

describe('maestro-lean contract', () => {
  it('rules carry the ladder, scope step and never-cut list', () => {
    expect(existsSync(rules), 'rules.md is missing').toBe(true)
    const text = readFileSync(rules, 'utf8')
    expect(text.startsWith('# Smallest complete change')).toBe(true)
    for (const token of ['Never cut', 'every caller', 'standard library', 'shortcut:', 'Same branch is not a new test', 'a comment the change makes false'])
      expect(text, token).toContain(token)
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(4500)
    expect(text).not.toMatch(/ponytail/i)
    expect(text).not.toMatch(/\b(?:lite|ultra)\b/i)
  })

  it('rules/AGENTS.md is a real copy of rules.md for Antigravity', () => {
    const copy = join(plugin, 'rules', 'AGENTS.md')
    expect(existsSync(copy), 'rules/AGENTS.md is missing').toBe(true)
    expect(lstatSync(copy).isSymbolicLink()).toBe(false)
    expect(readFileSync(copy)).toEqual(readFileSync(rules))
  })

  it('keeps the upstream MIT notice', () => {
    expect(existsSync(notice), 'THIRD-PARTY-NOTICES.md is missing').toBe(true)
    const text = readFileSync(notice, 'utf8')
    expect(text).toContain('Copyright (c) 2026 DietrichGebert')
    expect(text).toContain('Permission is hereby granted, free of charge')
    expect(text).toContain('DietrichGebert/ponytail')
    expect(text).toContain('96608e0')
    for (const adapted of ['rules.md', 'map.mjs', 'lean-review']) expect(text, adapted).toContain(adapted)
  })

  it('names no upstream brand outside the notice', () => {
    for (const file of walk(plugin)) {
      if (file === notice) continue
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/ponytail/i)
    }
  })
})
