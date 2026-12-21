import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
const plugin = join(root, 'plugins', 'maestro-guard')
const src = join(plugin, 'src')
const dist = join(plugin, 'dist')

describe('maestro-guard committed build', () => {
  it('ships an .mjs and .d.mts beside every source entry', () => {
    const entries = readdirSync(src).filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts'))
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) {
      const base = entry.slice(0, -3)
      expect(existsSync(join(dist, `${base}.mjs`)), `${base}.mjs`).toBe(true)
      expect(existsSync(join(dist, `${base}.d.mts`)), `${base}.d.mts`).toBe(true)
    }
  })

  it('holds only compiled .mjs and .d.mts, never lib/', () => {
    expect(existsSync(join(plugin, 'lib'))).toBe(false)
    for (const file of readdirSync(dist)) {
      expect(file.endsWith('.mjs') || file.endsWith('.d.mts'), file).toBe(true)
    }
  })

  it('the committed dist matches a fresh compile', () => {
    expect(() => execFileSync(process.execPath, [join(root, 'scripts', 'build-guard.mjs'), '--check'], { encoding: 'utf8' })).not.toThrow()
  })
})
