# Create a new design

New mode creates a look for a project or a redesign that has no visual system to follow yet. The target is a design that answers the brief and does not read as a template.

## What new means

- Example: a new site, or a full redesign.
- Source of the look: the brief, the project's specs, the audience and content.
- First step: two or three directions with screenshots; the owner picks.
- May add: a new visual system, recorded in `DESIGN.md`.
- May not: copy the old look by default, or drop required content and functions.
- Done when: it meets the brief and does not read as a template.

## Workflow

1. **Fix the subject, audience and job.** Read the brief and the project's specs. If they leave the subject, audience or main job open, propose one concrete answer in a sentence and state it as an assumption; ask the owner to confirm it when they pick a direction. Never fill the gap with generic filler.
2. **Ground the direction in the subject.** Take visual ideas from the product's own world: its materials, tools, vocabulary, typography of its trade, and what its audience already reads. A specific reference carries more than a list of adjectives. Reject the first idea that would fit any similar project, including the current default looks: warm cream with a high-contrast serif and terracotta accent, near-black with one acid accent, identical rounded cards with one radius and one grey shadow, an all-caps eyebrow above every heading.
3. **Draft two or three directions, not one.** Make them genuinely different, not three shades of the same layout. For each direction write:
   - a one-sentence idea tied to this subject;
   - a palette of four to six named values (hex or oklch) and what each is for;
   - one or two typefaces with their roles and a compact type scale;
   - a layout concept in one sentence per region, with the one bold move named;
   - what this direction deliberately refuses.
   Build each direction as a small self-contained page using real content from the brief, screenshot it at 375, 768 and 1440 px, and keep the screenshots together so the owner compares like with like. Say which one you recommend and why. Then stop: the owner picks, or blends them.
4. **Build the chosen direction.** Turn the owner's choice into the real change in the project's own stack and conventions. Keep existing functions and required content unless the brief removes them; a redesign is not permission to drop features. If a direction needs a compromise, state it in the result instead of hiding it.
5. **Record the system.** For a new design write `DESIGN.md` at the project root using `maestro-design-system`, with the approved direction as the source. Use its stable core: colours, typography, spacing, components. Do not let the file drift from the code.
6. **Render and look.** Check at 375, 768 and 1440 px, keyboard focus and order, contrast on real colours, reduced motion and the console. Compare the render with the direction's screenshots; fix what fell short.

## Rules that outrank taste

- The brief wins, then the project's specs, then our judgement.
- Stop only for the owner to pick a direction or resolve a conflict. Do not run a second approval round on the build.
- Both modes keep the project's stack and code conventions. A new design for a Hyva shop is still Hyva.
- Do not copy the old look by default, and do not drop required content or functions.

## Done check

- The result matches the brief's goal, audience and content, and states the mode, purpose and stack it used.
- Each of the three widths renders without horizontal scroll, clipping or overlap, with visible keyboard focus and passing contrast.
- With the brand name covered, the result could not be swapped into an unrelated project unchanged.
- `DESIGN.md` exists and agrees with the tokens in the code.
