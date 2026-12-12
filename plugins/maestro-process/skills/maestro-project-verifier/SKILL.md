---
name: maestro-project-verifier
description: Use when a project needs a local runbook that drives its real app and proves behavior, or when that runbook must be refreshed against source and a live run. Not for a project with no runnable surface.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Project verifier

Write or refresh a project-local verification runbook. The runbook gives an agent hands and eyes on the app: launch it, check it is worth driving, drive one feature the way a user does, capture evidence, clean up. It is project-local because only that repo knows its own surface and commands.

## When not to use

- A library with no runnable surface: use the project's test suite instead.
- A one off check: run the command directly.
- A project that already has a maintained runbook and no source drift: read it and continue.

## Modes

- Create: interview the repository and write the runbook plus its feature map.
- Refresh: read source and a live run, correct drift, open at most one pull or merge request with proof. Never claim scheduled execution in any harness.

## Create

Interview the repo, not the user. Ask the user only what you cannot observe.

- Surface: what a user actually touches, web UI, CLI, service, desktop, or several. Pick the primary one and note the rest.
- Run: the repo's own documented dev command, with ports, env vars, seed data and auth.
- Drive: existing harness specs first, then a generic recipe for that surface. Prefer stable handles such as labels, data attributes, prompt strings and routes over coordinates.
- Observe: screenshots, transcripts, response bodies, logs, exit codes and database state.
- Isolate: can two instances run side by side. If not, say so. Refusing to double drive a shared instance beats corrupting a session.

Write `<project>/.maestro/verification/<app>/SKILL.md` with frontmatter and these sections in order. The frontmatter carries `verified-at: <commit sha>` of the last proven run and `sources:`, a list of globs for the code the runbook drives; the loop's `stale` check reads both, and a runbook without them is always stale.

- **Launch**: exact command, how to tell it is ready, and teardown.
Ready means the instance is usable from an empty data dir, including migrations and seed data. A process or health check answering is not ready while init work is still running.
- **Doctor**: one read only check that answers whether this instance is worth driving.
- **Drive**: the recipe with real selectors and commands from this repo, not examples.
- **Evidence**: what to capture and where. Exercise the real user path, capture the action and the resulting state, verify side effects, and use mocks only where a production boundary already isolates the system.
Never weaken a journey to make it pass.
- **Cleanup**: tear down only what you started, never by process name, and never remove the evidence.
- **Helpers**: each script executable, its invocation shown in the body.

Write `features/README.md` plus 3 to 5 feature files. Each answers from the user point of view what the feature is, how to reach it, how to drive it, and what observable end state proves it works.

State in the runbook that it is read on demand and is not auto registered as a skill on any surface. Registration differs per harness and is not claimed here.

Prove the generated runbook before handing it over: launch, doctor, drive one mapped feature, capture evidence, clean up, then confirm the evidence still exists. A runbook never executed is a draft, not a deliverable.

## Refresh

Read each mapped feature from source and drive it live. Separate model drift from a real regression. Correct only what is proven by the source and the live run. After a proven run, set `verified-at` to the commit that run proved and adjust `sources` if the driven code moved. Open at most one pull or merge request, and only for corrections with that proof. If no run produced a useful correction, open nothing.

## Output

Report the runbook path, the feature count, the proof of the one driven feature, and any drift found. No message text and no config contents.
When the real target was replaced by a stand-in, list every setup step the stand-in performed that the target will not, and mark those steps unverified.
