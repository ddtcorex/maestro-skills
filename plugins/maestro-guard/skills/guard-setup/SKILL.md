---
name: guard-setup
description: Use when configuring or inspecting the shared tool guard policy, adding a verification step, locking a file, or adding a private word to the scan.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Guard setup

One guard policy and one engine cover every agent surface: Claude Code, claude-go, OpenCode, Codex, Antigravity and the harness row served by this plugin. The guard is a pre-call hook: it judges every rule the call matches, takes the strictest level, and denies, asks, logs or allows the call.

## Two files, seven keys

The owner's file is `~/.config/maestro/guard.json` (`XDG_CONFIG_HOME`). The project's file is `.maestro/guard.json` at the repository root, tracked by git (an untracked one is reported and ignored). Both are optional; a missing file leaves the defaults in force.

| Key | Question it answers | Project file | Owner's file | Default |
|---|---|---|---|---|
| `branches` | Which branches are protected? | yes | yes | `master`, `main` |
| `secrets` | Which extra paths hold credentials? Reading them asks too | yes | yes | built-in list per agent |
| `locked` | Which files may an agent read but never change? | yes | yes | the guard's own files |
| `rules` | What happens when a rule matches? | stricter only | yes | table below |
| `verify` | Which commands must pass before a push? | yes, a list | yes, a list per remote | none |
| `journalDays` | How many days of decisions are kept? `0` turns the journal off | no | yes | 30 |
| `blacklist` | Which private words must not reach a public repository? | no | yes | none |

Minimal project file, all keys optional:

```json
{
  "branches": ["develop", "staging"],
  "secrets": ["config/keys.json"],
  "locked": [".env.production"],
  "rules": { "merge": "ask" },
  "verify": ["make test", "make build"]
}
```

Paths in `secrets` and `locked` are relative to the repository root in a project file; `~` works in both files; a directory covers what is in it. Matching is on whole path segments, so `.env.production` does not match `.env.production.example`. A project's `locked` entry covers that path only, not the same name in another folder; a `secrets` entry also asks for the same name elsewhere in the repository.

## Rules and levels

Levels are `allow < log < ask < deny`. `log` allows the call and records it in the journal.

| Rule | Matches | Default |
|---|---|---|
| `push-protected` | push to a protected branch | `ask` |
| `push-force` | force push | `ask` |
| `push-unverified` | push of code without a passing verification receipt | `deny` |
| `merge` | `gh pr merge` | `log` |
| `release` | push of a version tag, `gh release create` | `ask` |
| `publish` | `npm publish` and the like | `ask` |
| `unprotect-branch` | removing GitHub branch protection | `ask` |
| `read-secret` | access to a credential path | `ask` |
| `write-outside` | a file tool writing outside the working directory | `ask` |
| `run-remote` | running a downloaded script piped to a shell | `ask` |
| `deploy` | `govard deploy`, `dep deploy` and their `rollback`, `kubectl apply`, `helm install`, `helm upgrade`, `terraform apply`; not their read-only commands, dry runs or a sandbox | `ask` |
| `destroy-data` | removing Docker volumes, `DROP` or `TRUNCATE` in a database client, a recursive `rm` over ssh, `govard project delete`, `kubectl delete`, `helm uninstall`, `terraform destroy` | `ask` |

An unattended run cannot answer, so it is refused wherever a rule asks. `deploy` and `destroy-data` read the command an agent types: a deploy inside a script, SQL or a script from a file or a pipe, and a deploy started by CI are not seen. A file written over ssh is asked about when its text holds such a command. Another hook that asks about the same command does not replace these rules, and both may ask.

Changing a `locked` path is always `deny` and is not a rule; no setting lowers it. A publish dry run stays `log` even when `publish` is `ask`. Every rule a command matches is evaluated and the strictest level wins; the message names every rule at that level.

## How the two files combine

- `branches`, `secrets` and `locked` add up. Nothing removes an entry.
- `rules`: the owner's file sets any level. A project file can only be stricter.
- `verify`: both lists must pass, the project's first. The owner's file adds steps for one repository and cannot remove a project's step.
- `journalDays` and `blacklist` belong to the machine. In a project file they are reported and ignored.

