import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadPerfTemplate, loadThemeDoc, devCoreRefs } from './helpers/report-template'

const refs = join(__dirname, '..', 'plugins', 'maestro-magento2', 'skills', 'magento2-performance-audit', 'references')
const template = () => readFileSync(join(refs, 'report-template.md'), 'utf-8')
const htmlTemplate = () => loadPerfTemplate()
const perPage = () => readFileSync(join(refs, 'per-page-type-audit.md'), 'utf-8')
const cwvText = () => readFileSync(join(refs, 'core-web-vitals.md'), 'utf-8')

describe('perf-audit frozen URL set and comparison gate', () => {
  it('documents the urlSet schema block in the sidecar section', () => {
    expect(template()).toContain('urlSet')
  })

  it('states the URI normalization rule (path plus query, scheme and host ignored, trailing slash normalized)', () => {
    const body = template()
    expect(body).toMatch(/path plus query/i)
    expect(body).toMatch(/scheme and host ignored/i)
    expect(body).toMatch(/trailing slash normalized/i)
  })

  it('states the dagger footnote rule for 301 substitutions', () => {
    const body = template()
    expect(body).toMatch(/301/)
    expect(body).toMatch(/dagger/i)
  })

  it('states the hard gate for divergent URL sets without a recorded reason', () => {
    expect(template()).toMatch(/without a recorded reason/i)
  })

  it('notes in per-page-type-audit.md that the audited URL set is frozen and reused for later comparisons', () => {
    const body = perPage()
    expect(body).toMatch(/frozen/i)
    expect(body).toMatch(/reused for later comparisons/i)
  })
})

describe('perf-audit same metrics comparison matrix', () => {
  const columns = ['Queries', 'Profiler root', 'TTFB (uncached)', 'Score', 'LCP', 'CLS', 'TTFB (warm)', 'HIT proof']

  it('documents the before/after matrix with the closed uncached and warm columns in report-template.md', () => {
    const body = template()
    expect(body).toMatch(/before\/after/i)
    expect(body).toContain(`| Page | ${columns.join(' | ')} |`)
    expect(body).toMatch(/column set extends only through .*template update/i)
  })

  it('renders the uncached and warm matrix slot in the perf template', () => {
    const body = htmlTemplate()
    expect(body).toMatch(/before\/after/i)
    expect(body).toContain('{{matrix}}')
    expect(body).toMatch(/Uncached server render/)
    expect(body).toMatch(/median of 3/)
  })

  it('states a metric recorded on one side only is a gate failure, not a blank cell', () => {
    expect(template()).toMatch(/one side only.*gate failure/i)
    // The HTML card states the same rule in rendering terms: cold and warm are
    // both measured, a missing half is never rendered as a blank cell.
    expect(htmlTemplate()).toMatch(/Cold runs follow a page cache clean and prove their MISS/)
    expect(htmlTemplate()).toMatch(/median of 3/)
  })

  it('uses plain hyphens in the comparison gate headings and sample matrix rows', () => {
    const body = template()
    expect(body).toContain('## Comparison Gate - Frozen URL Set')
    expect(body).toContain('## Comparison Matrix - Same Metrics Before/After')
    expect(body).toContain('home - before/after')
    expect(body).toContain('category_small - before/after')
  })

  it('states how to read a comparison cell in the HTML report', () => {
    const proseLine = htmlTemplate().split('\n').find((line) => line.includes('One row per page'))
    expect(proseLine).toContain('a comparison cell reads before → after')
  })

  it('hyphenates re-audit and top-level compounds where those words appear', () => {
    expect(template()).toMatch(/top-level/i)
    expect(template()).not.toMatch(/re audit/i)
    expect(template()).not.toMatch(/top level/i)
    expect(htmlTemplate()).not.toMatch(/re audit/i)
  })
})

describe('perf-audit baseline mode without prior audit', () => {
  it('omits the matrix on a first audit and records a baseline note instead', () => {
    expect(template()).toMatch(/no prior URL set/i)
    expect(template()).toMatch(/comparison deferred/i)
    expect(template()).toMatch(/Baseline recorded/i)
  })
})

describe('perf-audit review findings C2 and I4', () => {
  it('uses only sample placeholder paths with no French taxonomy path', () => {
    expect(template()).toContain('sample-')
    for (const body of [template(), htmlTemplate(), cwvText()]) {
      expect(body).not.toContain('eveil')
      expect(body).not.toContain('livre-sonore')
    }
    expect(template()).not.toContain('store.test')
    expect(cwvText()).not.toContain('your-store.test')
  })

  it('keeps every example.test sample path on sample-', () => {
    for (const body of [template()]) {
      const urls = [...body.matchAll(/example\.test(\/\S*)/gi)].map((m) => m[1])
      const paths = urls.filter((p) => p && p !== '/' && p.includes('.html'))
      expect(paths.length).toBeGreaterThan(0)
      for (const p of paths) {
        expect(p).toMatch(/sample-/)
      }
    }
  })
})
