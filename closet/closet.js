import { brandsFor, findBrand, logoSize } from "./brands.mjs?v=7";
import { averageColour, colourName } from "./colour.mjs?v=7";
import { KINDS, grouped, kindIcon, kindOf } from "./kinds.mjs?v=7";
import { SEASONS, SLOTS, STYLES, explain, gaps, hasStyle, makeOutfit, scoreOutfit, seasonNow, seasonOf, seasonsOf, styleOf, verdict, wearable } from "./outfits.mjs?v=7";

const $ = (selector) => document.querySelector(selector);
const app = $("#app");
const authShell = $("#auth-shell");
const loadingView = $("#loading-view");
const loginView = $("#login-view");
const saveStatus = $("#save-status");
const dialog = $("#item-dialog");
const nameInput = $("#item-name");
const brandInput = $("#item-brand");
const itemMessage = $("#item-message");

const MAX_PICTURE_SIDE = 900;
const onPhone = matchMedia("(hover: none)").matches;
const pasteKeys = /Mac/.test(navigator.platform) ? "⌘V" : "Ctrl+V";

let closet = null; // { items, wants }, each entry { id, name, image, kind, color, brand, styles, seasons }
let tab = "items";
let style = null; // the style every tab is narrowed to, or null for any
let dirty = false;
let saving = null;

const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child != null));
  return node;
};
const imageUrl = (image) => `/api/admin/closet/images/${image}`;

/* ---------- saving ---------- */

const request = async (path, options = {}) => {
  const response = await fetch(`/api/admin/${path}`, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || "Something went wrong. Please try again.");
    error.status = response.status;
    throw error;
  }
  return body;
};
const post = (path, body) =>
  request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const EXPIRED = "Your session expired. Sign in again; your changes are kept on this page.";

const setSaveStatus = (text, state = "") => {
  saveStatus.textContent = text;
  saveStatus.dataset.state = state;
};

// One save at a time; edits made meanwhile go out in the next one.
const save = () => {
  if (saving || !dirty) return saving;
  dirty = false;
  setSaveStatus("Saving…");
  let failed = false;
  saving = post("closet", closet)
    .then(() => setSaveStatus("Saved"))
    .catch((error) => {
      failed = true;
      dirty = true;
      setSaveStatus("Not saved", "error");
      if (error.status === 401) showLogin(EXPIRED);
      else showToast(error.message, "Try again", save);
    })
    .then(() => {
      saving = null;
      if (dirty && !failed) return save();
    });
  return saving;
};

const changed = () => {
  dirty = true;
  render();
  save();
};

/* ---------- toast ---------- */

let toastTimer = null;
const showToast = (text, action = "", run = null) => {
  const button = $("#toast-action");
  $("#toast-text").textContent = text;
  button.hidden = !run;
  button.textContent = action;
  button.onclick = () => { $("#toast").hidden = true; run(); };
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("#toast").hidden = true; }, 6000);
};

/* ---------- the list ---------- */

const listOf = (entry) => ["items", "wants"].find((key) => closet[key].some(({ id }) => id === entry.id));

const remove = (entry) => {
  const key = listOf(entry);
  if (!key) return;
  const index = closet[key].findIndex(({ id }) => id === entry.id);
  closet[key].splice(index, 1);
  changed();
  showToast(`Removed ${entry.name}`, "Undo", () => { closet[key].splice(index, 0, entry); changed(); });
};

const gotIt = (entry) => {
  const index = closet.wants.findIndex(({ id }) => id === entry.id);
  closet.wants.splice(index, 1);
  closet.items.unshift(entry);
  changed();
  showToast(`${entry.name} is in your clothes now`, "Undo", () => {
    closet.items = closet.items.filter(({ id }) => id !== entry.id);
    closet.wants.splice(index, 0, entry);
    changed();
  });
};

