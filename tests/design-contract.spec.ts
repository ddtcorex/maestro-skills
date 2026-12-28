import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from '../src/frontmatter.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const PLUGIN = join(root, 'plugins/maestro-design')
const SKILLS = join(PLUGIN, 'skills')
const NOTICE = join(PLUGIN, 'THIRD-PARTY-NOTICES.md')

/** Design-area skills that follow the shared description, size and reference contract. */
export const DESIGN_SKILLS: string[] = ['maestro-design', 'maestro-design-system', 'maestro-product-ui', 'maestro-design-review', 'maestro-design-artifacts']

const read = (path: string): string => readFileSync(path, 'utf8')

function pluginFiles(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? pluginFiles(path) : [path]
  })
}

function described(name: string): { raw: string; description: string } {
  const raw = read(join(SKILLS, name, 'SKILL.md'))
  return { raw, description: parseFrontmatter(raw).metadata.description ?? '' }
}

describe('design skill contract', () => {
  for (const name of DESIGN_SKILLS) {
    describe(name, () => {
      it('carries a trigger-shaped description under 500 characters', () => {
        const { description } = described(name)
        expect(description, 'description must start with Use when').toMatch(/^Use when/)
        expect(description, 'description must say what it is not for').toContain('Not for')
        expect(description.length, 'description is too long').toBeLessThanOrEqual(500)
      })

      it('keeps the header valid for a strict YAML parser', () => {
        const line = described(name).raw.split('\n').find(l => l.startsWith('description: ')) ?? ''
        const value = line.slice('description: '.length)
        if (!/^["']/.test(value)) expect(value, 'an unquoted ": " or " #" breaks strict YAML').not.toMatch(/: | #/)
      })

      it('keeps SKILL.md at or under 1,200 words', () => {
        const { raw } = described(name)
        const words = raw.trim().split(/\s+/).length
        expect(words, `${name}/SKILL.md has ${words} words`).toBeLessThanOrEqual(1200)
      })

      it('names every reference it holds and holds every reference it names', () => {
        const { raw } = described(name)
        const dir = join(SKILLS, name, 'references')
        const onDisk = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.md')).sort() : []
        const named = [...new Set([...raw.matchAll(/references\/([\w.-]+\.md)/g)].map(m => m[1]))].sort()
        for (const file of named) {
          expect(onDisk, `SKILL.md names references/${file} but the file is missing`).toContain(file)
        }
        for (const file of onDisk) {
          expect(raw, `references/${file} is not named in SKILL.md`).toContain(`references/${file}`)
        }
      })

      it('refers to sibling skills by name, never by path', () => {
        const { raw } = described(name)
        expect(raw).not.toMatch(/\.\.\/(?:maestro-|diagram-studio)|plugins\//)
      })
    })
  }

  describe('maestro-design modes and scope', () => {
    it('names the two modes, the three widths and both design records', () => {
      const content = read(join(SKILLS, 'maestro-design', 'SKILL.md'))
      for (const token of ['extend', 'new', '375', '768', '1440', 'DESIGN.md', 'MASTER.md']) {
        expect(content, `maestro-design must name ${token}`).toContain(token)
      }
      expect(content, 'a conflicting brief goes back as a question').toMatch(/conflict/i)
    })

    it('points Hyva work at Hyva conventions, not Luma ones', () => {
      const hyva = read(join(SKILLS, 'maestro-design', 'references', 'stack-hyva.md'))
      expect(hyva).not.toMatch(/mage\/|`ViewModel\/`/)
      for (const token of ['Hyva/default-csp', 'Hyva/reset', 'tailwind-source.css', 'registerInlineScript']) expect(hyva, token).toContain(token)
    })

    it('drops the old style and industry tables', () => {
      for (const file of pluginFiles(PLUGIN)) {
        expect(read(file), relative(PLUGIN, file)).not.toMatch(/Curated Styles|Industry Rules|Design System Box/)
      }
    })

    it('extend.md follows the existing design and lists what is never added', () => {
      const extend = read(join(SKILLS, 'maestro-design', 'references/extend.md'))
      expect(extend).toContain('neighbouring')
      expect(extend).toContain('reuse')
      expect(extend).toMatch(/^## Never$/m)
      expect(extend).toContain('MASTER.md')
    })

    it('new-design.md asks for two or three directions', () => {
      const created = read(join(SKILLS, 'maestro-design', 'references/new-design.md'))
      expect(created).toContain('two or three directions')
    })

    const designer = (): string => read(join(SKILLS, 'maestro-design', 'references/designer.md'))
    const brief = (): string => read(join(SKILLS, 'maestro-design', 'references/designer-brief.md'))

    it('the designer files stay free of surfaces, models and personal tools', () => {
      for (const text of [designer(), brief()]) {
        expect(text).not.toMatch(/claude|codex|opencode|antigravity|\bdsh\b|\bopus\b|\bsonnet\b|designer-run|run\.mjs|--allow\b/i)
      }
    })

    it('the designer brief keeps every field and the language of the site', () => {
      for (const heading of ['Mode', 'Goal', 'Audience', 'Content', 'Language of visible copy', 'Stack and commands',
        'Extend inputs', 'New inputs', 'Constraints', 'Files it may change', 'Work folder',
        'Rules the designer cannot see from the session', 'Definition of done']) {
        expect(brief(), heading).toMatch(new RegExp(`^## ${heading}$`, 'm'))
      }
      expect(brief()).not.toMatch(/UI copy in English/)
    })

    it('the designer never commits, stops for a direction and leaves its state on disk', () => {
      for (const token of ['Files it may change', 'never commit', 'two or three directions', 'directions.md', 'not rendered', 'rewrite git history']) {
        expect(designer(), token).toContain(token)
      }
      // New mode records the system in DESIGN.md, which the designer may write only when the brief lists it.
      expect(brief()).toMatch(/^<Exact paths[^\n]*new mode[^\n]*DESIGN\.md/m)
    })
  })

  describe('maestro-design-system', () => {
    it('documents a YAML example with the stable core tokens and its alpha date', () => {
      const reference = read(join(SKILLS, 'maestro-design-system', 'references/design-md-format.md'))
      const example = reference.match(/```ya?ml\n([\s\S]*?)```/)?.[1] ?? ''
      for (const key of ['colors', 'typography', 'rounded', 'spacing', 'components']) {
        expect(example, `YAML example needs ${key}:`).toContain(`${key}:`)
      }
      expect(example).toContain('alpha')
      expect(reference).toContain('2026-12-16')
    })

    it('writes DESIGN.md only for a new design or on request', () => {
      const skill = read(join(SKILLS, 'maestro-design-system', 'SKILL.md'))
      expect(skill).toMatch(/Write `DESIGN\.md` only for a new design or on request/)
    })
  })

  describe('maestro-product-ui', () => {
    it('covers each data-view state in its own section', () => {
      const states = read(join(SKILLS, 'maestro-product-ui', 'references/states.md'))
      for (const heading of ['Loading', 'Empty', 'Error', 'Partial', 'No permission']) {
        expect(states, `states.md needs a ${heading} section`).toMatch(new RegExp(`^#{1,6} ${heading}$`, 'm'))
      }
    })

    it('points to maestro-design for the mode', () => {
      const skill = read(join(SKILLS, 'maestro-product-ui', 'SKILL.md'))
      expect(skill).toMatch(/mode[\s\S]{0,100}`maestro-design`|`maestro-design`[\s\S]{0,100}mode/i)
    })
  })

  describe('maestro-design-review', () => {
    it('reviews from screenshots at the three widths and does not edit', () => {
      const skill = read(join(SKILLS, 'maestro-design-review', 'SKILL.md'))
      for (const token of ['screenshot', '375', '768', '1440', 'does not edit']) {
        expect(skill, `review skill must say ${token}`).toContain(token)
      }
    })

    it('lists the five rubric axes and four severities', () => {
      const rubric = read(join(SKILLS, 'maestro-design-review', 'references/rubric.md'))
      for (const axis of ['Hierarchy', 'Consistency', 'Accessibility', 'Responsive', 'Copy']) {
        expect(rubric, `rubric needs ${axis}`).toContain(axis)
      }
      for (const severity of ['Critical', 'Major', 'Minor', 'Nit']) {
        expect(rubric, `rubric needs severity ${severity}`).toContain(severity)
      }
    })

    it('compares extended work with its neighbours in one screenshot', () => {
      const skill = read(join(SKILLS, 'maestro-design-review', 'SKILL.md'))
      expect(skill).toMatch(/neighbou?r[^.]*one screenshot|one screenshot[^.]*neighbou?r/i)
    })

    it('names the element, evidence, effect and fix for each finding', () => {
      const skill = read(join(SKILLS, 'maestro-design-review', 'SKILL.md'))
      expect(skill).toMatch(/element[^\n]*evidence[^\n]*effect[^\n]*fix/i)
    })
  })

  describe('maestro-design-artifacts', () => {
    it('builds email with tables and inline styles', () => {
      const email = read(join(SKILLS, 'maestro-design-artifacts', 'references/email.md'))
      expect(email).toContain('table')
      expect(email).toContain('inline')
    })

    it('builds slide decks at 16:9', () => {
      const slides = read(join(SKILLS, 'maestro-design-artifacts', 'references/slides.md'))
      expect(slides).toContain('16:9')
    })

    it('sends diagrams to diagram-studio and keeps charts data-driven', () => {
      const raw = described('maestro-design-artifacts').raw
      expect(raw).toMatch(/diagrams belong to `diagram-studio`/)
      expect(raw).toMatch(/Charts come from real data/)
    })
  })

  describe('third-party notices', () => {
    const SOURCES = [
      { source: 'pbakaus/impeccable', commit: '637e3ad', licence: 'Apache-2.0' },
      { source: 'anthropics/skills', commit: 'c82f95b', licence: 'Apache-2.0' },
      { source: 'google-labs-code/design.md', commit: '326ec86', licence: 'Apache-2.0' },
      { source: 'emilkowalski/skills', commit: '8660ace', licence: 'MIT' },
      { source: 'jiji262/claude-design-skill', commit: '36a7ad8', licence: 'MIT' },
    ]

    it('names all five sources with their commit and licence', () => {
      const notice = read(NOTICE)
      for (const { source, commit, licence } of SOURCES) {
        expect(notice, `notice must name ${source}`).toContain(source)
        expect(notice, `notice must name ${commit}`).toContain(commit)
        expect(notice, `notice must name ${licence}`).toContain(licence)
      }
    })

    it('keeps upstream source names out of the rest of the plugin', () => {
      for (const file of pluginFiles(PLUGIN)) {
        if (file === NOTICE) continue
        expect(read(file), relative(PLUGIN, file)).not.toMatch(/impeccable|emilkowalski|jiji262/i)
      }
    })

    it('ships the Apache-2.0 licence text', () => {
      const licence = read(join(PLUGIN, 'LICENSE-APACHE-2.0.txt'))
      expect(licence).toContain('Apache License')
      expect(licence).toContain('Version 2.0')
      expect(licence).toContain('END OF TERMS AND CONDITIONS')
    })
  })
})
