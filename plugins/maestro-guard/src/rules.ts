import { basename, join, normalize, resolve } from 'node:path'
import type { Tier } from './tiers.js'
import {
  parseCommand,
  unwrapSegments,
  commandsAfterSyntax,
  commandDirs,
  substitutedCommands,
  withHidden,
  extractCommandText,
  extractPathField,
  getCommandWorkingDir,
  stripQuoted,
  EXEC_WRAPPERS,
  FIND_ACTION_FLAGS,
  MAX_WRAP_DEPTH,
  MENTION_VERBS,
  OPAQUE_VERBS,
  SHELL_COMMAND_FLAG,
  SHELL_VERBS,
  type Segment,
} from './parse.js'
import { expandHome, isBlockedPath, isOutsideCwd, isRuntimeSpillPath, isWithinTempDir, matchesConfiguredPath, matchesConfiguredPathTarget } from './paths.js'

/**
 * The closed set of rule ids the classifier can emit (the empty id is the
 * allow verdict, deliberately not listed — there is no allow "rule").
 * Rule ids are the stable contract: config overrides, journal entries and
 * approval reasons all key on them, so they are never renamed casually.
 */
export const RULE_IDS = [
  'push-protected',
  'push-force',
  'push-unverified',
  'merge',
  'release',
  'publish',
  'unprotect-branch',
  'read-secret',
  'write-outside',
  'run-remote',
  'deploy',
  'destroy-data',
] as const

/** Rule ids renamed in 7.0.0, old name to new name, for config problem messages. */
export const RENAMED_RULES: Record<string, string> = {
  'git.push.protected': 'push-protected',
  'git.merge.protected': 'merge',
  'git.tag.release': 'release',
  'git.push.force': 'push-force',
  'gh.release.create': 'release',
  'gh.protection.delete': 'unprotect-branch',
  'pkg.publish': 'publish',
  'secret.access': 'read-secret',
  'fs.write.outside': 'write-outside',
  'net.exec.remote': 'run-remote',
  'guard.tamper': 'locked',
}

/** Default tier per rule id, before any config override (see `decide`). */
export const DEFAULT_TIERS: Record<string, Tier> = {
  'push-protected': 'ask',
  'push-force': 'ask',
  'push-unverified': 'deny',
  'merge': 'log',
  'release': 'ask',
  'publish': 'ask',
  'unprotect-branch': 'ask',
  'read-secret': 'ask',
  'write-outside': 'ask',
  'run-remote': 'ask',
  'deploy': 'ask',
  'destroy-data': 'ask',
}

export interface RuleSettings {
  branches: string[]
  secrets: string[]
  locked: string[]
  /** Repository roots the configured paths may be spelled relative to. */
  roots?: string[]
}

export interface Verdict {
  ruleId: string
  tier: Tier
  target: string
  repo?: string
  branch?: string
  detail?: Record<string, string>
  /** Extra one-line explanation rendered after the target. */
  message?: string
}

export interface ClassifyContext {
  tool: string
  args: unknown
  cwd?: string
  /** Working directory of each parsed segment (`segmentDirs`); read from the command text when absent. */
  dirs?: Array<string | undefined>
  settings: RuleSettings
  branchOf?: (dir: string) => string | undefined
}

const FILE_TOOLS = new Set([
  'read',
  'write',
  'edit',
  'fs_read',
  'fs_write',
  'read_file',
  'write_file',
])
const WRITE_FILE_TOOLS = new Set(['write', 'edit', 'fs_write', 'write_file'])
/** Verbs that actually touch file contents — a protected path next to one is an access. */
const ACCESS_VERBS = /\b(cat|bat|head|tail|less|more|cp|scp|rsync|curl|wget|source|tee|dd|install|xxd|base64|openssl|gpg|tar|zip)\b/

/**
 * Verbs that WRITE the file they name. A guard path next to one of these is an
 * EDIT, which is what the spec's deny tier covers (§5.4/§5.6: "a segment that
 * edits the guard's own settings/config or truncates/removes the journal").
 * Reads (`cat`, `tail`, `head`, `grep`, `less`) are deliberately absent: the
 * guard's own deny text tells the agent to "see the guard journal", so a read
 * has to fall through to the ordinary rules.
 */
const MUTATION_VERBS = new Set([
  'rm',
  'mv',
  'cp',
  'ln',
  'truncate',
  'shred',
  'dd',
  'tee',
  'install',
  'chmod',
  'chown',
  // Writers with no read form: a transfer that overwrites its target, an in-place
  // patcher, a source-soaking filter, a remover.
  'patch',
  'sponge',
  'unlink',
  'rmdir',
  // GNU `ed` has no read-only mode — any invocation that names a file opens it
  // for editing — so it belongs with the unconditional writers, not the shapes.
  'ed',
])
/**
 * Verbs that write ONLY in their write shape, and whose other forms read the very
 * path they name. A bare membership in {@link MUTATION_VERBS} made every read form
 * of these an unappealable deny (`rsync --list-only <journal> /tmp/`,
 * `vi -R <journal>`), which contradicts the denial tier's own contract that a read
 * falls through; {@link writesByShape} decides each one from its flags and operands.
 * `curl` and `wget` are read by {@link downloadTargets}.
 */
const SHAPE_WRITERS = new Set(['rsync', 'scp', 'vi', 'vim', 'nano'])
/** The read-only forms of the shape writers, per verb (`-v` means Ex mode in vim). */
const READ_ONLY_FLAGS: Record<string, ReadonlySet<string>> = {
  vi: new Set(['-R', '-M', '--readonly']),
  vim: new Set(['-R', '-M', '--readonly']),
  nano: new Set(['-v', '--view']),
}
/** Editors that write only when their in-place switch is present. */
const IN_PLACE_EDITORS = new Set(['sed', 'perl'])
/** `-i`, `-ni`, `-i.bak`, `--in-place` — the in-place switch of those editors. */
const IN_PLACE_FLAG = /^--in-place(?:=.*)?$|^-[A-Za-z]*i/
/**
 * A redirection that WRITES its target (`>`, `>>`, `2>`, `&>`, and the `>|`
 * clobber override). Not `>&2`, not `<`. `>|` used to be split into `>` + `|`
 * by the tokenizer, which moved its target into a segment of its own.
 */
const WRITE_REDIRECT = /^(?:[0-9]+)?(?:&>>?|>>?|>\|)$/

/**
 * `write-outside` covers the whole write family — the DSH-native `write` and
 * `edit` tools as well as the legacy Maestro writers. Scoping the rule to the
 * legacy names alone is what made the original cwd containment inert: the tools
 * actually in use (`read`/`write`/`edit`) were never matched. The OS temp dir is
 * exempt (`isWithinTempDir`) so scratch work stays frictionless; the runtime
 * spill dir is a subdirectory of it and keeps its explicit exemption while
 * The spill dir and the temp dir are both resolved against
 * the SAME base as the containment test — the session cwd — so the two can never
 * disagree about a relative target.
 *
 * The spill switch is why {@link isExemptWritePath} tests the spill path BEFORE
 * the temp dir: the spill dir lives under `os.tmpdir()`, so testing the temp
 * exemption first would make `spillReads: false` a no-op for every absolute
 * spill path — the "documented but inert" failure the wiring closes.
 */
function isExemptWritePath(path: string, cwd: string): boolean {
  if (isRuntimeSpillPath(path, cwd)) return true
  return isWithinTempDir(path, cwd)
}

/* ------------------------------------------------------------------ *
 * Protected operations, resolved from parsed segments
 * ------------------------------------------------------------------ */

/** Package managers whose `publish` verb is gated. */
const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn'])

/**
 * Package-manager verbs that run a named SCRIPT or package: `npm run publish`
 * runs a script called `publish` and `yarn dlx publish` runs a package, so in
 * neither is `publish` the verb that publishes THIS project.
 */
const SCRIPT_RUNNER_VERBS = new Set(['run', 'run-script', 'exec', 'dlx'])

/** Shells whose `-c`/stdin argument the parser can read (see `parse.ts`'s SHELLS). */
const SHELL_NAMES = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'fish', 'csh', 'tcsh'])

/** `source`/`.` execute the process substitution they are handed, like a shell does. */
const SOURCE_VERBS = new Set(['source', '.'])

/** `vX.Y.Z` / `X.Y.Z` plus an optional prerelease or build suffix — a release tag, not a branch. */
const SEMVER_REF = /^v?\d+\.\d+\.\d+(?:[-+][0-9a-z.]+)?$/i

/**
 * Raw-text shapes for the ambiguity escalation. A segment the parser could not
 * resolve (an exec-like wrapper, an expansion, an unknown option) is escalated
 * only when its own raw text carries one of these — otherwise `ssh host ls`
 * would prompt on every call. They are deliberately the same shapes the rule
 * layer resolves from a parsed segment, applied to the text the parser refused
 * to resolve — read through `rawSurface`, so quoted data cannot fire one.
 */
