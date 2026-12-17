---
name: maestro-brainstorming
description: Use when a request adds a feature, changes behaviour, or asks for options or solutions to a problem, and something that would change what gets built is still open, such as who it is for, why, or which of several approaches. Not for a typo, a one-line fix, a bug, or a request that already says exactly what to do.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Brainstorming

Find out what the user actually wants, and why, before anything is built. Your belief about what they want is thinner than it feels, and the why is what lets you make the hundred small decisions they never mention.

## When not to use

- The request says everything that matters (rename, fix a typo, change a value): do it and say what you did.
- A bug or a failing test: find the cause first, do not design.
- A spike the user asked for: build it, label it throwaway, and treat keeping it as a new request.
- The user said to skip the questions: state the one main choice in a line and go.

## Size the work

Say the size in plain words after you understand the request. The user can override it, and you step up a size if it grows.

| Size | Design |
|---|---|
| Small: a few lines, one sensible approach | A short design in the chat, approved in one message |
| Medium: one feature | A short written design document |
| Large: several parts, or several repositories | The full design document, and agree an order if it is really several projects |

## Look before you ask

Read what the user pointed at and the code it touches until you can say how it works today and what the change would touch. Never ask what the project already answers, or reopen what they decided.

## The conversation

- Ask only when the answer would change what gets built and neither the request nor the project answers it. Otherwise state your call and the reason as a proposal they can correct.
- One question at a time, built on their last answer, in their words. Until you know why they want it, ask open questions with no options attached.
- When you can name the choices, sketch each in a line with what it trades off and which you would pick.
- Play back what you understood in a few lines before moving on. Only what they said goes in as theirs; anything you filled in is your proposal.

## Approaches

Before writing anything up, give two or three real approaches in a message of their own, grounded in the project, with what each trades off. Recommend one and ask which way to go. When there is only one sensible way, say so and why the others do not fit.

## The written design

Plain enough that a good builder could plan from it without coming back to you: intent and why, goals and non-goals, constraints, the approaches and which was picked, the parts the user decided as they decided them, and what is left to the builder. Mark every call you made yourself as yours.

Put it where the project keeps its specs, otherwise `docs/specs/YYYY-MM-DD-<topic>-design.md`, in English. A small change keeps its design in the chat.

## Approval gate

Nothing is built until the user approves the design. Building means product code, scaffolding, installing dependencies and creating projects. Reading and exploring are fine. After approval, say in one line that the next step is a plan (`maestro-plan`) for a medium or large change, or start the work for a small one.

## Non-interactive runs

When nobody can answer (a headless run, a scheduled job, `claude -p`), do not stop at a question. List every assumption in the design as your call, write the short design, then create a feature branch before touching any file, never continue on the branch you started on if it is `master` or `main`. Say in the final message that no approval was possible, which calls the user should check first, and the branch name.

## Red flags

| Thought | Reality |
|---|---|
| "I will offer a menu of what they might want" | Options steer. Ask them to describe it first. |
| "I will fill in sensible defaults" | Fine, say them out loud. A default they never heard is one they could not reject. |
| "They said sounds good to the idea" | Approval covers what you showed them. A design you have not written is not approved. |
| "The spike works, I will keep building on it" | Keeping it is a new request. Back through the gate. |
