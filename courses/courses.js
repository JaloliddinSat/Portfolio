import { COURSE_TITLES, DEFAULT_MAJORS, MAJORS } from "./programs.mjs";
import {
  SEASONS, collectCourses, currentTermKey, evaluatePlan, nextTerm, normalizeCode, prereqGaps, sortTerms, termKey, termState,
} from "./plan-engine.mjs";

const $ = (selector) => document.querySelector(selector);
const loadingView = $("#loading-view");
const loginView = $("#login-view");
const authShell = $("#auth-shell");
const app = $("#app");
const timeline = $("#timeline");
const checklist = $("#checklist");
const saveStatus = $("#save-status");
const undoButton = $("#undo-button");
const toast = $("#toast");
const addDialog = $("#add-dialog");
const courseDialog = $("#course-dialog");

const STATUS_LABEL = { met: "Completed", progress: "In progress", planned: "Planned", missing: "Missing", info: "Note" };
const TYPE_LABEL = { study: "Study", work: "Work", off: "Off" };
const STATE_LABEL = { done: "Done", current: "Now", future: "Upcoming" };
const SEASON_COLUMNS = ["F", "W", "S"];
const MAX_COURSES = 12;

let plan = null;
let result = null;
let history = [];
let saveTimer = null;
let saving = false;
let saveQueued = false;
let dirty = false;
let editingCourse = null;
let collapsed = new Set(JSON.parse(localStorage.getItem("course-plan-collapsed") || "[]"));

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
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
};

const uid = (prefix) => `${prefix}${Math.random().toString(36).slice(2, 10)}`;
const titleFor = (code) => COURSE_TITLES[code] || "";
const termName = (term) => `${SEASONS[term.season]} ${term.year}`;
const findTerm = (id) => plan.terms.find((term) => term.id === id);
const findCourse = (id) => {
  for (const term of plan.terms) {
    const course = term.courses.find((item) => item.id === id);
    if (course) return { term, course };
  }
  return null;
};

let toastTimer = null;
const showToast = (message) => {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
};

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

/* ---------- plan state ---------- */

// With nothing saved yet, start from Sequence 3 (from Fall 2025) with empty terms.
const starterPlan = () => {
  const sequence = ["1A", "1B", "Off", "2A", "WT1", "2B", "WT2", "3A", "WT3", "3B", "WT4", "4A", "WT5", "WT6", "4B"];
  let when = { season: "F", year: 2025 };
  const terms = sequence.map((label) => {
    const term = {
      id: uid("t"), label, ...when, note: "", courses: [],
      type: label === "Off" ? "off" : label.startsWith("WT") ? "work" : "study",
    };
    when = nextTerm(when);
    return term;
  });
  return { version: 1, majors: [...DEFAULT_MAJORS], terms };
};

const commit = (mutate, message) => {
  history.push(JSON.stringify(plan));
  if (history.length > 60) history.shift();
  mutate();
  plan.terms = sortTerms(plan.terms);
  undoButton.disabled = false;
  render();
  scheduleSave();
  if (message) showToast(message);
};

const undo = () => {
  const previous = history.pop();
  if (!previous) return;
  plan = JSON.parse(previous);
  undoButton.disabled = !history.length;
  render();
  scheduleSave();
  showToast("Undone");
};

const setSaveStatus = (text, state = "") => {
  saveStatus.textContent = text;
  saveStatus.dataset.state = state;
};

const scheduleSave = () => {
  dirty = true;
  setSaveStatus("Unsaved changes");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 700);
};

const save = async () => {
  if (saving) { saveQueued = true; return; }
  saving = true;
  dirty = false;
  setSaveStatus("Saving…");
  try {
    await request("courses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(plan),
    });
    setSaveStatus(dirty ? "Unsaved changes" : "Saved", dirty ? "" : "success");
  } catch (error) {
    dirty = true;
    if (error.status === 401) {
      showLogin("Your session expired. Sign in again; your changes are kept on this page.");
    } else {
      setSaveStatus("Not saved", "error");
      showToast(error.message);
    }
  } finally {
    saving = false;
    if (saveQueued) { saveQueued = false; save(); }
  }
};

/* ---------- mutations ---------- */

