---
name: maestro-design-review
description: Use when reviewing or auditing an existing UI from screenshots or the rendered page without changing code. Gives graded findings on hierarchy, consistency, accessibility, responsive behaviour and copy. Not for building or changing UI (maestro-design), product UI states (maestro-product-ui), non-web artifacts (maestro-design-artifacts), or writing DESIGN.md (maestro-design-system).
compatibility: claude, codex, opencode, copilot, dsh, agy
metadata:
  audience: frontend developers and designers
  workflow: design-review
---

# Maestro Design Review

Review what was rendered, not what the code intends. This skill does not edit the code or design files; it reports findings with evidence and a fix.

## What to review

- Evidence is the rendered page or artifact at 375, 768 and 1440 px: full-page screenshots plus closeups, the keyboard and hover states, and the states the surface can reach (loading, empty, error, disabled, long content, 200% zoom, reduced motion). If only source code is supplied, say that screenshots are missing and ask for renders; never claim a visual finding from code alone.
- Read the brief first: goal, audience, constraints and mode. The brief wins over taste. Use `maestro-design` for the two modes and `maestro-design-system` if a `DESIGN.md` exists.
- In extend mode, compare the changed component with its neighbours in one screenshot at the same width. Any difference in type, spacing, colour, radii, borders, shadows or states is a finding unless it is deliberate and stated.
- In new mode, judge the result against the brief's subject and audience and the chosen direction. Use `references/rubric.md` for every axis.

## Review method

1. State the page, width and state each screenshot shows. Capture screenshots yourself when browser tooling is available; otherwise name exactly what is missing.
2. Look at each full page top to bottom before zooming into areas. Reviewing only the first viewport misses most defects.
3. Score the five axes from `references/rubric.md`: Hierarchy, Consistency, Accessibility, Responsive, Copy.
4. Exercise the states: tab through every control and record focus visibility and order; hover, disabled, error, empty and loading; long text and 200% zoom; contrast on actual rendered colours; reduced motion; the browser console.
5. Rank each finding with the rubric's four severities: Critical, Major, Minor, Nit. Do not pad the report with Nits while Critical or Major problems remain.

## Finding format

Each finding names the element, the evidence, the effect on the user and the fix:

- **Element**: the component or selector and where it appears.
- **Evidence**: screenshot reference, width and state, plus any measurement (contrast ratio, measured width, clipped text).
- **Effect**: what the person using the page experiences (cannot read, cannot tell what to do, misreads the state).
- **Fix**: the smallest change that solves it. In extend mode the fix uses the project's existing tokens and patterns, not new fonts or colours.

A finding that cannot be checked against a screenshot or a measurement is not a finding; ask for evidence instead. Do not edit the files yourself: the review stays read-only. When the owner asks for the fixes, hand over to `maestro-design` or `maestro-product-ui` with the findings list.

## Report

Open with the verdict (ship, ship with fixes, or rework) and the highest-severity finding. List findings grouped by severity, each in the four-part format. Then state what was checked and passed, which widths and states were reviewed, and what could not be checked because the evidence was missing.

## References

- `references/rubric.md`: the five axes, severity levels and checklists
