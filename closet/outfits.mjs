// Picks outfits by colour. The score follows what studies and style guides
// agree on (sources in docs/development.md):
//  - Outfits people rate as fashionable are moderately matched: not all one
//    colour, not all different.
//  - Two colours look better together the closer their hues, and with a clear
//    light/dark difference. Strongly different hues are the riskiest.
//  - Neutrals (black, white, grey, navy, denim, brown, beige, olive) go with
//    anything, so one real colour plus neutrals is the easy win.
//  - Near misses, like navy with black, look like a mistake.
import { colourName, distance, hueGap, read } from "./colour.mjs?v=5";
import { kindOf } from "./kinds.mjs?v=5";

// From the outside in, then down.
export const SLOTS = ["outer", "mid", "top", "bottom", "shoes"];

const LONG_BOTTOMS = ["jeans", "pants", "sweatpants"];
const CLOSED_SHOES = ["sneakers", "boots", "dressshoes"];
const ANY_TOP = ["tshirt", "longsleeve", "shirt", "polo"];
// What each season wears. `stacks` are the layers it allows, `kinds` the types,
// and `best` the ones to lean towards when the colours are about as good.
export const SEASONS = [
  {
    id: "winter", label: "Winter",
    stacks: [["outer", "mid", "top"]], best: ["coat", "boots"],
    kinds: [...ANY_TOP, "sweater", "hoodie", "jacket", "coat", ...LONG_BOTTOMS, ...CLOSED_SHOES],
  },
  {
    id: "spring", label: "Spring",
    stacks: [["mid", "top"], ["outer", "top"]], best: [],
    kinds: [...ANY_TOP, "sweater", "hoodie", "jacket", ...LONG_BOTTOMS, ...CLOSED_SHOES],
  },
  {
    id: "summer", label: "Summer",
    stacks: [["top"]], best: ["shorts"],
    kinds: ["tshirt", "shirt", "polo", "shorts", "jeans", "pants", "sneakers", "sandals", "dressshoes"],
  },
  {
    id: "fall", label: "Fall",
    stacks: [["mid", "top"], ["outer", "mid", "top"]], best: [],
    kinds: [...ANY_TOP, "sweater", "hoodie", "jacket", "coat", ...LONG_BOTTOMS, ...CLOSED_SHOES],
  },
];
export const seasonOf = (id) => SEASONS.find((season) => season.id === id);
/** The season on a date, north of the equator. */
export const seasonNow = (date = new Date()) => ["winter", "spring", "summer", "fall"][Math.floor(((date.getMonth() + 1) % 12) / 3)];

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
const pairs = new Map(); // every pair is scored many times while picking
const pairOf = (hexA, hexB) => {
  const key = hexA + hexB;
  if (!pairs.has(key)) pairs.set(key, pairScore(hexA, hexB));
  return pairs.get(key);
};

const CASUAL = new Set(["hoodie", "sweatpants", "shorts"]);
/** The one rule that isn't about colour: the piece dress shoes look odd with. */
const dressShoesClash = ({ shoes, mid, top, bottom }) =>
  (shoes?.kind === "dressshoes" ? [mid, top, bottom].find((item) => item && CASUAL.has(item.kind)) : null);

/** An outfit's score out of 100. `pieces` maps slots to items. */
export const scoreOutfit = (pieces) => {
  const { outer, mid, top, bottom, shoes } = pieces;
  // A shirt under a sweater or hoodie barely shows, so it counts for little.
  const body = mid || top;
  const under = mid ? top : null;
  // Neighbouring pieces matter most.
  const showing = [[body, bottom, 3], [bottom, shoes, 2], [body, shoes, 1], [outer, body, 2], [outer, bottom, 2], [outer, shoes, 1]]
    .filter(([one, two]) => one && two)
    .map(([one, two, weight]) => ({ weight, score: pairOf(one.color, two.color) }));
  const all = under ? [...showing, { weight: 1, score: pairOf(mid.color, under.color) }] : showing;
  const average = all.reduce((sum, { weight, score }) => sum + weight * score, 0) / all.reduce((sum, { weight }) => sum + weight, 0);
  // One bad pairing spoils an outfit more than an average shows.
  let score = 0.75 * average + 0.25 * Math.min(...showing.map((pair) => pair.score));

  const worn = [outer, body, bottom, shoes].filter(Boolean);
  const colours = worn.map((item) => read(item.color));
  const matchyMatchy = colours.every((one) => colours.every((two) => distance(one, two) < 14));
  if (matchyMatchy) score -= 0.08;
  const loud = worn.reduce((sum, item) => sum + loudness(item.color), 0) + (under ? 0.4 * loudness(under.color) : 0);
  score -= 0.12 * Math.max(0, loud - 1.6);
  if (dressShoesClash(pieces)) score -= 0.25;
  return Math.round(clamp(score) * 100);
};