// Shops use slightly different greys behind their clothes. When a picture's corners
// are all the same pale grey, this lifts it to white so it blends into the page.
const corners = h("canvas", { width: 24, height: 24 }).getContext("2d", { willReadFrequently: true });
const evenOut = ({ target }) => {
  corners.drawImage(target, 0, 0, 24, 24);
  const lows = [[0, 0], [23, 0], [0, 23], [23, 23]].map(([x, y]) => Math.min(...corners.getImageData(x, y, 1, 1).data.slice(0, 3)));
  const darkest = Math.min(...lows);
  const isPlain = darkest >= 205 && Math.max(...lows) - darkest <= 14;
  target.style.filter = isPlain && darkest < 254 ? `brightness(${(255 / darkest).toFixed(3)})` : "";
};

const photo = (entry) => (entry.image
  ? h("span", { className: "photo" }, h("img", { onload: evenOut, alt: "", loading: "lazy", src: imageUrl(entry.image) }))
  : h("span", { className: "photo is-blank", textContent: "No picture" }));

const swatch = (color) => {
  const square = h("span", { className: "swatch" });
  square.style.background = color;
  return square;
};

/** A brand's logo in the text colour, or its name when there's no logo for it. */
const brandMark = (brand, scale = 1) => {
  const known = findBrand(brand);
  if (!known?.ratio) return h("span", { className: "brand-text", textContent: known?.label || brand });
  const { width, height } = logoSize(known.ratio, scale);
  const mark = h("span", { className: "brand-logo", role: "img", ariaLabel: known.label, title: known.label });
  mark.style.width = `${width}px`;
  mark.style.height = `${height}px`;
  mark.style.setProperty("--logo", `url("/assets/brands/${known.key}.svg")`);
  return mark;
};

// The name gets a full line, with colour, type and brand together under it.
const cardText = ({ name, brand, kind, color }) => h("span", { className: "card-text" },
  h("span", { className: "card-name", textContent: name }),
  h("span", { className: "card-marks" },
    color ? swatch(color) : null,
    kindOf(kind) ? h("span", { className: "card-kind", title: kindOf(kind).label, innerHTML: kindIcon(kind) }) : null,
    brand ? brandMark(brand) : null));
// Tells apart pieces that share a name where there's no picture beside them.
const fullName = ({ name, brand }) => (brand ? `${name} (${brand})` : name);

const card = (entry) => h("li", {},
  h("button", { type: "button", className: "card", onclick: () => openEntry(entry) }, photo(entry), cardText(entry)),
  tab === "wants" ? h("button", { type: "button", className: "quiet", textContent: "Got it", ariaLabel: `Got it: ${fullName(entry)}`, onclick: () => gotIt(entry) }) : null);

const section = ({ label, entries }) => h("section", { className: "group" },
  h("h2", { textContent: label }), h("ul", { className: "grid" }, ...entries.map(card)));

/** What has no style yet on this tab, in the order it's listed. Outfits only needs the pieces it could wear. */
const untagged = () => grouped(closet[tab === "wants" ? "wants" : "items"]).flatMap(({ entries }) => entries)
  .filter(({ styles, kind, color }) => !styles?.length && (tab !== "outfits" || (kindOf(kind)?.slot && color)));

// Picking styles goes from one piece to the next until all have one or were skipped.
const skipped = new Set();
const toTag = () => untagged().filter(({ id }) => !skipped.has(id));
const tagNext = () => {
  const [entry] = toTag();
  if (entry) openEntry(entry, { tagging: true });
  else if (!untagged().length) showToast("Everything has a style now");
};
/** With a style picked, a way to sort the pieces that can't show up because they have none yet. */
const untaggedNote = () => {
  const { length } = untagged();
  return style && length ? h("p", { className: "note" }, `${length === 1 ? "1 piece has" : `${length} pieces have`} no style yet. `,
    h("button", { type: "button", id: "pick-styles", textContent: "Pick styles", onclick: () => { skipped.clear(); tagNext(); } })) : null;
};

