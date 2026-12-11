import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
import opencodePlugin from '../src/opencode.ts'
import { apply } from '../src/index.ts'
import { AREAS } from '../src/areas.ts'
import { parseFrontmatter } from '../src/frontmatter.ts'

interface RegisteredSkill {
  id: string
  name: string
  description?: string
  path: string
  content: string
}

function mockCtx(options: Record<string, unknown> = {}) {
  const registered: RegisteredSkill[] = []
  const warnings: string[] = []
  const ctx = {
    options,
    skill: {
      transform: vi.fn(async (callback: (editor: { add: (skill: RegisteredSkill) => void }) => void) => {
        callback({ add: (skill: RegisteredSkill) => registered.push(skill) })
        return { dispose: async () => {} }
      }),
    },
    logger: { warn: (message: string) => warnings.push(message) },
  }
  return { ctx, registered, warnings }
}

async function register(options: Record<string, unknown> = {}) {
  const harness = mockCtx(options)
  await opencodePlugin.setup(harness.ctx as never)
  return harness
}

describe('OpenCode skill plugin', () => {
  it('uses the maestro-skills plugin id', () => {
    expect(opencodePlugin.id).toBe('maestro-skills')
  })

  it('registers every skill with a path to the single source file', async () => {
    const { registered } = await register()
    expect(registered.map(skill => skill.id).sort()).toEqual(Object.values(AREAS).flat().sort())
    expect(registered.length).toBeGreaterThan(0)
    for (const skill of registered) {
      expect(skill.path).toMatch(/\/plugins\/[^/]+\/skills\/[^/]+\/SKILL\.md$/)
      expect(existsSync(skill.path)).toBe(true)
      const raw = readFileSync(skill.path, 'utf8')
      expect(skill.content).toBe(parseFrontmatter(raw).body)
      expect(skill.name.length).toBeGreaterThan(0)
    }
  })

  it('uses the folded frontmatter description, not the raw block scalar', async () => {
    const { registered } = await register()
    const skill = registered.find(entry => entry.id === 'maestro-brainstorming')
    expect(skill).toBeDefined()
    const raw = readFileSync(skill!.path, 'utf8')
    expect(skill!.description).toBe(parseFrontmatter(raw).metadata.description)
    expect(skill!.description).not.toContain('\n')
  })

  it('narrows registration to the named areas', async () => {
    const { registered } = await register({ areas: ['maestro-process'] })
    expect(registered.map(skill => skill.id).sort()).toEqual([...AREAS['maestro-process']].sort())
  })

  it('warns on an unknown area and registers nothing for it', async () => {
    const { registered, warnings } = await register({ areas: ['nope'] })
    expect(registered).toEqual([])
    expect(warnings.some(message => message.includes('nope'))).toBe(true)
  })

  it('keeps the Cordis apply export intact', () => {
    expect(typeof apply).toBe('function')
  })

  it('exposes the server part OpenCode loads and keeps the Cordis main entry', () => {
    const exports = packageJson.exports as Record<string, unknown>
    expect(exports['./server']).toEqual(exports['./opencode'])
    expect(packageJson.main).toBe('./lib/index.js')
    expect(typeof exports['.']).toBe('object')
  })
})
