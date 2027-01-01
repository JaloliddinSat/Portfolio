import { COURSE_TITLES, DEFAULT_MAJORS, MAJORS, MATH_SUBJECTS } from "./programs.mjs";
import {
  SEASONS, computeAverages, currentTermKey, evaluatePlan, nextTerm, normalizeCode, parseCode, plannedCodes, prereqGaps, sortTerms, termKey, termState,
} from "./plan-engine.mjs";

const $ = (selector) => document.querySelector(selector);
const loadingView = $("#loading-view");
const loginView = $("#login-view");
const authShell = $("#auth-shell");
const app = $("#app");
const timeline = $("#timeline");
const checklist = $("#checklist");
const overview = $("#overview");
const saveStatus = $("#save-status");
const undoButton = $("#undo-button");
const toast = $("#toast");
const addDialog = $("#add-dialog");
const courseDialog = $("#course-dialog");
const gradesDialog = $("#grades-dialog");

const STATUS_LABEL = { met: "Completed", progress: "In progress", planned: "Planned", missing: "Missing", info: "Note" };
const TYPE_LABEL = { study: "Study", work: "Work", off: "Off" };
const TYPE_NAME = { study: "Study term", work: "Work term", off: "Off term" };
const STATE_LABEL = { done: "Done", current: "Now", future: "Upcoming" };
const SEASON_COLUMNS = ["F", "W", "S"];
const MAX_STUDY_COURSES = 12;
const MAX_WORK_COURSES = 1;
const CATALOG = Object.keys(COURSE_TITLES);

let plan = null;
let result = null;
let history = [];
let saveTimer = null;
let saving = false;
let saveQueued = false;
let dirty = false;
let editingCourse = null;
let courseTargetTerm = null;
let addTermId = null;
const expandedChoices = new Set();
const collapsed = new Set(JSON.parse(localStorage.getItem("course-plan-collapsed") || "[]"));

/* ---------- small helpers ---------- */

const h = (tag, attrs = {}, ...children) => {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") element.className = value;
    else if (key === "dataset") Object.assign(element.dataset, value);
    else if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else if (value === true) element.setAttribute(key, "");
    else element.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
};

const chevron = () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("chevron");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M3 4.5 6 7.5 9 4.5");
  svg.append(path);
  return svg;
};

const uid = (prefix) => `${prefix}${Math.random().toString(36).slice(2, 10)}`;
const titleFor = (code) => COURSE_TITLES[code] || "";
const termName = (term) => `${SEASONS[term.season]} ${term.year}`;
const termTitle = (term) => term.label || TYPE_NAME[term.type];
const capacity = (term) => (term.type === "work" ? MAX_WORK_COURSES : MAX_STUDY_COURSES);
const isFull = (term) => term.courses.length >= capacity(term);
const findTerm = (id) => plan.terms.find((term) => term.id === id);
const findCourse = (id) => {
  for (const term of plan.terms) {
    const course = term.courses.find((item) => item.id === id);
    if (course) return { term, course };
  }
  return null;
};
const resolve = (value) => (typeof value === "function" ? value() : value);

/* ---------- toast ---------- */

let toastTimer = null;
const showToast = (message, { undo = false } = {}) => {
  $("#toast-text").textContent = message;
  $("#toast-undo").hidden = !undo;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, undo ? 5000 : 3000);
};
$("#toast-undo").addEventListener("click", () => { toast.hidden = true; undo(); });

/* ---------- menus (in place of native selects) ---------- */

let openMenu = null;

const closeMenu = () => {
  if (!openMenu) return;
  const { pop, trigger } = openMenu;
  openMenu = null;
  try { pop.hidePopover?.(); } catch (_) {}
  pop.remove();
  trigger.setAttribute("aria-expanded", "false");
};

const positionMenu = (pop, trigger) => {
  const rect = trigger.getBoundingClientRect();
  pop.style.minWidth = `${Math.max(rect.width, 180)}px`;
  const width = pop.offsetWidth;
  const height = pop.offsetHeight;
  let top = rect.bottom + 6;
  if (top + height > innerHeight - 8 && rect.top - height - 6 > 8) top = rect.top - height - 6;
  const left = Math.max(8, Math.min(rect.left, innerWidth - width - 8));
  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;
};

const openMenuFor = (trigger, config) => {
  if (openMenu?.trigger === trigger) { closeMenu(); return; }
  closeMenu();
  const multi = Boolean(config.multi);
  const values = multi ? resolve(config.values) : null;
  const current = multi ? null : resolve(config.value);
  const pop = h("div", { class: "menu-pop", role: multi ? "menu" : "listbox", popover: "manual" });
  if (config.header) pop.append(h("p", { class: "menu-header" }, config.header));
  const items = resolve(config.options).map((option) => {
    if (option.separator) return h("hr", { class: "menu-separator" });
    const selected = multi ? values.includes(option.value) : option.value === current;
    const item = h("button", {
      type: "button",
      class: `menu-item${option.danger ? " is-danger" : ""}`,
      role: multi ? "menuitemcheckbox" : "option",
      "aria-checked": multi ? String(selected) : null,
      "aria-selected": multi ? null : String(selected),
      disabled: option.disabled,
    },
    config.checks === false ? null : h("span", { class: "menu-check", "aria-hidden": "true" }),
    h("span", { class: "menu-text" },
      h("span", { class: "menu-label" }, option.label),
      option.hint ? h("span", { class: "menu-hint" }, option.hint) : null,
    ));
    item.addEventListener("click", () => {
      if (multi) {
        item.setAttribute("aria-checked", String(item.getAttribute("aria-checked") !== "true"));
        config.onSelect(option.value);
      } else {
        closeMenu();
        config.onSelect(option.value);
      }
    });
    return item;
  });
  pop.append(...items);
  pop.addEventListener("keydown", (event) => {
    const enabled = [...pop.querySelectorAll(".menu-item:not(:disabled)")];
    const index = enabled.indexOf(document.activeElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? (index + 1) % enabled.length : (index - 1 + enabled.length) % enabled.length;
      enabled[next]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      event.stopPropagation();
      closeMenu();
      trigger.focus();
    }
  });
  (trigger.closest("dialog") || document.body).append(pop);
  try { pop.showPopover?.(); } catch (_) {}
  positionMenu(pop, trigger);
  openMenu = { pop, trigger };
  trigger.setAttribute("aria-expanded", "true");
  (pop.querySelector('[aria-selected="true"]:not(:disabled)') || pop.querySelector(".menu-item:not(:disabled)"))?.focus({ preventScroll: true });
};

