---
name: maestro-verify-loop
description: Use when a change needs a verification loop, either gated or full mode, with fix rounds kept or discarded against a baseline and a merge decision. Not for a single check run once, and not for a merge the owner asked to do by hand.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Verification loop

The mechanics live in a CLI next to this file: `scripts/loop.mjs` in the folder of this SKILL.md. It needs Node and nothing else; mutation testing also needs the project's own mutation tool installed. Every command prints one JSON object. You bring judgment; the CLI brings config, checks, change class, floors and the run log.

## Which checks run

`resolve` reads `.maestro/loop.json`. When that file has no `checks` key, the checks come from the project's `.maestro/guard.json` `verify` list — the same list the guard push gate runs. An explicit `checks` (including `[]` or `"ci"`) always wins. An invalid `verify`, or a `.maestro/guard.json` that is not tracked by git, is an error and the loop stays gated.

## When not to use

- A single check: run the project's command directly.
- The owner asked to merge by hand: present the command and stop.
- No shell or no Node on this host: say so, the loop stays gated.

## Fallback

If you cannot tell the folder of this SKILL.md, the script is missing, or a command returns `reasons: ["error"]`, the loop stays gated. Say which command failed and why, then continue as a gated loop: run the project's checks yourself, show the output, and stop at the merge.

## Steps

Run every command from the repository root as `node <folder>/scripts/loop.mjs <command>`. The CLI judges commits only: an uncommitted change is an error, so commit or stash first. `<base>` is the branch the change will merge into, for example `origin/master`.

1. `resolve`. State the effective mode in one line, and any `rejected` escalation. In full mode, write the task's promises before changing anything: a JSON file `{"promises": [{"text": "...", "check": "<a command the gate runs>"}, {"text": "...", "runbook": "<runbook folder>", "feature": "<feature file name>"}]}` outside the repository. The feature file must be tracked by git. Each promise says what done means in a form the loop can point at.
2. Before changing anything: `gate --baseline --base <base>`, adding `--promises <file>` in full mode. That registers the promises; `decide` refuses a promises file that differs from the registered one, so promises are never rewritten after the results are in. A check already red here does not block the change.
3. Make the change, commit it on your own feature branch, then `gate --base <base>`. Read `newRed`, `notDerivable` and `reasons`.
4. Red in full mode: fix, commit, then `gate --round <n> --base <base>`. On `discard`, reset your own feature branch to `returnTo` and try a different fix. Never edit an existing test, CI file, loop config or instruction file to get green: the CLI discards that round. When rounds run out, stop and report. In gated mode, show the red output and stop.
5. A change to production code: `mutate --base <base>`. A surviving mutant on a changed line means the tests do not catch that line breaking; add a test that kills it, commit, and run the gate and `mutate` again. A survivor that no test can kill (an equivalent mutant: it behaves the same) gets the mutation tool's disable comment on that line with the reason, for example `// Stryker disable next-line all: <why it is equivalent>`. The CLI lists every ignored mutant on a changed line and keeps the change gated, so a human reads the reason; never use the comment to silence a mutant a test could kill.
6. `decide --base <base>`, adding `--promises <file>` in full mode. Read `promiseGaps`. On `merge`, merge with the project's usual command. On `gated`, present the exact merge command and wait for approval. On `stop`, report the reasons and do nothing else.

## Runbooks

Before driving the app with a project runbook (`.maestro/verification/<app>/SKILL.md`), run `stale <runbook>` with its path from the repository root. When it is stale, or when the runbook's Doctor check fails, refresh the runbook with `maestro-project-verifier` before trusting it.

## Judgment the CLI cannot make

A one way door, such as a data migration, a delete of stored data, a release, a deploy or a credential change, is your call. It can only tighten the verdict: treat `merge` as `gated`, or `gated` as `stop`. Never loosen one.

## For the owner

`queue` lists the merges waiting for the owner's review. `report` prints runs, verdicts, kept and discarded rounds, labelled defects and `eligible` (20 labelled, no defect) per repository and change class. `label <id> ok` or `label <id> defect:<slug>` records the owner's review of a queued merge; only a label typed in a terminal counts, so an agent never labels. Auto merge is granted only by the owner, per repository and change class, in the private user config.

## Output

One decision record: mode, baseline result, rounds kept and discarded, final gate, the decide verdict with its reasons, and what you did. No message text and no config contents.
