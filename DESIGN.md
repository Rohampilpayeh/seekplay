# SeekPlay design system

## Intent

SeekPlay is a small, trustworthy desktop product, not a SaaS platform. The site should read like a
well-made field manual: quiet, precise, confident, with real product UI doing the persuading.

Avoid: eyebrow chips, gradients, repeated three-column cards, glassmorphism, emoji icons, giant
tracked-out labels, scroll theatrics, placeholder copy, and every section looking the same.

## Color

Tokens are defined in `website/styles.css` and used everywhere; no raw hex in components.

| Role | Light | Dark |
| --- | --- | --- |
| `--paper` page background | `#eef1f0` | `#0f1417` |
| `--surface` raised surface | `#f9fbfa` | `#161d21` |
| `--ink` primary text | `#161d22` | `#e7edef` |
| `--muted` secondary text | `#556269` | `#9aa8ae` |
| `--line` hairline | `#d3dad8` | `#27343a` |
| `--accent` action and links | `#2a6274` | `#7db6c6` |
| `--accent-strong` hover state | `#1e4c5b` | `#a6d2df` |
| `--accent-ink` on-accent text | `#ffffff` | `#0c1a20` |
| `--accent-soft` accent tint | `#dfe8ea` | `#1b2f37` |
| `--good` connected/success | `#2b6f4b` | `#8fd6a8` |

The page ground is a cool mineral grey-green, not a warm cream: the warm off-white has become an
AI-surface cliché and reads softer than this product wants to be.

One accent only. Teal is for actions, links and the odd measured highlight — never decoration.

## Typography

- **Display:** `"Sitka Text", "Sitka Heading", Georgia, "Times New Roman", serif`, weight 400,
  letter-spacing `-0.02em`. Used for the page headline and section titles. Editorial, human, no
  font download on Windows; Georgia is the cross-platform fallback.
- **Body/UI:** `Atkinson Hyperlegible` (self-hosted 400 and 700 woff2, `font-display: swap`),
  fallbacks `"Segoe UI", system-ui, sans-serif`. Chosen over Inter deliberately: Inter has become
  the default face of generated interfaces, while Atkinson Hyperlegible is drawn for legibility,
  has a recognisable voice and costs about 35 KB for both weights.
- **Code/figures:** `"Consolas", monospace`, only for room codes, invite links, checksums and URLs.

| Token | Size / leading |
| --- | --- |
| Display XL (hero) | `clamp(2.6rem, 5.4vw, 4.4rem)` / 1.05 |
| Display L (sections) | `clamp(1.7rem, 3vw, 2.3rem)` / 1.15 |
| Lead paragraph | `1.125rem` / 1.6 |
| Body | `1rem` / 1.6 |
| Small | `0.875rem` / 1.55 |
| Caption | `0.8125rem` / 1.5 |

No uppercase letter-spaced labels, no eyebrow chips and no numbered section markers. Headings carry
their own hierarchy; the only numbers are the real sequence in the three-step process.

## Spacing and grid

- Scale: 4, 8, 12, 16, 24, 32, 48, 64, 96, 128.
- Content width: `min(1200px, 100% - 48px)`; 120px gutters at 1440px.
- Section rhythm: 72px top padding desktop, 56px mobile. Hairline between sections, not cards.
- Hero: 88px top and 72px bottom on desktop, 56px / 48px on mobile.
- Hero: two columns `1.05fr / 1fr` with a 64px gap; collapses to one column below 900px.

## Surfaces, borders, elevation

- Hairline `1px solid var(--line)` is the default separator.
- Radius: 6px controls, 10px media frames, 0 on lists and tables.
- Shadows: one soft frame shadow `0 24px 60px -40px rgb(0 0 0 / 45%)`, used only on the app
  screenshot and the video. No layered card shadows.
- No gradients, glass, blur-backdrop panels or decorative blobs.

## Components

- **Buttons:** 44px min height, 6px radius, `var(--accent)` fill with `var(--accent-ink)` text;
  secondary is surface with a hairline border. Hover darkens by token, never scales.
- **Links:** `var(--accent)`, underline on hover only, visible focus ring `2px` accent with 3px
  offset.
- **Lists:** definition rows with a hairline top border; term left, description right; single
  column on mobile.
- **Steps:** numbered rows `01 / 02 / 03`, same hairline treatment.
- **Media:** app screenshot and video sit in a thin bordered frame with the single frame shadow
  and a caption in small muted type.
- **Inputs/details:** native `<details>` for the FAQ, hairline rows, 16px padding.

## Navigation

Top bar: wordmark left, four section links, one Download action. Mobile: a single Menu button that
expands the list. The bar is not sticky, so it never covers content or fights scrolling.

## Motion

- Hover and focus transitions only: 140–180ms, `ease`.
- One short hero entrance (opacity/translate, 400ms) and nothing else.
- No scroll reveal, parallax, autoplay carousels, WebGL, or continuous background animation.
- `prefers-reduced-motion: reduce` removes every transition and the hero entrance.

## Accessibility

- Body text contrast ≥ 4.5:1; large display text ≥ 3:1.
- Focus-visible ring on every interactive element.
- Minimum 44px touch targets; no hover-only meaning.
- Semantic landmarks: `header`, `nav`, `main`, `section`, `footer`; one `h1`; `alt` on all media.
- The video is `preload="none"` with a poster and native controls; it never autoplays.

## Performance

- No framework, no build step, no web fonts besides the self-hosted Inter variable file.
- App screenshot served as 1440px WebP (28 KB) with explicit width/height, preloaded and marked
  `fetchpriority="high"` so it is the first thing painted after the HTML.
- The launch poster is a 1280px JPEG at 42 KB; the 1.5 MB video itself is `preload="none"` and only
  downloads when someone presses play.
- JS limited to the nav toggle, the current-year line and the latest-release lookup, all deferred.
- Third-party calls: only `api.github.com` for the latest release; failure keeps static links.
