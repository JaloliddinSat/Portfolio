import { RED, bestColours, bestSwap, optionsFor, placeOnWheel, typesToCompare, worthAdding } from "./advice.mjs?v=28";
import { brandKey, brandsFor, findBrand, logoSize } from "./brands.mjs?v=28";
import { COLOURS, clothesColour, colourName, hueHex, read, readPicture } from "./colour.mjs?v=28";
import { WHOLE, dragBox, gripAt, isWhole } from "./crop.mjs?v=28";
import { recolour, study, whiten } from "./recolour.mjs?v=28";
import { isPictureLink, pageOf, shopLink, shopOf } from "./link.mjs?v=28";
import { KINDS, grouped, kindIcon, kindOf } from "./kinds.mjs?v=28";
import { SEASONS, SLOTS, STYLES, explain, gaps, hasStyle, keyOf, makeOutfit, overshadows, rankOutfits, recipeOf, scoreOutfit, seasonNow, seasonOf, seasonsOf, styleOf, topsWith, verdict, wearable } from "./outfits.mjs?v=28";

const $ = (selector) => document.querySelector(selector);
const app = $("#app");
const authShell = $("#auth-shell");
const loadingView = $("#loading-view");
const loginView = $("#login-view");
const saveStatus = $("#save-status");
const dialog = $("#item-dialog");
const nameInput = $("#item-name");
const brandInput = $("#item-brand");
const linkBox = $("#links");
const itemMessage = $("#item-message");

const MAX_PICTURE_SIDE = 900;
const onPhone = matchMedia("(hover: none)").matches;
const pasteKeys = /Mac/.test(navigator.platform) ? "⌘V" : "Ctrl+V";

let closet = null; // { items, wants, notes }, notes by type, and each entry { id, name, image, kind, color, brands, styles, seasons, links }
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
const inWords = (words, type = "conjunction") => new Intl.ListFormat("en", { type }).format(words);
const capital = (words) => words[0].toUpperCase() + words.slice(1);

/* ---------- motion ---------- */

// Most of it is in closet.css. Here is what needs measuring first. The same timings.
const MOVE = { duration: 260, easing: "cubic-bezier(0.2, 0, 0, 1)" };
const ARRIVE = { duration: 260, easing: "cubic-bezier(0.05, 0.7, 0.1, 1)" };
const stillness = matchMedia("(prefers-reduced-motion: reduce)");

/** Runs an animation, without its movement for people who asked for less. */
const animate = (node, from, timing = ARRIVE) => node.animate(
  stillness.matches ? [{ opacity: from.opacity ?? 1 }, { opacity: 1 }] : [from, { opacity: 1, transform: "none" }], timing);

/** Puts nodes in a parent, leaving it alone if they're already there, so what is mid-change carries on. */
const fill = (parent, nodes) => {
  if (nodes.length !== parent.childNodes.length || nodes.some((node, index) => node !== parent.childNodes[index])) parent.replaceChildren(...nodes);
};
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

/** Slides the filled shape of a row of choices under the one that is picked. */
const slide = (group) => {
  const on = group.querySelector("[aria-pressed='true']");
  if (!on?.offsetWidth) return;
  group.style.setProperty("--at", `${on.offsetLeft}px`);
  group.style.setProperty("--wide", `${on.offsetWidth}px`);
};
// When a row appears, the shape is already where it belongs.
const placed = new WeakSet();
const resized = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    if (!target.offsetWidth) { placed.delete(target); continue; }
    target.classList.toggle("is-still", !placed.has(target));
    slide(target);
    target.offsetWidth; // takes effect before sliding is back on
    target.classList.remove("is-still");
    placed.add(target);
  }
});
for (const group of document.querySelectorAll(".choices")) resized.observe(group);

const pick = (group, isOn) => {
  for (const button of group.querySelectorAll("button")) button.setAttribute("aria-pressed", String(isOn(button)));
  slide(group);
};
/** A label that is as wide as when it's picked and bold, so nothing beside it shifts. */
const steady = (label) => { const text = h("span", { textContent: label }); text.dataset.text = label; return text; };

document.addEventListener("touchstart", () => {}, { passive: true }); // without one, iPhones don't show presses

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
  // The notes cover the page, so they say it too.
  $("#shopping-message").textContent = state === "error" ? "Not saved. It tries again when you close this." : "";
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
  glide(render);
  save();
};

/* ---------- toast ---------- */

let toastTimer = null;
const hideToast = () => $("#toast").classList.remove("is-on");
const showToast = (text, action = "", run = null) => {
  const button = $("#toast-action");
  $("#toast-text").textContent = text;
  button.hidden = !run;
  button.textContent = action;
  button.onclick = () => { hideToast(); run(); };
  $("#toast").classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 6000);
};

/* ---------- sheets ---------- */

const openedSheet = () => document.querySelector("dialog[open]");
// The phone's Back gesture closes a sheet: it has its own step in the history. Going back
// would also scroll to where the page was, so that's off until the step is gone.
const showSheet = (sheet) => {
  hideToast();
  sheet.showModal();
  if (history.state?.isSheet) return;
  history.scrollRestoration = "manual";
  history.pushState({ isSheet: true }, "");
};
addEventListener("popstate", () => setTimeout(() => { if (!history.state?.isSheet) history.scrollRestoration = "auto"; }));

/**
 * The ways out of a sheet besides its own buttons: Back, Escape, a press outside it, and
 * where it stands at the bottom, pulling it down. `leave` closes it, and gets the press if it was one.
 */
const setUpSheet = (sheet, { leave, escape = () => leave(), atBottom = "(max-width: 720px)" }) => {
  sheet.addEventListener("close", () => {
    sheet.style.removeProperty("--drag");
    if (!openedSheet() && history.state?.isSheet) history.back();
  });
  addEventListener("popstate", () => { if (sheet.open && !history.state?.isSheet) leave(); });
  // A crop dragged past the window ends out here too, so the press has to start here to close it.
  let pressedOutside = false;
  sheet.addEventListener("pointerdown", (event) => { pressedOutside = event.target === sheet; });
  sheet.addEventListener("click", (event) => { if (event.target === sheet && pressedOutside) leave(event); });
  sheet.addEventListener("cancel", (event) => {
    if (event.target !== sheet) return; // closing the photo picker also says cancel
    event.preventDefault();
    escape();
  });

  // It follows a finger on its top edge, and a flick or a long pull closes it.
  const isAtBottom = matchMedia(atBottom);
  const header = sheet.querySelector("header");
  let pull = null; // { id, from, by, at, speed }
  header.addEventListener("pointerdown", (event) => {
    if (!isAtBottom.matches || pull || event.button || event.target.closest("button")) return;
    header.setPointerCapture(event.pointerId);
    pull = { id: event.pointerId, from: event.clientY, by: 0, at: event.timeStamp, speed: 0 };
    sheet.classList.add("is-dragged");
  });
  header.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pull?.id) return;
    const by = Math.max(0, event.clientY - pull.from);
    const took = event.timeStamp - pull.at;
    if (took > 0) pull.speed = (by - pull.by) / took;
    Object.assign(pull, { by, at: event.timeStamp });
    sheet.style.setProperty("--drag", `${by}px`);
  });
  for (const type of ["pointerup", "pointercancel"]) header.addEventListener(type, (event) => {
    if (event.pointerId !== pull?.id) return;
    const { by, speed } = pull;
    pull = null;
    sheet.offsetWidth; // lets go from where the finger left it
    sheet.classList.remove("is-dragged");
    if (type === "pointerup" && (by > sheet.offsetHeight * 0.3 || (by > 24 && speed > 0.5))) leave();
    else sheet.style.removeProperty("--drag");
  });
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

// Shops use slightly different greys behind their clothes. When a picture's corners are all
// the same pale grey, that's made white so it blends into the page.
const corners = h("canvas", { width: 24, height: 24 }).getContext("2d", { willReadFrequently: true });
/** How light the plain pale grey behind a picture is, from 205 to 255, or 0 if there's none. */
const greyBehind = (picture) => {
  corners.drawImage(picture, 0, 0, 24, 24);
  const lows = [[0, 0], [23, 0], [0, 23], [23, 23]].map(([x, y]) => Math.min(...corners.getImageData(x, y, 1, 1).data.slice(0, 3)));
  const darkest = Math.min(...lows);
  return darkest >= 205 && Math.max(...lows) - darkest <= 14 ? darkest : 0;
};
const NEARLY_WHITE = 250; // from here on brightening all of it doesn't wash out the clothes
const whitenCanvas = (canvas) => {
  const grey = greyBehind(canvas);
  if (!grey || grey >= NEARLY_WHITE) return;
  const { width, height } = canvas;
  const context = canvas.getContext("2d");
  const { data } = context.getImageData(0, 0, width, height);
  context.putImageData(new ImageData(whiten(readPicture(data, width, height), data), width, height), 0, 0);
};

// New pictures are saved on white. Older ones get a copy on white to show.
const COPY_SIDE = 720;
const copies = new Map(); // a picture's address → its copy's, or a promise of it
const copyOf = (address) => (typeof copies.get(address) === "string" ? copies.get(address) : address);
const makeCopy = async (picture) => {
  const scale = Math.min(1, COPY_SIDE / Math.max(picture.naturalWidth, picture.naturalHeight));
  const canvas = h("canvas", { width: Math.round(picture.naturalWidth * scale), height: Math.round(picture.naturalHeight * scale) });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  whitenCanvas(canvas);
  return URL.createObjectURL(await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92)));
};
/** Puts a loaded picture on white if it isn't yet. */
const evenOut = async (picture) => {
  const address = picture.getAttribute("src");
  const grey = address && !address.startsWith("blob:") ? greyBehind(picture) : 0;
  picture.style.filter = grey >= NEARLY_WHITE && grey < 254 ? `brightness(${(255 / grey).toFixed(3)})` : "";
  if (!grey || grey >= NEARLY_WHITE) return;
  if (!copies.has(address)) copies.set(address, makeCopy(picture));
  const copy = await copies.get(address);
  copies.set(address, copy);
  if (picture.getAttribute("src") !== address) return; // it shows another one by now
  picture.src = copy;
  await picture.decode();
};

