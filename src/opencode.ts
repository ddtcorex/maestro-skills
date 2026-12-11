import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Plugin } from '@opencode/plugin'
import type { AbsolutePath } from '@opencode/schema/schema'
import type { Skill } from '@opencode/schema/skill'
import { AREAS } from './areas.js'
import { parseFrontmatter } from './frontmatter.js'
import { buildMap } from '../plugins/maestro-lean/map.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_PLUGINS_DIR = resolve(__dirname, '../plugins')
const LEAN_MARKER = '<!-- maestro-lean -->'

interface SystemPart {
  type: 'text'
  text: string
}

interface SessionRequest {
  system: SystemPart[]
}

interface OpenCodeOptions {
  areas?: string | string[]
}

export default Plugin.define({
  id: 'maestro-skills',
  async setup(ctx) {
    const options = ctx.options as OpenCodeOptions
    const requested = options.areas === undefined ? Object.keys(AREAS) : [options.areas].flat()
    const unknown = requested.filter(area => !Object.hasOwn(AREAS, area))
    const known = requested.filter(area => Object.hasOwn(AREAS, area))
    const maybeLogger = (ctx as unknown as { logger?: { warn?: (message: string) => void } }).logger
    const warn = typeof maybeLogger?.warn === 'function'
      ? maybeLogger.warn.bind(maybeLogger)
      : console.warn
    if (unknown.length) warn(`maestro-skills: unknown area ${unknown.join(', ')}; known: ${Object.keys(AREAS).join(', ')}`)

    const loaded: Skill.Info[] = []
    for (const area of known) {
      for (const skillId of AREAS[area]) {
        const path = resolve(join(DEFAULT_PLUGINS_DIR, area, 'skills', skillId, 'SKILL.md'))
        const raw = await readFile(path, 'utf8').catch(() => null)
        if (raw === null) continue
        const { metadata, body } = parseFrontmatter(raw)
        // The schema brands are compile-time only; the host never supplies @opencode/schema at runtime.
        loaded.push({
          id: skillId as Skill.ID,
          name: (metadata.name || skillId) as Skill.Name,
          description: metadata.description,
          path: path as AbsolutePath,
          content: body,
        })
      }
    }

    await ctx.skill.transform(editor => {
      for (const skill of loaded) editor.add(skill)
    })

    // The session context hook runs on every request, so the part is built once here and its
    // marker decides whether this request already carries it.
    const session = (ctx as unknown as { session?: { hook?: (name: 'context', callback: (input: SessionRequest) => void) => void } }).session
    if (known.includes('maestro-lean') && typeof session?.hook === 'function') {
      const rules = await readFile(resolve(join(DEFAULT_PLUGINS_DIR, 'maestro-lean', 'rules.md')), 'utf8').catch(() => '')
      if (rules) {
        const map = buildMap(process.cwd())
        const text = `${LEAN_MARKER}\n${rules}${map ? `\n\n${map}` : ''}`
        session.hook('context', input => {
          if (input.system.some(part => part.type === 'text' && part.text.startsWith(LEAN_MARKER))) return
          input.system.push({ type: 'text', text })
        })
      }
    }
  },
})
