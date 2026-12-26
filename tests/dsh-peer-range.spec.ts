import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Guards the DSH 0.4.x peer and engine contract for the guard row served by
 * this package. DSH denies any profile row whose `@deepseek-ai/dsh*` peer
 * cannot be satisfied by the running runtime (`includePrerelease: true`), and
 * `engines.dsh` is a second gate the peer check never sees. The check is
 * structural and dependency-free: `semver` is not a dependency here.
 */
const here = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8')) as {
  peerDependencies?: Record<string, string>
  engines?: Record<string, string>
}

const DSH_PEER_RANGE = '>=0.4.0-0 <0.5.0-0'
const CORDIS_PEER_RANGE = '~4.3.0'
const FORBIDDEN_PEER_PREFIX = '@deepseek-ai/dsh'

interface Violation { name: string; range: string; reasons: string[] }

function dshPeers(): Array<[string, string]> {
  return Object.entries(manifest.peerDependencies ?? {}).filter(
    ([name]) => name === FORBIDDEN_PEER_PREFIX || name.startsWith(`${FORBIDDEN_PEER_PREFIX}-`),
  )
}

function reasonsFor(range: string): string[] {
  const reasons: string[] = []
  if (/^\d/.test(range.trim())) reasons.push('exact pin')
  if (!/<\s*0\.\d/.test(range)) reasons.push('missing ceiling')
  else if (!/0\.5\.0-0/.test(range)) reasons.push('ceiling lacks -0 suffix')
  if (/(?:>=|\^|~)?\s*0\.[0123]\.\d/.test(range)) reasons.push('floor below 0.4')
  return reasons
}

function violations(): Violation[] {
  const found: Violation[] = []
  for (const [name, range] of dshPeers()) {
    const reasons = reasonsFor(range)
    if (reasons.length > 0) found.push({ name, range, reasons })
  }
  return found
}

describe('dsh peer ranges', () => {
  it('declares the dsh-tools peer that serves the guard tools', () => {
    expect(manifest.peerDependencies?.['@deepseek-ai/dsh-tools']).toBe(DSH_PEER_RANGE)
  })

  it('uses the normalized 0.4.x range for every dsh peer', () => {
    for (const [name, range] of dshPeers()) expect(range, name).toBe(DSH_PEER_RANGE)
  })

  it('reports no structural violations', () => {
    const found = violations()
    expect(found.map(v => `${v.name}: ${v.reasons.join(', ')}`)).toEqual([])
  })

  it('declares the cordis peer at the build the host ships', () => {
    expect(manifest.peerDependencies?.['@deepseek-ai/cordis']).toBe(CORDIS_PEER_RANGE)
  })

  it('declares the DSH 0.4.x engines', () => {
    expect(manifest.engines?.dsh).toBe(DSH_PEER_RANGE)
    expect(manifest.engines?.node).toBeTruthy()
  })

  it('flags an exact pin', () => {
    expect(reasonsFor('0.3.0-rc.4')).toContain('exact pin')
  })

  it('flags a missing ceiling', () => {
    expect(reasonsFor('>=0.3.0-0')).toContain('missing ceiling')
  })

  it('flags a ceiling that lacks the -0 suffix', () => {
    expect(reasonsFor('>=0.4.0-0 <0.5.0')).toContain('ceiling lacks -0 suffix')
    expect(reasonsFor(DSH_PEER_RANGE)).toEqual([])
  })

  it('flags a floor below 0.4', () => {
    expect(reasonsFor('^0.1.0-rc.6 || >=0.3.0-0 <0.4.0-0')).toContain('floor below 0.4')
  })
})
