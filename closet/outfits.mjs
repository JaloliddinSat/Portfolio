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
import { colourName, distance, hueGap, read } from "./colour.mjs?v=16";
import { kindOf } from "./kinds.mjs?v=16";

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

export const slotOf = (item) => kindOf(item.kind)?.slot || null;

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

/** Colours are looked at many times while picking, so each answer is kept. */
const remembered = (work) => {
  const answers = new Map(); // a map for each first colour, which is far quicker than joining the two
  return (hexA, hexB) => {
    let known = answers.get(hexA);
    if (!known) answers.set(hexA, known = new Map());
    let answer = known.get(hexB);
    if (answer === undefined) known.set(hexB, answer = work(hexA, hexB));
    return answer;
  };
};

/** 0 for a neutral, 1 for a loud colour. */
export const loudness = remembered((hex) => {
  const { l, c, h } = read(hex);
  let loud = clamp((c - 10) / 35);
  if (h > 240 && h < 305 && c < 38) loud *= 0.4; // navy and denim
  if (h > 45 && h < 118 && c < 40) loud *= 0.45; // brown, tan, beige, olive
  if (l < 25) loud *= 0.6; // very dark colours read close to black
  return loud;
});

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
export const isAlike = remembered((hexA, hexB) => distance(read(hexA), read(hexB)) < 14);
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
  const matchyMatchy = worn.every((one) => worn.every((two) => isAlike(one.color, two.color)));
  if (matchyMatchy) score -= 0.08;
  const loud = worn.reduce((sum, item) => sum + loudness(item.color), 0) + (under ? 0.4 * loudness(under.color) : 0);
  const { loud: allowed, cost } = styleOf(style);
  score -= cost * Math.max(0, loud - allowed);
  if (tooCasual(pieces)) score -= 0.25;
  if (formal && mid && !suit) score -= 0.12;
  if (formal && mid && top && !isShirtLighter(pieces)) score -= 0.12;
  return Math.round(clamp(score) * 100);
};

export const GREAT = 86;
export const verdict = (score) => (score >= GREAT ? "Great match" : score >= 76 ? "Good match" : score >= 65 ? "Okay match" : "Weak match");

const BE_PLURAL = new Set(["bottom", "shoes"]);
const called = (slot, item) => `${colourName(item.color)} ${kindOf(item.kind).label.toLowerCase()}`;

export const LOUD = 0.42; // from here on a colour is a real one and not a neutral
const isLoud = (item) => loudness(item.color) > LOUD;
const FAMILY = 35; // degrees on the colour wheel, as are the next two
const NEIGHBOURS = 75;
const OPPOSITES = 110;

/** The two strong colours that are furthest apart on the colour wheel, and how far. */
const furthest = (loud) => loud
  .flatMap((one, index) => loud.slice(index + 1).map((two) => ({ one, two, gap: hueGap(read(one.color), read(two.color)) })))
  .sort((a, b) => b.gap - a.gap)[0];

const RECIPES = {
  neutral: ["All neutral", "Black, white, grey, navy, denim and browns go with anything. What counts is light against dark."],
  hint: ["Neutrals and a hint of colour", "Neutrals on the outside go with anything, so the colour underneath is free to be bold."],
  accent: ["One colour and neutrals", "Style guides call this an accent colour. One piece leads and neutrals carry the rest. It’s the easiest mix to get right."],
  tonal: ["Shades of one colour", "Colour theory calls this monochromatic. It works best with a clear step from light to dark."],
  neighbours: ["Neighbouring colours", "Colour theory calls this analogous. In studies, people like two colours better the closer they sit on the wheel."],
  opposites: ["Opposite colours", "Colour theory calls this complementary. It’s the boldest mix, and easier when one of the two leads."],
  mixed: ["Mixed colours", "Neither neighbours nor opposites, so they pull in different directions. A neutral in place of one would calm it."],
};
/** The colour theory an outfit follows: { id, name, about }. Says the same as `explain`. */
export const recipeOf = ({ outer, mid, top, bottom, shoes }) => {
  const under = overshadows(mid) ? top : null;
  const clothes = [outer, mid || top, under ? null : mid && top, bottom].filter(Boolean);
  const loud = [...clothes, shoes].filter((item) => item && isLoud(item));
  const isFamily = clothes.length > 1 && clothes.every(({ color }) => read(color).c >= 8 && clothes.every((other) => hueGap(read(color), read(other.color)) <= FAMILY));
  const pick = () => {
    if (loud.length === 1) return "accent";
    if (!loud.length) return under && isLoud(under) ? "hint" : isFamily ? "tonal" : "neutral";
    const { gap } = furthest(loud);
    return gap <= FAMILY ? "tonal" : gap <= NEIGHBOURS ? "neighbours" : gap >= OPPOSITES ? "opposites" : "mixed";
  };
  const id = pick();
  return { id, name: RECIPES[id][0], about: RECIPES[id][1] };
};

