---
name: maestro-product-ui
description: Use when building or changing product UI such as dashboards, admin screens, forms, tables, filters, settings, and their loading, empty, error, partial and no-permission states, in any stack. Not for picking the mode or a visual direction (maestro-design), writing DESIGN.md (maestro-design-system), screenshot review (maestro-design-review), or slides and prototypes (maestro-design-artifacts).
compatibility: claude, codex, opencode, copilot, dsh, agy
metadata:
  audience: frontend developers and designers
  workflow: product-ui
---

# Maestro Product UI

Product screens are for getting a job done. The mode and the project's design rules come from `maestro-design`: read that skill first, then follow its stack reference. This skill covers the patterns that make a screen operable: layout, filters, tables, forms, actions and every state.

## Start from the task

- Name the user's job in one sentence: what they look for first, what they change, and what confirms success. Keep one primary action per view; split surfaces that serve two unrelated jobs.
- Read the stack reference from `maestro-design` and reuse the project's existing components and tokens before creating any. Keep standard platform controls for buttons, selects, tabs and dialogs; a styled world serves type, palette, density and one signature move, never the navigation or controls.
- Choose the layout from the data: list with detail pane, table-first record list, board, or settings form. Break complex flows into steps or sections no larger than about four choices at a time.

## Layout and navigation

- Keep a stable shell: navigation, page title, and the page's actions in the same place on every screen. Destructive actions sit apart from the primary action and are confirmed with the specific consequence.
- Put filters above the content they scope and pagination directly under the table. Desktop and mobile use the same order; do not reorder controls between breakpoints.
- Use progressive disclosure for advanced filters and secondary settings; never hide required fields. Use a disclosure or collapsible section for optional detail, not for core actions.
- Preserve view state in the URL when the framework allows it (filters, sort, page, selected tab), so refresh and shared links keep the view. Warn before leaving with unsaved changes when a form is dirty.
- A new user with no data gets a next step, not an empty grid: state what the area is for and the action that creates the first item.

## Forms

Read `references/forms-and-tables.md` for field, validation and error details.

- One column for most forms; labels above fields and always visible (never placeholder-only). Mark optional fields when most are required, or required ones when most are optional; be consistent.
- Validate on blur and on submit, not on every keystroke; show the error beside the field tied with `aria-describedby` and `aria-invalid`, and summarize errors at the top with links to each field. Preserve everything the user typed after a failed submit.
- Disable the submit control only while the request is in flight, show progress on the control or the page, and prevent double submission. Re-enable after failure and keep the error next to what failed.
- Use native input types and autocomplete tokens. Save or confirm destructive changes explicitly, and offer undo in a toast for reversible deletes instead of a confirmation dialog.

## Tables and filters

- Align text left and numbers right (tabular figures), give headers button semantics when sortable with `aria-sort`, and keep column widths stable across pages and states. Rows are selectable by checkbox with a header checkbox that shows an indeterminate state and an action bar showing the selected count.
- Filter controls show what is active, each active filter can be removed, and a "Clear all" appears when any is set. Distinguish "no items yet" from "no matches for these filters" and offer to clear the filters in the second case.
- Debounce text filters around 200 to 300 ms. Pagination shows the range and total; loading the next page keeps the current rows visible until the new ones arrive.
- On narrow screens, let the table scroll horizontally inside a labelled, focusable region with a visible edge cue, or collapse rows into stacked cards. Never clip or hide row actions; drop low-priority columns before actions.
- Empty, loading and error states belong inside the table body, not as a full-page swap. See `references/states.md`.

## States

Design and implement all five states for every data view before calling it done: Loading, Empty, Error, Partial and No permission. Read `references/states.md` for each state's structure, copy and accessibility. State changes are announced (`aria-busy`, `role="status"` or `role="alert"`) and never signalled by colour alone.

## Actions and feedback

- Confirm success where the change happened (updated row, inline confirmation or toast) and keep the result visible long enough to read. Actions that take longer than a moment show progress and remain cancellable when safe.
- Explain disabled controls with a nearby reason or tooltip that is reachable by keyboard, not only a greyed button.
- Reversible removals offer undo; destructive ones need a confirmation naming the item and that the action cannot be undone.

## Render and check

- Run `maestro-design`'s render-and-look loop at 375, 768 and 1440 px: no horizontal page scroll, visible focus not hidden behind sticky headers, passing contrast, reduced motion, clean console.
- Walk each state (loading, empty, error, partial, no permission), slow or failed requests, long text and 200% zoom. Complete the primary task by keyboard alone and confirm a screen reader announces state changes.
- Report what changed and which states you rendered.

## References

- `references/states.md`: Loading, Empty, Error, Partial and No permission
- `references/forms-and-tables.md`: field, validation, table and filter detail
