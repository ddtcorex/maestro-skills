#!/usr/bin/env node
// maestro-lean codebase map: what already exists, so "reuse first" costs no search.
//
// Lists the top-level functions, classes and exports of the project's tracked source files, one
// line per folder, inside a character budget. No model, no dependencies: `git ls-files` plus a
// regex per language. Tests, generated and vendored files are skipped; shared code (utils, lib,
// services, components, hooks) is listed first when the budget is tight.
//
// shortcut: regex, not a parser. Misses nested or dynamic definitions; a tree-sitter index is the
// upgrade if the map ever needs to be exact.

import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const MAX_FILES = 4000
const HEADER = '## Codebase map (what already exists; reuse it, read a file only when you need its details):'
const SRC = /\.(py|js|jsx|mjs|cjs|ts|tsx|go|rs|rb|java|kt|php|swift|cs)$/
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|vendor|venv|\.venv|__pycache__|coverage|\.next|target|migrations|versions|fixtures|tests?|__tests__|spec)(\/|$)/
const SKIP_FILE = /(^|\/)(test_[^/]*|[^/]*(_test|\.test|\.spec|\.gen|\.min|\.d)\.[a-z]+)$/
const NAME = /^(?:type\s+)?(?:[\w$]+\s+as\s+)?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)$/
const SAFE_PATH = /^[\w.@+$()[\]/-]+$/
const SHARED = /(util|helper|lib|common|shared|service|component|hook|core|model|schema|api)/i

const PATTERNS = {
  py: [/^(?:async\s+)?def\s+([A-Za-z]\w*)/gm, /^class\s+([A-Za-z]\w*)/gm],
  js: [/^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm,
    /^export\s*\{([^}]*)\}/gm],
  go: [/^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)/gm, /^type\s+([A-Z]\w*)/gm],
  rs: [/^pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type)\s+(\w+)/gm],
  rb: [/^\s*(?:def|class|module)\s+([A-Za-z][\w.]*)/gm],
  jvm: [/^\s*(?:public\s+)?(?:static\s+)?(?:final\s+)?(?:class|interface|enum|record)\s+(\w+)/gm],
}
const LANG = {
  py: 'py', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', go: 'go', rs: 'rs',
  rb: 'rb', java: 'jvm', kt: 'jvm', swift: 'jvm', cs: 'jvm', php: 'jvm',
}

function listFiles(root) {
  try {
    // 64 MiB: a repo with many tracked files overflows Node's 1 MiB default, and an overflow
    // must not pass for "not a git repo". The list is capped below anyway.
    return execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, maxBuffer: 64 * 1024 * 1024 })
      .split('\n').filter(Boolean).slice(0, MAX_FILES * 5)
  } catch {
    // Not a git work tree, or a directory git cannot read: nothing to map.
    return []
  }
}

function namesIn(file, text) {
  const lang = LANG[extname(file).slice(1)]
  const names = []
  for (const re of PATTERNS[lang] || []) {
    for (const m of text.matchAll(re)) {
      for (const n of m[1].split(',').map((s) => (s.trim().match(NAME) || [])[1]).filter(Boolean)) {
        if (!n.startsWith('_') && !names.includes(n)) names.push(n)
      }
    }
  }
  return names
}

export function buildMap(cwd = process.cwd(), budget = 2000) {
  const files = listFiles(cwd)
    .filter((f) => SAFE_PATH.test(f) && SRC.test(f) && !SKIP_DIR.test(f) && !SKIP_FILE.test(f))
    .slice(0, MAX_FILES)
    .sort((a, b) => (SHARED.test(b) - SHARED.test(a)) || a.localeCompare(b))
  // One line per directory: names are enough to know something exists; grep finds the file.
  const dirs = new Map()
  for (const f of files) {
    let text
    try {
      if (!lstatSync(join(cwd, f)).isFile()) continue
      text = readFileSync(join(cwd, f), 'utf8').slice(0, 65536)
    } catch {
      continue
    }
    const names = namesIn(f, text)
    if (!names.length) continue
    const dir = dirname(f)
    dirs.set(dir, [...(dirs.get(dir) || []), names])
  }
  let used = HEADER.length
  const lines = []
  let skipped = 0
  for (const [dir, perFile] of dirs) {
    // The first exports say what a file is; in a folder of many files (a UI kit) one name each.
    const names = [...new Set(perFile.flatMap((n) => n.slice(0, perFile.length > 8 ? 1 : 3)))]
    const line = `${dir}/: ${names.slice(0, 30).join(', ')}${names.length > 30 ? ', ...' : ''}`
    if (used + 1 + line.length > budget) {
      skipped++
      continue
    }
    lines.push(line)
    used += 1 + line.length
  }
  if (!lines.length) return ''
  const note = skipped ? `\n(${skipped} more folders not listed)` : ''
  return `${HEADER}\n${lines.join('\n')}${used + note.length <= budget ? note : ''}`
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.stdout.write(`${buildMap(process.argv[2] || process.cwd())}\n`)
}
