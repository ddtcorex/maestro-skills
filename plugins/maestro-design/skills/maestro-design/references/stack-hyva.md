# Magento 2 with a Hyva theme

Detect a Hyva theme by `app/design/frontend/<Vendor>/<theme>/theme.xml` with the parent `Hyva/default`, `Hyva/default-csp`, `Hyva/reset` or another theme that leads to one of them. Hyva is Tailwind and Alpine.js on PHP templates (`.phtml`). Luma's RequireJS, Knockout and jQuery are not there.

## Where to work

- Templates and layout live under the module they belong to: `<theme>/<Vendor_Module>/templates/` and `<theme>/<Vendor_Module>/layout/`. Never edit `vendor/` or core; override in the theme or a custom module.
- Read the tokens before styling. Check the `tailwindcss` major in `web/tailwind/package.json` first: v4 keeps them in `@theme` in `web/tailwind/tailwind-source.css` and in `hyva.config.json`; v2 and v3 keep them in `web/tailwind/tailwind.config.js`. Never edit `web/tailwind/generated/` or the built `web/css/styles.css`.
- Component classes such as buttons, forms and messages are in `web/tailwind/components/`. Use them before a string of utilities.
- A utility class no template used before is missing from the built CSS until the theme is rebuilt. If the new piece renders unstyled, rebuild before changing its markup.
- View logic belongs in a view model in a module, fetched with `$viewModels->require(...)`. Escape output with `$escaper->escapeHtml(...)`, `escapeHtmlAttr(...)` or `escapeUrl(...)`.
- An Alpine component is an inline `<script>` in the template that renders it, followed by `$hyvaCsp->registerInlineScript()` when the neighbours do so. On a CSP theme copy how the neighbours write `x-data` and handlers: inline expressions that work elsewhere fail there.
- Add no React, Vue, jQuery or other UI library. Icons come from the theme's icon view models or inline SVG, never emoji.
- Visible text goes through `__()` so it can be translated, in the language the neighbours use as their source.

## Extend versus new in Hyva

- Extend mode is the common case: add one component to an existing page. Start from an existing template with a similar job (card, notice, alert, price block), copy its markup structure and classes, and match its breakpoints, states and typography exactly. Do not change the theme's global Tailwind config or CSS entry for one component.
- New mode still builds in Hyva. A new design for a Hyva shop remains a Hyva theme: templates, layout XML, Tailwind tokens and Alpine. Express a new direction through the theme's Tailwind tokens, type scale and layout templates; do not introduce a separate frontend stack.
- If a project also has `design-system/MASTER.md` or `DESIGN.md`, read it, but the rendered page and the theme's Tailwind tokens win when they disagree. Report any mismatch instead of editing the theme globally.

## Build and verify

- The caller starts the environment. Run only the exact build commands given in the brief (for example the theme's Tailwind build and any cache flush), and do not commit, push or touch another branch.
- Open the target page URL at 375, 768 and 1440 px using the theme's own breakpoints. Check no horizontal scroll, no clipped or overlapping text, visible keyboard focus, reduced motion, contrast on the real colours, and a clean browser console.
- In extend mode screenshot the new component next to a neighbouring component at the same width and compare spacing, type, colour, radii, borders, shadows and states.
- For Hyva internals (theme structure, Alpine patterns, build commands) use `magento2-hyva-dev` when it is available. This reference only covers the design decisions.
