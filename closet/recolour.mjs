// Gives the clothes in a picture another colour. The plain background is selected and that
// turned around, so what's left is the piece. Folds and shadows stay, and so do prints and
// stripes that clearly have another colour.

import { clothesColour, labToLinear, read, toByte, traceBackground } from "./colour.mjs?v=19";

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** 1 up to `full`, 0 from `none` on, and a smooth step between them. */
const fades = (value, full, none) => { const t = clamp((none - value) / (none - full)); return t * t * (3 - 2 * t); };

const BYTES = Uint8ClampedArray.from({ length: 4097 }, (_, i) => toByte(i / 4096));
const gamma = (linear) => BYTES[Math.round(clamp(linear) * 4096)];

const PALE = 24; // closer than this to the background, like a white shirt on white
const INSIDE = 4; // pixels inside the outline that may have some background mixed in
const OUTSIDE = 3; // and outside it, with some of the clothes
const WIDE = [2.2, 4]; // how far the grain is averaged where the clothes are like the background, and nearly it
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

/** Blurs numbers, one for each pixel. */
const blur = (values, width, height, sigma) => {
  const reach = Math.ceil(sigma * 2.5);
  const bell = Float64Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const all = bell.reduce((sum, share) => sum + share, 0);
  const pass = (from, lines, length, step, next) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line += 1) for (let at = 0; at < length; at += 1) {
      const start = line * next;
      let sum = 0;
      for (let by = -reach; by <= reach; by += 1) {
        const near = at + by;
        sum += from[start + (near < 0 ? 0 : near >= length ? length - 1 : near) * step] * bell[by + reach];
      }
      to[start + at * step] = sum / all;
    }
    return to;
  };
  return pass(pass(values, height, width, 1, width), width, height, width, 1);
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

/** Carries numbers from the pixels in `known` on into those in `band`, a ring of pixels at a time. */
const carry = (channels, known, band, width, height) => {
  const values = channels.map((channel) => Float32Array.from(channel));
  const reached = Uint8Array.from(known);
  const around = (i) => {
    const x = i % width;
    const [left, right, up, down] = [x > 0, x < width - 1, i >= width, i < width * (height - 1)];
    return [left && i - 1, right && i + 1, up && i - width, down && i + width, left && up && i - width - 1, right && up && i - width + 1, left && down && i + width - 1, right && down && i + width + 1].filter((next) => next !== false);
  };
  let edge = [];
  for (let i = 0; i < known.length; i += 1) if (band[i] && around(i).some((next) => known[next])) edge.push(i);
  for (let ring = 0; ring < INSIDE + OUTSIDE + 2 && edge.length; ring += 1) {
    for (const i of edge) {
      const from = around(i).filter((next) => reached[next] === 1);
      for (const channel of values) channel[i] = from.reduce((sum, next) => sum + channel[next], 0) / from.length;
      reached[i] = 2;
    }
    const next = new Set();
    for (const i of edge) reached[i] = 1;
    for (const i of edge) for (const one of around(i)) if (band[one] && !reached[one]) next.add(one);
    edge = [...next];
  }
  return { values, reached };
};