const menuButton = ({ label, className = "", ariaLabel, ...config }) => {
  const button = h("button", {
    type: "button", class: `menu-button ${className}`, "aria-haspopup": "true", "aria-expanded": "false", "aria-label": ariaLabel,
  }, h("span", { class: "menu-button-label" }, label), config.noChevron ? null : chevron());
  button.addEventListener("click", () => openMenuFor(button, config));
  button.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && !openMenu) { event.preventDefault(); openMenuFor(button, config); }
  });
  return button;
};

document.addEventListener("pointerdown", (event) => {
  if (openMenu && !openMenu.pop.contains(event.target) && !openMenu.trigger.contains(event.target)) closeMenu();
}, true);
window.addEventListener("scroll", (event) => {
  if (openMenu && !openMenu.pop.contains(event.target)) closeMenu();
}, true);
window.addEventListener("resize", closeMenu);

/* ---------- server ---------- */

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

const setSaveStatus = (text, state = "") => {
  saveStatus.textContent = text;
  saveStatus.dataset.state = state;
};

const scheduleSave = () => {
  dirty = true;
  setSaveStatus("Unsaved");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 700);
};

const save = async () => {
  if (saving) { saveQueued = true; return; }
  saving = true;
  dirty = false;
  setSaveStatus("Saving…");
  try {
    await request("courses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan) });
    setSaveStatus(dirty ? "Unsaved" : "Saved", dirty ? "" : "success");
  } catch (error) {
    dirty = true;
    if (error.status === 401) showLogin("Your session expired. Sign in again; your changes are kept on this page.");
    else { setSaveStatus("Not saved", "error"); showToast(error.message); }
  } finally {
    saving = false;
    if (saveQueued) { saveQueued = false; save(); }
  }
};

/* ---------- plan state ---------- */

// With nothing saved yet, start from Sequence 3 (from Fall 2025) with empty terms.
const starterPlan = () => {
  const sequence = ["1A", "1B", "Off", "2A", "WT1", "2B", "WT2", "3A", "WT3", "3B", "WT4", "4A", "WT5", "WT6", "4B"];
  let when = { season: "F", year: 2025 };
  const terms = sequence.map((label) => {
    const term = { id: uid("t"), label, ...when, note: "", courses: [], type: label === "Off" ? "off" : label.startsWith("WT") ? "work" : "study" };
    when = nextTerm(when);
    return term;
  });
  return { version: 1, majors: [...DEFAULT_MAJORS], terms };
};

const commit = (mutate, message, options = {}) => {
  history.push(JSON.stringify(plan));
  if (history.length > 60) history.shift();
  mutate();
  plan.terms = sortTerms(plan.terms);
  undoButton.disabled = false;
  render();
  scheduleSave();
  if (message) showToast(message, { undo: options.undo ?? true });
};

const undo = () => {
  const previous = history.pop();
  if (!previous) return;
  plan = JSON.parse(previous);
  undoButton.disabled = !history.length;
  render();
  if (addDialog.open) renderAddDialog();
  scheduleSave();
  showToast("Undone");
};

/* ---------- mutations ---------- */

const fullMessage = (term) => (term.type === "work"
  ? `${termTitle(term)} already has its one course. Work terms hold one course.`
  : `${termTitle(term)} already has ${MAX_STUDY_COURSES} courses.`);

const addCourse = (termId, rawCode) => {
  const term = findTerm(termId);
  const value = String(rawCode || "").trim();
  if (!term || !value) return false;
  if (isFull(term)) { showToast(fullMessage(term)); return false; }
  const code = normalizeCode(value) || value.slice(0, 40);
  commit(() => { term.courses.push({ id: uid("c"), code, grade: null }); }, `Added ${code} to ${termTitle(term)}`);
  return true;
};

const dropCourse = (courseId) => {
  const found = findCourse(courseId);
  if (!found) return;
  commit(() => { found.term.courses = found.term.courses.filter((course) => course.id !== courseId); }, `Dropped ${found.course.code}`);
};

const moveCourse = (courseId, termId) => {
  const found = findCourse(courseId);
  const target = findTerm(termId);
  if (!found || !target || found.term.id === termId) return;
  if (isFull(target)) { showToast(fullMessage(target)); return; }
  commit(() => {
    found.term.courses = found.term.courses.filter((course) => course.id !== courseId);
    target.courses.push(found.course);
  }, `Moved ${found.course.code} to ${termTitle(target)}`);
};

const setTermType = (term, type) => {
  if (type === term.type) return;
  if (type === "work" && term.courses.length > MAX_WORK_COURSES) {
    showToast(`Work terms hold one course. Move all but one course out of ${termTitle(term)} first.`);
    return;
  }
  commit(() => { term.type = type; });
};

const addTerm = (season, year) => {
  if (plan.terms.some((term) => term.season === season && term.year === year)) return;
  commit(() => { plan.terms.push({ id: uid("t"), label: "", season, year, type: "study", note: "", courses: [] }); }, `Added ${SEASONS[season]} ${year}`);
};

const removeTerm = (termId) => {
  const term = findTerm(termId);
  if (!term) return;
  commit(() => { plan.terms = plan.terms.filter((item) => item.id !== termId); }, `Removed ${termTitle(term)}, ${termName(term)}`);
};

/* ---------- rendering ---------- */

const allPrograms = () => [...result.majors, result.degree, result.coop];

const render = () => {
  result = evaluatePlan(plan);
  renderOverview();
  renderTimeline();
  renderChecklist();
};

const majorsLabel = () => {
  const names = MAJORS.filter((major) => plan.majors.includes(major.id)).map((major) => major.name);
  return names.length ? names.join(" + ") : "Choose majors";
};

const renderOverview = () => {
  const units = result.degree.items.find((item) => item.req.id === "units").units;
  const total = 20;
  const pct = (value) => `${Math.min(100, (value / total) * 100)}%`;

  const majorsControl = menuButton({
    label: majorsLabel(),
    className: "majors-button",
    ariaLabel: "Choose majors",
    multi: true,
    header: "Majors to check",
    values: () => plan.majors,
    options: MAJORS.map((major) => ({ value: major.id, label: major.name })),
    onSelect: (id) => commit(() => {
      plan.majors = plan.majors.includes(id) ? plan.majors.filter((item) => item !== id) : [...plan.majors, id];
    }),
  });

  const unitsCard = h("div", { class: "stat-card units-card" },
    h("p", { class: "stat-name" }, "Units"),
    h("p", { class: "stat-value" }, h("strong", {}, units.done.toFixed(1)), h("span", {}, ` / ${total}`)),
    h("div", { class: "units-bar", role: "img", "aria-label": `${units.done} done, ${units.current} in progress, ${units.future} planned of ${total}` },
      h("span", { class: "seg done", style: `width:${pct(units.done)}` }),
      h("span", { class: "seg current", style: `width:${pct(units.current)}` }),
      h("span", { class: "seg future", style: `width:${pct(units.future)}` }),
    ),
    h("p", { class: "stat-caption" }, `${units.current.toFixed(1)} in progress · ${units.future.toFixed(1)} planned`),
  );

  const programCards = allPrograms().map(({ program, items, counts }) => {
    const graded = items.filter((item) => item.status !== "info");
    const caption = counts.missing
      ? h("span", { class: "is-missing" }, `${counts.missing} not covered yet`)
      : counts.planned || counts.progress ? "Covered by your plan" : "Complete";
    return h("button", {
      type: "button", class: "stat-card program-card", onclick: () => revealProgram(program.id),
      title: `Show ${program.name} requirements`,
    },
    h("p", { class: "stat-name" }, program.name),
    h("p", { class: "stat-value" }, h("strong", {}, counts.met), h("span", {}, ` / ${graded.length} done`)),
    h("div", { class: "req-bar", "aria-hidden": "true" }, graded.map((item) => h("span", { dataset: { status: item.status } }))),
    h("p", { class: "stat-caption" }, caption));
  });

  const nowKey = currentTermKey();
  const strip = h("ol", { class: "term-strip", "aria-label": "Jump to a term" }, plan.terms.map((term) => {
    const state = termState(term);
    return h("li", {}, h("button", {
      type: "button", class: "strip-term", dataset: { type: term.type, state },
      title: `${termTitle(term)} · ${termName(term)} · ${term.courses.length} course(s)`,
      onclick: () => revealTerm(term.id),
    },
    h("span", { class: "strip-label" }, term.label || TYPE_LABEL[term.type]),
    h("span", { class: "strip-count" }, term.type === "off" ? "—" : term.courses.length),
    termKey(term) === nowKey ? h("span", { class: "strip-now" }, "now") : null));
  }));

  overview.replaceChildren(
    h("div", { class: "overview-head" },
      h("div", { class: "majors-group" },
        h("span", { class: "overview-label" }, "Majors"),
        majorsControl,
      ),
      renderAverages(),
    ),
    h("div", { class: "stat-row" }, unitsCard, programCards),
    strip,
  );
};

const formatAverage = (value) => (value ? value.avg.toFixed(1) : "—");

const averageChips = (averages, { compact = false, all = true } = {}) => {
  // Up top: math subjects, and other subjects once they have two grades.
  const subjects = all ? averages.subjects : averages.subjects.filter((item) => MATH_SUBJECTS.includes(item.subject) || item.n >= 2);
  const chips = [
    { label: "CAV", value: averages.cav, title: "Cumulative average: every graded course" },
    { label: "MAV", value: averages.mav, title: "Math average: ACTSC, AMATH, CO, CS, MATBUS, MATH, PMATH and STAT courses" },
    ...subjects.map((item) => ({ label: `${item.subject}AV`, value: item, title: `${item.subject} average` })),
  ];
  return chips.map(({ label, value, title }) => h("span", {
    class: `avg-chip${value && value.avg < 60 ? " is-low" : ""}`, title: value ? `${title} · ${value.n} course${value.n === 1 ? "" : "s"}` : title,
  },
  h("span", { class: "avg-label" }, label),
  h("span", { class: "avg-value" }, formatAverage(value)),
  compact || !value ? null : h("span", { class: "avg-count" }, `${value.n}`)));
};

const renderAverages = () => {
  const averages = computeAverages(result.entries);
  if (!averages.cav) {
    return h("div", { class: "averages is-empty" },
      h("button", { type: "button", class: "grades-button", onclick: openGrades }, "+ Enter grades to see your CAV and MAV"));
  }
  return h("div", { class: "averages" },
    h("div", { class: "avg-chips", role: "list", "aria-label": "Averages" }, averageChips(averages, { all: false })),
    h("button", { type: "button", class: "grades-button", onclick: openGrades }, "Edit grades"));
};

/* ---------- grades panel ---------- */

const renderGradesSummary = () => {
  const averages = computeAverages(evaluatePlan(plan).entries);
  $("#grades-summary").replaceChildren(...(averages.cav
    ? averageChips(averages)
    : [h("span", { class: "empty-note" }, "No grades yet.")]));
};

const openGrades = () => {
  const nowKey = currentTermKey();
  const terms = plan.terms.filter((term) => termKey(term) <= nowKey && term.courses.length);
  const later = plan.terms.filter((term) => termKey(term) > nowKey && term.courses.length);
  const section = (term) => h("section", { class: "grades-term" },
    h("p", { class: "section-label" }, termTitle(term), h("span", { class: "grades-when" }, `${termName(term)} · ${STATE_LABEL[termState(term)]}`)),
    h("ul", { class: "grades-rows" }, term.courses.map((course) => {
      const code = normalizeCode(course.code);
      const counted = code && !code.startsWith("PD ");
      return h("li", { class: "grade-row" },
        h("span", { class: "result-code" }, code || course.code),
        h("span", { class: "grade-title" }, counted ? titleFor(code) || "Course" : code ? "Not counted in averages" : "Placeholder"),
        counted ? h("input", {
          type: "number", min: "0", max: "100", step: "1", inputmode: "numeric", placeholder: "—",
          value: Number.isFinite(course.grade) ? course.grade : "", "aria-label": `Grade for ${code}`,
          onchange: (event) => {
            const text = event.target.value.trim();
            const grade = text === "" ? null : Math.max(0, Math.min(100, Math.round(Number(text))));
            event.target.value = grade ?? "";
            commit(() => { const found = findCourse(course.id); if (found) found.course.grade = Number.isFinite(grade) ? grade : null; });
            renderGradesSummary();
          },
          onkeydown: (event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            const inputs = [...gradesDialog.querySelectorAll(".grade-row input")];
            inputs[inputs.indexOf(event.target) + 1]?.focus();
          },
        }) : h("span", { class: "grade-none" }, "—"));
    })));
  $("#grades-list").replaceChildren(
    ...(terms.length ? terms.map(section) : [h("p", { class: "empty-note" }, "No finished or current terms have courses yet.")]),
    later.length ? h("details", { class: "grades-later" },
      h("summary", {}, `Upcoming terms (${later.length})`), later.map(section)) : null,
  );
  renderGradesSummary();
  gradesDialog.showModal();
  gradesDialog.querySelector(".grade-row input")?.focus();
};

const revealProgram = (id) => {
  setView("requirements");
  const details = document.getElementById(`program-${id}`);
  if (!details) return;
  details.open = true;
  details.scrollIntoView({ behavior: "smooth", block: "start" });
  details.classList.add("is-flash");
  setTimeout(() => details.classList.remove("is-flash"), 900);
};

const revealTerm = (id) => {
  setView("plan");
  const element = document.getElementById(`term-${id}`);
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  element.classList.add("is-flash");
  setTimeout(() => element.classList.remove("is-flash"), 900);
};

const academicYear = (term) => (term.season === "F" ? term.year : term.year - 1);

const renderTimeline = () => {
  const entriesById = new Map(result.entries.map((entry) => [entry.id, entry]));
  const gaps = prereqGaps(result.entries);
  const years = new Map();
  for (const term of plan.terms) {
    const year = academicYear(term);
    if (!years.has(year)) years.set(year, {});
    years.get(year)[term.season] = term;
  }
  const yearList = [...years.keys()].sort((a, b) => a - b);
  const first = yearList[0] ?? 2025;

  const rows = yearList.map((year) => {
    const slots = years.get(year);
    const terms = Object.values(slots);
    const courseCount = terms.reduce((sum, term) => sum + term.courses.filter((course) => !/^PD\s/i.test(normalizeCode(course.code) || "")).length, 0);
    return h("section", { class: "year" },
      h("header", { class: "year-head" },
        h("h2", {}, `Year ${year - first + 1}`),
        h("span", { class: "year-range" }, `${year}–${String(year + 1).slice(2)}`),
        h("span", { class: "year-units" }, `${(courseCount * 0.5).toFixed(1)} units`),
      ),
      h("div", { class: "year-cols" }, SEASON_COLUMNS.map((season) => {
        const calendarYear = season === "F" ? year : year + 1;
        const term = slots[season];
        if (term) return renderTerm(term, entriesById, gaps);
        return h("div", { class: "term term-empty" },
          h("button", { type: "button", class: "add-term", onclick: () => addTerm(season, calendarYear) },
            h("span", {}, "+ Add term"), h("small", {}, `${SEASONS[season]} ${calendarYear}`)));
      })),
    );
  });

  const last = yearList[yearList.length - 1] ?? first - 1;
  rows.push(h("button", { type: "button", class: "add-year", onclick: () => addTerm("F", last + 1) }, `+ Add ${last + 1}–${String(last + 2).slice(2)}`));
  timeline.replaceChildren(...rows);

  if (!timeline.dataset.scrolled) {
    timeline.dataset.scrolled = "1";
    const nowKey = currentTermKey();
    const current = plan.terms.find((term) => termKey(term) === nowKey);
    if (current && current !== plan.terms[0]) {
      requestAnimationFrame(() => {
        const element = document.getElementById(`term-${current.id}`);
        const top = element?.closest(".year")?.getBoundingClientRect().top;
        if (top > innerHeight * 0.75) element.closest(".year").scrollIntoView({ block: "start" });
      });
    }
  }
};

const renderTerm = (term, entriesById, gaps) => {
  const state = termState(term);
  const credited = term.courses.filter((course) => !/^PD\s/i.test(normalizeCode(course.code) || ""));
  const full = isFull(term);

  const typeMenu = menuButton({
    label: TYPE_LABEL[term.type],
    className: "type-button",
    ariaLabel: `Type of ${termTitle(term)}: ${TYPE_LABEL[term.type]}`,
    value: term.type,
    options: [
      { value: "study", label: "Study term", hint: "Up to 12 courses" },
      { value: "work", label: "Work term", hint: "Co-op, 1 course max", disabled: term.courses.length > MAX_WORK_COURSES },
      { value: "off", label: "Off term" },
      { separator: true },
      { value: "__remove", label: "Remove term", danger: true },
    ],
    onSelect: (value) => (value === "__remove" ? removeTerm(term.id) : setTermType(term, value)),
  });

  const head = h("div", { class: "term-head" },
    h("div", { class: "term-title" },
      h("input", {
        class: "term-label", value: term.label, placeholder: TYPE_LABEL[term.type], maxlength: "24",
        "aria-label": `Name for ${termName(term)}`,
        onchange: (event) => commit(() => { term.label = event.target.value.trim(); }),
        onkeydown: (event) => { if (event.key === "Enter") event.target.blur(); },
      }),
      h("span", { class: "term-when" }, termName(term), h("span", { class: "term-state", dataset: { state } }, STATE_LABEL[state])),
    ),
    typeMenu,
  );

  const children = [head];
  if (term.type !== "study") {
    children.push(h("textarea", {
      class: "term-note", rows: "1", maxlength: "500",
      placeholder: term.type === "work" ? "Employer and role" : "Plans for this term",
      "aria-label": `Notes for ${termTitle(term)}`,
      onchange: (event) => commit(() => { term.note = event.target.value; }),
    }, term.note));
  }
  if (term.courses.length) {
    children.push(h("ul", { class: "course-list" }, term.courses.map((course) => renderCourse(course, entriesById.get(course.id), gaps.get(course.id)))));
  }
  const addLabel = term.type === "work" ? "+ Add a course" : term.type === "off" ? "+ Add a course" : "+ Add course";
  children.push(h("div", { class: "term-foot" },
    full
      ? h("span", { class: "term-cap" }, term.type === "work" ? "1 course max on a work term" : "Term is full")
      : h("button", { type: "button", class: "add-course", onclick: () => openAdd(term.id) }, addLabel),
    term.type === "study" ? h("span", { class: "term-units" }, `${(credited.length * 0.5).toFixed(1)} u`) : null,
  ));

  const column = h("div", {
    class: "term", id: `term-${term.id}`, dataset: { type: term.type, state },
    ondragover: (event) => {
      if (!event.dataTransfer.types.includes("text/course-id")) return;
      event.preventDefault();
      column.classList.toggle("is-drop", !full);
      column.classList.toggle("is-blocked", full);
    },
    ondragleave: (event) => { if (!column.contains(event.relatedTarget)) column.classList.remove("is-drop", "is-blocked"); },
    ondrop: (event) => {
      event.preventDefault();
      column.classList.remove("is-drop", "is-blocked");
      moveCourse(event.dataTransfer.getData("text/course-id"), term.id);
    },
  }, children);
  return column;
};

const renderCourse = (course, entry, gap) => {
  const usage = result.usage.get(course.id) || [];
  const title = entry?.code ? titleFor(entry.code) : "";
  return h("li", {
    class: `course${entry?.placeholder ? " is-placeholder" : ""}${entry?.failed ? " is-failed" : ""}`,
    draggable: "true",
    ondragstart: (event) => { event.dataTransfer.setData("text/course-id", course.id); event.dataTransfer.effectAllowed = "move"; },
  },
  h("button", { type: "button", class: "course-main", onclick: () => openCourse(course.id), title: title || entry?.label },
    h("span", { class: "course-line" },
      h("span", { class: "course-code" }, entry?.label || course.code),
      h("span", { class: "course-tags" },
        gap ? h("span", { class: "tag warn", title: `Usually taken after ${gap.join(", ")}` }, "prereq?") : null,
        Number.isFinite(course.grade) ? h("span", { class: "tag grade" }, `${course.grade}%`) : null,
        usage.map((short) => h("span", { class: "tag" }, short)),
      ),
    ),
    title ? h("span", { class: "course-title" }, title) : null,
  ),
  h("button", { type: "button", class: "icon-button course-drop", "aria-label": `Drop ${course.code}`, onclick: () => dropCourse(course.id) }, "×"));
};

const renderChecklist = () => {
  const sections = allPrograms().map(({ program, items, counts }) => {
    const total = items.filter((item) => item.status !== "info").length;
    const details = h("details", {
      class: "program", id: `program-${program.id}`, open: !collapsed.has(program.id),
      ontoggle: () => {
        if (details.open) collapsed.delete(program.id); else collapsed.add(program.id);
        localStorage.setItem("course-plan-collapsed", JSON.stringify([...collapsed]));
      },
    },
    h("summary", {},
      h("span", { class: "program-name" }, program.name),
      h("span", { class: "program-counts" },
        counts.missing ? h("span", { class: "count", dataset: { status: "missing" } }, `${counts.missing} missing`) : null,
        h("span", { class: "count" }, `${counts.met}/${total}`),
      ),
    ),
    h("ul", { class: "req-list" }, items.map(renderRequirement)));
    return details;
  });
  if (!result.majors.length) sections.unshift(h("p", { class: "empty-note" }, "Choose a major at the top to see its requirements."));
  checklist.replaceChildren(
    h("div", { class: "checklist-head" },
      h("h2", {}, "Requirements"),
      h("div", { class: "legend" },
        ["met", "progress", "planned", "missing"].map((status) => h("span", { dataset: { status } }, STATUS_LABEL[status]))),
    ),
    ...sections,
    h("p", { class: "fine-print" }, "Checked against every course in your plan. Prerequisite hints are a rough guide; confirm with the calendar."),
  );
};

const renderRequirement = (item) => {
  const { req } = item;
  const countText = item.need > 1 ? `${Math.min(item.have, item.need)}/${item.need}` : "";
  const used = (item.used || []).map((entry) => h("button", {
    type: "button", class: "mini", dataset: { state: entry.state }, title: `${entry.label} · ${STATE_LABEL[entry.state]}`,
    onclick: () => openCourse(entry.id),
  }, entry.label));
  const canAdd = item.status === "missing" && (item.suggest?.length || req.kind === "filter" || req.kind === "concentration");
  return h("li", { class: "req", dataset: { status: item.status } },
    h("span", { class: "req-icon", "aria-label": STATUS_LABEL[item.status], role: "img" }),
    h("div", { class: "req-body" },
      h("p", { class: "req-title" }, req.title, countText ? h("span", { class: "req-count" }, countText) : null),
      item.summary ? h("p", { class: "req-detail" }, item.summary) : req.detail ? h("p", { class: "req-detail" }, req.detail) : null,
      item.notes?.length ? h("p", { class: "req-detail req-note" }, item.notes.join(" · ")) : null,
      used.length || canAdd ? h("div", { class: "req-chips" }, used,
        canAdd ? h("button", { type: "button", class: "mini suggest", onclick: () => openAdd(null, "") }, "+ Find a course") : null) : null,
    ),
  );
};

/* ---------- add-course panel ---------- */

const termMenuOptions = (filter = () => true) => {
  const nowKey = currentTermKey();
  return plan.terms.filter(filter).map((term) => ({
    value: term.id,
    label: `${termTitle(term)} · ${termName(term)}`,
    hint: isFull(term) ? (term.type === "work" ? "has its 1 course" : "full") : termKey(term) === nowKey ? "now" : STATE_LABEL[termState(term)].toLowerCase(),
  }));
};

const defaultAddTerm = () => {
  const nowKey = currentTermKey();
  const upcoming = plan.terms.filter((term) => term.type === "study" && termKey(term) > nowKey && !isFull(term));
  return (upcoming.find((term) => term.courses.length < 5) || upcoming[0] || plan.terms.find((term) => !isFull(term)))?.id;
};

const openAdd = (termId, query = "") => {
  if (!plan.terms.length) { showToast("Add a term first."); return; }
  addTermId = termId || defaultAddTerm();
  if (!addTermId) { showToast("Every term is full."); return; }
  expandedChoices.clear();
  $("#add-search").value = query;
  renderAddDialog();
  addDialog.showModal();
  $("#add-search").focus();
};

const catalogMatches = (filter) => CATALOG.filter((code) => {
  const { subject, level } = parseCode(code);
  if (subject === "PD") return false;
  if (filter.anyOf) return filter.anyOf.some((part) => catalogMatches(part).includes(code));
  if (filter.from) return filter.from.includes(code);
  if (filter.subjects && !filter.subjects.includes(subject)) return false;
  if (filter.minLevel && level < filter.minLevel) return false;
  return true;
});

// Turns the missing requirements into "required" courses and "choose from" lists.
const buildCandidates = () => {
  const inPlan = plannedCodes(result.entries);
  const tags = new Map();
  const tag = (code, short) => { if (!tags.has(code)) tags.set(code, new Set()); tags.get(code).add(short); };
  const required = new Map();
  const choices = [];
  for (const { program, items } of allPrograms()) {
    for (const item of items) {
      if (item.status !== "missing") continue;
      const { req } = item;
      if (req.kind === "pick") {
        const open = req.options.filter((group) => !group.some((code) => inPlan.has(code)));
        open.flat().forEach((code) => tag(code, program.short));
        if (req.options.length === req.n || req.options.length === 1) {
          for (const group of open) {
            if (!required.has(group[0])) required.set(group[0], { code: group[0], reasons: [], alternates: group.slice(1) });
            required.get(group[0]).reasons.push(req.title);
          }
        } else {
          choices.push({ key: `${program.id}-${req.id}`, program, req, item, codes: open.map((group) => group[0]) });
        }
      } else if (req.kind === "filter" || req.kind === "concentration") {
        const codes = (req.kind === "concentration" ? CATALOG.filter((code) => req.subjects.includes(parseCode(code).subject)) : catalogMatches(req))
          .filter((code) => !inPlan.has(code));
        codes.forEach((code) => tag(code, program.short));
        choices.push({ key: `${program.id}-${req.id}`, program, req, item, codes, open: req.kind === "concentration" || !req.from });
      } else if (req.kind === "pd" || req.kind === "pdTiming") {
        for (const code of item.suggest || []) {
          tag(code, program.short);
          if (req.kind === "pdTiming") {
            if (!required.has(code)) required.set(code, { code, reasons: [], alternates: [] });
            required.get(code).reasons.push(item.notes?.find((note) => note.startsWith(code)) || req.title);
          }
        }
        if (req.kind === "pd") choices.push({ key: `${program.id}-${req.id}`, program, req, item, codes: (item.suggest || []).filter((code) => !required.has(code)) });
      }
    }
  }
  // A course listed as required doesn't need to repeat under a choice.
  for (const choice of choices) choice.codes = choice.codes.filter((code) => !required.has(code));
  return { required: [...required.values()], choices: choices.filter((choice) => choice.codes.length), tags };
};

const resultRow = (code, { term, tags, reason, earlier, inPlanTerm }) => {
  const known = normalizeCode(code);
  const gap = known ? prereqFor(known, earlier) : null;
  const programs = known ? [...(tags.get(known) || [])] : [];
  const meta = [];
  if (inPlanTerm) meta.push(h("span", { class: "row-note" }, `Already in ${inPlanTerm}`));
  else {
    if (reason) meta.push(h("span", { class: "row-reason" }, reason));
    if (gap) meta.push(h("span", { class: "row-warn" }, `Usually after ${gap.join(", ")}`));
  }
  const blocked = Boolean(inPlanTerm) || isFull(term);
  return h("li", { class: `result${blocked ? " is-blocked" : ""}` },
    h("button", {
      type: "button", class: "result-main", disabled: blocked,
      onclick: () => {
        if (addCourse(term.id, code)) {
          if (isFull(findTerm(term.id))) addDialog.close();
          else renderAddDialog();
        }
      },
    },
    h("span", { class: "result-code" }, known || code),
    h("span", { class: "result-body" },
      h("span", { class: "result-title" }, known ? titleFor(known) || "Course" : "Placeholder"),
      meta.length ? h("span", { class: "result-meta" }, meta) : null,
    ),
    h("span", { class: "result-tags" }, programs.map((short) => h("span", { class: "tag" }, short))),
    h("span", { class: "result-add", "aria-hidden": "true" }, blocked ? "" : "Add")),
  );
};

const renderAddDialog = () => {
  const term = findTerm(addTermId);
  if (!term) { addDialog.close(); return; }
  const slot = $("#add-term-slot");
  slot.replaceChildren(menuButton({
    label: `${termTitle(term)} · ${termName(term)}`,
    className: "term-picker",
    ariaLabel: "Term to add to",
    value: term.id,
    options: () => termMenuOptions().map((option) => ({ ...option, disabled: isFull(findTerm(option.value)) && option.value !== term.id })),
    onSelect: (id) => { addTermId = id; expandedChoices.clear(); renderAddDialog(); },
  }));

  const work = term.type === "work";
  const placeholderRow = $("#placeholder-row");
  placeholderRow.replaceChildren(...(work || isFull(term) ? [] : [
    h("span", {}, "Not decided yet?"),
    ...["Non-math elective", "Math elective", "Elective"].map((label) => h("button", {
      type: "button", class: "mini suggest", onclick: () => { addCourse(term.id, label); renderAddDialog(); },
    }, `+ ${label}`)),
  ]));

  const results = $("#add-results");
  const intro = work
    ? h("p", { class: "add-intro" }, "Work terms hold one course, usually a PD course.")
    : termState(term) === "future"
      ? null
      : h("p", { class: "add-intro" }, `${termTitle(term)} is ${termState(term) === "done" ? "finished" : "under way"}: add the courses you ${termState(term) === "done" ? "took" : "are taking"}. Search for any course, or pick one below.`);

  if (isFull(term)) {
    results.replaceChildren(h("p", { class: "empty-note" }, fullMessage(term)));
    return;
  }

  const earlier = result.entries.filter((entry) => entry.termKey < termKey(term));
  const { required, choices, tags } = buildCandidates();
  const where = new Map();
  for (const entry of result.entries) if (entry.code && !where.has(entry.code)) where.set(entry.code, termTitle(findTerm(entry.termId)));
  const context = { term, tags, earlier };
  const query = $("#add-search").value.trim();

  if (query) {
    const compact = query.toUpperCase().replace(/\s+/g, "");
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const pool = new Set([...CATALOG, ...tags.keys()]);
    let matches = [...pool].filter((code) => {
      if (work && !code.startsWith("PD ")) return false;
      const codeKey = code.replace(/\s+/g, "");
      const title = titleFor(code).toLowerCase();
      return codeKey.includes(compact) || words.every((word) => title.includes(word));
    });
    matches.sort((a, b) => Number(!a.replace(/\s/g, "").startsWith(compact)) - Number(!b.replace(/\s/g, "").startsWith(compact)) || a.localeCompare(b, undefined, { numeric: true }));
    matches = matches.slice(0, 40);
    const typed = normalizeCode(query);
    const rows = matches.map((code) => resultRow(code, { ...context, inPlanTerm: where.get(code) }));
    if (typed && !matches.includes(typed)) rows.unshift(resultRow(typed, { ...context, inPlanTerm: where.get(typed), reason: "Not in the built-in list; added as typed" }));
    if (!typed) rows.push(resultRow(query, { ...context, reason: "Add as a placeholder you can rename later" }));
    results.replaceChildren(intro || "", h("p", { class: "section-label" }, `Results for “${query}”`), h("ul", { class: "result-list" }, rows));
    return;
  }

  const sections = [];
  // PD courses belong to work terms, except PD 1, which comes before the first one.
  const firstWork = plan.terms.find((item) => item.type === "work");
  const pdFits = (code) => (work ? code !== "PD 1" || !firstWork || termKey(term) <= termKey(firstWork)
    : code === "PD 1" && firstWork && termKey(term) < termKey(firstWork));
  const fits = (code) => (code.startsWith("PD ") ? pdFits(code) : !work);
  const describe = (item) => {
    const reasons = [...new Set(item.reasons)];
    const more = reasons.length > 1 ? ` (+${reasons.length - 1} more)` : "";
    return reasons[0] + more + (item.alternates.length ? ` · or ${item.alternates.join(", ")}` : "");
  };
  const requiredRows = required.filter((item) => fits(item.code)).map((item) => resultRow(item.code, { ...context, reason: describe(item) }));
  if (requiredRows.length) {
    sections.push(h("section", { class: "add-section" },
      h("p", { class: "section-label" }, "Still required"),
      h("p", { class: "section-help" }, "Each of these is needed and isn't anywhere in your plan yet."),
      h("ul", { class: "result-list" }, requiredRows)));
  }
  for (const choice of choices) {
    const codes = choice.codes.filter(fits);
    if (!codes.length) continue;
    const expanded = expandedChoices.has(choice.key);
    const shown = expanded ? codes : codes.slice(0, 5);
    const have = Math.min(choice.item.have ?? 0, choice.item.need ?? 0);
    sections.push(h("section", { class: "add-section" },
      h("p", { class: "section-label" }, h("span", { class: "tag" }, choice.program.short), choice.req.title),
      h("p", { class: "section-help" },
        choice.item.need ? `Pick ${choice.item.need - have} more` : "",
        choice.item.notes?.length ? ` · ${choice.item.notes.join(", ")}` : "",
        choice.open ? " · or any other course that fits" : ""),
      h("ul", { class: "result-list" }, shown.map((code) => resultRow(code, context))),
      codes.length > shown.length ? h("button", {
        type: "button", class: "show-more", onclick: () => { expandedChoices.add(choice.key); renderAddDialog(); },
      }, `Show ${codes.length - shown.length} more`) : null));
  }
  if (!sections.length) {
    sections.push(h("p", { class: "empty-note" }, work
      ? "No PD course is missing. Search above to add any course."
      : "Every requirement is covered by your plan. Search above to add anything else."));
  }
  results.replaceChildren(intro || "", ...sections);
};

const prereqFor = (code, earlierEntries) => {
  const probe = { id: "__probe", code, termKey: Infinity, failed: false };
  return prereqGaps([...earlierEntries, probe]).get("__probe") || null;
};

/* ---------- course editor ---------- */

const renderCourseTermMenu = () => {
  const target = findTerm(courseTargetTerm);
  const editing = findCourse(editingCourse);
  $("#course-term-slot").replaceChildren(menuButton({
    label: `${termTitle(target)} · ${termName(target)}`,
    className: "field-menu",
    ariaLabel: "Term",
    value: target.id,
    options: () => termMenuOptions().map((option) => ({
      ...option, disabled: option.value !== editing?.term.id && isFull(findTerm(option.value)),
    })),
    onSelect: (id) => { courseTargetTerm = id; renderCourseTermMenu(); },
  }));
};

const openCourse = (courseId) => {
  const found = findCourse(courseId);
  if (!found) return;
  editingCourse = courseId;
  courseTargetTerm = found.term.id;
  const { term, course } = found;
  const code = normalizeCode(course.code);
  const entry = result.entries.find((item) => item.id === courseId);
  $("#course-title").textContent = code || course.code;
  $("#course-sub").textContent = code ? titleFor(code) || "Course" : "Placeholder";
  $("#course-code").value = course.code;
  $("#course-grade").value = Number.isFinite(course.grade) ? course.grade : "";
  renderCourseTermMenu();

  const facts = [`${STATE_LABEL[entry?.state || "future"]} · ${termTitle(term)}, ${termName(term)}`];
  const usage = [];
  for (const programResult of allPrograms()) {
    for (const item of programResult.items) {
      if ((item.used || []).some((used) => used.id === courseId)) usage.push(`${programResult.program.short}: ${item.req.title}`);
    }
  }
  if (usage.length) facts.push(...usage.map((text) => `Counts for ${text}`));
  else if (code && !entry?.isPD) facts.push("Not counted toward a specific requirement yet (it still counts toward units).");
  const gap = prereqGaps(result.entries).get(courseId);
  if (gap) facts.push(`Usually taken after ${gap.join(", ")}, which isn't in an earlier term.`);
  if (entry?.failed) facts.push("Grade below 50%: counted as failed, not toward requirements.");
  $("#course-facts").replaceChildren(...facts.map((text) => h("li", {}, text)));
  courseDialog.showModal();
};

const saveCourseDialog = () => {
  const found = findCourse(editingCourse);
  if (!found) return true;
  const rawCode = $("#course-code").value.trim();
  if (!rawCode) return false;
  const gradeText = $("#course-grade").value.trim();
  const grade = gradeText === "" ? null : Math.max(0, Math.min(100, Number(gradeText)));
  const code = normalizeCode(rawCode) || rawCode.slice(0, 40);
  const target = findTerm(courseTargetTerm);
  if (target.id !== found.term.id && isFull(target)) { showToast(fullMessage(target)); return false; }
  commit(() => {
    found.course.code = code;
    found.course.grade = Number.isFinite(grade) ? grade : null;
    if (target.id !== found.term.id) {
      found.term.courses = found.term.courses.filter((course) => course.id !== found.course.id);
      target.courses.push(found.course);
    }
  }, target.id !== found.term.id ? `Moved ${code} to ${termTitle(target)}` : `Saved ${code}`);
  return true;
};

/* ---------- views and wiring ---------- */

const setView = (view) => {
  document.querySelector(".layout").dataset.view = view;
  for (const button of document.querySelectorAll(".view-tabs button")) button.setAttribute("aria-pressed", String(button.dataset.view === view));
};

const showView = (view) => {
  const signedIn = view === app;
  authShell.hidden = signedIn;
  app.hidden = !signedIn;
  loadingView.hidden = view !== loadingView;
  loginView.hidden = view !== loginView;
};

const showLogin = (message = "") => {
  showView(loginView);
  const status = $("#login-status");
  status.textContent = message;
  status.dataset.state = message ? "error" : "";
  $($("#email").value ? "#password" : "#email").focus();
};

const startApp = (saved) => {
  if (!plan) plan = saved || starterPlan();
  plan.terms = sortTerms(plan.terms);
  showView(app);
  render();
  if (dirty) save();
  else setSaveStatus(saved ? "Saved" : "Not saved yet", saved ? "success" : "");
};

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type='submit']");
  const status = $("#login-status");
  button.disabled = true;
  status.textContent = "Signing in…";
  status.dataset.state = "";
  try {
    const data = new FormData(form);
    await request("login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: data.get("email"), password: data.get("password") }) });
    $("#password").value = "";
    const { plan: saved } = await request("courses");
    startApp(saved);
  } catch (error) {
    status.textContent = error.message;
    status.dataset.state = "error";
  } finally {
    button.disabled = false;
  }
});

