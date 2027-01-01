import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const load = (path) => import(pathToFileURL(`${process.cwd()}/${path}`));
const { MAX_TRIES, SIGN_IN_PREFIX, WAIT_MS, networkOf, takeTry } = await load('functions/_lib/sign-in-limit.js');
const { onRequest: admin } = await load('functions/api/admin/[[path]].js');

// A stand-in for R2 that answers late and keeps to conditions, like the real one
const makeBucket = () => {
  const store = new Map();
  let version = 0;
  const late = () => new Promise((resolve) => { setTimeout(resolve, Math.random() * 4); });
  return {
    store,
    async head() { return null; },
    async get(key) { await late(); const object = store.get(key); return object ? { ...object, json: async () => JSON.parse(object.body) } : null; },
    async put(key, body, { onlyIf } = {}) {
      await late();
      const now = store.get(key);
      if (onlyIf instanceof Headers ? now : onlyIf && now?.etag !== onlyIf.etagMatches) return null;
      store.set(key, { body, etag: `v${version += 1}`, uploaded: new Date() });
      return {};
    },
    async list({ prefix }) { return { objects: [...store].filter(([key]) => key.startsWith(prefix)).map(([key, { uploaded }]) => ({ key, uploaded })) }; },
    async delete(keys) { for (const key of keys) store.delete(key); },
  };
};

const email = 'jsatimov@uwaterloo.ca';
const setUp = (bucket = makeBucket()) => {
  const env = { RESUMES: bucket, ADMIN_PASSWORD: 'right', ADMIN_SESSION_SECRET: 'test-only-session-secret' };
  return { bucket, signIn: async (password, address = '203.0.113.7', who = email) => {
    const response = await admin({ env, request: new Request('https://portfolio.test/api/admin/login', { method: 'POST', headers: { Origin: 'https://portfolio.test', 'CF-Connecting-IP': address }, body: JSON.stringify({ email: who, password }) }) });
    return { status: response.status, wait: response.headers.get('Retry-After'), cookie: response.headers.get('Set-Cookie'), ...(await response.json()) };
  } };
};
/** Moves every kept try back in time. */
const later = ({ store }, ms) => {
  for (const object of store.values()) {
    const kept = JSON.parse(object.body);
    object.body = JSON.stringify({ ...kept, last: kept.last - ms });
    object.uploaded = new Date(object.uploaded - ms);
  }
};

// Five wrong tries, then even the right password has to wait
{
  const { bucket, signIn } = setUp();
  const said = [];
  for (let i = 0; i < MAX_TRIES; i += 1) said.push(await signIn('wrong'));
  assert.deepEqual(said.map(({ status }) => status), [401, 401, 401, 401, 429]);
  assert.deepEqual(said.map(({ triesLeft }) => triesLeft), [4, 3, 2, 1, undefined]);
  assert.match(said[3].error, /1 try left/);
  assert.match(said[4].error, /15 minutes/);
  const blocked = await signIn('right');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.cookie, null);
  assert.ok(Number(blocked.wait) > 890 && Number(blocked.wait) <= 900);
  // Trying while blocked doesn't make the wait longer
  later(bucket, WAIT_MS / 2);
  await signIn('wrong');
  later(bucket, WAIT_MS / 2);
  // One more try after the wait, and a wrong one waits again
  assert.equal((await signIn('wrong')).status, 429);
  assert.equal((await signIn('right')).status, 429);
  // Other networks aren't affected
  assert.equal((await signIn('right', '198.51.100.1')).status, 200);
  later(bucket, WAIT_MS);
  const back = await signIn('right');
  assert.equal(back.status, 200);
  assert.match(back.cookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal(bucket.store.size, 0, 'the right password forgets the wrong ones');
  assert.equal((await signIn('wrong')).triesLeft, 4);
}

// A wrong email counts too, and doesn't say which part was wrong
{
  const { signIn } = setUp();
  const [one, two] = [await signIn('right', undefined, 'someone@example.com'), await signIn('wrong')];
  assert.equal(one.error, two.error);
  assert.deepEqual([one.triesLeft, two.triesLeft], [4, 3]);
}

// Sent all at once, no more than five are ever looked at
{
  const { bucket, signIn } = setUp();
  const said = await Promise.all(Array.from({ length: 60 }, () => signIn('wrong')));
  assert.ok(said.filter(({ status }) => status === 401).length < MAX_TRIES);
  assert.ok(said.every(({ error }) => !/1[6-9] minutes/.test(error)));
  const [{ body }] = bucket.store.values();
  assert.ok(JSON.parse(body).tries <= MAX_TRIES);
}

// A day without a wrong try starts over, and old tries are tidied away
{
  const { bucket, signIn } = setUp();
  for (let i = 0; i < MAX_TRIES; i += 1) await signIn('wrong', '192.0.2.1');
  later(bucket, 25 * 60 * 60 * 1000);
  assert.equal((await signIn('wrong', '192.0.2.1')).triesLeft, 4);
  later(bucket, 25 * 60 * 60 * 1000);
  await signIn('right', '192.0.2.2');
  assert.equal(bucket.store.size, 0);
}

// Nobody signs in when tries can't be counted
for (const bucket of [undefined, { async get() { throw new Error('down'); } }]) {
  const env = { RESUMES: bucket, ADMIN_PASSWORD: 'right', ADMIN_SESSION_SECRET: 'secret' };
  const response = await admin({ env, request: new Request('https://portfolio.test/api/admin/login', { method: 'POST', body: JSON.stringify({ email, password: 'right' }) }) });
  assert.equal(response.status, 503);
}
assert.deepEqual(await takeTry({ async get() { return null; }, async put() { throw new Error('too quick'); } }, 'key'), { waitMs: 1000 });

// One home is one network, however its address is written
assert.equal(networkOf('203.0.113.7'), '203.0.113.7');
assert.equal(networkOf('::ffff:203.0.113.7'), '203.0.113.7');
for (const same of ['2001:db8:1:2:3:4:5:6', '2001:0DB8:0001:0002::1', '2001:db8:1:2::']) assert.equal(networkOf(same), '2001:db8:1:2');
assert.equal(networkOf('2001:db8::1'), '2001:db8:0:0');
assert.notEqual(networkOf('2001:db8:1:3::1'), networkOf('2001:db8:1:2::1'));
assert.equal(networkOf(null), 'unknown');

// Addresses aren't kept in a readable form
{
  const { bucket, signIn } = setUp();
  await signIn('wrong');
  const [[key, { body }]] = bucket.store;
  assert.ok(key.startsWith(SIGN_IN_PREFIX));
  assert.ok(!`${key}${body}`.includes('203.0.113'));
}

// The sign-in screens don't fill anything in
for (const page of ['admin', 'courses', 'closet']) assert.ok(!(await readFile(`${page}/index.html`, 'utf8')).includes(email), page);

console.log('sign-in tests passed');
