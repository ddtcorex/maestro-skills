# Figma and mockups to code

Figma files, exported images or supplied value lists are evidence for the design. Read real values from them instead of inventing them, and say what came from where.

## What to extract

- **Colour**: map each fill and stroke to a named role in the project (background, surface, text, muted text, primary, danger, success, border). Read the real hex, rgb, hsl or oklch value. Where two roles share a value, keep one token with two uses.
- **Typography**: families, weights, sizes, line heights, letter spacing and paragraph spacing. Translate into a compact scale and keep the roles (display, heading, body, caption, label). Check font availability in the project; do not add a font the brief does not allow.
- **Spacing**: read auto-layout padding and gap values and map them to the project's spacing grid (commonly 4 or 8 points). Note the section rhythm separately from component padding.
- **Radius, border and shadow**: list each distinct value with the elements that use it. Collapse near-identical values into one scale unless the design uses the difference on purpose.
- **Breakpoints and states**: note frames for mobile and desktop and any hover, focus, disabled, error, empty or loading variants. If a state is missing from the file, derive it from the system's existing pattern and say so.

## From layers to code

- Auto layout direction maps to flexbox or grid: horizontal becomes `display: flex` with the frame's gap; vertical fill becomes a column or grid; wrap becomes `flex-wrap`. Alignment maps to `align-items` and `justify-content`; absolute children map to grid positioning or, only as a last resort, absolute placement.
- A Figma component or variant set maps to the project's existing component and its props or variants (for example a primary large button becomes the button component's primary variant at large size). Read every variant present before choosing props.
- Icon layers become inline SVG from the project's icon set, never emoji or bitmap slices. Keep the layer name as an accessible label when it carries meaning.
- Images are exported as real assets in the project's folder and markup, with dimensions and `alt` text. Do not recreate photos or logos with CSS or SVG guessing.
- Text styles map to semantic elements (`h1`, `h2`, `p`, `label`, `button`), not styled `div`s. Check heading order still makes sense.

## Working from an image only

When only a screenshot or image is supplied, sample the dominant colours and infer the roles, type scale and layout, but mark each value as inferred. Build or state the inference in the result and let the owner correct it before it becomes a project token. Never pretend an inferred value was exported.

## Conflicts and context

- Read the brief before following the file. The brief wins over the file when they disagree; in extend mode the rendered page and real theme tokens win unless the brief explicitly asks to match the file.
- When a supplied file disagrees with the project's design, stop on that point and report the concrete difference (for example a teal button in the file versus the project's current blue) as a question rather than picking silently.
- If no design file is supplied, do not invent one to copy. Use the mode's rules: extend mode follows the project; new mode derives directions from the subject, audience and job.
- A Figma connector may be unavailable in an isolated session; work from exported values, JSON, images or screenshots placed beside the project, and ask for the export when none is present.
