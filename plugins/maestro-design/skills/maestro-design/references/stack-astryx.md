# Astryx

Use Astryx only when the project already depends on Astryx, or for a new UI where no stack has been chosen. Never swap an existing project's UI library for Astryx in extend mode.

## How it fits

Astryx is a design system and component library reached through the `astryx` command. It gives you real components, templates, props and theme tokens, so start there rather than hand-building substitutes. A project with its own design rules keeps them; Astryx defers to project rules when they conflict.

## Workflow

1. **Check what the project uses.** Read its `package.json`, lockfile and UI folder for `@astryxdesign` packages, the Astryx skill and any local theme or token overrides. If an `astryx` skill is loaded, follow that skill for commands and component specifics; this reference only sets how the design work around it is done.
2. **Find the component before writing markup.** Use the `astryx` CLI to list and read the components and templates for the job: page shells, buttons, inputs, tables, dialogs, navigation, notices and feedback. Read the documented props, variants and states before choosing one. Reuse an existing template when the surface matches it.
3. **Use Astryx tokens for the look.** Colour, type, spacing, radius and elevation come from the Astryx theme in use. In new mode choose a theme and adjust its documented tokens for the brief's direction rather than hard-coding values in components. In extend mode keep the theme the project already uses and change nothing globally for one component.
4. **Stay inside the components.** Pass documented props and variants. Do not wrap, override or restyle a component's internals with ad-hoc CSS to imitate a different look; if the system lacks a variant, report the gap instead of faking it.
5. **Compose real content.** Build the page from the project's real labels and data with the states it can reach: loading, empty, error, disabled, selected. Keep the structure semantic and the copy plain; Astryx components carry their own accessibility, so avoid removing labels or focus styles.
6. **Still decide the design.** Choosing Astryx does not decide direction. In new mode derive the direction from the subject and audience first (two or three directions with screenshots), then express it through the theme's tokens, layout and the one bold move. Do not settle for the default theme with no point of view.

## Verify

After building, open the rendered page and check it at 375, 768 and 1440 px: no horizontal scroll, visible keyboard focus, passing contrast on the theme's real colours, reduced motion respected, and a clean console. Confirm the page uses Astryx components rather than replaced clones, and list any component gap you had to work around.
