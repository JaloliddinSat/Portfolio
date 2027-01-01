// Gives the clothes in a picture another colour. Folds, shadows and seams stay, and so do
// the background, prints and whatever else doesn't look like the colour being changed.

import { labToLinear, read, toByte, traceBackground } from "./colour.mjs?v=18";

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** 1 up to `full`, 0 from `none` on, and a smooth step between them. */
const fades = (value, full, none) => { const t = clamp((none - value) / (none - full)); return t * t * (3 - 2 * t); };

const BYTES = Uint8ClampedArray.from({ length: 4097 }, (_, i) => toByte(i / 4096));
const gamma = (linear) => BYTES[Math.round(clamp(linear) * 4096)];

const PALE = 8; // closer than this to the background, like a white shirt on white
const STRICT = 1.5; // how alike the background has to be then
const BLUR = 2; // pixels over which the clothes blur into the background
const THIN = 2; // pixels from its middle to its side, for a line too thin to be cloth
const SPECK = 0.01; // the share of the largest part below which another is only noise

/** A mask with its marked parts `by` pixels wider on every side, or with a minus that much narrower. */
const grow = (mask, width, height, by) => {
  const [reach, mark] = [Math.abs(by), by > 0 ? 1 : 0];
  // Along the rows, then down the columns. What's marked spreads, or else what isn't.
  const spread = (from, lines, length, at) => {
    const to = Uint8Array.from(from);
    for (let line = 0; line < lines; line += 1) {
      let last = -Infinity;
      for (let i = 0; i < length; i += 1) { if (from[at(line, i)] === mark) last = i; if (i - last <= reach) to[at(line, i)] = mark; }
      last = Infinity;
      for (let i = length - 1; i >= 0; i -= 1) { if (from[at(line, i)] === mark) last = i; if (last - i <= reach) to[at(line, i)] = mark; }
    }
    return to;
  };
  return spread(spread(mask, height, width, (y, x) => y * width + x), width, height, (x, y) => y * width + x);
};

/** Takes the specks out of a mask: parts that are tiny next to its largest one. */
const withoutSpecks = (mask, width, height) => {
  const part = new Int32Array(mask.length);
  const sizes = [0];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || part[start]) continue;
    const found = [start];
    const name = sizes.length;
    part[start] = name;
    let size = 0;
    while (found.length) {
      const i = found.pop();
      const x = i % width;
      size += 1;
      for (const next of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (next >= 0 && next < mask.length && mask[next] && !part[next]) { part[next] = name; found.push(next); }
      }
    }
    sizes.push(size);
  }
  const least = sizes.reduce((most, size) => Math.max(most, size), 0) * SPECK;
  return mask.map((isOn, i) => (isOn && sizes[part[i]] >= least ? 1 : 0));
};

/**
 * The pixels (RGBA) of a picture from `readPicture` with everything about the colour `from`
 * changed to `to`. `pixels` are its own, which aren't touched.
 */
