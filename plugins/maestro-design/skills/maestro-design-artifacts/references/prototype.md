# Clickable HTML prototypes

A prototype lets someone feel a flow before the real build. Make the core path work with real labels and visible state, and be explicit about what is simulated.

## Scope and structure

- Agree what the prototype proves: one or two end-to-end flows with a clear start and end state. Do not mock every screen of an application.
- Prefer plain HTML, CSS and JavaScript in one page for small flows. Use the project's stack or a pinned React setup only when the flow needs it; keep files small enough to edit reliably (split components into separate `.jsx` files below about 1000 lines each). If using CDN builds, pin exact versions with integrity hashes.
- Build from real content: real screen names, field labels, numbers from the brief. Label simulated data clearly (for example "Demo data"); never present fake balances, prices or personal data as real.
- Every visible control does something: advance, open, toggle, validate or explain. Never leave `href="#"` links or dead buttons; if something is out of scope, make it visibly disabled with a reason.

## Interaction and state

- Implement the main path and its branches: success, a validation error and one back/cancel path. Each action gives visible feedback within a moment.
- State changes are announced and visible: focus moves to the new dialog or content, errors show beside their field with `aria-describedby` and `aria-invalid`, and a success state names what happened.
- Provide a visible way to restart the flow or reset state so the viewer can try again without reloading blindly. Preserve state through browser back where practical.
- Disable controls while a simulated request is in flight, then re-enable and show the result; mock loading states only where they clarify behaviour.
- Keyboard: every interaction reachable by Tab, operable with Enter/Space, focus visible, dialogs trap focus and return it, Escape closes what it can.

## Design and accessibility

- Use the project's design tokens and components in extend mode; in new mode apply the chosen direction consistently. The prototype is still a design artifact: check hierarchy, contrast on real colours, touch targets at least 44 px, and reduced motion.
- Layouts adapt from 375 to desktop without horizontal scroll or clipped actions. Use real responsive CSS, not fixed desktop canvases that break on a phone.

## Verify

- Open the file in a real browser (serve over a local server if scripts or modules need it), read the console for errors, and click through the whole flow at 375, 768 and 1440 px.
- Complete the flow with the keyboard alone and confirm focus never gets lost or hidden.
- Report the flows covered, what is simulated, files written, how it was opened and what was checked at each width.
