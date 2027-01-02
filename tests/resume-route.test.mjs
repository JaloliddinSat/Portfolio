import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const load = (path) => import(pathToFileURL(`${process.cwd()}/${path}`));
const { onRequest } = await load('functions/resume/[[path]].js');

const body = 'uploaded pdf';
const addresses = ['/resume', '/resume/', '/resume/resume.pdf'];

// Like the real R2: a range comes back even when none was asked for
const bucket = {
  async get(key, { range }) {
    assert.equal(key, 'resume/resume.pdf');
    const [, from, to] = range.get('Range')?.match(/^bytes=(\d+)-(\d+)$/) || [];
    const offset = Number(from ?? 0);
    const length = to === undefined ? body.length : Number(to) - offset + 1;
    return {
      body: body.slice(offset, offset + length), size: body.length, httpEtag: '"1"', range: { offset, length },
      writeHttpMetadata: (headers) => headers.set('Content-Type', 'application/pdf'),
    };
  },
};
const ASSETS = { fetch: async (request) => new Response(new URL(request.url).pathname) };
const open = (path, init, env = { RESUMES: bucket, ASSETS }) => onRequest({ request: new Request(`https://example.com${path}`, init), env });

for (const path of addresses) {
  const response = await open(path);
  assert.equal(response.status, 200, `${path} sends the whole file`);
  assert.equal(response.headers.get('Content-Type'), 'application/pdf');
  assert.equal(response.headers.get('Content-Range'), null);
  assert.equal(await response.text(), body);
}
assert.equal((await open('/resume?v=1')).status, 200, "admin's cache-busting link works");
console.log('PASS: /resume and the older address both serve the uploaded PDF');

const part = await open('/resume', { headers: { Range: 'bytes=0-3' } });
assert.equal(part.status, 206);
assert.equal(part.headers.get('Content-Range'), `bytes 0-3/${body.length}`);
assert.equal(await part.text(), 'uplo');
const head = await open('/resume', { method: 'HEAD' });
assert.equal(head.status, 200);
assert.equal(head.headers.get('Content-Length'), String(body.length));
assert.equal((await open('/resume', { method: 'POST' })).status, 405);
console.log('PASS: part, header-only and refused requests');

for (const env of [{ ASSETS }, { ASSETS, RESUMES: { get: async () => null } }]) {
  for (const path of addresses) assert.equal(await (await open(path, {}, env)).text(), '/resume/resume.pdf', 'falls back to the checked-in PDF');
}
assert.equal(await (await open('/resume/other')).text(), '/resume/other', 'anything else is left to the static files');
console.log('PASS: the checked-in PDF stands in when nothing is uploaded');

for (const file of ['index.html', 'admin/index.html', 'admin/admin.js']) {
  const text = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  assert(!text.includes('/resume/resume.pdf'), `${file} links to the short address`);
}
console.log('PASS: every link uses the short address');
