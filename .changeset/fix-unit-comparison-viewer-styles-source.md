---
"@univerkit/unit-comparison-viewer": patch
---

Update `styles.css` Tailwind v4 `@source` directive from `"./dist"` to `"./lib/es"` so consumer builds scan the emitted package files instead of a nonexistent directory, and align the boundary test and package READMEs with the `lib/` layout.
