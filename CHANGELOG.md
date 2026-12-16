# Changelog

## Unreleased

- Mount the aquarium inside the conversation frame (`conversation.hero.frame` HOC) behind the conversation content instead of the frame-wide `shell.overlay` layer. Messages, code and controls now paint above the fish; the canvas is full opacity on the blank hero and softened to 0.62 in an active conversation.

## 1.0.1

- Fish dashes keep the lighter secondary label ink and the 0.55–0.9 alpha range, so darkening the sharks does not darken the small fish.
- README rewritten in a standard open-source format.

## 1.0.0

- Initial release.
- Transparent, click-through ASCII aquarium for the DeepSeek Harness Web UI: three sharks and fish schools drawn on a full-viewport overlay canvas.
- Engine ported from the MIT-licensed `ascii-sharks` project with transparency, theme-aware monochrome ink, a finer glyph grid, glyph-only sharks, larger fish glyphs and a calmer pace.
- Builds to a single dependency-free `client.js`; ships with a headless engine smoke test and a client wiring test.
