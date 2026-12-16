# Accessibility

Accessibility is a gate, not a polish pass. Every surface meets WCAG 2.2 AA and stays usable with zoom, long content, keyboard only and motion turned down. For animation timing and reduced-motion patterns see `references/motion.md`.

## Contrast and colour

- Body text 4.5:1 against its real background; large text (24 px regular or 18.66 px bold and above) 3:1. Check the actual rendered colours with a contrast checker or axe, not the palette in isolation.
- Do not use colour as the only signal. Errors, statuses, charts and selected states carry text, an icon or a pattern too.
- Placeholder text is not a label and usually fails contrast; use a visible label.
- When extended work inherits a theme whose colours fail contrast, report the failing pair with its ratio; the new piece still meets contrast, and do not change the theme silently.

## Keyboard and focus

- Every interactive control is reachable by Tab in an order that matches reading order, and operable with Enter or Space as its role expects. Use native `button`, `a href`, `input`, `select` before adding ARIA; if you add a role, it must carry keyboard behaviour.
- Focus is always visible: a 2 px outline with 2 px offset, using a colour that contrasts with the surrounding surface. Do not remove outlines; if you restyle `:focus`, also style `:focus-visible`.
- Focus is not obscured: set `scroll-padding-top` to the height of a sticky header, avoid fixed overlays covering the focused element, and use `dvh` instead of `100vh` on mobile.
- Dialogs trap focus, close on Escape, and return focus to the trigger. Menus and tabs support arrow keys; a popover closes on Escape. Add a skip link to main content when a page has repeated navigation.

```css
:focus-visible { outline: 2px solid var(--ring, currentColor); outline-offset: 2px; }
html { scroll-padding-top: var(--header-height, 4rem); }
```

## Semantics, names and forms

- One `h1` per page, headings in order without skipped levels, landmarks (`header`, `nav`, `main`, `footer`), language on `<html>`.
- Images have meaningful `alt`, or `alt=""` when decorative. Icon-only buttons have `aria-label`; decorative icons are `aria-hidden="true"`.
- Every form field has a visible label connected with `for`/`id`; errors are tied with `aria-describedby` and `aria-invalid`, announced near the field, and state how to fix the problem. Do not rely on placeholder-only labels.
- Live updates (toasts, validation summaries) use `role="status"` or `role="alert"` sparingly so they are announced without stealing focus.

## Target size and touch

- Touch targets meet 44 pt iOS, 48 dp Android, and at least 24 px with 8 px gap on the web (WCAG 2.2). Never shrink icon buttons or chips below the minimum to fit a row; wrap them instead.
- Give controls spacing around them so a finger or pointer does not hit a neighbour by mistake.

## Resilient text and reflow

- Content reflows to one column at 320 px wide without horizontal scrolling, and stays usable at 200% zoom and with increased text spacing.
- Headings: `text-wrap: balance` with a maximum inline size around 20 characters. Long tokens and URLs: `overflow-wrap: anywhere` and `min-inline-size: 0` on flex children; never `word-break: break-all` on prose.
- Chips and badges wrap with flex and `flex-wrap: wrap`, or collapse to a count. Give interactive chips `aria-pressed` or a checkbox role with a label.

```css
h1, h2 { text-wrap: balance; max-inline-size: 20ch; }
.token { overflow-wrap: anywhere; }
.chip-list { display: flex; flex-wrap: wrap; gap: 0.5rem; }
```

## Before calling it done

- Tab through the whole surface with a keyboard; every control is reachable, focused visibly, and operable.
- Run a contrast check on rendered text and controls, not on the token list.
- Check at 375, 768 and 1440 px and at 200% zoom for clipping, overflow and lost content.
- Enable `prefers-reduced-motion` and confirm movement is gentler or absent while meaning survives.
