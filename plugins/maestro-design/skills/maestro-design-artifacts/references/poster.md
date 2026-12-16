# Posters and print pieces

A poster is read from a distance and printed at a fixed size. Build it as a fixed-canvas HTML document sized in the real unit (mm, cm or inches) and render it to PDF or an image at print resolution.

## Canvas and print setup

- Set the page to the requested physical size (for example A2, A3 or a social format) with `@page { size: <width> <height>; margin: 0; }` and a matching fixed-size page element. If bleed is requested, add the bleed area and keep text and logos inside the safe margin (typically 5 mm inside the trim on small pieces, more on large posters).
- Use `print-color-adjust: exact; -webkit-print-color-adjust: exact;` so background colours survive printing.
- Export with the browser's print to PDF at 100% scale (no headers or footers). Raster images must be at least 300 dpi at their displayed size; logos and line art stay vector (SVG).
- Social and digital variants keep the same visual idea adapted to the platform's aspect ratio; do not simply crop the print poster.

## Design

- Choose one focal move and let it own the poster: a large headline, a photograph or an illustration. Everything else is quiet.
- Design for the viewing distance: the title must be readable across a room (check it scaled down to thumbnail size), body details such as dates, venue or QR code are readable up close. Keep body text at least 12 pt in print and never below 9 pt for legal footer text.
- Use the brand's real logo (vector where possible), real photography and real copy from the brief. Never invent a logo, testimonials or QR targets. If a QR code is asked for, point it at the real URL from the brief.
- Check contrast on the actual print colours, keeping in mind that dark backgrounds consume ink and some saturated colours shift in CMYK; avoid thin light type on busy photos and gradients that band in print.
- Keep all type inside the safe area and avoid pure white text over a light image. Use `text-wrap: balance` for headlines and check long words do not overflow their boxes.
- Use fonts licensed for print and embed or outline any custom type; keep fallbacks for missing glyphs.

## Verify

- Open the print preview or exported PDF at final size and at thumbnail scale. Check nothing is clipped or cropped outside the safe margin, no missing images or glyphs, and contrast remains readable.
- Check the image resolution at final size (no pixelation), and that the PDF page size and bleed match the request.
- If you cannot physically print or render the PDF here, say so; state what was checked in print preview and what remains unverified.

## Never

- Never ship placeholder "lorem ipsum", stock-watermark images or a fake QR code.
- Never stretch or distort a logo or photograph; scale proportionally and keep the original asset.
