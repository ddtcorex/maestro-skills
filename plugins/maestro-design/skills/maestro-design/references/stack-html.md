# Plain HTML and CSS

Use when the project has no framework or component library: static HTML pages, server-rendered templates, or a small stand-alone page. Keep it framework-free unless the brief asks otherwise.

## Structure and tokens

- Write semantic HTML first: `header`, `nav`, `main`, `section`, `article`, `aside`, `footer`, one `h1` per page, headings in order, lists for lists, `button` for actions and `a href` for navigation.
- Define design tokens as custom properties on `:root` (and on a `[data-theme]` or media query for a dark variant) and refer to them everywhere. Do not scatter literal colours, radii or spacing through rules.

The example shows the shape only. Take every value from the chosen direction or the existing page, never from here.

```css
:root {
  --color-bg: white;
  --color-text: black;
  --color-accent: blue;
  --font-body: system-ui, sans-serif;
  --step-0: 1rem;
  --space-3: 0.75rem;
  --radius: 0.5rem;
}
body { background: var(--color-bg); color: var(--color-text); font-family: var(--font-body); line-height: 1.5; }
```

- Typography: one or two families with clear roles, a small scale (for example 14, 16, 18, 24, 32, 48 px or `clamp()` for fluid display sizes), body line height around 1.5 to 1.625, and a reading measure of 60 to 75 characters with `max-width`.
- Layout: CSS Grid for two-dimensional structure, flexbox for rows of items, `gap` for spacing, and container or media queries at the project's breakpoints. Prefer intrinsic layout (`grid-template-columns: repeat(auto-fit, minmax(...))`, `flex-wrap`) over fixed widths so it holds at 375 px without extra rules.
- Assets stay next to the page with relative paths. Do not load external fonts, scripts or images from a CDN unless the brief allows it; label missing images as placeholders rather than drawing fake ones.
- If the page does need interactivity, prefer small inline `<script>` with plain DOM APIs or `<details>` / `dialog`; do not pull in a framework for one widget.

## Verify

- Serve the folder over a local static server (`python3 -m http.server` or the project's own server), open it, and read the console and network panel: no 404s, no script errors.
- Check at 375, 768 and 1440 px. No horizontal scroll, no clipped text, touch targets at least 44 px. Tab through every interactive element: focus visible and order matching the content. Test `prefers-reduced-motion` and contrast on the rendered colours (4.5:1 body, 3:1 large text).
- Test zoom at 200% and long text in one card or button; nothing should overlap or escape its container.
