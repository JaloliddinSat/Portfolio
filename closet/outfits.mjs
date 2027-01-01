// Picks outfits by colour. The score follows what studies and style guides
// agree on (sources in docs/development.md):
//  - Outfits people rate as fashionable are moderately matched: not all one
//    colour, not all different.
//  - Two colours look better together the closer their hues, and with a clear
//    light/dark difference. Strongly different hues are the riskiest.
//  - Neutrals (black, white, grey, navy, denim, brown, beige, olive) go with
//    anything, so one real colour plus neutrals is the easy win.
//  - Near misses, like navy with black, look like a mistake.
//  - The dressier the style, the less strong colour. Business formal is a dark
//    blazer with matching pants, a light shirt and dark shoes.
import { colourName, distance, hueGap, read } from "./colour.mjs?v=8";
import { kindOf } from "./kinds.mjs?v=8";

// From the outside in, then down.
export const SLOTS = ["outer", "mid", "top", "bottom", "shoes"];

const LONG_BOTTOMS = ["jeans", "pants", "sweatpants"];
const CLOSED_SHOES = ["sneakers", "boots", "dressshoes"];
const ANY_TOP = ["tshirt", "longsleeve", "shirt", "polo"];
const MIDS = ["sweater", "hoodie", "blazer"];
// What each season wears. `stacks` are its layers and `best` the types to lean
// towards when the colours are about as good. `kinds` are the types worn then,
// unless other seasons were picked for a piece. `extra` layers are only worn when
// one was picked for that season, like a light hoodie for summer.
export const SEASONS = [
  {
    id: "winter", label: "Winter",
    stacks: [["outer", "mid", "top"]], best: ["coat", "boots"],
    kinds: [...ANY_TOP, ...MIDS, "jacket", "coat", ...LONG_BOTTOMS, ...CLOSED_SHOES],
  },
  {
    id: "spring", label: "Spring",
    stacks: [["mid", "top"], ["outer", "top"]], best: [],
    kinds: [...ANY_TOP, ...MIDS, "jacket", ...LONG_BOTTOMS, ...CLOSED_SHOES],
  },
  {
    id: "summer", label: "Summer",
    stacks: [["top"]], extra: [["mid", "top"], ["outer", "top"]], best: ["shorts"],
    kinds: ["tshirt", "shirt", "polo", "shorts", "jeans", "pants", "sneakers", "sandals", "dressshoes"],
  },
  {
    id: "fall", label: "Fall",
    stacks: [["mid", "top"], ["outer", "mid", "top"]], best: [],
    kinds: [...ANY_TOP, ...MIDS, "jacket", "coat", ...LONG_BOTTOMS, ...CLOSED_SHOES],
  },
];
export const seasonOf = (id) => SEASONS.find((season) => season.id === id);

/** The seasons a piece is worn in: the ones picked for it, or else what its type suits. */
export const seasonsOf = ({ kind, seasons }) => seasons || SEASONS.filter(({ kinds }) => kinds.includes(kind)).map(({ id }) => id);

// How dressy an outfit is. Pieces carry the ids of the styles they suit. `loud` is
// how much strong colour a style takes (1 is one loud piece) before each bit more
// costs `cost`, and `needs` is how its missing pieces are described.
export const STYLES = [
  { id: "casual", label: "Casual", loud: 2.2, cost: 0.12, needs: {} },
  {
    id: "business", label: "Business casual", loud: 1, cost: 0.3,
    needs: { summerTop: "a shirt or polo", bottom: "pants", summerBottom: "pants", mid: "a sweater or blazer", layer: "a sweater, blazer or jacket" },
  },
  {
    id: "formal", label: "Business formal", loud: 0.5, cost: 0.3, best: ["coat", "dressshoes"],
    needs: { bottom: "pants", outer: "a coat", shoes: "dress shoes" },
  },
];
const ANY_STYLE = { loud: 1.6, cost: 0.12, needs: {} };
export const styleOf = (id) => STYLES.find((style) => style.id === id) || ANY_STYLE;
export const hasStyle = (item, style) => !style || Boolean(item.styles?.includes(style));

/** The layers to wear. Business formal is always a blazer over a shirt. */
const layersFor = (season, style) => {
  const { stacks, extra = [] } = seasonOf(season);
  if (style === "formal") return [...stacks, ...extra].filter((stack) => stack.includes("mid"));
  // The usual layers come up three times as often as each extra one.
  return extra.length ? [...stacks, ...stacks, ...stacks, ...extra] : stacks;
};