const drawStyles = () => {
  $("#styles").hidden = !closet[tab === "wants" ? "wants" : "items"].length;
  for (const button of $("#styles").children) button.setAttribute("aria-pressed", String(button.dataset.style === (style || "")));
};
$("#styles").append(...[{ id: "", label: "Any" }, ...STYLES].map(({ id, label }) => {
  const button = h("button", { type: "button", textContent: label, onclick: () => {
    style = id || null;
    seen.clear();
    worn = null;
    render();
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
  } });
  button.dataset.style = id;
  return button;
}));

const render = () => {
  const onOutfits = tab === "outfits";
  drawStyles();
  for (const button of document.querySelectorAll("#tabs button")) button.setAttribute("aria-pressed", String(button.dataset.tab === tab));
  $("#groups").hidden = onOutfits;
  $("#outfits").hidden = !onOutfits;
  if (onOutfits) { $("#empty").hidden = true; renderOutfit(); return; }
  const shown = closet[tab].filter((entry) => hasStyle(entry, style));
  const note = untaggedNote();
  $("#groups").replaceChildren(...grouped(shown).map(section), ...(note ? [note] : []));
  $("#empty").hidden = shown.length > 0;
  if (closet[tab].length) $("#empty").textContent = `Nothing in ${styleOf(style).label} yet.`;
  else $("#empty").textContent = tab === "items"
    ? "Nothing here yet. Copy a picture of something you own, then add it."
    : "Nothing missing. Add things you still want to buy.";
};

/* ---------- outfits ---------- */

const kept = {}; // slot → id of the piece to build around
const seen = new Set();
let worn = null; // slot → id of what is showing
let season = seasonNow();

const newOutfit = (hold = kept) => {
  const made = makeOutfit(closet.items, { season, style, kept: hold, seen });
  worn = made && Object.fromEntries(SLOTS.map((slot) => [slot, made.pieces[slot]?.id || null]));
  // Let go of anything the season or style has no place for.
  for (const slot of SLOTS) if (worn?.[slot] !== kept[slot]) delete kept[slot];
};

// What is showing, looked up again in case a piece was edited or removed.
const currentPieces = () => {
  if (!worn) return null;
  const choices = wearable(closet.items, season, style);
  const pieces = Object.fromEntries(SLOTS.map((slot) => [slot, choices[slot].find(({ id }) => id === worn[slot]) || null]));
  return SLOTS.every((slot) => Boolean(pieces[slot]) === Boolean(worn[slot])) ? pieces : null;
};

const seasonName = () => seasonOf(season).label.toLowerCase();
const setSeasons = (id, seasons) => { closet.items = closet.items.map((item) => (item.id === id ? { ...item, seasons } : item)); };

/** Takes a piece out of this season from now on, and swaps it while the rest of the outfit stays. */
const notForSeason = (slot, item) => {
  const before = { worn, kept: { ...kept } };
  setSeasons(item.id, seasonsOf(item).filter((id) => id !== season));
  newOutfit({ ...worn, [slot]: null });
  changed();
  ($(`#piece-${slot}`) || $("#new-outfit") || $(`#season-${season}`)).focus({ preventScroll: true });
  showToast(`${item.name} is out of ${seasonName()} outfits`, "Undo", () => {
    setSeasons(item.id, item.seasons ?? null);
    worn = before.worn;
    Object.assign(kept, before.kept);
    changed();
  });
};

const pieceCard = (slot, item) => {
  const isKept = kept[slot] === item.id;
  return h("div", { className: "piece" },
    h("button", {
      type: "button", className: "card", id: `piece-${slot}`, ariaPressed: String(isKept), ariaLabel: `Keep ${fullName(item)}`,
      onclick: () => { if (isKept) delete kept[slot]; else kept[slot] = item.id; seen.clear(); render(); $(`#piece-${slot}`).focus({ preventScroll: true }); },
    }, photo(item), cardText(item)),
    h("div", { className: "piece-actions" },
      h("label", { className: "keep", htmlFor: `piece-${slot}`, textContent: isKept ? "Kept" : "Keep" }),
      h("button", { type: "button", textContent: `Not for ${seasonName()}`, ariaLabel: `Not for ${seasonName()}: ${fullName(item)}`, onclick: () => notForSeason(slot, item) })));
};

