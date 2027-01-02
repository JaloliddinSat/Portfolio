import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  GRAIN_TILE, GRAIN_FPS, GRAIN_STRENGTH, GRAIN_PIXEL_RATIO, grainPixelRatio, grainTileSvg, wrappedDistance, grainOffsets, grainShouldRun, createGrainLoop,
} from '../film-grain-core.mjs';

const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
const script = await readFile(new URL('../script.js', import.meta.url), 'utf8');

// The live canvas must draw the same grain as the static fallback tiles.
const normalise = (svg) => decodeURIComponent(svg.replace(/^data:image\/svg\+xml,/, '')).replace(/(['\s])0\./g, '$1.');
const cssTiles = [...css.matchAll(/--film-grain: url\("([^"]+)"\)/g)].map(([, url]) => normalise(url));
assert.equal(cssTiles.length, 2, 'dark and light static tiles');
assert.equal(normalise(grainTileSvg({ strength: GRAIN_STRENGTH.dark })), cssTiles[0], 'canvas tile matches the dark static tile');
assert.equal(normalise(grainTileSvg({ strength: GRAIN_STRENGTH.light })), cssTiles[1], 'canvas tile matches the light static tile');
assert(css.includes(`var(--film-grain) 0 0 / ${GRAIN_TILE}px ${GRAIN_TILE}px repeat`), 'static tile size matches GRAIN_TILE');
const [darkOpacity, lightOpacity] = [...css.matchAll(/--film-grain-opacity: ([\d.]+)/g)].map(([, value]) => Number(value));
assert.equal(grainTileSvg(), grainTileSvg({ strength: GRAIN_STRENGTH.light }), 'the canvas is painted at the light strength');
assert.equal(lightOpacity, 1, 'light theme shows the canvas as painted');
assert(Math.abs(darkOpacity - GRAIN_STRENGTH.dark / GRAIN_STRENGTH.light) < 0.001, 'dark theme dims the light tile to the dark strength');
const scaled = decodeURIComponent(grainTileSvg({ scale: 2 }));
assert(scaled.includes("width='360'") && scaled.includes("baseFrequency='0.425'"), 'scaled tile keeps the grain size in CSS px');
assert.equal(GRAIN_PIXEL_RATIO, 2);
for (const [dpr, expected] of [[1, 1], [undefined, 1], [0.9, 1], [1.25, 1.5], [1.5, 1.5], [2, 2], [3, 2], [NaN, 1]]) {
  const ratio = grainPixelRatio(dpr);
  assert.equal(ratio, expected, `devicePixelRatio ${dpr} backs the canvas at ${expected}x`);
  assert(Number.isInteger(GRAIN_TILE * ratio), 'a tile is a whole number of device pixels');
}
console.log('PASS: canvas tile matches the static grain in both themes, at a capped screen ratio');

// Colour grain without a haze: opacity follows the grain noise's distance from
// its middle in both directions, so midtones keep their level, plus softer
// per-channel colour noise at half the grain frequency.
const tile = decodeURIComponent(grainTileSvg({ scale: 2 }));
assert(tile.includes("color-interpolation-filters='sRGB'"), 'grey is centred on mid-grey as seen on screen');
assert(tile.includes("0 0 0 0.3092 0 0 0 -0.1546' result='up'") && tile.includes("0 0 0 -0.3092 0 0 0 0.1546' result='down'"), 'specks get opacity both above and below the middle');
assert(tile.includes("<feComposite in='colour' in2='mask' operator='in'/>"), 'the speck colour takes the two-sided mask as its alpha');
assert(!/values='[^']* 0 0 0 0 0\.\d+'/.test(tile), 'no uniform alpha haze');
assert(tile.includes("baseFrequency='0.2125'"), 'colour noise is half the grain frequency, scaled with it');
assert(!script.includes('.get("grain")') && !css.includes('film-grain-switcher'), 'comparison switcher is gone');
console.log('PASS: two-sided colour grain with no uniform haze');

// Offsets: whole pixels inside one tile, every step a real jump, loop included.
const offsets = grainOffsets();
assert.equal(offsets.length, 16);
assert.deepEqual(offsets[0], [0, 0], 'the still frame lines up with the static tile');
assert.deepEqual(grainOffsets(), offsets, 'seeded: the same loop every visit');
for (const [x, y] of offsets) {
  assert(Number.isInteger(x) && Number.isInteger(y), 'integer offsets keep the grain crisp');
  assert(x >= 0 && x < GRAIN_TILE && y >= 0 && y < GRAIN_TILE, 'offsets stay within one tile');
}
offsets.forEach((offset, i) => {
  assert(wrappedDistance(offset, offsets[(i + 1) % offsets.length]) >= GRAIN_TILE / 4, `step ${i} jumps rather than slides`);
});
assert.equal(wrappedDistance([0, 0], [179, 0]), 1, 'distance wraps around the tile');
console.log('PASS: offsets are whole pixels within a tile and every step jumps');

// Loop: runs only when visible, motion is allowed and data saver is off.
assert.equal(grainShouldRun({}), true);
for (const state of [{ hidden: true }, { reducedMotion: true }, { saveData: true }]) assert.equal(grainShouldRun(state), false);

let scheduled = null;
let started = 0;
let cleared = 0;
const applied = [];
const loop = createGrainLoop({
  offsets,
  apply: (offset) => applied.push(offset),
  setTimer: (fn, ms) => { started += 1; scheduled = { fn, ms }; return started; },
  clearTimer: () => { cleared += 1; scheduled = null; },
});
assert.equal(loop.interval, Math.round(1000 / GRAIN_FPS), 'ticks at GRAIN_FPS');
assert.equal(GRAIN_FPS, 10);
assert.equal(loop.sync({ reducedMotion: true }), false);
assert.equal(started, 0, 'reduced motion never schedules a timer');
assert.equal(loop.sync({}), true);
assert.equal(loop.sync({}), true);
assert.equal(started, 1, 'syncing again never stacks timers');
for (let i = 0; i < offsets.length; i += 1) scheduled.fn();
assert.deepEqual(applied, [...offsets.slice(1), offsets[0]], 'walks the loop and wraps');
assert.equal(loop.sync({ hidden: true }), false);
assert.equal(cleared, 1);
assert.equal(loop.running, false, 'a hidden page schedules nothing');
loop.sync({});
assert.equal(started, 2, 'resumes when visible again');
console.log('PASS: the loop runs only while visible with motion allowed, and never stacks timers');

// Host wiring and layer rules.
assert(script.includes("from './film-grain-core.mjs"), 'script imports the grain core');
assert(script.includes('initFilmGrain();'), 'script starts the grain');
assert(script.includes('"visibilitychange"') && script.includes('saveData'), 'host watches visibility and data saver');
assert(/\.film-grain \{[^}]*z-index: 10015;/.test(css), 'grain sits above the header, loader and every blurred panel');
assert(!/\.film-grain \{[^}]*mix-blend-mode/.test(css), 'no blend mode on the grain layer');
assert(css.includes('html.grain-live body {'), 'the static body grain is dropped once the canvas is live');
assert(css.includes('html.grain-live .splat-light-wash {'), 'the hero wash matches the plain page colour under live grain');
console.log('PASS: host wiring and layer rules');
