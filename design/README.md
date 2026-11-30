# CheerBud design system (machine-readable)

Generated from code for Narada workstream 3d. These files are generated from `public/styles.css` and `public/`: do not edit `tokens.json` or `motion.json` by hand — change the source CSS, then re-extract.

- `tokens.json`: every CSS custom property in `public/styles.css` (30 tokens across color, cubicBezier, fontFamily, duration, dimension, and shadow) in W3C design-token format, with `:root` values and `source: "file:line"`.
- `motion.json`: the duration (`--motion-fast`, `--motion-medium`, `--motion-slow`) and easing (`--ease-productive`, `--ease-subtle`, `--ease-spring`) tokens, every `@keyframes` in `public/` (`dot-pop`, `rise`, `shake`, `spin`, `toast-highlight`) with steps and source, and the `prefers-reduced-motion` block (`public/styles.css:1507`).
- `tools/extract_css_tokens.py`: the reference extractor copied from `subsume`.
- `cheerbud.fig`: OpenPencil design document with `Tokens`, `Motion`, `States`, and `Screens` pages.
- `CHANGES.md`: A4 design review proposals (proposals only; not applied to product code).
- `screenshots/`: PNG exports of each page of `cheerbud.fig` (`tokens.png`, `motion.png`, `motion-before.png`, `states.png`, `screens.png`).

Regenerate `tokens.json` and `motion.json`:

    python3 -I design/tools/extract_css_tokens.py . public/styles.css public