const renderOutfit = () => {
  const view = $("#outfits");
  const { must, nice } = gaps(closet.items, season, style);
  const list = (words) => new Intl.ListFormat("en").format(words);
  const where = style ? ` in ${styleOf(style).label}` : "";
  const seasons = h("div", { className: "words", role: "group", ariaLabel: "Season" }, ...SEASONS.map(({ id, label }) => h("button", {
    type: "button", id: `season-${id}`, textContent: label, ariaPressed: String(id === season),
    onclick: () => { season = id; seen.clear(); newOutfit(); render(); $(`#season-${id}`).focus(); },
  })));

  // Things that can't be used yet, each a button that opens it.
  const unready = closet.items.filter((item) => !kindOf(item.kind) || (kindOf(item.kind).slot && (!item.color || !seasonsOf(item).length)));
  const notes = [
    unready.length ? h("p", { className: "note" }, "To use these, add a type, colour or season: ",
      ...unready.map((item) => h("button", { type: "button", textContent: fullName(item), onclick: () => openEntry(item) }))) : null,
    untaggedNote(),
  ].filter(Boolean);

  if (must.length) {
    view.replaceChildren(h("div", { className: "outfit-bar" }, seasons),
      h("p", { className: "empty", textContent: `For a ${seasonName()} outfit you still need ${list(must)}${where}.` }), ...notes);
    return;
  }

  if (!currentPieces()) newOutfit();
  const pieces = currentPieces();
  const shown = SLOTS.filter((slot) => pieces[slot]);
  const score = scoreOutfit(pieces, style);
  const again = h("button", { type: "button", className: "solid", id: "new-outfit", textContent: "New outfit", onclick: () => { newOutfit(); render(); $("#new-outfit").focus(); } });
  const outfit = h("div", { className: "outfit" }, ...shown.map((slot) => pieceCard(slot, pieces[slot])));
  outfit.dataset.pieces = shown.length;

  view.replaceChildren(
    h("div", { className: "outfit-bar" }, seasons, again),
    outfit,
    h("div", { className: "match" },
      h("h2", {}, verdict(score), h("span", { textContent: `${score} out of 100` })),
      h("p", { textContent: explain(pieces, style) })),
    ...(nice.length ? [h("p", { className: "note", textContent: `For a full ${seasonName()} outfit you still need ${list(nice)}${where}.` })] : []),
    ...notes);
};

/* ---------- pictures ---------- */

