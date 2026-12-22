import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolveGuardConfig } from '../../plugins/maestro-guard/src/config.js'

const skill = readFileSync(
  fileURLToPath(new URL('../../plugins/maestro-guard/skills/guard-setup/SKILL.md', import.meta.url)),
  'utf8',
)

describe('guard-setup skill examples', () => {
  const blocks = [...skill.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1])

  it('has at least one JSON example', () => {
    expect(blocks.length).toBeGreaterThan(0)
  })

  for (const [i, block] of blocks.entries()) {
    it(`JSON example ${i + 1} resolves as a project file with no problems`, () => {
      const parsed = JSON.parse(block)
      const r = resolveGuardConfig({ project: parsed })
      expect(r.problems).toEqual([])
    })
  }
})
