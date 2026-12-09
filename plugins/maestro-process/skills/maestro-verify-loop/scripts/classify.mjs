// Change class and protected path hits, from paths and line counts alone.
// Existing tests are the evaluator: changing one is a protected hit.
import { execFileSync } from 'node:child_process'

export const CLASSES = ['docs', 'test', 'deps', 'config', 'src', 'large', 'protected']

// What grades a change (CI, test runners, linters, type checks, manifests with scripts)
// and what instructs an agent. A change to any of them can weaken the evaluator.
export const DEFAULT_PROTECTED = [
  '.github/**', '.gitlab-ci.yml', '.gitlab/**', '.circleci/**', 'Jenkinsfile', 'bitbucket-pipelines.yml', 'maestro-loop.json',
  '**/AGENTS.md', '**/CLAUDE.md', '**/GEMINI.md', '**/SKILL.md', '.claude/**', '.codex/**', '.cursor/**', '.agents/**', '.opencode/**', '.gemini/**',
  '**/package.json', '**/composer.json', '**/Cargo.toml', '**/pyproject.toml', '**/go.mod', 'Makefile',
  '**/vitest.config.*', '**/vitest.workspace.*', '**/jest.config.*', '**/playwright.config.*', '**/vite.config.*',
  '**/tsconfig*.json', '**/eslint.config.*', '**/.eslintrc*', '**/phpunit.xml*', '**/phpstan.neon*', '**/phpcs.xml*',
  '**/pytest.ini', '**/conftest.py', '**/tox.ini', '**/setup.cfg',
  'stryker.conf.*', 'infection.json*', '.cargo/mutants.toml',
]

const TEST = [/(^|\/)(tests?|__tests__|spec)\//, /\.(test|spec)\.[cm]?[jt]sx?$/, /Test\.php$/, /_test\.go$/, /(^|\/)test_[^/]*\.py$/, /_test\.py$/]
const DEPS = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|composer\.lock|Cargo\.lock|go\.sum|poetry\.lock|requirements[^/]*\.txt|Gemfile(\.lock)?)$/
// Prose by extension only: a script under docs/ or a served robots.txt is behaviour.
const DOCS = /\.(md|mdx|rst|adoc)$/i
const CONFIG = /(^|\/)\.[^/]+$|\.(json|ya?ml|toml|ini|cfg)$|\.config\.[cm]?[jt]s$/
// A hidden file is still code when it has a code extension; config would exempt it from mutation.
const HIDDEN_CODE = /(^|\/)\.[^/]+\.([cm]?[jt]sx?|php|phtml|py|rb|go|rs|sh|bash|java|kt|kts|scala|cs|swift|c|cc|cpp|h|hpp|pl|lua|ex|exs|vue|svelte)$/i

const isTest = (p) => TEST.some((re) => re.test(p))

/** Glob with `**` (any depth, including none), `*` (within one segment) and literals. */
export function matchGlob(pattern, path) {
  let re = ''
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]
    if (ch === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') { re += '(?:.*/)?'; i += 2 } else { re += '.*'; i++ }
    } else if (ch === '*') re += '[^/]*'
    else re += ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`).test(path)
}

export function fileClass(file, baseHas, globs) {
  const touched = [file.path, file.oldPath].filter(Boolean)
  const hit = touched.find((p) => globs.some((g) => matchGlob(g, p)))
  if (hit) return { cls: 'protected', hit }
  const old = file.oldPath ?? file.path
  if (file.status !== 'A' && isTest(old) && baseHas(old)) return { cls: 'protected', hit: old }
  if (isTest(file.path)) return { cls: 'test' }
  if (DEPS.test(file.path)) return { cls: 'deps' }
  if (DOCS.test(file.path)) return { cls: 'docs' }
  if (CONFIG.test(file.path) && !HIDDEN_CODE.test(file.path)) return { cls: 'config' }
  return { cls: 'src' }
}

export function classify({ files, baseHas, protectedPaths = [], maxLines }) {
  const globs = [...DEFAULT_PROTECTED, ...protectedPaths]
  const protectedHits = []
  let rank = 0
  let lines = 0
  for (const file of files) {
    lines += file.added + file.deleted
    const { cls, hit } = fileClass(file, baseHas, globs)
    if (hit) protectedHits.push(hit)
    rank = Math.max(rank, CLASSES.indexOf(cls))
  }
  if (lines > maxLines) rank = Math.max(rank, CLASSES.indexOf('large'))
  return { class: CLASSES[rank], protectedHits, lines }
}

export const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** Files changed on HEAD since the merge base with `base`. Read only. */
export function diffFiles(cwd, base) {
  const range = `${base}...HEAD`
  const names = git(cwd, ['diff', '--name-status', '-M', '-z', range]).split('\0')
  const stats = git(cwd, ['diff', '--numstat', '-M', '-z', range]).split('\0')
  const files = []
  for (let i = 0; i < names.length - 1;) {
    const code = names[i][0]
    if (code === 'R' || code === 'C') { files.push({ path: names[i + 2], oldPath: names[i + 1], status: 'R' }); i += 3 }
    else { files.push({ path: names[i + 1], status: code === 'A' || code === 'D' ? code : 'M' }); i += 2 }
  }
  const counts = new Map()
  for (let i = 0; i < stats.length - 1;) {
    const [added, deleted, path] = stats[i].split('\t')
    // shortcut: binary files report "-" and count as 0 lines; upgrade if binary churn must hit F4.
    const n = (v) => (v === '-' ? 0 : Number(v))
    if (path === '') { counts.set(stats[i + 2], [n(added), n(deleted)]); i += 3 }
    else { counts.set(path, [n(added), n(deleted)]); i += 1 }
  }
  return files.map((f) => {
    const [added, deleted] = counts.get(f.path) ?? [0, 0]
    return { ...f, added, deleted }
  })
}

/** Whether a path exists at `base`. Read only. */
export function baseHasFor(cwd, base) {
  const paths = new Set(git(cwd, ['ls-tree', '-r', '--name-only', base]).split('\n').filter(Boolean))
  return (p) => paths.has(p)
}
