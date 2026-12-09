---
name: maestro-verify-loop
description: Use when a change needs a verification loop, either gated or full mode, with fix rounds kept or discarded against a baseline and a merge decision. Not for a single check run once, and not for a merge the owner asked to do by hand.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Verification loop

The mechanics live in a CLI next to this file: `scripts/loop.mjs` in the folder of this SKILL.md. It needs Node and nothing else. Every command prints one JSON object. You bring judgment; the CLI brings config, checks, change class, floors and the run log.

## When not to use

- A single check: run the project's command directly.
- The owner asked to merge by hand: present the command and stop.
- No shell or no Node on this host: say so, the loop stays gated.

## Fallback

If you cannot tell the folder of this SKILL.md, the script is missing, or a command returns `reasons: ["error"]`, the loop stays gated. Say which command failed and why, then continue as a gated loop: run the project's checks yourself, show the output, and stop at the merge.

## Steps

Run every command from the repository root as `node <folder>/scripts/loop.mjs <command>`. The CLI judges commits only: an uncommitted change is an error, so commit or stash first. `<base>` is the branch the change will merge into, for example `origin/master`.

1. `resolve`. State the effective mode in one line, and any `rejected` escalation.
2. Before changing anything: `gate --baseline --base <base>`. A check already red here does not block the change.
3. Make the change, commit it on your own feature branch, then `gate --base <base>`. Read `newRed`, `notDerivable` and `reasons`.
4. Red in full mode: fix, commit, then `gate --round <n> --base <base>`. On `discard`, reset your own feature branch to `returnTo` and try a different fix. Never edit an existing test, CI file, loop config or instruction file to get green: the CLI discards that round. When rounds run out, stop and report. In gated mode, show the red output and stop.
5. `decide --base <base>`. On `merge`, merge with the project's usual command. On `gated`, present the exact merge command and wait for approval. On `stop`, report the reasons and do nothing else.

## Judgment the CLI cannot make

A one way door, such as a data migration, a delete of stored data, a release, a deploy or a credential change, is your call. It can only tighten the verdict: treat `merge` as `gated`, or `gated` as `stop`. Never loosen one.

## For the owner

`report` prints runs, verdicts, kept and discarded rounds, and labelled defects per repository and change class. `label <id> ok` or `label <id> defect:<slug>` records the owner's review of a queued merge. Auto merge is granted only by the owner, per repository and change class, in the private user config.

## Output

One decision record: mode, baseline result, rounds kept and discarded, final gate, the decide verdict with its reasons, and what you did. No message text and no config contents.
