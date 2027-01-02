// The closet is personal, so it is stored only in R2 behind the admin session
// and never checked in: one JSON list, plus one object per pasted picture.
export const CLOSET_KEY = "closet/closet.json";
export const CLOSET_IMAGE_PREFIX = "closet/images/";
export const MAX_CLOSET_BYTES = 512 * 1024;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const MAX_ENTRIES = 500;
const MOST_EACH = 10; // brands or links of one piece
const UNUSED_IMAGE_MS = 24 * 60 * 60 * 1000;
const IMAGE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const fail = (message) => {
  throw new Error(message);
};

export const isImageId = (value) => typeof value === "string" && IMAGE_ID.test(value);

/** The picture's real type from its first bytes, or null if it isn't one we store. */
export const imageType = (buffer) => {
  const bytes = new Uint8Array(buffer.slice(0, 12));
  const text = String.fromCharCode(...bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (text.startsWith("RIFF") && text.slice(8) === "WEBP") return "image/webp";
  return null;
};

// Only web addresses, since the page makes a link of it.
const isLink = (value) => {
  if (typeof value !== "string" || value.length > 2000 || !/^https?:\/\//i.test(value)) return false;
  try { return Boolean(new URL(value)); } catch { return false; }
};
const isIdList = (list) => Array.isArray(list) && list.length <= 10 && list.every((id) => typeof id === "string" && /^[a-z]{1,20}$/.test(id));

const cleanList = (list, label, ids) => {
  if (!Array.isArray(list) || list.length > MAX_ENTRIES) fail(`${label} must be a list of at most ${MAX_ENTRIES}.`);
  return list.map((entry, index) => {
    const where = `${label} ${index + 1}`;
    if (!entry || typeof entry !== "object") fail(`${where} is not valid.`);
    if (typeof entry.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(entry.id)) fail(`${where} has an invalid id.`);
    if (ids.has(entry.id)) fail(`${where} repeats an id.`);
    ids.add(entry.id);
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!name || name.length > 80) fail(`${where} needs a name of at most 80 characters.`);
    const image = entry.image ?? null;
    if (image !== null && !isImageId(image)) fail(`The picture for ${name} is not valid.`);
    // Kinds are short ids; the page treats one it doesn't know as not set.
    const kind = entry.kind ?? null;
    if (kind !== null && (typeof kind !== "string" || !/^[a-z]{1,20}$/.test(kind))) fail(`The type of ${name} is not valid.`);
    const color = entry.color ?? null;
    if (color !== null && (typeof color !== "string" || !/^#[0-9a-f]{6}$/.test(color))) fail(`The colour of ${name} is not valid.`);
    // There used to be one brand and one link, as `brand` and `link`.
    const brands = entry.brands ?? [entry.brand].filter((brand) => brand != null);
    if (!Array.isArray(brands) || brands.length > MOST_EACH) fail(`${name} can have at most ${MOST_EACH} brands.`);
    if (brands.some((brand) => typeof brand !== "string" || !brand.trim() || brand.length > 40)) fail(`The brands of ${name} need to be at most 40 characters.`);
    // How dressy it is, as short ids. A piece can suit several styles.
    const styles = entry.styles ?? [];
    if (!isIdList(styles)) fail(`The style of ${name} is not valid.`);
    // When it's worn, as short ids. Null means nobody has picked, so the page goes by its type.
    const seasons = entry.seasons ?? null;
    if (seasons !== null && !isIdList(seasons)) fail(`The seasons of ${name} are not valid.`);
    // Where it's sold.
    const links = entry.links ?? [entry.link].filter((link) => link != null);
    if (!Array.isArray(links) || links.length > MOST_EACH) fail(`${name} can have at most ${MOST_EACH} links.`);
    if (!links.every(isLink)) fail(`A link of ${name} is not valid.`);
    return { id: entry.id, name, image, kind, color, brands: [...new Set(brands.map((brand) => brand.trim()))], styles: [...new Set(styles)], seasons: seasons && [...new Set(seasons)], links: [...new Set(links)] };
  });
};

// What to look for when shopping, by type.
const cleanNotes = (notes) => {
  if (!notes || typeof notes !== "object" || Array.isArray(notes) || Object.keys(notes).length > 50) fail("The notes are not valid.");
  return Object.fromEntries(Object.entries(notes).flatMap(([kind, note]) => {
    if (!/^[a-z]{1,20}$/.test(kind) || typeof note !== "string") fail("The notes are not valid.");
    if (note.length > 2000) fail("A note can be at most 2,000 characters.");
    return note.trim() ? [[kind, note.trim()]] : [];
  }));
};

/** Returns a clean copy of a closet, or throws with a readable message. */
export const validateCloset = (closet) => {
  if (!closet || typeof closet !== "object" || Array.isArray(closet)) fail("The closet must be an object.");
  const ids = new Set();
  return { version: 1, items: cleanList(closet.items, "Clothes", ids), wants: cleanList(closet.wants, "Missing", ids), notes: cleanNotes(closet.notes ?? {}) };
};

/** Deletes pictures nothing uses. They get a day's grace so Undo still works. */
export const removeUnusedImages = async (bucket, closet, now = Date.now()) => {
  const used = new Set([...closet.items, ...closet.wants].map(({ image }) => image && CLOSET_IMAGE_PREFIX + image));
  const { objects } = await bucket.list({ prefix: CLOSET_IMAGE_PREFIX });
  const unused = objects.filter(({ key, uploaded }) => !used.has(key) && now - uploaded.getTime() > UNUSED_IMAGE_MS);
  if (unused.length) await bucket.delete(unused.map(({ key }) => key));
};
