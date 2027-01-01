import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const engine = await import(pathToFileURL(root + '/courses/plan-engine.mjs'));
const { validateCoursePlan, COURSE_PLAN_KEY } = await import(pathToFileURL(root + '/functions/_lib/course-plan.js'));
const { onRequest: admin } = await import(pathToFileURL(root + '/functions/api/admin/[[path]].js'));

const { normalizeCode, termState, nextTerm, evaluatePlan, prereqGaps, computeAverages } = engine;

// Codes
assert.equal(normalizeCode('math135'), 'MATH 135');
assert.equal(normalizeCode(' emls 129r '), 'EMLS 129R');
assert.equal(normalizeCode('Non-math elective'), null);
assert.equal(normalizeCode('econ 2'), null);
assert.equal(normalizeCode('pd11'), 'PD 11');

// Terms: Fall = Sep–Dec, Winter = Jan–Apr, Spring = May–Aug
const dec = new Date('2026-12-07T12:00:00');
assert.equal(termState({ season: 'F', year: 2026 }, dec), 'current');
assert.equal(termState({ season: 'S', year: 2026 }, dec), 'done');
assert.equal(termState({ season: 'W', year: 2027 }, dec), 'future');
assert.deepEqual(nextTerm({ season: 'F', year: 2026 }), { season: 'W', year: 2027 });
assert.deepEqual(nextTerm({ season: 'W', year: 2027 }), { season: 'S', year: 2027 });

let n = 0;
const term = (label, season, year, type, codes = []) => ({
  id: `t${++n}`, label, season, year, type, note: '',
  courses: codes.map((code) => (typeof code === 'string' ? { id: `c${++n}`, code, grade: null } : { id: `c${++n}`, grade: null, ...code })),
});
const plan = {
  version: 1,
  majors: ['cm', 'stat'],
  terms: [
    term('1A', 'F', 2025, 'study', ['MATH 135', 'MATH 137', 'CS 135', 'ECON 101', 'COMMST 100']),
    term('1B', 'W', 2026, 'study', ['MATH 136', 'MATH 138', 'CS 136', 'ECON 102', { code: 'PSYCH 101', grade: 40 }]),
    term('2A', 'F', 2026, 'study', ['MATH 235', 'STAT 230', 'CS 234', 'CO 250', 'ECON 206', 'PD 1']),
    term('WT1', 'W', 2027, 'work', ['PD 11']),
    term('2B', 'S', 2027, 'study', ['MATH 237', 'MATH 239', 'STAT 231', 'CS 230', 'STAT 330']),
    term('3A', 'F', 2027, 'study', ['CS 371', 'CS 246', 'CS 475', 'STAT 341']),
  ],
};
const result = evaluatePlan(plan, dec);
const item = (program, id) => program.items.find((entry) => entry.req.id === id);
const cm = result.majors.find((major) => major.program.id === 'cm');
const stat = result.majors.find((major) => major.program.id === 'stat');

assert.equal(item(result.degree, 'cs1').status, 'met');
assert.equal(item(result.degree, 'linalg2').status, 'progress', 'a current-term course is in progress');
assert.equal(item(result.degree, 'stats').status, 'planned');
assert.equal(item(result.degree, 'comm-2').status, 'missing');
assert.equal(item(result.degree, 'failed').status, 'met');
assert.match(item(result.degree, 'failed').summary, /PSYCH 101/);
const units = item(result.degree, 'units').units;
assert.deepEqual(units, { done: 4.5, current: 2.5, future: 4.5 }, 'PD and failed courses carry no units');

// Cross-listed CS 371 satisfies AMATH 242
assert.equal(item(cm, 'cm-all').status, 'planned');
assert.ok(item(cm, 'cm-all').used.some((entry) => entry.code === 'CS 371'));
// Foundational courses need different subjects: CO 250 + a CS course
const foundation = item(cm, 'foundation').used.map((entry) => entry.subject);
assert.equal(new Set(foundation).size, 2);
assert.equal(item(cm, 'core').status, 'planned');
assert.equal(item(cm, 'cm-additional').status, 'missing');
assert.equal(item(cm, 'concentration').status, 'progress', 'ECON 101/102 done, ECON 206 in progress');
assert.equal(item(stat, 'stat-all').have, 1);
assert.ok(item(stat, 'stat-all').suggest.includes('STAT 331'));
assert.ok(result.usage.get(item(cm, 'calc3').used[0].id).includes('STAT'), 'courses shared between majors are tagged with both');