const loaded = new Map(); // image → its filter, so one seen before is there at once
/** A piece's picture, or its type's icon when there is none. New ones load, then fade in. */
const photo = ({ image, kind }, isNow = false) => {
  if (!image) return h("span", { className: "photo is-blank", innerHTML: kindIcon(kind) });
  const picture = h("img", { alt: "", className: isNow || loaded.has(image) ? "is-in" : "", loading: isNow ? "eager" : "lazy" });
  picture.style.filter = loaded.get(image) || "";
  picture.onload = () => evenOut(picture).catch(() => {}).then(() => { loaded.set(image, picture.style.filter); picture.classList.add("is-in"); });
  picture.src = copyOf(imageUrl(image));
  return h("span", { className: "photo" }, picture);
};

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

// The name and its colour, then the brands.
const cardText = ({ name, brands, color }) => h("span", { className: "card-text" },
  h("span", { className: "card-name", textContent: name }),
  color ? swatch(color) : h("span"),
  brands.length ? h("span", { className: "card-brands" }, ...brands.map((brand) => brandMark(brand))) : null);
// Tells apart pieces that share a name where there's no picture beside them.
const fullName = ({ name, brands }) => (brands.length ? `${name} (${brands.join(", ")})` : name);

/** Opens a shop beside the closet, without telling it where the visit came from. */
const shopAnchor = (link, props, ...children) => h("a", { href: link, target: "_blank", rel: "noopener noreferrer", ...props }, ...children);
/** Goes to the shop of a piece, or lists its shops when there are more. */
const shopButton = (entry, props) => {
  const [link, ...more] = entry.links;
  return more.length ? h("button", { type: "button", ariaLabel: `Shops for ${fullName(entry)}`, onclick: () => openShops(entry), ...props })
    : shopAnchor(link, { title: shopOf(link), ariaLabel: `Shop for ${fullName(entry)} at ${shopOf(link)}`, ...props });
};

/** Whether it only shows on Clothes because missing ones do. */
const isAdded = (entry) => tab === "items" && isMissing(entry);
const card = (entry) => h("li", { className: isAdded(entry) ? "is-missing" : "" },
  h("button", { type: "button", className: "card", onclick: () => openEntry(entry), ...(isAdded(entry) ? { ariaLabel: spoken(entry) } : {}) }, photo(entry), cardText(entry)),
  tab === "wants" ? h("div", { className: "card-actions" },
    entry.links.length ? shopButton(entry, { className: "chip", textContent: "Shop" }) : null,
    h("button", { type: "button", className: "chip", textContent: "Got it", ariaLabel: `Got it: ${fullName(entry)}`, onclick: () => gotIt(entry) })) : null);

const cards = new Map(); // id → { of, node }, so a picture that stays isn't loaded again
const cardOf = (entry) => {
  const of = tab + isAdded(entry) + JSON.stringify(entry);
  if (cards.get(entry.id)?.of !== of) cards.set(entry.id, { of, node: card(entry) });
  return cards.get(entry.id).node;
};
const countOf = (entries) => {
  const added = entries.filter(isAdded).length;
  return added ? [entries.length - added || "", `${added} missing`].filter(Boolean).join(" + ") : String(entries.length);
};
const section = ({ label, entries }) => h("section", { className: "group" },
  h("h2", {}, label, h("span", { textContent: countOf(entries) })), h("ul", { className: "grid" }, ...entries.map(cardOf)));

/** Makes a change to the list, then lets the cards that moved travel there and new ones arrive. */
const glide = (change) => {
  const all = () => [...document.querySelectorAll("#groups li")];
  const before = new Map(all().map((node) => [node, node.getBoundingClientRect()]));
  change();
  if (!before.size || stillness.matches) return;
  const isSeen = ({ top, bottom }) => bottom > 0 && top < innerHeight;
  for (const node of all()) {
    const [was, now] = [before.get(node), node.getBoundingClientRect()];
    if (!was) { if (isSeen(now)) animate(node, { opacity: 0, transform: "scale(0.94)" }); continue; }
    const [x, y] = [was.left - now.left, was.top - now.top];
    if ((x || y) && (isSeen(was) || isSeen(now))) animate(node, { transform: `translate(${x}px, ${y}px)` }, MOVE);
  }
};

let showing = false; // whether Clothes shows the Missing list too
let including = false; // whether outfits may use it
/** What outfits are made of. */
const pool = () => (including ? [...closet.items, ...closet.wants] : closet.items);
const isMissing = ({ id }) => closet.wants.some((want) => want.id === id);
/** What this tab is about. */
const onTab = () => (tab === "outfits" ? pool() : tab === "items" && showing ? [...closet.items, ...closet.wants] : closet[tab]);

/** What has no style yet on this tab, in the order it's listed. Outfits only needs the pieces it could wear. */
const untagged = () => grouped(onTab()).flatMap(({ entries }) => entries)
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
  $("#styles").hidden = !onTab().length;
  pick($("#styles"), ({ dataset }) => dataset.style === (style || ""));
};
$("#styles").append(...[{ id: "", label: "Any" }, ...STYLES].map(({ id, label }) => {
  const button = h("button", { type: "button", onclick: () => {
    if (style === (id || null)) return;
    style = id || null;
    startOver();
    render();
    if (tab !== "outfits") animate($("#groups"), { opacity: 0 });
    const { offsetLeft, offsetWidth, parentElement: row } = button;
    row.scrollTo({ left: offsetLeft - (row.clientWidth - offsetWidth) / 2, behavior: stillness.matches ? "instant" : "smooth" });
  } }, steady(label));
  button.dataset.style = id;
  return button;
}));

/** The one main button: Add, or Shuffle while looking at an outfit. */
const drawMainAction = (does = "add") => {
  $("#main-action").dataset.does = does;
  setText($("#main-action-label"), does === "add" ? "Add" : "Shuffle");
};

const TABS = ["items", "wants", "outfits"];
const places = {}; // tab → how far down it was left
const openTab = (next) => {
  if (next === tab) { scrollTo({ top: 0, behavior: stillness.matches ? "instant" : "smooth" }); return; }
  const side = Math.sign(TABS.indexOf(next) - TABS.indexOf(tab));
  places[tab] = scrollY;
  tab = next;
  setTaking(false);
  render();
  scrollTo({ top: places[next] || 0, behavior: "instant" });
  animate($("#main"), { opacity: 0, transform: `translateX(${side * 16}px)` });
};

const render = () => {
  const onOutfits = tab === "outfits";
  drawStyles();
  pick($("#tabs"), ({ dataset }) => dataset.tab === tab);
  $("#groups").hidden = onOutfits;
  $("#outfits").hidden = !onOutfits;
  $("#seasons").hidden = !onOutfits || !pool().length;
  drawTips();
  drawInclude();
  if (onOutfits) { renderOutfit(); return; }
  drawMainAction();
  const shown = onTab().filter((entry) => hasStyle(entry, style));
  $("#groups").replaceChildren(...grouped(shown).map(section));
  $("#notes").replaceChildren(...[untaggedNote()].filter(Boolean));
  $("#empty").hidden = shown.length > 0;
  if (onTab().length) $("#empty").textContent = `Nothing in ${styleOf(style).label} yet.`;
  else $("#empty").textContent = tab === "items"
    ? "Nothing here yet. Copy a picture of something you own, then add it."
    : "Nothing missing. Add things you still want to buy.";
};

/* ---------- outfits ---------- */

const kept = {}; // slot → id of the piece to build around
const seen = new Set();
let worn = null; // slot → id of what is showing
let season = seasonNow();

const MORE = 12;
let listed = MORE; // how many outfits the ranking shows
let ranking = { of: "", outfits: [] };

let adding = null; // the work that looks for an outfit with a missing piece
const wear = (pieces) => {
  adding = null;
  worn = pieces ? Object.fromEntries(SLOTS.map((slot) => [slot, pieces[slot]?.id || null])) : null;
  // Let go of anything the season or style has no place for.
  for (const slot of SLOTS) if (worn?.[slot] !== kept[slot]) delete kept[slot];
};
const newOutfit = (hold = kept) => wear(makeOutfit(pool(), { season, style, kept: hold, seen })?.pieces);

/** The highest scoring outfits with the kept pieces, and one more than is listed to tell if there are more. */
const ranked = () => {
  const of = JSON.stringify([pool(), season, style, kept, listed]);
  if (ranking.of !== of) ranking = { of, outfits: rankOutfits(pool(), { season, style, kept, limit: listed + 1 }) };
  return ranking.outfits;
};
const wearBest = () => {
  const [best] = ranked();
  wear(best?.pieces);
  if (best) seen.add(keyOf(best.pieces));
};
/** After picking another season or style, the best outfit shows first. */
const startOver = () => { seen.clear(); worn = null; listed = MORE; };

// What is showing, looked up again in case a piece was edited or removed.
const currentPieces = () => {
  if (!worn) return null;
  const choices = wearable(pool(), season, style);
  choices.top = topsWith(choices, choices.mid.find(({ id }) => id === worn.mid));
  const pieces = Object.fromEntries(SLOTS.map((slot) => [slot, choices[slot].find(({ id }) => id === worn[slot]) || null]));
  return SLOTS.every((slot) => Boolean(pieces[slot]) === Boolean(worn[slot])) ? pieces : null;
};

const seasonName = () => seasonOf(season).label.toLowerCase();
const setSeasons = (id, seasons) => { for (const key of ["items", "wants"]) closet[key] = closet[key].map((item) => (item.id === id ? { ...item, seasons } : item)); };

/** Takes a piece out of this season from now on, and swaps it while the rest of the outfit stays. */
const notForSeason = (slot, item) => {
  const before = { worn, kept: { ...kept } };
  setSeasons(item.id, seasonsOf(item).filter((id) => id !== season));
  newOutfit({ ...worn, [slot]: null });
  changed();
  showToast(`${item.name} is out of ${seasonName()} outfits`, "Undo", () => {
    setSeasons(item.id, item.seasons ?? null);
    worn = before.worn;
    Object.assign(kept, before.kept);
    changed();
  });
};