// Shrinks a picture before upload. Clear backgrounds become white.
const shrink = async (blob) => {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, MAX_PICTURE_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = h("canvas", {
      width: Math.max(1, Math.round(image.naturalWidth * scale)),
      height: Math.max(1, Math.round(image.naturalHeight * scale)),
    });
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encode = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.86));
    const webp = await encode("image/webp");
    return webp?.type === "image/webp" ? webp : await encode("image/jpeg"); // Safari can't write WebP
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** The average colour of the middle of a picture, or null if it can't be read. */
const pictureColour = async (source) => {
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = 120 / Math.max(image.naturalWidth, image.naturalHeight);
    const width = Math.max(8, Math.round(image.naturalWidth * scale));
    const height = Math.max(8, Math.round(image.naturalHeight * scale));
    const context = h("canvas", { width, height }).getContext("2d", { willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    return averageColour(context.getImageData(0, 0, width, height).data, width, height);
  } catch {
    return null;
  }
};

// Things added before colours existed get theirs the first time they load.
const fillColours = async () => {
  const found = new Map();
  for (const { id, image, color } of [...closet.items, ...closet.wants]) {
    if (image && !color) found.set(id, await pictureColour(imageUrl(image)));
  }
  if (!closet || ![...found.values()].some(Boolean)) return;
  for (const key of ["items", "wants"]) closet[key] = closet[key].map((entry) => (entry.color ? entry : { ...entry, color: found.get(entry.id) || null }));
  changed();
};

const LINK_HELP = "That copied a link, not the picture. Go back and choose Copy image.";
const NO_PICTURE = "There’s no picture copied yet. Copy one, then paste it here.";

/* ---------- add and edit ---------- */

let editing = null; // { entry (null when adding), key, image, picture, preview, kind, color, styles, seasons, tagging }

const showMessage = (text, state = "error") => {
  itemMessage.textContent = text;
  itemMessage.dataset.state = state;
};

const drawPicture = () => {
  const source = editing.preview || (editing.image ? imageUrl(editing.image) : "");
  $("#paste-image").hidden = !source;
  if (source) $("#paste-image").src = source;
  else $("#paste-image").removeAttribute("src");
  $("#paste-hint").hidden = Boolean(source);
  $("#paste-button").classList.toggle("has-image", Boolean(source));
  $("#paste-button").setAttribute("aria-label", source ? "Paste a different picture" : "Paste a picture");
};

const drawChoices = () => {
  for (const button of document.querySelectorAll("#item-kinds button")) button.setAttribute("aria-pressed", String(button.dataset.kind === editing.kind));
  for (const button of document.querySelectorAll("#item-styles button")) button.setAttribute("aria-pressed", String(editing.styles.includes(button.dataset.style)));
  const isExtra = kindOf(editing.kind)?.slot === null;
  const seasons = isExtra ? [] : seasonsOf(editing);
  for (const button of document.querySelectorAll("#item-seasons button")) {
    button.disabled = isExtra;
    button.setAttribute("aria-pressed", String(seasons.includes(button.dataset.season)));
  }
  $("#seasons-hint").textContent = isExtra ? "Not used for this type"
    : seasons.length ? "When you’d wear it, even under a layer"
    : editing.kind ? "Pick one to use it in outfits" : "Filled in when you pick a type";
  const named = editing.color ? colourName(editing.color) : "from the picture";
  $("#item-colour").value = editing.color || "#888888";
  $("#colour-swatch").style.background = editing.color || "none";
  $("#colour-name").parentElement.classList.toggle("is-unset", !editing.color);
  $("#colour-name").textContent = named[0].toUpperCase() + named.slice(1);
};

$("#item-kinds").append(...KINDS.map((kind) => {
  const button = h("button", { type: "button", onclick: () => { editing.kind = kind.id; showMessage(""); drawChoices(); } },
    h("span", { innerHTML: kindIcon(kind.id) }), h("span", { textContent: kind.label }));
  button.dataset.kind = kind.id;
  return button;
}));
$("#item-styles").append(...STYLES.map(({ id, label }) => {
  const button = h("button", { type: "button", textContent: label, onclick: () => {
    editing.styles = editing.styles.includes(id) ? editing.styles.filter((one) => one !== id) : [...editing.styles, id];
    showMessage("");
    drawChoices();
  } });
  button.dataset.style = id;
  return button;
}));
// Its type fills these in until one is picked by hand.
$("#item-seasons").append(...SEASONS.map(({ id, label }) => {
  const button = h("button", { type: "button", textContent: label, onclick: () => {
    const now = seasonsOf(editing);
    editing.seasons = now.includes(id) ? now.filter((one) => one !== id) : [...now, id];
    drawChoices();
  } });
  button.dataset.season = id;
  return button;
}));
$("#item-colour").addEventListener("input", (event) => { editing.color = event.target.value; drawChoices(); });

// The row of logos: brands already in the closet first, narrowed by what's typed.
const drawBrands = (typed = "") => {
  const owned = [...closet.items, ...closet.wants].map(({ brand }) => brand).filter(Boolean);
  const brands = brandsFor(owned, typed);
  $("#item-brands").replaceChildren(...brands.map(({ label }) => {
    const button = h("button", { type: "button", ariaLabel: label, title: label, onclick: () => {
      brandInput.value = button.getAttribute("aria-pressed") === "true" ? "" : label;
      markBrand();
    } }, brandMark(label, 1.3));
    return button;
  }));
  $("#item-brands").hidden = !brands.length;
  $("#item-brands").scrollLeft = 0;
  $("#brand-hint").hidden = brands.length > 0;
  markBrand();
};
const markBrand = () => {
  const label = findBrand(brandInput.value)?.label || brandInput.value.trim();
  for (const button of $("#item-brands").children) button.setAttribute("aria-pressed", String(button.title === label));
};
brandInput.addEventListener("input", () => drawBrands(brandInput.value));

const openEntry = (entry = null, { tagging = false } = {}) => {
  if (editing?.preview) URL.revokeObjectURL(editing.preview);
  if (!entry && tab === "outfits") { tab = "items"; render(); }
  editing = { entry, key: tab === "wants" ? "wants" : "items", image: entry?.image || null, picture: null, preview: "", kind: entry?.kind || null, color: entry?.color || null, styles: entry ? [...(entry.styles || [])] : style ? [style] : [], seasons: entry?.seasons ?? null, tagging };
  const left = tagging ? toTag().length : 0;
  $("#item-heading").textContent = tagging ? `Pick a style${left > 1 ? ` (${left} left)` : ""}` : entry ? "Edit" : tab === "items" ? "Add to clothes" : "Add to missing";
  $("#paste-help").textContent = onPhone
    ? "Hold down on a picture online, tap Copy, then tap here."
    : `Right-click a picture online, choose Copy image, then press ${pasteKeys}.`;
  $("#item-remove").hidden = !entry || tagging;
  $("#item-skip").hidden = !tagging;
  nameInput.value = entry?.name || "";
  brandInput.value = entry?.brand || "";
  showMessage("");
  drawPicture();
  drawChoices();
  dialog.showModal();
  drawBrands();
  $("#item-form").scrollTop = 0;
  if (tagging) $("#item-seasons").scrollIntoView({ block: "nearest" });
};

const usePicture = async (blob) => {
  if (!dialog.open) openEntry();
  const current = editing;
  try {
    const picture = await shrink(blob);
    const preview = URL.createObjectURL(picture);
    const color = await pictureColour(preview);
    if (editing !== current) { URL.revokeObjectURL(preview); return; }
    if (current.preview) URL.revokeObjectURL(current.preview);
    Object.assign(current, { picture, preview, color: color || current.color });
    showMessage("");
    drawPicture();
    drawChoices();
    nameInput.focus();
  } catch {
    showMessage("That picture could not be read. Try another one.");
  }
};

// ⌘V works anywhere on the page, whether or not the Add window is open.
document.addEventListener("paste", (event) => {
  if (!closet || app.hidden) return;
  const picture = [...event.clipboardData.files].find((file) => file.type.startsWith("image/"));
  const text = event.clipboardData.getData("text/plain").trim();
  if (picture) {
    event.preventDefault();
    usePicture(picture);
  } else if (/^https?:\/\/\S+$/.test(text)) {
    event.preventDefault();
    if (!dialog.open) openEntry();
    showMessage(LINK_HELP);
  }
});

$("#paste-image").addEventListener("load", evenOut);
$("#paste-button").addEventListener("click", async () => {
  if (!navigator.clipboard?.read) { showMessage(onPhone ? "This browser can’t paste pictures. Choose a photo instead." : `Press ${pasteKeys} to paste.`); return; }
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((name) => name.startsWith("image/"));
      if (type) { await usePicture(await item.getType(type)); return; }
      if (item.types.includes("text/plain") && /^https?:\/\/\S+$/.test((await (await item.getType("text/plain")).text()).trim())) {
        showMessage(LINK_HELP);
        return;
      }
    }
    showMessage(NO_PICTURE);
  } catch {
    showMessage(onPhone ? "Paste was blocked. Tap here again and choose Paste." : `Your browser blocked that. Press ${pasteKeys} instead.`);
  }
});

