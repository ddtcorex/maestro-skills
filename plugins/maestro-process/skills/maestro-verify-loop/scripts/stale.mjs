// Runbook staleness: a runbook records the commit it was last proven at and
// the source globs it drives. Any source changed since then makes it stale.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { git, matchGlob } from './classify.mjs'

const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2')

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
  const { verifiedAt, sources } = parseRunbook(readFileSync(join(cwd, runbook), 'utf8'))
  const reasons = [...(verifiedAt ? [] : ['no verified-at']), ...(sources.length ? [] : ['no sources'])]
  if (reasons.length) return { stale: true, changed: [], reasons }
  try { git(cwd, ['cat-file', '-e', `${verifiedAt}^{commit}`]) } catch { return { stale: true, changed: [], reasons: ['unknown verified-at'] } }
  // Committed and uncommitted edits to tracked files, plus new untracked files.
  const paths = [
    ...git(cwd, ['diff', '--name-only', verifiedAt]).split('\n'),
    ...git(cwd, ['ls-files', '--others', '--exclude-standard']).split('\n'),
  ].filter(Boolean)
  const changed = [...new Set(paths)].filter((p) => sources.some((g) => matchGlob(g, p))).sort()
  return { stale: changed.length > 0, changed, reasons: changed.length ? ['sources changed'] : [] }
}