let taking = false; // whether a press takes a piece out of the season instead of keeping it
function setTaking(isOn) { taking = isOn; }

const keep = (slot, item) => {
  if (kept[slot] === item.id) delete kept[slot]; else kept[slot] = item.id;
  seen.clear();
  render();
};

const PIN = "M8.5 4h7l-.9 5.4 3.4 3.4v1.4H6v-1.4l3.4-3.4zM12 14.2V20";
const MINUS = "M6.5 12h11";
const icon = (name, path) => `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

const BAG = "M5.6 8.5h12.8l.9 9.8a2 2 0 0 1-2 2.2H6.7a2 2 0 0 1-2-2.2zM8.8 11V7.2a3.2 3.2 0 0 1 6.4 0V11";
/** A piece's picture in an outfit, with the Missing tab's bag on it when it's still to buy. */
const lookPhoto = (item, isNow) => {
  const node = photo(item, isNow);
  if (isMissing(item)) node.append(h("span", { className: "mark", innerHTML: icon("bag", BAG) }));
  return node;
};
const spoken = (item) => `${fullName(item)}${isMissing(item) ? ", on your Missing list" : ""}`;

/** Changes the picture on a tile. The old one stays until the new one can fade in over it. */
const swapPhoto = (tile, item, isStill) => {
  const before = [...tile.querySelectorAll(".photo")];
  const next = lookPhoto(item, true);
  const clear = () => { for (const old of before) old.remove(); };
  if (isStill || !before.length) { clear(); tile.prepend(next); return; }
  next.style.opacity = 0;
  before.at(-1).after(next);
  const picture = next.querySelector("img");
  Promise.resolve(picture?.decode()).then(() => picture && evenOut(picture)).catch(() => {})
    .then(() => { next.style.opacity = ""; return animate(next, { opacity: 0, transform: "scale(0.94)" }).finished; })
    .catch(() => {}).then(clear);
};

const tiles = {}; // slot → its tile, which stays while the piece in it changes
/** A tile is two buttons: the piece, to pick another one, and a pin, to keep it. */
const tileOf = (slot, item, { isOvershadowed, isStill }) => {
  const tile = tiles[slot] ||= h("div", { className: "piece", id: `piece-${slot}` },
    h("button", { type: "button", className: "piece-main" }, h("span", { className: "piece-name" })),
    h("button", { type: "button", className: "badge", innerHTML: icon("pin", PIN) + icon("minus", MINUS) }));
  const [main, badge] = tile.children;
  const of = `${item.id} ${item.image} ${item.kind} ${isMissing(item)}`;
  if (tile.dataset.of !== of) { swapPhoto(main, item, isStill || !tile.isConnected); tile.dataset.of = of; }
  setText(main.querySelector(".piece-name"), item.name);
  tile.classList.toggle("is-open", picking?.slot === slot);
  // While taking a piece out, both do that. Its season doesn't matter under a sweater.
  const takeOut = () => { setTaking(false); notForSeason(slot, item); };
  main.onclick = taking ? takeOut : () => openPicker(slot);
  badge.onclick = taking ? takeOut : () => keep(slot, item);
  main.disabled = badge.disabled = taking && isOvershadowed;
  badge.tabIndex = taking ? -1 : 0;
  badge.setAttribute("aria-pressed", String(!taking && kept[slot] === item.id));
  main.setAttribute("aria-label", taking ? `Not for ${seasonName()}: ${fullName(item)}` : `Change ${spoken(item)}`);
  badge.setAttribute("aria-label", taking ? `Not for ${seasonName()}: ${fullName(item)}` : `Keep ${fullName(item)}`);
  return tile;
};
$("#palette").append(...SLOTS.map(() => h("span")));

let isMoving = false; // while pictures travel up from the list, which shows the change by itself
/** Shows an outfit from the ranking, its pictures moving up to where the outfit is. */
const moveUp = (pieces, row) => {
  const show = () => {
    isMoving = true;
    wear(pieces);
    render();
    isMoving = false;
    if ($("#board").getBoundingClientRect().top < 0) scrollTo({ top: 0, behavior: "instant" });
  };
  if (!document.startViewTransition || stillness.matches) { show(); return; }
  const slots = SLOTS.filter((slot) => pieces[slot]);
  const nameAll = (nodes, isOn = true) => nodes.forEach((node, index) => { node.style.viewTransitionName = isOn ? `piece-${slots[index]}` : ""; });
  nameAll(document.querySelectorAll(".piece"), false);
  nameAll(row.querySelectorAll(".photo"));
  const move = document.startViewTransition(async () => {
    nameAll(row.querySelectorAll(".photo"), false);
    show();
    const shown = [...document.querySelectorAll(".piece")];
    nameAll(shown);
    const drawn = Promise.all(shown.map((tile) => tile.querySelector("img")?.decode().catch(() => {})));
    await Promise.race([drawn, new Promise((resolve) => { setTimeout(resolve, 300); })]);
  });
  move.ready.catch(() => {}); // picking another one straight away skips the rest of this move
  move.finished.finally(() => nameAll(document.querySelectorAll(".piece"), false));
};

let rows = new Map(); // outfit → its row in the list
const drawRanking = (shown, score) => {
  const outfits = ranked();
  // The outfit on show may have another hidden shirt than the one listed, with the same score.
  const isSame = ({ pieces }) => SLOTS.every((slot) => pieces[slot]?.id === shown[slot]?.id || (slot === "top" && overshadows(shown.mid)));
  const same = outfits.find((outfit) => outfit.score === score && isSame(outfit));
  const listedRows = outfits.slice(0, listed).map((outfit) => {
    const pieces = SLOTS.map((slot) => outfit.pieces[slot]).filter(Boolean);
    const of = outfit.score + JSON.stringify(pieces.map((item) => [item.id, item.name, item.image, item.kind, isMissing(item)]));
    const row = rows.get(of) || h("li", {}, h("button", { type: "button", className: "ranked", ariaLabel: `${outfit.score} out of 100: ${pieces.map((item) => item.name + (isMissing(item) ? " (missing)" : "")).join(", ")}` },
      h("span", { className: "ranked-score", textContent: outfit.score }), ...pieces.map((item) => lookPhoto(item))));
    row.firstChild.setAttribute("aria-pressed", String(outfit === same));
    row.firstChild.onclick = () => { if (outfit !== same) moveUp(outfit.pieces, row); else scrollTo({ top: 0, behavior: stillness.matches ? "instant" : "smooth" }); };
    return [of, row];
  });
  rows = new Map(listedRows);
  fill($("#ranking-list"), listedRows.map(([, row]) => row));
  const keeping = SLOTS.filter((slot) => kept[slot]).map((slot) => shown[slot].name);
  setText($("#ranking-with"), keeping.length ? `with ${inWords(keeping)}` : "");
  $("#show-more").hidden = outfits.length <= listed;
};
$("#show-more").addEventListener("click", () => {
  const from = listed;
  listed += MORE;
  render();
  const added = [...document.querySelectorAll(".ranked")].slice(from);
  for (const row of added) animate(row, { opacity: 0, transform: "translateY(12px)" });
  added[0].focus({ preventScroll: true });
});

/* ---------- another piece in one place ---------- */

// It leaves the outfit in view and stays open, so pieces can be tried on.
const picker = $("#picker");
const isBeside = matchMedia("(min-width: 1080px)"); // next to the outfit, not under it
let picking = null; // { slot, fits, others } while it's open

const WHY = { style: "Another style", untagged: "No style yet", colour: "No colour yet" };
const pickTitle = (slot) => ({
  outer: "Pick a jacket or coat", mid: style === "formal" ? "Pick a blazer" : "Pick a sweater or hoodie", top: "Pick a shirt", bottom: "Pick bottoms", shoes: "Pick shoes",
}[slot]);

const optionOf = (item, note, label, onclick) => h("li", {}, h("button", { type: "button", className: "option", ariaLabel: label, onclick },
  lookPhoto(item), h("span", { className: "option-name", textContent: item.name }), h("span", { className: "option-note", textContent: note })));

const wearOption = ({ item, pieces }) => {
  const { slot } = picking;
  const wasKept = Boolean(kept[slot]);
  wear(pieces);
  if (wasKept) kept[slot] = item.id;
  seen.add(keyOf(pieces));
  render();
  markOption();
};
const markOption = () => picking.fits.forEach(({ item }, index) => $("#options").children[index].firstChild.setAttribute("aria-pressed", String(worn[picking.slot] === item.id)));

/** On a phone, moves the page so that the whole outfit is above the tray. */
const showBoard = () => {
  if (isBeside.matches) return;
  const { top, bottom } = $("#board").getBoundingClientRect();
  const by = Math.min(top - 8, Math.max(0, bottom + 8 - (innerHeight - picker.offsetHeight)));
  if (by) scrollBy({ top: by, behavior: stillness.matches ? "instant" : "smooth" });
};

const openPicker = (slot) => {
  picking = { slot, ...optionsFor(pool(), currentPieces(), slot, { season, style }) };
  setText($("#picker-heading"), pickTitle(slot));
  $("#options").replaceChildren(
    ...picking.fits.map((fit) => optionOf(fit.item, fit.score, `${spoken(fit.item)}, ${fit.score} out of 100`, () => wearOption(fit))),
    ...picking.others.map(({ item, why }) => {
      const note = WHY[why] || `Not for ${seasonName()}`;
      const option = optionOf(item, note, `Edit ${fullName(item)}: ${note}`, () => openEntry(item));
      option.firstChild.classList.add("is-off");
      return option;
    }));
  markOption();
  for (const one of SLOTS) tiles[one]?.classList.toggle("is-open", one === slot);
  if (picker.open) animate($("#options"), { opacity: 0 }); else showSheet(picker);
  $("#options").scrollTo(0, 0);
  $("#options button").focus({ preventScroll: true });
  showBoard();
};

/** Closes it, unless the press was on the outfit: another piece shows its own options, and a pin keeps. */
const leavePicker = (press = null) => {
  const isOn = (node, room = 0) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return press.clientX > left - room && press.clientX < right + room && press.clientY > top - room && press.clientY < bottom + room;
  };
  const slot = press && SLOTS.find((one) => tiles[one]?.isConnected && isOn(tiles[one]));
  if (slot && isOn(tiles[slot].querySelector(".badge"), 8)) keep(slot, currentPieces()[slot]);
  else if (slot && slot !== picking.slot) openPicker(slot);
  else picker.close();
};
setUpSheet(picker, { leave: leavePicker, atBottom: "(max-width: 1079px)" });
picker.addEventListener("close", () => {
  if (picker.open) return;
  picking = null;
  for (const slot of SLOTS) tiles[slot]?.classList.remove("is-open");
});
$("#picker-close").addEventListener("click", () => picker.close());

/* ---------- what an outfit's colours do, and what would help ---------- */

const wheel = $("#wheel");
wheel.style.setProperty("--hues", `conic-gradient(${Array.from({ length: 25 }, (_, step) => hueHex(RED + step * 15)).join(", ")})`);
const dots = Object.fromEntries(SLOTS.map((slot) => [slot, h("span")]));
wheel.append(...Object.values(dots));

const drawRecipe = (pieces) => {
  const { name, about } = recipeOf(pieces);
  setText($("#recipe"), `${name}.`);
  setText($("#recipe-about"), about);
  const radius = 80;
  const places = new Map(placeOnWheel(pieces).map((place) => [place.slot, place]));
  for (const slot of SLOTS) {
    const place = places.get(slot);
    dots[slot].classList.toggle("is-on", Boolean(place));
    if (!place) continue;
    dots[slot].style.background = pieces[slot].color;
    dots[slot].style.transform = `translate(${(place.x * radius).toFixed(1)}px, ${(place.y * radius).toFixed(1)}px) scale(${(place.size * radius / 10).toFixed(2)})`;
  }
};
$("#recipe-toggle").addEventListener("click", ({ currentTarget: toggle }) => {
  const isOpening = toggle.getAttribute("aria-expanded") === "false";
  toggle.setAttribute("aria-expanded", String(isOpening));
  // Once it's as tall as it gets, it comes out from under the bar at the bottom.
  const fold = $("#recipe-fold");
  Promise.all(fold.getAnimations().map(({ finished }) => finished)).then(() => {
    if (toggle.getAttribute("aria-expanded") === "true") fold.scrollIntoView({ block: "nearest", behavior: stillness.matches ? "instant" : "smooth" });
  }).catch(() => {}); // pressed again halfway
});

/** What goes in a suggestion: a picture or a colour, then two lines. */
const tip = (look, title, why) => [look, h("span", { className: "tip-text" }, h("span", { textContent: title }), h("span", { textContent: why }))];
const colourTile = (color) => { const tile = h("span", { className: "colour" }); tile.style.background = color; return tile; };

/** The one swap that helps this outfit most, when there is one. */
const drawSwap = (pieces) => {
  const button = $("#swap");
  const swap = taking ? null : bestSwap(pool(), pieces, { season, style, kept });
  const wasHidden = button.hidden;
  button.hidden = !swap;
  if (!swap) return;
  const { slot, item, gain } = swap;
  const of = JSON.stringify([item, pieces[slot].name, gain, isMissing(item)]);
  button.onclick = () => {
    wear(swap.pieces);
    seen.add(keyOf(swap.pieces));
    render();
    if ($("#board").getBoundingClientRect().top < 0) scrollTo({ top: 0, behavior: stillness.matches ? "instant" : "smooth" });
  };
  if (button.dataset.of !== of) {
    button.dataset.of = of;
    button.replaceChildren(...tip(lookPhoto(item), `Try ${item.name}`, `${gain} points better than ${pieces[slot].name}${isMissing(item) ? ", on your Missing list" : ""}`));
    if (!wasHidden) for (const child of button.children) animate(child, { opacity: 0 });
  }
  if (wasHidden) animate(button, { opacity: 0, transform: "translateY(8px)" });
};

let worth = ""; // the closet, season and style that the list below was worked out for
const drawWorth = (found) => {
  $("#worth").hidden = !found.length;
  setText($("#worth-for"), `for ${seasonName()}${style ? ` in ${styleOf(style).label}` : ""}`);
  $("#worth-list").replaceChildren(...found.map(({ want, idea, count }) => {
    const more = `${count} more great ${count === 1 ? "outfit" : "outfits"}`;
    return h("li", {}, h("button", { type: "button", className: "tip", onclick: () => (want ? openEntry(want) : openEntry(null, { idea })) },
      ...(want ? tip(photo(want), want.name, `${more}, on your Missing list`) : tip(colourTile(idea.color), idea.name, more))));
  }));
};
/** Does long work a little at a time, so that nothing waits for it, for as long as it's still wanted. */
const bitByBit = (work, isWanted, done) => {
  const step = () => {
    if (!isWanted()) return;
    const until = performance.now() + 8;
    let turn;
    do turn = work.next(); while (!turn.done && performance.now() < until);
    if (turn.done) done(turn.value); else setTimeout(step);
  };
  step();
};
/** Works out what's worth adding once the outfit is there. */
const findWorth = () => {
  const of = JSON.stringify([closet.items, closet.wants, season, style]);
  if (worth === of) return;
  worth = of;
  const work = worthAdding(closet.items, closet.wants, { season, style });
  setTimeout(() => bitByBit(work, () => worth === of, drawWorth), MOVE.duration);
};

/* ---------- the best colour for something to buy ---------- */

const colours = $("#colours");
let comparing = "pants"; // the type whose colours are compared
let compared = null; // the work that the list is waiting for

/** The type's icon on its colour, with the icon light or dark so that it shows. */
const colourOf = (kind, color) => {
  const tile = colourTile(color);
  tile.innerHTML = kindIcon(kind);
  tile.style.color = read(color).l > 55 ? "#161616" : "#ffffff";
  return tile;
};
const BESIDE = 4; // pictures that fit in a row
const colourRow = ({ kind, color, name, count, best, partners, like, want }) => {
  const piece = `${name} ${kindOf(kind).label.toLowerCase()}`;
  const outfits = `${count} great ${count === 1 ? "outfit" : "outfits"}`;
  const isSame = want?.kind === kind; // and not, say, jeans in that colour
  const notes = [like && `close to your ${like.name}`, want && (isSame ? "on your Missing list" : `close to ${want.name} on your Missing list`)].filter(Boolean).join(", ");
  const note = notes && capital(notes);
  // The piece that's about the same, or else every pair of pants (or for pants, every top) it goes
  // with, and what else shows of the best outfit if it fits. A shirt under a sweater doesn't show.
  const has = like || want;
  const shown = has ? [has] : partners.slice(0, partners.length > BESIDE ? BESIDE - 1 : BESIDE);
  const more = has ? 0 : partners.length - shown.length;
  const others = has ? [] : [best.shoes, ...(kindOf(kind).slot === "mid" ? [] : [best.mid || best.top])].filter((item) => item && item.id !== "idea" && !partners.includes(item));
  const order = ({ kind: of }) => ["outer", "mid", "top", "bottom", "shoes"].indexOf(kindOf(of).slot);
  const beside = [...shown, ...others.slice(0, more ? 0 : BESIDE - shown.length)].sort((a, b) => order(a) - order(b));
  return h("li", {}, h("button", {
    type: "button", className: "tip", ariaLabel: [capital(piece), outfits, note, beside.length && !has ? `goes with ${inWords([...beside.map((item) => item.name + (isMissing(item) ? " (missing)" : "")), ...(more ? [`${more} more`] : [])])}` : ""].filter(Boolean).join(", "),
    onclick: () => (isSame ? openEntry(want) : openEntry(null, { idea: { name: capital(piece), kind, color } })),
  }, colourOf(kind, color), h("span", { className: "tip-text" }, ...[capital(name), outfits, note].filter(Boolean).map((text) => h("span", { textContent: text }))),
  h("span", { className: "beside" }, ...beside.map((item) => lookPhoto(item)), more ? h("span", { className: "more", textContent: `+${more}` }) : null)));
};
const drawColours = (found) => {
  const good = found.filter(({ count }) => count);
  const none = found.filter(({ count }) => !count).map(({ name }) => name);
  const isNew = ({ like, want }) => !like && !want;
  const fresh = good.filter(isNew);
  setText($("#colours-about"), fresh.length ? "Ranked by great outfits, with what goes best from your clothes and Missing list. Tap one to save it to Missing."
    : good.length ? "You have, or want to buy, every colour that makes a great outfit here."
    : "Your clothes don’t make a great outfit with any of these yet. Add a few more first.");
  $("#colours-list").replaceChildren(...[["New for you", fresh], ["You have or want to buy", good.filter((row) => !isNew(row))]].filter(([, rows]) => rows.length)
    .map(([title, rows]) => h("section", {}, h("h3", { textContent: title }), h("ul", {}, ...rows.map(colourRow)))));
  setText($("#colours-none"), good.length && none.length ? `No great outfits with ${inWords(none, "disjunction")}.` : "");
  $("#colours-found").scrollTop = 0;
  animate($("#colours-found"), { opacity: 0 });
};
const compareColours = (kind) => {
  comparing = kind;
  pick($("#colour-kinds"), ({ dataset }) => dataset.kind === kind);
  const work = bestColours(closet.items, closet.wants, kind, style);
  compared = work;
  bitByBit(work, () => compared === work && colours.open, drawColours);
};
const openColours = () => {
  const kinds = typesToCompare(style);
  $("#colour-kinds").replaceChildren(...kinds.map((id) => {
    const button = h("button", { type: "button", onclick: () => {
      if (comparing === id) return;
      compareColours(id);
      const { offsetLeft, offsetWidth, parentElement: row } = button;
      row.scrollTo({ left: offsetLeft - (row.clientWidth - offsetWidth) / 2, behavior: stillness.matches ? "instant" : "smooth" });
    } }, steady(kindOf(id).label));
    button.dataset.kind = id;
    return button;
  }));
  setText($("#colours-for"), style ? `for ${styleOf(style).label}` : "");
  $("#colours-list").replaceChildren();
  showSheet(colours);
  $("#colour-kinds").scrollLeft = 0;
  compareColours(kinds.includes(comparing) ? comparing : kinds[0]);
};
setUpSheet(colours, { leave: () => colours.close() });
$("#colours-close").addEventListener("click", () => colours.close());
$("#find-colour").addEventListener("click", openColours);

/* ---------- the shops of one piece ---------- */

const shops = $("#shops");
const openShops = (entry) => {
  const names = entry.links.map(shopOf);
  setText($("#shops-for"), `for ${entry.name}`);
  $("#shops-list").replaceChildren(...entry.links.map((link, index) => h("li", {}, shopAnchor(link, { className: "shop" },
    h("span", { textContent: names[index] }),
    names.indexOf(names[index]) !== names.lastIndexOf(names[index]) ? h("span", { textContent: pageOf(link) }) : null))));
  showSheet(shops);
};
setUpSheet(shops, { leave: () => shops.close() });
$("#shops-close").addEventListener("click", () => shops.close());

/* ---------- notes to read in a shop ---------- */

const shopping = $("#shopping");
const shoppingList = $("#shopping-list");
let noteTimer = null;
const saveNotes = () => { clearTimeout(noteTimer); save(); };

const drawTips = () => {
  $("#tips").hidden = tab !== "wants";
  $("#find-colour").hidden = !closet.items.length && !closet.wants.length;
  const noted = KINDS.filter(({ id }) => closet.notes[id]).map(({ label }) => label);
  setText($("#shopping-what"), !noted.length ? "What to look for in each type" : noted.length < 4 ? inWords(noted) : inWords([...noted.slice(0, 2), `${noted.length - 2} more`]));
};

/** Makes a note as tall as what's in it, where the browser doesn't by itself. */
const growNote = (text) => {
  if (CSS.supports("field-sizing", "content")) return;
  const { scrollTop } = $("#shopping-notes");
  text.style.height = "0";
  text.style.height = `${text.scrollHeight}px`;
  $("#shopping-notes").scrollTop = scrollTop;
};
const noteRow = ({ id, label }) => {
  const text = h("textarea", { id: `note-${id}`, value: closet.notes[id] || "", maxLength: 2000, rows: 1, placeholder: "What to look for" });
  text.addEventListener("input", () => {
    if (text.value.trim()) closet.notes[id] = text.value; else delete closet.notes[id];
    growNote(text);
    dirty = true;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(save, 800);
  });
  text.addEventListener("blur", saveNotes);
  const row = h("li", {}, h("label", { htmlFor: text.id, innerHTML: kindIcon(id) }, label), text);
  row.dataset.at = KINDS.findIndex((kind) => kind.id === id);
  return row;
};
const addNote = (kind, button) => {
  const row = noteRow(kind);
  const next = [...shoppingList.children].find(({ dataset }) => Number(dataset.at) > Number(row.dataset.at));
  shoppingList.insertBefore(row, next || null);
  button.remove();
  drawAdding();
  animate(row, { opacity: 0, transform: "translateY(8px)" });
  const text = row.querySelector("textarea");
  growNote(text);
  text.focus({ preventScroll: true });
  row.scrollIntoView({ block: "center", behavior: stillness.matches ? "instant" : "smooth" });
};
const drawAdding = () => {
  $("#shopping-about").hidden = shoppingList.childElementCount > 0;
  $("#shopping-add").hidden = !$("#shopping-kinds").childElementCount;
};
$("#open-shopping").addEventListener("click", () => {
  shoppingList.replaceChildren(...KINDS.filter(({ id }) => closet.notes[id]).map(noteRow));
  $("#shopping-kinds").replaceChildren(...KINDS.filter(({ id }) => !closet.notes[id]).map((kind) => {
    const button = h("button", { type: "button", textContent: kind.label, onclick: () => addNote(kind, button) });
    return button;
  }));
  drawAdding();
  showSheet(shopping);
  $("#shopping-notes").scrollTop = 0;
  for (const text of shoppingList.querySelectorAll("textarea")) growNote(text);
});
setUpSheet(shopping, { leave: () => shopping.close() });
$("#shopping-close").addEventListener("click", () => shopping.close());
shopping.addEventListener("close", () => { saveNotes(); if (closet) drawTips(); });
// A phone may not come back to a page it put away.
document.addEventListener("visibilitychange", () => { if (document.hidden && closet && dirty) saveNotes(); });

$("#seasons").append(...SEASONS.map(({ id, label }) => {
  const button = h("button", { type: "button", onclick: () => { if (season === id) return; season = id; setTaking(false); startOver(); render(); } }, steady(label));
  button.dataset.season = id;
  return button;
}));
$("#take-out").addEventListener("click", () => { setTaking(!taking); render(); });

/* ---------- with what's still to buy ---------- */

/** Finds the best outfit that has something from the Missing list in it, around what is kept. */
function* bestWithMissing() {
  const fits = wearable(closet.wants, season, style);
  let best = null;
  for (const slot of SLOTS.filter((one) => !kept[one])) {
    for (const want of fits[slot]) {
      const [look] = rankOutfits(pool(), { season, style, kept: { ...kept, [slot]: want.id }, limit: 1 });
      if (look?.pieces[slot]?.id === want.id && look.score > (best?.score || 0)) best = look;
      yield;
    }
  }
  return best;
}
$("#include").addEventListener("click", () => {
  if (tab === "items") { showing = !showing; glide(render); return; }
  including = !including;
  setTaking(false);
  seen.clear();
  listed = MORE;
  drawInclude();
  if (!including) {
    for (const slot of SLOTS) if (kept[slot] && isMissing({ id: kept[slot] })) delete kept[slot];
    render(); // the outfit stays if it's all owned
    return;
  }
  // Shows what it adds straight away, unless another outfit was picked by then.
  const work = bestWithMissing();
  adding = work;
  bitByBit(work, () => adding === work && including, (look) => {
    if (look) { wear(look.pieces); seen.add(keyOf(look.pieces)); }
    render();
  });
});
const drawInclude = () => {
  const button = $("#include");
  button.hidden = tab === "wants" || !closet.wants.length;
  if (button.hidden) return;
  const onClothes = tab === "items";
  button.setAttribute("aria-checked", String(onClothes ? showing : including));
  setText($("#include-label"), onClothes ? "Show missing clothes" : "Include missing clothes");
  if (onClothes) { setText($("#include-count"), String(closet.wants.filter((want) => hasStyle(want, style)).length || "None match")); return; }
  const fits = wearable(closet.wants, season, style);
  const count = SLOTS.reduce((sum, slot) => sum + fits[slot].length, 0);
  setText($("#include-count"), count ? String(count) : style ? "None match" : `None for ${seasonName()}`);
};
/** What of this outfit is still to buy: each opens its shops, or its Edit sheet when it has no link yet. */
const drawToBuy = (pieces) => {
  const line = $("#to-buy");
  const wanted = SLOTS.map((slot) => pieces[slot]).filter((item) => item && isMissing(item));
  const of = JSON.stringify(wanted);
  line.hidden = !including || !closet.wants.length;
  if (line.dataset.of === of) return;
  line.dataset.of = of;
  line.replaceChildren(...(wanted.length ? ["To buy: ", ...wanted.flatMap((item, index) => [index ? ", " : "", item.links.length
    ? shopButton(item, { textContent: item.name })
    : h("button", { type: "button", textContent: item.name, ariaLabel: `Edit ${fullName(item)}, which has no link yet`, onclick: () => openEntry(item) })])] : ["You own all of this."]));
};

/** Another good outfit, picked with some chance, around what is kept. */
const shuffle = () => {
  const before = JSON.stringify(worn);
  setTaking(false);
  newOutfit();
  render();
  if (JSON.stringify(worn) === before) showToast(Object.keys(kept).length ? "No other outfit with what you kept" : "That’s the only outfit for now");
};

const renderOutfit = () => {
  pick($("#seasons"), ({ dataset }) => dataset.season === season);
  const { must, nice } = gaps(pool(), season, style);
  const where = style ? ` in ${styleOf(style).label}` : "";

  // Things that can't be used yet, each a button that opens it.
  const unready = pool().filter((item) => !kindOf(item.kind) || (kindOf(item.kind).slot && (!item.color || !seasonsOf(item).length)));
  $("#notes").replaceChildren(...[
    unready.length ? h("p", { className: "note" }, "To use these, add a type, colour or season: ",
      ...unready.map((item) => h("button", { type: "button", textContent: fullName(item), onclick: () => openEntry(item) }))) : null,
    untaggedNote(),
  ].filter(Boolean));

  drawMainAction(must.length ? "add" : "shuffle");
  $("#look").hidden = must.length > 0;
  $("#empty").hidden = !must.length;
  if (must.length) { $("#empty").textContent = `For a ${seasonName()} outfit you still need ${inWords(must)}${where}.`; return; }

  if (!currentPieces()) wearBest();
  const pieces = currentPieces();
  const shown = SLOTS.filter((slot) => pieces[slot]);
  const score = scoreOutfit(pieces, style);

  const board = $("#board");
  const isRelaid = board.childElementCount > 0 && board.dataset.pieces !== String(shown.length);
  const isStill = isMoving || isRelaid;
  fill(board, shown.map((slot) => tileOf(slot, pieces[slot], { isStill, isOvershadowed: slot === "top" && overshadows(pieces.mid) })));
  board.dataset.pieces = shown.length;
  board.classList.toggle("is-taking", taking);
  // With more or fewer pieces every tile has a new place, so the board comes in afresh.
  if (isRelaid && !isMoving) shown.forEach((slot, index) => animate(tiles[slot], { opacity: 0, transform: "scale(0.96)" }, { ...ARRIVE, delay: index * 30, fill: "backwards" }));

  SLOTS.forEach((slot, index) => {
    const strip = $("#palette").children[index];
    strip.classList.toggle("is-on", Boolean(pieces[slot]));
    if (pieces[slot]) strip.style.background = pieces[slot].color;
  });
  const { length: keeping } = Object.keys(kept);
  setText($("#board-hint"), taking ? `Tap the piece that’s wrong for ${seasonName()}`
    : keeping ? `Keeping ${keeping} ${keeping === 1 ? "piece" : "pieces"}` : "Tap to change, pin to keep");
  setText($("#take-out"), taking ? "Cancel" : `Not for ${seasonName()}`);
  setText($("#verdict"), verdict(score));
  setText($("#score"), `${score} out of 100`);
  drawToBuy(pieces);
  drawRecipe(pieces);
  setText($("#reason"), explain(pieces, style));
  drawSwap(pieces);
  $("#still-need").hidden = !nice.length;
  setText($("#still-need"), `For a full ${seasonName()} outfit you still need ${inWords(nice)}${where}.`);
  drawRanking(pieces, score);
  findWorth();
};

/* ---------- pictures ---------- */

// Cuts out the cropped part and shrinks it before upload. Clear and pale grey backgrounds
// become white.
const shrink = async (blob, crop = WHOLE) => {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const [width, height] = [image.naturalWidth * crop.width, image.naturalHeight * crop.height];
    const scale = Math.min(1, MAX_PICTURE_SIDE / Math.max(width, height));
    const canvas = h("canvas", { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, image.naturalWidth * crop.x, image.naturalHeight * crop.y, width, height, 0, 0, canvas.width, canvas.height);
    return await encode(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
};
const encode = async (canvas) => {
  whitenCanvas(canvas);
  const as = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.86));
  const webp = await as("image/webp");
  return webp?.type === "image/webp" ? webp : await as("image/jpeg"); // Safari can't write WebP
};

/** A copy of a picture with its background traced, for finding colours in it. `side` is its longest. */
const openPicture = async (source, side = 120) => {
  const image = new Image();
  image.src = source;
  await image.decode();
  const scale = side / Math.max(image.naturalWidth, image.naturalHeight);
  const width = Math.max(8, Math.round(image.naturalWidth * scale));
  const height = Math.max(8, Math.round(image.naturalHeight * scale));
  const context = h("canvas", { width, height }).getContext("2d", { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  return Object.assign(readPicture(data, width, height), { data });
};
/** The colour of the clothes in a picture, or null if it can't be read. */
const pictureColour = (source) => openPicture(source).then(clothesColour).catch(() => null);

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

// { entry (null when adding), key, image, picture, preview, original, crop, kind, color, styles, seasons, tagging, tint }
// `picture` is what will be uploaded, cut from `original` at `crop`. `tint` is there once it has
// another colour: { to, plain }, where `plain` is the picture as it was before.
let editing = null;

const showMessage = (text, state = "error") => {
  itemMessage.textContent = text;
  itemMessage.dataset.state = state;
};

const pictureOf = ({ preview, image }) => preview || (image ? imageUrl(image) : "");
const shownPicture = () => pictureOf(editing);
const forget = (preview) => { if (preview) URL.revokeObjectURL(preview); };
const drawPicture = () => {
  const source = shownPicture();
  $("#paste-image").hidden = !source;
  $("#paste-image").classList.toggle("is-new", Boolean(editing.preview));
  if (source) $("#paste-image").src = copyOf(source);
  else $("#paste-image").removeAttribute("src");
  $("#paste-hint").hidden = Boolean(source);
  $("#paste-button").classList.toggle("has-image", Boolean(source));
  $("#paste-button").setAttribute("aria-label", source ? "Paste a different picture" : "Paste a picture");
  $("#crop-start").hidden = !source;
  // With a picture the colour is pointed at, and without one it's picked from all of them.
  $("#tint-start").hidden = !source;
  $("#any-colour").hidden = Boolean(source);
  $("#file-label").textContent = source ? "Replace" : "Choose a photo";
};

/** A folded list opens under its row, and the other one closes. */
const FOLDS = ["kind", "brand"];
const openFold = (name = "", { reveal = true } = {}) => {
  for (const one of FOLDS) $(`#${one}-row`).setAttribute("aria-expanded", String(one === name));
  if (name && reveal) setTimeout(() => {
    if (isOpen(name)) $(`#${name}-fold`).scrollIntoView({ block: "nearest", behavior: stillness.matches ? "instant" : "smooth" });
  }, MOVE.duration);
};
const isOpen = (name) => $(`#${name}-row`).getAttribute("aria-expanded") === "true";
for (const name of FOLDS) $(`#${name}-row`).addEventListener("click", () => openFold(isOpen(name) ? "" : name));
// Leaves the choice in view for a moment before it folds away.
const foldSoon = (name) => setTimeout(() => {
  if (!isOpen(name)) return;
  const isInside = $(`#${name}-fold`).contains(document.activeElement);
  openFold();
  if (isInside) $(`#${name}-row`).focus({ preventScroll: true });
}, 140);

