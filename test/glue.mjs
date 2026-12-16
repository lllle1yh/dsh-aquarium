/**
 * Headless glue test for the generated Client module.
 *
 *   node test/glue.mjs
 *
 * Runs the real generated client.js inside a minimal DOM/React stand-in and
 * checks the wiring that the browser cannot tell us about from here:
 *   - the module registers one entry in `shell.overlay` with our id/order,
 *   - the entry mounts the aquarium engine on a click-through fixed canvas,
 *   - the theme listener retints the art and the visibility handler pauses it,
 *   - unmount runs teardown (observers/listeners/RAF released, canvas cleared),
 *   - no frame ever paints an opaque full-canvas rectangle.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const clientPath = join(here, '..', 'client.js');
const source = readFileSync(clientPath, 'utf8');
assert.match(source, /window\.__ModuleLoader__\.load\(/, 'client.js is not a Harness client module');

// ── fake canvas / 2D context ────────────────────────────────────────────────
const calls = { fillText: 0, fillRect: 0, clearRect: 0, fullCanvasFills: [] };
const gradient = { addColorStop() {} };
const ctx2d = {
  font: '',
  fillStyle: '',
  globalAlpha: 1,
  textBaseline: 'top',
  textAlign: 'left',
  setTransform() {},
  clearRect(x, y, w, h) {
    calls.clearRect++;
    if (x === 0 && y === 0 && w === 1280 && h === 800) calls.clearCleared = true;
  },
  fillRect(x, y, w, h) {
    calls.fillRect++;
    if (w >= 1280 * 0.98 && h >= 800 * 0.98) calls.fullCanvasFills.push({ x, y, w, h });
  },
  fillText() {
    calls.fillText++;
  },
  createLinearGradient() {
    return gradient;
  },
};
const canvasElement = {
  width: 0,
  height: 0,
  style: {},
  clientWidth: 1280,
  clientHeight: 800,
  getBoundingClientRect: () => ({ width: 1280, height: 800, left: 0, top: 0 }),
  getContext: () => ctx2d,
};

// ── fake window / document ───────────────────────────────────────────────────
const rafQueue = [];
const winListeners = new Map();
const docListeners = new Map();
const motionListeners = new Set();
const mediaQuery = {
  matches: false,
  addEventListener: (type, fn) => motionListeners.add(fn),
  removeEventListener: (type, fn) => motionListeners.delete(fn),
};

globalThis.window = {
  devicePixelRatio: 2,
  innerWidth: 1280,
  innerHeight: 800,
  getComputedStyle: () => ({ color: 'rgb(150, 170, 190)', backgroundColor: 'rgb(255, 255, 255)' }),
  matchMedia: () => mediaQuery,
  requestAnimationFrame: (cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  },
  cancelAnimationFrame: () => {},
  addEventListener: (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type).add(fn);
  },
  removeEventListener: (type, fn) => winListeners.get(type)?.delete(fn),
};

globalThis.document = {
  hidden: false,
  body: { hasAttribute: () => false, getAttribute: () => null, style: { setProperty() {} }, setAttribute() {}, removeAttribute() {} },
  documentElement: { style: {}, getAttribute: () => null },
  addEventListener: (type, fn) => {
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type).add(fn);
  },
  removeEventListener: (type, fn) => docListeners.get(type)?.delete(fn),
};

class FakeObserver {
  observe() {}
  disconnect() {
    this.disconnected = true;
  }
}
globalThis.ResizeObserver = FakeObserver;
globalThis.MutationObserver = class extends FakeObserver {
  constructor(cb) {
    super();
    this.cb = cb;
  }
};

// ── capture the module factory ──────────────────────────────────────────────
let definition = null;
globalThis.window.__ModuleLoader__ = {
  load(def) {
    definition = def;
  },
};

await import(pathToFileURL(clientPath).href);
assert.ok(definition, 'loader.load was not called');
assert.equal(definition.id, 'dsh-aquarium', 'client module id must equal the package name');

// ── fake React ──────────────────────────────────────────────────────────────
const effects = [];
const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useRef: () => ({ get current() { return canvasElement; } }),
  useEffect: (fn) => {
    const cleanup = fn();
    effects.push(cleanup);
  },
};
const factory = definition.factory(fakeReact ? (name) => {
  assert.equal(name, 'react');
  return fakeReact;
} : undefined);
assert.deepEqual(factory.inject, ['slots']);

// ── fake Cordis context + slot registry ─────────────────────────────────────
const registrations = [];
const ctxListeners = new Map();
const ctx = {
  effect(fn) {
    const cleanup = fn();
    return cleanup;
  },
  on(name, listener) {
    if (!ctxListeners.has(name)) ctxListeners.set(name, new Set());
    ctxListeners.get(name).add(listener);
    return () => ctxListeners.get(name).delete(listener);
  },
  slots: {
    inject(ownerKey, callback) {
      assert.equal(ownerKey, 'conversation.hero.frame');
      return callback();
    },
    register(options, component) {
      registrations.push({ options, component });
      return () => {};
    },
  },
};

factory.apply(ctx);
assert.equal(registrations.length, 1, 'exactly one slot entry expected');
const registration = registrations[0];
assert.equal(registration.options.name, 'conversation.hero.frame');
assert.equal(registration.options.id, 'dsh-aquarium');

// ── mount (HOC frame: canvas behind children) ───────────────────────────────
const children = { type: 'div', props: { 'data-test-child': true } };
const wrapperTree = registration.component({ hero: true, children });
assert.equal(typeof wrapperTree.type, 'function', 'entry must render the aquarium component');
const tree = wrapperTree.type(wrapperTree.props);
assert.equal(tree.type, 'div', 'entry must render a wrapper element');
const wrapperStyle = tree.props.style;
assert.equal(wrapperStyle.position, 'relative');
assert.equal(wrapperStyle.isolation, 'isolate');
assert.equal(wrapperStyle.pointerEvents, undefined, 'the HOC must not block pointer events');
assert.equal(tree.props['aria-hidden'], undefined, 'the wrapper contains the conversation and must stay accessible');
const canvasNode = tree.children[0];
assert.equal(canvasNode.type, 'canvas', 'entry must render a canvas');
assert.equal(canvasNode.props.style.zIndex, -1, 'canvas must sit behind the conversation content');
assert.equal(canvasNode.props.style.pointerEvents, 'none');
assert.equal(canvasNode.props.style.opacity, '1', 'hero uses full opacity');
assert.equal(tree.children[2], children, 'children must be rendered unchanged after the canvas');

// Pump ~90 fake frames through the engine's rAF loop.
const pump = (frames) => {
  for (let i = 0; i < frames; i++) {
    const cb = rafQueue.shift();
    if (cb === undefined) break;
    cb(performance.now() + i * 16.7);
  }
};
pump(90);
assert.ok(calls.fillText > 0, 'engine never drew a glyph');
assert.equal(calls.fullCanvasFills.length, 0, 'engine painted an opaque full-canvas rectangle');
const beforePause = rafQueue.length;
assert.ok(beforePause > 0, 'engine loop is not scheduled');

// ── theme flip retints ──────────────────────────────────────────────────────
let paintBefore = calls.fillText;
const themeListeners = ctxListeners.get('theme/change');
assert.ok(themeListeners && themeListeners.size > 0, 'no theme listener registered');
for (const listener of themeListeners) listener();
pump(10);
assert.ok(calls.fillText > paintBefore, 'retint did not repaint');

// ── hidden tab pauses, visible resumes ──────────────────────────────────────
const visListeners = docListeners.get('visibilitychange');
assert.ok(visListeners && visListeners.size > 0, 'no visibility handler');
globalThis.document.hidden = true;
for (const fn of visListeners) fn();
const drained = rafQueue.length;
pump(5);
assert.equal(rafQueue.length, 0, 'engine kept scheduling frames while the tab was hidden');
globalThis.document.hidden = false;
for (const fn of visListeners) fn();
assert.ok(rafQueue.length > 0, 'engine did not resume after the tab became visible');
pump(2);

// ── unmount teardown ───────────────────────────────────────────────────────
assert.equal(effects.length, 1, 'component must register one effect');
const clearBefore = calls.clearRect;
effects[0]();
assert.ok(calls.clearRect > clearBefore, 'destroy did not clear the canvas');
for (const listeners of ctxListeners.values()) assert.equal(listeners.size, 0, 'theme listener leaked');
for (const listeners of docListeners.values()) assert.equal(listeners.size, 0, 'document listener leaked');
for (const listeners of winListeners.values()) assert.equal(listeners.size, 0, 'window listener leaked');
assert.equal(motionListeners.size, 0, 'reduced-motion listener leaked');

console.log(
  `glue ok -?glyphs: ${calls.fillText}, frames cleared: ${calls.clearRect}, opaque fills: ${calls.fullCanvasFills.length}`,
);
