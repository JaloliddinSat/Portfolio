// The site's theme switch, as on the main page (initThemeToggle in script.js), and
// the closet's own tab icon in each theme. The choice is shared through
// localStorage "site-theme".
const root = document.documentElement;
const toggle = document.querySelector("#theme-toggle");
const link = document.querySelector("#favicon");
const chrome = document.querySelector("#theme-color"); // the browser's own bars on a phone
const stillness = matchMedia("(prefers-reduced-motion: reduce)");
const FADE_MS = 320; // keep in sync with html.theme-fading in closet.css

const icons = { dark: "/closet/favicon.svg?v=1", light: "/closet/favicon-light.svg?v=1" };
let fade = null;

const isLight = () => root.dataset.theme === "light";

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
  link.href = icons[next];
  label();
});

new Image().src = icons[isLight() ? "dark" : "light"]; // ready for the switch
label();
