---
name: maestro-design-system
description: Use when writing or extracting `DESIGN.md` at a project root. Creates the record from an approved new direction, or extracts the tokens a codebase or supplied Figma values actually use. Not for choosing a direction or building UI (maestro-design), product UI states (maestro-product-ui), or screenshot review (maestro-design-review).
compatibility: claude, codex, opencode, copilot, dsh, agy
metadata:
  audience: frontend developers and designers
  workflow: design-system
---

# Maestro Design System

`DESIGN.md` at the project root is the durable record of how a product looks and why: machine-readable tokens in YAML and prose that explains intent and usage. Read `references/design-md-format.md` before writing one.

## When to write it

Write `DESIGN.md` only for a new design or on request. Extend mode does not add one to a project. A legacy `design-system/MASTER.md` is still read and is converted only when asked; report where it disagreed with the rendered page or the theme tokens. When the code changes tokens later, update `DESIGN.md` in the same change if it exists, or on request.

## Job 1: create from an approved direction

Use after the owner has picked a new design direction (see `maestro-design`, new mode).

1. Read the chosen direction and its screenshots. Take its actual palette (four to six named values), type families, weights, sizes and roles, spacing rhythm, radii, shadows and states.
2. Fill the stable core: `colors`, `typography`, `rounded`, `spacing` and `components`. Record only what the direction commits to; leave a field out rather than inventing values nobody chose.
3. Write the prose around the tokens: one specific reference sentence for the intent (what world or material the design comes from), a role for each colour and font (where it is used and where it is not), layout principles, and the decoration the design avoids.
4. Make the code match the file from the start. If the implementation needs a value the direction did not cover, add it to the direction or to `DESIGN.md` deliberately, not in passing.

## Job 2: extract from code or supplied Figma values

Use when the project already exists and the owner asks for `DESIGN.md`, or to document tokens already built.

1. Collect evidence from the real sources: token files (CSS custom properties, Tailwind config, theme config, Astryx or component-library theme), the rendered page's computed styles, and any supplied Figma exports or value lists. Record what is actually used, not what would be nicer.
2. Map raw values to the semantic token names the project uses (`primary`, `surface`, `muted`, `border`, `radius` and so on). When one role has several near-identical values, record the dominant value and report the drift instead of silently normalising it.
3. Fill the stable core: `colors` (valid CSS colours named by role), `typography` (family, size, weight, line height and letter spacing per token), `rounded` and `spacing` scales, and `components` entries that reference tokens with `{path.to.token}`.
4. Name each component entry after the project's component and list the tokens it uses. Do not invent variants the code does not implement.
5. Write prose for what you observed: what each colour is for, which font carries headings and body, the spacing and radius rhythm, and any mismatch between documents, tokens and the rendered page.
6. Check every recorded foreground/background pair for contrast; note failures in the prose or result instead of changing them silently.

## Check before reporting

- Every token referenced in prose or `components` resolves to a token defined in the file.
- Values match the code or supplied Figma values; spot-check by grepping the token source and comparing with the rendered page.
- Contrast of recorded pairs is verified, or the failure is stated.
- The file uses the stable core only and starts with valid YAML front matter carrying `version: alpha`.
- Report the job you did (created or extracted), the sources you read, and every drift, mismatch or missing role you found.

## References

- `references/design-md-format.md`: the file format, token groups, references and example