export const recolour = (picture, pixels, from, to) => {
  const { width, height, l, a, b, backdrop } = picture;
  const out = Uint8ClampedArray.from(pixels);
  const [seed, target] = [read(from), read(to)];
  // Something nearly as white as its background needs a closer look to tell them apart.
  const isPale = backdrop && Math.hypot(seed.l - backdrop.l, seed.a - backdrop.a, seed.b - backdrop.b) < PALE;
  const kind = isPale ? "strict" : "usual";
  picture.masks ||= {};
  const { background, edge } = picture.masks[kind] ||= (() => {
    const found = isPale ? traceBackground(picture, STRICT).background : picture.background;
    return { background: found, edge: grow(found, width, height, BLUR) };
  })();

  // How much each pixel belongs: as colourful as this cloth would be in that much shadow or
  // light, and no darker or lighter than folds make it.
  const count = width * height;
  const belongs = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    if (background[i]) continue;
    const lighter = l[i] - seed.l;
    // Shadow takes colour away evenly. Light washes out only some, or a white print would pass for it.
    const lit = lighter > 0 ? 1 - 0.4 * lighter / Math.max(1, 100 - seed.l) : l[i] / Math.max(1, seed.l);
    const room = lighter > 0 ? 1 : 0.5 + 0.5 * lit;
    const hue = fades(Math.hypot(a[i] - seed.a * lit, b[i] - seed.b * lit), (11 + 0.15 * seed.c) * room, (22 + 0.3 * seed.c) * room);
    belongs[i] = hue * (lighter > 0 ? fades(lighter, 30, 50) : fades(-lighter, 42, 66));
  }
  // Cloth has some width. The blur around something of another colour can look the same, but
  // it's only a thin line, so that goes.
  const solid = withoutSpecks(grow(Uint8Array.from(belongs, (share) => (share > 0.5 ? 1 : 0)), width, height, -THIN), width, height);
  const cloths = grow(solid, width, height, THIN + BLUR + 1);
  const sum = { l: 0, a: 0, b: 0, all: 0 };
  for (let i = 0; i < count; i += 1) {
    if (!solid[i] || edge[i]) continue;
    sum.l += l[i]; sum.a += a[i]; sum.b += b[i]; sum.all += 1;
  }
  const cloth = sum.all ? { l: sum.l / sum.all, a: sum.a / sum.all, b: sum.b / sum.all } : seed;

  // Shading goes from black to white around the new colour, without blowing up what little
  // there is on black or white cloth.
  const shade = Math.min(1.4, target.l / Math.max(1, cloth.l));
  const light = Math.min(1.4, (100 - target.l) / Math.max(1, 100 - cloth.l));
  // Shadows and highlights make a strong colour stronger or weaker. That belongs to the old
  // colour, so only a shift to another hue is kept, like the yellowing of old jeans.
  const chroma = Math.hypot(cloth.a, cloth.b);
  const [alongA, alongB] = chroma > 4 ? [cloth.a / chroma, cloth.b / chroma] : [0, 0];
  const away = backdrop && [cloth.l - backdrop.l, cloth.a - backdrop.a, cloth.b - backdrop.b];
  const far = away ? away[0] ** 2 + away[1] ** 2 + away[2] ** 2 : 0;
  for (let i = 0; i < count; i += 1) {
    if (background[i] || !cloths[i]) continue;
    let [nextL, nextA, nextB] = [l[i], a[i], b[i]];
    if (edge[i] && !isPale && far) {
      // A mix of cloth and background: only the part that's cloth changes.
      const part = clamp(((l[i] - backdrop.l) * away[0] + (a[i] - backdrop.a) * away[1] + (b[i] - backdrop.b) * away[2]) / far);
      if (part < 0.02) continue;
      const weight = part * Math.max(belongs[i], 1 - part);
      nextL += (target.l - cloth.l) * weight; nextA += (target.a - cloth.a) * weight; nextB += (target.b - cloth.b) * weight;
    } else {
      const weight = belongs[i];
      if (weight < 0.02) continue;
      const lighter = l[i] - cloth.l;
      const newL = target.l + lighter * (lighter < 0 ? shade : light);
      const deep = clamp(newL / Math.max(1, target.l), 0.3, 1.1); // shadows are less colourful too
      const [offA, offB] = [a[i] - cloth.a, b[i] - cloth.b];
      const along = offA * alongA + offB * alongB;
      nextL += (newL - l[i]) * weight;
      nextA += (target.a * deep + (offA - along * alongA) * 0.4 - a[i]) * weight;
      nextB += (target.b * deep + (offB - along * alongB) * 0.4 - b[i]) * weight;
    }
    const [red, green, blue] = labToLinear(clamp(nextL, 0, 100), nextA, nextB);
    out[i * 4] = gamma(red); out[i * 4 + 1] = gamma(green); out[i * 4 + 2] = gamma(blue);
  }
  return out;
};
