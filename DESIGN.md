# CheerBud Design System ("Verdant Journal")

> Proposed `DESIGN.md` generated on branch `design/2026-11-30` from `design/tokens.json` and `design/motion.json` (source of truth: `public/styles.css`).
> Pending A4 design proposals (unapplied to product code) are tracked separately in [`design/CHANGES.md`](design/CHANGES.md).

## Aesthetic Direction

- **Theme:** Warm editorial health dashboard ("Verdant Journal")
- **Palette:** Cream canvas (`#F5F1EA`), elevated white cards (`#FFFFFF`), forest green primary (`#2D5A47`), terracotta accent (`#C67B4E`), warm charcoal ink (`#1F1A14`)
- **Typography:** `"Instrument Serif"` for display headings (`h1`, `h2`, `h3`), `"Plus Jakarta Sans"` for UI and body copy (bundled `.woff2` under `public/fonts/`)

---

## Design Tokens (`design/tokens.json`)

### Colors (16)

| Token | Value | Source |
|---|---|---|
| `--bg` | `#F5F1EA` | `public/styles.css:16` |
| `--bg-elev` | `#FFFFFF` | `public/styles.css:17` |
| `--primary` | `#2D5A47` | `public/styles.css:18` |
| `--primary-hover` | `#3A7259` | `public/styles.css:19` |
| `--primary-tint` | `rgba(45, 90, 71, 0.06)` | `public/styles.css:20` |
| `--accent` | `#C67B4E` | `public/styles.css:21` |
| `--accent-soft` | `#D49570` | `public/styles.css:22` |
| `--text` | `#1F1A14` | `public/styles.css:23` |
| `--text-secondary` | `#4A4035` | `public/styles.css:24` |
| `--muted` | `#6E6254` | `public/styles.css:25` |
| `--danger` | `#BF4949` | `public/styles.css:26` |
| `--danger-tint` | `rgba(191, 73, 73, 0.08)` | `public/styles.css:27` |
| `--success` | `#4A8C5A` | `public/styles.css:28` |
| `--success-tint` | `rgba(74, 140, 90, 0.10)` | `public/styles.css:29` |
| `--border` | `rgba(31, 26, 20, 0.08)` | `public/styles.css:30` |
| `--border-strong` | `rgba(31, 26, 20, 0.14)` | `public/styles.css:31` |

### Typography (2)

| Token | Value | Source |
|---|---|---|
| `--font-display` | `"Instrument Serif", serif` | `public/styles.css:44` |
| `--font-body` | `"Plus Jakarta Sans", sans-serif` | `public/styles.css:45` |

### Radii (3)

| Token | Value | Source |
|---|---|---|
| `--radius-sm` | `10px` | `public/styles.css:41` |
| `--radius` | `16px` | `public/styles.css:42` |
| `--radius-lg` | `24px` | `public/styles.css:43` |

### Elevation & Shadows (3)

| Token | Value | Source |
|---|---|---|
| `--shadow-sm` | `0 1px 2px rgba(31, 26, 20, 0.04), 0 1px 3px rgba(31, 26, 20, 0.03)` | `public/styles.css:32` |
| `--shadow` | `0 2px 8px rgba(31, 26, 20, 0.05), 0 4px 20px rgba(31, 26, 20, 0.04)` | `public/styles.css:33` |
| `--shadow-lg` | `0 8px 30px rgba(31, 26, 20, 0.07), 0 2px 8px rgba(31, 26, 20, 0.03)` | `public/styles.css:34` |

---

## Motion System (`design/motion.json`)

### Durations & Easings (6)

| Token | Type | Value | Source |
|---|---|---|---|
| `--motion-fast` | duration | `180ms` | `public/styles.css:38` |
| `--motion-medium` | duration | `260ms` | `public/styles.css:39` |
| `--motion-slow` | duration | `360ms` | `public/styles.css:40` |
| `--ease-productive` | cubicBezier | `cubic-bezier(0.22, 1, 0.36, 1)` | `public/styles.css:35` |
| `--ease-subtle` | cubicBezier | `cubic-bezier(0.32, 0.72, 0, 1)` | `public/styles.css:36` |
| `--ease-spring` | cubicBezier | `cubic-bezier(0.16, 1, 0.3, 1)` | `public/styles.css:37` |

### Keyframes (5)

| Keyframe | Source | Steps |
|---|---|---|
| `toast-highlight` | `public/styles.css:531` | `0%`: `box-shadow: var(--shadow-lg), 0 0 0 0 rgba(74, 140, 90, 0);` · `30%`: `box-shadow: var(--shadow-lg), 0 0 16px 2px rgba(74, 140, 90, 0.12);` · `100%`: `box-shadow: var(--shadow-lg), 0 0 0 0 rgba(74, 140, 90, 0);` |
| `rise` | `public/styles.css:545` | `from`: `opacity: 0; transform: translateY(10px);` · `to`: `opacity: 1; transform: translateY(0);` |
| `spin` | `public/styles.css:556` | `to`: `transform: rotate(360deg);` |
| `dot-pop` | `public/styles.css:810` | `0%`: `transform: scale(1);` · `50%`: `transform: scale(1.35);` · `100%`: `transform: scale(1);` |
| `shake` | `public/styles.css:822` | `0%, 100%`: `transform: translateX(0);` · `20%, 60%`: `transform: translateX(-5px);` · `40%, 80%`: `transform: translateX(5px);` |

### Reduced Motion

- `@media (prefers-reduced-motion: reduce)` at `public/styles.css:1507` clamps `animation-duration` and `transition-duration` to `0.01ms !important`, `animation-iteration-count: 1 !important`, and `scroll-behavior: auto !important` for all elements and pseudo-elements.
