---
name: maestro-skill-improve
description: Use when repeated corrections should become enforced rules in the harness or in a project skill, with proof before any change lands. Not for a single incident, and not for a merge by the skill itself.
compatibility: claude, codex, opencode, copilot, dsh, agy
---

# Skill self improvement

Mine repeated corrections and turn each pattern into an enforced rule. It improves the harness's own skills and a project's skills from evidence, not from taste. It is invoked on demand, not called by another skill in this batch.

## When not to use

- A mistake seen once. That is an incident, not a class.
- A request to merge or deploy. This skill never merges.
- A project outside the owner's scope or a client repository.

## Modes

The mode is `mine` or `blade`. Say which one is active in one line before starting.

### Mine

The class table is a proposal: the human selects which classes enter blade.

Read correction evidence with the capabilities the active surface provides. Use a memory search tool where one exists, then a file read tool on session logs, review comments, reverts and commit messages. A class qualifies at evidence count two or more. One occurrence stays an incident.

Read the existing rule table if present. Mark each class as already covered or uncovered, and whether its enforcer actually fires.

Emit a class table with columns class name, evidence count, representative quote or observation id, where it happened, and whether a rule already exists. Do not edit files in mine mode.

Never write message text, client names or absolute home paths into a public file. Use generic rule names and the count.

### Blade

Consume the class table. For each qualifying class, choose the lowest cost level that works, in this order: architecture, types, lint, test, docs. Docs is last because nothing fails when an agent skips it.

Write a check that reproduces the real past mistake. Run it and read the failure output before editing anything. A check that passes immediately is vacuous and the class stays out of the change. A check that must fail on a real past mistake is the only proof accepted here.

Implement the smallest fix. Run the check again and confirm it passes. Update the rule table row with the enforcer, the verified-on date, the source of the past mistake and the condition that would allow the rule to be dropped.

List rules whose mistake no longer occurs as proposed deletions with evidence. Also propose deleting a prose rule once an enforcer now covers it, citing the check that fails on the mistake. A business rule that no code encodes needs an A/B run first: the same tasks with and without the rule, deletion only when the results match. Never delete a rule automatically.

Open at most one pull request containing all proven changes and no unproven ones. Never merges. Report the branch, the pull request address and the proof lines. If nothing is proven, open nothing.

## Gating

This skill stays gated in every surface. It never runs the loop's merge decision and ignores any auto merge grant. Even when the owner granted auto merge for a repository, this skill stops at the pull request and waits for a human. A skill that edits skills needs a witness at the last gate.

## Output

One decision record: mode, classes found, classes proven, level chosen per class, check command and observed failure, rule rows added or updated, rules proposed for deletion, and the pull request address or none.
