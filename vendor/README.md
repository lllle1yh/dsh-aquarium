# vendor/ - the ported ascii-sharks engine

The ambient aquarium is the **real upstream** MIT-licensed `ascii-sharks`
renderer and simulation, mechanically ported into one dependency-free browser
chunk. No shark geometry, glyph or shading rule is hand-written here: the only
authored code is the plumbing in `engine-adapter.js`. Upstream copyright notice:
`LICENSE.ascii-sharks`.

## Files

| File | Role |
| --- | --- |
| `upstream/*.ts` | Vendored copies of `math.ts`, `species.ts`, `world.ts`, `renderer.ts` plus upstream's `engine.ts` (reference only - our adapter replaces its loop), `README.md` and `LICENSE`. Minimal divergences are marked inline with `[dsh-aquarium patch a..k]`. |
| `engine-adapter.js` | The only hand-written engine code: fixed-timestep loop, resize/DPR, pause/resume, retint, calm motion, density. |
| `build-engine.mjs` | Mechanical build: strips TypeScript (`node:module` `stripTypeScriptTypes`, `mode: "transform"`), removes import/export syntax, appends the adapter, writes `aquarium-engine.js`, runs `node --check`. |
| `aquarium-engine.js` | **Generated. Do not edit.** Plain ES2020, no imports/exports, no dependencies, no DOM at load time. |
| `smoke.mjs` | Headless contract test for the generated chunk. |

The plugin's root `build.mjs` concatenates `vendor/aquarium-engine.js` ahead of
`src/client.js` into the single served `client.js`.

## API

```js
const aquarium = createAquarium(canvas, {
  color: 'rgb(150, 158, 170)', // shark glyph ink; CSS colour
  fishColor: 'rgb(150, 158, 170)', // optional lighter fish-dash ink
  washColor: 'rgb(72, 145, 205)',  // optional water wash behind shark glyphs
  opacity: 1,                  // 0..1 alpha budget, default 1 (0 clears only)
  density: 1,                  // fish population scale (170 fish per unit)
  reducedMotion: false,        // settle the world, draw one still frame
});
aquarium.setColor(color, fishColor?); // live retint (theme flip); also repaints while paused
aquarium.pause();              // stop RAF, keep the last frame
aquarium.resume();
aquarium.destroy();            // cancel RAF, disconnect observers, remove listeners, clear
```

Exactly those four methods are returned. There are no pointer/touch listeners,
no `document` access, no CSS and no opaque painting.

## Upstream patches (review them in `upstream/`)

- **a. Transparent background** (`upstream/renderer.ts`): upstream's
  `paintBackground()` filled the canvas black and drew a grid; the canvas also
  used `{ alpha: false }` with an off-screen background canvas. The port keeps
  the alpha channel, drops the background canvas/grid, and starts **every
  frame** with a full `clearRect` of the backing store.
- **b. One neutral ink** (`upstream/renderer.ts`): upstream's `DOT_RGB`,
  `DOT_BASE_ALPHA`, `ACCENTS`, per-species `tint`s and literal
  black/white/accent hexes are no longer painted. Every glyph choice, silhouette
  sample and shade decision is upstream's; only the colour mapping changed to
  `rgba(ink, alpha)`, where the host passes its primary label colour (deeper
  neutral grey, follows light/dark). Alpha budget: glyphs 0.32-0.78 by shade,
  eye 0.88, dots/heat 0.1-0.5. The upstream species `tint` data is kept
  (marked unused) so the shape tables stay byte-comparable with upstream.
- **c. Calm motion** (`engine-adapter.js`): one commented place scales every
  fixed simulation tick to `0.45x` wall-clock time. Upstream schooling, alarm
  contagion and predation behaviour are untouched.
- **d. Fewer animals** (`engine-adapter.js` + `upstream/world.ts`): the adapter
  passes two `classic` sharks (sizes `1`, `0.78`) and one `mako` (`0.7`)
  instead of upstream's four-shark default, and `World` gained an optional
  `maxFish` constructor argument that caps the seeded population.
- **e. Density** (`engine-adapter.js`): `density` (clamped `0.2-3`, default 1)
  scales the fish cap to `170 x density` with a floor of 24.
