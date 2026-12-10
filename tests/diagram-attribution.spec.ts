import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
const notices = join(root, 'plugins/maestro-design/THIRD-PARTY-NOTICES.md')
const learnings = join(root, 'plugins/maestro-design/skills/diagram-studio/references/diagram-design-learnings.md')

describe('diagram-design attribution retained in maestro-design', () => {
  it('keeps the full MIT notice and points the skill learnings at it', () => {
    expect(existsSync(notices), 'THIRD-PARTY-NOTICES.md is missing').toBe(true)
    const noticeText = readFileSync(notices, 'utf8')
    expect(noticeText).toContain('Copyright (c) 2025 Cathryn Lavery')
    expect(noticeText).toContain('Permission is hereby granted, free of charge')
    expect(noticeText).toContain('cathrynlavery/diagram-design')

    const learningsText = readFileSync(learnings, 'utf8')
    expect(learningsText).toContain('Cathryn Lavery')
    expect(learningsText).toContain('THIRD-PARTY-NOTICES.md')

    expect(noticeText).not.toMatch(/[\u2013\u2014]/)
    const licenceLine = learningsText.split('\n').find((line) => line.includes('Cathryn Lavery'))
    expect(licenceLine, 'licence line is missing').toBeDefined()
    expect(licenceLine).not.toMatch(/[\u2013\u2014]/)
    expect(licenceLine).toContain('THIRD-PARTY-NOTICES.md at this plugin root.')
    expect(licenceLine!.indexOf('THIRD-PARTY-NOTICES.md')).toBeLessThan(licenceLine!.indexOf('https://'))
  })
})
