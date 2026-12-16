---
name: maestro-design-artifacts
description: Use when making non-web design artifacts: slide decks, email templates, posters and print pieces, or clickable HTML prototypes. Builds them in the medium's own format with real content and brand assets. Not for web pages or components (maestro-design), product UI screens (maestro-product-ui), screenshot review (maestro-design-review), or charts and diagrams (diagram-studio).
compatibility: claude, codex, opencode, copilot, dsh, agy
metadata:
  audience: designers and frontend developers
  workflow: design-artifacts
---

# Maestro Design Artifacts

Non-web artifacts carry a point of view and follow the rules of their medium. Slides, email, posters and prototypes each have their own format reference; read the matching one before building.

Charts, graphs, plots and technical diagrams belong to `diagram-studio`, not this skill. Do not hand-draw a chart as decoration; use the project's data or a real diagram.

## Choose the artifact and format

| Request | Format | Reference |
|---|---|---|
| Deck, slides, pitch, talk, report | 16:9 HTML slide deck with keyboard navigation and print-to-PDF | `references/slides.md` |
| Email, newsletter, transactional message | Table-based HTML with inline CSS, checked in narrow and wide widths | `references/email.md` |
| Poster, flyer, print piece, social image | Fixed-size HTML rendered to PDF or image at print resolution | `references/poster.md` |
| Prototype, user flow, interaction demo | Self-contained HTML with real controls and visible state | `references/prototype.md` |

## Shared rules

- **Mode**: the two modes from `maestro-design` apply. In extend mode follow the project's or brand's existing templates, palette, type and logo assets. In new mode derive two or three directions from the subject and audience, show each as a screenshot, and let the owner pick before building the final piece. Read `DESIGN.md` or `design-system/MASTER.md` when present. Use `maestro-design-system` to create or extract a design record.
- **Real content first**: use the brief's actual text, names, numbers and assets. Label placeholders; never padding with lorem ipsum, fake stats, fake logos or invented testimonials. If the brief names a real brand, ask for its logo and product shots; do not redraw them.
- **Direction**: pick a specific reference from the subject, not a template. Avoid the default looks (cream and serif with terracotta, near-black with an acid accent, identical rounded cards, an all-caps eyebrow over every heading) unless the brand itself uses them.
- **Declare the system before building**: type scale, four to six named colours, spacing rhythm and one bold move. Keep everything around the bold move quiet.
- **Render and look**: open the artifact in a real browser, read the console, and inspect it at the intended size and at a small viewport. Take screenshots at 375 px and at the artifact's canvas width (768 px for tablet or narrow email, 1440 px for wide web views) where the format allows reflow. Check contrast, keyboard access, clipping, missing images and overflow before reporting.
- **Accessibility**: real heading order, alt text for images, passing contrast, visible focus and keyboard operation for interactive pieces, reduced motion respected. Never autoplay audio or video, and keep autoplay of animation to an explicit brief.
- **Files**: keep the artifact in its own folder with its assets, named descriptively after what it is (never `output.html` or `design1.html`). Significant revisions are copies (`-v2`) or version controlled; do not commit unless asked.

## Report

State the artifact type and format, the direction, the files written, how each was rendered and what was checked at which widths or print settings, what remains placeholder or missing, and anything you could not verify (for example real email clients or a physical print).

## References

- `references/slides.md`: 16:9 HTML decks, navigation, scaling and print
- `references/email.md`: email HTML layout, inline styles and client limits
- `references/poster.md`: fixed-canvas posters and print pieces
- `references/prototype.md`: clickable HTML prototypes with real state
