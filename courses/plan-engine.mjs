import { CROSS_LISTS, DEGREE, COOP, MAJORS, MATH_SUBJECTS, PREREQ_HINTS } from "./programs.mjs";

export const SEASONS = { W: "Winter", S: "Spring", F: "Fall" };
const SEASON_ORDER = { W: 0, S: 1, F: 2 };
const STATE_RANK = { done: 0, current: 1, future: 2 };
const COURSE_UNITS = 0.5;

const EQUIVALENT = new Map();
for (const group of CROSS_LISTS) for (const code of group) EQUIVALENT.set(code, group);

/** "math135" → "MATH 135"; anything that is not a course code → null. */
export const normalizeCode = (value) => {
  const match = String(value || "").trim().toUpperCase().match(/^([A-Z]{2,7})\s*(\d{1,3})([A-Z]?)$/);
  if (!match) return null;
  // Courses have three-digit numbers; only PD courses (PD 1, PD 11…) are shorter.
  if (match[1] !== "PD" && match[2].length !== 3) return null;
  return `${match[1]} ${match[2]}${match[3]}`;
};

export const parseCode = (code) => {
  const [subject, number] = code.split(" ");
  const digits = Number.parseInt(number, 10);
  return { subject, number, level: subject === "PD" ? 0 : Math.floor(digits / 100) * 100 };
};

export const equivalents = (code) => EQUIVALENT.get(code) || [code];
const sameCourse = (a, b) => a === b || equivalents(a).includes(b);

export const termKey = (term) => term.year * 3 + SEASON_ORDER[term.season];
export const currentTermKey = (date = new Date()) => {
  const month = date.getMonth();
  return date.getFullYear() * 3 + (month < 4 ? 0 : month < 8 ? 1 : 2);
};
export const termState = (term, date = new Date()) => {
  const key = termKey(term);
  const now = currentTermKey(date);
  return key < now ? "done" : key === now ? "current" : "future";
};
export const nextTerm = ({ season, year }) =>
  season === "W" ? { season: "S", year } : season === "S" ? { season: "F", year } : { season: "W", year: year + 1 };

export const sortTerms = (terms) => [...terms].sort((a, b) => termKey(a) - termKey(b));

/** Every course in the plan, flattened with what the checker needs to know. */
export const collectCourses = (plan, date = new Date()) => {
  const entries = [];
  for (const term of sortTerms(plan.terms)) {
    const state = termState(term, date);
    for (const course of term.courses) {
      const code = normalizeCode(course.code);
      const grade = Number.isFinite(course.grade) ? course.grade : null;
      const entry = {
        id: course.id,
        termId: term.id,
        termKey: termKey(term),
        termType: term.type,
        state,
        grade,
        code,
        label: code || String(course.code || "").trim(),
        placeholder: !code,
        failed: grade !== null && grade < 50,
      };
      if (code) {
        const { subject, level } = parseCode(code);
        Object.assign(entry, { subject, level, isPD: subject === "PD", isMath: MATH_SUBJECTS.includes(subject) });
      } else {
        entry.isMath = false;
        entry.isPD = false;
        entry.nonMathPlaceholder = /non[\s-]?math/i.test(entry.label);
      }
      entries.push(entry);
    }
  }
  return entries;
};

