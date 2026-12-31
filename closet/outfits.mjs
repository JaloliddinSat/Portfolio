// Picks outfits by colour. The score follows what studies and style guides
// agree on (sources in docs/development.md):
//  - Outfits people rate as fashionable are moderately matched: not all one
//    colour, not all different.
//  - Two colours look better together the closer their hues, and with a clear
//    light/dark difference. Strongly different hues are the riskiest.
//  - Neutrals (black, white, grey, navy, denim, brown, beige, olive) go with
//    anything, so one real colour plus neutrals is the easy win.
//  - Near misses, like navy with black, look like a mistake.
import { colourName, distance, hueGap, read } from "./colour.mjs?v=2";
import { kindOf } from "./kinds.mjs?v=2";

export const SLOTS = ["outer", "top", "bottom", "shoes"];
const slotOf = (item) => kindOf(item.kind)?.slot || null;

const clamp = (value) => Math.min(1, Math.max(0, value));
/** Straight lines between [input, output] points. */
const along = (points, value) => {
  const next = points.findIndex(([input]) => value <= input);
  if (next === 0) return points[0][1];
  if (next < 0) return points[points.length - 1][1];
  const [[x1, y1], [x2, y2]] = [points[next - 1], points[next]];
  return y1 + ((value - x1) / (x2 - x1)) * (y2 - y1);
};

/** 0 for a neutral, 1 for a loud colour. */
export const loudness = (hex) => {
  const { l, c, h } = read(hex);
  let loud = clamp((c - 10) / 35);
  if (h > 240 && h < 305 && c < 38) loud *= 0.4; // navy and denim
  if (h > 45 && h < 118 && c < 40) loud *= 0.45; // brown, tan, beige, olive
  if (l < 25) loud *= 0.6; // very dark colours read close to black
  return loud;
};

// Same family, neighbours, the awkward middle, then opposites (red and green are
// about 115 apart here, blue and orange 135), which guides call bold but workable.
const HUES = [[0, 1], [30, 0.95], [60, 0.75], [90, 0.3], [120, 0.4], [180, 0.45]];
// How far apart in lightness.
const CONTRAST = [[0, 0.3], [10, 0.35], [20, 0.7], [35, 1], [65, 1], [100, 0.85]];

/** How well two colours sit together, 0–1. */
export const pairScore = (hexA, hexB) => {
  const [a, b] = [read(hexA), read(hexB)];
  const bothLoud = Math.min(loudness(hexA), loudness(hexB));
  const hue = 0.92 + (along(HUES, hueGap(a, b)) - 0.92) * clamp(bothLoud * 1.6);
  const apart = distance(a, b);
  // The very same colour is a clean tonal look; almost the same is a near miss.
  const contrast = apart < 5 ? 0.6 : along(CONTRAST, Math.abs(a.l - b.l));
  return 0.55 * hue + 0.45 * contrast;
};

// Neighbouring pieces matter most.
const PAIRS = [["top", "bottom", 3], ["bottom", "shoes", 2], ["top", "shoes", 1], ["outer", "top", 2], ["outer", "bottom", 2], ["outer", "shoes", 1]];
const CASUAL = new Set(["hoodie", "sweatpants", "shorts"]);
/** The one rule that isn't about colour: the piece dress shoes look odd with. */
const dressShoesClash = ({ shoes, top, bottom }) =>
  (shoes?.kind === "dressshoes" ? [top, bottom].find(({ kind }) => CASUAL.has(kind)) : null);

/** An outfit's score out of 100. `pieces` maps slots to items. */
export const scoreOutfit = (pieces) => {
  const pairs = PAIRS.filter(([one, two]) => pieces[one] && pieces[two])
    .map(([one, two, weight]) => ({ weight, score: pairScore(pieces[one].color, pieces[two].color) }));
  const average = pairs.reduce((sum, { weight, score }) => sum + weight * score, 0) / pairs.reduce((sum, { weight }) => sum + weight, 0);
  // One bad pairing spoils an outfit more than an average shows.
  let score = 0.75 * average + 0.25 * Math.min(...pairs.map((pair) => pair.score));

  const worn = Object.values(pieces).filter(Boolean);
  const colours = worn.map((item) => read(item.color));
  const matchyMatchy = colours.every((one) => colours.every((two) => distance(one, two) < 14));
  if (matchyMatchy) score -= 0.08;
  score -= 0.12 * Math.max(0, worn.reduce((sum, item) => sum + loudness(item.color), 0) - 1.6);
  if (dressShoesClash(pieces)) score -= 0.25;
  return Math.round(clamp(score) * 100);
};

export const verdict = (score) => (score >= 86 ? "Great match" : score >= 76 ? "Good match" : score >= 65 ? "Okay match" : "Weak match");

const BE_PLURAL = new Set(["bottom", "shoes"]);
const called = (slot, item) => `${colourName(item.color)} ${kindOf(item.kind).label.toLowerCase()}`;

