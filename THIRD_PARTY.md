# Third-party material bundled with CheerBud

| Item | Files | Licence | Source |
|---|---|---|---|
| Plus Jakarta Sans 5.3.0 (Latin subset, weights 400 to 700) | `public/fonts/plus-jakarta-sans-latin-*.woff2` | SIL Open Font License 1.1 | npm `@fontsource/plus-jakarta-sans`, from github.com/tokotype/PlusJakartaSans |
| Instrument Serif 5.3.0 (Latin subset, regular and italic) | `public/fonts/instrument-serif-latin-*.woff2` | SIL Open Font License 1.1 | npm `@fontsource/instrument-serif`, from github.com/Instrument/instrument-serif |

The full licence text and copyright lines ship beside the fonts in `public/fonts/LICENSE-*.txt`.
The OFL permits redistribution and embedding, including in an application, provided the licence
text travels with the fonts and the fonts are not sold on their own. The fonts are unmodified
Fontsource builds of the original files; the app loads them from its own server, never a CDN.
Only the Latin subset is bundled; other scripts fall back to the system font.
