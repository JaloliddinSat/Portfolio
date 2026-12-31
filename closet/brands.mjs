// Brands a piece can be from. The number is the logo's width divided by its
// height; its file is /assets/brands/<key>.svg. Brands without a number have no
// logo that reads well this small, so their name shows instead.
const LIST = [
  ["H&M", 1.52], ["Uniqlo", 1], ["Zara", 2.4], ["Nike", 2.86], ["Adidas", 1.59], ["Levi’s", 2.41], ["Gap", 1.33],
  ["Old Navy", 3.08], ["Lululemon", 1], ["New Balance", 2.08], ["Jordan", 1.07], ["Puma", 1.3], ["Converse", 1.17],
  ["Vans", 2.57], ["Under Armour", 1.69], ["The North Face", 2.13], ["Champion", 5.47], ["Ralph Lauren", 13.86],
  ["Tommy Hilfiger"], ["Calvin Klein", 6.4], ["Lacoste", 6.64], ["Hugo Boss", 3.57], ["Carhartt", 6.42], ["Dickies"],
  ["Patagonia", 5.35], ["Columbia", 5.51], ["Arc’teryx"], ["Abercrombie & Fitch", 10.5], ["Hollister"], ["American Eagle"],
  ["Banana Republic", 10.48], ["Aritzia", 5.05], ["Roots"], ["Muji", 2.44], ["Mango", 6.01], ["Pull&Bear", 6.42],
  ["Bershka", 4.55], ["Shein", 4.8], ["Asics", 3], ["Reebok", 3.57], ["Fila", 3.02], ["Crocs", 5.09], ["Birkenstock", 5.63],
  ["Dr. Martens"], ["Timberland"], ["Stüssy"], ["Supreme", 2.9], ["Dior", 3.57],
];

/** "The North Face", "north face" and "North-Face" all become "northface". */
export const brandKey = (text) => String(text || "").normalize("NFD").toLowerCase().replace(/^\s*the\s+/, "").replace(/[^\p{L}\p{N}]/gu, "");

export const BRANDS = LIST.map(([label, ratio = null]) => ({ key: brandKey(label), label, ratio }));

export const findBrand = (text) => BRANDS.find(({ key }) => key === brandKey(text)) || null;

/** The brands to offer: ones already in use first (most used first), narrowed by what's typed. */
export const brandsFor = (used = [], typed = "") => {
  const counts = new Map();
  for (const name of used) {
    const brand = findBrand(name) || { key: brandKey(name), label: name, ratio: null };
    counts.set(brand.key, { brand, count: (counts.get(brand.key)?.count || 0) + 1 });
  }
  const mine = [...counts.values()].sort((a, b) => b.count - a.count).map(({ brand }) => brand);
  const query = brandKey(typed);
  return [...mine, ...BRANDS.filter(({ key }) => !counts.has(key))].filter(({ key }) => key.includes(query));
};

/** Sizes logos to take up about the same area, so wide ones don't look bigger. */
export const logoSize = (ratio, scale = 1) => {
  const height = Math.min(17, Math.max(8.5, Math.sqrt(400 / ratio)), 88 / ratio) * scale;
  return { width: Math.round(height * ratio * 10) / 10, height: Math.round(height * 10) / 10 };
};
