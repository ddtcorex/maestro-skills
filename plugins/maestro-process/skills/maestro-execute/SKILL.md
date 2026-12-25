---
name: maestro-execute
description: Use when an approved plan with several tasks is to be implemented in this session by you, inline, task by task. Not for a single task, not without a plan, and not when the user wants a separate agent for each task.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Executing plans

Execute the plan yourself, in this session: no implementer agent per task, no reviewer per task, one fresh-context review of the whole branch at the end. The plan already did the thinking: follow it exactly, prove each step with a test you watched fail and then pass, and leave a record that survives your own forgetting.

## When not to use

- One task: do it test-first, no ceremony.
- No plan yet: use `maestro-plan`. A plan that is not approved is not a plan, unless its header reads `Self-approved (non-interactive)`, the mark `maestro-plan` leaves when nobody could answer.
- The user asked for a review gate on every task, or for parallel agents: that is a different mode, say so and ask.

## Setup

- Work on a feature branch in the project's own checkout. Never start on a protected branch. Do not create a worktree: a project that needs its database or services to verify anything has them only in its own checkout.
- Read the plan once, with the design it names. The design is the authority, and conflicts inside the plan resolve against it. Make one todo per task.
- The record is the plan file's checked boxes plus `git log`, one commit per task. After a compaction, trust the log and the boxes over your memory, and resume at the first unchecked task.
- Load every skill the plan header's `Skills:` line names before the first task. One that is not installed here: say so in one line and go on.
- Scan the plan once for tasks that consume what an earlier task produces, and settle any mismatch before Task 1.

## The task loop

1. Read the task's text again, even if you remember it: it holds the exact values, signatures and test cases.
2. Work the steps in order under the test-first rules (`maestro-tdd`). Run every command and compare its output with the `Expected:` line.
3. The code is wrong: find the cause before changing anything (reproduce, read the evidence, one hypothesis at a time), never patch the symptom until the output matches.
After two fixes that share one premise fail the same gate, write the premise in one sentence and make one observation that would differ if it were false before writing another fix.
4. The plan is wrong (a step contradicts the design, an interface does not match): make the smallest change the design allows, put `Ruling: <what> / <why> / <cost if wrong>` in the commit body, and go on.
5. Done means, with evidence from this session: the tests the task names ran and you read the output, the whole suite for the task passed, every `Expected:` was compared, every deviation has a ruling. Then commit, tick the box, take the next task.

A step that is blocked (a branch you may not create, a commit or a command that needs an approval nobody can give) does not end the run. Do everything the block leaves open, keep the work in the tree without committing, and say in the final message which step was blocked and the exact command that unblocks it.

Keep output small: send long test output to a file and read its tail, but record the exit status and the log path, since a failure printed early never reaches the tail. Bookkeeping rides along with work, never in a call of its own. Narrate at most one short line between tool calls.

## Stops

Do not pause to ask "should I continue" between tasks. Stop and ask only for: an irreversible or destructive operation; a security-sensitive action; a merge, a tag, a publish, or a push to a shared or protected branch; a plan so broken that every way forward is a guess. After five rounds of fixes on one task, stop and ask as well.

## Final review

Before it, run the plan's own closing checks and walk its Review focus lines: each one names the test that pins it, and that test must have run.

Once, after the last task: one fresh-context review of the whole branch against the design and the plan, from a subagent on the most capable model when a subagent tool exists, otherwise a separate self-review that you say is weaker.
Give the reviewer the range and have it read the full commit messages (`git log --format=%B <base>..HEAD`), because the rulings live there. Every finding must carry the command and its output, and must be rerun before it is kept. State the user visible intent the finding breaks. Leave out anything you did not run.

Grade each finding by what a person using the software gets if it ships, not by whether the design mentions the input. Critical and Important findings get one fix pass: a test that reproduces the finding, seen failing, then the fix, then the whole suite green. Minor findings are not fixed: they go to the final message and, when a pull request is opened, into its body. There is no second review.

## Finish

The final message lists every ruling you made and every deferred minor, says what was verified and what was not, and stops. Push and open a pull request only when asked, naming the repository explicitly; the pull request body carries the same rulings and deferred minors, so they outlive this session. Never merge.

## Rationalizations

| Excuse | Reality |
|---|---|
| "I remember what Task N says" | You remember a summary. Read the task. |
| "The plan's code is right, skip watching the test fail" | A test you never saw fail proves nothing. |
| "I will run the whole suite at the end" | Per-step runs tell you which step broke it. |
| "The plan is wrong here, I will just do the right thing" | Do it and write the ruling. An unrecorded deviation is a decision made in secret. |
| "The reviewer said Minor, so it is Minor" | The label graded the design's silence. Grade the effect. |
| "I read my own diff, the review is redundant" | Same author, same blind spots. |