$("#file-input").addEventListener("change", (event) => {
  const [file] = event.target.files;
  event.target.value = "";
  if (file) usePicture(file);
});

$("#item-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name) { showMessage("Give it a name."); return; }
  if (!editing.kind) { showMessage("Pick what it is."); return; }
  if (editing.tagging && !editing.styles.length) { showMessage("Pick a style, or skip it."); return; }
  const brand = findBrand(brandInput.value)?.label || brandInput.value.trim() || null;
  const current = editing;
  const button = $("#item-save");
  button.disabled = true;
  try {
    if (current.picture) {
      showMessage("Saving the picture…", "");
      current.image = (await request("closet/images", { method: "POST", body: current.picture })).image;
      current.picture = null;
    }
    const next = { id: current.entry?.id || crypto.randomUUID(), name, image: current.image, kind: current.kind, color: current.color, brand, styles: current.styles, seasons: current.seasons };
    const key = current.entry ? listOf(current.entry) : current.key;
    if (current.entry && key) closet[key] = closet[key].map((entry) => (entry.id === next.id ? next : entry));
    else closet[key || current.key].unshift(next);
    if (editing === current) dialog.close();
    changed();
    if (current.tagging) tagNext();
  } catch (error) {
    if (error.status === 401) { reopen = true; showLogin(EXPIRED); }
    else showMessage(error.message);
  } finally {
    button.disabled = false;
  }
});

