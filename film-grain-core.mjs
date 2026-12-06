// Live film grain. Pure helpers; the host in script.js (initFilmGrain) owns the
// canvas, the timer and the listeners.
//
// The grain is one fixed canvas above the whole page, painted once with the same
// feTurbulence tile as the static --film-grain in styles.css. It shimmers by
// jumping between offsets within one tile, written as a transform from a plain
// interval at GRAIN_FPS. A CSS animation could keep the browser producing a frame
// on every display refresh; the interval lets it idle between ticks, and each
// tick is a compositor-only transform: no layout and no repaint.

// CSS px. Keep in step with the 180px --film-grain tile in styles.css.
export const GRAIN_TILE = 180;
export const GRAIN_FPS = 10;
// Per-theme strength of the static tiles in styles.css. The canvas is painted
// with the dark tile and dimmed in light theme by --film-grain-opacity.
export const GRAIN_ALPHA = { dark: 0.11, light: 0.085 };
// Highest backing resolution of the canvas, in device pixels per CSS pixel. The
// grain keeps its size in CSS pixels either way; a higher ratio draws each
// speck crisply instead of stretching 1x pixels into soft blocks. 2 matches
// the detail of the static tile on retina screens, and on a 3x phone still
// takes under half the memory of a full device-pixel layer.
export const GRAIN_PIXEL_RATIO = 2;

// The ratio for this screen: never above its own devicePixelRatio (a 1x
// monitor gains nothing from a 2x canvas), never above GRAIN_PIXEL_RATIO, and
// in half steps so a tile is always a whole number of device pixels and the
// pattern repeats exactly every GRAIN_TILE CSS pixels.
export function grainPixelRatio(devicePixelRatio = 1, cap = GRAIN_PIXEL_RATIO) {
  const ratio = Math.round((Number(devicePixelRatio) || 1) * 2) / 2;
  return Math.max(1, Math.min(cap, ratio));
}

const BASE_FREQUENCY = 0.85;
const OCTAVES = 3;

const round = (value) => Number(value.toFixed(4));

// The tile as an SVG data URL. `scale` renders it larger with the frequency
// lowered to match, so the grain keeps its size in CSS pixels.
export function grainTileSvg({ alpha = GRAIN_ALPHA.dark, scale = 1 } = {}) {
  const size = Math.round(GRAIN_TILE * scale);
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>` +
    `<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${round(BASE_FREQUENCY / scale)}' numOctaves='${OCTAVES}' stitchTiles='stitch'/>` +
    `<feColorMatrix values='2 0 0 0 -.5 2 0 0 0 -.5 2 0 0 0 -.5 0 0 0 0 ${alpha}'/></filter>` +
    `<rect width='100%' height='100%' filter='url(#n)'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// Distance between two offsets on the tile, which wraps in both directions.
export function wrappedDistance(a, b, tile = GRAIN_TILE) {
  const dx = Math.abs(a[0] - b[0]);
  const dy = Math.abs(a[1] - b[1]);
  return Math.hypot(Math.min(dx, tile - dx), Math.min(dy, tile - dy));
}

// A fixed loop of integer offsets within one tile. Each step, including the wrap
// from last to first, moves at least `minJump`, so the grain reads as fresh
// noise rather than a sliding texture. Seeded, so every visit plays the same
// loop and the tests can pin it.
export function grainOffsets({ count = 16, tile = GRAIN_TILE, minJump = tile / 4, seed = 0x5eed } = {}) {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = () => [Math.floor(random() * tile), Math.floor(random() * tile)];

  const offsets = [[0, 0]];
  while (offsets.length < count) {
    const candidate = pick();
    const previous = offsets[offsets.length - 1];
    const closesLoop = offsets.length === count - 1;
    if (wrappedDistance(candidate, previous, tile) < minJump) continue;
    if (closesLoop && wrappedDistance(candidate, offsets[0], tile) < minJump) continue;
    offsets.push(candidate);
  }
  return offsets;
}

export const grainShouldRun = ({ hidden = false, reducedMotion = false, saveData = false } = {}) =>
  !hidden && !reducedMotion && !saveData;

// The shimmer loop. `sync` starts or stops the interval to match the page state;
// while stopped nothing is scheduled at all, so the grain costs nothing and stays
// as a still frame.
export function createGrainLoop({ fps = GRAIN_FPS, offsets, apply, setTimer, clearTimer }) {
  const interval = Math.round(1000 / Math.max(1, fps));
  let index = 0;
  let timer = null;

  const tick = () => {
    index = (index + 1) % offsets.length;
    apply(offsets[index]);
  };

  return {
    interval,
    get running() { return timer !== null; },
    get offset() { return offsets[index]; },
    sync(state) {
      const run = grainShouldRun(state);
      if (run && timer === null) {
        timer = setTimer(tick, interval);
      } else if (!run && timer !== null) {
        clearTimer(timer);
        timer = null;
      }
      return run;
    },
  };
}
