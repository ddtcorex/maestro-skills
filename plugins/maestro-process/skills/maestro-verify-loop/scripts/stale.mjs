// Runbook staleness: a runbook records the commit it was last proven at and
// the source globs it drives. Any source changed since then makes it stale.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { git, matchGlob } from './classify.mjs'
import { assertTracked } from './resolve.mjs'

const unquote = (s) => s.replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2')

/** `verified-at` and `sources` from YAML frontmatter; only the two shapes runbooks use. */
export function parseRunbook(text) {
  const front = text.match(/^---\n([\s\S]*?)\n---/)
  const lines = front ? front[1].split('\n') : []
  let verifiedAt
  const sources = []
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([\w-]+):\s*(.*)$/)
    if (!kv) continue
    if (kv[1] === 'verified-at') verifiedAt = unquote(kv[2]) || undefined
    if (kv[1] !== 'sources') continue
    const inline = kv[2].match(/^\[(.*)\]$/)
    if (inline) { sources.push(...inline[1].split(',').map(unquote).filter(Boolean)); continue }
    for (let j = i + 1; j < lines.length && /^\s+-\s/.test(lines[j]); j++) sources.push(unquote(lines[j].replace(/^\s+-\s/, '')))
  }
  return { verifiedAt, sources }
}

export function staleness(cwd, runbook) {
  assertTracked(cwd, runbook)
  const { verifiedAt, sources } = parseRunbook(readFileSync(join(cwd, runbook), 'utf8'))
  const missingKeys = [...(verifiedAt ? [] : ['no verified-at']), ...(sources.length ? [] : ['no sources'])]
  if (missingKeys.length) return { stale: true, changed: [], reasons: missingKeys }
  // A ref such as HEAD would always be fresh, so only a full sha counts.
  if (!/^[0-9a-f]{40}$/.test(verifiedAt)) return { stale: true, changed: [], reasons: ['verified-at is not a full commit sha'] }
  try { git(cwd, ['cat-file', '-e', `${verifiedAt}^{commit}`]) } catch { return { stale: true, changed: [], reasons: ['unknown verified-at'] } }
  const list = (args) => git(cwd, args).split('\0').filter(Boolean)
  // Committed and uncommitted edits, both sides of a rename, plus new untracked files.
  const paths = [...new Set([...list(['diff', '--name-only', '-z', '--no-renames', verifiedAt]), ...list(['ls-files', '-z', '--others', '--exclude-standard'])])]
  const changed = paths.filter((p) => sources.some((g) => matchGlob(g, p))).sort()
  const known = [...list(['ls-files', '-z']), ...paths]
  const misses = sources.filter((g) => !known.some((p) => matchGlob(g, p))).map((g) => `source ${g} matches no file`)
  const reasons = [...misses, ...(changed.length ? ['sources changed'] : [])]
  return { stale: reasons.length > 0, changed, reasons }
}