export const verdict = (score) => (score >= 86 ? "Great match" : score >= 76 ? "Good match" : score >= 65 ? "Okay match" : "Weak match");

const BE_PLURAL = new Set(["bottom", "shoes"]);
const called = (slot, item) => `${colourName(item.color)} ${kindOf(item.kind).label.toLowerCase()}`;

/** One or two plain sentences on why the colours do or don't work. */
export const explain = (pieces) => {
  const { mid, top, bottom } = pieces;
  const body = mid || top;
  const under = mid ? top : null; // barely shows
  const isLoud = (item) => loudness(item.color) > 0.42;
  const loud = SLOTS.filter((slot) => pieces[slot] && pieces[slot] !== under).map((slot) => [slot, pieces[slot]]).filter(([, item]) => isLoud(item));
  const lines = [];
  if (loud.length === 0 && under && isLoud(under)) {
    lines.push(`Neutral colours outside, with a hint of ${colourName(under.color)} from the ${kindOf(under.kind).label.toLowerCase()} underneath.`);
  } else if (loud.length === 0) {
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
  const upper = mid ? kindOf(mid.kind).label.toLowerCase() : "top";
  const shade = read(body.color).l - read(bottom.color).l;
  const below = kindOf(bottom.kind).label.toLowerCase();
  if (Math.abs(shade) >= 25) lines.push(`The ${upper} is ${shade > 0 ? "lighter" : "darker"} than the ${below}, which gives clear contrast.`);
  else if (Math.abs(shade) < 18 && distance(read(body.color), read(bottom.color)) >= 5) lines.push(`The ${upper} and ${below} are close in shade, so there’s little contrast.`);
  const casual = dressShoesClash(pieces);
  if (casual) lines.push(`Dress shoes look odd with ${casual === mid || casual === top ? "a " : ""}${kindOf(casual.kind).label.toLowerCase()}.`);
  return lines.join(" ");
};

const GOOD_ENOUGH = 78;
const LEANING = 5; // points a season's best types are worth when choosing
const STARTS_TO_TRY = 12;
const PARTIALS_KEPT = 30; // unfinished outfits carried on to the next piece
const UNDERS_EACH = 4; // shirts tried under each finished look
const keyOf = (pieces) => SLOTS.map((slot) => pieces[slot]?.id || "-").join("|");
const shuffled = (list, random) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy;
};

/** Pieces that can go in an outfit that season, by slot. */
export const wearable = (items, season) => {
  const { kinds } = seasonOf(season);
  return Object.fromEntries(SLOTS.map((slot) => [slot, items.filter((item) => item.color && kinds.includes(item.kind) && slotOf(item) === slot)]));
};

/** What to add before a season can be dressed properly, in words. `must` is what no outfit can do without. */
export const gaps = (items, season) => {
  const has = wearable(items, season);
  const summer = season === "summer";
  const body = summer ? has.top.length : has.top.length + has.mid.length;
  const must = [!body && (summer ? "a T-shirt, shirt or polo" : "a shirt"), !has.bottom.length && (summer ? "shorts or pants" : "pants or jeans")];
  const nice = [
    season === "winter" && !has.outer.length && "a jacket or coat",
    ["winter", "fall"].includes(season) && !has.mid.length && "a sweater or hoodie",
    season === "spring" && !has.mid.length && !has.outer.length && "a sweater, hoodie or jacket",
    Boolean(body) && !has.top.length && "a shirt to go underneath",
    !has.shoes.length && "shoes",
  ];
  return { must: must.filter(Boolean), nice: nice.filter(Boolean) };
};

