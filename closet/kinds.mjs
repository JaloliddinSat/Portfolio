// What a piece can be. `slot` is the part of an outfit it fills: `top` is worn
// first, `mid` goes over it and `outer` over both. Pieces without a slot (hats,
// belts, bags) stay out of outfits. Drawings are single paths on a
// 64×64 grid.
const SLEEVES = "M24 9c2 6 14 6 16 0l6 2c4 1.5 6 5 7 9l6 27-8 3-5-19v24H18V31l-5 19-8-3 6-27c1-4 3-7.5 7-9z";
const TEE = "M24 10c2 6 14 6 16 0l7 2 12 11-7 10-6-4v26H18V29l-6 4-7-10 12-11z";
const LEGS = "M18 7h28l4 50H36l-4-32-4 32H14z";

export const KINDS = [
  ["tshirt", "T-shirt", "top", TEE],
  ["longsleeve", "Long sleeve", "top", SLEEVES],
  ["shirt", "Shirt", "top", `${SLEEVES}M24 9l8 9 8-9M32 18v37`],
  ["polo", "Polo", "top", `${TEE}M24 10l8 9 8-9M32 19v11`],
  ["sweater", "Sweater", "mid", `${SLEEVES}M18 47h28M6.5 40l8 3M57.5 40l-8 3`],
  ["hoodie", "Hoodie", "mid", "M20 12c-5 1-8 4-9 9L5 47l8 3 5-18v23h28V32l5 18 8-3-6-26c-1-5-4-8-9-9M20 12c0-9 24-9 24 0-1 13-23 13-24 0zM25 38h14l3 10H22z"],
  ["blazer", "Blazer", "mid", "M24 9l8 22 8-22 6 2c4 1.5 6 5 7 9l6 27-8 3-5-19v24H18V31l-5 19-8-3 6-27c1-4 3-7.5 7-9zM32 31v24M24 9l-4 9 6 1-2 4 8 8M40 9l4 9-6 1 2 4-8 8M37 43h5"],
  ["jacket", "Jacket", "outer", `${SLEEVES}M32 14v41M24 35l3 8M40 35l-3 8`],
  ["coat", "Coat", "outer", "M24 6l-6 2c-4 1.5-6 4-7 8L6 42l7 2 5-15-2 30h32l-2-30 5 15 7-2-5-26c-1-4-3-6.5-7-8l-6-2-8 17zM32 23v36"],
  ["jeans", "Jeans", "bottom", `${LEGS}M17.5 14h29M19 14c0 6 3 8 8 8M45 14c0 6-3 8-8 8`],
  ["pants", "Pants", "bottom", `${LEGS}M17.5 13h29`],
  ["sweatpants", "Sweatpants", "bottom", "M17 7h30c4 15 5 29 1 45v5H36l-4-30-4 30H16v-5C12 36 13 22 17 7zM16 14h32M16 50h13M35 50h13"],
  ["shorts", "Shorts", "bottom", "M16 14h32l6 34H35l-3-14-3 14H10zM15 21h34"],
  ["sneakers", "Sneakers", "shoes", "M7 19c5 4 11 4 15-1l5 2 10 12 14 4c5 1 8 4 8 9v6H6c-2-11-1-24 1-32zM6 44h53M27 29l5-4M32 34l5-4"],
  ["boots", "Boots", "shoes", "M17 7h20v26l13 5c5 2 7 5 7 11v7H17zM17 48h40M29 18h8M29 26h8"],
  ["dressshoes", "Dress shoes", "shoes", "M6 23c7 5 14 5 20 0l10 9 15 4c5 1 8 4 8 9v6H27l-3-2h-4v2H5c0-9 0-19 1-28zM5 45h54"],
  ["sandals", "Sandals", "shoes", "M5 43c12 0 18-4 28-3 9 1 13 4 26 3 1 7-2 9-7 9H11c-4 0-7-3-6-9zM26 40c1-10 8-17 15-17 8 0 12 8 13 19"],
  ["hat", "Hat", null, "M9 40c-1-16 9-26 22-26s21 9 21 24M9 40c14-5 29-5 43-2 5 1 8 4 8 8-16-5-34-6-51-1z"],
  ["belt", "Belt", null, "M31 25h29v14H31M12 25H4v14h8M12 20h19v24H12zM18 32h13M42 32h.1M51 32h.1"],
  ["bag", "Bag", null, "M13 28c0-20 38-20 38 0v25c0 3-2 5-5 5H18c-3 0-5-2-5-5zM24 13c0-9 16-9 16 0M21 38h22v13H21z"],
  ["other", "Other", null, "M26 17c0-9 13-8 12 0-1 5-6 5-6 11l26 17c4 3 2 8-3 8H9c-5 0-7-5-3-8l26-17"],
].map(([id, label, slot, path]) => ({ id, label, slot, path }));

const byId = new Map(KINDS.map((kind) => [kind.id, kind]));
export const kindOf = (id) => byId.get(id) || null;
export const kindIcon = (id) =>
  `<svg class="kind-icon" viewBox="0 0 64 64" aria-hidden="true"><path d="${(byId.get(id) || byId.get("other")).path}"/></svg>`;

const GROUPS = [["Tops", ["top", "mid"]], ["Jackets", ["outer"]], ["Bottoms", ["bottom"]], ["Shoes", ["shoes"]], ["Extras", [null]]];
// A blazer is worn where a sweater is, under a coat, but people look for it with the jackets.
const sectionSlot = ({ id, slot }) => (id === "blazer" ? "outer" : slot);
const order = new Map(KINDS.map(({ id }, index) => [id, index]));

/** Sorts pieces into general sections, with the same types side by side. Empty sections are left out. */
export const grouped = (entries) => [
  ...GROUPS.map(([label, slots]) => ({
    label,
    entries: entries.filter(({ kind }) => kindOf(kind) && slots.includes(sectionSlot(kindOf(kind)))).sort((a, b) => order.get(a.kind) - order.get(b.kind)),
  })),
  { label: "No type yet", entries: entries.filter(({ kind }) => !kindOf(kind)) },
].filter((group) => group.entries.length);