const addCourse = (termId, rawCode) => {
  const term = findTerm(termId);
  const value = String(rawCode || "").trim();
  if (!term || !value) return false;
  if (term.courses.length >= MAX_COURSES) { showToast(`A term can hold ${MAX_COURSES} courses.`); return false; }
  const code = normalizeCode(value) || value.slice(0, 40);
  commit(() => { term.courses.push({ id: uid("c"), code, grade: null }); }, `Added ${code} to ${term.label || termName(term)}`);
  return true;
};

const dropCourse = (courseId) => {
  const found = findCourse(courseId);
  if (!found) return;
  commit(() => {
    found.term.courses = found.term.courses.filter((course) => course.id !== courseId);
  }, `Dropped ${found.course.code}`);
};

const moveCourse = (courseId, termId) => {
  const found = findCourse(courseId);
  const target = findTerm(termId);
  if (!found || !target || found.term.id === termId) return;
  if (target.courses.length >= MAX_COURSES) { showToast(`A term can hold ${MAX_COURSES} courses.`); return; }
  commit(() => {
    found.term.courses = found.term.courses.filter((course) => course.id !== courseId);
    target.courses.push(found.course);
  }, `Moved ${found.course.code} to ${target.label || termName(target)}`);
};

const addTerm = (season, year) => {
  if (plan.terms.some((term) => term.season === season && term.year === year)) return;
  commit(() => {
    plan.terms.push({ id: uid("t"), label: "", season, year, type: "study", note: "", courses: [] });
  }, `Added ${SEASONS[season]} ${year}`);
};

const removeTerm = (termId) => {
  const term = findTerm(termId);
  if (!term) return;
  if (term.courses.length && !confirm(`Remove ${term.label || termName(term)} and its ${term.courses.length} course(s)? You can undo this.`)) return;
  commit(() => { plan.terms = plan.terms.filter((item) => item.id !== termId); }, `Removed ${term.label || termName(term)}`);
};

/* ---------- rendering ---------- */

const render = () => {
  result = evaluatePlan(plan);
  renderMajors();
  renderUnits();
  renderTimeline();
  renderChecklist();
};

const renderMajors = () => {
  const container = $("#major-chips");
  container.replaceChildren(...MAJORS.map((major) => {
    const on = plan.majors.includes(major.id);
    return h("button", {
      type: "button", class: "chip major-chip", "aria-pressed": String(on),
      onclick: () => commit(() => {
        plan.majors = on ? plan.majors.filter((id) => id !== major.id) : [...plan.majors, major.id];
      }),
    }, h("span", { class: "chip-check", "aria-hidden": "true" }), major.name);
  }));
};

const renderUnits = () => {
  const units = result.degree.items.find((item) => item.req.id === "units").units;
  const total = 20;
  const pct = (value) => `${Math.min(100, (value / total) * 100)}%`;
  const meter = $("#units-meter");
  meter.replaceChildren(
    h("div", { class: "units-numbers" },
      h("strong", {}, (units.done).toFixed(1)),
      h("span", {}, ` of ${total.toFixed(1)} units done`),
    ),
    h("div", { class: "units-bar", role: "img", "aria-label": `${units.done} done, ${units.current} in progress, ${units.future} planned, of ${total} units` },
      h("span", { class: "seg done", style: `width:${pct(units.done)}` }),
      h("span", { class: "seg current", style: `width:${pct(units.current)}` }),
      h("span", { class: "seg future", style: `width:${pct(units.future)}` }),
    ),
    h("div", { class: "units-caption" }, `${units.current.toFixed(1)} in progress · ${units.future.toFixed(1)} planned`),
  );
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
  const nowKey = currentTermKey();

  const rows = yearList.map((year, index) => h("section", { class: "year" },
    h("h2", { class: "year-title" }, `Year ${year - first + 1}`, h("span", {}, `${year}–${String(year + 1).slice(2)}`)),
    h("div", { class: "year-grid" }, SEASON_COLUMNS.map((season) => {
      const calendarYear = season === "F" ? year : year + 1;
      const term = years.get(year)[season];
      if (term) return renderTerm(term, entriesById, gaps);
      return h("button", {
        type: "button", class: "term-empty",
        onclick: () => addTerm(season, calendarYear),
      }, h("span", {}, "+ Add term"), h("small", {}, `${SEASONS[season]} ${calendarYear}`));
    })),
  ));

  const last = yearList[yearList.length - 1] ?? first - 1;
  rows.push(h("button", {
    type: "button", class: "add-year",
    onclick: () => addTerm("F", last + 1),
  }, `+ Add ${last + 1}–${String(last + 2).slice(2)}`));
  timeline.replaceChildren(...rows);

  // Keep the current term in view on first load.
  if (!timeline.dataset.scrolled) {
    timeline.dataset.scrolled = "1";
    const current = plan.terms.find((term) => termKey(term) === nowKey);
    if (current) requestAnimationFrame(() => document.getElementById(`term-${current.id}`)?.scrollIntoView({ block: "center" }));
  }
};