const signOut = async () => {
  if (dirty) await save();
  try { await request("logout", { method: "POST" }); } finally {
    plan = null;
    history = [];
    showLogin();
  }
};

const exportPlan = () => {
  const blob = new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" });
  const link = h("a", { href: URL.createObjectURL(blob), download: `course-plan-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

$("#more-slot").replaceChildren(menuButton({
  label: "More",
  className: "quiet-button more-button",
  ariaLabel: "More actions",
  checks: false,
  value: null,
  options: [
    { value: "grades", label: "Enter grades" },
    { separator: true },
    { value: "export", label: "Export plan", hint: "Download as JSON" },
    { value: "import", label: "Import plan", hint: "Replace from a JSON file" },
    { separator: true },
    { value: "admin", label: "Portfolio admin" },
    { value: "signout", label: "Sign out" },
  ],
  onSelect: (value) => {
    if (value === "grades") openGrades();
    else if (value === "export") exportPlan();
    else if (value === "import") $("#import-input").click();
    else if (value === "admin") location.href = "/admin/";
    else if (value === "signout") signOut();
  },
}));

undoButton.addEventListener("click", undo);
document.addEventListener("keydown", (event) => {
  if (app.hidden || addDialog.open || courseDialog.open || gradesDialog.open || openMenu) return;
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "z" && !typing) {
    event.preventDefault();
    undo();
  }
});

$("#import-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported?.terms) || !Array.isArray(imported?.majors)) throw new Error("That file isn't a course plan.");
    const crowded = imported.terms.find((term) => term.type === "work" && term.courses?.length > MAX_WORK_COURSES);
    if (crowded) throw new Error(`${crowded.label || "A work term"} has more than one course. Work terms hold one.`);
    commit(() => { plan = { version: 1, majors: imported.majors, terms: imported.terms }; }, "Imported plan");
  } catch (error) {
    showToast(error.message || "That file couldn't be read.");
  }
});

for (const dialog of [addDialog, courseDialog, gradesDialog]) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest("[data-close]")) dialog.close();
  });
  dialog.addEventListener("cancel", (event) => {
    if (openMenu) { event.preventDefault(); closeMenu(); }
  });
  dialog.addEventListener("close", closeMenu);
}

$("#add-search").addEventListener("input", renderAddDialog);
$("#add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const first = $("#add-results .result-main:not(:disabled)");
  first?.click();
});

$("#course-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (saveCourseDialog()) courseDialog.close();
});
$("#course-drop").addEventListener("click", () => {
  const id = editingCourse;
  courseDialog.close();
  dropCourse(id);
});

for (const button of document.querySelectorAll(".view-tabs button")) button.addEventListener("click", () => setView(button.dataset.view));

window.addEventListener("beforeunload", (event) => {
  if (dirty || saving) { event.preventDefault(); event.returnValue = ""; }
});

request("courses")
  .then(({ plan: saved }) => startApp(saved))
  .catch((error) => (error.status === 401 ? showLogin() : showLogin(error.message)));

