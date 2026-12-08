// The course plan is personal, so it is stored only in R2 behind the admin
// session and never checked in. This module validates what the page saves.
export const COURSE_PLAN_KEY = "courses/plan.json";
export const MAX_COURSE_PLAN_BYTES = 200 * 1024;

const SEASONS = new Set(["W", "S", "F"]);
const TYPES = new Set(["study", "work", "off"]);
const MAJORS = new Set(["cm", "stat", "co", "amsc"]);

const fail = (message) => {
  throw new Error(message);
};

const text = (value, max, label) => {
  if (typeof value !== "string" || value.length > max) fail(`${label} must be text of at most ${max} characters.`);
  return value;
};

const id = (value, label) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(value)) fail(`${label} has an invalid id.`);
  return value;
};

/** Returns a clean copy of a plan, or throws with a readable message. */
export const validateCoursePlan = (plan) => {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) fail("The plan must be an object.");
  if (!Array.isArray(plan.majors) || plan.majors.length > MAJORS.size) fail("Majors must be a list.");
  const majors = [...new Set(plan.majors)];
  for (const major of majors) if (!MAJORS.has(major)) fail(`Unknown major: ${major}.`);
  if (!Array.isArray(plan.terms) || plan.terms.length > 40) fail("Terms must be a list of at most 40.");

  const termIds = new Set();
  const courseIds = new Set();
  const terms = plan.terms.map((term, index) => {
    const label = `Term ${index + 1}`;
    if (!term || typeof term !== "object") fail(`${label} is not valid.`);
    const termId = id(term.id, label);
    if (termIds.has(termId)) fail(`${label} repeats an id.`);
    termIds.add(termId);
    if (!SEASONS.has(term.season)) fail(`${label} needs a season of W, S or F.`);
    if (!Number.isInteger(term.year) || term.year < 2000 || term.year > 2100) fail(`${label} needs a year.`);
    if (!TYPES.has(term.type)) fail(`${label} must be a study, work or off term.`);
    if (!Array.isArray(term.courses) || term.courses.length > 12) fail(`${label} can hold at most 12 courses.`);
    if (term.type === "work" && term.courses.length > 1) fail(`${label} is a work term and can hold one course.`);
    return {
      id: termId,
      label: text(term.label ?? "", 24, `${label} name`),
      season: term.season,
      year: term.year,
      type: term.type,
      note: text(term.note ?? "", 500, `${label} note`),
      courses: term.courses.map((course) => {
        if (!course || typeof course !== "object") fail(`${label} has an invalid course.`);
        const courseId = id(course.id, `A course in ${label}`);
        if (courseIds.has(courseId)) fail(`${label} repeats a course id.`);
        courseIds.add(courseId);
        const code = text(course.code, 40, `A course in ${label}`).trim();
        if (!code) fail(`A course in ${label} is empty.`);
        const grade = course.grade ?? null;
        if (grade !== null && (typeof grade !== "number" || !Number.isFinite(grade) || grade < 0 || grade > 100)) {
          fail(`The grade for ${code} must be between 0 and 100.`);
        }
        return { id: courseId, code, grade };
      }),
    };
  });

  return { version: 1, majors, terms };
};
