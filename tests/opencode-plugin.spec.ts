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
  const hooks: Array<{ name: string; callback: (input: { system: Array<{ type: string; text: string }> }) => void }> = []
  const ctx = {
    options,
    skill: {
      transform: vi.fn(async (callback: (editor: { add: (skill: RegisteredSkill) => void }) => void) => {
        callback({ add: (skill: RegisteredSkill) => registered.push(skill) })
        return { dispose: async () => {} }
      }),
    },
    session: {
      hook: vi.fn((name: string, callback: (input: { system: Array<{ type: string; text: string }> }) => void) => {
        hooks.push({ name, callback })
      }),
    },
    logger: { warn: (message: string) => warnings.push(message) },
  }
  return { ctx, registered, warnings, hooks }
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

  it('appends the lean rules once per request', async () => {
    const { hooks } = await register()
    expect(hooks.map(hook => hook.name)).toEqual(['context'])
    const context = hooks.find(hook => hook.name === 'context')
    expect(context, 'no context hook registered').toBeDefined()
    const input = { system: [] as Array<{ type: string; text: string }> }
    context!.callback(input)
    context!.callback(input)
    expect(input.system).toHaveLength(1)
    expect(input.system[0].text).toContain('# Smallest complete change')
  })

  it('registers no context hook without the area', async () => {
    const { hooks } = await register({ areas: ['maestro-process'] })
    expect(hooks).toEqual([])
  })

  it('registers lean-review with the other skills', async () => {
    const { registered } = await register()
    expect(registered.map(skill => skill.id)).toContain('lean-review')
  })

  it('value-imports only what the OpenCode host supplies at runtime', () => {
    // The host resolves only effect and @opencode/plugin for a plugin; an optional peer is never installed.
    const source = readFileSync(new URL('../src/opencode.ts', import.meta.url), 'utf8')
    const valueImports = [...source.matchAll(/^import (?!type )[^\n]*? from '([^']+)'/gm)].map(match => match[1])
    const bare = valueImports.filter(spec => !spec.startsWith('.') && !spec.startsWith('node:'))
    expect(bare).toEqual(['@opencode/plugin'])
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