/** A few plain sentences on why the colours do or don't work, to follow the recipe's name. */
export const explain = (pieces, style = null) => {
  const { mid, top, bottom } = pieces;
  const body = mid || top;
  const isBlazer = mid?.kind === "blazer";
  const under = overshadows(mid) ? top : null; // barely shows
  const loud = SLOTS.filter((slot) => pieces[slot] && pieces[slot] !== under).map((slot) => [slot, pieces[slot]]).filter(([, item]) => isLoud(item));
  const lines = [];
  if (loud.length === 0 && under && isLoud(under)) {
    lines.push(`There’s a hint of ${colourName(under.color)} from the ${kindOf(under.kind).label.toLowerCase()} underneath.`);
  } else if (loud.length === 0) {
    lines.push("They go together easily.");
  } else if (loud.length === 1) {
    const [slot, item] = loud[0];
    lines.push(`The ${called(slot, item)} ${BE_PLURAL.has(slot) ? "are" : "is"} the one real colour.`);
  } else {
    const { one, two, gap } = furthest(loud.map(([, item]) => item));
    const names = [colourName(one.color), colourName(two.color)];
    const both = names[0] === names[1] ? `The ${names[0]} pieces` : `${names[0][0].toUpperCase()}${names[0].slice(1)} and ${names[1]}`;
    if (gap <= FAMILY) lines.push(`${both} are from the same colour family.`);
    else if (gap <= NEIGHBOURS) lines.push(`${both} sit close together on the colour wheel.`);
    else if (gap >= OPPOSITES) lines.push(`${both} sit across from each other on the colour wheel, which is harder to pull off.`);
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
export const keyOf = (pieces) => SLOTS.map((slot) => pieces[slot]?.id || "-").join("|");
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

/** What can be worn and in which layers, with the kept pieces as the only choice for their slot. */
export const prepare = (items, { season, style, kept }) => {
  const choices = wearable(items, season, style);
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
  return { choices, stacks: stacksFor(season, style, choices, kept) };
};
const NOTHING = { outer: null, mid: null, top: null, bottom: null, shoes: null };
const favouritesIn = (pieces, season, style) => {
  const favourites = styleOf(style).best || seasonOf(season).best;
  return Object.values(pieces).filter((item) => item && favourites.includes(item.kind)).length;
};

/**
 * The hidden shirts worth comparing. All that counts under a sweater is how well the
 * two colours go together and how loud the shirt is, so one that another beats on
 * both can't give a higher score.
 */
const contenders = (mid, shirts) => {
  const rated = shirts.map((top) => ({ top, pair: pairOf(mid.color, top.color), loud: loudness(top.color) })).sort((a, b) => b.pair - a.pair || a.loud - b.loud);
  let quietest = Infinity;
  return rated.filter(({ loud }) => loud < quietest && ((quietest = loud), true)).map(({ top }) => top);
};

/** What each outfit starts from: what shows on top, the slots to add, and the shirts that could be hidden under it. */
export const startsOf = ({ choices, stacks }) => [...new Map(stacks.map((stack) => [stack.join(), stack])).values()].flatMap((stack) => {
  const rest = ["bottom", "shoes", ...(stack.includes("outer") ? ["outer"] : [])].filter((slot) => choices[slot].length);
  if (!stack.includes("mid")) return choices.top.map((top) => ({ pieces: { ...NOTHING, top }, rest, hidden: [] }));
  return choices.mid.filter((mid) => !stack.includes("top") || topsWith(choices, mid).length).map((mid) => ({
    pieces: { ...NOTHING, mid },
    rest: stack.includes("top") && !overshadows(mid) ? ["bottom", "top", ...rest.slice(1)] : rest,
    hidden: stack.includes("top") && overshadows(mid) ? contenders(mid, choices.under) : [],
  }));
});

// Up to this many possible outfits, a ranking compares every one. Beyond it, only the
// best unfinished ones get the next piece, which hardly ever misses any.
const MOST_COMPARED = 60000;
/**
 * The `limit` highest scoring outfits, highest first. Outfits that only differ in
 * an overshadowed shirt count once, and where scores are equal it goes for
 * pieces that aren't in the list yet.
 */
export const rankOutfits = (items, { season, style = null, kept = {}, limit = 12 }) => {
  if (gaps(items, season, style).must.length) return [];
  const { choices, stacks } = prepare(items, { season, style, kept });
  const starts = startsOf({ choices, stacks });
  const possible = starts.reduce((sum, { rest }) => sum + rest.reduce((count, slot) => count * choices[slot].length, 1), 0);
  const widest = Math.max(...SLOTS.map((slot) => choices[slot].length));
  const width = possible <= MOST_COMPARED ? Infinity : Math.max(4, Math.floor(MOST_COMPARED / (starts.length * widest)));
  const scored = (pieces) => ({ pieces, score: scoreOutfit(pieces, style) });
  const byScore = (a, b) => b.score - a.score;
  const looks = starts.flatMap(({ pieces, rest, hidden }) => {
    let some = [pieces];
    for (const slot of rest) {
      if (some.length > width) some = some.map(scored).sort(byScore).slice(0, width).map((look) => look.pieces);
      some = some.flatMap((unfinished) => choices[slot].map((item) => ({ ...unfinished, [slot]: item })));
    }
    return some.map((done) => ({ ...scored(done), hidden }));
  }).sort(byScore);

  // Add the hidden shirts, until nothing that's left could still make the list.
  const found = [];
  let highest = [];
  for (const look of looks) {
    // The hidden shirt is at most a quarter of the average, which is 75 of the 100 points.
    const couldReach = look.score + 0.19 * (100 - look.score) + 1;
    if (highest.length === limit && couldReach < highest[limit - 1]) break;
    const score = look.hidden.length ? Math.max(...look.hidden.map((top) => scoreOutfit({ ...look.pieces, top }, style))) : look.score;
    if (highest.length === limit && score < highest[limit - 1]) continue;
    found.push({ ...look, score, lean: favouritesIn(look.pieces, season, style) });
    if (highest.length < limit || score > highest[limit - 1]) highest = [...highest, score].sort((a, b) => b - a).slice(0, limit);
  }

  const used = new Map();
  const repeats = (pieces) => SLOTS.reduce((sum, slot) => sum + (used.get(pieces[slot]?.id) || 0), 0);
  const leastOf = (list, count) => list.reduce((least, one) => (count(one) < count(least) ? one : least));
  const ranked = [];
  found.sort((a, b) => b.score - a.score || b.lean - a.lean);
  while (found.length && ranked.length < limit) {
    const ties = found.filter(({ score }) => score === found[0].score);
    found.splice(0, ties.length);
    while (ties.length && ranked.length < limit) {
      const next = leastOf(ties, ({ pieces }) => repeats(pieces));
      ties.splice(ties.indexOf(next), 1);
      // Any hidden shirt that scores the same will do, so they take turns as well.
      const shirts = next.hidden.length ? choices.under.map((top) => scored({ ...next.pieces, top })).filter(({ score }) => score === next.score) : [next];
      const { pieces } = leastOf(shirts, (look) => repeats(look.pieces));
      for (const slot of SLOTS) if (pieces[slot]) used.set(pieces[slot].id, (used.get(pieces[slot].id) || 0) + 1);
      ranked.push({ pieces, score: next.score });
    }
  }
  return ranked;
};

/**
 * Takes a random sweater, hoodie or shirt (whichever shows), then finds what
 * suits it best, layered for the season. Pieces that nothing suits are passed
 * over while there are others. `kept` pins items by slot, and `seen` (a Set this
 * fills) stops the same outfit coming straight back.
 */
export const makeOutfit = (items, { season, style = null, kept = {}, seen = new Set(), random = Math.random }) => {
  if (gaps(items, season, style).must.length) return null;
  const { choices, stacks: possible } = prepare(items, { season, style, kept });
  const stacks = shuffled(possible, random);

  // Taking turns between the season's kinds of layering.
  const startSlot = (stack) => (stack.includes("mid") ? "mid" : "top");
  const startsFor = (stack) => choices[startSlot(stack)].filter((start) => startSlot(stack) === "top" || !stack.includes("top") || topsWith(choices, start).length);
  const queues = stacks.map((stack) => shuffled(startsFor(stack), random).map((start) => ({ stack, start })));
  const starts = Array.from({ length: STARTS_TO_TRY }, (_, turn) => queues.map((queue) => queue[turn])).flat().filter(Boolean).slice(0, STARTS_TO_TRY);

  const rank = (pieces) => scoreOutfit(pieces, style) + LEANING * favouritesIn(pieces, season, style);

  // Adds one piece at a time, carrying on with only the best so far.
  const outfitsFor = ({ stack, start }) => {
    const first = startSlot(stack);
    const best = (list, count) => list.map((pieces) => ({ pieces, rank: rank(pieces) })).sort((a, b) => b.rank - a.rank).slice(0, count).map(({ pieces }) => pieces);
    const withEach = (pieces, slot) => shuffled(slot === "top" ? topsWith(choices, start) : choices[slot], random).map((item) => ({ ...pieces, [slot]: item }));
    let looks = [{ ...NOTHING, [first]: start }];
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
