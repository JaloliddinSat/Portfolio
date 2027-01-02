// What the Outfits tab suggests: where an outfit's colours sit on the colour wheel, what
// else could go in one place, the one swap that helps most, and which new pieces would
// open up the most outfits.
// It all comes from the same score as the outfits themselves.

import { colourCalled, colourName, read } from "./colour.mjs?v=28";
import { kindOf } from "./kinds.mjs?v=28";
import { GREAT, LOUD, SEASONS, SLOTS, gaps, hasStyle, isAlike, keyOf, loudness, overshadows, prepare, scoreOutfit, seasonsOf, slotOf, startsOf, topsWith, wearable } from "./outfits.mjs?v=28";

/* ---------- the colour wheel ---------- */

// Parts of the wheel's radius. Neutrals stay inside the inner circle, and real
// colours nearer the edge the stronger they are.
export const WHEEL = { inner: 0.44, dot: 0.13, hint: 0.085, from: 0.56, to: 0.72 };
export const RED = 40; // the hue angle at the top of the wheel

/**
 * Where each piece goes: [{ slot, x, y, size }], from -1 to 1 with the middle at 0.
 * Dots that would overlap move apart. An overshadowed shirt gets a smaller one.
 */
export const placeOnWheel = (pieces) => {
  const dots = SLOTS.filter((slot) => pieces[slot]).map((slot, index) => {
    const { color } = pieces[slot];
    const loud = loudness(color);
    const isNeutral = loud <= LOUD;
    const size = slot === "top" && overshadows(pieces.mid) ? WHEEL.hint : WHEEL.dot;
    const [least, most] = isNeutral ? [0, WHEEL.inner - size - 0.02] : [WHEEL.from, WHEEL.to];
    const far = isNeutral ? (loud / LOUD) * most : least + ((loud - LOUD) / (1 - LOUD)) * (most - least);
    const turn = (read(color).h - RED) * Math.PI / 180;
    // A little apart to begin with, so that two in the same place have a way to go.
    return { slot, size, least, most, x: Math.sin(turn) * far + Math.cos(index * 2.4) * 0.01, y: -Math.cos(turn) * far + Math.sin(index * 2.4) * 0.01 };
  });
  for (let round = 0; round < 80; round += 1) {
    dots.forEach((one, index) => dots.slice(index + 1).forEach((two) => {
      const [x, y] = [two.x - one.x, two.y - one.y];
      const apart = Math.hypot(x, y) || 0.001;
      const push = Math.max(0, one.size + two.size + 0.02 - apart) / 2 / apart;
      one.x -= x * push; one.y -= y * push; two.x += x * push; two.y += y * push;
    }));
    for (const dot of dots) {
      const far = Math.hypot(dot.x, dot.y) || 0.001;
      const scale = Math.min(dot.most, Math.max(dot.least, far)) / far;
      dot.x *= scale; dot.y *= scale;
    }
  }
  return dots.map(({ slot, x, y, size }) => ({ slot, x, y, size }));
};

/* ---------- another piece in one place ---------- */

const highest = (list) => list.reduce((best, one) => (best && best.score >= one.score ? best : one), null);

/**
 * Everything owned for one place in an outfit. `fits` can be worn there, each with the
 * outfit it makes and its score: what's worn now first, then the highest. `others` can't
 * be in this season or style, each with the reason: "season", "style", "untagged" or "colour".
 */
export const optionsFor = (items, pieces, slot, { season, style = null }) => {
  const choices = wearable(items, season, style);
  const can = slot === "top" ? topsWith(choices, pieces.mid) : choices[slot];
  const fits = can.map((item) => {
    const look = { ...pieces, [slot]: item };
    const tops = topsWith(choices, item);
    // A shirt that only works hidden can't stay under a blazer, so the best one that can goes there.
    if (slot !== "mid" || !pieces.top || tops.some(({ id }) => id === pieces.top.id)) return { item, pieces: look, score: scoreOutfit(look, style) };
    const { score, ...best } = highest(tops.map((top) => ({ ...look, top, score: scoreOutfit({ ...look, top }, style) }))) || { ...look, top: null, score: scoreOutfit({ ...look, top: null }, style) };
    return { item, pieces: best, score };
  });
  const isWorn = ({ item }) => item.id === pieces[slot]?.id;
  fits.sort((a, b) => isWorn(b) - isWorn(a) || b.score - a.score);
  const why = (item) => (!item.color ? "colour" : !item.styles?.length && style ? "untagged" : !hasStyle(item, style) ? "style" : "season");
  return { fits, others: items.filter((item) => slotOf(item) === slot && !can.includes(item)).map((item) => ({ item, why: why(item) })) };
};

/* ---------- one swap ---------- */

const WORTH_IT = 3; // points a swap has to add

