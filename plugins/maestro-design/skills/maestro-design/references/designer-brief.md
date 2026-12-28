# Handing design work to a separate agent

## For the caller

This section is for you and is not sent to the designer.

Hand over design-led work: a new page or site, a redesign, one component on an existing page, or a review of a rendered page. Do not hand over a tiny style fix, a typo or a one-property change, nor a step that touches production or needs a decision midway.

1. Start the project's environment first (dev server, theme build, cache flush) and keep it running. At the end stop only what you started.
2. Choose where it works: a project that needs only its source can use a worktree; one that needs its database or services works in its own checkout on a branch. Do not touch that checkout while the designer runs.
3. Copy the form below into a scratch file outside the project and fill every field. The designer does not see your session or your standing instructions.
4. Start the designer with `Read <absolute path>/designer.md before anything else.`, then the filled form.
5. In new mode the designer stops with directions. Show the owner every direction with its screenshots and never choose for them. Write the choice and any feedback under `## Choice` in `directions.md`, then continue the same designer, or start a fresh one with the same brief.
6. Afterwards compare the diff with "Files it may change" (in extend mode: no new dependency, font or colour). Open the page yourself at 375, 768 and 1440 px: console clean, keyboard focus visible, contrast on real colours, reduced motion, no clipping or horizontal scroll. In extend mode compare the new piece with its neighbours in one screenshot.
7. Keep the screenshots worth keeping, then delete the work folder.

## The form

```markdown
# Designer brief: <short task name>

## Mode
<extend or new. Extend follows the existing design; new derives a look from the subject and specs. If the brief asks for a fresh look on one component of an existing project, stop and ask.>

## Goal
<One or two sentences: what the surface must achieve for the person using it.>

## Audience
<Who uses it, what they already know, how they arrive at it.>

## Content
<Real copy, products, names and numbers, or the files that hold them. Name what is still a placeholder.>

## Language of visible copy
<The language the site uses, for example French. Match the neighbours' tone. Use the project's translation functions when it has them.>

## Stack and commands
<Framework and template engine, CSS approach, component library, theme paths. Exact build or verify commands this run may run. No other commands.>

## Extend inputs
- Page URL: <running local URL of the target page>
- Similar components and files: <theme-relative paths of two or three neighbouring components>
- Existing design records: <path to DESIGN.md or design-system/MASTER.md, or none>
- Theme tokens: <path to the Tailwind config or tokens file>

## New inputs
- Specs and requirements: <paths or summary>
- Brand rules and assets: <logo, product images, fonts and their licences, guidelines, paths>

## Constraints
<Files and areas out of bounds (shared theme files, dependencies, generated files, other pages). Keep the project's conventions; no new fonts, colours or UI libraries in extend mode. WCAG 2.2 AA applies.>

## Files it may change
<Exact paths or directories this run may edit. In new mode list DESIGN.md too. Everything else is out of bounds.>

## Work folder
<Folder inside the project, excluded from git, for direction pages and screenshots. Nothing the site loads lives here.>

## Rules the designer cannot see from the session
<House rules of the caller, or none.>

## Definition of done
<Rendered and checked at 375, 768 and 1440 px: no horizontal scroll or clipping, visible keyboard focus, passing contrast on actual colours, reduced motion respected, console clean. In extend mode the new component matches its neighbours in one screenshot. Report what changed, how it was verified, and any open question or conflict.>
```
