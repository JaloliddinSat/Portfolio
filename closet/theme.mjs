// The site's theme switch and blinking >_ favicon, matching the main page
// (index.html and initThemeToggle in script.js). The choice is shared through
// localStorage "site-theme".
const root = document.documentElement;
const toggle = document.querySelector("#theme-toggle");
const link = document.querySelector("#favicon");
const chrome = document.querySelector("#theme-color"); // the browser's own bars on a phone
const stillness = matchMedia("(prefers-reduced-motion: reduce)");
const FADE_MS = 320; // keep in sync with html.theme-fading in closet.css

const icons = {
  dark: ["/assets/favicon.svg?v=2", "/assets/favicon-off.svg?v=2"],
  light: ["/assets/favicon-light.svg?v=2", "/assets/favicon-light-off.svg?v=2"],
};
let lit = true;
let blink = null;
let fade = null;

const isLight = () => root.dataset.theme === "light";

const paint = () => {
  const href = icons[isLight() ? "light" : "dark"][lit ? 0 : 1];
  if (link.getAttribute("href") !== href) link.href = href;
};

// Hidden tabs and reduced motion keep the still icon.
const sync = () => {
  clearInterval(blink);
  lit = true;
  if (!document.hidden && !stillness.matches) blink = setInterval(() => { lit = !lit; paint(); }, 530);
  paint();
};

const label = () => {
  const next = isLight() ? "dark" : "light";
  toggle.setAttribute("aria-label", `Switch to ${next} theme`);
  toggle.title = `${next[0].toUpperCase()}${next.slice(1)} theme`;
};

toggle.addEventListener("click", () => {
  const next = isLight() ? "dark" : "light";
  if (!stillness.matches) {
    root.classList.add("theme-fading");
    clearTimeout(fade);
    fade = setTimeout(() => root.classList.remove("theme-fading"), FADE_MS + 60);
  }
  root.dataset.theme = next;
  try { localStorage.setItem("site-theme", next); } catch { /* the choice lasts until the page closes */ }
  chrome.content = getComputedStyle(root).getPropertyValue("--bg").trim();
  label();
  paint();
});

for (const src of [icons.dark[1], ...icons.light]) new Image().src = src;
document.addEventListener("visibilitychange", sync);
stillness.addEventListener?.("change", sync);
label();
sync();