/** The piece to change for the highest score, all else staying: { slot, item, pieces, score, gain }, or null. */
export const bestSwap = (items, pieces, { season, style = null, kept = {} }) => {
  const choices = wearable(items, season, style);
  const now = scoreOutfit(pieces, style);
  let best = null;
  for (const slot of SLOTS) {
    if (!pieces[slot] || kept[slot]) continue;
    for (const item of slot === "top" ? topsWith(choices, pieces.mid) : choices[slot]) {
      const next = { ...pieces, [slot]: item };
      if (slot === "mid" && pieces.top && !topsWith(choices, item).some(({ id }) => id === pieces.top.id)) continue;
      const score = scoreOutfit(next, style);
      if (score >= now + WORTH_IT && score > (best?.score || 0)) best = { slot, item, pieces: next, score, gain: score - now };
    }
  }
  return best;
};

/* ---------- what's worth adding ---------- */

// Colours that each type is easy to find in, the most useful first.
const SHOPS = {
  coat: ["black", "navy", "dark grey", "tan", "grey", "beige", "olive", "brown"],
  jacket: ["black", "navy", "olive", "dark grey", "tan", "grey", "beige", "brown"],
  sweater: ["grey", "navy", "cream", "black", "light grey", "beige", "dark grey", "brown", "olive", "burgundy", "dark green", "light blue"],
  blazer: ["navy", "dark grey", "grey", "black"],
  tshirt: ["white", "black", "grey", "navy", "cream", "light grey", "olive", "light blue", "burgundy"],
  shirt: ["white", "light blue", "light grey", "cream", "navy", "black"],
  jeans: ["denim blue", "light blue"],
  pants: ["black", "navy", "grey", "beige", "dark grey", "light grey", "olive", "brown", "cream"],
  shorts: ["beige", "navy", "black", "grey", "olive", "denim blue", "light grey", "cream"],
  sneakers: ["white", "black", "grey", "cream", "beige", "brown"],
  dressshoes: ["black", "dark brown", "brown", "tan"],
};
// More of them, for when someone is choosing between the colours of one type.
const MORE_COLOURS = { pants: ["tan"], jeans: ["navy", "black", "dark grey", "grey", "cream"] };
/** The types to suggest for each part of an outfit. */
const typesFor = (season, style) => {
  const isSummer = season === "summer";
  if (style === "formal") return { outer: season === "winter" ? ["coat"] : [], mid: ["blazer"], top: ["shirt"], bottom: ["pants"], shoes: ["dressshoes"] };
  const isBusiness = style === "business";
  return {
    outer: isSummer ? [] : season === "winter" ? ["coat"] : ["jacket"],
    mid: isSummer ? [] : ["sweater"],
    top: isBusiness ? ["shirt"] : ["tshirt"],
    bottom: isBusiness ? ["pants"] : isSummer ? ["shorts"] : ["pants", "jeans"],
    shoes: isBusiness ? ["dressshoes"] : ["sneakers"],
  };
};

/** What a piece is matched with first: pants with what's worn above them, and the rest with the pants. */
const partnerOf = (pieces, slot) => (slot === "bottom" ? pieces.mid || pieces.top : pieces.bottom);

/**
 * How many great outfits a new piece would be seen in, and how good those are together.
 * Adds to `result`, so that going through the seasons counts an outfit once if it has a `seen`,
 * and notes the best score with each partner in `partners`.
 */
export const outfitsWith = (items, piece, { season, style = null }, result = { count: 0, total: 0 }) => {
  const slot = slotOf(piece);
  const all = [...items, piece];
  if (!slot || gaps(all, season, style).must.length || !wearable(all, season, style)[slot].includes(piece)) return result;
  const ready = prepare(all, { season, style, kept: { [slot]: piece.id } });
  for (const { pieces, rest, hidden } of startsOf(ready)) {
    // Another shirt under the same sweater looks like the same outfit.
    if (slot === "top" && hidden.length) continue;
    const add = (unfinished, index) => {
      if (index < rest.length) { for (const item of ready.choices[rest[index]]) add({ ...unfinished, [rest[index]]: item }, index + 1); return; }
      const score = hidden.length ? Math.max(...hidden.map((top) => scoreOutfit({ ...unfinished, top }, style))) : scoreOutfit(unfinished, style);
      if (score < GREAT) return;
      if (result.seen) {
        const key = keyOf(unfinished);
        if (result.seen.has(key)) return;
        result.seen.add(key);
        if (score > (result.best?.score || 0)) result.best = { pieces: unfinished, score };
        const partner = partnerOf(unfinished, slot);
        if (partner) result.partners.set(partner.id, Math.max(score, result.partners.get(partner.id) || 0));
      }
      result.count += 1;
      result.total += score;
    };
    add(pieces, 0);
  }
  return result;
};

const IDEAS = 3;
const mostFirst = (a, b) => b.count - a.count || b.total - a.total;
const useful = (found) => found.filter(({ count }) => count).sort(mostFirst);

/**
 * The pieces that would open up the most great outfits, the most first: up to three
 * from the Missing list as `{ want, count }`, and up to three ideas, each for another
 * part of an outfit, as `{ idea: { name, kind, color }, count }`. A generator, so that
 * a page can do it bit by bit.
 */