A command's project file is the one of the repository the command works on (`git -C`, `cd` or `pushd`), not of the session directory. Every mistake is reported the same way: an unknown key, an unknown rule (the 6.4.0 names point to the new one) or a bad value is ignored, the rest still applies, and the first problem appears at the end of every ask or deny. An invalid `verify` denies the push instead of being ignored, and an owner's file that is not valid JSON denies every push until it is fixed.

## Set up verification for a repository

With `verify` set, an agent cannot push a commit until those commands passed on exactly that content. Without it, nothing is checked.

1. **Choose the commands.** Each one runs from the repository root with `sh -c`, must exit with 0 only on a pass, and must not change a tracked file. Put the fast ones first: the run stops at the first failure. If the project has an end to end check that is one command, add it.

2. **Choose the file.**

   | Situation | File |
   |---|---|
   | The commands work for everyone who clones the repository | `.maestro/guard.json` in the repository, committed |
   | The repository must not carry agent files, or a command needs something only this machine has | the owner's file |

   The project form is the list shown above. The owner's form names the repository by its remote:

   ```json
   {
     "verify": {
       "git.example.com/group/app": ["make test", "~/e2e/app/run.sh"]
     }
   }
   ```

   The key is `host/path`. `git@host:path.git`, `ssh://` and `https://` addresses mean the same repository. The entry applies to every clone on this machine that has such a remote, and to no other repository. An agent cannot edit the owner's file, because the guard locks it: the owner writes it by hand.

3. **Check that it is read.** In the repository, `maestro-guard show` must list the commands under `verify`, name the source (`project` or `user`) and print `(none)` under `problems`.

4. **Check that it blocks.** Before the first run this must answer `"tier":"deny"` with `push-unverified`:

   ```bash
   maestro-guard check --input '{"tool":"bash","args":{"command":"git push origin my-branch"},"cwd":"/path/to/repo"}'
   ```

5. **Verify, then push.** Commit first, then run `maestro-guard verify`. The same check now answers `allow`.

Prove the commands once on code that is known to be broken: `verify` must fail there. A check that never failed proves nothing.

| Message | Meaning | What to do |
|---|---|---|
| `run: cd ... && maestro-guard verify` | This content has no pass | Run it. An amended or rebased commit with other content needs a new run |
| `working tree is not clean` | There are uncommitted or untracked files | Commit, or remove them |
| `verify setting is invalid` | One of the two files has a mistake; the message names it | Fix that file |
| `the command changes git state before the push` | A commit or switch is on the same line as the push | Run the push as its own command |
| `verify steps changed or removed` | The branch changes the project's own list | The owner decides |

The pass is stored in the clone's git directory, so another clone needs its own run.

## Commands

The `maestro-guard` CLI ships with this package (`@ddtcorex/maestro-skills`).

```bash
maestro-guard show [--json]        # effective config, source per field, every problem
maestro-guard check --input -      # evaluate one { tool, args, cwd } call
maestro-guard verify [--status]    # run the verify steps of both files, or report whether HEAD has a pass
maestro-guard blacklist [--config <file>] [--staged] [--suggest]
```

`verify` refuses a dirty tree (untracked files included; ignored files are fine), runs the steps in order from the repository root, stops at the first failure, prints a line when each step starts and one with its time when it ends, keeps the full output in `<git common dir>/maestro-verify/last.log` and on success writes a receipt keyed by `HEAD^{tree}`. A step that changes a tracked file or moves `HEAD` fails the run; a step that outlives 30 minutes is killed. The newest 50 receipts are kept, and every worktree of the repository shares them. `verify --status` reports whether `HEAD` has a pass and exits 1 when it has none. The steps can take minutes: run `verify` in the background when the agent's shell has a shorter time limit.

`blacklist` takes its words only from the owner's `blacklist`. With no words it exits 1 and says where to add them. Without `--config` it scans the tracked files of the current repository.

## Codex

```bash
codex plugin marketplace add ddtcorex/maestro-skills
codex plugin add maestro-guard@ddtcorex
```

To update, run `codex plugin marketplace upgrade ddtcorex`, then `codex plugin add maestro-guard@ddtcorex` again.

Nothing is checked until the hook is trusted: open Codex, type `/hooks` and trust maestro-guard. Do it again after each update, because Codex silently skips a new or changed hook.

