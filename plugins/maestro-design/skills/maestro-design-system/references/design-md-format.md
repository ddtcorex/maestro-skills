# DESIGN.md format

`DESIGN.md` lives at the project root and combines YAML design tokens with Markdown prose that explains how to apply them. Tokens carry the exact values; prose carries the intent and the rules for using them. The upstream format is at version `alpha` (checked 2026-12-16); use only its stable core (`colors`, `typography`, `rounded`, `spacing`, `components`) and treat anything else as optional.

## Example

```yaml
---
version: alpha
name: Northwind Supply
description: A practical industrial catalogue with one warm accent.
colors:
  surface: "#F4F1EC"
  ink: "#1E1A14"
  muted: "#6B655B"
  accent: "#B8422E"
typography:
  heading:
    fontFamily: Source Serif 4
    fontSize: 40px
    fontWeight: "600"
    lineHeight: 1.15
  body:
    fontFamily: Source Sans 3
    fontSize: 16px
    fontWeight: "400"
    lineHeight: 1.5
rounded:
  sm: 4px
  md: 8px
spacing:
  sm: 8px
  md: 16px
  lg: 32px
components:
  button-primary:
    background: "{colors.accent}"
    color: "{colors.surface}"
    radius: "{rounded.sm}"
    padding: "{spacing.sm} {spacing.md}"
---
```

The prose follows the front matter, grouped under headings that match the token groups and the design's own principles:

```markdown
## Overview
One or two specific sentences naming the world or reference the design comes from,
not a list of adjectives.

## Colors
Each token's role, where it appears, and where it must not appear.

## Typography
Which family carries headings and body, the scale's ratio, and weight rules.

## Spacing and shape
The spacing rhythm, radius family, shadows and borders.

## Components
How the recorded components compose; states worth naming.

## Do's and Don'ts
Short, specific rules that keep future work inside this design.
```

## Token groups

- `colors`: named roles such as `surface`, `ink`, `muted` and `accent`, each a valid CSS colour (hex, named, `rgb()`, `hsl()`, `oklch()`, `color-mix()`). Groups may nest one level for families such as `surface-container-low`.
- `typography`: one entry per text role, with `fontFamily`, `fontSize`, `fontWeight`, `lineHeight` and optional `letterSpacing`. Use the token name for the role (`heading`, `body`, `label`, not `font-1`).
- `rounded`: a scale of corner radii (`sm`, `md`, `lg`, `full`).
- `spacing`: a scale of dimensions or numbers, usually on a 4 or 8 point grid.
- `components`: named project components (`button-primary`, `card`, `notice`) whose values mostly reference tokens, such as `background: "{colors.accent}"` or `radius: "{rounded.sm}"`. References use the `{path.to.token}` syntax and must resolve to a token defined in the file.

## Rules

- Each top-level group may appear once; tokens live in YAML front matter, interleaved YAML blocks, or a mix, parsed as one tree.
- Tokens are the normative values; prose may use descriptive names and refers to tokens with `{path.to.token}` so a rename is traceable.
- Record what the code or approved direction actually uses. Do not add tokens with placeholder values or invent a role the project does not implement.
- Keep prose short and concrete. Each token's role says where it is used and where it is not; the Do's and Don'ts list the defaults this design deliberately avoids.
- When extracting from a legacy record or from code, keep the values that are rendered and report any mismatch between documents, tokens and the page in the result.
