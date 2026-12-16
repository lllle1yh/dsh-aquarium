# dsh-Aquarium

A transparent ASCII aquarium for the **DeepSeek Harness (DSH)** Web UI: three
gliding ASCII sharks (two classic + one mako) and a loose school of small fish
drifting across the app background, drawn only with monospace characters. The
layer is completely click-through and never paints an opaque surface, so the
host's own background and content stay visible.

![license](https://img.shields.io/badge/license-MIT-blue.svg)

## Features

- **Pure ASCII art** — every shark cell is a character from the upstream glyph
  ramps (`:;t%SX8#@`, fins `%;tS:`, ridge `@8%`, edge `.',``, eye `o`); no
  solid/colored block fills.
- **Transparent & unobtrusive** — a fixed full-viewport `<canvas>` in the
  `shell.overlay` slot with `pointer-events: none`; only `clearRect` + glyphs,
  no backdrop, no gradients, no pointer listeners.
- **Neutral monochrome ink** — sharks use the host theme's primary label colour
  (deeper on light themes, brighter on dark themes); fish keep the lighter
  secondary label colour so the `-` schools stay soft. Both automatically follow
  a theme switch. No aquarium blue tint.
- **Calm motion** — upstream `ascii-sharks` schooling / pursuit / predation
  simulation slowed to ~0.45×, with a finer glyph grid (≈2× blocks) so turning
  sharks stay readable.
- **Small fish visible** — the fish school dashes get a larger font so they read
  as swimming schools rather than dust, while staying lighter than the sharks.
- **Three sharks, larger cast** — base length `clamp(minSide * 0.56, 210, 560)`
  px, relative sizes 1.0 / 0.78 / 0.7.
- **Respectful** — pauses when the tab is hidden, renders one still frame under
  `prefers-reduced-motion`, cleans up observers/listeners/RAF on unmount.

## Install

Requires DeepSeek Harness with the Web UI (tested against DSH desktop 0.2.1).

**From the DSH plugin manager** (recommended for Desktop): open **插件 →
创建你的插件 / 添加** → choose this repository's directory, or install the
GitHub repository as a plugin source if your build supports `github:` specs.

**From the CLI** (Web profiles):

```powershell
dsh plugin --profile <profile> add github:lllle1yh/dsh-aquarium
```

After installation, fully restart DeepSeek Harness once so the Client module
is composed into the page (a plain page refresh may not pick up a new client
bundle generation; subsequent edits are picked up by the Host's client-bundle
watcher and a refresh).

The plugin registers itself as **水族馆 / Aquarium** in the plugin list; it has
no settings page — tune the constants described below and rebuild.

## Layout

```
dsh-Aquarium/
  package.json            Harness bundle manifest (Host row + Client half)
  cordis.patch.yml        inserts the `dsh-aquarium` plugin row
  index.js                Host half (no Host behaviour; exists for inventory)
  client.js               GENERATED single-file Client module served to the browser
  src/client.js           authored Client glue: shell.overlay registration + React hook
  vendor/upstream/*.ts    vendored upstream ascii-sharks sources (MIT), patches a-l
  vendor/engine-adapter.js  authored plumbing: fixed loop, resize/DPR, pause/resume, retint
  vendor/aquarium-engine.js  GENERATED engine chunk (plain JS, no imports)
  vendor/build-engine.mjs strips types from vendor/upstream and writes the engine chunk
  vendor/smoke.mjs        headless contract test for the engine
  build.mjs               concatenates vendor engine + src/client.js -> client.js
  test/glue.mjs           headless wiring test for the generated client.js
  locale/{en,zh}.json     plugin title/description shown in the plugin manager
  icon.svg                plugin icon
```

## Build & test

```sh
node vendor/build-engine.mjs   # rebuild the engine chunk from vendor/upstream
node build.mjs                 # inline it into the served client.js
node vendor/smoke.mjs          # engine contract test (transparency, API, lifecycle)
node test/glue.mjs             # generated-client wiring test (slot, theme, visibility, teardown)
```

No bundler or runtime dependency is needed: the client module inlines the
engine as plain ES2020.

## Where it renders

The Client half registers one entry in the `shell.overlay` slot (the frame-wide,
click-through layer above every column) and renders a fixed, full-viewport
`<canvas>` with `pointer-events: none`. The engine keeps the canvas fully
transparent — every frame starts with a full `clearRect` and only glyphs are
painted — so the app's own background and content stay visible underneath.

The glyph tone follows `--dsw-alias-label-primary` (resolved from the canvas's
computed `color`) and is re-read whenever the host flips light/dark.
`prefers-reduced-motion` settles the scene into a single still frame; the
animation also pauses while the tab is hidden.

## Tuning

- `src/client.js`: `LOOK.opacity`, `LOOK.density`, and the ink CSS variable.
- `vendor/upstream/renderer.ts`: cell size (`width / 200`, clamped 6–9), glyph
  alpha budget (`GLYPH_ALPHA_*`, `EYE_ALPHA`, `FISH_ALPHA_*`), solid-coverage
  threshold, block fill (disabled), fish font.
- `vendor/upstream/world.ts`: shark base length and fish cap.
- `vendor/engine-adapter.js`: shark cast, motion scale (0.45), fish budget,
  fixed timestep, DPR cap.
- Rebuild after editing (`node vendor/build-engine.mjs && node build.mjs`).

Every divergence from upstream is marked inline with
`[dsh-aquarium patch a-l]`; see `vendor/README.md` for the patch list.

## Credits & license

- Engine and simulation: **ascii-sharks** by drewdi — MIT, upstream
  <https://github.com/stackedlol/ascii-sharks>, vendored under `vendor/upstream/`
  with the original license at `vendor/LICENSE.ascii-sharks`.
- Plugin glue, DSH integration, transparency/ink/motion adaptations: MIT,
  see `LICENSE`.
