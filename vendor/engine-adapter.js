/**
 * engine-adapter.js -?the only hand-written engine code.
 *
 * Everything above this file in the generated chunk is the upstream
 * MIT-licensed "ascii-sharks" source (math / species / world / renderer),
 * mechanically ported by build-engine.mjs. This adapter is the plumbing only:
 * a fixed-timestep canvas loop around the upstream World + AsciiRenderer.
 * It deliberately does NOT use upstream OceanEngine, which installs pointer
 * and splash listeners we do not want in a background layer.
 *
 * No imports/exports, no DOM work at module evaluation time, no CSS.
 *
 * Public API (exactly four methods):
 *   const aquarium = createAquarium(canvas, {
 *     color: "rgb(140,200,235)", // CSS colour: hex / rgb(a) / hsl(a) / named
 *     opacity: 1,                // 0..1 global alpha budget, default 1
 *     density: 1,                // fish-population scale (140-200 per unit)
 *     reducedMotion: false,      // settle the world, draw one still frame
 *   });
 *   aquarium.setColor(colour); aquarium.pause(); aquarium.resume();
 *   aquarium.destroy();
 */

// Fixed simulation tick: the accumulator below runs on the frame clock while
// the world advances by AQ_STEP * AQ_MOTION_SCALE per tick.
var AQ_STEP = 1 / 60;
var AQ_MAX_STEPS = 4;
// [dsh-aquarium patch c] Calm motion: the whole simulation advances at 0.45x
// real time. This is the single place the slowdown is applied; the upstream
// schooling / predation behaviour is untouched.
var AQ_MOTION_SCALE = 0.45;
var AQ_MAX_DPR = 2;

var AQ_DEFAULT_COLOR = "rgb(150,205,235)";
// [dsh-aquarium patch n] Soft water-blue under the shark glyphs; set by
// `washColor` so the drawn silhouette stands apart from neutral UI text.
var AQ_DEFAULT_WASH = "rgb(72,145,205)";
var AQ_DEFAULT_OPACITY = 1;
var AQ_DEFAULT_DENSITY = 1;
var AQ_DENSITY_MIN = 0.2;
var AQ_DENSITY_MAX = 3;

// [dsh-aquarium patch d] Fish budget: ~170 per density unit (the middle of the
// requested 140-200 band), with a floor so the tank never looks empty.
var AQ_FISH_PER_DENSITY = 170;
var AQ_FISH_MIN = 24;

// Two big classic sharks plus one mako, sizes relative to the biggest. This
// replaces the upstream four-shark default; every shape is upstream's.
var AQ_SHARKS = [
  { kind: "classic", size: 1 },
  { kind: "classic", size: 0.78 },
  { kind: "mako", size: 0.7 },
];

// Reduced motion: settle the world for a few (simulated) seconds, then render
// exactly one still frame.
var AQ_SETTLE_SECONDS = 4;
var AQ_SETTLE_MAX_STEPS = 600;

// ── small helpers (pure) ────────────────────────────────────────────────────

function aqClamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function aqNow() {
  if (typeof performance !== "undefined" && performance && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function aqNumber(value, fallback) {
  var n = typeof value === "number" ? value : parseFloat(value);
  return isFinite(n) ? n : fallback;
}

function aqOpacity(value) {
  return aqClamp(aqNumber(value, AQ_DEFAULT_OPACITY), 0, 1);
}

function aqDensity(value) {
  return aqClamp(aqNumber(value, AQ_DEFAULT_DENSITY), AQ_DENSITY_MIN, AQ_DENSITY_MAX);
}

// ── CSS colour parsing -?[r, g, b] ──────────────────────────────────────────

var AQ_NAMED_COLORS = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  silver: [192, 192, 192],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  whitesmoke: [245, 245, 245],
  gainsboro: [220, 220, 220],
  lightgray: [211, 211, 211],
  lightgrey: [211, 211, 211],
  darkgray: [169, 169, 169],
  darkgrey: [169, 169, 169],
  dimgray: [105, 105, 105],
  dimgrey: [105, 105, 105],
  slategray: [112, 128, 144],
  slategrey: [112, 128, 144],
  darkslategray: [47, 79, 79],
  darkslategrey: [47, 79, 79],
  steelblue: [70, 130, 180],
  cadetblue: [95, 158, 160],
  skyblue: [135, 206, 235],
  lightblue: [173, 216, 230],
  lightsteelblue: [176, 196, 222],
  cornflowerblue: [100, 149, 237],
  royalblue: [65, 105, 225],
  dodgerblue: [30, 144, 255],
  deepskyblue: [0, 191, 255],
  aqua: [0, 255, 255],
  cyan: [0, 255, 255],
  teal: [0, 128, 128],
  navy: [0, 0, 128],
  blue: [0, 0, 255],
  mediumblue: [0, 0, 205],
  darkblue: [0, 0, 139],
  midnightblue: [25, 25, 112],
  green: [0, 128, 0],
  darkgreen: [0, 100, 0],
  seagreen: [46, 139, 87],
  mediumseagreen: [60, 179, 113],
  lightgreen: [144, 238, 144],
  springgreen: [0, 255, 127],
  turquoise: [64, 224, 208],
  darkturquoise: [0, 206, 209],
  red: [255, 0, 0],
  darkred: [139, 0, 0],
  crimson: [220, 20, 60],
  tomato: [255, 99, 71],
  coral: [255, 127, 80],
  orange: [255, 165, 0],
  darkorange: [255, 140, 0],
  gold: [255, 215, 0],
  yellow: [255, 255, 0],
  purple: [128, 0, 128],
  rebeccapurple: [102, 51, 153],
  violet: [238, 130, 238],
  orchid: [218, 112, 214],
  magenta: [255, 0, 255],
  fuchsia: [255, 0, 255],
  pink: [255, 192, 203],
  hotpink: [255, 105, 180],
  brown: [165, 42, 42],
  sienna: [160, 82, 45],
  tan: [210, 180, 140],
  beige: [245, 245, 220],
  ivory: [255, 255, 240],
};

function aqDefaultInk() {
  return [150, 205, 235];
}

function aqChannel(part) {
  var n = parseFloat(part);
  if (!isFinite(n)) return 0;
  if (part.indexOf("%") !== -1) n *= 2.55;
  return aqClamp(Math.round(n), 0, 255);
}

function aqHslToRgb(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  s = aqClamp(s, 0, 1);
  l = aqClamp(l, 0, 1);
  if (s === 0) {
    var g = Math.round(l * 255);
    return [g, g, g];
  }
  function hue(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }
  var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  var p = 2 * l - q;
  return [
    Math.round(hue(p, q, h + 1 / 3) * 255),
    Math.round(hue(p, q, h) * 255),
    Math.round(hue(p, q, h - 1 / 3) * 255),
  ];
}

/** Parse a CSS colour string; unknown/invalid values fall back to the default. */
function aqParseColor(value) {
  if (typeof value !== "string") return aqDefaultInk();
  var s = value.trim().toLowerCase();
  if (s === "") return aqDefaultInk();
  var named = Object.prototype.hasOwnProperty.call(AQ_NAMED_COLORS, s) ? AQ_NAMED_COLORS[s] : null;
  if (named) return named.slice();

  if (s.charAt(0) === "#") {
    var hex = s.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return aqDefaultInk();
    if (hex.length === 3 || hex.length === 4) {
      return [
        parseInt(hex.charAt(0) + hex.charAt(0), 16),
        parseInt(hex.charAt(1) + hex.charAt(1), 16),
        parseInt(hex.charAt(2) + hex.charAt(2), 16),
      ];
    }
    if (hex.length === 6 || hex.length === 8) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
    return aqDefaultInk();
  }

  var rgbMatch = /^rgba?\(([^)]*)\)$/.exec(s);
  if (rgbMatch) {
    var rgbParts = rgbMatch[1].replace(/\//g, " ").split(/[\s,]+/).filter(Boolean);
    if (rgbParts.length >= 3) {
      return [aqChannel(rgbParts[0]), aqChannel(rgbParts[1]), aqChannel(rgbParts[2])];
    }
    return aqDefaultInk();
  }

  var hslMatch = /^hsla?\(([^)]*)\)$/.exec(s);
  if (hslMatch) {
    var hslParts = hslMatch[1].replace(/\//g, " ").split(/[\s,]+/).filter(Boolean);
    if (hslParts.length >= 3) {
      var hue = aqNumber(hslParts[0].replace("deg", ""), 0);
      var sat = aqNumber(hslParts[1], 0) / 100;
      var light = aqNumber(hslParts[2], 0) / 100;
      return aqHslToRgb(hue, sat, light);
    }
    return aqDefaultInk();
  }

  return aqDefaultInk();
}

// ── engine: fixed timestep, resize, pause/resume, retint ────────────────────

function AqEngine(canvas, options) {
  var opts = options || {};
  this.canvas = canvas;
  this.win = typeof window !== "undefined" && window ? window : null;
  this.destroyed = false;
  this.userPaused = false;
  this.raf = 0;
  this.last = 0;
  this.acc = 0;
  this.boundFrame = this.frame.bind(this);
  this.onResize = this.resize.bind(this);

  this.opacity = aqOpacity(opts.opacity);
  this.density = aqDensity(opts.density);
  this.reducedMotion = !!opts.reducedMotion;
  this.ink = aqParseColor(opts.color);
  // [dsh-aquarium patch m] Optional separate, lighter ink for the fish dashes.
  this.fishInk = opts.fishColor ? aqParseColor(opts.fishColor) : null;
  // [dsh-aquarium patch n] Optional water-wash colour behind the shark glyphs.
  this.washInk = aqParseColor(opts.washColor || AQ_DEFAULT_WASH);

  // [dsh-aquarium patch d] Density only scales the fish budget; the shark cast
  // is fixed, so the layer always reads as two big sharks and a mako.
  this.maxFish = Math.max(AQ_FISH_MIN, Math.round(AQ_FISH_PER_DENSITY * this.density));

  // Instantiate the upstream classes directly (not OceanEngine): its loop adds
  // pointer/splash listeners we do not want here.
  this.renderer = new AsciiRenderer(canvas);
  this.renderer.setOpacity(this.opacity);
  this.renderer.setInk(this.ink[0], this.ink[1], this.ink[2]);
  if (this.fishInk) this.renderer.setFishInk(this.fishInk[0], this.fishInk[1], this.fishInk[2]);
  this.renderer.setWash(this.washInk[0], this.washInk[1], this.washInk[2]);
  this.world = new World(AQ_SHARKS, undefined, this.maxFish);

  this.resizeObserver = null;
  var Observer = null;
  if (typeof ResizeObserver === "function") Observer = ResizeObserver;
  else if (this.win && typeof this.win.ResizeObserver === "function") Observer = this.win.ResizeObserver;
  if (Observer) {
    try {
      this.resizeObserver = new Observer(this.onResize);
      this.resizeObserver.observe(canvas);
    } catch (err) {
      this.resizeObserver = null;
    }
  }
  // Window resize is both the fallback when ResizeObserver is missing and a
  // cheap safety net when it is available.
  if (this.win && typeof this.win.addEventListener === "function") {
    this.win.addEventListener("resize", this.onResize);
  }

  this.resize();
  if (this.reducedMotion) {
    // resize() already settled and drew the still frame; this only covers the
    // case where the canvas was not measurable yet.
    if (this.world.time < AQ_SETTLE_SECONDS) this.drawStill();
  } else {
    this.schedule();
  }
}

AqEngine.prototype.requestFrame = function (callback) {
  if (!this.win || typeof this.win.requestAnimationFrame !== "function") return 0;
  return this.win.requestAnimationFrame(callback);
};

AqEngine.prototype.cancelFrame = function (id) {
  if (this.win && typeof this.win.cancelAnimationFrame === "function") {
    this.win.cancelAnimationFrame(id);
  }
};

AqEngine.prototype.resize = function () {
  if (this.destroyed) return;
  var rect = null;
  try {
    rect = this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null;
  } catch (err) {
    rect = null;
  }
  var W = rect && rect.width > 0 ? rect.width : this.canvas.clientWidth || this.canvas.width || 0;
  var H = rect && rect.height > 0 ? rect.height : this.canvas.clientHeight || this.canvas.height || 0;
  if (!(W >= 1) || !(H >= 1)) return;

  var dpr = 1;
  if (this.win && typeof this.win.devicePixelRatio === "number" && this.win.devicePixelRatio > 0) {
    dpr = this.win.devicePixelRatio;
  }
  dpr = Math.min(dpr, AQ_MAX_DPR);

  this.renderer.resize(W, H, dpr);
  this.world.resize(W, H, this.renderer.cellWidth, this.renderer.cellHeight);

  // Keep the current picture valid for a paused/reduced-motion layer: a resize
  // reallocates the bitmap, so the last frame must be repainted.
  if (this.reducedMotion) this.drawStill();
  else if (this.userPaused) this.renderer.render(this.world, AQ_STEP);
};

AqEngine.prototype.schedule = function () {
  if (this.destroyed || this.userPaused || this.reducedMotion) return;
  if (!this.win || typeof this.win.requestAnimationFrame !== "function") {
    this.renderer.render(this.world, AQ_STEP);
    return;
  }
  this.cancelFrame(this.raf);
  this.last = aqNow();
  this.raf = this.requestFrame(this.boundFrame);
};

AqEngine.prototype.stop = function () {
  if (this.raf) this.cancelFrame(this.raf);
  this.raf = 0;
  this.acc = 0;
};

AqEngine.prototype.frame = function (now) {
  this.raf = 0;
  // A callback queued before pause()/destroy() is a harmless no-op.
  if (this.destroyed || this.userPaused || this.reducedMotion) return;
  var dt = (now - this.last) / 1000;
  if (!(dt > 0)) dt = 0;
  if (dt > 0.1) dt = 0.1;
  this.last = now;
  this.acc += dt;
  var steps = 0;
  while (this.acc >= AQ_STEP && steps < AQ_MAX_STEPS) {
    // [dsh-aquarium patch c] The one slowdown point: one fixed tick of the
    // upstream simulation advances at 0.45x wall-clock time.
    this.world.step(AQ_STEP * AQ_MOTION_SCALE);
    this.acc -= AQ_STEP;
    steps++;
  }
  if (steps === AQ_MAX_STEPS) this.acc = 0;
  this.renderer.render(this.world, dt);
  this.raf = this.requestFrame(this.boundFrame);
};

/** Reduced motion: settle the ecosystem, then render exactly one still frame. */
AqEngine.prototype.drawStill = function () {
  if (this.destroyed) return;
  var guard = 0;
  while (this.world.time < AQ_SETTLE_SECONDS && guard < AQ_SETTLE_MAX_STEPS) {
    this.world.step(AQ_STEP * AQ_MOTION_SCALE);
    guard++;
  }
  this.renderer.render(this.world, AQ_STEP);
};

AqEngine.prototype.pause = function () {
  if (this.destroyed || this.userPaused) return;
  this.userPaused = true;
  this.stop();
};

AqEngine.prototype.resume = function () {
  if (this.destroyed || !this.userPaused) return;
  this.userPaused = false;
  if (this.reducedMotion) {
    this.drawStill();
    return;
  }
  this.schedule();
};

AqEngine.prototype.setColor = function (color, fishColor) {
  if (this.destroyed) return;
  this.ink = aqParseColor(color);
  this.renderer.setInk(this.ink[0], this.ink[1], this.ink[2]);
  if (typeof fishColor === "string") {
    this.fishInk = aqParseColor(fishColor);
    this.renderer.setFishInk(this.fishInk[0], this.fishInk[1], this.fishInk[2]);
  }
  // Retint the standing frame immediately when no frame will follow.
  if (this.userPaused || this.reducedMotion) {
    this.renderer.render(this.world, AQ_STEP);
  }
};

AqEngine.prototype.destroy = function () {
  if (this.destroyed) return;
  this.destroyed = true;
  this.stop();
  if (this.resizeObserver) {
    try {
      this.resizeObserver.disconnect();
    } catch (err) {
      /* ignore teardown races */
    }
    this.resizeObserver = null;
  }
  if (this.win && typeof this.win.removeEventListener === "function") {
    this.win.removeEventListener("resize", this.onResize);
  }
  try {
    this.renderer.clear();
  } catch (err) {
    /* ignore teardown races */
  }
};

/**
 * Mount the ambient aquarium on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {{ color?: string, opacity?: number, density?: number, reducedMotion?: boolean }} [options]
 * @returns {{ destroy: function(): void, pause: function(): void, resume: function(): void, setColor: function(string): void }}
 */
function createAquarium(canvas, options) {
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new Error("aquarium-engine: a canvas element is required");
  }
  var engine = new AqEngine(canvas, options || {});
  return {
    destroy: function () {
      engine.destroy();
    },
    pause: function () {
      engine.pause();
    },
    resume: function () {
      engine.resume();
    },
    setColor: function (color, fishColor) {
      engine.setColor(color, fishColor);
    },
  };
}
