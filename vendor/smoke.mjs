/**
 * Headless smoke test for vendor/aquarium-engine.js (the mechanically ported
 * ascii-sharks engine).
 *
 *   node vendor/smoke.mjs
 *
 * No DOM and no canvas: the engine chunk is evaluated with a minimal 2D-context
 * recorder and driven through a fake window/rAF loop. `document` is deliberately
 * absent, which proves the chunk does no DOM work at load or mount time. It
 * asserts the contract the host plugin relies on:
 *   - plain JS module (no ESM statements) that evaluates without a DOM,
 *   - every frame starts with a full clearRect of the backing store,
 *   - nothing paints an opaque or full-canvas rectangle; every fillStyle is a
 *     translucent rgba() derived from the tint and no gradient is ever used,
 *   - exactly the four-method public API,
 *   - pause/resume idempotency and "pause keeps the last frame",
 *   - setColor retints live (also while paused) without resetting the world,
 *   - DPR capped at 2; paused resize repaints the new bitmap,
 *   - reduced motion never schedules RAF and draws one settled still frame,
 *   - two instances keep independent tints,
 *   - no pointer/touch listeners; destroy disconnects observers, removes
 *     window listeners and clears the canvas.
 * Exit code is non-zero on the first failed assertion.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'aquarium-engine.js'), 'utf8');

// ── module-eval contract: plain JS, no ESM, no DOM needed at load time ──────
assert.ok(!/^\s*(?:import|export)\s/m.test(source), 'engine must not use ESM syntax');
assert.ok(!/\bdocument\b/.test(source), 'engine must not touch document');
assert.equal(typeof globalThis.document, 'undefined', 'smoke runs without a DOM on purpose');
const factory = new Function(`${source}\n;return { createAquarium: createAquarium };`)();
assert.equal(typeof factory.createAquarium, 'function');

// ── fake environment ────────────────────────────────────────────────────────
function rgbaAlpha(style) {
  const m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(style);
  return m ? Number(m[4]) : null;
}

/**
 * A canvas + recording 2D context. `cleared` tracks whether a full-backing-store
 * clearRect has happened since the last bitmap reallocation, so any paint call
 * before it fails the "every frame starts with a full clear" contract.
 */
function makeCanvas(width = 1280, height = 800) {
  const calls = {
    clearRect: [],
    fillRect: [],
    fillText: 0,
    fillStyles: new Set(),
    gradients: [],
  };
  let backingW = 0;
  let backingH = 0;
  let cleared = false;
  const gradient = {
    stops: [],
    addColorStop(offset, color) {
      this.stops.push([offset, color]);
    },
  };
  const ctx = {
    canvas: null,
    font: '',
    fillStyle: '',
    globalAlpha: 1,
    textBaseline: 'alphabetic',
    textAlign: 'start',
    setTransform() {},
    clearRect(x, y, w, h) {
      calls.clearRect.push({ x, y, w, h });
      if (x === 0 && y === 0 && w === canvas.width && h === canvas.height) cleared = true;
    },
    fillRect(x, y, w, h) {
      assert.ok(cleared, 'paint before a full clearRect (fillRect)');
      calls.fillRect.push({ x, y, w, h });
      calls.fillStyles.add(String(ctx.fillStyle));
    },
    fillText() {
      assert.ok(cleared, 'paint before a full clearRect (fillText)');
      calls.fillText += 1;
      calls.fillStyles.add(String(ctx.fillStyle));
    },
    createLinearGradient() {
      calls.gradients.push(gradient);
      return gradient;
    },
  };
  const canvas = {
    clientWidth: width,
    clientHeight: height,
    getBoundingClientRect: () => ({ width: canvas.clientWidth, height: canvas.clientHeight, left: 0, top: 0 }),
    getContext: () => ctx,
  };
  Object.defineProperty(canvas, 'width', {
    get: () => backingW,
    set(value) {
      backingW = value;
      cleared = false;
    },
  });
  Object.defineProperty(canvas, 'height', {
    get: () => backingH,
    set(value) {
      backingH = value;
      cleared = false;
    },
  });
  ctx.canvas = canvas;
  return { canvas, ctx, calls };
}

