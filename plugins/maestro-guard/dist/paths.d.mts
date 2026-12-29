export declare function expandHome(p: string): string;
/**
 * The paths the guard blocks unconditionally, in the order the legacy
 * `sandbox.ts` already used, so callers may index them positionally (see
 * `tests/guard/paths.test.ts`):
 *
 * 1. the DSH-private auth file, under the DSH home (explicit argument, else
 *    `$DSH_HOME`, else the user home's DSH directory);
 * 2. the tunnel credential directory, under the USER home — exactly what
 *    `sandbox.ts` hard-codes with `join(homedir(), ...)`. It is NOT a child of
 *    the DSH home and stays under the user home even when a `dshHome` is given.
 *
 * The guard's own configuration is deliberately NOT part of this list: it is
 * protected by the stricter `locked` deny rule, which reads
 * `guardConfigPaths()` directly.
 */
export declare function defaultProtectedPaths(dshHome?: string): string[];
/**
 * The guard's own configuration files. A write to any of them is a tamper
 * attempt (`locked`, tier `deny`) — the classifier compares the raw
 * command text and the tool's path field against this list.
 *
 * Four families, all of them things whose edit silently changes what runs or
 * erases what already ran:
 *
 * 1. `settings.json` — the `domains.guard` document itself;
 * 2. `profiles/web/cordis.patch.yml` — the row patch that configures the guard;
 * 3. `profiles/web/package.json` — the profile manifest that actually MOUNTS the
 *    guard (`@ddtcorex/dsh-maestro-guard` sits in its `dependencies` as a
 *    `link:`); the `cordis.patch.yml` beside it is a different file, and
 *    rewriting either one redirects or disables the guard on the next boot;
 * 4. the shared journal, its lock, and the legacy ticket file beside the old
 *    DSH journal, because the spec's deny tier covers an attempt to truncate or
 *    remove the guard's own audit trail — an unlogged decision is not a lesser
 *    tamper.
 */
export declare function guardConfigPaths(dshHome?: string, env?: NodeJS.ProcessEnv): string[];
/**
 * Every spelling a shell command can use for one absolute path: the path itself
 * plus its `~`, `$HOME` and `${HOME}` forms. The home prefix is replaced by a
 * marker only when the path actually carries one of the candidate homes, so an
 * unrelated absolute path is returned unchanged.
 *
 * The candidates are the real `homedir()` and the parent of the resolved DSH
 * home. Both are needed: in production they are the same directory (`~/.dsh`),
 * while a caller that passes its own `dshHome` (tests, an unusual `$DSH_HOME`)
 * still gets the spelling its own layout implies.
 *
 * This exists because the deny tier only knew the ABSOLUTE spelling and a
 * command that reached the guard config through `~`/`$HOME` walked past it.
 */
export declare function pathSpellings(p: string, dshHome?: string): string[];
/** Spellings of one configured path: absolute, ~ forms, and relative to each root (or to the entry's own folder). */
export declare function configuredSpellings(entry: string, roots?: string[]): string[];
/**
 * True when `text` names one of the configured paths on a whole path segment:
 * `.env.production` does not match `.env.production.example`. With `rooted`, an
 * entry of one repository does not match the same name in another folder.
 */
export declare function matchesConfiguredPath(text: string, entries: string[], roots?: string[], rooted?: boolean): boolean;
/** True when a file tool's target resolves to, or inside, one of the configured paths. */
export declare function matchesConfiguredPathTarget(target: string, cwd: string | undefined, entries: string[], roots?: string[], rooted?: boolean): boolean;
/**
 * True if path points to a blocked credential / secret location.
 * Covers: the DSH auth file (any expansion), the tunnel auth dir, the registry
 * token name, and the auth-file name as a substring.
 * `protectedPaths` are additional paths from config — merged with the
 * always-blocked names by the caller. The always-blocked substrings stay blocked
 * even when that list is empty.
 */
export declare function isBlockedPath(input: string, protectedPaths?: string[]): boolean;
/**
 * True if target path is outside cwd (strict containment).
 * Relative targets resolve against cwd (the calling agent's session cwd),
 * matching how maestro file tools resolve them — resolving against the host
 * process.cwd() instead false-positives every worktree-relative read
 * (review sessions read /tmp worktrees while the host runs elsewhere).
 */
export declare function isOutsideCwd(target: string, cwd: string): boolean;
/**
 * True for reads of the DSH runtime spill dir (`$TMPDIR/dsh-spill-*`).
 * The spill policy persists oversized tool results there and instructs the
 * model to read them back via read tools — blocking those reads breaks the
 * foundation's own retrieval flow (tickets g-dd0d1679/g-716cd436/g-d77f0144).
 * Read-only: only read tools consult this; writes stay cwd-contained.
 * The random dir suffix makes cross-session spills unguessable, and the
 * runtime only ever discloses an agent's own spill paths to it.
 *
 * `base` is the directory a RELATIVE target resolves against, and it must be
 * the same base `isOutsideCwd`/`isWithinTempDir` use — the session cwd. The
 * default (`process.cwd()`) is kept for callers that only pass absolute targets,
 * but resolving against the host cwd while the containment test resolves against
 * the session cwd lets the two disagree: a relative path that escapes the
 * session cwd could then be exempted purely because of where the host happens
 * to run. `classify` therefore always passes the session cwd.
 */
export declare function isRuntimeSpillPath(target: string, base?: string): boolean;
/**
 * True when target resolves inside the OS temp dir (`os.tmpdir()`).
 * Scratch work is deliberately exempt from the outside-cwd write gate: a
 * temporary deliverable (`/tmp/x.md`, `$TMPDIR/...`) is not a filesystem
 * escape, and gating it would re-introduce the false-positive class the
 * outside-cwd rule exists to remove. Resolution reuses the module's
 * expandHome/resolve helpers, and containment is checked with a trailing
 * separator so `/tmpfoo` never matches a temp dir of `/tmp`.
 *
 * `base` is the directory a RELATIVE target resolves against, and it must be
 * the same base `isOutsideCwd` uses — the session cwd.
 */
export declare function isWithinTempDir(target: string, base?: string): boolean;
