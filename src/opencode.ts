import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Plugin } from '@opencode/plugin'
import type { AbsolutePath } from '@opencode/schema/schema'
import type { Skill } from '@opencode/schema/skill'
import { AREAS } from './areas.js'
import { parseFrontmatter } from './frontmatter.js'
import { buildMap } from '../plugins/maestro-lean/map.mjs'
import {
  Journal,
  classify,
  decide,
  guardDisabled,
  journalDir,
  loadGuardConfig,
  redact,
  renderReason,
} from '../plugins/maestro-guard/dist/index.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_PLUGINS_DIR = resolve(__dirname, '../plugins')
const LEAN_MARKER = '<!-- maestro-lean -->'

interface SystemPart {
  type: 'text'
  text: string
}

interface SessionRequest {
  system: SystemPart[]
}

interface OpenCodeOptions {
  areas?: string | string[]
}

export interface OpenCodePermissionInput {
  sessionID?: string
  action: string
  resources?: ReadonlyArray<string>
  effect?: string
  message?: string
}

function branchOf(dir: string): string | undefined {
  if (!dir) return undefined
  try {
    return execFileSync('git', ['branch', '--show-current'], { cwd: dir, timeout: 800, encoding: 'utf-8' }).trim() || undefined
  } catch {
    return undefined
  }
}

/**
 * Evaluate one OpenCode permission request against the shared guard policy.
 *
 * Probe of @opencode/plugin 2.5.1: PermissionEvaluation carries sessionID,
 * action, resources, metadata and source, but no working directory; the
 * Context exposes `location.directory` (Session.Info.location.directory exists
 * behind an async client call). The adapter takes `ctx.location.directory`
 * and falls back to `process.cwd()`.
 */
export async function evaluatePermission(
  input: OpenCodePermissionInput,
  opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  const env = opts.env ?? process.env
  const cwd = opts.cwd ?? process.cwd()
  if (guardDisabled(env)) return
  const target = input !== null && typeof input === 'object' ? input : undefined
  const sessionID = target?.sessionID
  try {
    if (target === undefined) throw new Error('permission payload is not an object')
    if (typeof target.action !== 'string') throw new Error('permission payload carries no action')
    if (target.action !== 'shell') return
    if (target.effect === 'deny') return
    if (!Array.isArray(target.resources) || !target.resources.every((r) => typeof r === 'string')) {
      throw new Error('permission payload carries no string resources array')
    }
    const resolution = await loadGuardConfig({ cwd, env, surface: 'opencode' })
    const cfg = resolution.config
    const journal = new Journal({ dir: journalDir(env), journal: cfg.journal })
    let denyReason: string | undefined
    let askReason: string | undefined
    for (const resource of target.resources) {
      const verdict = classify({
        tool: 'bash',
        args: { command: resource },
        cwd,
        settings: {
          protectedBranches: cfg.protectedBranches,
          protectedPaths: cfg.protectedPaths,
          guardPaths: cfg.guardPaths,
          workingDirContainment: cfg.workingDirContainment,
        },
        branchOf,
      })
      const { tier } = decide(verdict, cfg.rules)
      if (tier === 'allow') continue
      if (tier === 'journal') {
        await journal.append({
          surface: 'opencode', session: sessionID, tool: 'shell', rule: verdict.ruleId, tier,
          target: verdict.target, repo: verdict.repo, branch: verdict.branch, cwd, outcome: 'passed',
        })
        continue
      }
      const reason = renderReason(verdict, redact)
      if (tier === 'deny') {
        await journal.append({
          surface: 'opencode', session: sessionID, tool: 'shell', rule: verdict.ruleId, tier,
          target: verdict.target, cwd, outcome: 'denied',
        })
        if (denyReason === undefined) denyReason = reason
        continue
      }
      await journal.append({
        surface: 'opencode', session: sessionID, tool: 'shell', rule: verdict.ruleId, tier,
        target: verdict.target, repo: verdict.repo, branch: verdict.branch, cwd,
      })
      if (askReason === undefined) askReason = reason
    }
    if (denyReason !== undefined) {
      target.effect = 'deny'
      target.message = denyReason
    } else if (askReason !== undefined && target.effect !== 'deny') {
      target.effect = 'ask'
      target.message = askReason
    }
  } catch (e) {
    const message = (e as Error)?.message ?? String(e)
    if (target !== undefined) {
      target.effect = 'deny'
      target.message = `contract-mismatch :: ${redact(message)}`
    }
    try {
      const journal = new Journal({ dir: journalDir(env) })
      await journal.append({
        surface: 'opencode', session: sessionID, tool: 'shell', rule: 'contract-mismatch', tier: 'deny',
        target: 'permission.evaluate', outcome: 'denied', note: message,
      })
    } catch {
      // The deny above is the contract; the journal is secondary.
    }
  }
}

