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
// Per-theme grain strength: how opaque a speck gets per unit of distance from
// the noise's middle value. The canvas is painted at the light strength, the
// stronger of the two, and dimmed in dark theme by --film-grain-opacity
// (dark / light).
export const GRAIN_STRENGTH = { dark: 0.12, light: 0.3092 };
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

// The colour noise: its amplitude, and its frequency relative to the grain.
// Softer and blotchier than the grain, like the dye clouds of colour film.
const COLOUR_STRENGTH = 0.6;
const COLOUR_FREQUENCY = 0.5;

const round = (value) => Number(value.toFixed(4));

// The tile as an SVG data URL. `scale` renders it larger with the frequency
// lowered to match, so the grain keeps its size in CSS pixels.
//
// Each speck's colour is grey from the grain noise plus a little independent
// per-channel colour noise. Its opacity is the grain noise's distance from its
// middle value times `strength`, so the specks lighten and darken in equal
// measure and the grain averages out to nothing on midtones. A uniform alpha
// would lay a light grey haze over everything instead: at the old 0.11 it
// lifted black by about 20 levels for 5 levels of visible grain, which washed
// out the hero. Here black lifts by about 5 levels at most. Filters
// run in sRGB so the grey is centred on mid-grey as it looks on screen.
export function grainTileSvg({ strength = GRAIN_STRENGTH.light, scale = 1 } = {}) {
  const size = Math.round(GRAIN_TILE * scale);
  const frequency = round(BASE_FREQUENCY / scale);
  const g = round(strength);
  const half = round(strength / 2);
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>` +
    `<filter id='n' color-interpolation-filters='sRGB'>` +
    `<feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='${OCTAVES}' stitchTiles='stitch' result='l'/>` +
    `<feColorMatrix in='l' values='2 0 0 0 -.5 2 0 0 0 -.5 2 0 0 0 -.5 0 0 0 0 1' result='grey'/>` +
    `<feTurbulence type='fractalNoise' baseFrequency='${round(frequency * COLOUR_FREQUENCY)}' numOctaves='2' seed='7' stitchTiles='stitch' result='c'/>` +
    `<feColorMatrix in='c' values='1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1' result='chroma'/>` +
    `<feComposite in='grey' in2='chroma' operator='arithmetic' k1='0' k2='1' k3='${COLOUR_STRENGTH}' k4='${round(-COLOUR_STRENGTH / 2)}' result='colour'/>` +
    `<feColorMatrix in='l' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${g} 0 0 0 ${-half}' result='up'/>` +
    `<feColorMatrix in='l' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${-g} 0 0 0 ${half}' result='down'/>` +
    `<feComposite in='up' in2='down' operator='arithmetic' k1='0' k2='1' k3='1' k4='0' result='mask'/>` +
    `<feComposite in='colour' in2='mask' operator='in'/>` +
    `</filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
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
