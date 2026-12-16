# Data-view states

Every data view needs all five states designed now, not added when they happen. Build them inside the region that will hold the data so the page structure stays stable.

## Loading

- Reserve the space the content will take. Use skeletons that match the final row, card or chart shape and column widths, or a spinner with a text label for a short region. Do not replace the whole page with a spinner.
- Set `aria-busy="true"` on the loading region and keep a short status such as "Loading orders" for assistive tech. Do not announce every skeleton.
- If the load takes longer than about one second, say what is loading; if it fails, move to the Error state.
- Keep current rows visible while refreshing or paginating, with a subtle busy indicator instead of blanking the table.

Check: layout does not jump when data arrives; keyboard and screen reader hear one status, not a stream.

## Empty

- Two different empties: **no data yet** explains what this area is for and gives the primary action to create the first item; **no matches** names the active filters and offers to clear them.
- Place the message inside the table or list body, not as a full-page illustration. Keep the filters and heading so the user can adjust them.
- Give one clear action (create, import or clear filters). Do not list several competing buttons. Use a short, calm sentence in the product's voice; no exclamation marks.
- Do not show fake rows or zeroed charts as if real data existed.

Check: a first-time user sees empty; a user with data who filters to nothing sees the filtered empty; each offers the right next step.

## Error

- Say what failed, in one plain sentence, and the next step (Retry, reload, or check a specific field). Do not show raw stack traces or status codes alone; keep a short reference code only if support needs it.
- Use `role="alert"` on an inline error banner and keep it near the affected region. Keep filters and navigation usable so the user can retry or change scope.
- A field-level error stays beside its field; a failed mutation keeps the entered values and re-enables the submit button. Never clear a form on error.
- Do not silently substitute cached data as if it were fresh; label stale content and show when it was last loaded.

Check: retry actually refetches; the user's input survives; the message names the cause they can act on.

## Partial

- When some sections load and others fail, render what loaded and put the Error state only in the failed region (for example a summary loads while the chart shows a retry). Do not blank the whole page for one failed widget.
- Label stale or incomplete sections clearly: "Updated 10 minutes ago", "Showing 50 of 1,200", or "Some charges could not be loaded". Offer a retry for the failed part.
- When data is incomplete, do not show a total that looks authoritative if it excludes failed rows; state that it is incomplete or hide the total.
- Chart or table fragments that failed show a small inline notice with retry, not a silent gap.

Check: each independent region has its own loading, empty, error and content states; no section lies about completeness.

## No permission

- Say that the user cannot see or change this, not that it does not exist. Name the permission or the role that grants access and who to ask when known.
- Distinguish read-only access from no access: if the user can view but not edit, hide or disable mutating controls with a reason and keep the data visible.
- Do not show dead controls that fail on click. Do not reveal hidden records, counts or names.
- Route unauthorised direct access to a clear page that keeps the main navigation and a way back, with an error status where the framework supports it.

Check: a user without access never sees raw errors or blank regions; a read-only user sees the data and no fake enabled actions.