- **f. No input/DOM** (`engine-adapter.js`): the adapter instantiates the
  upstream `World` + `AsciiRenderer` directly instead of `OceanEngine`, which
  would install pointer/splash listeners and touch `document`. RAF is via
  `window`, DPR is capped at 2, and `ResizeObserver` is backed by a window
  `resize` listener.
- **g. Finer blocks** (`upstream/renderer.ts`): the cell size went from
  `width / 124` clamped 8..13 to `width / 200` clamped 6..9, roughly doubling
  the glyph grid so a turning shark still reads as a body. The glyph font
  derives from the cell height, so proportions are preserved.
- **h. Solid shape while turning** (`upstream/renderer.ts`): upstream required
  0.6 sub-cell coverage for a solid cell, which left holes in a turning pose;
  0.45 keeps the torso filled and only the silhouette edge anti-aliased.
- **j. Pure ASCII sharks** (`upstream/renderer.ts`): the grey solid-cell
  `fillRect` wash was removed. Every shark cell is a glyph from upstream's
  ramps (`:;t%SX8#@`, fins `%;tS:`, ridge `@8%`, edges, eye `o`), like the
  ASCII art in upstream's README. (Patch n adds a coloured wash back behind the
  glyphs; the glyphs themselves remain the only ink.)
- **k. Visible small fish** (`upstream/renderer.ts`): fish dashes get their own
  larger font (`max(11, ch * 1.15)` px) and the fish alpha budget is raised to
  0.55-0.9, so schools read as swimming dashes instead of dust. `drawSharks`
  restores the shark font afterwards.
- **l. Bigger cast** (`upstream/world.ts`): the shark length base goes from
  `clamp(minSide * 0.44, 170, 430)` to `clamp(minSide * 0.56, 210, 560)` px,
  so all three sharks read larger while the layer stays transparent and
  click-through.
- **m. Soft fish ink** (`upstream/renderer.ts` + `engine-adapter.js`): the fish
  dashes keep their own, lighter ink (`fishColor`, the host's secondary label
  colour) instead of sharing the deeper shark ink, so darkening the sharks
  never darkens the `-` schools. `setColor(color, fishColor)` updates both.
- **n. Water-colour wash** (`upstream/renderer.ts` + `engine-adapter.js`): a
  translucent wash (`washColor`, default `rgb(72, 145, 205)`, alpha `0.26 x`
  shade) is filled behind each solid shark cell so the silhouette reads as its
  own shape rather than stray text. Shark/fish glyph ink stays neutral; the
  wash has its own `setWash()` and is passed through the `washColor` option.

## Tuning numbers

- Fixed step `1/60 s`, accumulator cap 4 steps, motion scale `0.45`.
- Sharks: `classic 1.0`, `classic 0.78`, `mako 0.7` (relative sizes; base
  length is `clamp(minSide * 0.56, 210, 560)` px, patch l).
- Reduced motion: settle to 4 simulated seconds (<= 600 steps), then one frame.
- Fish budget: `max(24, round(170 x density))`.
- DPR: `min(devicePixelRatio, 2)`.
- Ink: sharks use the theme's primary label colour (deep neutral grey); fish
  keep the lighter secondary label colour. Both follow light/dark. Shark solid
  cells get the water-blue wash (patch n).
- Cell size (patch g), the coverage threshold (patch h), shark glyphs and the
  wash (patches j/n) and fish size/alpha (patch k) live in
  `upstream/renderer.ts`.

## Rebuild and verify

```sh
node vendor/build-engine.mjs   # writes vendor/aquarium-engine.js, runs node --check
node --check vendor/aquarium-engine.js
node vendor/smoke.mjs          # prints "smoke ok ..."
```

`smoke.mjs` evaluates the chunk with a fake 2D context/rAF and asserts: no ESM,
no `document` at load/mount time, the exact four API keys, a full `clearRect`
before any paint on every frame, no opaque/full-canvas fills and no gradients,
translucent ink, pause/resume idempotency with the last frame kept, live retint
(including while paused), DPR cap, paused-resize repaint, reduced-motion single
frame, independent tints for two instances, and full teardown.
