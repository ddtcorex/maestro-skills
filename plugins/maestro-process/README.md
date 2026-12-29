# maestro-process

Seven skills that take a request to a reviewed, tested branch. You approve the design and the plan; the agent does the work between those points and stops before anything is merged.

The skills are text the agent follows. They do not block a tool call. Checks that must hold whatever the agent decides belong in CI or in a guard hook.

## The path of a change

```mermaid
flowchart TD
    A[Request] --> B{Anything open that<br/>changes what gets built?}
    B -- yes --> C[maestro-brainstorming<br/>design]
    C --> D{{You approve the design}}
    D -- small --> T[maestro-tdd<br/>one change, one commit]
    D -- medium or large --> E[maestro-plan<br/>ordered tasks]
    B -- no, one task --> T
    B -- no, several tasks --> E
    E --> F{{You approve the plan}}
    F --> G[maestro-execute<br/>one commit per task]
    G --> H[Reviewer]
    H --> I[One fix pass]
    I --> J[Verifier]
    J --> K[Report]
    K --> L{{You decide: push, pull request, merge}}
```

Two consequences are easy to miss:

- **A single task gets no reviewer.** The two roles belong to `maestro-execute`, which is for plans with several tasks.
- **"Review this branch" in chat does not start the reviewer.** It is a brief inside `maestro-execute`, not a skill, so an agent does not see it in its skill list. To use it outside a plan, name it: "review this branch with the reviewer brief of `maestro-execute`".

## What starts each skill

| Skill | Starts when | Leaves behind |
|---|---|---|
| [maestro-brainstorming](skills/maestro-brainstorming/SKILL.md) | a feature, a behaviour change or a design question still has something open | an approved design: in the chat when small, otherwise `docs/specs/YYYY-MM-DD-<topic>-design.md` |
| [maestro-plan](skills/maestro-plan/SKILL.md) | an approved design or a clear ticket has more than one task | a plan, by default `docs/plans/YYYY-MM-DD-<topic>.md`, deleted once the work ships |
| [maestro-execute](skills/maestro-execute/SKILL.md) | an approved plan with several tasks is implemented in this session | one commit per task, ticked boxes, a review and a verdict |
| [maestro-tdd](skills/maestro-tdd/SKILL.md) | code with logic is written, or any bug is fixed | a test that was seen failing, then passing |
| [maestro-verify-loop](skills/maestro-verify-loop/SKILL.md) | a change needs repeated checks against a baseline, or a merge decision | a decision: `merge`, `gated` or `stop`, with reasons |
| [maestro-project-verifier](skills/maestro-project-verifier/SKILL.md) | a project needs a runbook that drives its real app | `.maestro/verification/<app>/SKILL.md` |
| [maestro-skill-improve](skills/maestro-skill-improve/SKILL.md) | the same correction came up at least twice | a check that fails on the old mistake, in one pull request |

An agent finds the skills in one of three ways:

- **Claude Code** runs a `SessionStart` hook that adds [hooks/bootstrap.md](hooks/bootstrap.md) to the session: a short list of which request loads which skill.
- **Antigravity** gets the same text as a rule file, [rules/AGENTS.md](rules/AGENTS.md).
- **Any other agent** chooses from the `description` line of each skill. You can also name a skill in your message.

## Inside maestro-execute

1. **Setup.** The agent works on a feature branch in the project's own checkout, not in a worktree, because a worktree has no database or services. It reads the plan and the design, and loads the skills the plan names.
2. **Each task.** Failing test, code, passing test, whole suite, commit, tick the box. When the plan is wrong, the agent makes the smallest change the design allows and writes a `Ruling:` in the commit body.
3. **Final review.** Once, after the last task, as described below.
4. **Report.** The verdict with its head SHA, the models used, every ruling, every Minor finding left alone, and what was not verified.

It does not stop between tasks. It asks before something irreversible or security sensitive, before a merge, tag, publish or push to a shared branch, when the plan is too broken to follow, and after five failed rounds on one task.

## The reviewer and the verifier

Both are subagents with a fresh context. The agent that ran the plan starts them with its own subagent tool and gives each one a brief to read first.

| | Reviewer | Verifier |
|---|---|---|
| Question | Can I break this change? | Does the finished change do what was asked? |
| Brief | [reviewer.md](skills/maestro-execute/references/reviewer.md) | [verifier.md](skills/maestro-execute/references/verifier.md) |
| Runs on | the head after the last task | the head after the fixes |
| Model | the strongest available, from another family when there is a choice | a mid-tier model |
| Returns | findings, each with the command and the output that prove it | one verdict, and a log for each criterion |

The order is fixed, and the two never run at the same time:

1. The reviewer runs.
2. The caller reruns the command of every finding and drops what does not reproduce.
3. Critical and Important findings get one fix pass, test first. Minor findings go into the report. There is no second review.
4. The verifier runs on the final head.
5. The caller reads the verifier's logs before repeating the verdict. After `failed`, it fixes the cause and runs the verifier again.

Neither role may edit, commit, push or change branches. The caller compares the head, the branch and the working tree before and after each role, and a difference voids the result.

| Verdict | Meaning |
|---|---|
| `live` | the real app, CLI or service was driven and every criterion was met |
| `tests-only` | tests cover the change and pass; nothing was driven live |
| `static-only` | only build, types or lint passed |
| `blocked` | the environment stopped the check |
| `failed` | a gate or a criterion failed |

### Limits

- **The model decides how much the reviewer finds.** Where the agent cannot start a stronger model than the writer's, the review is a fresh look and nothing more.
- **A model alias is not proof.** Behind a gateway, one model can answer to every alias. The real model id is in the run's log.
- **Without a subagent tool,** the agent reviews its own branch and has to label that review as weaker.

## When nobody can answer

In a headless run or a scheduled job, the agent lists its assumptions in the design, marks the plan `Self-approved (non-interactive)`, works on a feature branch, and says in the final message that nobody approved either. Merging still waits for you.

## The merge decision

`maestro-execute` never merges. `maestro-verify-loop` can answer `merge`, but only in full mode, for a kind of change the owner has allowed in that repository, with green CI and every other condition met. Without that setup its answer is `gated`: it shows the merge command and waits.