/** The season on a date, north of the equator. */
export const seasonNow = (date = new Date()) => ["winter", "spring", "summer", "fall"][Math.floor(((date.getMonth() + 1) % 12) / 3)];

const slotOf = (item) => kindOf(item.kind)?.slot || null;

/**
 * Whether it hides the shirt under it, so that shirt can be of any style and season.
 * A blazer is open at the top and a jacket comes off indoors, so they don't.
 */
export const overshadows = (item) => slotOf(item || {}) === "mid" && item.kind !== "blazer";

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
/** Every pair of colours is compared many times while picking, so each answer is kept. */
const remembered = (compare) => {
  const answers = new Map();
  return (hexA, hexB) => {
    const key = hexA + hexB;
    if (!answers.has(key)) answers.set(key, compare(hexA, hexB));
    return answers.get(key);
  };
};
const pairOf = remembered(pairScore);

const CASUAL = new Set(["hoodie", "sweatpants", "shorts"]);
/** The one rule that isn't about colour: dress shoes or a blazer with something too casual for them. */
const tooCasual = ({ shoes, mid, top, bottom }) => {
  const dressy = mid?.kind === "blazer" ? mid : shoes?.kind === "dressshoes" ? shoes : null;
  const casual = dressy && [mid, top, bottom].find((item) => item && CASUAL.has(item.kind));
  return casual ? { dressy, casual } : null;
};

// Two pictures of one suit rarely average to exactly the same colour.
const SAME_CLOTH = 8;
const isSameCloth = remembered((hexA, hexB) => distance(read(hexA), read(hexB)) < SAME_CLOTH);
const isSuit = ({ mid, bottom }) => mid?.kind === "blazer" && bottom?.kind === "pants" && isSameCloth(mid.color, bottom.color);
// Dark shoes and coats go with a dark suit without any contrast, except brown with black.
const isDarkPair = remembered((hexA, hexB) => {
  if (read(hexA).l >= 45 || read(hexB).l >= 45) return false;
  const names = [colourName(hexA), colourName(hexB)];
  return !(names.includes("black") && names.some((name) => name.includes("brown")));
});
/** In business formal the shirt is clearly lighter than the blazer, which also rules out pale suits. */
const isShirtLighter = ({ mid, top }) => read(top.color).l - read(mid.color).l >= 25;

/** An outfit's score out of 100. `pieces` maps slots to items, and `style` is how dressy it should be. */
export const scoreOutfit = (pieces, style = null) => {
  const { outer, mid, top, bottom, shoes } = pieces;
  const formal = style === "formal";
  const suit = isSuit(pieces);
  // An overshadowed shirt barely shows, so it counts for little. One under a blazer counts in full.
  const body = mid || top;
  const under = overshadows(mid) ? top : null;
  const shirt = mid && !under ? top : null;
  const match = (one, two) => {
    if (suit && one === mid && two === bottom) return 1;
    const score = pairOf(one.color, two.color);
    return formal && (one === outer || two === shoes) && isDarkPair(one.color, two.color) ? Math.max(score, 0.92) : score;
  };
  // Neighbouring pieces matter most.
  const showing = [[body, bottom, 3], [bottom, shoes, 2], [body, shoes, 1], [outer, body, 2], [outer, bottom, 2], [outer, shoes, 1], [mid, shirt, 2], [shirt, bottom, 1]]
    .filter(([one, two]) => one && two)
    .map(([one, two, weight]) => ({ weight, score: match(one, two) }));
  const all = under ? [...showing, { weight: 1, score: pairOf(mid.color, under.color) }] : showing;
  const average = all.reduce((sum, { weight, score }) => sum + weight * score, 0) / all.reduce((sum, { weight }) => sum + weight, 0);
  // One bad pairing spoils an outfit more than an average shows.
  let score = 0.75 * average + 0.25 * Math.min(...showing.map((pair) => pair.score));

  const worn = [outer, body, shirt, bottom, shoes].filter(Boolean);
  const colours = worn.map((item) => read(item.color));
  const matchyMatchy = colours.every((one) => colours.every((two) => distance(one, two) < 14));
  if (matchyMatchy) score -= 0.08;
  const loud = worn.reduce((sum, item) => sum + loudness(item.color), 0) + (under ? 0.4 * loudness(under.color) : 0);
  const { loud: allowed, cost } = styleOf(style);
  score -= cost * Math.max(0, loud - allowed);
  if (tooCasual(pieces)) score -= 0.25;
  if (formal && mid && !suit) score -= 0.12;
  if (formal && mid && top && !isShirtLighter(pieces)) score -= 0.12;
  return Math.round(clamp(score) * 100);
};