function installGlobals(dpr = 2) {
  const rafQueue = [];
  const winListeners = new Map();
  const observers = [];
  globalThis.window = {
    devicePixelRatio: dpr,
    requestAnimationFrame(cb) {
      rafQueue.push(cb);
      return rafQueue.length;
    },
    // Intentionally a no-op: like a real browser, a callback already handed to
    // the host may still fire after cancelAnimationFrame(). The engine must
    // treat that as a no-op.
    cancelAnimationFrame() {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
  };
  globalThis.ResizeObserver = class {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      observers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
  };
  const base = performance.now() + 1;
  const pump = (frames, stepMs = 16.7) => {
    for (let i = 0; i < frames; i += 1) {
      const cb = rafQueue.shift();
      if (cb === undefined) return i;
      cb(base + i * stepMs);
    }
    return frames;
  };
  return { rafQueue, winListeners, observers, pump };
}

function envelopeResize(canvas, w, h) {
  canvas.clientWidth = w;
  canvas.clientHeight = h;
}

function assertTransparent(canvas, calls, label) {
  assert.ok(calls.clearRect.length > 0, `${label}: expected clearRect calls`);
  const last = calls.clearRect.at(-1);
  assert.equal(last.x, 0);
  assert.equal(last.y, 0);
  assert.ok(last.w > 0 && last.h > 0);
  assert.ok(
    calls.clearRect.some((r) => r.w === canvas.width && r.h === canvas.height),
    `${label}: at least one clearRect must cover the full backing store`,
  );
  for (const r of calls.fillRect) {
    assert.ok(
      !(r.x <= 1 && r.y <= 1 && r.w >= canvas.clientWidth - 1 && r.h >= canvas.clientHeight - 1),
      `${label}: full-canvas fillRect`,
    );
    assert.ok(r.w * r.h <= canvas.clientWidth * canvas.clientHeight * 0.25, `${label}: oversized fillRect`);
  }
  let sawLowAlpha = false;
  for (const style of calls.fillStyles) {
    const a = rgbaAlpha(style);
    assert.ok(a !== null, `${label}: fillStyle must be rgba(), got ${style}`);
    assert.ok(a > 0 && a < 1, `${label}: fillStyle must stay translucent, got ${style}`);
    if (a <= 0.55) sawLowAlpha = true;
  }
  assert.ok(sawLowAlpha, `${label}: expected translucent ink (no opaque artwork)`);
  // The port paints no gradients at all; assert that stronger property and, in
  // case a future palette adds one, keep the capping guard too.
  assert.equal(calls.gradients.length, 0, `${label}: the ported engine must not use gradients`);
  for (const grad of calls.gradients) {
    for (const [, color] of grad.stops) {
      const a = rgbaAlpha(color);
      assert.ok(a !== null && a <= 0.1, `${label}: gradient stop too opaque: ${color}`);
    }
  }
}

// ── 1. running loop, transparency, API, DPR, teardown ───────────────────────
{
  const env = installGlobals(2);
  const { canvas, calls } = makeCanvas();
  const aquarium = factory.createAquarium(canvas, { color: 'rgb(140,200,235)', opacity: 1, density: 1 });
  assert.deepEqual(Object.keys(aquarium).sort(), ['destroy', 'pause', 'resume', 'setColor']);

  // The background layer must not subscribe to pointer/touch input at all.
  assert.deepEqual([...env.winListeners.keys()].sort(), ['resize']);

  env.pump(150);
  assert.ok(calls.fillText > 200, `expected many glyphs, got ${calls.fillText}`);
  assert.equal(canvas.width, 2560, 'backing store must scale by DPR');
  assert.equal(canvas.height, 1600);
  assertTransparent(canvas, calls, 'loop');

  aquarium.destroy();
  assert.ok(env.observers.every((o) => o.disconnected), 'destroy must disconnect observers');
  for (const set of env.winListeners.values()) assert.equal(set.size, 0, 'destroy must remove window listeners');
  assert.ok(
    calls.clearRect.some((r) => r.w === canvas.width && r.h === canvas.height),
    'destroy must clear the canvas',
  );
}

// ── 2. pause keeps the frame; resume animates again ─────────────────────────
{
  const env = installGlobals(2);
  const { canvas, calls } = makeCanvas();
  const aquarium = factory.createAquarium(canvas, {});
  env.pump(20);
  const glyphsBefore = calls.fillText;
  const clearsBefore = calls.clearRect.length;
  aquarium.pause();
  aquarium.pause(); // idempotent
  env.pump(20); // drains the already-queued callback; it must not paint
  assert.equal(calls.fillText, glyphsBefore, 'paused engine must not draw');
  assert.equal(calls.clearRect.length, clearsBefore, 'pause must keep the last frame');
  aquarium.resume();
  aquarium.resume(); // idempotent
  env.pump(10);
  assert.ok(calls.fillText > glyphsBefore, 'resume must restart the loop');
  aquarium.destroy();
}

// ── 3. live retint while paused; no world reset ─────────────────────────────
{
  const env = installGlobals(1);
  const { canvas, calls } = makeCanvas(800, 600);
  const aquarium = factory.createAquarium(canvas, { color: '#8fb4d8' });
  env.pump(20);
  aquarium.pause();
  env.pump(1); // drain the callback that was already queued before pause()
  calls.fillStyles.clear();
  const glyphsBefore = calls.fillText;
  aquarium.setColor('rgb(200,160,216)');
  const styles = [...calls.fillStyles];
  assert.ok(calls.fillText > glyphsBefore, 'setColor while paused must repaint');
  assert.ok(styles.length > 0, 'setColor while paused must repaint with the new ink');
  for (const style of styles) {
    // Glyph/dot ink follows the new colour; the soft water wash keeps its own colour.
    assert.match(style, /^rgba\((200,160,216|72,145,205),/, `unexpected retint: ${style}`);
  }
  assert.ok(
    styles.some((style) => style.startsWith('rgba(200,160,216,')),
    'setColor must repaint glyph ink with the new colour',
  );
  assert.equal(env.rafQueue.length, 0, 'a retint must not resurrect the paused loop');
  aquarium.destroy();
}

// ── 4. reduced motion: one settled frame, never animates ────────────────────
{
  const env = installGlobals(2);
  const { canvas, calls } = makeCanvas();
  const aquarium = factory.createAquarium(canvas, { reducedMotion: true });
  assert.equal(env.rafQueue.length, 0, 'reduced motion must not schedule RAF');
  const drawBefore = calls.fillText;
  assert.ok(drawBefore > 0, 'reduced motion must draw the settled frame');
  env.pump(10);
  assert.equal(calls.fillText, drawBefore, 'reduced motion must not animate');
  calls.fillStyles.clear();
  aquarium.setColor('steelblue');
  assert.ok(calls.fillText > drawBefore, 'setColor must repaint the still frame');
  for (const style of calls.fillStyles) assert.match(style, /^rgba\((70,130,180|72,145,205),/);
  assert.ok(
    [...calls.fillStyles].some((style) => style.startsWith('rgba(70,130,180,')),
    'setColor must repaint the still frame with the new ink',
  );
  assert.equal(env.rafQueue.length, 0, 'reduced motion must still not schedule RAF');
  aquarium.destroy();
}

// ── 5. resize + DPR cap; paused resize repaints ─────────────────────────────
{
  const env = installGlobals(3); // 3 must be capped to 2
  const { canvas, calls } = makeCanvas();
  const aquarium = factory.createAquarium(canvas, {});
  env.pump(10);
  assert.equal(canvas.width, 2560, 'DPR must be capped at 2');
  envelopeResize(canvas, 640, 480);
  env.observers[0].cb();
  assert.equal(canvas.width, 1280);
  aquarium.pause();
  env.pump(1); // drain the callback that was already queued before pause()
  const glyphs = calls.fillText;
  envelopeResize(canvas, 900, 700);
  env.observers[0].cb();
  assert.ok(calls.fillText > glyphs, 'a paused resize must repaint the new bitmap');
  assert.equal(env.rafQueue.length, 0, 'a paused resize must not restart RAF');
  aquarium.destroy();
}

// ── 6. two instances keep independent tints ─────────────────────────────────
{
  const env = installGlobals(1);
  const a = makeCanvas(800, 600);
  const b = makeCanvas(800, 600);
  const aquaA = factory.createAquarium(a.canvas, { color: 'rgb(10,20,30)' });
  const aquaB = factory.createAquarium(b.canvas, { color: 'rgb(200,210,220)' });
  env.pump(30);
  const stylesA = [...a.calls.fillStyles];
  const stylesB = [...b.calls.fillStyles];
  assert.ok(stylesA.length > 0 && stylesB.length > 0);
  // Glyph ink differs per instance; the shared water wash keeps its own colour.
  assert.ok(stylesA.some((s) => s.startsWith('rgba(10,20,30,')));
  assert.ok(stylesB.some((s) => s.startsWith('rgba(200,210,220,')));
  for (const s of stylesA) assert.match(s, /^rgba\((10,20,30|72,145,205),/);
  for (const s of stylesB) assert.match(s, /^rgba\((200,210,220|72,145,205),/);
  aquaA.destroy();
  aquaB.destroy();
}

// ── 7. opacity 0 clears but draws nothing ──────────────────────────────────
{
  const env = installGlobals(1);
  const { canvas, calls } = makeCanvas(800, 600);
  const aquarium = factory.createAquarium(canvas, { opacity: 0 });
  env.pump(10);
  assert.ok(calls.clearRect.length > 0, 'opacity 0 must still clear');
  assert.equal(calls.fillText, 0, 'opacity 0 must draw nothing');
  assert.equal(calls.fillRect.length, 0, 'opacity 0 must paint nothing');
  aquarium.destroy();
}

// ── 8. invalid options fall back, destroy is idempotent ────────────────────
{
  const env = installGlobals(1);
  const { canvas, calls } = makeCanvas(800, 600);
  const aquarium = factory.createAquarium(canvas, { color: 'not-a-colour', opacity: 'x', density: 99 });
  env.pump(15);
  assert.ok(calls.fillText > 0);
  // Prototype keys must not be mistaken for named colours.
  aquarium.setColor('__proto__');
  aquarium.setColor('toString');
  env.pump(2);
  assert.ok(calls.fillText > 0);
  aquarium.destroy();
  aquarium.destroy();
  aquarium.pause();
  aquarium.resume();
  aquarium.setColor('#fff');
  env.pump(3);
  assert.ok(calls.fillText > 0);
}

console.log(
  'smoke ok — ported ascii-sharks engine: transparent surfaces, four-method API, pause/resume, retint, DPR, reduced motion, teardown',
);
