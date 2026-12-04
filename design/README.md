# CheerBud Design System (`design/cheerbud.fig`)

Complete OpenPencil design capture for **CheerBud** (`public/index.html`, `public/styles.css`, `public/app.js`, `public/src/*.js`). Do not edit `tokens.json` or `motion.json` by hand — change the source CSS, then re-extract.

## 100% Coverage Table

| Category | Inventory (`design/inventory.md`) | `.fig` (`design/cheerbud.fig`) | Coverage | Notes |
|---|---:|---:|---:|---|
| **Tokens** | 30 CSS tokens + 18 semantic/scale vars | 48 variables (`CheerBud Tokens`) | 100% | `Tokens` page intact + `FLOAT` space/radius/type & contrast-safe helpers |
| **Motion** | 3 durations, 3 easings, 5 `@keyframes`, `prefers-reduced-motion` | 5 keyframe strips | 100% | `Motion` page preserved intact |
| **Components** | 18 component sets | 18 `COMPONENT_SET` nodes | 100% | Every fill, stroke, radius, spacing & fontSize bound to token variables |
| **Variants / States** | 56 variants/states | 56 `COMPONENT` + 56 `States` instances | 100% | `States` page has 1 row per component with live instances |
| **Screens** | 15 screens / panels / modals | 15 `Screen / <name>` frames | 100% | Built from live component instances using synthetic fixture data only |
| **Flows** | 8 user flows | 8 flows (18 `CONNECTOR` edges) | 100% | Left-to-right screen journeys with labelled `createConnector()` edges |

## Files

- `inventory.md`: Complete UI inventory with `source: file:line` citations.
- `cheerbud.fig`: 6-page OpenPencil document (`Tokens`, `Motion`, `Components`, `States`, `Screens`, `Flows`), 0 strict lint errors.
- `tokens.json`: W3C design tokens extracted from `public/styles.css`.
- `motion.json`: Duration/easing tokens, `@keyframes`, and `prefers-reduced-motion` metadata.
- `component-map.json`: Node IDs and source file mappings for all 18 component sets and 15 screens.
- `fig.json`: Machine-readable page, variable collection, and variable dump of `cheerbud.fig`.
- `screenshots/`: 0.5× PNG exports of all 6 pages (`tokens.png`, `motion.png`, `components.png`, `states.png`, `screens.png`, `flows.png`).
- `tools/extract_css_tokens.py`: Extracts `tokens.json` and `motion.json` from `public/`.
- `tools/build_full_fig.mjs`: Rebuilds `Components`, `States`, `Screens`, and `Flows` pages in `cheerbud.fig`.
- `CHANGES.md`: Design review proposals (proposals only; not applied to product code).

## Regenerate

```bash
# 1. Re-extract tokens and motion from public/
python3 -I design/tools/extract_css_tokens.py . public/styles.css public

# 2. Rebuild Components, States, Screens, and Flows in design/cheerbud.fig
node design/tools/build_full_fig.mjs

# 3. Verify strict lint (0 errors)
openpencil lint design/cheerbud.fig --preset strict

# 4. Export all 6 page screenshots
for p in Tokens Motion Components States Screens Flows; do
  lower=$(echo "$p" | tr '[:upper:]' '[:lower:]')
  openpencil export design/cheerbud.fig -f png --page "$p" -s 0.5 -o "design/screenshots/${lower}.png"
done
```
