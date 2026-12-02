# MyBiz Design System

This documents the tokens that **already exist** in `client/src/index.css` and the rules needed to make the product feel consistent. It is not a redesign brief — the client is Tailwind 4 + Radix + a `shadcn`-style component folder (`client/src/components/ui`).

## 1. Colour

Tokens are CSS custom properties consumed through Tailwind's `@theme` map (`bg-background`, `text-foreground`, `border-border`, `bg-primary`…).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | `oklch(1 0 0)` | `oklch(0.145 0 0)` | Page surface |
| `--foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | Body text |
| `--card` | white | `oklch(0.205 0 0)` | Cards, panels |
| `--primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` | Primary action |
| `--muted` / `--muted-foreground` | neutral 97% / 55.6% | 26.9% / 70.8% | Secondary text, empty states |
| `--destructive` | `oklch(0.577 0.245 27.325)` | `oklch(0.704 0.191 22.216)` | Delete, errors |
| `--border` / `--input` | 92.2% | white/10% | Dividers, fields |
| `--ring` | 70.8% | 55.6% | Focus ring |
| `--chart-1…5` | orange, teal, blue, amber, ochre | purple, green, amber, violet, red | Recharts series |

**Rule:** semantic tokens only. Do not hardcode `text-green-600` for money or `bg-slate-50` for surfaces in new work — that is where the current UI drifts. Keep one accent per theme; the theme switcher already provides blue, green, purple, rose, emerald, indigo, slate, fresh.

**Semantic colours for business state:** paid = success token, partial = warning, unpaid/overdue = destructive, void = muted. Never rely on colour alone — pair with a label.

## 2. Typography

- Body: system font stack (Tailwind default), base 16 px, adjustable via `--font-size-base`.
- Scale: 12 / 14 / 16 / 18 / 20 / 24 / 30 px. Page title 24–30, section title 18–20, body 14–16, metadata 12.
- Weights: 400 body, 500 control labels, 600 headings. No 700+ except the marketing hero.
- Numbers: tabular alignment for tables and money (`tabular-nums`). Currency always `KES 1,234.56` (`en-KE`).

## 3. Spacing, radius, elevation

- Spacing: 4 px base → 4/8/12/16/24/32/48. Page padding 16 px mobile, 24 px desktop.
- Radius: `--radius: 0.625rem`; `sm` −4, `md` −2, `lg`, `xl` +4. Cards = `lg`, inputs/buttons = `md`, pills = full.
- Shadows: `--shadow-sm` resting card, `--shadow-md` hover/raised, `--shadow-lg` modals and popovers. Do not invent new shadow values.

## 4. Components

| Component | Source | Rule |
|---|---|---|
| Button | `components/ui/button` | One primary action per view; destructive uses `destructive` variant + confirmation |
| Input / Label | `components/ui/input`, `label` | Always labelled, not placeholder-only; error text below, `aria-invalid` |
| Select / Dropdown / Popover | Radix wrappers | Keyboard reachable, Escape closes |
| Table | page-local | Header muted 12 px uppercase; money right aligned tabular; row hover; sticky header on long lists |
| Card | `components/ui/card` | Title + optional action; no nested shadows |
| Modal / Dialog | `components/ui/dialog` | Focus trap (Radix), title + description, destructive confirm |
| Tooltip | `components/ui/tooltip` | Icon-only controls only |
| Notification | `sonner` `<Toaster>` | Success after a completed write; error includes the next step |
| Chart | `recharts` | Max 5 series, labelled axes, no 3D/gradients |

## 5. Required states for every data screen

1. **Loading** — skeleton rows matching the final layout (not a full-page spinner).
2. **Empty** — why it's empty + one primary action ("Create your first invoice").
3. **Error** — plain-language message + Retry.
4. **Success** — toast, and the list updates without a manual refresh.
5. **Partial/business states** — payment status, stock status, overdue.

## 6. Responsive rules

- Breakpoints: `sm 640`, `md 768`, `lg 1024`, `xl 1280`.
- Mobile-first: single column below `md`; tables collapse to stacked cards or scroll horizontally with a pinned first column.
- Dashboard: the sidebar must become a drawer/sheet below `md` (**currently missing** — tracked in the roadmap).
- Touch targets ≥ 44 px; bottom padding for the PWA install prompt.

## 7. Accessibility

- Contrast ≥ 4.5:1 for body text (the muted token at 55.6% on white is borderline — verify per use).
- Visible focus ring from `--ring`; never `outline: none` without a replacement.
- Icons used as buttons need `aria-label`.
- Respect `prefers-reduced-motion` (already handled in `index.css`).
- **Current issue:** global `user-select: none` blocks copying invoice numbers and amounts — scope it to chrome, not content.

## 8. Motion

Transitions 0.2 s (`--transition-duration`). No entrance animations on data tables. No auto-playing carousels. The splash screen is capped at ~1.2 s and shown once per session.

## 9. Voice

Plain, specific, local. "Invoice INV-2026-00042 saved. KES 12,540 outstanding." Not "Success! 🎉". Currency in KES, dates `1 Dec 2026`, times Africa/Nairobi.