const drawChoices = () => {
  for (const button of document.querySelectorAll("#item-kinds button")) button.setAttribute("aria-pressed", String(button.dataset.kind === editing.kind));
  for (const button of document.querySelectorAll("#item-styles button")) button.setAttribute("aria-pressed", String(editing.styles.includes(button.dataset.style)));
  const kind = kindOf(editing.kind);
  $("#kind-value").classList.toggle("is-unset", !kind);
  if (kind) $("#kind-value").innerHTML = kindIcon(kind.id) + kind.label;
  else $("#kind-value").textContent = "Pick one";
  const isExtra = kind?.slot === null;
  const seasons = isExtra ? [] : seasonsOf(editing);
  for (const button of document.querySelectorAll("#item-seasons button")) {
    button.disabled = isExtra;
    button.setAttribute("aria-pressed", String(seasons.includes(button.dataset.season)));
  }
  $("#seasons-hint").textContent = isExtra ? "Not used for this type"
    : seasons.length ? "When you’d wear it"
    : editing.kind ? "Pick one to use it in outfits" : "Filled in when you pick a type";
  const named = editing.color ? colourName(editing.color) : "colour";
  $("#item-colour").value = editing.color || "#888888";
  for (const square of document.querySelectorAll(".is-colour")) square.style.background = editing.color || "none";
  for (const label of document.querySelectorAll(".colour-name")) label.textContent = capital(named);
  $("#tint-start").setAttribute("aria-label", `${capital(named)}. Change the colour`);
};