Codex limits:

- Codex cannot ask, so an `ask` rule blocks the call. Run it yourself in a terminal, or lower the rule in the owner's file.
- Only shell commands and `apply_patch` are checked. Hosted tools such as web search, and MCP tools, are not covered.
- Text typed into a shell that is already running is not checked: the guard sees the command that opened it, nothing after.
- A project's own `.codex/config.toml` can turn hooks off for that project. The guard blocks an agent that writes it, but a repository that already ships one runs unguarded: read it before you trust the project.
- A hook that crashes before answering, or times out, lets the command run.
- `node` must be on the `PATH` Codex starts with, or nothing is checked.

## Antigravity

Load the plugin from `~/.gemini/config/plugins.json`:

```
{"entries":[{"path":"<path to plugins/maestro-guard>"}]}
```

The plugin loads its root `hooks.json` for `run_command`, `read_file`, `write_file` and `edit_file`. `ask` becomes `force_ask`, so an interactive session asks and `agy -p` denies; a call the guard has no objection to answers `{}`, never `allow`. The `antigravity` surface treats `~/.config/antigravity` as a secret and locks `~/.gemini/config/{plugins.json,hooks.json,config.json,plugins}` plus a project's `.agents/hooks.json`, `.agents/plugins.json` and `.agents/plugins`.

Antigravity limits:

- Only `run_command`, `read_file`, `write_file` and `edit_file` are checked. Text typed into a running command and MCP tools are not checked.
- A missing `node` on `PATH`, a hook that crashes or a hook that times out lets the call run.
- `agy --dangerously-skip-permissions` approves `force_ask` by itself, so a rule that asks no longer stops the call: a push to `master` went through on 1.6.2. A rule that denies still blocks. Raise a rule to `deny` in the guard config when it must hold in that mode.
- A project's `.agents/hooks.json` can turn hooks off; the guard blocks an agent that writes it, but a repository that already ships one runs unguarded.

## Limits

- `write-outside` covers the file tools only. `echo x > /etc/x` in a shell command is not caught.
- The guard sees agent tool calls only. What a human types in a terminal is not gated.
- A push from a directory the guard cannot read (`cd "$D"`, `cd -`, `popd`) is denied when the session's repository, or one the command names, sets `verify`. With no such repository in sight nothing is raised, because the guard cannot know where the push runs: name the repository with `git -C <path>`.
- A repository without `verify` in either file is pushed without any check.
- `maestro-verify-loop` reads the project file only, so it does not run the owner's steps.
- `locked` and `read-secret` in a shell command are best effort: the guard reads the command, not the disk.
- `read-secret` sees a file that `grep`, `rg`, `sed` or `awk` is given, not one named inside the program (`sed 'r FILE'`), and not one that `sort`, `jq` or `uniq` prints.
- `cp` out of a `locked` path is a read only when the destination holds no variable, glob or locked path and its directory is known. Any other `cp` that names a locked path is denied.
- `locked` follows `cd`, `$(...)`, backticks and `( ... )`, and denies `rm -r` or `mv` of a directory above a locked path. A `cd` in a branch that may not run is taken as run; after `cd -`, `popd` or a `cd` into a variable the directory is unknown and a relative path is not matched.
- A copy or a download into a directory is matched by the names written in the command. A glob or a copied directory's contents (`cp /tmp/x/* ~/.claude/`, `cp -r /tmp/x/. ~/.claude/`) is allowed on purpose: the command does not say which files land there, and nobody can approve a `locked` deny. A name the server chooses (`curl -J`, a redirect) is not seen either.
- Not caught on a directory above a `locked` path: `find -delete`, `rsync --delete`, a recursive `chmod` or `chown`, and removing the folder of a path that is locked in every repository (`.git`, `.agents`).
- Each agent surface locks its own files on top of the policy (its settings, its plugin directory). `maestro-guard check` loads the policy without a surface, so it can allow a command that the hook denies.
- A receipt is a record, not a signature: the guard stops forgetting and shortcuts, it is not a sandbox.

## Verify a change

Run `maestro-guard show` after editing either file: every field shows its effective value and the layer it came from, and every ignored or retired key appears as a problem. Use `maestro-guard check` with a representative tool call to confirm the level before relying on it.
