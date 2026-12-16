# Forms and data tables

## Forms

- Use a single column; place labels above inputs and keep them visible at all times. Do not use placeholder text as a label. Required or optional marking is consistent across the form.
- Pick the native control first: `input type="email|url|tel|number"`, `select`, `textarea`, `input type="checkbox|radio"`, `date`. Use the platform's own pickers where they exist.
- Group related fields. Radios and checkbox groups sit in `fieldset` with a `legend`. Two related short fields may share a row, but wrap on narrow screens.
- Add `autocomplete` tokens that match the field (`email`, `name`, `street-address`, `one-time-code`, `current-password`, `new-password`) and set `inputmode` for numeric or telephone entries.
- Help text appears before an error so the layout does not shift when one appears. Tie help and error text with `aria-describedby`, and set `aria-invalid="true"` on the field while an error is shown.
- Validate on blur and on submit, not on every keystroke. Do not validate an empty optional field before submit. On submit, focus the first invalid field and place an error summary at the top with links to each field, announced with `role="alert"` or focus moved to it.
- Keep values after a failed submit. Disable the submit control only while processing, with a busy label and `aria-busy`, and allow retry after an error. Enter submits a single-line form where that is expected; in a textarea it adds a newline.
- Destructive actions name the item and the consequence in the confirmation. Reversible deletions use a toast with Undo instead of a dialog.
- Multi-step forms show where the user is, allow going back without losing data, and validate each step before advancing.

Check: complete the form with keyboard only, with an error in each field, and at 375 px wide; nothing is lost and each error is announced.

## Tables

- Use real table markup: `table`, `thead`, `tbody`, `tr`, `th scope="col"` for headers, and `caption` or `aria-labelledby` to name the table. Do not fake a table with divs.
- Align text left, numbers right with tabular figures, and keep booleans, dates and status formats consistent. Show units in the header.
- Sorting: make the header a button that toggles ascending/descending and sets `aria-sort` on the `th`. State the default sort where it is not obvious.
- Row selection: a checkbox in each row and a header checkbox with `indeterminate` when some are selected. A bar names the selected count and the bulk actions. Selection survives paging or is cleared with a clear rule; state which.
- Row actions stay visible on focus and hover; do not hide them behind a hover-only menu. Icon-only actions have accessible names.
- Long cells truncate with a tooltip or expand access, never clip with no way to read the full value. Keep column widths stable between loading, empty and data states.
- Pagination shows "1-20 of 340" with previous/next that are real buttons; infinite scroll keeps a load-more button or announces new rows and keeps a reachable end.
- Responsive: priority columns first. On narrow screens either scroll horizontally inside a `role="region"` with `tabindex="0"`, `aria-label` and a visible edge cue, or render each row as a stacked card with label-value pairs. Never hide row actions or the primary identifier.

Check: sort, filter, select and page with keyboard and screen reader, at all three widths, including an empty filtered result.

## Filters

- Keep filters above the data. Show active filters as removable chips or a summary line with a Clear all. Each filter control has a visible label; do not rely on chip colour alone.
- Search is debounced 200 to 300 ms and shows the query in the URL where possible; pressing Enter submits immediately. Changing a filter resets the page to the first page.
- A filter that returns nothing shows the no-matches empty state with a clear-filters action, not the first-run empty state.
- Keep filter values when navigating into a detail view and returning, and show how many results the current filters produce.
