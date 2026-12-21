import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'

export interface AllowEntry {
  file: string
  pat: string
}

export interface BlacklistHit {
  repo: string
  file: string
  pattern: string
  line: number
  snippet: string
}

export interface Excludes {
  dirs?: string[]
  files?: string[]
}

export interface ScanBlacklistOptions {
  roots: string[]
  patterns: string[]
  allowlist?: AllowEntry[] | Record<string, string[]>
  excludes?: string[] | Excludes
  stagedOnly?: boolean
  /** Where the invoking git repo lives when stagedOnly is true (defaults to cwd). */
  stagedCwd?: string
  secretPatterns?: Array<RegExp | string>
  cwd?: string
}

export interface ScanBlacklistResult {
  hits: BlacklistHit[]
  scanned: number
}

const DEFAULT_EXCLUDE_DIRS = ['.git', 'node_modules', 'lib', 'dist', '.next', 'vendor', 'artifacts', 'tmp', '.tmp']
const DEFAULT_EXCLUDE_FILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']
const BINARY_RE = /\.(png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot|pdf|zip|tar|gz|bz2|7z|mp4|mp3|avif)$/i
const TEXT_EXT_RE = /\.(md|txt|json|ts|js|mjs|yml|yaml|go|php|sh|html)$/
const DEFAULT_SECRET_PATTERNS: RegExp[] = [
  /ghp_[A-Za-z0-9]{30,}/g,
  /sk-[A-Za-z0-9]{20,}/g,
  /npm_[A-Za-z0-9]{20,}/g,
  /xox[bpras]-[A-Za-z0-9-]{10,}/g,
]

function normalizeExcludes(excludes: ScanBlacklistOptions['excludes']): { dirs: Set<string>; files: Set<string> } {
  const dirs = new Set(DEFAULT_EXCLUDE_DIRS)
  const files = new Set(DEFAULT_EXCLUDE_FILES)
  if (Array.isArray(excludes)) {
    for (const d of excludes) dirs.add(d)
  } else if (excludes) {
    for (const d of excludes.dirs ?? []) dirs.add(d)
    for (const f of excludes.files ?? []) files.add(f)
  }
  return { dirs, files }
}

function normalizeAllowlist(allowlist: ScanBlacklistOptions['allowlist']): AllowEntry[] {
  if (!allowlist) return []
  if (Array.isArray(allowlist)) return allowlist.filter((e) => e && typeof e.file === 'string' && typeof e.pat === 'string')
  const entries: AllowEntry[] = []
  for (const [file, pats] of Object.entries(allowlist)) {
    if (Array.isArray(pats)) for (const pat of pats) if (typeof pat === 'string') entries.push({ file, pat })
  }
  return entries
}

function normalizeSecretPatterns(input: ScanBlacklistOptions['secretPatterns']): RegExp[] {
  if (input === undefined) return DEFAULT_SECRET_PATTERNS.map((re) => new RegExp(re.source, re.flags))
  return input.map((entry) => {
    if (entry instanceof RegExp) return new RegExp(entry.source, entry.flags.includes('g') ? entry.flags : entry.flags + 'g')
    return new RegExp(entry, 'g')
  })
}

function displayFile(base: string, rootAbs: string, abs: string): string {
  const relBase = relative(base, abs)
  if (relBase && !relBase.startsWith('..') && !isAbsolute(relBase)) return relBase
  return join(basename(rootAbs), relative(rootAbs, abs))
}

function isAllowed(entries: AllowEntry[], file: string, pat: string): boolean {
  return entries.some((a) => file.includes(a.file) && pat.includes(a.pat))
}

