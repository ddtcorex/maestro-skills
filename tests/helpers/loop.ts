import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { repoRoot } from './skills'

export const loopScripts = join(repoRoot, 'plugins', 'maestro-process', 'skills', 'maestro-verify-loop', 'scripts')
export const loopScript = join(loopScripts, 'loop.mjs')

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

/** A throwaway git repo with one commit on master; returns its path. */
export function tmpRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'loop-repo-'))
  git(dir, 'init', '-q', '-b', 'master')
  git(dir, 'config', 'user.email', 'loop@example.com')
  git(dir, 'config', 'user.name', 'Loop Test')
  writeFileSync(join(dir, 'README.md'), 'base\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'base')
  return dir
}

/** Write `.maestro/loop.json` and stage it: staged counts as tracked. */
export function writeLoopConfig(repo: string, config: object): void {
  mkdirSync(join(repo, '.maestro'), { recursive: true })
  writeFileSync(join(repo, '.maestro', 'loop.json'), JSON.stringify(config))
  git(repo, 'add', '.maestro/loop.json')
}

export { git }
