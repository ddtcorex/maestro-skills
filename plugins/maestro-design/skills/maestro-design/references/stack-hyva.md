# Magento 2 with a Hyva theme

Detect a Hyva theme by `app/design/frontend/<Vendor>/<theme>/theme.xml` with a `Hyva/default` parent, or a Tailwind config in the theme using the Hyva preset. Hyva uses Tailwind and Alpine.js on PHP templates (`.phtml`), not React or Vue.

## Where to work

- Theme files live under `app/design/frontend/<Vendor>/<theme>/`: `templates/` for markup, `layout/` for layout XML, `web/tailwind/` for the Tailwind entry and config, and `ViewModel/` for PHP view logic. Never edit files under `vendor/` or a Magento core module; override in the theme or a custom module.
- Reuse existing template partials, `x-` / `mage/` helpers, Tailwind utility classes and component classes before writing new ones. Read the theme's Tailwind config and CSS entry for the colour, font, spacing, radius and breakpoint tokens in use, and use only those tokens in extend mode.
- For PHP logic in templates, prefer a ViewModel to inline blocks. Escape output with `$escaper->escapeHtml(...)`, `escapeHtmlAttr(...)` or `escapeUrl(...)` according to context.
- Magento layout and blocks stay in layout XML and block classes; do not inject logic into JavaScript that belongs in PHP.
- Keep Alpine state inside the project's existing patterns (`x-data`, `x-show`, `x-on`, `x-transition`) and CSP constraints. Do not add React, Vue, jQuery plugins or another UI library. Icons are inline SVG or the theme's existing icon helpers, never emoji.

## Extend versus new in Hyva

- Extend mode is the common case: add one component to an existing page. Start from an existing template with a similar job (card, notice, alert, price block), copy its markup structure and classes, and match its breakpoints, states and typography exactly. Do not change the theme's global Tailwind config or CSS entry for one component.
- New mode still builds in Hyva. A new design for a Hyva shop remains a Hyva theme: templates, layout XML, Tailwind tokens and Alpine. Express a new direction through the theme's Tailwind tokens, type scale and layout templates; do not introduce a separate frontend stack.
- If a project also has `design-system/MASTER.md` or `DESIGN.md`, read it, but the rendered page and the theme's Tailwind tokens win when they disagree. Report any mismatch instead of editing the theme globally.

## Build and verify

- The caller starts the environment. Run only the exact build commands given in the brief (for example the theme's Tailwind build and any cache flush), and do not commit, push or touch another branch.
- Open the target page URL at 375, 768 and 1440 px using the theme's own breakpoints. Check no horizontal scroll, no clipped or overlapping text, visible keyboard focus, reduced motion, contrast on the real colours, and a clean browser console.
- In extend mode screenshot the new component next to a neighbouring component at the same width and compare spacing, type, colour, radii, borders, shadows and states.
- For Hyva internals (theme structure, Alpine patterns, build commands) use `magento2-hyva-dev` when it is available. This reference only covers the design decisions.
