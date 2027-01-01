// Colour maths. Everything is compared in CIELAB, where distance roughly follows
// how different two colours look: l is lightness (0–100), c how vivid, h the hue
// angle (red ≈ 40, yellow ≈ 100, green ≈ 145, blue ≈ 280, pink ≈ 0).

const toLinear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toGamma = (value) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const curve = (value) => (value > 216 / 24389 ? Math.cbrt(value) : (value * 24389 / 27 + 16) / 116);
const uncurve = (value) => (value ** 3 > 216 / 24389 ? value ** 3 : (value * 116 - 16) * 27 / 24389);

export const rgbToLab = (red, green, blue) => {
  const [r, g, b] = [red, green, blue].map((value) => toLinear(value / 255));
  const x = curve((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = curve(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = curve((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

const labToHex = ([l, a, b]) => {
  const fy = (l + 16) / 116;
  const x = uncurve(fy + a / 500) * 0.95047;
  const y = uncurve(fy);
  const z = uncurve(fy - b / 200) * 1.08883;
  const channels = [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
  return `#${channels.map((value) => Math.round(Math.min(1, Math.max(0, toGamma(Math.max(0, value)))) * 255).toString(16).padStart(2, "0")).join("")}`;
};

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

/**
 * A picture (RGBA pixels) as { width, height, labs, background }. The plain background is
 * traced in from the edges, so a white shirt's own white isn't taken for it.
 */
export const readPicture = (pixels, width, height) => {
  const count = width * height;
  const labs = Array.from({ length: count }, (_, i) => rgbToLab(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]));

  const edges = [];
  for (let x = 0; x < width; x += 1) edges.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) edges.push(y * width, y * width + width - 1);
  const median = (channel) => edges.map((i) => labs[i][channel]).sort((a, b) => a - b)[edges.length >> 1];
  const backdrop = [median(0), median(1), median(2)];
  const isBackdrop = (i) => Math.hypot(labs[i][0] - backdrop[0], labs[i][1] - backdrop[1], labs[i][2] - backdrop[2]) < BACKGROUND_TOLERANCE;

  const background = new Uint8Array(count);
  const queue = edges.filter(isBackdrop);
  // A busy photo has no plain background to trace.
  if (queue.length > edges.length / 2) {
    for (const i of queue) background[i] = 1;
    while (queue.length) {
      const i = queue.pop();
      const x = i % width;
      for (const next of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (next >= 0 && next < count && !background[next] && isBackdrop(next)) { background[next] = 1; queue.push(next); }
      }
    }
  }
  return { width, height, labs, background };
};

/** The average of these pixels without the background, unless less than `least` of them would be left. */
const averageOf = ({ labs, background }, all, least) => {
  const clothes = all.filter((i) => !background[i]);
  const used = clothes.length > all.length * least ? clothes : all;
  return labToHex([0, 1, 2].map((channel) => used.reduce((sum, i) => sum + labs[i][channel], 0) / used.length));
};

/**
 * The average colour of the middle of a picture, without its background, so the gap
 * between two trouser legs doesn't lighten the result.
 */
export const middleColour = (picture) => {
  const { width, height } = picture;
  const middle = [];
  const margin = (1 - MIDDLE) / 2;
  for (let y = Math.floor(height * margin); y < Math.ceil(height * (1 - margin)); y += 1) {
    for (let x = Math.floor(width * margin); x < Math.ceil(width * (1 - margin)); x += 1) middle.push(y * width + x);
  }
  // Little left means the piece itself is the background's colour (a white shirt
  // with a small print), so everything in the middle counts.
  return averageOf(picture, middle, 0.35);
};
export const averageColour = (pixels, width, height) => middleColour(readPicture(pixels, width, height));

/** The pixels in a circle. Its middle and reach are fractions of the picture, like a crop. */
const circle = ({ width, height }, at, reach) => {
  const inside = [];
  const [middleX, middleY, across, down] = [at.x * width, at.y * height, Math.max(0.75, reach.x * width), Math.max(0.75, reach.y * height)];
  for (let y = Math.max(0, Math.floor(middleY - down)); y < Math.min(height, middleY + down); y += 1) {
    for (let x = Math.max(0, Math.floor(middleX - across)); x < Math.min(width, middleX + across); x += 1) {
      if (((x + 0.5 - middleX) / across) ** 2 + ((y + 0.5 - middleY) / down) ** 2 <= 1) inside.push(y * width + x);
    }
  }
  // At the very edge a small circle can miss every pixel's middle.
  return inside.length ? inside : [Math.min(height - 1, Math.floor(middleY)) * width + Math.min(width - 1, Math.floor(middleX))];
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

/** The colour of what's in a circle. Its background only counts when there's hardly anything else. */
export const colourAt = (picture, at, reach) => {
  const inside = circle(picture, at, reach);
  const clear = inside.filter((i) => !isFringe(picture, i));
  return averageOf(picture, clear.length > inside.length * 0.06 ? clear : inside, 0.06);
};

/** Where a circle of that size covers the clothes best, as near the middle as it can. */
export const clothesAt = (picture, reach) => {
  let best = null;
  for (let row = 1; row < 20; row += 1) for (let column = 1; column < 20; column += 1) {
    const at = { x: column / 20, y: row / 20 };
    const inside = circle(picture, at, reach);
    const cover = inside.filter((i) => !picture.background[i]).length / inside.length;
    const worth = cover - Math.hypot(at.x - 0.5, at.y - 0.5) * 0.5;
    if (!best || worth > best.worth + 1e-9) best = { at, worth };
  }
  return best.at;
};

/* ---------- words for colours ---------- */

const NAMES = [
  ["black", "#1c1c1e"], ["dark grey", "#4a4c50"], ["grey", "#8c8f93"], ["light grey", "#c9cbce"], ["white", "#f6f6f4"],
  ["cream", "#ece2cc"], ["beige", "#d2bd9a"], ["tan", "#b3834f"], ["brown", "#6a4730"], ["dark brown", "#3b2a20"],
  ["red", "#c23434"], ["burgundy", "#6d2232"], ["pink", "#e59db5"], ["orange", "#dd7a33"], ["yellow", "#e8c24a"],
  ["green", "#3f8a55"], ["light green", "#a5cda8"], ["olive", "#6a6c40"], ["dark green", "#234a38"], ["teal", "#2b8087"],
  ["light blue", "#9cc0e2"], ["denim blue", "#4c6f9c"], ["blue", "#2f62b5"], ["navy", "#232f52"], ["purple", "#6f4f9e"], ["lavender", "#bcaedd"],
];
/** The sample for one of the names above. */
export const colourCalled = (name) => NAMES.find(([one]) => one === name)[1];
export const colourName = (hex) => {
  const colour = read(hex);
  return NAMES.map(([name, sample]) => [name, distance(colour, read(sample))]).sort((a, b) => a[1] - b[1])[0][0];
};