export function* worthAdding(items, wants, { season, style = null }) {
  const rated = [];
  for (const want of wants) {
    if (!want.color || !slotOf(want) || !hasStyle(want, style) || !seasonsOf(want).includes(season)) continue;
    rated.push({ want, ...outfitsWith(items, want, { season, style }) });
    yield;
  }
  const choices = wearable(items, season, style);
  const parts = []; // what was tried for each part of an outfit
  for (const [slot, types] of Object.entries(typesFor(season, style))) {
    const isThere = (kind, color) => items.some((item) => item.color && slotOf(item) === slot && isAlike(item.color, color)
      && (item.kind === kind || choices[slot].includes(item)) && (!item.styles?.length || hasStyle(item, style)))
      || rated.some(({ want }) => slotOf(want) === slot && isAlike(want.color, color));
    // A suit needs the very same cloth, so its other half takes its colour from the one owned.
    const cloth = style !== "formal" ? [] : slot === "bottom" ? choices.mid : slot === "mid" ? choices.bottom.filter(({ kind }) => kind === "pants") : [];
    const tried = [];
    for (const kind of types) {
      for (const color of [...cloth.map((item) => item.color), ...SHOPS[kind].map(colourCalled)]) {
        if (isThere(kind, color)) continue;
        const name = `${colourName(color)} ${kindOf(kind).label.toLowerCase()}`;
        const idea = { id: `idea-${slot}`, name: name[0].toUpperCase() + name.slice(1), kind, color };
        tried.push({ idea, ...outfitsWith(items, { ...idea, styles: style ? [style] : [], seasons: null }, { season, style }) });
        yield;
      }
    }
    // Nothing to add when something on the Missing list does at least as much.
    const [best] = useful(tried);
    if (best && !rated.some(({ want, count }) => slotOf(want) === slot && count >= best.count)) parts.push(useful(tried));
  }
  // Each idea is another colour as well, since three beige pieces aren't much of a choice.
  const ideas = [];
  for (const tried of parts.sort(([a], [b]) => mostFirst(a, b)).slice(0, IDEAS)) {
    ideas.push(tried.find(({ idea }) => !ideas.some((other) => isAlike(other.idea.color, idea.color))) || tried[0]);
  }
  return [...useful(rated).slice(0, IDEAS), ...ideas].sort(mostFirst);
}

/* ---------- the best colour for one type ---------- */

/** The types whose colours can be compared in a style, bottoms first. */
export const typesToCompare = (style = null) => {
  const types = new Set(["bottom", "top", "mid", "outer", "shoes"].flatMap((slot) => ["fall", "winter", "summer"].flatMap((season) => typesFor(season, style)[slot])));
  return [...types];
};

/**
 * Every colour a type is easy to find in, by how many different great outfits it would make
 * over the whole year with what's owned and on the Missing list: { kind, color, name, count, best, partners, like, want }, the
 * most first. `best` is the best of those outfits, `partners` every piece it makes one with (pants
 * for a sweater, say), since pieces of about the same colour do equally well, `like` a piece owned for the same place in
 * about that colour, and `want` one for it on the Missing list. A generator, like `worthAdding`.
 */
export function* bestColours(items, wants, kind, style = null) {
  const { slot } = kindOf(kind);
  const all = [...items, ...wants];
  const isLike = (color) => (item) => item.color && isAlike(item.color, color) && hasStyle(item, style);
  // A suit needs the very same cloth as its other half.
  const halves = style !== "formal" ? [] : all.filter((item) => item.color && hasStyle(item, style) && item.kind === { pants: "blazer", blazer: "pants" }[kind]);
  const colours = [];
  for (const color of [...halves.map((item) => item.color), ...[...SHOPS[kind], ...(MORE_COLOURS[kind] || [])].map(colourCalled)]) {
    if (!colours.some((other) => isAlike(other, color))) colours.push(color);
  }
  // Shorts don't stand in for anything longer, nor the other way round.
  const closest = (list, color) => {
    const alike = list.filter((item) => slotOf(item) === slot && (item.kind === kind || ![item.kind, kind].includes("shorts"))).filter(isLike(color));
    return alike.find((item) => item.kind === kind) || alike[0] || null;
  };
  const rated = [];
  for (const color of colours) {
    const piece = { id: "idea", kind, color, styles: style ? [style] : [], seasons: null };
    const result = { count: 0, total: 0, seen: new Set(), best: null, partners: new Map() };
    for (const { id: season } of SEASONS) {
      if (!seasonsOf(piece).includes(season)) continue;
      outfitsWith(all, piece, { season, style }, result);
      yield;
    }
    rated.push({
      kind, color, name: colourName(color), count: result.count, total: result.total, best: result.best?.pieces || null,
      partners: all.filter(({ id }) => result.partners.has(id)).sort((a, b) => result.partners.get(b.id) - result.partners.get(a.id)),
      like: closest(items, color), want: closest(wants, color),
    });
  }
  return rated.sort(mostFirst);
}
