---
name: maestro-verify-loop
description: Use when a change needs a verification loop with configurable gated or full auto modes, including merge decisions and sampling review. Not for a single check, and not for a project that has no gate commands defined.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Verification loop

Run one verification loop for the change in front of you. The loop has two modes. Gated stops at each approval gate. Full auto runs the gates and proofs, fixes red results with one fresh verifier agent, and may auto merge only under the floors below. The agent still decides; this skill does not override a project rule.

## When not to use

- A single check with no loop: run the project's command directly.
- No gate commands defined in the project config: ask for them first.
- A task that needs an irreversible deploy: stop and ask.

## Config

Read two files with your file read tool.

- User scope: `~/.config/maestro/loop.json`, private. It is the ceiling.
- Project scope: `<repo>/maestro-loop.json`, committed, generic values only. It may tighten the user scope, never raise it.

Keys: `mode` as gated or full, `autoMerge`, `autoMergeRepos`, `floors` with `clientPathPatterns`, `productionHosts` and `oneWayDoor`, `maxFixRounds`, `verifierAgents`, `samplingReview`, `surface`, `checks`. Missing file means defaults: gated, no auto merge, empty allowlist.

Precedence is defaults, then user, then project. A rejected escalation is reported in the loop output, not silently ignored. Never read or print a config value that is not one of these keys.

## Steps

1. State one line: which mode you are in and which config files you read.
2. Run each command in `checks` with your shell tool. Record the command and its real output. A command you cannot run is reported by name, not skipped.
3. Run the mutation proof for each assertion the change touches. A check that has never failed on a known defect is not a check. Use the proof mechanism the project already has; do not invent a second one.
4. If a check is red in full mode, spawn one fresh verifier agent using your harness delegation tool. Retry at most `maxFixRounds`, never more than `verifierAgents` at once. In gated mode, stop and show the red output.
5. Decide the merge. Gated mode stops at the approval gate and presents the exact command. Full mode may auto merge only when the repo is in `autoMergeRepos`, `autoMerge` is true, the target branch is allowed by the floors, the project instructions do not forbid it, all floors pass, and every gate and proof is green.
6. After an auto merge, write the sampling review artifact named by `samplingReview`, keyed by commit SHA, with gate output and proof lines. Report the path.

## Floors that force gated mode or a stop

The working directory matches a client path pattern. The message names a production host. The operation is a one way door, including a deploy. No mutation proof exists. A runbook is required by `surface` but absent. A gate command failed or could not run. The repo is not on `autoMergeRepos`. The project instructions forbid an unattended merge. Any floor hit is reported by name.

## Output

Emit one decision record: mode, floors hit, agents spawned, gates run, merge choice, sampling review path. Never include message text or config contents.