$("#item-kinds").append(...KINDS.map((kind) => {
  const button = h("button", { type: "button", onclick: () => { editing.kind = kind.id; showMessage(""); drawChoices(); foldSoon("kind"); } },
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

// The logos: the picked ones first, then brands already in the closet, narrowed by what's typed.
const MOST_EACH = 10; // brands or links of one piece
const offeredBrands = (typed = "") => brandsFor([...closet.items, ...closet.wants].flatMap(({ brands }) => brands).concat(editing.brands), typed);
const hasBrand = (key) => editing.brands.some((brand) => brandKey(brand) === key);
const toggleBrand = (label) => {
  const key = brandKey(label);
  if (!hasBrand(key) && editing.brands.length === MOST_EACH) { showMessage(`A piece can have up to ${MOST_EACH} brands.`); return; }
  editing.brands = hasBrand(key) ? editing.brands.filter((brand) => brandKey(brand) !== key) : [...editing.brands, label];
  showMessage("");
  // What was typed has done its work. Otherwise everything stays where it is, to pick another.
  if (brandInput.value) { brandInput.value = ""; drawBrands(); } else markBrands();
};
/** The brand that was typed: one in the list, the only one left in it, or a new one. */
const typedBrand = () => {
  const typed = brandInput.value.trim();
  const found = offeredBrands(typed);
  return { label: (found.find(({ key }) => key === brandKey(typed)) || (found.length === 1 && found[0]))?.label || typed, isSure: found.length < 2 || found.some(({ key }) => key === brandKey(typed)) };
};
const drawBrands = () => {
  const typed = brandInput.value.trim();
  const found = offeredBrands(typed);
  const buttons = [...found.filter(({ key }) => hasBrand(key)), ...found.filter(({ key }) => !hasBrand(key))].map(({ key, label }) => {
    const button = h("button", { type: "button", ariaLabel: label, title: label, onclick: () => toggleBrand(label) }, brandMark(label, 1.3));
    button.dataset.key = key;
    return button;
  });
  if (typed && !found.some(({ key }) => key === brandKey(typed))) buttons.push(h("button", { type: "button", textContent: `Add “${typed}”`, onclick: () => toggleBrand(typed) }));
  $("#item-brands").replaceChildren(...buttons);
  $("#item-brands").scrollTop = 0;
  markBrands();
};
const markBrands = () => {
  for (const button of $("#item-brands").children) if (button.dataset.key) button.setAttribute("aria-pressed", String(hasBrand(button.dataset.key)));
  const { brands } = editing;
  $("#brand-value").classList.toggle("is-unset", !brands.length);
  $("#brand-value").replaceChildren(...(brands.length ? brands.map((brand) => brandMark(brand, 1.2)) : ["Optional"]));
};
brandInput.addEventListener("input", drawBrands);
brandInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  if (!brandInput.value.trim()) { openFold(); $("#brand-row").focus({ preventScroll: true }); return; }
  const { label, isSure } = typedBrand();
  if (isSure && !hasBrand(brandKey(label))) toggleBrand(label); else if (isSure) { brandInput.value = ""; drawBrands(); }
});
// A new piece needs a type next, so Done on the keyboard goes there.
nameInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || editing.kind || !nameInput.value.trim()) return;
  event.preventDefault();
  nameInput.blur();
  openFold("kind");
});

