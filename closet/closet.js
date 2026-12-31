const $ = (selector) => document.querySelector(selector);
const app = $("#app");
const authShell = $("#auth-shell");
const loadingView = $("#loading-view");
const loginView = $("#login-view");
const saveStatus = $("#save-status");
const dialog = $("#item-dialog");
const nameInput = $("#item-name");
const itemMessage = $("#item-message");

const MAX_PICTURE_SIDE = 900;
const onPhone = matchMedia("(hover: none)").matches;
const pasteKeys = /Mac/.test(navigator.platform) ? "⌘V" : "Ctrl+V";

let closet = null; // { items, wants }, each entry { id, name, image }
let tab = "items";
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

const card = (entry) => h("li", {},
  h("button", { type: "button", className: "card", onclick: () => openEntry(entry) },
    entry.image
      ? h("span", { className: "photo" }, h("img", { src: imageUrl(entry.image), alt: "", loading: "lazy" }))
      : h("span", { className: "photo is-blank", textContent: "No picture" }),
    h("span", { className: "card-name", textContent: entry.name })),
  tab === "wants" ? h("button", { type: "button", className: "quiet-button", textContent: "Got it", ariaLabel: `Got it: ${entry.name}`, onclick: () => gotIt(entry) }) : null);

const render = () => {
  $("#items-count").textContent = closet.items.length || "";
  $("#wants-count").textContent = closet.wants.length || "";
  for (const button of document.querySelectorAll(".tabs button")) button.setAttribute("aria-pressed", String(button.dataset.tab === tab));
  $("#grid").replaceChildren(...closet[tab].map(card));
  $("#empty").hidden = closet[tab].length > 0;
  $("#empty").textContent = tab === "items"
    ? "Nothing here yet. Copy a picture of something you own, then add it."
    : "Nothing missing. Add things you still want to buy.";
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

const LINK_HELP = "That copied a link, not the picture. Go back and choose Copy image.";
const NO_PICTURE = "There’s no picture copied yet. Copy one, then paste it here.";

/* ---------- add and edit ---------- */

let editing = null; // { entry (null when adding), key, image, picture, preview }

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

const openEntry = (entry = null) => {
  if (editing?.preview) URL.revokeObjectURL(editing.preview);
  editing = { entry, key: tab, image: entry?.image || null, picture: null, preview: "" };
  $("#item-heading").textContent = entry ? "Edit" : tab === "items" ? "Add to my clothes" : "Add to missing";
  $("#paste-help").textContent = onPhone
    ? "Hold down on a picture online, tap Copy, then tap here."
    : `Right-click a picture online, choose Copy image, then press ${pasteKeys}.`;
  $("#item-remove").hidden = !entry;
  nameInput.value = entry?.name || "";
  showMessage("");
  drawPicture();
  dialog.showModal();
};

const usePicture = async (blob) => {
  if (!dialog.open) openEntry();
  const current = editing;
  try {
    const picture = await shrink(blob);
    if (editing !== current) return;
    if (current.preview) URL.revokeObjectURL(current.preview);
    current.picture = picture;
    current.preview = URL.createObjectURL(picture);
    showMessage("");
    drawPicture();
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
  const current = editing;
  const button = $("#item-save");
  button.disabled = true;
  try {
    if (current.picture) {
      showMessage("Saving the picture…", "");
      current.image = (await request("closet/images", { method: "POST", body: current.picture })).image;
      current.picture = null;
    }
    const next = { id: current.entry?.id || crypto.randomUUID(), name, image: current.image };
    const key = current.entry ? listOf(current.entry) : current.key;
    if (current.entry && key) closet[key] = closet[key].map((entry) => (entry.id === next.id ? next : entry));
    else closet[key || current.key].unshift(next);
    if (editing === current) dialog.close();
    changed();
  } catch (error) {
    if (error.status === 401) { reopen = true; showLogin(EXPIRED); }
    else showMessage(error.message);
  } finally {
    button.disabled = false;
  }
});

$("#add-button").addEventListener("click", () => openEntry());
$("#item-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
$("#item-remove").addEventListener("click", () => { dialog.close(); remove(editing.entry); });
for (const button of document.querySelectorAll(".tabs button")) {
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
