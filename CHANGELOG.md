# Changelog

## Unreleased

- Mount back in the frame-wide `shell.overlay` slot so the aquarium is visible over the whole interface again.
- Add a soft water-blue wash (`washColor`, `rgb(72, 145, 205)`, alpha 0.26 × shade) behind the solid shark cells so the silhouette reads as a separate shape from neutral UI text. Shark glyphs stay on the primary label ink, fish dashes stay on the lighter secondary ink.

## 1.0.1

- Fish dashes keep the lighter secondary label ink and the 0.55–0.9 alpha range, so darkening the sharks does not darken the small fish.
- README rewritten in a standard open-source format.

## 1.0.0

- Initial release.
- Transparent, click-through ASCII aquarium for the DeepSeek Harness Web UI: three sharks and fish schools drawn on a full-viewport overlay canvas.
- Engine ported from the MIT-licensed `ascii-sharks` project with transparency, theme-aware monochrome ink, a finer glyph grid, glyph-only sharks, larger fish glyphs and a calmer pace.
- Builds to a single dependency-free `client.js`; ships with a headless engine smoke test and a client wiring test.
