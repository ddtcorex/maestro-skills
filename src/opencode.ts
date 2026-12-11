import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Plugin } from '@opencode/plugin'
import { AREAS } from './areas.js'
import { parseFrontmatter } from './frontmatter.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_PLUGINS_DIR = resolve(__dirname, '../plugins')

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

    const loaded: Array<{ id: string; name: string; description?: string; path: string; content: string }> = []
    for (const area of known) {
      for (const skillId of AREAS[area]) {
        const path = resolve(join(DEFAULT_PLUGINS_DIR, area, 'skills', skillId, 'SKILL.md'))
        const raw = await readFile(path, 'utf8').catch(() => null)
        if (raw === null) continue
        const { metadata, body } = parseFrontmatter(raw)
        loaded.push({
          id: skillId,
          name: metadata.name || skillId,
          description: metadata.description,
          path,
          content: body,
        })
      }
    }

    await ctx.skill.transform(editor => {
      for (const skill of loaded) editor.add(skill as never)
    })
  },
})