/** One or two plain sentences on why the colours do or don't work. */
export const explain = (pieces) => {
  const worn = SLOTS.filter((slot) => pieces[slot]).map((slot) => [slot, pieces[slot]]);
  const loud = worn.filter(([, item]) => loudness(item.color) > 0.42);
  const lines = [];
  if (loud.length === 0) {
    lines.push("All neutral colours, which go together easily.");
  } else if (loud.length === 1) {
    const [slot, item] = loud[0];
    lines.push(`The ${called(slot, item)} ${BE_PLURAL.has(slot) ? "are" : "is"} the one real colour. The rest is neutral.`);
  } else {
    const [one, two] = loud
      .flatMap((first, index) => loud.slice(index + 1).map((second) => [first[1], second[1]]))
      .sort(([a, b], [c, d]) => pairScore(a.color, b.color) - pairScore(c.color, d.color))[0];
    const names = [colourName(one.color), colourName(two.color)];
    const gap = hueGap(read(one.color), read(two.color));
    const both = names[0] === names[1] ? `The ${names[0]} pieces` : `${names[0][0].toUpperCase()}${names[0].slice(1)} and ${names[1]}`;
    if (gap <= 35) lines.push(`${both} are from the same colour family.`);
    else if (gap <= 75) lines.push(`${both} sit close together on the colour wheel.`);
    else if (gap >= 110) lines.push(`${both} are opposites on the colour wheel, which is bold and harder to pull off.`);
    else lines.push(`${both} compete with each other.`);
  }
  const { top, bottom } = pieces;
  const shade = read(top.color).l - read(bottom.color).l;
  const below = kindOf(bottom.kind).label.toLowerCase();
  if (Math.abs(shade) >= 25) lines.push(`The top is ${shade > 0 ? "lighter" : "darker"} than the ${below}, which gives clear contrast.`);
  else if (Math.abs(shade) < 18 && distance(read(top.color), read(bottom.color)) >= 5) lines.push(`The top and ${below} are close in shade, so there’s little contrast.`);
  const casual = dressShoesClash(pieces);
  if (casual) lines.push(`Dress shoes look odd with ${casual === top ? "a " : ""}${kindOf(casual.kind).label.toLowerCase()}.`);
  return lines.join(" ");
};

const GOOD_ENOUGH = 78;
const TOPS_TO_TRY = 12;
const keyOf = (pieces) => SLOTS.map((slot) => pieces[slot]?.id || "-").join("|");
const shuffled = (list, random) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy;
};

/** Pieces that can go in an outfit, by slot. */
export const wearable = (items) => Object.fromEntries(SLOTS.map((slot) => [slot, items.filter((item) => item.color && slotOf(item) === slot)]));

/**
 * Takes a random top, then finds what suits it best. Tops that nothing suits are
 * passed over while there are others. `kept` pins items by slot, and `seen`
 * (a Set this fills) stops the same outfit coming straight back.
 */
export const makeOutfit = (items, { kept = {}, layer = false, seen = new Set(), random = Math.random } = {}) => {
  const choices = wearable(items);
  for (const slot of SLOTS) {
    const pinned = choices[slot].find((item) => item.id === kept[slot]);
    if (pinned) choices[slot] = [pinned];
  }
  if (!choices.top.length || !choices.bottom.length) return null;
  const orNone = (list) => (list.length ? list : [null]);
  const layers = layer ? orNone(choices.outer) : [null];

  const outfitsFor = (top) => choices.bottom.flatMap((bottom) => orNone(choices.shoes).flatMap((shoes) => layers.map((outer) => {
    const pieces = { outer, top, bottom, shoes };
    return { pieces, key: keyOf(pieces), score: scoreOutfit(pieces) };
  })));

  let best = null;
  let bestSeen = 0;
  for (const top of shuffled(choices.top, random).slice(0, TOPS_TO_TRY)) {
    const all = outfitsFor(top);
    bestSeen = Math.max(bestSeen, ...all.filter(({ key }) => seen.has(key)).map(({ score }) => score));
    const fresh = all.filter(({ key }) => !seen.has(key));
    if (!fresh.length) continue;
    const highest = Math.max(...fresh.map(({ score }) => score));
    if (!best || highest > best.highest) best = { highest, options: fresh.filter(({ score }) => score >= highest - 5) };
    if (best.highest >= GOOD_ENOUGH) break;
  }
  // Out of new outfits, or only much worse ones are left: go round again.
  if (seen.size > 1 && (!best || best.highest < bestSeen - 15)) {
    const last = [...seen].pop();
    seen.clear();
    const again = makeOutfit(items, { kept, layer, seen: new Set([last]), random });
    seen.add(keyOf(again.pieces));
    return again;
  }
  if (!best) {
    // There is only one outfit to make.
    const [only] = outfitsFor(choices.top[0]);
    return { pieces: only.pieces, score: only.score };
  }
  const chosen = best.options[Math.floor(random() * best.options.length)];
  seen.add(chosen.key);
  return { pieces: chosen.pieces, score: chosen.score };
};
