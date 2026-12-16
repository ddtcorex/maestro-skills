---
name: maestro-design
description: Use when building or changing a web UI, such as a page, site, redesign, or one component in an existing project, in any stack. Sets the mode (extend an existing design or create a new one) and the purpose, builds, then renders and checks the result at 375, 768 and 1440 px. Not for DESIGN.md alone (maestro-design-system), product UI states (maestro-product-ui), screenshot-only review (maestro-design-review), or slides, email, posters and prototypes (maestro-design-artifacts).
compatibility: claude, codex, opencode, copilot, dsh, agy
metadata:
  audience: frontend developers and designers
  workflow: design
---

# Maestro Design

Decisions come from the brief and the project, not a catalogue of styles. Find what the project already uses, set the mode, name the purpose, build the smallest thing that works, then render it and look at it.

## 1. Find the stack and the existing design

Inspect before deciding anything:

- Stack and conventions: manifest, CSS approach, template engine, component library, build and test commands. Read only the matching stack reference:
  - React with shadcn/ui: `references/stack-react-shadcn.md`
  - Astryx in the project, or a new UI with no stack chosen: `references/stack-astryx.md`
  - Magento 2 with a Hyva theme: `references/stack-hyva.md`
  - Plain HTML and CSS: `references/stack-html.md`
  - Any other stack: follow the neighbouring files. No reference overrides the project's own stack.
- Existing design: `DESIGN.md` at the project root, a legacy `design-system/MASTER.md`, theme tokens, and rendered pages. The rendered page and theme tokens win over any design document that disagrees with them.
- Supplied Figma files, screenshots or exports: `references/figma-workflow.md`.

## 2. Set the mode

There are two modes, `extend` and `new`. The brief names the mode. When it does not, a project with an existing design means extend; a project with no design yet means new.

| | extend | new |
|---|---|---|
| Example | one more component on a page of a Magento 2 shop with a custom Hyva theme | a new site, or a full redesign |
| Source of the look | the project's rendered pages, theme tokens and neighbouring components | the brief, the project's specs, the audience and content |
| First step | open the target page and similar components; list the colours, type, spacing, radii and states in use | two or three directions with screenshots; the owner picks |
| May add | only what the component needs; reuse a component before making one | a new visual system, recorded in `DESIGN.md` |
| May not | bring in new fonts, colours, a UI library or another style; restyle what is around it | copy the old look by default, or drop required content and functions |
| Done when | it looks like it was always there, next to its neighbours in one screenshot | it meets the brief and does not read as a template |

Read `references/extend.md` for extend mode or `references/new-design.md` for new mode. These rules outrank taste:

1. The brief wins, then the project's design in extend mode, then our judgement.
2. No approval step in extend mode: start work. New mode stops only for the owner to choose a direction. To stop in a session nobody can answer, end the turn with the question and the screenshot paths; the choice arrives as the next message.
3. A conflict is a question, not a guess. "A fresh look" for one component of an existing project is a conflict; ask before changing the mode or restyling neighbours.
4. Both modes keep the project's stack and code conventions. A new design for a Hyva shop is still Hyva.
5. In extend mode a weakness in the existing design is reported, not fixed on the side. The new piece still meets accessibility; when the theme's own colours fail contrast, say so.

## 3. Set the purpose

Name what the surface is for before choosing type, colour or layout. State it in your first line with the mode and stack.

- **persuade**: a visitor decides to act (landing page, campaign, pricing). The opening makes the offer intelligible and desirable, shows the real action, and proves something only this offer can.
- **operate**: someone gets a job done (dashboard, admin, checkout, settings). The screen is a working product first; the look serves type, palette, density and one signature move, never a costume. Use `maestro-product-ui` for forms, tables and states.
- **read**: someone understands something (docs, article, guide). Keep the reading column calm at 60 to 75 characters; the frame carries the identity.
- **experience**: the work itself leads from the first viewport (portfolio, gallery, launch, tool demo). One memorable move, everything around it quiet.

## 4. Build

- Collect real content first: the brief's text, products, names and numbers. Label placeholders; never invent stats, testimonials or lorem ipsum to fill space.
- In new mode derive the look from subject, audience and job. Reject the first direction that would fit any similar project: warm cream with a serif and terracotta accent, near-black with one acid accent, identical rounded cards with one radius and grey shadow, an all-caps eyebrow over every heading. These are defaults, not choices, unless the brief asks for them. To create or extract `DESIGN.md`, use `maestro-design-system`.
- One bold move per surface. Keep everything else quiet and consistent.
- Reuse before creating. In extend mode start from the closest existing component and its tokens.
- Follow the project's conventions. Add no dependency or UI library the project lacks unless the brief allows it.
- Meet `references/accessibility.md`. Add motion only when it earns its place: `references/motion.md`.
- Slides, email, posters and prototypes belong to `maestro-design-artifacts`; diagrams to `diagram-studio`; charts to a data visualisation skill when one is available.

## 5. Render and look

Nothing is done until the page is rendered and looked at.

- Open the real page in the running project, or serve static HTML locally. Read the console; fix errors and failed requests.
- Check at 375, 768 and 1440 px. No horizontal scroll; nothing clips or overlaps; touch targets at least 44 px (24 px minimum on the web). Tab through every control: focus is visible, never hidden behind a sticky header, order matches reading order. Check reduced motion and contrast on actual colours: 4.5:1 body, 3:1 large text, state never by colour alone.
- In extend mode, screenshot the new piece beside a neighbouring component at one width and compare type, spacing, colour, radii, borders, shadows and states. Fix what stands out before reporting.
- For a screenshot review with severities, use `maestro-design-review`.

## 6. Report

State what changed and where; the mode, purpose and stack; how you rendered and what you saw at each width; any existing-design weakness left alone and why; any conflict or open question you stopped on. Do not claim done without the render.

## References

- `references/extend.md`: adding to a project that already has a design
- `references/new-design.md`: creating a design from a brief
- `references/motion.md`: whether and how to animate
- `references/accessibility.md`: contrast, keyboard, focus, targets, resilient text
- `references/figma-workflow.md`: Figma exports and mockups to code
- `references/stack-react-shadcn.md`: React with Tailwind and shadcn/ui
- `references/stack-astryx.md`: Astryx components and tokens
- `references/stack-hyva.md`: Magento 2 Hyva themes
- `references/stack-html.md`: plain HTML and CSS
