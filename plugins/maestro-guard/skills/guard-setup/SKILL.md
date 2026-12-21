---
name: guard-setup
description: Use when configuring, inspecting or migrating the shared tool guard policy in the user file or a project file, or when adding a blacklist pattern to the scan.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Guard setup

One guard policy and one engine cover every agent surface: Claude Code, claude-go, OpenCode and the harness row served by this plugin. The guard is a pre-call hook: it denies, asks or journals a tool call that pushes to a protected branch, forces a push, tags or publishes a release, reads a credential path or writes outside the working directory.

## Two files, two scopes

| Scope | Path | Owner | Tracked |
|---|---|---|---|
| User | `~/.config/maestro/guard.json` (`XDG_CONFIG_HOME`) | the owner of the machine | no |
| Project | `.maestro/guard.json` at the git root of the session | the repository | yes (an untracked one is a reported problem) |

Both are optional. A missing, unreadable or unparseable file leaves the built-in defaults in force; it never turns a rule off.

## Schema

```json
{
  "rules": { "secret.access": "ask", "git.push.protected": "ask" },
  "protectedBranches": ["master", "main"],
  "protectedPaths": ["~/.config/example/auth.json"],
  "guardPaths": ["~/.config/example/guard.json"],
  "journal": { "enabled": true, "retainDays": 30, "retainFiles": 14, "allowCounters": true },
  "workingDirContainment": { "enabled": true, "spillReads": true },
  "blacklist": { "patterns": [], "placeholders": {} }
}
```

Rules carry a tier: `allow < journal < ask < deny`. Default tiers: `git.push.protected`, `git.tag.release`, `git.push.force`, `gh.release.create`, `gh.protection.delete`, `pkg.publish`, `secret.access`, `fs.write.outside`, `net.exec.remote` are `ask`; `git.merge.protected` is `journal`; `guard.tamper` is `deny`. A classify-level `deny` cannot be lowered by configuration. The retired key `cwdContainment` is rejected with a message naming `workingDirContainment`.

## Merge table

Built-in defaults, then the user file, then the project file. Neither layer replaces the other whole.

| Field | User layer | Project layer |
|---|---|---|
| `rules` | may raise or lower a built-in tier | may only raise above the user's effective tier; a lower value is ignored and reported |
| `protectedBranches`, `protectedPaths`, `guardPaths` | union with defaults | union; no layer can remove an entry |
| `workingDirContainment.enabled`, `spillReads`, `journal.enabled` | may turn a default protection off | may only turn one on; `false` is ignored and reported |
| `journal.retainDays`, `retainFiles`, `allowCounters` | accepted | rejected with a problem |
| `blacklist` | accepted, user only | rejected with a problem: private words never enter a tracked file |

Unknown keys and wrong types are dropped per key with a message, while the valid keys in the same file still apply. Never weaken a user tier from a project file: the project layer can only tighten.

## Commands

The `maestro-guard` CLI ships with this package (`@ddtcorex/maestro-skills`).

```bash
maestro-guard show [--json]       # effective config, source per field, every problem
maestro-guard check --input -     # evaluate one { tool, args, cwd } call, prints tier, ruleId, reason, target
maestro-guard migrate             # write the user file from the previous agent harness store
maestro-guard blacklist --config <file> [--staged] [--suggest] [--patterns-file <file>]
```

`migrate` reads the previous settings store once, preserves the branch list, tier overrides, flags and blacklist patterns and placeholders, drops null tiers and the stale key, and refuses to overwrite an existing user file without `--force`. Run it once by hand, never from a hook.

`blacklist` scans the public checkouts for private words from the user config `blacklist.patterns`, falling back to `--patterns-file`. The scan is user-scope only: never put private words in the project file. It exits 1 on a hit and keeps the caller's report format.

## Verify a change

Run `maestro-guard show` after editing either file: every field shows its effective value and the layer it came from, and a lowering or a user-only attempt in the project file appears as a problem. Use `maestro-guard check` with a representative tool call to confirm the tier before relying on it.