$("#item-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
$("#item-remove").addEventListener("click", () => { dialog.close(); remove(editing.entry); });
$("#item-skip").addEventListener("click", () => { skipped.add(editing.entry.id); dialog.close(); tagNext(); });
$("#add-button").addEventListener("click", () => openEntry());
for (const button of document.querySelectorAll("#tabs button")) {
  button.addEventListener("click", () => { tab = button.dataset.tab; render(); });
}

/* ---------- signing in ---------- */

let reopen = false; // an unfinished Add window to bring back after signing in

const showView = (view) => {
  authShell.hidden = view === app;
  app.hidden = view !== app;
  loadingView.hidden = view !== loadingView;
  loginView.hidden = view !== loginView;
};

function showLogin(message = "") {
  if (dialog.open) dialog.close();
  showView(loginView);
  $("#login-status").textContent = message;
  $("#login-status").dataset.state = message ? "error" : "";
  $("#password").focus();
}

const adopt = (saved) => { closet = { items: saved?.items || [], wants: saved?.wants || [] }; };

const load = async () => {
  const { closet: saved } = await request("closet");
  if (!closet || !dirty) adopt(saved); // unsaved edits on this page win
  showView(app);
  render();
  save();
  fillColours();
  if (reopen) { reopen = false; showMessage(""); dialog.showModal(); }
};

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button[type='submit']");
  const status = $("#login-status");
  button.disabled = true;
  status.textContent = "Signing in…";
  status.dataset.state = "";
  try {
    await post("login", { email: $("#email").value, password: $("#password").value });
    $("#password").value = "";
    await load();
  } catch (error) {
    status.textContent = error.message;
    status.dataset.state = "error";
  } finally {
    button.disabled = false;
  }
});

$("#sign-out").addEventListener("click", async () => {
  await save();
  if (dirty) return; // not saved: stay here so nothing is lost
  await request("logout", { method: "POST" }).catch(() => {});
  closet = null;
  setSaveStatus("");
  showLogin();
});

// Coming back to the page loads what another device may have changed, so an old
// tab never overwrites it.
document.addEventListener("visibilitychange", () => {
  const busy = () => document.hidden || !closet || app.hidden || dirty || saving || dialog.open;
  if (busy()) return;
  const before = JSON.stringify(closet);
  request("closet").then(({ closet: saved }) => {
    if (busy() || JSON.stringify(closet) !== before) return;
    adopt(saved);
    if (JSON.stringify(closet) !== before) render();
  }).catch((error) => { if (error.status === 401) showLogin("Your session expired. Sign in again."); });
});

window.addEventListener("beforeunload", (event) => {
  if (dirty || saving) { event.preventDefault(); event.returnValue = ""; }
});

load().catch((error) => showLogin(error.status === 401 ? "" : error.message));
