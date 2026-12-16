# Email templates

Email clients are hostile to modern CSS. Build email HTML with a table-based layout, inline styles and conservative markup, then check it at narrow and wide widths and in dark mode.

## Layout and CSS

- Wrap the email in a centered `table` with `role="presentation"` and `cellpadding="0" cellspacing="0" border="0"`. Nested tables handle rows and columns; email clients strip flexbox, grid and most external stylesheets.
- Use inline CSS on elements (`style="..."`) for colors, spacing, typography and widths. Keep a `<style>` block in the head only for progressive extras such as media queries and dark-mode preferences; the email must still read correctly without it.
- Set a content width around 600 px on a table, with `width="100%"` and `max-width: 600px` for mobile. Use `display: block` on images to avoid gaps, and give images explicit `width` and `height` plus `alt` text.
- Single column for the main message; two columns only for simple paired content that stacks in the media query. Keep body text at least 16 px and buttons at least 44 px tall.
- Buttons are table cells with a background colour and padded inline-block link inside, not `<button>` or JavaScript. Always include a plain hyperlink alternative or make the anchor itself carry the padding so it still works when padding is stripped.
- Provide a `<meta name="color-scheme" content="light dark">` and explicit background and text colors on every cell so dark mode clients do not invert to unreadable combinations; test the dark rendering if the client supports it.
- Include a hidden preheader line after the body start, a readable subject line is outside the file, and a plain-text alternative when the sending tool supports one.
- No scripts, no forms, no external CSS, no web fonts without a tested fallback stack. Use system-safe font families and declare fallbacks.
- Keep the footer: sender identity, why the recipient got it, unsubscribe or preference link where required by the brief.

## Content

- Write the subject as the message's single point; the preheader continues it rather than repeating it. Use the project's real voice, brand colours and logo asset.
- One primary action per email. Every link says where it goes, and `alt` text describes every meaningful image.
- Use the brand's real logo and product images supplied in the brief; never draw a fake logo with CSS or placeholder image services.

## Verify

- Render the HTML in a browser at 375 px and 640 px wide, and with a dark colour scheme emulated; check no horizontal scroll, no clipped button, no overlapping table cells.
- Check contrast of text and buttons on their real backgrounds and that images load from their relative or supplied paths.
- Test with images blocked: the message still reads and every action remains visible as text or link.
- Real email clients vary; if you could not test one (Outlook, Gmail app), say which clients are unverified in the report.

## Never

- Never rely on flexbox, grid, `position: absolute` or JavaScript for layout or interaction.
- Never ship unresolved template variables ({{name}}, {{company}}) or placeholder copy unless the brief asks for a template with those tokens, and list the tokens you used.