const usable = (entry) => entry.code && !entry.isPD && !entry.failed;
const byBest = (a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || a.termKey - b.termKey;
const worstState = (entries) => entries.reduce((worst, entry) => (STATE_RANK[entry.state] > STATE_RANK[worst] ? entry.state : worst), "done");
const statusFromState = (state) => ({ done: "met", current: "progress", future: "planned" })[state];

const matchesFilter = (entry, filter) => {
  if (filter.anyOf) return filter.anyOf.some((part) => matchesFilter(entry, part));
  if (filter.from && !filter.from.some((code) => sameCourse(code, entry.code))) return false;
  if (filter.subjects && !filter.subjects.includes(entry.subject)) return false;
  if (filter.minLevel && entry.level < filter.minLevel) return false;
  if (filter.maxLevel && entry.level > filter.maxLevel) return false;
  return true;
};

export const plannedCodes = (entries) => new Set(entries.filter((entry) => entry.code).flatMap((entry) => equivalents(entry.code)));

const evaluatePick = (req, entries, consumed, inPlan) => {
  const free = entries.filter((entry) => usable(entry) && !consumed.has(entry.id)).sort(byBest);
  const chosen = [];
  const takenIds = new Set();
  const perOption = req.options.map((option) => free.find((entry) => option.some((code) => sameCourse(code, entry.code))));
  const order = req.options.map((option, index) => index).filter((index) => perOption[index]);
  order.sort((a, b) => byBest(perOption[a], perOption[b]));
  const subjects = new Set();
  const satisfied = new Set();
  for (const index of order) {
    if (chosen.length >= req.n) break;
    let entry = perOption[index];
    if (takenIds.has(entry.id)) {
      entry = free.find((candidate) => !takenIds.has(candidate.id) && req.options[index].some((code) => sameCourse(code, candidate.code)));
      if (!entry) continue;
    }
    if (req.distinctSubjects && subjects.has(entry.subject)) continue;
    chosen.push(entry);
    takenIds.add(entry.id);
    subjects.add(entry.subject);
    satisfied.add(index);
  }
  const suggest = req.options
    .filter((option, index) => !satisfied.has(index))
    .flat()
    .filter((code) => !inPlan.has(code));
  return { chosen, need: req.n, suggest };
};

const evaluateFilter = (req, entries, consumed, inPlan) => {
  const candidates = entries.filter((entry) => usable(entry) && !consumed.has(entry.id) && matchesFilter(entry, req)).sort(byBest);
  const chosen = [];
  const take = (entry) => { if (entry && !chosen.includes(entry) && chosen.length < req.n) chosen.push(entry); };
  if (req.minAtLevel) {
    candidates.filter((entry) => entry.level >= req.minAtLevel.level).slice(0, req.minAtLevel.count).forEach(take);
  }
  if (req.minDistinctSubjects) {
    for (const entry of candidates) {
      const subjects = new Set(chosen.map((item) => item.subject));
      if (subjects.size >= req.minDistinctSubjects) break;
      if (!subjects.has(entry.subject)) take(entry);
    }
  }
  candidates.forEach(take);

  const notes = [];
  if (req.minAtLevel) {
    const atLevel = chosen.filter((entry) => entry.level >= req.minAtLevel.level).length;
    if (atLevel < req.minAtLevel.count) notes.push(`needs ${req.minAtLevel.count - atLevel} more ${req.minAtLevel.level}-level`);
  }
  if (req.minDistinctSubjects) {
    const distinct = new Set(chosen.map((entry) => entry.subject)).size;
    if (distinct < req.minDistinctSubjects) notes.push(`needs ${req.minDistinctSubjects} different subjects`);
  }
  const fromList = req.from || (req.anyOf || []).flatMap((part) => part.from || []);
  const suggest = fromList.filter((code) => !inPlan.has(code));
  return { chosen, need: req.n, suggest, notes };
};

const evaluateConcentration = (req, entries, consumed) => {
  let best = { chosen: [], subject: null };
  for (const subject of req.subjects) {
    const pool = entries.filter((entry) => usable(entry) && !consumed.has(entry.id) && entry.subject === subject).sort(byBest);
    const chosen = [];
    const above = pool.filter((entry) => entry.level >= req.minAbove.level).slice(0, req.minAbove.count);
    above.forEach((entry) => chosen.push(entry));
    for (const entry of pool) if (chosen.length < req.n && !chosen.includes(entry)) chosen.push(entry);
    const ok = (list) => list.length >= req.n && list.filter((entry) => entry.level >= req.minAbove.level).length >= req.minAbove.count;
    const better = ok(chosen) && !ok(best.chosen)
      || (ok(chosen) === ok(best.chosen) && (chosen.length > best.chosen.length
        || (chosen.length === best.chosen.length && chosen.length && STATE_RANK[worstState(chosen)] < STATE_RANK[worstState(best.chosen)])));
    if (better) best = { chosen: chosen.slice(0, req.n), subject };
  }
  const notes = [];
  const atLevel = best.chosen.filter((entry) => entry.level >= req.minAbove.level).length;
  if (best.chosen.length >= req.n && atLevel < req.minAbove.count) notes.push(`needs one at the ${req.minAbove.level} level or above`);
  if (best.subject && best.chosen.length < req.n) notes.push(`closest: ${best.subject}`);
  return { chosen: best.chosen, need: req.n, suggest: [], notes };
};

const unitStatus = (done, current, planned, min) =>
  done >= min ? "met" : done + current >= min ? "progress" : done + current + planned >= min ? "planned" : "missing";

const countUnits = (entries, scope) => {
  const totals = { done: 0, current: 0, future: 0 };
  for (const entry of entries) {
    if (entry.isPD || entry.failed) continue;
    if (scope === "math" && !entry.isMath) continue;
    if (scope === "nonmath" && (entry.isMath || (entry.placeholder && !entry.nonMathPlaceholder))) continue;
    totals[entry.state] += COURSE_UNITS;
  }
  return totals;
};

const formatUnits = (value) => value.toFixed(1);

const evaluateRequirement = (req, entries, consumed, inPlan, plan, date) => {
  if (req.kind === "pick" || req.kind === "filter" || req.kind === "concentration") {
    const result = req.kind === "pick"
      ? evaluatePick(req, entries, consumed, inPlan)
      : req.kind === "filter"
        ? evaluateFilter(req, entries, consumed, inPlan)
        : evaluateConcentration(req, entries, consumed);
    const complete = result.chosen.length >= result.need && !(result.notes || []).some((note) => note.startsWith("needs"));
    result.chosen.forEach((entry) => consumed.add(entry.id));
    return {
      status: complete ? statusFromState(worstState(result.chosen)) : "missing",
      used: result.chosen,
      have: result.chosen.length,
      need: result.need,
      notes: result.notes || [],
      suggest: complete ? [] : [...new Set(result.suggest)].slice(0, 16),
    };
  }

  if (req.kind === "units") {
    const totals = countUnits(entries, req.scope);
    return {
      status: unitStatus(totals.done, totals.current, totals.future, req.min),
      units: totals,
      summary: `${formatUnits(totals.done)} done · ${formatUnits(totals.current)} now · ${formatUnits(totals.future)} planned of ${formatUnits(req.min)}`,
      used: [],
    };
  }

  if (req.kind === "average") {
    const graded = entries.filter((entry) => entry.grade !== null && !entry.isPD);
    if (!graded.length) return { status: "info", summary: "Add grades to your courses to track this", used: [] };
    const average = graded.reduce((sum, entry) => sum + entry.grade, 0) / graded.length;
    const mathGraded = graded.filter((entry) => entry.isMath);
    const mathAverage = mathGraded.length ? mathGraded.reduce((sum, entry) => sum + entry.grade, 0) / mathGraded.length : null;
    return {
      status: average >= req.min ? "met" : "missing",
      summary: `${average.toFixed(1)}% over ${graded.length} graded${mathAverage === null ? "" : ` · math ${mathAverage.toFixed(1)}%`}`,
      used: [],
    };
  }

  if (req.kind === "failed") {
    const failed = entries.filter((entry) => entry.failed && !entry.isPD);
    const units = failed.length * COURSE_UNITS;
    return {
      status: units <= req.max ? "met" : "missing",
      summary: failed.length ? `${formatUnits(units)} failed units (${failed.map((entry) => entry.label).join(", ")})` : "No failed courses",
      used: failed,
    };
  }

  if (req.kind === "workTerms") {
    const terms = plan.terms.filter((term) => term.type === "work");
    const totals = { done: 0, current: 0, future: 0 };
    for (const term of terms) totals[termState(term, date)] += 1;
    return {
      status: unitStatus(totals.done, totals.current, totals.future, req.min),
      summary: `${totals.done} done · ${totals.current} now · ${totals.future} planned of ${req.min}`,
      used: [],
    };
  }

  if (req.kind === "pd") {
    const pds = entries.filter((entry) => entry.isPD && !entry.failed).sort(byBest);
    const used = pds.slice(0, req.min);
    const complete = used.length >= req.min;
    return {
      status: complete ? statusFromState(worstState(used)) : "missing",
      used,
      have: used.length,
      need: req.min,
      notes: [],
      suggest: complete ? [] : ["PD 1", "PD 11", "PD 2", "PD 3", "PD 4", "PD 5", "PD 6", "PD 7", "PD 8", "PD 9", "PD 10", "PD 12"].filter((code) => !inPlan.has(code)),
    };
  }

  if (req.kind === "pdTiming") {
    const workTerms = sortTerms(plan.terms.filter((term) => term.type === "work"));
    if (!workTerms.length) return { status: "info", summary: "No work terms in the plan", used: [] };
    const first = workTerms[0];
    const firstKey = termKey(first);
    const pd1 = entries.find((entry) => entry.code === "PD 1" && !entry.failed && entry.termKey < firstKey);
    const pd11 = entries.find((entry) => entry.code === "PD 11" && !entry.failed && entry.termKey === firstKey);
    const used = [pd1, pd11].filter(Boolean);
    const notes = [];
    if (!pd1) notes.push(`PD 1 before ${SEASONS[first.season]} ${first.year}`);
    if (!pd11) notes.push(`PD 11 during ${first.label || "the first work term"}`);
    return {
      status: used.length === 2 ? statusFromState(worstState(used)) : "missing",
      used,
      notes,
      suggest: [!pd1 && "PD 1", !pd11 && "PD 11"].filter(Boolean).filter((code) => !inPlan.has(code)),
    };
  }

  return { status: "info", used: [] };
};

export const evaluateProgram = (program, entries, plan, date = new Date()) => {
  const consumed = new Set();
  const inPlan = plannedCodes(entries);
  const items = program.requirements.map((req) => ({ req, ...evaluateRequirement(req, entries, consumed, inPlan, plan, date) }));
  const counts = { met: 0, progress: 0, planned: 0, missing: 0, info: 0 };
  for (const item of items) counts[item.status] += 1;
  return { program, items, counts };
};

/** Requirement results for the degree, co-op and each selected major. */
export const evaluatePlan = (plan, date = new Date()) => {
  const entries = collectCourses(plan, date);
  const selected = MAJORS.filter((major) => (plan.majors || []).includes(major.id));
  const majors = selected.map((major) => evaluateProgram(major, entries, plan, date));
  const usage = new Map();
  for (const result of majors) {
    for (const item of result.items) {
      for (const entry of item.used || []) {
        if (!usage.has(entry.id)) usage.set(entry.id, []);
        if (!usage.get(entry.id).includes(result.program.short)) usage.get(entry.id).push(result.program.short);
      }
    }
  }
  return {
    entries,
    degree: evaluateProgram(DEGREE, entries, plan, date),
    coop: evaluateProgram(COOP, entries, plan, date),
    majors,
    usage,
  };
};

/** Usual earlier courses (from PREREQ_HINTS) that are not placed in an earlier term. */
export const prereqGaps = (entries) => {
  const gaps = new Map();
  for (const entry of entries) {
    const hint = entry.code && PREREQ_HINTS[entry.code];
    if (!hint) continue;
    const earlier = entries.filter((other) => other.code && !other.failed && other.termKey < entry.termKey);
    const missing = hint.filter((group) => !group.some((code) => earlier.some((other) => sameCourse(code, other.code))));
    if (missing.length) gaps.set(entry.id, missing.map((group) => group[0]));
  }
  return gaps;
};

export const unitsFor = (entries) => entries.filter((entry) => !entry.isPD).length * COURSE_UNITS;

/**
 * Averages from entered grades: CAV (every graded course), MAV (math courses)
 * and one per subject (CSAV, STATAV…). Each course weighs the same (0.5 units);
 * failed grades count, PD courses and placeholders don't.
 */
export const computeAverages = (entries) => {
  const graded = entries.filter((entry) => entry.code && !entry.isPD && entry.grade !== null);
  const mean = (list) => (list.length ? { avg: list.reduce((sum, entry) => sum + entry.grade, 0) / list.length, n: list.length } : null);
  const bySubject = new Map();
  for (const entry of graded) {
    if (!bySubject.has(entry.subject)) bySubject.set(entry.subject, []);
    bySubject.get(entry.subject).push(entry);
  }
  const subjects = [...bySubject.entries()]
    .map(([subject, list]) => ({ subject, ...mean(list) }))
    .sort((a, b) => b.n - a.n || a.subject.localeCompare(b.subject));
  return { cav: mean(graded), mav: mean(graded.filter((entry) => entry.isMath)), subjects };
};