// Co-op
assert.equal(item(result.coop, 'pd-timing').status, 'planned', 'PD 1 in 2A, PD 11 in the first work term');
assert.equal(item(result.coop, 'pd-count').have, 2);
assert.equal(item(result.coop, 'work-terms').status, 'missing');

// Prerequisite hints flag STAT 330 placed alongside MATH 237
const stat330 = result.entries.find((entry) => entry.code === 'STAT 330');
assert.deepEqual(prereqGaps(result.entries).get(stat330.id), ['MATH 237']);

// Averages: PSYCH 101 (40) counts toward CAV but not MAV; ungraded courses are skipped
const graded = JSON.parse(JSON.stringify(plan));
graded.terms[0].courses[0].grade = 90; // MATH 135
graded.terms[0].courses[2].grade = 80; // CS 135
graded.terms[1].courses[2].grade = 70; // CS 136
const averages = computeAverages(evaluatePlan(graded, dec).entries);
assert.equal(averages.cav.n, 4);
assert.equal(averages.cav.avg, (90 + 80 + 70 + 40) / 4);
assert.equal(averages.mav.avg, 80);
assert.deepEqual(averages.subjects.map((item) => [item.subject, item.avg]), [['CS', 75], ['MATH', 90], ['PSYCH', 40]]);
assert.equal(computeAverages(result.entries).cav.n, 1, 'only the failed PSYCH grade in the base plan');

// Validation
assert.deepEqual(validateCoursePlan(plan).terms.length, plan.terms.length);
for (const bad of [
  null, [], { majors: [], terms: 'x' }, { majors: ['law'], terms: [] },
  { majors: [], terms: [{ id: 't', season: 'X', year: 2026, type: 'study', courses: [] }] },
  { majors: [], terms: [{ id: 't', season: 'F', year: 2026, type: 'study', courses: [{ id: 'c', code: 'MATH 135', grade: 120 }] }] },
  { majors: [], terms: [{ id: 'bad id!', season: 'F', year: 2026, type: 'study', courses: [] }] },
  { majors: [], terms: [{ id: 't', season: 'W', year: 2027, type: 'work', courses: [{ id: 'a', code: 'PD 1', grade: null }, { id: 'b', code: 'PD 11', grade: null }] }] },
]) assert.throws(() => validateCoursePlan(bad), undefined, JSON.stringify(bad));

// API: private, same-origin, stored in R2
let stored = null;
const bucket = {
  async head() { return null; },
  async get(key) { if (key.startsWith('sign-in/')) return null; assert.equal(key, COURSE_PLAN_KEY); return stored === null ? null : { json: async () => JSON.parse(stored), uploaded: new Date() }; },
  async put(key, body) { if (key.startsWith('sign-in/')) return; assert.equal(key, COURSE_PLAN_KEY); stored = body; },
  async list() { return { objects: [] }; },
  async delete() {},
};
const env = { RESUMES: bucket, ADMIN_PASSWORD: 'test-password', ADMIN_SESSION_SECRET: 'test-only-session-secret' };
const call = (route, method = 'GET', body, cookie, origin = 'https://portfolio.test') => admin({
  env,
  request: new Request('https://portfolio.test/api/admin/' + route, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }),
});
assert.equal((await call('courses')).status, 401);
assert.equal((await call('courses', 'POST', plan)).status, 401);
const login = await call('login', 'POST', { email: 'jsatimov@uwaterloo.ca', password: 'test-password' });
const cookie = login.headers.get('set-cookie').split(';')[0];
assert.deepEqual(await (await call('courses', 'GET', undefined, cookie)).json(), { plan: null, updatedAt: null });
assert.equal((await call('courses', 'POST', plan, cookie, 'https://other.test')).status, 403);
assert.equal((await call('courses', 'POST', { majors: ['law'], terms: [] }, cookie)).status, 400);
assert.equal((await call('courses', 'POST', plan, cookie)).status, 200);
const loaded = await (await call('courses', 'GET', undefined, cookie)).json();
assert.deepEqual(loaded.plan, validateCoursePlan(plan));

console.log('course plan tests passed');