const renderTerm = (term, entriesById, gaps) => {
  const state = termState(term);
  const realCourses = term.courses.filter((course) => !/^PD\s/i.test(normalizeCode(course.code) || ""));
  const units = realCourses.length * 0.5;

  const header = h("header", { class: "term-header" },
    h("input", {
      class: "term-label", value: term.label, placeholder: TYPE_LABEL[term.type], "aria-label": `Name for ${termName(term)}`, maxlength: "24",
      onchange: (event) => commit(() => { term.label = event.target.value.trim(); }),
    }),
    h("span", { class: "term-when" }, termName(term)),
    h("span", { class: "term-state", dataset: { state } }, STATE_LABEL[state]),
    h("select", {
      class: "term-type", "aria-label": `Type of ${term.label || termName(term)}`,
      onchange: (event) => commit(() => { term.type = event.target.value; }),
    }, Object.entries(TYPE_LABEL).map(([value, label]) => h("option", { value, selected: term.type === value }, label))),
    h("button", { type: "button", class: "icon-button term-remove", "aria-label": `Remove ${term.label || termName(term)}`, onclick: () => removeTerm(term.id) }, "×"),
  );

  const list = h("ul", { class: "course-list" }, term.courses.map((course) => renderCourse(course, entriesById.get(course.id), gaps.get(course.id))));

  const children = [header];
  if (term.type !== "study") {
    children.push(h("textarea", {
      class: "term-note", rows: "2", maxlength: "500",
      placeholder: term.type === "work" ? "Employer, role, PD course…" : "Plans for this term…",
      "aria-label": `Notes for ${term.label || termName(term)}`,
      onchange: (event) => commit(() => { term.note = event.target.value; }),
    }, term.note));
  }
  children.push(list);
  if (term.type !== "off" || term.courses.length) {
    children.push(h("footer", { class: "term-footer" },
      h("button", { type: "button", class: "add-course", onclick: () => openAdd(term.id) }, term.type === "work" ? "+ Add PD course" : "+ Add course"),
      term.type === "study" || units ? h("span", { class: "term-units" }, `${units.toFixed(1)} units`) : null,
    ));
  } else {
    children.push(h("footer", { class: "term-footer" },
      h("button", { type: "button", class: "add-course", onclick: () => openAdd(term.id) }, "+ Add course"),
    ));
  }

  const article = h("article", {
    class: "term", id: `term-${term.id}`, dataset: { type: term.type, state },
    ondragover: (event) => { if (event.dataTransfer.types.includes("text/course-id")) { event.preventDefault(); article.classList.add("is-drop"); } },
    ondragleave: (event) => { if (!article.contains(event.relatedTarget)) article.classList.remove("is-drop"); },
    ondrop: (event) => {
      event.preventDefault();
      article.classList.remove("is-drop");
      moveCourse(event.dataTransfer.getData("text/course-id"), term.id);
    },
  }, children);
  return article;
};

const renderCourse = (course, entry, gap) => {
  const usage = result.usage.get(course.id) || [];
  const title = entry?.code ? titleFor(entry.code) : "";
  return h("li", {
    class: `course${entry?.placeholder ? " is-placeholder" : ""}${entry?.failed ? " is-failed" : ""}`,
    draggable: "true",
    ondragstart: (event) => {
      event.dataTransfer.setData("text/course-id", course.id);
      event.dataTransfer.effectAllowed = "move";
    },
  },
  h("button", { type: "button", class: "course-main", onclick: () => openCourse(course.id), title: title || entry?.label },
    h("span", { class: "course-code" }, entry?.label || course.code),
    title ? h("span", { class: "course-title" }, title) : null,
    h("span", { class: "course-tags" },
      usage.map((short) => h("span", { class: "tag" }, short)),
      gap ? h("span", { class: "tag warn", title: `Usually taken after ${gap.join(", ")}` }, "check prereqs") : null,
      Number.isFinite(course.grade) ? h("span", { class: "tag grade" }, `${course.grade}%`) : null,
    ),
  ),
  h("button", { type: "button", class: "icon-button course-drop", "aria-label": `Drop ${course.code}`, onclick: () => dropCourse(course.id) }, "×"));
};

