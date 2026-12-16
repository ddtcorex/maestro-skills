# Extend an existing design

Extend mode adds a change to a project that already has a look. The target is a change that looks like it was always there.

## What extend means

- Example: one more component on a page of a Magento 2 shop with a custom Hyva theme.
- Source of the look: the project's rendered pages, theme tokens and neighbouring components.
- First step: open the target page and similar components; list the colours, type, spacing, radii and states in use.
- May add: only what the component needs; reuse a component before making one.
- May not: bring in new fonts, colours, a UI library or another style; restyle what is around it.
- Done when: it looks like it was always there, next to its neighbours in one screenshot.

## Workflow

1. **Open the target and its neighbours.** Render the target page at 375, 768 and 1440 px. Find two or three existing components that do a similar job (a card, a notice, an alert, a price block) and read their markup, styles and every state they have: default, hover, focus, active, disabled, error, empty, loading.
2. **List what is in use before writing code.** Record the real values from the rendered page and the theme files: colours, font families, sizes, weights and line heights, spacing steps, radii, borders, shadows, transition timing, breakpoints and focus ring. Do not take them from memory or a generic reference.
3. **Read the design records.** Check for `DESIGN.md` at the project root and a legacy `design-system/MASTER.md`. Read both when present. When they disagree with the rendered page or the real theme tokens, the rendered page and the theme win; report the mismatch in your result. An existing `MASTER.md` is still read and is converted only when the owner asks. Extend mode does not add a new `DESIGN.md` to a project.
4. **Reuse before creating.** You reuse an existing component or utility class whenever it fits; adapt its variants and tokens before writing new markup. Add a new component only when no existing one can do the job, and then add the smallest markup and styles that work.
5. **Use only tokens the project already has.** No literal colour or font outside the project's set. Do not add a font, a colour, a UI library or another visual style. If the new piece needs a state the theme lacks (error, disabled, focus), derive it from the theme's existing palette, pair it with text or an icon, and report the gap.
6. **Do not restyle the neighbours.** Never adjust the page shell, the theme or surrounding components to make the new piece look good. If an existing weakness blocks the task (contrast, broken focus, inconsistent patterns), report it with evidence and leave it.
7. **Still meet accessibility.** The new piece needs visible focus, keyboard operation, labels, contrast, target size and reduced motion. When the theme's own colours fail contrast, say so; do not silently invent a replacement palette.

## Done check

- Screenshot the new piece next to its neighbouring components at 375, 768 and 1440 px. Compare type, spacing, colour, radii, borders, shadows and states. Fix any difference that is not a deliberate decision.
- Exercise the new piece at all three widths with the keyboard, with reduced motion enabled, and check contrast on the actual colours.
- Keep the diff to the component, its page and its own styles. List every shared theme file touched and why it was unavoidable.

## Never

- Never introduce a font, colour or radius the project does not already use.
- Never add a UI library, icon set or animation library the project does not already depend on.
- Never restyle or refactor neighbouring components, the page shell or the theme to suit the new piece.
- Never rewrite or replace `DESIGN.md` or `MASTER.md` unless the owner asks; read them and report mismatches instead.
- Never fix an existing weakness on the side; report it.
- Never report done without rendering at 375, 768 and 1440 px and comparing with a neighbour.