export default Plugin.define({
  id: 'maestro-skills',
  async setup(ctx) {
    const options = ctx.options as OpenCodeOptions
    const requested = options.areas === undefined ? Object.keys(AREAS) : [options.areas].flat()
    const unknown = requested.filter(area => !Object.hasOwn(AREAS, area))
    const known = requested.filter(area => Object.hasOwn(AREAS, area))
    const maybeLogger = (ctx as unknown as { logger?: { warn?: (message: string) => void } }).logger
    const warn = typeof maybeLogger?.warn === 'function'
      ? maybeLogger.warn.bind(maybeLogger)
      : console.warn
    if (unknown.length) warn(`maestro-skills: unknown area ${unknown.join(', ')}; known: ${Object.keys(AREAS).join(', ')}`)

    const loaded: Skill.Info[] = []
    for (const area of known) {
      for (const skillId of AREAS[area]) {
        const path = resolve(join(DEFAULT_PLUGINS_DIR, area, 'skills', skillId, 'SKILL.md'))
        const raw = await readFile(path, 'utf8').catch(() => null)
        if (raw === null) continue
        const { metadata, body } = parseFrontmatter(raw)
        // The schema brands are compile-time only; the host never supplies @opencode/schema at runtime.
        loaded.push({
          id: skillId as Skill.ID,
          name: (metadata.name || skillId) as Skill.Name,
          description: metadata.description,
          path: path as AbsolutePath,
          content: body,
        })
      }
    }

    await ctx.skill.transform(editor => {
      for (const skill of loaded) editor.add(skill)
    })

    // The guard covers shell permission requests. Probed @opencode/plugin 2.5.1:
    // Context.location.directory is the working directory the host exposes.
    const locationDir = (ctx.location as { directory?: unknown } | undefined)?.directory
    const cwd = typeof locationDir === 'string' && locationDir ? locationDir : process.cwd()
    const permission = ctx.permission as { hook?: (name: 'evaluate', callback: (input: OpenCodePermissionInput) => Promise<void> | void) => Promise<unknown> } | undefined
    if (typeof permission?.hook === 'function') {
      await permission.hook('evaluate', input => evaluatePermission(input, { cwd }))
    }

    // The session context hook runs on every request, so the part is built once here and its
    // marker decides whether this request already carries it.
    const session = (ctx as unknown as { session?: { hook?: (name: 'context', callback: (input: SessionRequest) => void) => void } }).session
    if (known.includes('maestro-lean') && typeof session?.hook === 'function') {
      const rules = await readFile(resolve(join(DEFAULT_PLUGINS_DIR, 'maestro-lean', 'rules.md')), 'utf8').catch(() => '')
      if (rules) {
        const map = buildMap(process.cwd())
        const text = `${LEAN_MARKER}\n${rules}${map ? `\n\n${map}` : ''}`
        session.hook('context', input => {
          if (input.system.some(part => part.type === 'text' && part.text.startsWith(LEAN_MARKER))) return
          input.system.push({ type: 'text', text })
        })
      }
    }
  },
})