/* Its links, each in a row, with an empty one after them for the next. */
const linkInputs = () => [...linkBox.querySelectorAll("input")];
let linkRows = 0;
const linkRow = (value = "") => {
  const id = `item-link-${linkRows += 1}`;
  const input = h("input", { id, value, inputMode: "url", enterKeyHint: "done", autocapitalize: "off", spellcheck: false });
  input.setAttribute("autocorrect", "off");
  input.addEventListener("input", () => { showMessage(""); drawLinks(); });
  return h("div", { className: "row" }, h("label", { htmlFor: id }), input, shopAnchor("", { textContent: "Open" }));
};
const drawLinks = () => {
  const isEmpty = (input) => input && !input.value.trim();
  while (linkInputs().length > 1 && linkInputs().slice(-2).every(isEmpty)) linkBox.lastChild.remove();
  if (!isEmpty(linkInputs().at(-1)) && linkInputs().length < MOST_EACH) linkBox.append(linkRow());
  linkInputs().forEach((input, index) => {
    const [label, , open] = input.parentElement.children;
    const link = shopLink(input.value);
    setText(label, index ? `Link ${index + 1}` : "Link");
    input.placeholder = index ? "Paste another shop’s page" : "Paste the shop’s page";
    open.hidden = !link;
    if (link) Object.assign(open, { href: link, ariaLabel: `Open ${shopOf(link)}` });
  });
};