/** The season's layers that this closet can make, holding on to kept pieces. */
const stacksFor = (season, choices, isKept) => {
  const { stacks } = seasonOf(season);
  let can = stacks.filter((stack) => stack.every((slot) => choices[slot].length));
  if (!can.length) {
    // Something is missing, so wear as many of the layers as there are.
    const partly = stacks.map((stack) => stack.filter((slot) => choices[slot].length)).filter((stack) => stack.includes("mid") || stack.includes("top"));
    can = partly.filter((stack) => stack.length === Math.max(...partly.map(({ length }) => length)));
  }
  const keeps = (stack) => stack.filter(isKept).length;
  const most = Math.max(...can.map(keeps));
  return can.filter((stack) => keeps(stack) === most);
};

/**
 * Takes a random sweater, hoodie or shirt (whichever shows), then finds what
 * suits it best, layered for the season. Pieces that nothing suits are passed
 * over while there are others. `kept` pins items by slot, and `seen` (a Set this
 * fills) stops the same outfit coming straight back.
 */
export const makeOutfit = (items, { season, kept = {}, seen = new Set(), random = Math.random }) => {
  const choices = wearable(items, season);
  if (gaps(items, season).must.length) return null;
  const isKept = (slot) => choices[slot].some(({ id }) => id === kept[slot]);
  const stacks = shuffled(stacksFor(season, choices, isKept), random);
  for (const slot of SLOTS) if (isKept(slot)) choices[slot] = choices[slot].filter(({ id }) => id === kept[slot]);

  // Taking turns between the season's kinds of layering.
  const startSlot = (stack) => (stack.includes("mid") ? "mid" : "top");
  const queues = stacks.map((stack) => shuffled(choices[startSlot(stack)], random).map((start) => ({ stack, start })));
  const starts = Array.from({ length: STARTS_TO_TRY }, (_, turn) => queues.map((queue) => queue[turn])).flat().filter(Boolean).slice(0, STARTS_TO_TRY);

  const rank = (pieces) => scoreOutfit(pieces) + LEANING * Object.values(pieces).filter((item) => item && seasonOf(season).best.includes(item.kind)).length;

  // Adds one piece at a time, carrying on with only the best so far.
  const outfitsFor = ({ stack, start }) => {
    const first = startSlot(stack);
    const best = (list, count) => list.map((pieces) => ({ pieces, rank: rank(pieces) })).sort((a, b) => b.rank - a.rank).slice(0, count).map(({ pieces }) => pieces);
    const withEach = (pieces, slot) => shuffled(choices[slot], random).map((item) => ({ ...pieces, [slot]: item }));
    let looks = [{ outer: null, mid: null, top: null, bottom: null, shoes: null, [first]: start }];
    for (const slot of ["bottom", "shoes", "outer"]) {
      if (choices[slot].length && (slot !== "outer" || stack.includes("outer"))) looks = best(looks.flatMap((pieces) => withEach(pieces, slot)), PARTIALS_KEPT);
    }
    if (first === "mid" && stack.includes("top")) looks = looks.flatMap((pieces) => best(withEach(pieces, "top"), UNDERS_EACH));
    return looks.map((pieces) => ({ pieces, key: keyOf(pieces), score: scoreOutfit(pieces), rank: rank(pieces) }));
  };

  let best = null;
  let bestSeen = 0;
  for (const start of starts) {
    const all = outfitsFor(start);
    bestSeen = Math.max(bestSeen, ...all.filter(({ key }) => seen.has(key)).map((look) => look.rank));
    const fresh = all.filter(({ key }) => !seen.has(key));
    if (!fresh.length) continue;
    const highest = Math.max(...fresh.map((look) => look.rank));
    if (!best || highest > best.highest) best = { highest, options: fresh.filter((look) => look.rank >= highest - 5) };
    if (best.options.some(({ score }) => score >= GOOD_ENOUGH)) break;
  }
  // Out of new outfits, or only much worse ones are left: go round again.
  if (seen.size > 1 && (!best || best.highest < bestSeen - 15)) {
    const last = [...seen].pop();
    seen.clear();
    const again = makeOutfit(items, { season, kept, seen: new Set([last]), random });
    seen.add(keyOf(again.pieces));
    return again;
  }
  if (!best) {
    // There is only one outfit to make.
    const [only] = outfitsFor(starts[0]);
    return { pieces: only.pieces, score: only.score };
  }
  const chosen = best.options[Math.floor(random() * best.options.length)];
  seen.add(chosen.key);
  return { pieces: chosen.pieces, score: chosen.score };
};
