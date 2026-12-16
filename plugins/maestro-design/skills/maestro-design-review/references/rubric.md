# Design review rubric

Review the rendered surface on five axes and grade every finding with one of four severities. Every finding must cite the element, the screenshot or measurement as evidence, its effect on the user and the fix.

## Severities

- **Critical**: blocks use or fails an accessibility gate. Examples: a control cannot be reached or operated by keyboard, text contrast below 3:1 or missing focus, content clipped or unusable at 375 px, a primary flow that loses data. Must fix before ship.
- **Major**: a visible defect that damages understanding or trust. Examples: the new component clearly differs from its neighbours in type, spacing, colour or radius; the hierarchy buries the primary action; two similar elements behave differently; copy misnames an action.
- **Minor**: a real defect with a small effect. Examples: inconsistent icon weight, a label that is slightly too long and wraps awkwardly, an unsorted table header, a cramped target just under the minimum.
- **Nit**: optional polish with no measurable harm. Use sparingly; never let Nits crowd out higher findings.

## Hierarchy

What the eye finds first, second and third should match what the page is for.

- One primary action per view; it is visible without scrolling where the task expects it. Secondary actions read as secondary.
- Headings form an outline that matches the content (one `h1`, ordered levels, no heading used only for size). The `h1` names the page, not the brand slogan on every screen.
- Grouping follows proximity and alignment; spacing separates sections more than items within them. Related labels sit close to their controls.
- Dense screens lead with the data the user came for; filters and metadata stay quieter. No equal-weight wall of cards where order matters.

## Consistency

Repeat yourself on purpose: the same thing looks and behaves the same way everywhere.

- In extend mode, compare the changed component with its neighbours in one screenshot at the same width: type family and scale, spacing rhythm, colour roles, radii, borders, shadows, icon style, hover/focus/disabled states. Differences are findings unless deliberate and stated.
- Buttons with the same role share the same variant, size and wording rules; links, tabs and toggles are visually distinct from each other.
- State colours and messages follow the project's palette and voice. One off-palette hex or one-off radius is a finding.
- Tokens from `DESIGN.md` or the theme are used, not near-identical literals.

## Accessibility

Run the checks on the rendered page, not on the source tokens.

- Contrast: body text 4.5:1, large text and meaningful UI boundaries 3:1, measured on the actual rendered colours.
- Keyboard: every interactive control reachable in reading order, operable with Enter/Space as its role expects, focus visible at all times and never hidden behind a sticky header or overlay; dialogs trap focus and return it; no keyboard trap.
- Names and semantics: images have meaningful `alt` or empty `alt`, icon buttons have accessible names, form fields have visible labels connected correctly, errors are tied to fields and announced, headings and landmarks are real elements.
- Targets: 44 px touch targets on primary mobile controls (24 px minimum web with spacing), adequate spacing between adjacent controls.
- Motion: `prefers-reduced-motion` respected; no movement that distracts from data; no animation on keyboard-triggered repeated actions.
- State is never signalled by colour alone; focus and hover states are distinct from each other and from default.

## Responsive

Check 375, 768 and 1440 px, and 200% zoom.

- No horizontal page scroll at any width; wide tables scroll inside a labelled region or reflow to stacked rows; images and media stay within their container.
- Text reflows without clipping or overlap: long words and tokens wrap, chips wrap or collapse, fixed heights do not cut content.
- Navigation and controls remain reachable at every width; row actions are never cut off; touch targets grow rather than shrink on mobile.
- Breakpoints follow the project's own; layout order at 375 px still matches reading order, and nothing important is hidden only on small screens.

## Copy

Words are part of the interface: every label, heading, button and message has a job.

- Buttons name what happens ("Save changes", "Publish"), stay in the same words through the flow ("Published"), and the primary action uses active voice.
- Headings and labels use plain, specific language: no filler openers, no all-caps eyebrows, no internal jargon or system names where a user-facing word exists.
- Errors say what went wrong and how to fix it, in plain terms, without blaming the user or showing raw codes alone. Empty states invite the next action.
- Numbers, dates and units are consistent and real; no placeholder text (lorem ipsum, "John Doe", "123 Main St") ships in a visible surface.
- The same concept keeps one name across buttons, tabs, menus and toasts.