/** What would be lost by closing, as text to compare. */
const filledIn = () => JSON.stringify([nameInput.value, brandInput.value, editing.brands, linkInputs().map(({ value }) => value).filter(Boolean), editing.image, editing.preview, editing.kind, editing.color, editing.styles, editing.seasons]);

const openSheet = () => showSheet(dialog);

/** Closes without saving. Anything filled in can be brought back. */
const leaveSheet = () => {
  const current = editing;
  const isLost = filledIn() !== current.opened;
  stopCrop();
  stopTint();
  dialog.close();
  if (isLost) showToast("Closed without saving", "Keep editing", () => { if (editing === current && !dialog.open) openSheet(); });
};

/** The add and edit sheet: for a piece, for a new one, or for a suggested one to put on the Missing list. */
const openEntry = (entry = null, { tagging = false, idea = null } = {}) => {
  stopCrop();
  stopTint();
  picker.close();
  colours.close();
  forget(editing?.preview);
  forget(editing?.tint?.plain.preview);
  if (!entry && !idea && tab === "outfits") openTab("items");
  editing = { entry, key: idea || tab === "wants" ? "wants" : "items", image: entry?.image || null, picture: null, preview: "", original: null, crop: WHOLE, kind: (entry || idea)?.kind || null, color: (entry || idea)?.color || null, styles: entry ? [...(entry.styles || [])] : style ? [style] : [], seasons: entry?.seasons ?? null, brands: [...(entry?.brands || [])], tagging };
  const left = tagging ? toTag().length : 0;
  $("#item-heading").textContent = tagging ? `Pick a style${left > 1 ? ` (${left} left)` : ""}` : entry ? "Edit" : editing.key === "items" ? "Add to clothes" : "Add to missing";
  $("#paste-help").textContent = onPhone
    ? "Hold down on a picture online, tap Copy, then tap here."
    : `Right-click a picture online, choose Copy image, then press ${pasteKeys}.`;
  $("#item-remove").hidden = !entry || tagging;
  $("#item-skip").hidden = !tagging;
  nameInput.value = (entry || idea)?.name || "";
  brandInput.value = "";
  // Only for what's still to buy, and they stay with a piece that had any.
  linkBox.replaceChildren(...(entry?.links || []).map(linkRow));
  linkBox.hidden = !entry?.links.length && (entry ? listOf(entry) : editing.key) !== "wants";
  drawLinks();
  showMessage("");
  drawPicture();
  drawChoices();
  drawBrands();
  openFold(editing.kind || entry ? "" : "kind", { reveal: false }); // the picture comes first
  editing.opened = filledIn();
  openSheet();
  $("#item-form").scrollTop = 0;
  if (tagging) $("#item-seasons").scrollIntoView({ block: "nearest" });
};

const usePicture = async (blob) => {
  if (!dialog.open) openEntry();
  const current = editing;
  stopCrop();
  stopTint();
  try {
    const picture = await shrink(blob);
    const preview = URL.createObjectURL(picture);
    const color = await pictureColour(preview);
    if (editing !== current) { forget(preview); return; }
    forget(current.preview);
    forget(current.tint?.plain.preview);
    Object.assign(current, { picture, preview, original: blob, crop: WHOLE, color: color || current.color, tint: null });
    showMessage("");
    drawPicture();
    drawChoices();
    nameInput.focus();
  } catch {
    showMessage("That picture could not be read. Try another one.");
  }
};

/* ---------- cropping ---------- */

const cropBox = $("#crop-box");
let cropping = null; // the box while cropping, or null

let drag = null; // { id, box, grip, from } from where a drag began

const drawCrop = () => {
  for (const [side, value] of Object.entries({ left: cropping.x, top: cropping.y, width: cropping.width, height: cropping.height })) cropBox.style[side] = `${value * 100}%`;
};

function stopCrop() {
  if (!cropping) return;
  cropping = null;
  drag = null;
  URL.revokeObjectURL($("#crop-image").src);
  $("#crop-image").removeAttribute("src");
  $("#item-form").classList.remove("is-cropping");
}

const startCrop = async () => {
  const current = editing;
  try {
    // A saved picture is fetched back. One pasted just now is still here in full.
    if (!current.original) {
      const response = await fetch(imageUrl(current.image), { credentials: "same-origin" });
      if (!response.ok) throw new Error();
      current.original = await response.blob();
    }
    if (editing !== current || cropping) return;
    $("#crop-image").src = URL.createObjectURL(current.original);
    cropping = { ...current.crop };
    await $("#crop-image").decode();
    if (editing !== current || !cropping) return;
    showMessage("");
    openFold();
    $(".crop-stage").style.setProperty("--ratio", $("#crop-image").naturalWidth / $("#crop-image").naturalHeight);
    drawCrop();
    $("#item-form").classList.add("is-cropping");
    cropBox.focus({ preventScroll: true });
    $("#item-form").scrollTop = 0;
  } catch {
    if (editing !== current) return;
    stopCrop();
    showMessage("That picture could not be opened for cropping.");
  }
};

const finishCrop = async () => {
  if (!cropping) return;
  const current = editing;
  const crop = isWhole(cropping) ? WHOLE : cropping;
  const isSame = Object.keys(WHOLE).every((key) => crop[key] === current.crop[key]);
  if (isSame) { stopCrop(); return; }
  const shown = current.preview || imageUrl(current.image);
  const picture = await shrink(current.original, crop);
  const preview = URL.createObjectURL(picture);
  // The colour follows the picture, unless it was changed by hand.
  const isOwn = current.color && current.color !== await pictureColour(shown);
  const color = isOwn ? null : await pictureColour(preview);
  if (editing !== current) { forget(preview); return; }
  forget(current.preview);
  forget(current.tint?.plain.preview);
  Object.assign(current, { picture, preview, crop, color: color || current.color, tint: null });
  stopCrop();
  drawPicture();
  drawChoices();
};

const inPicture = (event) => {
  const { left, top, width, height } = $("#crop-image").getBoundingClientRect();
  return { point: { x: (event.clientX - left) / width, y: (event.clientY - top) / height }, per: { x: 1 / width, y: 1 / height } };
};
const scaled = ({ x, y }, by) => ({ x: x * by, y: y * by });
const CURSORS = { "0,0": "move", "-1,-1": "nwse-resize", "1,1": "nwse-resize", "1,-1": "nesw-resize", "-1,1": "nesw-resize", "-1,0": "ew-resize", "1,0": "ew-resize", "0,-1": "ns-resize", "0,1": "ns-resize" };
const EDGE = 24; // pixels around an edge that take hold of it
const SMALLEST = 40; // pixels

$("#crop").addEventListener("pointerdown", (event) => {
  if (!cropping || drag || event.button) return;
  const { point, per } = inPicture(event);
  const grip = gripAt(cropping, point, scaled(per, EDGE));
  if (!grip) return;
  event.preventDefault();
  cropBox.focus({ preventScroll: true });
  $("#crop").setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, box: { ...cropping }, grip, from: point };
});
$("#crop").addEventListener("pointermove", (event) => {
  if (!cropping) return;
  const { point, per } = inPicture(event);
  if (!drag) { const grip = gripAt(cropping, point, scaled(per, EDGE)); $("#crop").style.cursor = grip ? CURSORS[`${grip.x},${grip.y}`] : ""; return; }
  if (event.pointerId !== drag.id) return;
  cropping = dragBox(drag.box, drag.grip, { x: point.x - drag.from.x, y: point.y - drag.from.y }, scaled(per, SMALLEST));
  drawCrop();
});
for (const type of ["pointerup", "pointercancel"]) $("#crop").addEventListener(type, (event) => { if (event.pointerId === drag?.id) drag = null; });

// Arrow keys move the box, and with Shift its bottom right corner.
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
cropBox.addEventListener("keydown", (event) => {
  const arrow = ARROWS[event.key];
  if (event.key === "Enter") { event.preventDefault(); $("#crop-done").click(); }
  if (!arrow) return;
  event.preventDefault();
  cropping = dragBox(cropping, event.shiftKey ? { x: 1, y: 1 } : { x: 0, y: 0 }, { x: arrow[0] * 0.02, y: arrow[1] * 0.02 }, { x: 0.1, y: 0.1 });
  drawCrop();
});

const UNCROPPED = "That picture could not be cropped. Try again.";
$("#crop-start").addEventListener("click", startCrop);
$("#crop-cancel").addEventListener("click", () => { stopCrop(); $("#crop-start").focus(); });
$("#crop-done").addEventListener("click", () => finishCrop().then(() => $("#crop-start").focus()).catch(() => showMessage(UNCROPPED)));

/* ---------- the colour of the clothes ---------- */

// Everything but the plain background takes the colour that's picked.
const PREVIEW_SIDE = 640; // enough to choose by; the picture itself is done in full at the end
const after = $("#tint-after");
let tinting = null; // { source, picture, color, to }: `to` is the new colour, and `color` the one before

let painting = 0;
/** Shows the new colour, at most once for each time the screen is drawn. */
const paint = () => {
  cancelAnimationFrame(painting);
  painting = requestAnimationFrame(() => {
    if (!tinting) return;
    const { picture, to } = tinting;
    const isNew = after.hidden;
    after.hidden = !to;
    if (!to) return;
    tintOn(after, picture, to);
    if (isNew) animate(after, { opacity: 0 }, { duration: 160, easing: "ease-out" });
  });
};
const tintOn = (canvas, picture, to) => {
  const { width, height, data } = picture;
  Object.assign(canvas, { width, height });
  canvas.getContext("2d").putImageData(new ImageData(recolour(picture, data, to), width, height), 0, 0);
};
const drawTint = () => {
  const { picture, color, to } = tinting;
  const shown = to || color;
  $("#tint-colour").style.background = shown || "none";
  setText($("#tint-name"), shown ? capital(colourName(shown)) : "No colour yet");
  setText($("#tint-help"), picture.backdrop ? "Pick a colour for the clothes. The background stays as it is." : "This background isn’t plain, so other things in the same colour can change too.");
  for (const button of $("#tints").children) button.setAttribute("aria-pressed", String(button.dataset.color === to));
  $("#tint-undo").disabled = !to;
  $("#tint-any").value = shown || "#888888";
  paint();
};
const tintTo = (color) => {
  tinting.to = color;
  drawTint();
};

