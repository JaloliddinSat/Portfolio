// Colour maths. Everything is compared in CIELAB, where distance roughly follows
// how different two colours look: l is lightness (0–100), c how vivid, h the hue
// angle (red ≈ 40, yellow ≈ 100, green ≈ 145, blue ≈ 280, pink ≈ 0).

const toLinear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toGamma = (value) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const curve = (value) => (value > 216 / 24389 ? Math.cbrt(value) : (value * 24389 / 27 + 16) / 116);
const uncurve = (value) => (value ** 3 > 216 / 24389 ? value ** 3 : (value * 116 - 16) * 27 / 24389);

/** Red, green and blue from 0 to 1 in linear light → L, a and b. */
export const linearToLab = (r, g, b) => {
  const x = curve((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = curve(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = curve((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

export const rgbToLab = (...rgb) => linearToLab(...rgb.map((value) => toLinear(value / 255)));

/** L, a and b → red, green and blue from 0 to 1 in linear light, which can fall outside that. */
export const labToLinear = (l, a, b) => {
  const fy = (l + 16) / 116;
  const x = uncurve(fy + a / 500) * 0.95047;
  const y = uncurve(fy);
  const z = uncurve(fy - b / 200) * 1.08883;
  return [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
};
export const toByte = (linear) => Math.round(Math.min(1, Math.max(0, toGamma(Math.max(0, linear)))) * 255);
const labToHex = (lab) => `#${labToLinear(...lab).map((value) => toByte(value).toString(16).padStart(2, "0")).join("")}`;

const known = new Map();
/** Hex colour → { l, a, b, c, h }. */
export const read = (hex) => {
  if (!known.has(hex)) {
    const [l, a, b] = rgbToLab(...[1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)));
    known.set(hex, { l, a, b, c: Math.hypot(a, b), h: (Math.atan2(b, a) * 180 / Math.PI + 360) % 360 });
  }
  return known.get(hex);
};

export const distance = (one, two) => Math.hypot(one.l - two.l, one.a - two.a, one.b - two.b);
export const hueGap = (one, two) => { const gap = Math.abs(one.h - two.h); return Math.min(gap, 360 - gap); };

/** A soft version of the hue at an angle, for drawing a colour wheel. */
export const hueHex = (angle) => labToHex([68, 46 * Math.cos(angle * Math.PI / 180), 46 * Math.sin(angle * Math.PI / 180)]);

/* ---------- a picture's colour ---------- */

const BACKGROUND_TOLERANCE = 4; // small enough that an off-white shirt survives on white
const MIDDLE = 0.5; // the share of the width and height that counts as the middle

const LINEAR = Float64Array.from({ length: 256 }, (_, value) => toLinear(value / 255));

/**
 * A picture (RGBA pixels) as { width, height, l, a, b, background, backdrop }, with a number
 * for each pixel. The plain background is traced in from the edges, so a white shirt's own
 * white isn't taken for it. `backdrop` is its colour, or null for a busy photo that has none.
 */
export const readPicture = (pixels, width, height) => {
  const count = width * height;
  const [l, a, b] = [new Float64Array(count), new Float64Array(count), new Float64Array(count)];
  for (let i = 0; i < count; i += 1) {
    const [red, green, blue] = [LINEAR[pixels[i * 4]], LINEAR[pixels[i * 4 + 1]], LINEAR[pixels[i * 4 + 2]]];
    const x = curve((0.4124564 * red + 0.3575761 * green + 0.1804375 * blue) / 0.95047);
    const y = curve(0.2126729 * red + 0.7151522 * green + 0.072175 * blue);
    const z = curve((0.0193339 * red + 0.119192 * green + 0.9503041 * blue) / 1.08883);
    l[i] = 116 * y - 16; a[i] = 500 * (x - y); b[i] = 200 * (y - z);
  }
  const picture = { width, height, l, a, b, background: null, backdrop: null };
  return Object.assign(picture, traceBackground(picture));
};

/** Finds the plain background from the edges in: what's within `tolerance` of their usual colour. */
export const traceBackground = ({ width, height, l, a, b }, tolerance = BACKGROUND_TOLERANCE) => {
  const count = width * height;
  const edges = [];
  for (let x = 0; x < width; x += 1) edges.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) edges.push(y * width, y * width + width - 1);
  const median = (channel) => edges.map((i) => channel[i]).sort((one, two) => one - two)[edges.length >> 1];
  const [backL, backA, backB] = [median(l), median(a), median(b)];
  const isBackdrop = (i) => Math.hypot(l[i] - backL, a[i] - backA, b[i] - backB) < tolerance;

  const background = new Uint8Array(count);
  const queue = edges.filter(isBackdrop);
  // A busy photo has no plain background to trace.
  if (queue.length <= edges.length / 2) return { background, backdrop: null };
  for (const i of queue) background[i] = 1;
  const visit = (i) => { if (!background[i] && isBackdrop(i)) { background[i] = 1; queue.push(i); } };
  while (queue.length) {
    const i = queue.pop();
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < count - width) visit(i + width);
  }
  return { background, backdrop: { l: backL, a: backA, b: backB } };
};

/** Whether a pixel is next to the background, where the two colours blur into each other. */
const isFringe = ({ width, height, background }, i) => {
  const [x, y] = [i % width, Math.floor(i / width)];
  for (let down = -1; down <= 1; down += 1) for (let across = -1; across <= 1; across += 1) {
    const [nextX, nextY] = [x + across, y + down];
    if (nextX >= 0 && nextX < width && nextY >= 0 && nextY < height && background[nextY * width + nextX]) return true;
  }
  return false;
};

const ALIKE = 14; // how far apart two pixels of one cloth can be, with its weave and folds
const LITTLE = 0.3; // the share of the middle that clothes usually fill at least
const ENOUGH = 4000; // pixels to go by, however large the picture

/**
 * The colour of most of the clothes, so a stripe or print doesn't mix in. It looks in the
 * middle and leaves out the background, like the gap between two trouser legs.
 */
export const clothesColour = (picture) => {
  const { width, height, l, a, b } = picture;
  const middle = [];
  const margin = (1 - MIDDLE) / 2;
  for (let y = Math.floor(height * margin); y < Math.ceil(height * (1 - margin)); y += 1) {
    for (let x = Math.floor(width * margin); x < Math.ceil(width * (1 - margin)); x += 1) middle.push(y * width + x);
  }
  const without = (background) => middle.filter((i) => !isFringe({ width, height, background }, i));
  let clothes = without(picture.background);
  if (picture.backdrop && clothes.length < middle.length * LITTLE) {
    // It's a small piece, like a belt, or nearly the background's colour, like a white shirt
    // of which only the print was found. A closer look tells.
    const closer = without(traceBackground(picture, 1.3).background);
    if (closer.length > middle.length * LITTLE && closer.length > clothes.length * 1.5) clothes = closer;
  }
  const all = clothes.length ? clothes : middle;
  const some = all.filter((_, index) => index % Math.ceil(all.length / ENOUGH) === 0);
  let most = some;
  let best = 0;
  for (let index = 0; index < some.length; index += Math.ceil(some.length / 60)) {
    const one = some[index];
    const alike = some.filter((i) => Math.hypot(l[i] - l[one], a[i] - a[one], b[i] - b[one]) < ALIKE);
    if (alike.length > best) { best = alike.length; most = alike; }
  }
  return labToHex([l, a, b].map((channel) => most.reduce((sum, i) => sum + channel[i], 0) / most.length));
};

/* ---------- words for colours ---------- */

const NAMES = [
  ["black", "#1c1c1e"], ["dark grey", "#4a4c50"], ["grey", "#8c8f93"], ["light grey", "#c9cbce"], ["white", "#f6f6f4"],
  ["cream", "#ece2cc"], ["beige", "#d2bd9a"], ["tan", "#b3834f"], ["brown", "#6a4730"], ["dark brown", "#3b2a20"],
  ["red", "#c23434"], ["burgundy", "#6d2232"], ["pink", "#e59db5"], ["orange", "#dd7a33"], ["yellow", "#e8c24a"],
  ["green", "#3f8a55"], ["light green", "#a5cda8"], ["olive", "#6a6c40"], ["dark green", "#234a38"], ["teal", "#2b8087"],
  ["light blue", "#9cc0e2"], ["denim blue", "#4c6f9c"], ["blue", "#2f62b5"], ["navy", "#232f52"], ["purple", "#6f4f9e"], ["lavender", "#bcaedd"],
];
/** Every colour that has a name, as [name, hex]. */
export const COLOURS = NAMES;
/** The sample for one of the names above. */
export const colourCalled = (name) => NAMES.find(([one]) => one === name)[1];
export const colourName = (hex) => {
  const colour = read(hex);
  return NAMES.map(([name, sample]) => [name, distance(colour, read(sample))]).sort((a, b) => a[1] - b[1])[0][0];
};