const RAW_GH_PR_MERGE = /\bgh\s+pr\s+merge\b/
const RAW_GH_RELEASE = /\bgh\s+release\s+(?:create|publish)\b/i
/** `gh api … DELETE …` — the protected branch it runs on is checked separately. */
const RAW_GH_API_DELETE = /\bgh\s+api\b[\s\S]*\bdelete\b/i
const RAW_PUBLISH = /\b(pnpm|npm|yarn)\b[^\n]*\bpublish\b/
export const RAW_GIT_PUSH = /\bgit\s+push\b/
const RAW_RELEASE_TAG = /refs\/tags\/|(?:^|\s)v?\d+\.\d+\.\d+(?:[-+][0-9a-z.]+)?(?:\s|$)/
const RAW_FORCE_PUSH = /(?:^|\s)(?:--force(?:-with-lease)?|-f)(?:=|\s|$)/
const RAW_REMOTE_EXEC =
  /\b(curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\b(source|\.)\s*<\(\s*(curl|wget)\b|\b(?:ba|z|da)?sh\s*<\(\s*(curl|wget)\b/

/** The verb without its directory (`/bin/bash` → `bash`). */
function baseName(verb: string | undefined): string | undefined {
  if (verb === undefined) return undefined
  const cut = verb.lastIndexOf('/')
  return cut === -1 ? verb : verb.slice(cut + 1)
}

/** The shell a verb names, bare or by path (`/bin/bash` → `bash`). */
function shellName(verb: string | undefined): string | undefined {
  const base = baseName(verb)
  return base !== undefined && SHELL_NAMES.has(base) ? base : undefined
}

/**
 * True when a verb RUNS a command of its own: an exec-like wrapper the parser
 * deliberately does not unwrap (`ssh host CMD`, `timeout 5 CMD`, `script -c
 * CMD`) or an opaque runner (`eval`, `exec`, `xargs`). Both classes are exactly
 * the segments the parser marks `ambiguous` on the verb alone, and in both the
 * quoted span is the command being run, not data about it. The sets live in
 * `parse.ts`, which owns the ambiguity classification.
 */
function runsOwnCommand(verb: string | undefined): boolean {
  const base = baseName(verb)
  return base !== undefined && (EXEC_WRAPPERS.has(base) || OPAQUE_VERBS.has(base))
}

/**
 * The text a raw-shape matcher reads for one segment: `seg.raw` with its quoted
 * spans collapsed, because the batch contract is that quotes are DATA. A quoted
 * mention therefore never fires a rule — `gh pr create --body "gh release create
 * v1"` is a description, and a quoted task or program body that happens to hold
 * `git push origin v1.0.0` is text, not a push.
 *
 * The one exception is a verb that runs its own argument (`runsOwnCommand`):
 * `ssh host "git push origin main"` really does push, so collapsing that quote
 * would turn the fail-closed ambiguity escalation into an allow.
 *
 * KNOWN, DELIBERATE `allow` — interpreter inline programs: `python3 -c "…"`,
 * `node -e "…"`, `perl -e "…"`, `php -r "…"` are not in either unwrap set, so
 * the quoted program is data and a protected operation spelled inside it is
 * allowed (`python3 -c "…os.system('git push origin master')"`). That is
 * accepted rather than overlooked: an inline program is lexically
 * indistinguishable from the `node -e` MENTION case the deleted
 * `multiline-quoted` suite pinned as not-gated (`node -e "… git push origin
 * v1.0.0 …"` must stay quiet), and the guard never reads a script file's
 * contents either way — `python3 deploy.py` is equally opaque. Gating it would
 * require the guard to interpret the interpreter's language. The golden corpus
 * pins this residual as an explicit `allow` row.
 */
function rawSurface(seg: Segment): string {
  return runsOwnCommand(seg.verb) ? seg.raw : stripQuoted(seg.raw)
}

/** Both sides of a refspec: `+refs/heads/x:refs/heads/y` → `['x', 'y']`. */
function refNames(refspec: string): string[] {
  return refspec
    .replace(/^\+/, '')
    .split(':')
    .map((side) => side.replace(/^refs\/(?:heads|tags|remotes)\//, '').replace(/^refs\//, ''))
    .filter((side) => side !== '')
}

/** True when any refspec this push names is one of the protected branches. */
function namesProtectedBranch(seg: Segment, branches: string[]): boolean {
  const wanted = new Set(branches.map((b) => b.toLowerCase()))
  return seg.refspecs.some((r) => refNames(r).some((name) => wanted.has(name.toLowerCase())))
}

/** True for `refs/tags/*` and for a bare semver tag (`v1.2.3`, `1.2.3-rc.2`). */
function isTagRefspec(refspec: string): boolean {
  if (refspec.replace(/^\+/, '').split(':').some((side) => side.startsWith('refs/tags/'))) return true
  return refNames(refspec).some((name) => SEMVER_REF.test(name))
}

/** `--force`, `--force-with-lease[=…]`, a `-f` (alone or in a short cluster), or a `+refspec`. */
function isForcePush(seg: Segment): boolean {
  if (seg.refspecs.some((r) => r.startsWith('+'))) return true
  return seg.flags.some(
    (f) => f === '--force' || f.startsWith('--force-with-lease') || (/^-[A-Za-z]+$/.test(f) && f.includes('f')),
  )
}

/**
 * `HEAD` (and `@`) alone name no target of their own: they push the branch the
 * repository is checked out on, so they are resolved through `branchOf` rather
 * than read as an explicit, safe refspec. `HEAD:feature/x` is explicit — its
 * destination names the target.
 */
function isImplicitRefspec(refspec: string): boolean {
  const bare = refspec.replace(/^\+/, '')
  if (bare.includes(':')) return false
  return bare === 'HEAD' || bare === '@'
}

/**
 * `git push`, refspec-first (spec §5.4): an explicit refspec is the target, so a
 * protected name or a release tag in it decides the verdict; only a push with
 * nothing but the remote (or `HEAD`) falls back to the branch the target repo is
 * checked out on. A branch that cannot be resolved is fail-closed: `cd "$D" &&
 * git push origin HEAD` must ask because the branch cannot be proven safe.
 */
function classifyPush(seg: Segment, command: string, ctx: ClassifyContext, repo?: string): Verdict[] {
  const branches = ctx.settings.branches
  const out: Verdict[] = []
  if (namesProtectedBranch(seg, branches)) {
    out.push({ ruleId: 'push-protected', tier: 'ask', target: command })
  }
  if (seg.refspecs.some(isTagRefspec)) {
    out.push({ ruleId: 'release', tier: 'ask', target: command })
  }
  // Flag targets, checked before the refspec reading: `--all`/`--mirror` push
  // every local branch — including a protected one — and `--mirror` can also
  // force-update or delete remote refs, while `--tags` means `refs/tags/*`.
  // None of them carries a refspec, so the flag itself is the target and the
  // branch fallback must never see them.
  if (seg.flags.includes('--all') || seg.flags.includes('--mirror')) {
    out.push({ ruleId: 'push-protected', tier: 'ask', target: command })
  }
  if (seg.flags.includes('--tags')) {
    out.push({ ruleId: 'release', tier: 'ask', target: command })
  }
  const named = out.length > 0
  if (isForcePush(seg)) {
    out.push({ ruleId: 'push-force', tier: 'ask', target: command })
  }
  if (named) return out
  const explicit = seg.refspecs.slice(1).filter((r) => !isImplicitRefspec(r))
  if (explicit.length > 0) return out
  const branch = repo === undefined ? undefined : ctx.branchOf?.(repo)
  if (branch !== undefined && branches.some((b) => b.toLowerCase() === branch.toLowerCase())) {
    out.push({ ruleId: 'push-protected', tier: 'ask', target: command, repo, branch })
  } else if (branch === undefined) {
    // A repo that names a working directory the guard cannot read, or a branch
    // `branchOf` cannot resolve, must not be treated as safe: ask.
    out.push({ ruleId: 'push-protected', tier: 'ask', target: command, repo })
  }
  return out
}

/** `gh pr merge` — parsed, not matched against the raw text. */
function isGhPrMerge(seg: Segment): boolean {
  if (baseName(seg.verb) !== 'gh') return false
  return seg.argv.some((word, i) => word === 'pr' && seg.argv[i + 1] === 'merge')
}

/**
 * A `gh` statement read from the segment that carries it. A RESOLVED segment
 * must name `gh` as its verb, so a quoted mention inside a resolved
 * `echo "gh release create v1"` stays data; a segment the parser could not
 * resolve is judged on its raw text — the same fail-closed reading every other
 * ambiguity escalation uses — because the command it really runs was never
 * parsed. Neither shape needs parser support beyond the segment boundary, and
 * both read `rawSurface` so a quoted mention (`gh pr create --body "… gh release
 * create …"`) cannot fire the rule it is describing.
 */
function namesGhStatement(seg: Segment, shape: RegExp): boolean {
  if (!seg.ambiguous && baseName(seg.verb) !== 'gh') return false
  return shape.test(rawSurface(seg))
}

/**
 * `gh api … delete … /branches/<protected>/protection` removes the gate the
 * workspace relies on, so it asks. The branch set is the same one `git push`
 * uses; the match is a plain lowercased substring so a branch name carrying
 * regex characters cannot change the result.
 *
 * The shape gate reads `rawSurface` (quotes are data), but the branch LOCATOR is
 * a target lookup, not a shape match: it must read the RAW segment text. People
 * quote the path precisely because it is built (`{}`, `$VAR`, a URL), and on the
 * stripped surface `gh api -X DELETE "<path>"` collapses to `gh api -X DELETE`,
 * so the locator would find no branch and allow the deletion.
 */
function deletesProtectedBranchProtection(seg: Segment, branches: string[]): boolean {
  if (!namesGhStatement(seg, RAW_GH_API_DELETE)) return false
  const lower = seg.raw.toLowerCase()
  return branches.some((b) => {
    const name = b.trim().toLowerCase()
    return name !== '' && lower.includes(`/branches/${name}/protection`)
  })
}

/**
 * True when the segment is a `git push`. The resolved reading is the parser's
 * subcommand; a segment the parser could not resolve still names `push` in its
 * `argv`/`refspecs` (`git $GITS push origin master` — an expansion between the
 * verb and the subcommand), and that shape is routed to the same push
 * classifier rather than allowed.
 */
function isPushSegment(seg: Segment): boolean {
  if (seg.subcommand === 'push') return true
  return seg.ambiguous && (seg.argv.includes('push') || seg.refspecs.includes('push'))
}

/**
 * A package-manager publish. The publish verb is looked up among the segment's
 * non-flag words instead of `subcommand`, because an untabled value-taking short
 * option occupies that slot (`npm -w <name> publish` reads `subcommand '<name>'`).
 * Two shapes are excluded so the word `publish` alone is not enough:
 *
 * - a `publish` word sitting BEFORE the resolved subcommand is the value of a
 *   value-taking option (`pnpm --filter publish test`), never the verb;
 * - a SCRIPT RUNNER occupying the resolved subcommand slot (`npm run publish`,
 *   `npm exec publish`, `yarn dlx publish`) makes every later `publish` word the
 *   name of a script or a package. The test is positional, never a scan of the
 *   words before `publish`: a value-taking option's VALUE can read `run`
 *   (`pnpm --filter run publish` filters the package named `run` and then really
 *   publishes), and the parser has already consumed that value, so the slot
 *   holds `publish` and the publish must fire. A scan of the raw argv read the
 *   option value as a runner and allowed a real publish — the B3/B4 finding this
 *   positional reading closes.
 */
function classifyPublish(seg: Segment, command: string): Verdict | undefined {
  const verb = baseName(seg.verb)
  if (verb === undefined || !PACKAGE_MANAGERS.has(verb)) return undefined
  const argv = seg.argv
  const subIndex = seg.subcommand === undefined ? -1 : argv.indexOf(seg.subcommand, 1)
  // Only a runner in the subcommand SLOT makes `publish` a script/package name.
  // Reading the slot (not the words before `publish`) is what keeps a flag
  // between the two (`npm run --silent publish`) suppressed as well.
  const runnerIsSubcommand = subIndex >= 0 && SCRIPT_RUNNER_VERBS.has(argv[subIndex])
  const isPublishVerb = argv.some((word, i) => {
    if (i < 1 || word !== 'publish') return false
    if (subIndex >= 0 && i < subIndex) return false
    return !runnerIsSubcommand
  })
  if (!isPublishVerb) return undefined
  const dryRun = seg.flags.some(
    (f) => f === '--dry-run' || f === '--dryRun' || f.startsWith('--dry-run=') || f.startsWith('--dryRun='),
  )
  return { ruleId: 'publish', tier: dryRun ? 'log' : 'ask', target: command }
}

/** True when the token names the local `curl`/`wget` binary (a URL is not a fetcher). */
function isNetworkFetcher(token: string): boolean {
  if (token.includes('://')) return false
  const base = baseName(token)
  return base === 'curl' || base === 'wget'
}

/**
 * `curl … | bash` / `wget … | sh` (the pipe token stays on the fetcher's own
 * segment) and `source <(curl …)` / `bash <(curl …)` (the process substitution
 * is one segment, so its `<` and `(curl` tokens are both visible).
 */
function isRemoteExecPair(segs: Segment[], i: number): boolean {
  const seg = segs[i]
  if (seg.argv.includes('|') && seg.argv.some(isNetworkFetcher)) {
    const next = segs[i + 1]
    if (next !== undefined && shellName(next.verb) !== undefined) return true
  }
  const consumer = baseName(seg.verb)
  const shellConsumer = shellName(seg.verb) !== undefined || (consumer !== undefined && SOURCE_VERBS.has(consumer))
  return (
    shellConsumer &&
    seg.argv.includes('<') &&
    seg.argv.some((t) => t.startsWith('(curl') || t.startsWith('(wget'))
  )
}

/**
 * The verdicts for a segment the parser could not resolve: `ask` for every rule
 * its `rawSurface` names, none when it names none. This is the §5.3
 * escalation, scoped so that an unresolved wrapper around a harmless command
 * stays quiet.
 */
function ambiguousVerdicts(seg: Segment, command: string): Verdict[] {
  const raw = rawSurface(seg)
  const named: string[] = []
  if (RAW_GH_PR_MERGE.test(raw)) named.push('merge')
  if (RAW_PUBLISH.test(raw)) named.push('publish')
  if (RAW_GIT_PUSH.test(raw)) {
    if (RAW_RELEASE_TAG.test(raw)) named.push('release')
    if (RAW_FORCE_PUSH.test(raw)) named.push('push-force')
    named.push('push-protected')
  }
  if (RAW_REMOTE_EXEC.test(raw)) named.push('run-remote')
  return named.map((ruleId) => ({ ruleId, tier: 'ask', target: command }))
}

/* ------------------------------------------------------------------ *
 * Deploys and data loss, judged by the commands a segment really runs
 * ------------------------------------------------------------------ */

/** One command a segment runs: itself, or what it hands to something else. */
interface Reached {
  argv: string[]
  remote: boolean
  heredoc?: string
}

/** The verbs the deploy and destroy rules judge, looked for behind a wrapper. */
const JUDGED_VERBS = new Set([
  'govard', 'dep', 'dep.phar', 'php', 'kubectl', 'helm', 'terraform', 'docker', 'docker-compose',
  'mysql', 'mariadb', 'psql', 'rm', 'ssh',
])
/** The ssh options that take a value. */
const SSH_VALUE_LETTERS = 'BbcDEeFIiJLlmOoPpQRSWw'
const DOCKER_VALUE_OPTIONS = new Set([
  '--context', '-c', '-H', '--host', '-l', '--log-level', '--config', '--tlscacert', '--tlscert', '--tlskey',
  '-f', '--file', '-p', '--project-name', '--env-file', '--profile', '--project-directory', '--progress', '--ansi',
  '--parallel',
])
const DEP_VALUE_OPTIONS = new Set(['-f', '--file', '-o', '--option', '-l', '--limit', '--log', '--start-from'])
const PHP_VALUE_OPTIONS = new Set(['-d', '-c', '-z'])
const NO_OPTIONS: ReadonlySet<string> = new Set()
const K8S_VALUE_OPTIONS = new Set([
  '-n', '--namespace', '--context', '--kube-context', '--kubeconfig', '-s', '--server', '--cluster', '--user', '--token',
  '--as', '--as-group', '--as-uid', '--request-timeout', '--cache-dir', '--certificate-authority', '--client-certificate',
  '--client-key', '--tls-server-name', '-v',
])
/** Prefixes the parser peels off a plain command, but never sees inside a container. */
const PREFIX_VERBS = new Set(['env', 'sudo', 'nohup', 'time', 'command'])
/** Wrappers whose `-c` value is a command line. */
const STRING_RUNNERS = new Set(['su', 'runuser', 'script', 'flock'])
const GOVARD_PROJECT = new Set(['project', 'projects', 'prj', 'registry'])
const GOVARD_REMOTE = new Set(['remote', 'rmt'])

/** The words of a command, without operators, redirections and the `)` of a subshell. */
function wordsOf(argv: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]
    if (SEPARATORS.has(word)) continue
    if (/^\d*(?:<|>|&>)/.test(word)) {
      // The word after `<<<` stays: it is what the command reads.
      if (word !== '<<<' && !/&[\d-]+$/.test(word)) i++
      continue
    }
    out.push(word.replace(GROUP_END, ''))
  }
  return out
}

/** Indexes of the words that are neither an option nor the value of one in `valued`. */
function positionals(argv: string[], valued: ReadonlySet<string>): number[] {
  const out: number[] = []
  for (let i = 1; i < argv.length; i++) {
    if (valued.has(argv[i])) i++
    else if (!argv[i].startsWith('-')) out.push(i)
  }
  return out
}

/** Where the remote command starts: ssh reads options before and after the host. */
function sshCommandStart(argv: string[]): number {
  let host = false
  for (let i = 1; i < argv.length; i++) {
    const word = argv[i]
    if (word.startsWith('-') && word.length > 1) {
      // The first letter that takes a value ends a cluster: `-p22`, or `-tp 22` with the value in the next word.
      const valued = [...word].findIndex((letter, k) => k > 0 && SSH_VALUE_LETTERS.includes(letter))
      if (word !== '--' && valued === word.length - 1) i++
    } else if (host) return i
    else host = true
  }
  return argv.length
}

/** Indexes at which another command may start inside `argv`, for a verb that runs one. */
function handoverStarts(argv: string[], verb: string): number[] {
  if (verb === 'find') return argv.flatMap((word, i) => (FIND_ACTION_FLAGS.has(word) ? [i + 1] : []))
  const container = (verb === 'docker' || verb === 'docker-compose')
    && positionals(argv, DOCKER_VALUE_OPTIONS).slice(0, 2).some((i) => argv[i] === 'exec' || argv[i] === 'run')
  if (!container && (JUDGED_VERBS.has(verb) || SHELL_VERBS.has(verb) || MENTION_VERBS.has(verb))) return []
  // `git rm -r` is no `rm`: only a verb known to run a command hands one over.
  const runs = container || EXEC_WRAPPERS.has(verb) || OPAQUE_VERBS.has(verb) || PREFIX_VERBS.has(verb)
  const out: number[] = []
  for (let i = 1; i < argv.length; i++) {
    const word = baseName(argv[i]) ?? ''
    // `timeout 60 grep docker volume rm` only names it. A container may be called `test`.
    if (!container && argv[i] !== 'find' && MENTION_VERBS.has(argv[i])) break
    if (word === 'find' || SHELL_VERBS.has(word) || (JUDGED_VERBS.has(word) && (runs || word !== 'rm'))) out.push(i)
  }
  return out
}

/** The words of a wrapper that are command lines of their own: `eval "..."`, `su -c "..."`, `watch -n 5 "..."`. */
function commandLines(argv: string[], verb: string): string[] {
  if (verb === 'eval') return [argv.slice(1).join(' ')]
  if (!EXEC_WRAPPERS.has(verb)) return []
  const flag = STRING_RUNNERS.has(verb) ? argv.findIndex((word) => SHELL_COMMAND_FLAG.test(word)) : -1
  if (flag >= 0) return argv.slice(flag + 1, flag + 2)
  const first = argv.slice(1).find((word) => !/^(?:-.*|[\d.]+[smhd]?)$/.test(word))
  return first !== undefined && /\s/.test(first) ? [first] : []
}

/** The commands of a command line, with `heredoc` as the input of those that have none. */
function reachedFromText(text: string, remote: boolean, depth: number, heredoc?: string): Reached[] {
  return unwrapSegments(parseCommand(text, depth), depth).flatMap((seg) =>
    reachedCommands(seg.heredoc === undefined && heredoc !== undefined ? { ...seg, heredoc } : seg, remote, depth),
  )
}

/** A command and whatever it hands on to `ssh`, `docker exec`, a wrapper and the like. */
function handedOn(words: string[], remote: boolean, heredoc: string | undefined, depth: number): Reached[] {
  const verb = baseName(words[0]) ?? ''
  // govard's global options take no separate value, so its subcommand is the first other word.
  const argv = verb === 'govard' ? [words[0], ...words.slice(positionals(words, NO_OPTIONS)[0] ?? 1)] : words
  const out: Reached[] = [{ argv, remote, heredoc }]
  if (depth >= MAX_WRAP_DEPTH) return out

  let shipped: string[] | undefined
  if (verb === 'ssh') shipped = argv.slice(sshCommandStart(argv))
  else if (verb === 'govard' && GOVARD_REMOTE.has(argv[1]) && argv[2] === 'exec') shipped = argv.slice(4)
  if (shipped !== undefined) {
    if (shipped[0] === '--') shipped = shipped.slice(1)
    out.push(...reachedFromText(shipped.join(' '), true, depth + 1, heredoc))
    if (heredoc !== undefined) out.push(...reachedFromText(heredoc, true, depth + 1))
    return out
  }

  // `govard tool mysql ...` runs the tool in its container.
  if (verb === 'govard' && argv[1] === 'tool') out.push(...handedOn(argv.slice(2), remote, heredoc, depth + 1))

  // A shell behind `docker exec` or a wrapper: the parser never saw its script.
  if (SHELL_VERBS.has(verb)) {
    const flag = argv.findIndex((word) => SHELL_COMMAND_FLAG.test(word))
    const script = flag >= 0 ? argv[flag + 1] : heredoc
    if (script !== undefined) out.push(...reachedFromText(script, remote, depth + 1))
  }

  // The words are kept as they are: joining them would split quoted SQL at its `;`.
  for (const start of handoverStarts(argv, verb)) out.push(...handedOn(argv.slice(start), remote, heredoc, depth + 1))
  for (const line of commandLines(argv, verb)) out.push(...reachedFromText(line, remote, depth + 1, heredoc))
  return out
}

/** Every command a segment runs; `remote` once it has left this machine. */
function reachedCommands(seg: Segment, remote = false, depth = 0): Reached[] {
  const out = commandsAfterSyntax(seg).flatMap((run) => handedOn(wordsOf(run.argv), remote, run.heredoc, depth))
  if (depth < MAX_WRAP_DEPTH) {
    for (const body of substitutedCommands(seg)) out.push(...reachedFromText(body, remote, depth + 1))
  }
  return out
}

/** A call that only prints its help or rehearses. */
function changesNothing(argv: string[]): boolean {
  return argv.some((word) => /^(?:--help|-help|-h|--dry-run(?:=(?!(?:none|false)$).*)?)$/.test(word))
}

/** The subcommand of `kubectl`, `helm` or `terraform`. */
function k8sSubcommand(argv: string[]): string | undefined {
  return argv[positionals(argv, K8S_VALUE_OPTIONS)[0]]
}

const GOVARD_DEPLOY_READS = new Set(['build', 'check', 'plan', 'releases', 'status', 'unlock'])

function isDeploy({ argv }: Reached): boolean {
  const verb = baseName(argv[0]) ?? ''
  if (verb === 'govard') {
    if (argv[1] !== 'deploy' || GOVARD_DEPLOY_READS.has(argv[2]) || changesNothing(argv)) return false
    const sandbox = argv[2] === 'sandbox' || (argv[2] === 'rollback' && argv[3] === 'sandbox')
      || argv.includes('--remote=sandbox') || argv.some((word, i) => word === '--remote' && argv[i + 1] === 'sandbox')
    return !sandbox
  }
  const script = verb === 'php' ? positionals(argv, PHP_VALUE_OPTIONS)[0] ?? argv.length : 0
  if (['dep', 'dep.phar'].includes(baseName(argv[script]) ?? '')) {
    const words = argv.slice(script)
    const task = words[positionals(words, DEP_VALUE_OPTIONS)[0]]
    return (task === 'deploy' || task === 'rollback') && !changesNothing(words)
  }
  const sub = k8sSubcommand(argv)
  const applies = (verb === 'kubectl' && sub === 'apply' && !argv.includes('view-last-applied')) || (verb === 'helm' && (sub === 'install' || sub === 'upgrade'))
    || (verb === 'terraform' && sub === 'apply')
  return applies && !changesNothing(argv)
}

/** SQL that cannot be undone; the lookahead keeps the function `TRUNCATE(x, 2)` out. */
const DESTRUCTIVE_SQL = /\b(?:DROP\s+(?:DATABASE|SCHEMA|TABLE)\b|TRUNCATE\b(?!\s*\())/i
const SQL_CLIENTS = new Set(['mysql', 'mariadb', 'psql'])
const PROJECT_REMOVALS = new Set(['delete', 'rm', 'del', 'remove'])

function destroysData({ argv, remote, heredoc }: Reached): boolean {
  const verb = baseName(argv[0]) ?? ''
  const removesVolumes = (down: number) => argv.slice(down + 1).some((word) => /^(?:--volumes(?:=true)?|-[A-Za-z]*v.*)$/.test(word))

  if (SQL_CLIENTS.has(verb) || (verb === 'govard' && argv[1] === 'db' && argv.includes('query'))) {
    // `-e"DROP ..."` arrives as one word, so the option letters are taken off as well.
    return [...argv.slice(1), heredoc ?? ''].some((text) =>
      DESTRUCTIVE_SQL.test(text) || DESTRUCTIVE_SQL.test(text.replace(/^-[A-Za-z]*?[ec]/, '')))
  }
  if (verb === 'govard') {
    if (argv[1] === 'down') return removesVolumes(1)
    if (argv[1] === 'env' && argv[2] === 'down') return removesVolumes(2)
    return GOVARD_PROJECT.has(argv[1]) && PROJECT_REMOVALS.has(argv[2]) && !changesNothing(argv)
  }
  if (verb === 'docker' || verb === 'docker-compose') {
    if (changesNothing(argv)) return false
    const at = positionals(argv, DOCKER_VALUE_OPTIONS)
    const [first, second] = at.map((i) => argv[i])
    if (verb === 'docker-compose') return first === 'down' && removesVolumes(at[0])
    if (first === 'compose') return second === 'down' && removesVolumes(at[1])
    if (first === 'volume') return second === 'rm' || second === 'remove' || second === 'prune'
    return first === 'system' && second === 'prune' && argv.includes('--volumes')
  }
  if (verb === 'rm') return remote && argv.some((word) => word === '--recursive' || /^-[A-Za-z]*[rR]/.test(word))

  const sub = k8sSubcommand(argv)
  const removes = (verb === 'kubectl' && sub === 'delete') || (verb === 'helm' && (sub === 'uninstall' || sub === 'delete'))
    || (verb === 'terraform' && (sub === 'destroy' || (sub === 'apply' && argv.some((word) => /^--?destroy(?:=true)?$/.test(word)))))
  return removes && !changesNothing(argv)
}

const ALLOW = (target: string): Verdict => ({ ruleId: '', tier: 'allow', target })

/**
 * True when this parsed segment EDITS one of the guard's own paths.
 *
 * The deny tier is scoped to edits, not mentions: a raw-text match refused every
 * read (`tail -n 5 <journal>`, `cat <profile package.json>`) even though the
 * guard's own deny text tells the agent to "see the guard journal".
 *
 * An edit is a mutation the segment can PROVE, in any of six shapes:
 *
 * - the segment's own verb is a mutating verb ({@link MUTATION_VERBS}) or an
 *   in-place editor ({@link IN_PLACE_EDITORS} with {@link IN_PLACE_FLAG});
 * - a mutation sits in a DESCENDANT command the segment hands to something else
 *   (`nice rm -f <journal>`, `timeout 5 rm -f <journal>`, `flock L rm …`,
 *   `ssh host rm …`, `xargs rm …`, `eval rm …`, `find … -exec rm … +`), which the
 *   pre-fix build denied as a bare mention and the first narrowing then missed —
 *   an allow on a wipe of the guard's own journal;
 * - a mutation sits in a `-c` script handed to a shell, one level deeper when a
 *   `find` action flag is what hands it over (`find … -exec bash -c "rm …" +`);
 * - a redirection ({@link WRITE_REDIRECT}) whose TARGET is a guard path;
 * - a copy or a download into a directory where a source's name makes a guard path
 *   ({@link landsOn}, {@link downloadTargets});
 * - the removal or move of a directory that holds a guard path ({@link takesParent}).
 *
 * Every surface is `argv`, where quotes are already gone and their content kept,
 * so a quoted path cannot hide a mutation — and where a quoted MENTION
 * (`git commit -m "rm -f <journal>"`) stays a single data token, so it cannot
 * fake one. A mutation WORD is therefore only read at a position that IS a
 * command: the whole argv for the parser's own "runs a trailing command" class
 * ({@link EXEC_WRAPPERS} ∪ {@link OPAQUE_VERBS}), and the tokens after a `find`
 * action flag for a mention-led segment. Every other segment — `less -p rm
 * <journal>`, `ag rm <journal>`, `docker rm <journal>` — is judged on its own
 * verb only, so a mutation word in its arguments stays the data it is.
 *
 * Two recorded trade-offs. An interpreter inline program
 * (`python -c "open(p,'w')"`) is NOT a mutation here: the guard does not interpret
 * the program's language, and the shape is lexically indistinguishable from the
 * `node -e "… mention …"` allow case. And an UNKNOWN runner around a mutating verb
 * (`my-custom-runner rm -f <journal>`) is not read either, because nothing
 * distinguishes it from a tool whose argument merely spells `rm` (`ag rm <journal>`).
 * The deny tier therefore covers the mutation shapes the parser can prove; see the
 * module's `rawSurface` note for the same choice on shape rules.
 */
function mutatesGuardPath(seg: Segment, locked: LockedPaths, dir: string | undefined, pipedFromGuardPath: boolean, depth = 0): boolean {
  const { names } = locked
  if (writesSurface(seg.argv, locked, dir)) return true
  if (depth < 2) {
    const scripts = scriptSegments(seg)
    const dirs = commandDirs(scripts, dir)
    if (scripts.some((script, i) => mutatesGuardPath(fromDir(script, dirs[i]), locked, dirs[i], pipedFromGuardPath, depth + 1))) return true
  }
  // An OPAQUE verb runs whatever its arguments say, and xargs takes its target
  // from the segment PIPED into it (`echo <journal> | xargs rm -f`), where the
  // path is named and the mutation verb is not. Only a real pipe carries it: an
  // `&&`/`;`/`||` sibling does not, and `eval`/`exec` never read stdin as argv.
  const verb = baseName(seg.verb)
  return (
    !seg.argv.some(names) &&
    pipedFromGuardPath &&
    verb !== undefined &&
    OPAQUE_VERBS.has(verb) &&
    !ignoresPipedInput(seg.argv, verb) &&
    seg.argv.some((_, i) => isMutationWord(seg.argv, i, names))
  )
}

/** What the `locked` rule asks about a path. */
interface LockedPaths {
  /** True when the text names a locked path, or a path inside one. */
  names: (text: string) => boolean
  /** True when the path is a directory above a locked path. */
  holds: (path: string) => boolean
}

/**
 * True when `path` is a directory above an entry, or everything in one (`<dir>/*`).
 *
 * An entry relative to any repository (`.git/maestro-verify`) has no parent here:
 * denying `rm -rf .git` in a throwaway clone would protect nothing.
 */
function holdsLocked(path: string, entries: string[]): boolean {
  const dir = expandHome(`${path.replace(GROUP_END, '').replace(/\/\*$/, '')}/`)
  if (!dir.startsWith('/') || /[$`*?{[]/.test(dir)) return false
  const parent = resolve(dir)
  return entries.some((entry) => expandHome(entry).startsWith(parent === '/' ? parent : `${parent}/`))
}

/** True when ONE token list proves an edit of a locked path; `dir` is where it runs. */
function writesSurface(argv: string[], { names, holds }: LockedPaths, dir: string | undefined): boolean {
  const named = argv.some(names)
  const writesAt = (i: number) => {
    const run = argv.slice(i)
    return landsOn(run, names) || downloadTargets(run, dir).some(names) || takesParent(run, holds)
      || (named && isMutationWord(argv, i, names))
  }
  if (writesAt(0)) return true
  for (const start of descendantStarts(argv, baseName(argv[0] ?? ''))) {
    if (argv.slice(start).some((_, k) => writesAt(start + k))) return true
  }
  return redirectsInto(argv, names)
}

/** The options of a verb that consume a value, so the value is not read as an operand. */
const VALUE_OPTIONS = new Map<string, { short: string; long: readonly string[] }>([
  ['cp', { short: 'St', long: ['--suffix'] }],
  ['mv', { short: 'St', long: ['--suffix'] }],
  ['ln', { short: 'St', long: ['--suffix'] }],
  ['install', { short: 'Stmog', long: ['--suffix', '--mode', '--owner', '--group', '--strip-program'] }],
  ['scp', { short: 'ciDFJloPSX', long: [] }],
  ['rsync', {
    short: 'efTBM@',
    long: [
      '--rsh', '--filter', '--exclude', '--include', '--exclude-from', '--include-from', '--files-from',
      '--chmod', '--chown', '--usermap', '--groupmap', '--suffix', '--backup-dir', '--partial-dir', '--temp-dir',
      '--compare-dest', '--copy-dest', '--link-dest', '--log-file', '--log-file-format', '--out-format',
      '--bwlimit', '--timeout', '--contimeout', '--port', '--max-size', '--min-size', '--max-delete',
      '--block-size', '--rsync-path', '--password-file', '--info', '--debug', '--remote-option',
    ],
  }],
  ['truncate', { short: 'rs', long: ['--reference', '--size'] }],
  ['shred', { short: 'ns', long: ['--iterations', '--size', '--random-source'] }],
  ['sed', { short: 'efl', long: ['--expression', '--file', '--line-length'] }],
  ['perl', { short: 'eEIMm', long: [] }],
  ['vim', { short: 'cSsuUT', long: ['--cmd'] }],
])
/** The verbs whose `-t DIR` names the destination. */
const TARGET_DIRECTORY_VERBS = new Set(['cp', 'mv', 'ln', 'install'])
/** The verbs whose first operand is a mode, an owner or a program, unless the option gives it. */
const LEADING_VALUE = new Map<string, RegExp>([
  ['chmod', /^--reference/],
  ['chown', /^--reference/],
  ['sed', /^-[A-Za-z]*[ef]|^--(?:expression|file)/],
  ['perl', /^-[A-Za-z]*[eE]/],
])
const REMOTE_PREFIX = /^[^/]*:/

interface Operand {
  index: number
  /** Where the path starts in that word: after `-t` in `-t<dir>`, else 0. */
  start: number
  /** True for the value of `-t` / `--target-directory`. */
  directory: boolean
}

/** The words of the command `argv` leads that name a path, without option values and redirections. */
function operandsOf(argv: string[]): Operand[] {
  const verb = baseName(argv[0]) ?? ''
  const options = VALUE_OPTIONS.get(verb)
  const targets = TARGET_DIRECTORY_VERBS.has(verb)
  const given = LEADING_VALUE.get(verb)
  let leading = given !== undefined && !argv.some((word) => given.test(word))
  const out: Operand[] = []
  for (let i = 1; i < argv.length; i++) {
    const word = argv[i]
    if (SEPARATORS.has(word) || word === '+' || word === ')' || word === '{}') continue
    if (/^\d*[<>&]/.test(word)) {
      if (!/&[\d-]+$/.test(word)) i++ // the next word is the redirection's file
    } else if (word.startsWith('--')) {
      const [name] = word.split('=', 1)
      const directory = targets && name.length > 2 && '--target-directory'.startsWith(name)
      if (!directory && !options?.long.includes(name)) continue
      const attached = name !== word
      if (!attached) i++
      if (directory && i < argv.length) out.push({ index: i, start: attached ? name.length + 1 : 0, directory })
    } else if (word.startsWith('-') && word !== '-') {
      // What follows `-i` of an in-place editor is a backup suffix, not more options.
      const flags = IN_PLACE_EDITORS.has(verb) ? word.replace(/i.*/, '') : word
      const at = [...flags].findIndex((c, k) => k > 0 && options?.short.includes(c))
      if (at === -1) continue
      const attached = at + 1 < word.length
      if (!attached) i++
      if (targets && word[at] === 't' && i < argv.length) out.push({ index: i, start: attached ? at + 1 : 0, directory: true })
    } else if (leading) leading = false
    else out.push({ index: i, start: 0, directory: false })
  }
  return out
}

/** The sources and the destination of a copying command. */
function copyOf(argv: string[]): { sources: string[]; into: string } {
  const all = operandsOf(argv)
  const text = ({ index, start }: Operand) => argv[index].slice(start)
  const sources = all.filter((o) => !o.directory).map(text)
  const directory = all.filter((o) => o.directory).map(text).pop()
  return { into: (directory ?? sources.pop() ?? '').replace(GROUP_END, ''), sources }
}

/**
 * True when `argv` copies a source into a directory where the source's own name
 * makes a path {@link names} matches: `cp /tmp/settings.json <dir>` writes
 * `<dir>/settings.json` without ever naming it.
 *
 * shortcut: only a name the command spells out is seen. A glob, a variable or
 * the contents of a copied directory may land on a locked name unseen; reading
 * those needs the file system.
 */
function landsOn(argv: string[], names: (text: string) => boolean): boolean {
  const verb = baseName(argv[0]) ?? ''
  const remote = verb === 'scp' || verb === 'rsync'
  if (!remote && !TARGET_DIRECTORY_VERBS.has(verb)) return false
  const { sources, into } = copyOf(argv)
  if (into === '' || (remote && REMOTE_PREFIX.test(into))) return false
  return sources.some((source) => {
    // `rsync dir/ <dest>` copies what the directory holds, not the directory.
    if (verb === 'rsync' && source.endsWith('/')) return false
    const name = basename(remote ? source.replace(REMOTE_PREFIX, '') : source)
    return names(join(normalize(expandHome(into)), name))
  })
}

/** True when `argv` removes or moves away a directory that holds a locked path. */
function takesParent(argv: string[], holds: (path: string) => boolean): boolean {
  const verb = baseName(argv[0])
  if (verb === 'mv') return copyOf(argv).sources.some(holds)
  if (verb !== 'rm') return false
  const recursive = argv.some((word) => /^-[A-Za-z]*[rR]|^--recursive$/.test(word))
  return operandsOf(argv).some(({ index }) => (recursive || /\/\*\)*$/.test(argv[index])) && holds(argv[index]))
}

/** The options of a downloader: which take a value, and which of those name what it writes. */
const DOWNLOADERS = new Map<string, { short: string; long: readonly string[]; file: string[]; directory: string[] }>([
  ['curl', {
    short: 'AbcCdDeEFhHKmoPQrtTuUwxXyYz',
    long: ['--output', '--output-dir', '--header', '--user-agent', '--data', '--user', '--request', '--url', '--referer', '--cookie'],
    file: ['-o', '--output'],
    directory: ['--output-dir'],
  }],
  ['wget', {
    short: 'aABDeiIlOoPQRtTUwX',
    long: ['--output-document', '--directory-prefix', '--header', '--user-agent', '--output-file', '--tries', '--timeout'],
    file: ['-O', '--output-document'],
    directory: ['-P', '--directory-prefix'],
  }],
])

/**
 * The files a `curl` or `wget` that leads `argv` writes, as far as the command
 * spells them: an output option, or the name at the end of each URL when the
 * download keeps it. A name the server sends (`curl -J`, a redirect) is not seen.
 */
function downloadTargets(argv: string[], dir: string | undefined): string[] {
  const verb = baseName(argv[0]) ?? ''
  const options = DOWNLOADERS.get(verb)
  if (options === undefined) return []
  const files: string[] = []
  const urls: string[] = []
  let into = ''
  let keepsName = verb === 'wget'
  for (let i = 1; i < argv.length; i++) {
    const word = argv[i]
    if (SEPARATORS.has(word) || word === '+' || word === ')') continue
    if (/^\d*[<>&]/.test(word)) {
      if (!/&[\d-]+$/.test(word)) i++
      continue
    }
    if (!word.startsWith('-') || word === '-') {
      urls.push(word)
      continue
    }
    let name = word.split('=', 1)[0]
    let value: string | undefined
    if (word.startsWith('--')) {
      if (/^--remote-name(?:-all)?$/.test(word)) keepsName = true
      if (name !== word) value = word.slice(name.length + 1)
      else if (options.long.includes(name)) value = argv[++i]
    } else {
      const at = [...word].findIndex((c, k) => k > 0 && options.short.includes(c))
      const flags = at === -1 ? word : word.slice(0, at)
      if (verb === 'curl' && flags.includes('O')) keepsName = true
      if (at === -1) continue
      name = `-${word[at]}`
      value = at + 1 < word.length ? word.slice(at + 1) : argv[++i]
    }
    if (value === undefined) continue
    if (options.file.includes(name)) files.push(value)
    else if (options.directory.includes(name)) into = value.replace(GROUP_END, '')
  }
  const inDir = (path: string) => {
    const expanded = expandHome(path)
    return expanded.startsWith('/') || dir === undefined ? expanded : join(dir, expanded)
  }
  // `wget -O` ignores `-P`; `curl -o` is relative to `--output-dir`.
  const written = files.filter((file) => file !== '-').map((file) =>
    inDir(verb === 'curl' && into !== '' && !expandHome(file).startsWith('/') ? join(expandHome(into), file) : file))
  if (!keepsName || (verb === 'wget' && files.length > 0)) return written
  return [...written, ...urls.map((url) => inDir(join(expandHome(into), basename(url.replace(/[?#].*/, '')))))]
}

/** A word that is a path relative to the working directory, as far as its text tells. */
function isRelative(word: string): boolean {
  return word !== '' && !/^[-/~]|[$`]/.test(word) && !SEPARATORS.has(word)
}

/**
 * `seg` with the relative paths it writes spelled from `dir`, so `rm settings.json`
 * after a `cd` is judged like `rm <dir>/settings.json`.
 *
 * Only the operands of a writing verb and the targets of a redirection are spelled
 * out: in a locked directory any other relative word, such as the verb itself or a
 * `sed` program, would read as a locked path.
 */
function fromDir(seg: Segment, dir: string | undefined): Segment {
  if (dir === undefined) return seg
  const { argv } = seg
  const spelled = [...argv]
  const spell = (path: string): string => {
    if (!isRelative(path)) return path
    // The ending decides what a copy means: `dir/` and `dir/.` are its contents.
    const ending = /(?:^|\/)\.$/.test(path) ? '/.' : path.endsWith('/') ? '/' : ''
    return resolve(dir, path) + ending
  }
  argv.forEach((word, i) => {
    if (WRITE_REDIRECT.test(word) && i + 1 < argv.length) spelled[i + 1] = spell(argv[i + 1])
  })
  const writes = (word: string) => {
    const verb = baseName(word) ?? ''
    return MUTATION_VERBS.has(verb) || IN_PLACE_EDITORS.has(verb) || SHAPE_WRITERS.has(verb)
  }
  const starts = [0, ...descendantStarts(argv, baseName(argv[0]))]
  const at = writes(argv[0] ?? '') ? 0 : argv.findIndex((word, i) => i >= (starts[1] ?? argv.length) && writes(word))
  if (at === -1) return { ...seg, argv: spelled }
  const verb = baseName(argv[at])
  for (const { index, start } of operandsOf(argv.slice(at))) {
    const word = argv[at + index]
    const from = verb === 'dd' ? word.indexOf('=') + 1 : start
    const path = word.slice(from)
    if ((verb === 'scp' || verb === 'rsync') && REMOTE_PREFIX.test(path)) continue
    spelled[at + index] = word.slice(0, from) + spell(path)
  }
  return { ...seg, argv: spelled }
}

/** True when a write redirection's target is a path {@link names} matches. */
function redirectsInto(argv: string[], names: (text: string) => boolean): boolean {
  return argv.some((word, i) => WRITE_REDIRECT.test(word) && i + 1 < argv.length && names(argv[i + 1]))
}

/** `cp` options that change neither which operand is the destination nor what is created there. */
const PLAIN_COPY_FLAG =
  /^(?:-[abdfinpruvxHLPRT]+|--(?:archive|recursive|force|no-clobber|update|verbose|preserve|dereference|no-dereference)(?:=.*)?)$/
const SEPARATORS = new Set(['|', '||', '&', '&&', ';', '\n'])
/** The `)` a subshell leaves on its last word: `(cp a <dir>)`. */
const GROUP_END = /\)+$/

/**
 * True when this segment is a `cp` that provably only READS the locked paths it
 * names: `cp <locked> /tmp/backup/`. Anything unproven stays an edit: another
 * option (`-t` moves the destination, `-l`/`-s` leave a link that writes through),
 * a destination that holds an expansion or is relative to an unknown directory,
 * and one that is, contains or would receive a locked path.
 */
function copiesOut(argv: string[], locked: string[], roots: string[]): boolean {
  if (baseName(argv[0]) !== 'cp') return false
  const words = SEPARATORS.has(argv[argv.length - 1]) ? argv.slice(1, -1) : argv.slice(1)
  const operands: string[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (WRITE_REDIRECT.test(word)) i++
    else if (/^\d*>&[\d-]+$/.test(word) || PLAIN_COPY_FLAG.test(word)) continue
    else if (/^-|^\d*[<>&]/.test(word)) return false
    else operands.push(word)
  }
  const destination = expandHome((operands.pop() ?? '').replace(GROUP_END, ''))
  if (operands.length === 0 || !destination.startsWith('/') || /[$`*?{[]/.test(destination)) return false
  const target = resolve(destination)
  if (locked.some((entry) => entry.startsWith(target === '/' ? target : `${target}/`))) return false
  return ![target, ...operands.map((source) => join(target, basename(source)))]
    .some((path) => matchesConfiguredPath(path, locked, roots, true))
}

/**
 * True when the verb leading `argv` writes a path {@link names} matches.
 *
 * A mutating verb always does; an in-place editor does when its flag is present;
 * a {@link SHAPE_WRITERS} member only in the form that writes (a `rsync`/`scp`
 * DESTINATION, an editor without its read-only switch).
 */
function writesOwnTarget(verb: string, argv: string[], names: (text: string) => boolean): boolean {
  if (MUTATION_VERBS.has(verb)) return true
  if (IN_PLACE_EDITORS.has(verb) && argv.some((f) => IN_PLACE_FLAG.test(f))) return true
  return writesByShape(verb, argv, names)
}

/** True when `argv[i]` starts a writer whose target in this command is a guard path. */
function isMutationWord(argv: string[], i: number, names: (text: string) => boolean): boolean {
  const base = baseName(argv[i] ?? '')
  if (base === undefined) return false
  return writesOwnTarget(base, argv.slice(i), names)
}

/**
 * The write shape of a {@link SHAPE_WRITERS} verb, read from the command it leads
 * (`tail[0]` is the verb itself). Reads are decided here rather than by the verb
 * alone: `rsync --list-only <path> <dir>`, `scp host:<path>
> /tmp/`, `vi -R` and `nano -v` all name a guard path without writing it.
 */
function writesByShape(verb: string, tail: string[], names: (text: string) => boolean): boolean {
  // A `find … -exec CMD … +` tail carries the action terminator, not an operand.
  let end = tail.length
  while (end > 1 && (tail[end - 1] === '+' || tail[end - 1] === ';')) end--
  const words = tail.slice(1, end)
  switch (verb) {
    case 'rsync':
    case 'scp': {
      // The destination is every operand but the FIRST: a guard path in source
      // position is being read out (`rsync --list-only <journal> /tmp/`), while
      // one anywhere after it is where the transfer lands. `--exclude <path>` is
      // covered by the same rule because it would be the first operand.
      const operands = words.filter((w) => !w.startsWith('-'))
      return operands.slice(1).some(names)
    }
    case 'vi':
    case 'vim':
    case 'nano': {
      const readOnly = READ_ONLY_FLAGS[verb] ?? new Set<string>()
      if (words.some((w) => readOnly.has(w))) return false
      return words.some((w) => !w.startsWith('-') && names(w))
    }
    default:
      return false
  }
}

/**
 * The argv index a DESCENDANT command can start at, over exactly the verbs whose
 * grammar is "run what follows me": the exec wrappers the parser deliberately does
 * not unwrap (`nice`, `timeout`, `flock`, `ssh`, `watch`, …) and the opaque ones
 * (`xargs`, `eval`, `exec`). A plain verb — including a mention verb, a real tool
 * the guard does not know (`ag`, `docker`, `my-custom-runner`) — hands nothing over
 * through its own argv, so it gets no range here; a mention verb still hands one
 * over through a `find` action flag.
 */
function descendantStarts(argv: string[], verb: string | undefined): number[] {
  const out: number[] = []
  if (verb !== undefined && (EXEC_WRAPPERS.has(verb) || OPAQUE_VERBS.has(verb))) out.push(0)
  if (verb !== undefined && MENTION_VERBS.has(verb)) {
    for (let i = 0; i < argv.length; i++) {
      if (FIND_ACTION_FLAGS.has(argv[i])) out.push(i + 1)
    }
  }
  return out
}

/**
 * True when the piped input never reaches the command `argv[0]` runs, so the path
 * named upstream cannot be that command's target.
 *
 * `xargs -I{}` (and `-i`/`--replace`) substitutes the input line only where the
 * placeholder appears: `echo <journal> | xargs -I{} rm -rf /tmp/junk` removes
 * `/tmp/junk` and never names the journal, so denying it would be a false deny on
 * an unappealable tier. `eval` and `exec` do not turn stdin into argv at all, so
 * for them the borrowed target is never real either.
 *
 * The test is deliberately the weaker "the placeholder appears ANYWHERE in the
 * command", not "the placeholder is the target": `xargs -I{} rm -rf /tmp/{}` denies,
 * because the path the substitution builds is not the path the pipeline named and
 * the guard does not track operand positions. Weaker here means fail-closed, which
 * is the direction this tier must err in.
 */
function ignoresPipedInput(argv: string[], verb: string): boolean {
  if (verb !== 'xargs') return true
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i] ?? ''
    let placeholder: string | undefined
    if (flag === '-i' || flag === '--replace') placeholder = '{}'
    else if (flag.startsWith('-I')) placeholder = flag.length > 2 ? flag.slice(2) : (argv[i + 1] ?? '')
    else if (flag.startsWith('--replace=')) placeholder = flag.slice('--replace='.length)
    if (placeholder === undefined) continue
    if (placeholder === '') return true
    return !argv.some((word, k) => k !== i && word.includes(placeholder))
  }
  return false
}

/**
 * The parsed segments of every `-c` script this segment hands to a shell: the
 * script token is a command LINE, not an argument, and the tokenizer keeps it as
 * one word. Only a shell (or a wrapper that runs one) can be handed a script, so
 * `gcc -c foo.c` and `tar -c -f x` are not command surfaces.
 */
function scriptSegments(seg: Segment): Segment[] {
  const out: Segment[] = []
  for (let i = 1; i < seg.argv.length - 1; i++) {
    if (!SHELL_COMMAND_FLAG.test(seg.argv[i])) continue
    const runner = baseName(seg.argv[i - 1] ?? '')
    if (runner === undefined || (!SHELL_VERBS.has(runner) && !EXEC_WRAPPERS.has(runner))) continue
    out.push(...parseCommand(seg.argv[i + 1]).flatMap(commandsAfterSyntax))
  }
  return out
}

/** The options of a verb whose first operand is a pattern or program and whose other operands are files. */
interface ReaderOptions {
  /** Short options that take a value which is neither the program nor a file. */
  values: string
  longValues: readonly string[]
  /** Long spellings of `-e`: the program itself, so every operand is a file. */
  program: readonly string[]
}

const GREP_OPTIONS: ReaderOptions = {
  values: 'ABCmdD',
  longValues: [
    '--after-context', '--before-context', '--context', '--max-count', '--directories', '--devices',
    '--include', '--exclude', '--exclude-dir', '--label',
  ],
  program: ['--regexp'],
}

const FILE_READERS = new Map<string, ReaderOptions>([
  ['grep', GREP_OPTIONS],
  ['egrep', GREP_OPTIONS],
  ['fgrep', GREP_OPTIONS],
  ['rg', {
    values: 'ABCmdgtTjMrE',
    longValues: [
      '--after-context', '--before-context', '--context', '--max-count', '--max-depth', '--max-columns',
      '--glob', '--iglob', '--type', '--type-not', '--type-add', '--threads', '--replace', '--encoding', '--sort',
    ],
    program: ['--regexp'],
  }],
  ['sed', { values: 'l', longValues: ['--line-length'], program: ['--expression'] }],
  ['awk', { values: 'Fv', longValues: ['--field-separator', '--assign'], program: ['--source'] }],
])

/**
 * The words that name a file for a {@link FILE_READERS} verb: every operand after
 * the pattern or program, a `-f` program file and a redirection target. An option
 * in no table is read as valueless, which can only turn a mention into an ask.
 *
 * shortcut: a file named inside the program (`sed 'r FILE'`, awk `getline`) is
 * not seen; reading it needs a parser for that language.
 */
function filesRead(words: string[], options: ReaderOptions): string[] {
  const files: string[] = []
  const operands: string[] = []
  let programGiven = false
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (word === '--') {
      operands.push(...words.slice(i + 1))
      break
    }
    if (word === '<<<') {
      i++ // a here-string is text
    } else if (word.startsWith('--')) {
      const cut = word.indexOf('=')
      const name = cut === -1 ? word : word.slice(0, cut)
      const isFile = name === '--file'
      const isProgram = options.program.includes(name)
      if (!isFile && !isProgram && !options.longValues.includes(name)) continue
      const value = cut === -1 ? words[++i] : word.slice(cut + 1)
      programGiven ||= isFile || isProgram
      if (isFile && value !== undefined) files.push(value)
    } else if (word.startsWith('-') && word !== '-') {
      const at = [...word].findIndex((c, k) => k > 0 && (c === 'e' || c === 'f' || options.values.includes(c)))
      if (at === -1) continue
      const value = at + 1 < word.length ? word.slice(at + 1) : words[++i]
      programGiven ||= word[at] === 'e' || word[at] === 'f'
      if (word[at] === 'f' && value !== undefined) files.push(value)
    } else {
      operands.push(word)
    }
  }
  return [...files, ...(programGiven ? operands : operands.slice(1))]
}

/**
 * The `read-secret` decision for ONE parsed segment. Two tables decide it, and
 * both read the segment's own verb:
 *
 * - a {@link FILE_READERS} verb (`grep`, `sed`, `awk`, …) prints the files it is
 *   given, so a protected path is an access as a file operand and a mention in
 *   the pattern or program ({@link filesRead});
 * - any other MENTION verb (`ls`, `printf`, `find`, …) only scans or prints its
 *   arguments, so a protected path in its argv is a mention, never an access;
 * - otherwise the segment's argv must hold BOTH an access verb and a protected
 *   path.
 *
 * The surface is `seg.argv`, never `stripQuoted(command)`. That text-based
 * surface was the 0.2.3 fail-open: it erased a QUOTED protected path before the
 * rule looked, so `cat <path>` asked while `cat "<path>"`, `cp "<path>" /tmp/x`,
 * `curl -T "<path>" …` and `cp /tmp/x "<path>"` were all allowed. The tokenizer
 * already removed the quotes and kept their content, so quoting cannot hide an
 * access from argv.
 *
 * A segment the parser could not resolve (`seg.ambiguous`: an interpreter inline
 * program, an unknown wrapper, an expansion) cannot be proven to be a mention,
 * so a protected path in its argv is an access on its own. That is the intended
 * fail-closed trade-off — `python3 -c "… '<path>' …"` asks again.
 *
 * `seg.heredoc` is never read: a heredoc body is data, not argv, so a body that
 * merely names a protected path stays quiet.
 *
 * The access VERB is read from the segment's command, never from the joined
 * argv: a commit message or a PR body that merely writes the words "do not cat
 * <path>" is text ABOUT the path, and testing the whole surface made it ask.
 * The path detection stays over the argv, so quoting cannot hide a real access.
 */
function isAccess(seg: Segment, secrets: string[], roots: string[] = []): boolean {
  const verb = baseName(seg.verb)
  const namesSecret = (text: string) => isBlockedPath(text) || matchesConfiguredPath(text, secrets, roots)
  const reader = verb === undefined ? undefined : FILE_READERS.get(verb)
  if (reader !== undefined) return filesRead(seg.argv.slice(1), reader).some(namesSecret)
  if (verb !== undefined && MENTION_VERBS.has(verb)) return false
  if (!namesSecret(seg.argv.join(' '))) return false
  return seg.ambiguous || (verb !== undefined && (ACCESS_VERBS.test(verb) || SOURCE_VERBS.has(verb)))
}

/**
 * Classify one tool call into a rule id + default tier.
 *
 * Precision rule: only a real ACCESS is gated. A shell command is judged on its
 * parsed segments' argv (a mention-only verb is never an access, and a heredoc
 * body is data); a non-shell tool is judged on the path it targets, never on its
 * content — a document that *discusses* a protected path, or a write that happens
 * to contain secret-looking text, is not an access.
 *
 * `locked` is the deliberate exception on one count: it is the only deny
 * rule and the spec treats deny as unappealable self-protection. It therefore
 * judges the segment that EDITS a guard path, not only the resolved rule shapes
 * — but it is still scoped to an edit (a mutating verb or a write redirection
 * targeting a guard path), never to a bare mention. A read of the journal must
 * fall through, because the guard's own deny text says "see the guard journal".
 */
export function classifyAll(ctx: ClassifyContext): Verdict[] {
  const { tool, args, cwd, settings } = ctx
  const command = extractCommandText(args)
  const path = extractPathField(args)
  const target = command ?? path ?? tool
  const out: Verdict[] = []
  const roots = settings.roots ?? []
  const touchesGuardConfig = (text: string) => matchesConfiguredPathTarget(text, cwd, settings.locked, roots, true)
  // Parsed once and shared: the tamper check and the rule loop judge the same
  // segments, wrappers already removed.
  const parsed = command !== undefined ? parseCommand(command) : []
  const segs = withHidden(unwrapSegments(parsed))
  // An OPAQUE verb's target may arrive from the segment PIPED into it
  // (`echo <journal> | xargs rm -f`), so the tamper check needs to know whether a
  // guard path was named upstream AND carried here. The parser keeps the operator
  // as the previous segment's last token, so `&&`/`;`/`||` cannot borrow a path.
  const namesGuardPath = (text: string) => matchesConfiguredPath(text, settings.locked, roots, true)
  const locked: LockedPaths = { names: namesGuardPath, holds: (path) => holdsLocked(path, settings.locked) }
  const pipedFromGuardPath = (list: Segment[], i: number) => {
    // Walk LEFT while the chain is still one pipeline: the operator carrying a
    // segment's stdout is kept as its last argv token, so the first segment in that
    // chain to name a guard path proves the path reaches this one — however many
    // pass-through commands (`tee`, `grep`, `sort`) sit between them.
    for (let k = i - 1; k >= 0; k--) {
      const prev = list[k]
      if (prev === undefined || prev.argv[prev.argv.length - 1] !== '|') return false
      if (prev.argv.some(namesGuardPath)) return true
    }
    return false
  }

  const editsLocked = (parts: Segment[], start: string | undefined): boolean => {
    const list = unwrapSegments(parts)
    const dirs = commandDirs(parts, start, (seg) => unwrapSegments([seg]))
    return list.some((seg, i) => {
      const runs = commandsAfterSyntax(seg)
      const runDirs = commandDirs(runs, dirs[i])
      return runs.some((written, k) => {
        const run = fromDir(written, runDirs[k])
        return copiesOut(run.argv, settings.locked, roots)
          ? redirectsInto(run.argv, namesGuardPath)
          : mutatesGuardPath(run, locked, runDirs[k], pipedFromGuardPath(list, i))
      }) || substitutedCommands(seg).some((body) => editsLocked(parseCommand(body), dirs[i]))
    })
  }

  // locked — highest priority, never approvable, scoped to EDITS (above).
  if (WRITE_FILE_TOOLS.has(tool) && path && touchesGuardConfig(path)) {
    out.push({ ruleId: 'locked', tier: 'deny', target, detail: { reason: 'guard configuration write' } })
  }
  if (editsLocked(parsed, cwd)) {
    out.push({ ruleId: 'locked', tier: 'deny', target, detail: { reason: 'guard configuration access' } })
  }

  if (FILE_TOOLS.has(tool)) {
    if (path && (isBlockedPath(path) || matchesConfiguredPathTarget(path, cwd, settings.secrets, roots))) {
      out.push({ ruleId: 'read-secret', tier: 'ask', target: path })
    }
    if (WRITE_FILE_TOOLS.has(tool) && path && cwd
      && isOutsideCwd(path, cwd) && !isExemptWritePath(path, cwd)) {
      out.push({ ruleId: 'write-outside', tier: 'ask', target: path })
    }
    // Tool content is never scanned — an analysis/write call is not an access.
    return out
  }

  if (command) {
    // Protected operations are resolved from parsed segments, never from a
    // regex over the raw text: the parser sees past value-taking global options
    // (`git -C <dir> push …`, `npm -w <name> publish`) and wrappers
    // (`bash -c …`), which is where the raw matchers lost them.
    for (const seg of segs) {
      if (isAccess(seg, settings.secrets, roots)) {
        out.push({ ruleId: 'read-secret', tier: 'ask', target: command })
      }
    }
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i]
      // Ambiguity escalates first: a segment the parser could not resolve is
      // asked about whenever its own raw text names a verb the rules resolve.
      if (seg.ambiguous) {
        const escalated = ambiguousVerdicts(seg, command)
        if (escalated.length > 0) {
          out.push(...escalated)
          continue
        }
      }
      if (isRemoteExecPair(segs, i)) {
        out.push({ ruleId: 'run-remote', tier: 'ask', target: command })
      }
      if (isGhPrMerge(seg)) {
        out.push({ ruleId: 'merge', tier: 'log', target: command })
      }
      if (namesGhStatement(seg, RAW_GH_RELEASE)) {
        out.push({ ruleId: 'release', tier: 'ask', target: command })
      }
      if (deletesProtectedBranchProtection(seg, settings.branches)) {
        out.push({ ruleId: 'unprotect-branch', tier: 'ask', target: command })
      }
      if (baseName(seg.verb) === 'git' && isPushSegment(seg)) {
        // The repo the push actually runs in: `cd <dir>` / `git -C <dir>` when the
        // command names one, the session cwd otherwise, undefined when unreadable.
        const pushes = classifyPush(seg, command, ctx, ctx.dirs ? ctx.dirs[i] : getCommandWorkingDir(command, cwd))
        out.push(...pushes)
        // An ambiguous segment cannot be proven to push a safe refspec, so it
        // is answered like an unprovable branch: ask, never allow.
        if (seg.ambiguous && pushes.length === 0) out.push({ ruleId: 'push-protected', tier: 'ask', target: command })
      }
      const publish = classifyPublish(seg, command)
      if (publish) out.push(publish)
    }
    // Once per command, and outside the loop: an ambiguous segment leaves it early.
    const reached = segs.flatMap((seg) => reachedCommands(seg))
    // Data loss first: `terraform apply -destroy` is both, and the first verdict names the question.
    if (reached.some(destroysData)) out.push({ ruleId: 'destroy-data', tier: 'ask', target: command })
    if (reached.some(isDeploy)) out.push({ ruleId: 'deploy', tier: 'ask', target: command })
  }

  return out
}

export function classify(ctx: ClassifyContext): Verdict {
  return classifyAll(ctx)[0] ?? ALLOW(extractCommandText(ctx.args) ?? extractPathField(ctx.args) ?? ctx.tool)
}
