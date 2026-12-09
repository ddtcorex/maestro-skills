import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appendRun, enqueue, label, queue, report, shouldSample, stateDir } from '../plugins/maestro-process/skills/maestro-verify-loop/scripts/record.mjs'
import { loopScript, tmpRepo } from './helpers/loop'

const dir = () => join(mkdtempSync(join(tmpdir(), 'loop-state-')), 'loop')
const run = (over: Record<string, unknown> = {}) => ({
  at: '2026-12-09T00:00:00Z', remote: 'github.com/acme/w', branch: 'b', head: 'abcdef1234', mode: 'full',
  class: 'docs', verdict: 'gated', reasons: ['F1-mode'], ...over,
})

describe('loop record', () => {
  it('stateDir honours the override, then XDG_STATE_HOME', () => {
    expect(stateDir({ MAESTRO_LOOP_STATE: '/x' })).toBe('/x')
    expect(stateDir({ XDG_STATE_HOME: '/s' })).toBe(join('/s', 'maestro', 'loop'))
  })

  it('appendRun drops unknown keys', () => {
    const d = dir()
    appendRun(d, { ...run(), message: 'secret' })
    const line = readFileSync(join(d, 'runs.jsonl'), 'utf8')
    expect(line).not.toContain('secret')
    expect(JSON.parse(line).verdict).toBe('gated')
  })

  it('files are private', () => {
    const d = dir()
    appendRun(d, run())
    expect(statSync(join(d, 'runs.jsonl')).mode & 0o777).toBe(0o600)
    expect(statSync(d).mode & 0o777).toBe(0o700)
  })

  it('label rejects a free text category', () => {
    const d = dir()
    const id = enqueue(d, { ...run(), by: 'decide' })
    expect(() => label(d, id, 'defect:Some Text', { terminal: true })).toThrow()
  })

  it('label rejects an unknown id', () => {
    expect(() => label(dir(), 'nope-1', 'ok', { terminal: true })).toThrow('unknown queue id')
  })

  it('report aggregates per remote and class', () => {
    const d = dir()
    appendRun(d, run({ verdict: 'merge', reasons: [] }))
    appendRun(d, run({ verdict: 'gated' }))
    appendRun(d, run({ class: 'src', verdict: 'stop', reasons: ['F5-client'] }))
    const a = enqueue(d, { ...run({ verdict: 'merge' }), by: 'decide' })
    const b = enqueue(d, { ...run(), by: 'sample' })
    label(d, a, 'ok', { terminal: true })
    label(d, b, 'defect:missed-check', { terminal: true })
    const rows = report(d)
    expect(rows).toContainEqual({ remote: 'github.com/acme/w', class: 'docs', runs: 2, merge: 1, gated: 1, stop: 0, kept: 0, discarded: 0, labelled: 2, defects: 1, eligible: false })
    expect(rows).toContainEqual({ remote: 'github.com/acme/w', class: 'src', runs: 1, merge: 0, gated: 0, stop: 1, kept: 0, discarded: 0, labelled: 0, defects: 0, eligible: false })
  })

  it('a later label replaces an earlier one for the same item', () => {
    const d = dir()
    const id = enqueue(d, { ...run(), by: 'decide' })
    label(d, id, 'defect:missed-check', { terminal: true })
    label(d, id, 'ok', { terminal: true })
    expect(report(d)[0]).toMatchObject({ labelled: 1, defects: 0 })
  })

  it('shouldSample picks every fifth run', () => {
    for (const n of [5, 10]) expect(shouldSample(n)).toBe(true)
    for (const n of [1, 4, 6]) expect(shouldSample(n)).toBe(false)
  })

  it('loop.mjs report on an empty state dir prints no rows', () => {
    const out = JSON.parse(execFileSync('node', [loopScript, 'report'], { cwd: tmpRepo(), encoding: 'utf8', env: { ...process.env, MAESTRO_LOOP_STATE: dir() } }))
    expect(out).toEqual({ rows: [] })
  })

  it('loop.mjs label takes the id and value as arguments', () => {
    const d = dir()
    const id = enqueue(d, { ...run(), by: 'decide' })
    const cli = (...a: string[]) => JSON.parse(execFileSync('node', [loopScript, 'label', ...a], { cwd: tmpRepo(), encoding: 'utf8', env: { ...process.env, MAESTRO_LOOP_STATE: d } }))
    expect(cli(id, 'ok')).toEqual({ labelled: id, value: 'ok', counted: false, note: 'not run from a terminal: recorded, but report and queue count only labels a person typed' })
    expect(cli(id)).toMatchObject({ verdict: 'gated', reasons: ['error'] })
  })

  it('queue lists only unlabelled items, oldest first', () => {
    const d = dir()
    const a = enqueue(d, { ...run({ verdict: 'merge' }), by: 'decide' })
    const b = enqueue(d, { ...run({ head: 'bbbbbbb999' }), by: 'sample' })
    label(d, a, 'ok', { terminal: true })
    expect(queue(d)).toEqual([{ id: b, at: '2026-12-09T00:00:00Z', remote: 'github.com/acme/w', head: 'bbbbbbb999', class: 'docs', verdict: 'gated', by: 'sample' }])
  })

  it('report marks a class eligible at 20 labelled items with no defect', () => {
    const d = dir()
    const ids = Array.from({ length: 20 }, (_, n) => enqueue(d, { ...run({ head: `h${n}000000` }), by: 'sample' }))
    ids.slice(0, 19).forEach((id) => label(d, id, 'ok', { terminal: true }))
    expect(report(d)[0]).toMatchObject({ labelled: 19, eligible: false })
    label(d, ids[19], 'ok', { terminal: true })
    expect(report(d)[0]).toMatchObject({ labelled: 20, defects: 0, eligible: true })
    label(d, ids[0], 'defect:missed-check', { terminal: true })
    expect(report(d)[0]).toMatchObject({ labelled: 20, defects: 1, eligible: false })
  })

  it('loop.mjs queue prints the unlabelled items', () => {
    const state = mkdtempSync(join(tmpdir(), 'loop-state-'))
    const out = JSON.parse(execFileSync('node', [loopScript, 'queue'], { cwd: tmpRepo(), encoding: 'utf8', env: { ...process.env, MAESTRO_LOOP_STATE: state } }))
    expect(out).toEqual({ items: [] })
  })

  it('a label not typed in a terminal is recorded but never counted', () => {
    const d = dir()
    const id = enqueue(d, { ...run(), by: 'decide' })
    label(d, id, 'ok', { terminal: false })
    expect(queue(d).map((q) => q.id)).toEqual([id])
    expect(report(d)).toEqual([])
    label(d, id, 'defect:missed-check', { terminal: true })
    label(d, id, 'ok', { terminal: false })
    expect(report(d)[0]).toMatchObject({ labelled: 1, defects: 1 })
  })
})
