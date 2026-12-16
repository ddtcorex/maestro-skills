# React, Tailwind and shadcn/ui

Use when the project is React with Tailwind and shadcn/ui components under `@/components/ui/*`. In extend mode keep the project's existing token names and components; this reference describes the shape, not values to introduce.

## Tokens

Keep semantic names (`background`, `foreground`, `primary`, `muted`, `border`, `ring`, `radius`) rather than raw hex in components. Each token maps to a CSS variable and a Tailwind entry; components use the token, never a literal.

```css
:root {
  --background: 0 0% 100%;
  --foreground: 222.2 84% 4.9%;
  --primary: 221 83% 53%;
  --primary-foreground: 210 40% 98%;
  --muted: 210 40% 96.1%;
  --muted-foreground: 215.4 16.3% 46.9%;
  --border: 214.3 31.8% 91.4%;
  --radius: 0.5rem;
}
.dark {
  --background: 222.2 84% 4.9%;
  --foreground: 210 40% 98%;
}
```

```ts
// tailwind.config.ts
export default {
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
      },
      borderRadius: { lg: "var(--radius)", xl: "calc(var(--radius) + 4px)", "2xl": "1rem" },
      boxShadow: { sm: "0 1px 2px rgba(0,0,0,0.05)", lg: "0 10px 15px rgba(0,0,0,0.08)" },
    },
  },
}
```

- **Colour**: primary drives brand actions, muted handles metadata and quiet surfaces, background is the canvas, foreground carries text. Check each pair on its actual background at 4.5:1 body and 3:1 large text. A dark variant swaps background and foreground and keeps the ratios.
- **Typography**: choose families from the brief and the project, not a default stack. Set a compact scale (for example 12, 14, 16, 18, 24, 32 px) with line height 1.5 to 1.625 for body, 1.1 to 1.25 for display, and load fonts with `display: swap` or self-host them.
- **Spacing**: use a 4-point grid. Gap 4 between related items, 6 between groups, 8 between sections. Cap reading width around 65 to 75 characters.
- **Radius and shadow**: one radius family that matches hierarchy, shadow only for elements that sit above the page. Do not use a different radius on every box.

## Components

Reuse the project's existing `@/components/ui/*`. Common primitives and what matters for each:

| Component | Variants and props | Must check |
|---|---|---|
| Button | default, outline, ghost, destructive; sm, default, lg, icon | visible focus ring, disabled state, 44 px touch target, icon button has `aria-label` |
| Input / Textarea | text, email, password; disabled, error | label tied by `htmlFor`/`id`, error by `aria-describedby`, `aria-invalid` |
| Card | header, content, footer slots | heading level fits the page outline |
| Dialog | `open`, `onOpenChange` | focus trapped and returned to the trigger, labelled title, closes on Escape |
| DropdownMenu / Select | `value`, `onValueChange` | full keyboard operation, typeahead where expected, focus returns on close |
| Table | sortable headers, pagination | `<th scope>`, caption or aria-label, empty and loading states |
| Tabs | `value`, `onValueChange` | roving focus, arrow keys, each tab controls a labelled panel |
| Badge / Chip | status labels | meaning stated in text or icon, not colour alone; chips wrap with flex |
| Avatar | image with fallback initials | alt text or `aria-hidden` when decorative |
| Form | field, label, error message, description | validation message associated and announced |
| Toast | transient feedback | `role="status"` or `role="alert"`, pause or dismiss option |
| Skeleton | loading placeholder | `aria-busy`, same size as the content it replaces |

Compose existing primitives instead of building new ones: Card with Badge for pricing, Dialog with Form for creation, Table with Pagination and an empty state for data, Tabs with Card for settings, Navigation with Dropdown for menus. Every data view states loading, empty and error explicitly.

```tsx
import { Button } from "@/components/ui/button"
<Button variant="default" size="lg" className="cursor-pointer focus-visible:ring-2 focus-visible:ring-ring">Create list</Button>

import { Skeleton } from "@/components/ui/skeleton"
<Skeleton className="h-6 w-full" aria-busy="true" />
```

Use Radix `asChild` to keep one focusable element when a trigger wraps a button, and give every icon-only control a text label or `aria-label`. Icons come from the project's existing icon set (for example Lucide) as SVG, never emoji.

## Verify

Run the project's typecheck, lint and tests, then open the rendered page. Check 375, 768 and 1440 px, keyboard focus, contrast, reduced motion and the browser console. Fix any dead link, unstyled class or console error before reporting.