const renderChecklist = () => {
  const programs = [...result.majors, result.degree, result.coop];
  const sections = programs.map((programResult) => {
    const { program, items, counts } = programResult;
    const done = counts.met;
    const total = items.filter((item) => item.status !== "info").length;
    const open = !collapsed.has(program.id);
    const details = h("details", {
      class: "program", open,
      ontoggle: () => {
        if (details.open) collapsed.delete(program.id); else collapsed.add(program.id);
        localStorage.setItem("course-plan-collapsed", JSON.stringify([...collapsed]));
      },
    },
    h("summary", {},
      h("span", { class: "program-name" }, program.name),
      h("span", { class: "program-counts" },
        counts.missing ? h("span", { class: "count", dataset: { status: "missing" } }, `${counts.missing} missing`) : null,
        h("span", { class: "count" }, `${done}/${total} done`),
      ),
    ),
    h("ul", { class: "req-list" }, items.map(renderRequirement)));
    return details;
  });
  if (!result.majors.length) sections.unshift(h("p", { class: "empty-note" }, "Pick a major above to see its requirements."));
  checklist.replaceChildren(
    h("div", { class: "checklist-head" },
      h("h2", {}, "Requirements"),
      h("p", {}, "Checked against every course in your plan. Prerequisite hints are a rough guide; confirm with the calendar."),
    ),
    ...sections,
  );
};

const renderRequirement = (item) => {
  const { req } = item;
  const countText = item.need > 1 ? `${Math.min(item.have, item.need)}/${item.need}` : "";
  const used = (item.used || []).map((entry) => h("button", {
    type: "button", class: "mini", dataset: { state: entry.state },
    title: `${entry.label} · ${STATE_LABEL[entry.state]}`,
    onclick: () => openCourse(entry.id),
  }, entry.label));
  const suggest = (item.suggest || []).slice(0, 10).map((code) => h("button", {
    type: "button", class: "mini suggest", title: titleFor(code) || `Add ${code}`,
    onclick: () => openAdd(null, code),
  }, `+ ${code}`));
  return h("li", { class: "req", dataset: { status: item.status } },
    h("span", { class: "req-icon", "aria-label": STATUS_LABEL[item.status], role: "img" }),
    h("div", { class: "req-body" },
      h("p", { class: "req-title" }, req.title, countText ? h("span", { class: "req-count" }, countText) : null),
      item.summary ? h("p", { class: "req-detail" }, item.summary) : req.detail ? h("p", { class: "req-detail" }, req.detail) : null,
      item.notes?.length ? h("p", { class: "req-detail req-note" }, item.notes.join(" · ")) : null,
      used.length ? h("div", { class: "req-chips" }, used) : null,
      suggest.length ? h("div", { class: "req-chips" }, suggest) : null,
    ),
  );
};

/* ---------- dialogs ---------- */

const termOptions = (select, selectedId, filter = () => true) => {
  const nowKey = currentTermKey();
  select.replaceChildren(...plan.terms.filter(filter).map((term) => h("option", {
    value: term.id, selected: term.id === selectedId,
  }, `${term.label || TYPE_LABEL[term.type]} · ${termName(term)}${termKey(term) === nowKey ? " (now)" : ""}`)));
};

const defaultAddTerm = () => {
  const nowKey = currentTermKey();
  const upcoming = plan.terms.filter((term) => term.type === "study" && termKey(term) > nowKey);
  return (upcoming.find((term) => term.courses.length < 5) || upcoming[0] || plan.terms[plan.terms.length - 1])?.id;
};

