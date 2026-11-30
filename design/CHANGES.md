# CheerBud Design Review — Proposed Changes (A4)

Design review of `design/cheerbud.fig`, `design/tokens.json`, `design/motion.json`, and `public/` using `unslop` (9-pass order), `impeccable`, `design-motion-principles`, and `fixing-accessibility`. Proposals only — no product code modified.

---

## 1. Darken `--accent` to meet WCAG AA contrast
- **Token / Component:** `--accent`
- **Old value:** `#C67B4E` (3.31:1 on `#FFFFFF`, 2.94:1 on `--bg` `#F5F1EA`)
- **New value:** `#9C562E` (5.55:1 on `#FFFFFF`, 4.93:1 on `--bg` `#F5F1EA`)
- **Source:** `design/tokens.json:10` (`public/styles.css:21`)
- **Why:** Fails WCAG AA 4.5:1 text contrast on elevated white cards and 3:1 UI component contrast on the cream canvas (`unslop` Color pass, `fixing-accessibility`).

## 2. Darken `--success` to meet WCAG AA contrast
- **Token / Component:** `--success`
- **Old value:** `#4A8C5A` (4.05:1 on `#FFFFFF`)
- **New value:** `#356B43` (6.30:1 on `#FFFFFF`, 5.59:1 on `--bg` `#F5F1EA`)
- **Source:** `design/tokens.json:218` (`public/styles.css:28`)
- **Why:** Fails WCAG AA 4.5:1 contrast for normal text and status labels on white elevated surfaces (`fixing-accessibility`, `unslop` Color pass).

## 3. Darken `--danger` to meet WCAG AA contrast on cream canvas
- **Token / Component:** `--danger`
- **Old value:** `#BF4949` (4.37:1 on `--bg` `#F5F1EA`)
- **New value:** `#A93B3B` (5.53:1 on `--bg` `#F5F1EA`, 6.22:1 on `#FFFFFF`)
- **Source:** `design/tokens.json:58` (`public/styles.css:26`)
- **Why:** Falls below WCAG AA 4.5:1 when rendered directly on the `--bg` `#F5F1EA` surface (`fixing-accessibility`).

## 4. Align `--radius-sm` to 4px grid and nested radius math
- **Token / Component:** `--radius-sm` (`Radius Box --radius-sm`)
- **Old value:** `10px`
- **New value:** `8px`
- **Source:** `design/tokens.json:186` (`public/styles.css:41`)
- **Why:** `10px` is off the 4px spacing/radius grid and triggers `openpencil lint` `consistent-radius` warning; `8px` also satisfies nested radius math inside `--radius: 16px` cards with `8px` padding (`unslop` Spacing & Details passes).

## 5. Replace `toast-highlight` glow pulse with subtle surface settle
- **Token / Component:** `@keyframes toast-highlight`
- **Old value:** `1400ms` (`1.4s`) `ease` with `0 0 16px 2px rgba(74, 140, 90, 0.12)` glow pulse
- **New value:** `260ms` (`--motion-medium`) `--ease-productive` hairline border and opacity settle (`0px` colored glow)
- **Source:** `design/motion.json:41-50` (`public/styles.css:501,531-541`)
- **Why:** Removes colored glow/shadow slop (`unslop` Motion pass) and avoids expensive `box-shadow` repaints (`design-motion-principles`).

## 6. Align `rise` keyframe duration and offset to token scale
- **Token / Component:** `@keyframes rise`
- **Old value:** `500ms` (`0.5s`) hardcoded duration, `translateY(10px)`
- **New value:** `360ms` (`--motion-slow`) `--ease-productive`, `translateY(8px)`
- **Source:** `design/motion.json:14-22` (`public/styles.css:148,545-554`)
- **Why:** Replaces hardcoded `0.5s` and non-grid `10px` offset with the `--motion-slow` token and Jakub Krehel's `8px` 4px-grid entrance offset (`design-motion-principles`, `unslop` Spacing & Motion passes).

## 7. Restrain `shake` and `dot-pop` high-frequency PIN animations
- **Token / Component:** `@keyframes shake` & `@keyframes dot-pop`
- **Old value:** `shake`: `400ms ease`, `translateX(±5px)`; `dot-pop`: `300ms --ease-spring`, `scale(1.35)`
- **New value:** `shake`: `260ms` (`--motion-medium`) `--ease-productive`, `translateX(±4px)`; `dot-pop`: `180ms` (`--motion-fast`) `--ease-productive`, `scale(1.15)`
- **Source:** `design/motion.json:4-13` & `design/motion.json:23-32` (`public/styles.css:807-830`)
- **Why:** High-frequency PIN entry should be crisp and restrained under 200ms without `scale(1.35)` overshoot or generic `ease` (`design-motion-principles` Emil/Jakub, `unslop` Motion pass).

## 8. Convert uppercase tracked metric labels to sentence case with `tabular-nums`
- **Token / Component:** `--font-body` metric labels (`Metric Label`, KPI card headers, table headers)
- **Old value:** `text-transform: uppercase; letter-spacing: 0.04em–0.06em` (`AVG RESTING HEART RATE`, `DAILY STEPS`, `RESTING HR`, `SLEEP AVG`, `LAB REPORTS`)
- **New value:** Sentence case (`Avg resting heart rate`, `Daily steps`, `Resting HR`, `Sleep avg`, `Lab reports`), `letter-spacing: 0`, `font-variant-numeric: tabular-nums` on values
- **Source:** `design/tokens.json:98` (`public/styles.css:169-170,439-440,1011-1012`)
- **Why:** Uppercase tracked labels are an `unslop` Type tell; sentence case improves scannability and `tabular-nums` keeps numeric deltas aligned (`unslop` Type pass).

## 9. Remove greeting headline and `"AI-powered"` hype copy
- **Token / Component:** Onboarding title (`--font-display`) & Insights empty state (`--font-body`)
- **Old value:** `"Welcome to CheerBud"` and `"No insights generated yet. Click \"Generate Insights\" to get AI-powered health analysis."`
- **New value:** `"Create your health journal"` and `"No insights yet. Generate a summary from your uploaded lab reports and daily metrics"`
- **Source:** `design/tokens.json:106` & `design/tokens.json:98` (`public/index.html:73,284`)
- **Why:** Removes generic greeting headline, `"AI-powered"` hype phrase, and trailing period on short UI copy (`unslop` Copy pass, `impeccable`).

## 10. Replace pill-shaped trend bars, `height` transition, and Unicode menu glyph
- **Token / Component:** Trend chart bars (`.trend-fill`) & Header menu button (`Menu ≡`)
- **Old value:** `border-radius: 8px 8px 3px 3px` pill bars with `transition: height 0.55s` and Unicode `Menu ≡`
- **New value:** `4px 4px 0 0` bar corners with muted grid + reference band, `transform: scaleY()` (`--motion-slow`), and `16px` `1.5px`-stroke line icon
- **Source:** `design/tokens.json:146,186` & `design/motion.json:98` (`public/styles.css:225-228`, `public/index.html`)
- **Why:** Animating `height` triggers layout reflows (`unslop` Motion pass, `design-motion-principles`), pill bars and Unicode glyphs violate `unslop` Details and Icons consistency.