/** What there is to know about a picture before it's given any colour: its outline and its cloth. */
export const study = (picture) => picture.studied ||= (() => {
  const { width, height, l, a, b, backdrop } = picture;
  const count = width * height;
  let { background } = picture;
  let seed = read(clothesColour(picture));
  const apart = () => (backdrop ? Math.hypot(seed.l - backdrop.l, seed.a - backdrop.a, seed.b - backdrop.b) : 100);
  if (apart() < PALE) {
    // Something nearly as white as its background needs a closer look, without the grain.
    // Pictures are saved with less detail in their colours than in their light.
    const smooth = { ...picture, l: blur(l, width, height, 1.2), a: blur(a, width, height, 3), b: blur(b, width, height, 3) };
    background = traceBackground(smooth, clamp(apart() * 0.5, 1.3, 9)).background;
    seed = read(clothesColour({ ...picture, background }));
  }

  // How much each pixel belongs: as colourful as this cloth would be in that much shadow or
  // light, and no darker or lighter than folds make it.
  const belonging = (ownL, ownA, ownB) => {
    const lighter = ownL - seed.l;
    // Shadow takes colour away evenly. Light washes out only some, or a white print would pass for it.
    const lit = lighter > 0 ? 1 - 0.4 * lighter / Math.max(1, 100 - seed.l) : ownL / Math.max(1, seed.l);
    const room = lighter > 0 ? 1 : 0.5 + 0.5 * lit;
    const hue = fades(Math.hypot(ownA - seed.a * lit, ownB - seed.b * lit), (11 + 0.15 * seed.c) * room, (22 + 0.3 * seed.c) * room);
    return hue * (lighter > 0 ? fades(lighter, 30, 50) : fades(-lighter, 42, 66));
  };

  // The background turned around. Compression leaves its outline ragged, so this is only about
  // where it is. How it runs exactly comes from the pixels around it.
  const piece = withoutSpecks(background.map((isOn) => 1 - isOn), width, height);
  const soft = blur(piece, width, height, 2);
  const even = Uint8Array.from(soft, (share) => (share > 0.5 ? 1 : 0));
  const inner = backdrop ? grow(even, width, height, -INSIDE) : piece;
  const outer = grow(piece.map((isOn, i) => isOn | even[i]), width, height, OUTSIDE);
  const band = outer.map((isOn, i) => (isOn && !inner[i] ? 1 : 0));

  const belongs = new Float32Array(count);
  const sum = { l: 0, a: 0, b: 0, all: 0 };
  for (let i = 0; i < count; i += 1) {
    if (!inner[i]) continue;
    belongs[i] = belonging(l[i], a[i], b[i]);
    if (belongs[i] < 0.5) continue;
    sum.l += l[i]; sum.a += a[i]; sum.b += b[i]; sum.all += 1;
  }
  const cloth = sum.all ? { l: sum.l / sum.all, a: sum.a / sum.all, b: sum.b / sum.all } : seed;

  // Along the outline the two are mixed. What each would be there comes from either side, and
  // how much is cloth from how far between the two a pixel is.
  const { values: [clothL, clothA, clothB, share], reached: fromInside } = carry([l, a, b, belongs], inner, band, width, height);
  const { values: [backL, backA, backB], reached: fromOutside } = carry([l, a, b], outer.map((isOn) => 1 - isOn), band, width, height);
  const mixed = Float32Array.from(piece);
  const [alike, same] = [new Float32Array(count), new Float32Array(count)]; // 1 where they nearly are
  const spots = [];
  for (let i = 0; i < count; i += 1) {
    if (!band[i]) continue;
    spots.push(i);
    if (!fromOutside[i]) [backL[i], backA[i], backB[i]] = [backdrop.l, backdrop.a, backdrop.b];
    const isThin = !fromInside[i]; // a strap or a lace, with no inside to go by
    if (isThin) [clothL[i], clothA[i], clothB[i]] = [cloth.l, cloth.a, cloth.b];
    // Light is the more detailed, so that decides if it can.
    const colours = fades(Math.abs(clothL[i] - backL[i]), 4, 8);
    const [gapL, gapA, gapB] = [clothL[i] - backL[i], (clothA[i] - backA[i]) * colours, (clothB[i] - backB[i]) * colours];
    const far = Math.hypot(gapL, gapA, gapB);
    alike[i] = fades(far, 7, 24);
    same[i] = fades(far, 4, 9);
    if (far > 1.5) {
      const part = ((l[i] - backL[i]) * gapL + (a[i] - backA[i]) * gapA + (b[i] - backB[i]) * gapB) / (far * far);
      mixed[i] = alike[i] ? clamp(part, -alike[i], 1 + alike[i]) : clamp((part - 0.1) / 0.8);
    }
    if (isThin) {
      const own = clamp(mixed[i], 0.5);
      share[i] = belonging(...[[l, backL], [a, backA], [b, backB]].map(([of, back]) => back[i] + (of[i] - back[i]) / own));
    }
  }
  // The more alike the two are, the more the grain of a saved picture shows. So it's averaged
  // over more pixels, and the outline then steepened until it's as sharp as a picture's own.
  const fine = blur(mixed, width, height, 0.6);
  const [wide, wider] = WIDE.map((sigma) => blur(mixed, width, height, sigma));
  const steep = (share, sigma) => clamp((share - 0.5) * 1.5 * sigma + 0.5);
  const cover = Float32Array.from(piece);
  for (const i of spots) {
    const even = (1 - same[i]) * steep(wide[i], WIDE[0]) + same[i] * steep(wider[i], WIDE[1]);
    cover[i] = (1 - alike[i]) * fine[i] + alike[i] * even;
  }
  return { inner, belongs, cloth, spots, cover, share, clothes: [clothL, clothA, clothB], back: [backL, backA, backB] };
})();

/**
 * The pixels (RGBA) of a picture from `readPicture` with its clothes changed to the colour
 * `to`. `pixels` are its own, which aren't touched.
 */
export const recolour = (picture, pixels, to) => {
  const { l, a, b } = picture;
  const { inner, belongs, cloth, spots, cover, share, clothes, back } = study(picture);
  const out = Uint8ClampedArray.from(pixels);
  const target = read(to);
  // Shading goes from black to white around the new colour, without blowing up what little
  // there is on black or white cloth.
  const shade = Math.min(1.4, target.l / Math.max(1, cloth.l));
  const light = Math.min(1.4, (100 - target.l) / Math.max(1, 100 - cloth.l));
  // Shadows and highlights make a strong colour stronger or weaker. That belongs to the old
  // colour, so only a shift to another hue is kept, like the yellowing of old jeans.
  const chroma = Math.hypot(cloth.a, cloth.b);
  const [alongA, alongB] = chroma > 4 ? [cloth.a / chroma, cloth.b / chroma] : [0, 0];
  const dyed = (ownL, ownA, ownB) => {
    const lighter = ownL - cloth.l;
    const newL = target.l + lighter * (lighter < 0 ? shade : light);
    const deep = clamp(newL / Math.max(1, target.l), 0.3, 1.1); // shadows are less colourful too
    const [offA, offB] = [ownA - cloth.a, ownB - cloth.b];
    const along = offA * alongA + offB * alongB;
    return [newL, target.a * deep + (offA - along * alongA) * 0.4, target.b * deep + (offB - along * alongB) * 0.4];
  };
  const set = (i, weight, [newL, newA, newB]) => {
    const [red, green, blue] = labToLinear(clamp(l[i] + (newL - l[i]) * weight, 0, 100), a[i] + (newA - a[i]) * weight, b[i] + (newB - b[i]) * weight);
    out[i * 4] = gamma(red); out[i * 4 + 1] = gamma(green); out[i * 4 + 2] = gamma(blue);
  };
  for (let i = 0; i < belongs.length; i += 1) if (inner[i] && belongs[i] > 0.02) set(i, belongs[i], dyed(l[i], a[i], b[i]));
  for (const i of spots) {
    if (share[i] < 0.02) continue;
    const new3 = dyed(clothes[0][i], clothes[1][i], clothes[2][i]);
    set(i, share[i], new3.map((value, channel) => back[channel][i] + (value - back[channel][i]) * cover[i]));
  }
  return out;
};
