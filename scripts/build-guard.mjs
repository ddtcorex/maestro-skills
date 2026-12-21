#!/usr/bin/env node
// Compile plugins/maestro-guard/src with tsc and write ESM .mjs plus .d.mts
// into plugins/maestro-guard/dist. The Claude plugin cache copies only the
// plugin directory, so the committed output must load without the root
// package.json ("type": "module") and lives outside the gitignored lib/.
// With --check, compile fresh into a temp dir and fail when dist differs.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pluginDir = join(repoRoot, 'plugins', 'maestro-guard')
const srcDir = join(pluginDir, 'src')
const distDir = join(pluginDir, 'dist')
const tsconfig = join(pluginDir, 'tsconfig.json')
const tsc = join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc')
const check = process.argv.includes('--check')

// Relative specifiers carry .js in the TypeScript source; the emitted module is
// .mjs, so both .mjs and .d.mts must point at the new extension.
function rewriteSpecifiers(text) {
  return text
    .replace(/(\bfrom\s*['"])(\.{1,2}\/[^'"]+)\.js(['"])/g, '$1$2.mjs$3')
    .replace(/(\bimport\s*\(\s*['"])(\.{1,2}\/[^'"]+)\.js(['"]\s*\))/g, '$1$2.mjs$3')
    .replace(/(\bimport\s*['"])(\.{1,2}\/[^'"]+)\.js(['"])/g, '$1$2.mjs$3')
}

function collect(dir, out = new Map()) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, name.name)
    if (name.isDirectory()) collect(full, out)
    else out.set(relative(dir, full), full)
  }
  return out
}

const temp = mkdtempSync(join(tmpdir(), 'guard-build-'))
try {
  execFileSync(process.execPath, [tsc, '-p', tsconfig, '--outDir', temp], { stdio: 'inherit' })
  const emitted = new Map()
  for (const [rel, full] of collect(temp)) {
    if (rel.endsWith('.d.ts')) {
      const target = rel.slice(0, -5) + '.d.mts'
      emitted.set(target, rewriteSpecifiers(readFileSync(full, 'utf8')))
    } else if (rel.endsWith('.js')) {
      emitted.set(rel.slice(0, -3) + '.mjs', rewriteSpecifiers(readFileSync(full, 'utf8')))
    }
  }
  if (check) {
    const committed = existsSync(distDir) ? collect(distDir) : new Map()
    const problems = []
    for (const [rel, content] of emitted) {
      if (!committed.has(rel)) problems.push(`missing dist/${rel}`)
      else if (readFileSync(committed.get(rel), 'utf8') !== content) problems.push(`stale dist/${rel}`)
    }
    for (const rel of committed.keys()) {
      if (!emitted.has(rel)) problems.push(`unexpected dist/${rel}`)
    }
    if (problems.length) {
      console.error(problems.join('\n'))
      console.error('Run `node scripts/build-guard.mjs` and commit plugins/maestro-guard/dist.')
      process.exit(1)
    }
    console.log(`guard dist up to date (${emitted.size} files)`)
  } else {
    rmSync(distDir, { recursive: true, force: true })
    mkdirSync(distDir, { recursive: true })
    for (const [rel, content] of emitted) writeFileSync(join(distDir, rel), content)
    console.log(`wrote ${emitted.size} files to ${relative(repoRoot, distDir)}`)
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
