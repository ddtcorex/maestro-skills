# Motion

Motion is a tool, not a default. Decide in this order: whether it should animate at all, what job it does, the cheapest tool that works, then the properties, curve and duration.

## 1. Should it animate?

| How often the user triggers it | Decision |
|---|---|
| Many times a day (keyboard shortcuts, command palette, toggles) | No animation, ever. Stop here. |
| Tens of times a day (hover, list navigation) | Near-instant only, or nothing. |
| Occasionally (modals, drawers, toasts) | Standard animation. |
| Rarely or first time (onboarding, success) | This is where delight can live. |

Keyboard-initiated actions do not animate. If a request fails this check, say so and write no animation.

## 2. What job does it do?

Name one job before writing motion: feedback, spatial consistency (where something came from or went), state indication, softening a jarring change, explanation, or delight (rare or first-time only). If no job fits, do not build it. Data the user is reading or acting on does not move for decoration.

## 3. Cheapest tool that works

Walk down this list and stop at the first fit:

| Need | Tool |
|---|---|
| Hover, press, colour, a state toggled by a class or attribute | CSS transition |
| Entry on mount with no script state | CSS `@starting-style` |
| Predetermined motion that must stay smooth while the page loads | CSS animation on `transform` and `opacity` |
| Programmatic control with CSS performance | Web Animations API (`element.animate()`) |
| Springs, layout animation, exit animation, gesture-driven values | Motion library the project already has (do not install one for a fade) |

## 4. Properties

- Animate `transform` and `opacity` only; they stay off layout and paint. `clip-path` is a rare third. Avoid animating `width`, `height`, `margin`, `padding`, `top` and `left`; height is acceptable only where no transform equivalent exists, such as an accordion.
- Never start from `scale(0)`. Start from `scale(0.95)` plus `opacity: 0`.
- Put `transform-origin` at the trigger for popovers, dropdowns, menus and tooltips; modals stay centred.
- Percentages in `translate()` are relative to the element's own size, so `translateY(100%)` works whatever the content height.

## 5. Curve and duration

| Situation | Curve |
|---|---|
| Entering or exiting | ease-out |
| Moving or morphing on screen | ease-in-out |
| Hover or colour change | ease |
| Continuous motion (progress, marquee) | linear |

Never use ease-in on a UI element; it delays the moment the user is watching. Built-in curves are weak for deliberate motion. Define named curves once in the project's tokens and reuse them:

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
```

Durations:

| Element | Duration |
|---|---|
| Button press feedback | 100 to 160 ms |
| Tooltips, small popovers | 125 to 200 ms |
| Dropdowns, selects | 150 to 250 ms |
| Modals, drawers, sheets | 200 to 500 ms |

UI motion stays under 300 ms apart from those larger surfaces. Use project tokens when they exist; do not fork a second scale.

## 6. Interruption and exit

- Use transitions rather than keyframes for anything fired rapidly (toasts, toggles): they retarget from the current value, while keyframes restart from zero.
- Exit the way the element entered. A toast that slides in from the bottom leaves through the bottom.
- Slow the deliberate phase, snap the response: a hold-to-confirm press can take two seconds, its release 200 ms.

## 7. Reduced motion and pointer gating

Ship both with every animation:

```css
@media (prefers-reduced-motion: reduce) {
  .element { animation-name: fade; } /* opacity only, no movement */
}
@media (hover: hover) and (pointer: fine) {
  .element:hover { transform: scale(1.04); } /* touch fires false hovers */
}
```

Reduced motion means gentler, not zero: keep transitions that explain a change, drop movement and position changes. Gate hover motion so touch devices do not trigger it.

## Never

- Never use `transition: all`; name the properties.
- Never animate with `scale(0)` or with `ease-in` on UI.
- Never animate a keyboard shortcut or an action used many times a day.
- Never animate layout properties or drive a child's transform from a CSS variable on its parent.
- Never ship without `prefers-reduced-motion` and pointer gating.