function stopTint() {
  if (!tinting) return;
  tinting = null;
  after.hidden = true;
  after.width = after.height = 0;
  $("#tint-image").removeAttribute("src");
  $("#item-form").classList.remove("is-tinting");
}
const startTint = async () => {
  const current = editing;
  const { tint } = current;
  // One that was changed already starts from how it was, so changing it again loses nothing.
  const source = tint ? pictureOf({ ...tint.plain, image: current.image }) : shownPicture();
  const shown = shownPicture();
  try {
    const picture = await openPicture(source, PREVIEW_SIDE);
    $("#tint-image").src = source;
    await $("#tint-image").decode();
    if (editing !== current || tinting || cropping || shownPicture() !== shown) return;
    tinting = { source, picture, color: tint ? tint.plain.color : current.color, to: tint?.to || null };
    showMessage("");
    openFold();
    const { naturalWidth, naturalHeight } = $("#tint-image");
    $("#tint .crop-stage").style.setProperty("--ratio", naturalWidth / naturalHeight);
    $("#item-form").classList.add("is-tinting");
    drawTint();
    const on = $("#tints [aria-pressed='true']");
    $("#tints").scrollLeft = on ? on.offsetLeft - ($("#tints").clientWidth - on.offsetWidth) / 2 : 0;
    (on || $("#tints").firstChild).focus({ preventScroll: true });
    $("#item-form").scrollTop = 0;
    // The slow part is done once the view has faded in, so the first colour shows at once.
    setTimeout(() => { if (tinting?.picture === picture) study(picture); }, 250);
  } catch {
    if (editing !== current) return;
    stopTint();
    showMessage("That picture could not be opened. Try again.");
  }
};

/** Puts the picked colour on the piece and its picture. */
const finishTint = async () => {
  const done = $("#tint-done");
  if (!tinting || done.disabled) return;
  const current = editing;
  const { source, color, to } = tinting;
  const { tint } = current;
  if (to !== (tint?.to || null)) {
    const plain = tint?.plain || { picture: current.picture, preview: current.preview, original: current.original, crop: current.crop, color };
    if (to) {
      done.disabled = true;
      let picture;
      try {
        const canvas = h("canvas");
        tintOn(canvas, await openPicture(source, Math.max($("#tint-image").naturalWidth, $("#tint-image").naturalHeight)), to);
        picture = await encode(canvas);
      } finally {
        done.disabled = false;
      }
      if (editing !== current || !tinting) return; // closed or cancelled meanwhile
      if (tint) forget(current.preview);
      // Cropping it from here on cuts this one.
      Object.assign(current, { picture, preview: URL.createObjectURL(picture), original: picture, crop: WHOLE, color: to, tint: { to, plain } });
    } else {
      forget(current.preview);
      Object.assign(current, plain, { tint: null });
    }
  }
  stopTint();
  drawPicture();
  drawChoices();
};

$("#tints").append(...COLOURS.map(([name, color]) => {
  const button = h("button", { type: "button", title: capital(name), ariaLabel: capital(name), onclick: () => tintTo(color) });
  button.dataset.color = color;
  button.style.setProperty("--tint", color);
  return button;
}));
$("#tint-any").addEventListener("input", (event) => { if (tinting) tintTo(event.target.value); });
$("#tint-undo").addEventListener("click", () => { tintTo(null); $("#tints").firstChild.focus({ preventScroll: true }); });
const UNCOLOURED = "That colour could not be used. Try again.";
$("#tint-start").addEventListener("click", startTint);
$("#tint-cancel").addEventListener("click", () => { stopTint(); $("#tint-start").focus(); });
$("#tint-done").addEventListener("click", () => finishTint().then(() => $("#tint-start").focus()).catch(() => showMessage(UNCOLOURED)));

// ⌘V works anywhere on the page, whether or not the Add window is open.
/** A copied link: where a missing piece is sold, or a try at pasting its picture. */
const useLink = (text) => {
  if (!dialog.open) openEntry();
  const link = shopLink(text);
  if (!link || linkBox.hidden || isPictureLink(link)) { showMessage(LINK_HELP); return; }
  if (linkInputs().some(({ value }) => shopLink(value) === link)) { showMessage("That link is already there.", "good"); return; }
  const input = linkInputs().find(({ value }) => !value.trim());
  if (!input) { showMessage(`A piece can have up to ${MOST_EACH} links.`); return; }
  input.value = link;
  drawLinks();
  showMessage(editing.image || editing.preview ? "Link added." : "Link added. For the picture, copy the picture itself.", "good");
};
document.addEventListener("paste", (event) => {
  if (!closet || app.hidden) return;
  const picture = [...event.clipboardData.files].find((file) => file.type.startsWith("image/"));
  const text = event.clipboardData.getData("text/plain").trim();
  if (picture) {
    event.preventDefault();
    usePicture(picture);
  } else if (!linkBox.contains(event.target) && /^https?:\/\/\S+$/.test(text)) {
    event.preventDefault();
    useLink(text);
  }
});

$("#paste-image").addEventListener("load", ({ target }) => evenOut(target).catch(() => {}));
$("#paste-button").addEventListener("click", async () => {
  if (!navigator.clipboard?.read) { showMessage(onPhone ? "This browser can’t paste pictures. Choose a photo instead." : `Press ${pasteKeys} to paste.`); return; }
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((name) => name.startsWith("image/"));
      if (type) { await usePicture(await item.getType(type)); return; }
      const text = item.types.includes("text/plain") ? (await (await item.getType("text/plain")).text()).trim() : "";
      if (/^https?:\/\/\S+$/.test(text)) { useLink(text); return; }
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
  if (!editing.kind) { showMessage("Pick what it is."); openFold("kind"); return; }
  if (editing.tagging && !editing.styles.length) { showMessage("Pick a style, or skip it."); return; }
  const filled = linkInputs().filter(({ value }) => value.trim());
  const wrong = filled.find(({ value }) => !shopLink(value));
  if (wrong) { showMessage("That link doesn’t look right. Copy it from the shop’s page."); wrong.focus(); return; }
  const links = [...new Set(filled.map(({ value }) => shopLink(value)))];
  // One that was typed but not picked yet counts too.
  if (brandInput.value.trim()) {
    const { label } = typedBrand();
    if (hasBrand(brandKey(label))) brandInput.value = ""; else toggleBrand(label);
    if (brandInput.value) return; // there were too many
  }
  const current = editing;
  const button = $("#item-save");
  button.disabled = true;
  button.classList.add("is-busy");
  try {
    await finishTint().catch(() => { throw new Error(UNCOLOURED); });
    if (cropping) await finishCrop().catch(() => { throw new Error(UNCROPPED); });
    if (current.picture) {
      current.image = (await request("closet/images", { method: "POST", body: current.picture })).image;
      current.picture = null;
    }
    const next = { id: current.entry?.id || crypto.randomUUID(), name, image: current.image, kind: current.kind, color: current.color, brands: current.brands, styles: current.styles, seasons: current.seasons, links };
    const key = current.entry ? listOf(current.entry) : current.key;
    if (current.entry && key) closet[key] = closet[key].map((entry) => (entry.id === next.id ? next : entry));
    else closet[key || current.key].unshift(next);
    if (editing === current) dialog.close();
    changed();
    if (current.tagging) tagNext();
    else if (tab === "outfits") { if (!current.entry) showToast(`Added ${name} to Missing`); }
    else if (!current.entry) cards.get(next.id)?.node.scrollIntoView({ block: "center", behavior: stillness.matches ? "instant" : "smooth" });
  } catch (error) {
    if (error.status === 401) { reopen = true; showLogin(EXPIRED); }
    else showMessage(error.message);
  } finally {
    button.disabled = false;
    button.classList.remove("is-busy");
  }
});

$("#item-close").addEventListener("click", leaveSheet);
setUpSheet(dialog, { leave: leaveSheet, escape: () => {
  if (cropping) { stopCrop(); $("#crop-start").focus(); } else if (tinting) { stopTint(); $("#tint-start").focus(); } else leaveSheet();
} });
$("#item-remove").addEventListener("click", () => { dialog.close(); remove(editing.entry); });
$("#item-skip").addEventListener("click", () => { skipped.add(editing.entry.id); dialog.close(); tagNext(); });

$("#main-action").addEventListener("click", () => { if ($("#main-action").dataset.does === "shuffle") shuffle(); else openEntry(); });
for (const button of document.querySelectorAll("#tabs button")) {
  const label = button.querySelector("span");
  label.dataset.text = label.textContent;
  button.addEventListener("click", () => openTab(button.dataset.tab));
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
  openedSheet()?.close();
  showView(loginView);
  $("#login-status").textContent = message;
  $("#login-status").dataset.state = message ? "error" : "";
  $($("#email").value ? "#password" : "#email").focus();
}

/** A saved piece as it is now. It used to have one `brand` and one `link`. */
const upToDate = ({ brand, link, brands, links, ...entry }) => ({ ...entry, brands: brands || [brand].filter(Boolean), links: links || [link].filter(Boolean) });
const adopt = (saved) => { closet = { items: (saved?.items || []).map(upToDate), wants: (saved?.wants || []).map(upToDate), notes: saved?.notes || {} }; };

const load = async () => {
  const { closet: saved } = await request("closet");
  if (!closet || !dirty) adopt(saved); // unsaved edits on this page win
  showView(app);
  render();
  save();
  fillColours();
  if (reopen) { reopen = false; showMessage(""); openSheet(); }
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
  const busy = () => document.hidden || !closet || app.hidden || dirty || saving || openedSheet();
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