function scanOneFile(
  abs: string,
  file: string,
  repo: string,
  patterns: string[],
  allowlist: AllowEntry[],
  secretPatterns: RegExp[],
): BlacklistHit | null {
  let content: string
  try {
    content = readFileSync(abs, 'utf-8')
  } catch {
    return null
  }
  for (const pat of patterns) {
    if (pat.length < 3) continue
    if (isAllowed(allowlist, file, pat)) continue
    const isPath = pat.startsWith('/') || pat.includes('.test') || pat.includes('_TOKEN') || pat.startsWith('~') || pat.includes('/')
    let idx = -1
    let matched: string | null = null
    if (isPath) {
      idx = content.indexOf(pat)
      matched = pat
    } else if (pat.includes('@') || pat.includes('.')) {
      idx = content.toLowerCase().indexOf(pat.toLowerCase())
      matched = pat
    } else {
      const re = new RegExp(`\\b${pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
      const m = content.match(re)
      if (m && m.index !== undefined) {
        idx = m.index
        matched = m[0]
      }
    }
    if (idx !== -1) {
      const line = content.slice(0, idx).split('\n').length
      const snippet = content.slice(Math.max(0, idx - 30), idx + (matched?.length || pat.length) + 30).replace(/\n/g, ' ').slice(0, 100)
      return { repo, file, pattern: pat, line, snippet }
    }
  }
  for (const re of secretPatterns) {
    re.lastIndex = 0
    if (!re.test(content)) continue
    if (file.includes('secret-redactor') || file.includes('guard.test') || file.includes('secret-redactor.test')) continue
    if (content.includes('e2efixture') || content.includes('sentinel-secret') || content.includes('sentinel')) continue
    re.lastIndex = 0
    const m = re.exec(content)
    const pat = m ? `secret:${m[0].slice(0, 20)}…` : 'secret'
    const idx = m?.index ?? 0
    const line = content.slice(0, idx).split('\n').length
    const snippet = content.slice(Math.max(0, idx - 30), idx + 30).replace(/\n/g, ' ').slice(0, 100)
    return { repo, file, pattern: pat, line, snippet }
  }
  return null
}

function excludedPath(rel: string, excludes: { dirs: Set<string>; files: Set<string> }): boolean {
  if (rel.includes('.maestro/build/')) return true
  const segments = rel.split(/[\\/]/)
  if (segments.some((s) => excludes.dirs.has(s))) return true
  return excludes.files.has(basename(rel))
}

function walkRoot(rootAbs: string, excludes: { dirs: Set<string>; files: Set<string> }): string[] {
  try {
    const out = execFileSync('git', ['-C', rootAbs, 'ls-files', '-z'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    })
    const files = out.split('\0').filter(Boolean).map((f) => join(rootAbs, f))
    return files.filter((f) => {
      const rel = relative(rootAbs, f)
      if (excludedPath(rel, excludes)) return false
      return !BINARY_RE.test(basename(f))
    })
  } catch {
    const out: string[] = []
    const stack = [rootAbs]
    while (stack.length) {
      const cur = stack.pop()!
      let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>
      try {
        entries = readdirSync(cur, { withFileTypes: true }) as unknown as typeof entries
      } catch {
        continue
      }
      for (const e of entries) {
        if (excludes.dirs.has(e.name) || excludes.files.has(e.name)) continue
        const full = join(cur, e.name)
        if (e.isDirectory()) stack.push(full)
        else if (e.isFile()) {
          if (BINARY_RE.test(e.name)) continue
          if (TEXT_EXT_RE.test(e.name) || e.name === 'AGENTS.md' || e.name === 'CLAUDE.md') out.push(full)
        }
      }
    }
    return out
  }
}

function scanRoots(
  base: string,
  opts: ScanBlacklistOptions,
  patterns: string[],
  allowlist: AllowEntry[],
  excludes: { dirs: Set<string>; files: Set<string> },
  secretPatterns: RegExp[],
): ScanBlacklistResult {
  const hits: BlacklistHit[] = []
  let scanned = 0
  for (const root of opts.roots) {
    if (typeof root !== 'string' || root === '') continue
    const rootAbs = resolve(base, root)
    let exists = false
    try {
      exists = statSync(rootAbs).isDirectory()
    } catch {
      exists = false
    }
    if (!exists) continue
    const repo = basename(rootAbs)
    for (const abs of walkRoot(rootAbs, excludes)) {
      const rel = relative(rootAbs, abs)
      if (excludedPath(rel, excludes)) continue
      const file = displayFile(base, rootAbs, abs)
      scanned++
      const hit = scanOneFile(abs, file, repo, patterns, allowlist, secretPatterns)
      if (hit) hits.push(hit)
    }
  }
  return { hits, scanned }
}

function scanStaged(
  base: string,
  repoCwd: string,
  patterns: string[],
  allowlist: AllowEntry[],
  excludes: { dirs: Set<string>; files: Set<string> },
  secretPatterns: RegExp[],
): ScanBlacklistResult {
  const hits: BlacklistHit[] = []
  let scanned = 0
  let top: string
  try {
    top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: repoCwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return { hits, scanned }
  }
  if (!top) return { hits, scanned }
  let out: string
  try {
    out = execFileSync('git', ['-C', top, 'diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return { hits, scanned }
  }
  const repo = basename(top)
  for (const f of out.split('\0').filter(Boolean)) {
    const abs = join(top, f)
    let st
    try {
      st = statSync(abs)
    } catch {
      continue
    }
    if (!st.isFile()) continue
    if (BINARY_RE.test(basename(abs))) continue
    if (excludedPath(f, excludes)) continue
    const file = displayFile(base, top, abs)
    scanned++
    const hit = scanOneFile(abs, file, repo, patterns, allowlist, secretPatterns)
    if (hit) hits.push(hit)
  }
  return { hits, scanned }
}

/** Scan the configured public roots (or staged files) for private words and secret-like tokens. */
export function scanBlacklist(opts: ScanBlacklistOptions): ScanBlacklistResult {
  const base = opts.cwd ?? process.cwd()
  const excludes = normalizeExcludes(opts.excludes)
  const allowlist = normalizeAllowlist(opts.allowlist)
  const patterns = opts.patterns ?? []
  const secretPatterns = normalizeSecretPatterns(opts.secretPatterns)
  if (opts.stagedOnly) return scanStaged(base, resolve(base, opts.stagedCwd ?? base), patterns, allowlist, excludes, secretPatterns)
  return scanRoots(base, opts, patterns, allowlist, excludes, secretPatterns)
}

/** Clean and parse the first-column backtick groups of a blacklist markdown table. */
export function parsePatternsMarkdown(content: string): string[] {
  const patterns: string[] = []
  const skip = new Set(['ghp_', 'ghp_*', 'sk-', 'sk-*'])
  const rowRe = /^\|([^|\n]*)\|/gm
  let m: RegExpExecArray | null
  while ((m = rowRe.exec(content)) !== null) {
    for (const g of m[1].matchAll(/`([^`]+)`/g)) {
      const raw = g[1].trim()
      const clean = raw.split(/\s/)[0].split('(')[0].trim()
      if (!clean || clean.length < 2 || clean.startsWith('<')) continue
      if (clean === 'pub/media') continue
      if (skip.has(clean) || clean.includes('*')) continue
      if (/^[A-Z][A-Z0-9_]*$/.test(clean)) continue
      patterns.push(clean)
    }
  }
  return [...new Set(patterns)]
}

const SUGGEST_ALLOWED = new Set([
  'example-project', 'my-project', 'acme-shop', 'example', 'workspace', 'maestro', 'govard', 'magento2',
  'deepseek', 'harness', 'dsh-maestro', 'maestro-skills', 'config-lib', 'feat', 'fix', 'docs', 'chore',
  'refactor', 'test', 'build', 'ci', 'revert', 'perf', 'bump', 'release', 'merge', 'add', 'update',
  'remove', 'support', 'allow', 'enable', 'the', 'and', 'for', 'with', 'from', 'this', 'that', 'git',
  'npm', 'pnpm', 'node', 'guard', 'blacklist', 'plugin', 'skill', 'skills', 'rule', 'rules', 'hook',
  'hooks', 'tests', 'using', 'use', 'into', 'when', 'only', 'not', 'adds', 'new', 'move', 'clean',
])

/** Candidate slugs from recent commit history of the configured roots. */
export function suggestFromHistory(roots: string[], cwd: string, existing: string[]): Array<[string, number]> {
  const known = new Set(existing)
  const suspects = new Map<string, number>()
  for (const root of roots) {
    if (typeof root !== 'string' || root === '') continue
    const abs = resolve(cwd, root)
    try {
      if (!statSync(join(abs, '.git')).isDirectory()) continue
    } catch {
      continue
    }
    try {
      const log = execFileSync('git', ['-C', abs, 'log', '--all', '--oneline', '--since=90 days ago', '--format=%s %b'], {
        encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
      })
      for (const line of log.split('\n').slice(0, 200)) {
        const words = line.toLowerCase().match(/\b[a-z][a-z0-9-]{2,19}\b/g) ?? []
        for (const w of words) {
          if (SUGGEST_ALLOWED.has(w) || known.has(w)) continue
          if (w.startsWith('dsh-') || w.startsWith('maestro-')) continue
          suspects.set(w, (suspects.get(w) ?? 0) + 1)
        }
      }
    } catch {
      // History is optional: an unreadable log yields no candidates.
    }
  }
  return [...suspects.entries()].sort((a, b) => b[1] - a[1])
}

export function cleanPatterns(patterns: unknown): string[] {
  if (!Array.isArray(patterns)) return []
  const out: string[] = []
  for (const p of patterns) {
    if (typeof p !== 'string') continue
    const clean = p.trim().split(/\s/)[0].split('(')[0].trim()
    if (!clean || clean.length < 2 || clean === 'pub/media') continue
    out.push(clean)
  }
  return [...new Set(out)]
}