const openAdd = (termId, code = "") => {
  if (!plan.terms.length) { showToast("Add a term first."); return; }
  const target = termId || defaultAddTerm();
  termOptions($("#add-term"), target);
  $("#add-code").value = code;
  $("#add-title").textContent = code ? `Add ${code}` : "Add a course";
  updateAddHint();
  renderSuggestions();
  addDialog.showModal();
  if (!code) $("#add-code").focus();
};

const updateAddHint = () => {
  const code = normalizeCode($("#add-code").value);
  const hint = $("#add-hint");
  if (!$("#add-code").value.trim()) { hint.textContent = "Type a code, or pick one below that fills a requirement."; return; }
  if (!code) { hint.textContent = "Not a course code, so it's added as a placeholder (e.g. an elective you haven't chosen)."; return; }
  const already = result.entries.filter((entry) => entry.code === code);
  const title = titleFor(code);
  hint.textContent = [title, already.length ? `Already in your plan (${already.map((entry) => termName(findTerm(entry.termId))).join(", ")})` : ""].filter(Boolean).join(" · ");
};

const renderSuggestions = () => {
  const container = $("#add-suggestions");
  const term = findTerm($("#add-term").value);
  const programs = [...result.majors, result.degree, result.coop];
  const groups = [];
  for (const { program, items } of programs) {
    for (const item of items) {
      if (item.status !== "missing") continue;
      let codes = item.suggest || [];
      if (term?.type === "work") codes = codes.filter((code) => code.startsWith("PD "));
      if (!codes.length && !item.notes?.length) continue;
      groups.push({ program, item, codes });
    }
  }
  if (!groups.length) {
    container.replaceChildren(h("p", { class: "empty-note" }, term?.type === "work"
      ? "No PD courses are missing. Add any course code above."
      : "Every requirement is covered by your plan. Add anything you like above."));
    return;
  }
  // Courses placed after this term usually can't count as earlier prerequisites.
  const entries = term ? collectCourses(plan).filter((entry) => entry.termKey < termKey(term)) : [];
  container.replaceChildren(
    h("p", { class: "suggest-label" }, "Fills a missing requirement"),
    ...groups.map(({ program, item, codes }) => h("div", { class: "suggest-group" },
      h("p", { class: "suggest-title" }, h("span", { class: "tag" }, program.short), item.req.title,
        item.notes?.length ? h("span", { class: "suggest-note" }, ` — ${item.notes.join(", ")}`) : null),
      h("div", { class: "req-chips" }, codes.slice(0, 14).map((code) => {
        const gap = prereqFor(code, entries);
        return h("button", {
          type: "button", class: `mini suggest${gap ? " has-gap" : ""}`,
          title: [titleFor(code), gap ? `Usually after ${gap.join(", ")}` : ""].filter(Boolean).join(" · "),
          onclick: () => { $("#add-code").value = code; updateAddHint(); $("#add-code").focus(); },
        }, code, gap ? h("span", { class: "gap-dot", "aria-label": "check prerequisites" }) : null);
      })),
    )),
  );
};

const prereqFor = (code, earlierEntries) => {
  const fake = { id: "__probe", code, termKey: Infinity, failed: false };
  const gaps = prereqGaps([...earlierEntries, fake]);
  return gaps.get("__probe") || null;
};

const openCourse = (courseId) => {
  const found = findCourse(courseId);
  if (!found) return;
  editingCourse = courseId;
  const { term, course } = found;
  const code = normalizeCode(course.code);
  const entry = result.entries.find((item) => item.id === courseId);
  $("#course-title").textContent = code || course.code;
  $("#course-sub").textContent = code ? titleFor(code) || "Course" : "Placeholder";
  $("#course-code").value = course.code;
  $("#course-grade").value = Number.isFinite(course.grade) ? course.grade : "";
  termOptions($("#course-term"), term.id);

  const facts = [];
  facts.push(`${STATE_LABEL[entry?.state || "future"]} · ${term.label || TYPE_LABEL[term.type]}, ${termName(term)}`);
  const usage = [];
  for (const programResult of [...result.majors, result.degree, result.coop]) {
    for (const item of programResult.items) {
      if ((item.used || []).some((used) => used.id === courseId)) usage.push(`${programResult.program.short}: ${item.req.title}`);
    }
  }
  if (usage.length) facts.push(...usage.map((text) => `Counts for ${text}`));
  else if (code && !entry?.isPD) facts.push("Not counted toward a specific requirement yet (still counts toward units).");
  const gap = prereqGaps(result.entries).get(courseId);
  if (gap) facts.push(`Usually taken after ${gap.join(", ")}, which isn't in an earlier term.`);
  if (entry?.failed) facts.push("Grade below 50%: counted as failed, not toward requirements.");
  $("#course-facts").replaceChildren(...facts.map((text) => h("li", {}, text)));
  courseDialog.showModal();
};