export const verdict = (score) => (score >= 86 ? "Great match" : score >= 76 ? "Good match" : score >= 65 ? "Okay match" : "Weak match");

const BE_PLURAL = new Set(["bottom", "shoes"]);
const called = (slot, item) => `${colourName(item.color)} ${kindOf(item.kind).label.toLowerCase()}`;

/** A few plain sentences on why the colours do or don't work. */
export const explain = (pieces, style = null) => {
  const { mid, top, bottom } = pieces;
  const body = mid || top;
  const isBlazer = mid?.kind === "blazer";
  const under = overshadows(mid) ? top : null; // barely shows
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
  if (isSuit(pieces)) lines.push("The blazer and pants match, like a suit.");
  else if (style === "formal" && isBlazer) lines.push(`The blazer and ${below} don’t match, so it isn’t quite a suit.`);
  else if (Math.abs(shade) >= 25) lines.push(`The ${upper} is ${shade > 0 ? "lighter" : "darker"} than the ${below}, which gives clear contrast.`);
  else if (Math.abs(shade) < 18 && distance(read(body.color), read(bottom.color)) >= 5) lines.push(`The ${upper} and ${below} are close in shade, so there’s little contrast.`);
  if (style === "formal" && isBlazer && top && !isShirtLighter(pieces)) lines.push("A dark blazer with a much lighter shirt would look more formal.");
  const clash = tooCasual(pieces);
  if (clash) lines.push(`${clash.dressy === mid ? "A blazer looks" : "Dress shoes look"} odd with ${clash.casual === mid || clash.casual === top ? "a " : ""}${kindOf(clash.casual.kind).label.toLowerCase()}.`);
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

/** Pieces that can go in an outfit of that season and style, by slot, and as `under` the shirts a sweater or hoodie can hide. */
export const wearable = (items, season, style = null) => {
  const ready = items.filter((item) => item.color && hasStyle(item, style));
  const inSeason = ready.filter((item) => seasonsOf(item).includes(season));
  const choices = Object.fromEntries(SLOTS.map((slot) => [slot, inSeason.filter((item) => slotOf(item) === slot)]));
  if (style === "formal") {
    // It needs a blazer all year, so until one is picked for the season, any without picked seasons will do.
    const blazers = ready.filter(({ kind }) => kind === "blazer");
    choices.mid = blazers.filter((item) => seasonsOf(item).includes(season));
    if (!choices.mid.length) choices.mid = blazers.filter(({ seasons }) => !seasons);
  }
  choices.under = items.filter((item) => item.color && slotOf(item) === "top" && seasonsOf(item).length);
  return choices;
};
/** The shirts that can be worn with a sweater, hoodie or blazer, or with none. */
export const topsWith = (choices, mid) => (overshadows(mid) ? choices.under : choices.top);

const NEEDS = {
  top: "a shirt", summerTop: "a T-shirt, shirt or polo", bottom: "pants or jeans", summerBottom: "shorts or pants",
  outer: "a jacket or coat", mid: "a sweater or hoodie", layer: "a sweater, hoodie or jacket", shoes: "shoes",
};
/** What to add before a season can be dressed properly, in words. `must` is what no outfit can do without. */
export const gaps = (items, season, style = null) => {
  const has = wearable(items, season, style);
  const needs = { ...NEEDS, ...styleOf(style).needs };
  const summer = season === "summer";
  if (style === "formal") {
    const must = [!has.mid.length && "a blazer", !has.top.length && needs.top, !has.bottom.length && needs.bottom];
    const nice = [season === "winter" && !has.outer.length && needs.outer, !has.shoes.length && needs.shoes];
    return { must: must.filter(Boolean), nice: nice.filter(Boolean) };
  }
  const canLayer = has.mid.some((mid) => topsWith(has, mid).length);
  const body = has.top.length || (summer ? canLayer : has.mid.length);
  const must = [!body && (summer ? needs.summerTop : needs.top), !has.bottom.length && (summer ? needs.summerBottom : needs.bottom)];
  const nice = [
    season === "winter" && !has.outer.length && needs.outer,
    ["winter", "fall"].includes(season) && !has.mid.length && needs.mid,
    season === "spring" && !has.mid.length && !has.outer.length && needs.layer,
    Boolean(body) && !has.top.length && !canLayer && "a shirt to go underneath",
    !has.shoes.length && needs.shoes,
  ];
  return { must: must.filter(Boolean), nice: nice.filter(Boolean) };
};

/** The layers that this closet can make, holding on to kept pieces. */
const stacksFor = (season, style, choices, kept) => {
  const stacks = layersFor(season, style);
  const topsIn = (stack) => (stack.includes("mid") && choices.mid.length ? choices.mid.flatMap((mid) => topsWith(choices, mid)) : choices.top);
  const has = (stack, slot) => (slot === "top" ? topsIn(stack) : choices[slot]);
  let can = stacks.filter((stack) => stack.every((slot) => has(stack, slot).length));
  if (!can.length) {
    // Something is missing, so wear as many of the layers as there are.
    const partly = stacks.map((stack) => stack.filter((slot) => has(stack, slot).length)).filter((stack) => stack.includes("mid") || stack.includes("top"));
    can = partly.filter((stack) => stack.length === Math.max(...partly.map(({ length }) => length)));
  }
  const keeps = (stack) => stack.filter((slot) => has(stack, slot).some(({ id }) => id === kept[slot])).length;
  const most = Math.max(...can.map(keeps));
  return can.filter((stack) => keeps(stack) === most);
};

/**
 * Takes a random sweater, hoodie or shirt (whichever shows), then finds what
 * suits it best, layered for the season. Pieces that nothing suits are passed
 * over while there are others. `kept` pins items by slot, and `seen` (a Set this
 * fills) stops the same outfit coming straight back.
 */
export const makeOutfit = (items, { season, style = null, kept = {}, seen = new Set(), random = Math.random }) => {
  const choices = wearable(items, season, style);
  if (gaps(items, season, style).must.length) return null;
  const pin = (slot, id) => {
    const isKept = choices[slot].some((item) => item.id === id);
    if (isKept) choices[slot] = choices[slot].filter((item) => item.id === id);
    return isKept;
  };
  for (const slot of SLOTS) if (slot !== "top") pin(slot, kept[slot]);
  // A kept shirt that doesn't fit the season or style itself needs something that overshadows it.
  const fits = pin("top", kept.top);
  if (fits) pin("under", kept.top);
  else if (choices.mid.some(overshadows) && pin("under", kept.top)) choices.mid = choices.mid.filter(overshadows);
  const stacks = shuffled(stacksFor(season, style, choices, kept), random);

  // Taking turns between the season's kinds of layering.
  const startSlot = (stack) => (stack.includes("mid") ? "mid" : "top");
  const startsFor = (stack) => choices[startSlot(stack)].filter((start) => startSlot(stack) === "top" || !stack.includes("top") || topsWith(choices, start).length);
  const queues = stacks.map((stack) => shuffled(startsFor(stack), random).map((start) => ({ stack, start })));
  const starts = Array.from({ length: STARTS_TO_TRY }, (_, turn) => queues.map((queue) => queue[turn])).flat().filter(Boolean).slice(0, STARTS_TO_TRY);

  const favourites = styleOf(style).best || seasonOf(season).best;
  const rank = (pieces) => scoreOutfit(pieces, style) + LEANING * Object.values(pieces).filter((item) => item && favourites.includes(item.kind)).length;

  // Adds one piece at a time, carrying on with only the best so far.
  const outfitsFor = ({ stack, start }) => {
    const first = startSlot(stack);
    const best = (list, count) => list.map((pieces) => ({ pieces, rank: rank(pieces) })).sort((a, b) => b.rank - a.rank).slice(0, count).map(({ pieces }) => pieces);
    const withEach = (pieces, slot) => shuffled(slot === "top" ? topsWith(choices, start) : choices[slot], random).map((item) => ({ ...pieces, [slot]: item }));
    let looks = [{ outer: null, mid: null, top: null, bottom: null, shoes: null, [first]: start }];
    for (const slot of ["bottom", "shoes", "outer"]) {
      if (choices[slot].length && (slot !== "outer" || stack.includes("outer"))) looks = best(looks.flatMap((pieces) => withEach(pieces, slot)), PARTIALS_KEPT);
    }
    if (first === "mid" && stack.includes("top")) looks = looks.flatMap((pieces) => best(withEach(pieces, "top"), UNDERS_EACH));
    return looks.map((pieces) => ({ pieces, key: keyOf(pieces), score: scoreOutfit(pieces, style), rank: rank(pieces) }));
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
    const again = makeOutfit(items, { season, style, kept, seen: new Set([last]), random });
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
