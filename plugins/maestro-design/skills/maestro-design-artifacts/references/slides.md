# Slide decks

Build a deck as one HTML file with a fixed 16:9 canvas whose stage scales to fit any viewport. Do not hand-roll scaling or assume the viewer sees it at 1:1.

## Canvas and stage

- Use a 1920 x 1080 (16:9) canvas by default, wrapped in a stage that scales the canvas with `transform: scale()` to fit the window and letterboxes it on a neutral dark ground. If the brief says 4:3 or another ratio, follow the brief.
- Keep each slide as one `<section>` in order, with a `data-screen-label` such as `01 Title` numbered from 1.
- Place navigation controls outside the scaled canvas so they stay usable on small screens.

## Must-have behaviour

- **Navigation**: Left/Right arrows and Space/PageDown move between slides; visible previous/next buttons and optionally tap zones. Keep controls reachable by keyboard.
- **Counter**: a `current/total` indicator, 1-indexed (slide 1, never 0).
- **Persistence**: remember the current slide in `localStorage` keyed to the deck, with a way to reset to slide 1 when needed for presentation.
- **Print to PDF**: one slide per page, using `@page { size: 1920px 1080px; margin: 0; }` on the slide size and `break-after: page` on each slide except the last. Test the print preview; hidden controls must not print.
- **Speaker notes** only when the brief asks: store them in a JSON script block as an array of per-slide strings and show them in a notes view or print sheet, not on the slide itself.

```html
<style>
  @page { size: 1920px 1080px; margin: 0; }
  .slide { width: 1920px; height: 1080px; break-after: page; }
  .slide:last-child { break-after: auto; }
  @media print { nav, .controls, .counter { display: none; } }
</style>
<section class="slide" data-screen-label="01 Title"></section>
```

## Design and scale floors

- One idea per slide. If a slide carries more than about 40 words of body copy, split it or move the prose into speaker notes.
- Type floors on a 1920 x 1080 canvas: body text at least 24 px (32 to 48 px for emphasis), headings at least 64 px. Do not shrink text to fit; edit the copy or split the slide.
- Keep a consistent margin and grid across slides. The title slide names the deck's subject and audience; the last slide states the ask or next step.
- Real content throughout: real section names, figures and sources from the brief. Never placeholder charts drawn without data or filler paragraphs.
- Contrast and colour: check text against its actual slide background (4.5:1 body, 3:1 large). Do not put body copy over busy imagery without a solid or sufficiently dark overlay.
- Images are real assets with `alt` text and correct aspect ratio, never stretched. Icons are the brand's or a consistent SVG set, never emoji.
- Motion: slide transitions and build animations are optional; keep them short and respect `prefers-reduced-motion`.

## Verify

- Open the deck in a browser and step through every slide with the keyboard; check the counter and that controls stay clickable at a small viewport.
- Check slide content at the canvas scale does not clip, overflow or overlap, especially long titles and code blocks.
- Preview print/PDF output: each slide on its own page, no controls, no clipped edges.
- Read the console for errors and missing images. Report the ratio, slide count, how print was checked, and any font or asset that could not be loaded.