const saveCourseDialog = () => {
  const found = findCourse(editingCourse);
  if (!found) return;
  const rawCode = $("#course-code").value.trim();
  const gradeText = $("#course-grade").value.trim();
  const grade = gradeText === "" ? null : Math.max(0, Math.min(100, Number(gradeText)));
  const termId = $("#course-term").value;
  if (!rawCode) return;
  const code = normalizeCode(rawCode) || rawCode.slice(0, 40);
  const target = findTerm(termId);
  if (target.id !== found.term.id && target.courses.length >= MAX_COURSES) { showToast(`A term can hold ${MAX_COURSES} courses.`); return; }
  commit(() => {
    found.course.code = code;
    found.course.grade = Number.isFinite(grade) ? grade : null;
    if (target.id !== found.term.id) {
      found.term.courses = found.term.courses.filter((course) => course.id !== found.course.id);
      target.courses.push(found.course);
    }
  }, "Saved");
};

/* ---------- wiring ---------- */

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
  $("#password").focus();
};

const loadPlan = async () => {
  const { plan: saved } = await request("courses");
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
    await request("login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
    });
    $("#password").value = "";
    await loadPlan();
  } catch (error) {
    status.textContent = error.message;
    status.dataset.state = "error";
  } finally {
    button.disabled = false;
  }
});

$("#logout-button").addEventListener("click", async () => {
  if (dirty) await save();
  try { await request("logout", { method: "POST" }); } finally {
    plan = null;
    history = [];
    showLogin();
  }
});

undoButton.addEventListener("click", undo);
document.addEventListener("keydown", (event) => {
  if (app.hidden || addDialog.open || courseDialog.open) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "z" && !typing) {
    event.preventDefault();
    undo();
  }
});

$("#export-button").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" });
  const link = h("a", { href: URL.createObjectURL(blob), download: `course-plan-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

$("#import-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported?.terms) || !Array.isArray(imported?.majors)) throw new Error("That file isn't a course plan.");
    commit(() => { plan = { version: 1, majors: imported.majors, terms: imported.terms }; }, "Imported plan (undo to go back)");
  } catch (error) {
    showToast(error.message || "That file couldn't be read.");
  }
});

for (const dialog of [addDialog, courseDialog]) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest("[data-close]")) dialog.close();
  });
}

$("#add-code").addEventListener("input", updateAddHint);
$("#add-term").addEventListener("change", renderSuggestions);
$("#add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (addCourse($("#add-term").value, $("#add-code").value)) {
    $("#add-code").value = "";
    updateAddHint();
    renderSuggestions();
    $("#add-code").focus();
  }
});

$("#course-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveCourseDialog();
  courseDialog.close();
});
$("#course-drop").addEventListener("click", () => {
  const id = editingCourse;
  courseDialog.close();
  dropCourse(id);
});

for (const button of document.querySelectorAll(".view-tabs button")) {
  button.addEventListener("click", () => {
    document.querySelector(".layout").dataset.view = button.dataset.view;
    for (const other of document.querySelectorAll(".view-tabs button")) other.setAttribute("aria-pressed", String(other === button));
  });
}

window.addEventListener("beforeunload", (event) => {
  if (dirty || saving) { event.preventDefault(); event.returnValue = ""; }
});

$("#course-options").replaceChildren(...Object.entries(COURSE_TITLES).map(([code, title]) => h("option", { value: code }, title)));

request("courses")
  .then(({ plan: saved }) => {
    plan = saved || starterPlan();
    plan.terms = sortTerms(plan.terms);
    showView(app);
    render();
    setSaveStatus(saved ? "Saved" : "Not saved yet", saved ? "success" : "");
  })
  .catch((error) => (error.status === 401 ? showLogin() : showLogin(error.message)));
