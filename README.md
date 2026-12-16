# dsh-Aquarium

A transparent ASCII aquarium plugin for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web UI. Three ASCII sharks and a school of small fish drift slowly across the app background, drawn entirely with monospace glyphs on a click-through canvas.

![License](https://img.shields.io/badge/license-MIT-blue.svg)

## Features

- **Pure ASCII artwork** — sharks are rendered glyph-by-glyph from the upstream `ascii-sharks` shape and shading model: no bitmap assets and no solid block fills.
- **Behind the conversation, click-through** — the canvas sits behind the conversation content (the same frame seat the built-in home whale uses) and never draws an opaque backdrop, so messages, code and controls always paint on top. Pointer events pass straight through.
- **Theme-aware monochrome ink** — sharks use the host theme's primary label colour and fish use the lighter secondary label colour; both follow light and dark themes without a hard-coded tint.
- **Calm motion** — the upstream schooling, pursuit and predation simulation runs at a reduced pace. Sharks cruise in gently curving paths while fish schools scatter and regroup.
- **Larger cast, finer grid** — three sharks (two classic and one mako) at a larger base size, on a finer glyph grid so silhouettes stay readable while turning.
- **Reduced motion and visibility handling** — the scene settles into a still frame under `prefers-reduced-motion` and pauses while the tab is hidden.
- **No runtime dependencies** — the browser module inlines the engine and requires only DSH's own Web runtime.

## Requirements

- DeepSeek Harness with a Web UI (Desktop or Web profile).
- [Node.js](https://nodejs.org/) 22 or newer is required only when rebuilding from source.

## Installation

### DSH plugin manager

1. Open **Plugins** in DeepSeek Harness.
2. Choose **Add plugin** / **Create your plugin** and point it at a local checkout of this repository, or add it from its Git source.
3. Enable **Aquarium** if it is not already enabled.
4. Restart DeepSeek Harness for the client module to be loaded.

### Command line

```powershell
# from the GitHub repository (Web profile shown; replace with your profile)
dsh plugin --profile web add github:lllle1yh/dsh-aquarium

# or from npm
dsh plugin --profile web add dsh-aquarium
```

Replace `web` with your Web profile name (for example `desktop`).

## Usage

After installation the aquarium lives inside the conversation area, behind its content: it wraps the conversation body via the `conversation.hero.frame` HOC slot and renders an absolutely positioned `<canvas>` with `z-index: -1` and `pointer-events: none` in an isolated wrapper. Messages, code blocks and controls paint above it, so the fish only show through in the blank space; it does not block clicks or re-lay out the conversation.

On the blank new-session hero the canvas runs at full opacity; behind an active conversation it is softened to 0.62 so it stays quiet under text.

The plugin currently has no settings page. Behaviour is defined by the constants listed under [Configuration](#configuration); edit them and rebuild.

## Configuration

| Setting | Where | Current value |
| --- | --- | --- |
| Layer opacity / fish density | `src/client.js` (`LOOK`) | `1` / `0.9` |
| Shark ink / fish ink | `src/client.js` | `--dsw-alias-label-primary` / `--dsw-alias-label-secondary` |
| Shark base length | `vendor/upstream/world.ts` | `clamp(minSide * 0.56, 210, 560)` px |
| Shark cast | `vendor/engine-adapter.js` (`AQ_SHARKS`) | classic 1.0, classic 0.78, mako 0.7 |
| Fish population cap | `vendor/engine-adapter.js` | `170 × density` (minimum 24) |
| Motion scale | `vendor/engine-adapter.js` | `0.45×` |
| Glyph grid | `vendor/upstream/renderer.ts` | cell width `width / 200`, clamped 6–9 px |
| Glyph alpha budget | `vendor/upstream/renderer.ts` | sharks 0.32–0.78, eye 0.88, fish 0.55–0.9 |
| Reduced motion | automatic | settles, then renders one frame |

After editing TypeScript sources under `vendor/upstream/`, rebuild the engine chunk and the client module:

```sh
npm run build:engine
npm run build
```

## Development

### Project structure

```
dsh-Aquarium/
├── package.json              DSH bundle manifest (Host row + Client module)
├── cordis.patch.yml          inserts the `dsh-aquarium` plugin row
├── index.js                  Host half (no Host behaviour; inventory only)
├── client.js                 generated single-file Client module served to the browser
├── src/
│   └── client.js             conversation.hero.frame HOC registration and React lifecycle glue
├── vendor/
│   ├── upstream/             vendored ascii-sharks sources (MIT), patched for DSH
│   ├── engine-adapter.js     fixed-timestep loop, resize/DPR, pause/resume, retinting
│   ├── aquarium-engine.js    generated plain-ES2020 engine chunk
│   ├── build-engine.mjs      strips TypeScript and concatenates the engine
│   ├── smoke.mjs             headless engine contract test
│   └── README.md             upstream patch list and engine notes
├── test/
│   └── glue.mjs              headless wiring test for the generated client module
├── locale/                   plugin title and description (en, zh)
└── icon.svg                  plugin icon
```

### Build

```sh
npm run build:engine   # vendor/upstream/*.ts -> vendor/aquarium-engine.js
npm run build          # vendor/aquarium-engine.js + src/client.js -> client.js
```

The build scripts require Node.js 22+ and use only Node built-ins. In particular, `vendor/build-engine.mjs` strips TypeScript with `node:module`'s type-stripping API.

### Tests

```sh
npm test
```

`vendor/smoke.mjs` exercises the engine headlessly with a stub canvas context; `test/glue.mjs` loads the generated client module and checks its slot registration and lifecycle wiring.

## How it works

- **Engine** — `vendor/upstream/` contains the MIT-licensed `ascii-sharks` renderer and world simulation with documented local patches: transparent clearing instead of an opaque backdrop, monochrome theme ink, a finer glyph grid, glyph-only sharks, larger fish glyphs and a calmer pace. Patches are marked inline as `[dsh-aquarium patch a-m]`.
- **Adapter** — `vendor/engine-adapter.js` owns the fixed-timestep loop, `ResizeObserver` handling (DPR capped at 2), visibility/reduced-motion behaviour, and live retinting.
- **Client** — `src/client.js` wraps the conversation body via the `conversation.hero.frame` HOC slot, places the canvas behind the content, resolves the theme colours from CSS custom properties, and tears everything down on unmount.
- **Build** — the generated `client.js` bundles the engine and glue into one dependency-free module for DSH's browser module loader.

## Credits

- [ascii-sharks](https://github.com/stackedlol/ascii-sharks) by drewdi — the original ASCII shark shapes, renderer and simulation, licensed under MIT. A copy of its license is included at `vendor/LICENSE.ascii-sharks` and `vendor/upstream/LICENSE`.
- DSH is developed by [DeepSeek](https://github.com/deepseek-ai).

## License

[MIT](LICENSE) © dsh-Aquarium contributors. Vendored upstream portions remain under their original MIT license.

## Community listing

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。
