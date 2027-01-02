import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const load = (path) => import(pathToFileURL(`${process.cwd()}/${path}`));
const { CLOSET_IMAGE_PREFIX, CLOSET_KEY, MAX_IMAGE_BYTES, imageType, removeUnusedImages, validateCloset } = await load('functions/_lib/closet.js');
const { onRequest: admin } = await load('functions/api/admin/[[path]].js');

const imageA = '11111111-1111-4111-8111-111111111111';
const imageB = '22222222-2222-4222-8222-222222222222';
const closet = {
  items: [{ id: 'a', name: 'Grey jeans', image: imageA, kind: 'jeans', color: '#8c8f93', brands: ['H&M', 'Uniqlo'], styles: ['casual', 'business'], seasons: ['fall', 'winter'], links: [] }],
  wants: [{ id: 'b', name: 'Black boots', image: null, kind: null, color: null, brands: [], styles: [], seasons: null, links: ['https://www.uniqlo.com/ca/en/products/E1/00?colorDisplayCode=01', 'https://www2.hm.com/p'] }],
  notes: { pants: 'Mid rise.\n32 x 30', shoes: 'Wide' },
};

// Validation
assert.deepEqual(validateCloset(closet), { version: 1, ...closet });
const withItem = (change) => ({ items: [{ ...closet.items[0], ...change }], wants: [] });
for (const bad of [
  null, [], {}, { items: [], wants: 'x' }, withItem({ id: 'bad id!' }), withItem({ name: '  ' }), withItem({ name: 'x'.repeat(81) }),
  withItem({ image: '../resume/resume.pdf' }), withItem({ image: 'https://example.com/a.jpg' }), withItem({ image: 5 }),
  withItem({ kind: '<svg>' }), withItem({ color: 'red' }), withItem({ color: 'url(x)' }), withItem({ color: '#FFF' }),
  ...[5, 'H&M', [5], ['  '], ['x'.repeat(41)], Array(11).fill('x')].map((brands) => withItem({ brands })),
  withItem({ styles: 'casual' }), withItem({ styles: ['<b>'] }), withItem({ styles: [5] }), withItem({ styles: Array(11).fill('casual') }),
  withItem({ seasons: 'winter' }), withItem({ seasons: ['<b>'] }), withItem({ seasons: [5] }), withItem({ seasons: Array(11).fill('winter') }),
  ...[5, 'https://a.test/', [5], [''], ['uniqlo.com'], ['https://a.test/', 'javascript:alert(1)'], ['https://'], [`https://a.test/${'x'.repeat(2000)}`], Array(11).fill('https://a.test/')].map((links) => withItem({ links })),
  { items: [closet.items[0]], wants: [closet.items[0]] },
  ...[[], 'x', 5, { 'bad id': 'x' }, { pants: 5 }, { pants: 'x'.repeat(2001) }].map((notes) => ({ items: [], wants: [], notes })),
]) assert.throws(() => validateCloset(bad), undefined, JSON.stringify(bad));

assert.deepEqual(validateCloset(withItem({ styles: ['formal', 'formal'] })).items[0].styles, ['formal']);
// Notes lose the space around them, and empty ones go
assert.deepEqual(validateCloset({ items: [], wants: [], notes: { pants: ' a\nb \n', shirt: '  ' } }).notes, { pants: 'a\nb' });
assert.deepEqual(validateCloset({ items: [], wants: [] }).notes, {});
// Nobody having picked seasons is not the same as having picked none
assert.deepEqual(validateCloset(withItem({ seasons: ['fall', 'fall'] })).items[0].seasons, ['fall']);
assert.deepEqual(validateCloset(withItem({ seasons: [] })).items[0].seasons, []);

// Things saved before types, colours, brands, styles, seasons and links existed still load
assert.deepEqual(validateCloset({ items: [{ id: 'a', name: 'Old', image: null }], wants: [] }).items[0], { id: 'a', name: 'Old', image: null, kind: null, color: null, brands: [], styles: [], seasons: null, links: [] });
// and so do the ones with a single brand and link
const single = { items: [{ id: 'a', name: 'Old', image: null, brand: ' Zara ', link: 'https://a.test/p' }, { id: 'b', name: 'Older', image: null, brand: null, link: null }], wants: [] };
assert.deepEqual(validateCloset(single).items.map(({ brands, links }) => [brands, links]), [[['Zara'], ['https://a.test/p']], [[], []]]);
assert.ok(!('brand' in validateCloset(single).items[0]) && !('link' in validateCloset(single).items[0]));
assert.throws(() => validateCloset({ items: [{ ...single.items[0], link: 'javascript:alert(1)' }], wants: [] }));
assert.deepEqual(validateCloset(withItem({ brands: ['Zara', 'Zara '], links: ['https://a.test/', 'https://a.test/'] })).items.map(({ brands, links }) => [brands, links]), [[['Zara'], ['https://a.test/']]]);

// Links: what's pasted or typed becomes one web address, and nothing else gets through
const { isPictureLink, pageOf, shopLink, shopOf } = await load('closet/link.mjs');
for (const [text, link] of [
  ['https://www.uniqlo.com/ca/en/products/E1/00?a=1&b=2', 'https://www.uniqlo.com/ca/en/products/E1/00?a=1&b=2'],
  ['  http://shop.test/p  ', 'http://shop.test/p'],
  ['Look at these pants! https://hm.com/p/1 From the app', 'https://hm.com/p/1'],
  ['hm.com', 'https://hm.com/'], ['www2.hm.com/en_ca/p.1.html', 'https://www2.hm.com/en_ca/p.1.html'],
  ['', null], ['black pants', null], ['size 32.5', null], ['https://', null], ['https://localhost/a', null],
  ['javascript:alert(1)', null], ['javascript:alert(document.cookie)', null], ['data:text/html,<b>', null], [`https://a.test/${'x'.repeat(2000)}`, null],
]) assert.equal(shopLink(text), link, text);
assert.equal(shopOf('https://www2.hm.com/p'), 'hm.com');
assert.equal(shopOf('https://shop.test/p'), 'shop.test');
assert.equal(isPictureLink('https://image.uniqlo.com/goods_69.jpg?width=494'), true);
assert.equal(isPictureLink('https://www.uniqlo.com/ca/en/products/E1/00'), false);
for (const link of closet.wants[0].links) assert.equal(shopLink(link), link);
assert.equal(pageOf('https://a.test/p/1?c=2'), '/p/1?c=2');
assert.match(pageOf(`https://a.test/${'x'.repeat(60)}?colour=09`), /^….{34}colour=09$/);

// Pictures are recognised by their bytes, not by what they claim to be
const bytes = (...parts) => new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part))).buffer;
const webp = bytes('RIFF', [1, 2, 3, 4], 'WEBP', 'data');
assert.equal(imageType(webp), 'image/webp');
assert.equal(imageType(bytes([0xff, 0xd8, 0xff, 0xe0], 'more data')), 'image/jpeg');
for (const other of [bytes('<svg onload=x>'), bytes('<!doctype html>'), bytes('%PDF-1.7 file'), bytes()]) assert.equal(imageType(other), null);

// A stand-in for R2
const store = new Map();
const bucket = {
  async head() { return null; },
  async get(key) {
    const object = store.get(key);
    return object ? { ...object, json: async () => JSON.parse(object.body) } : null;
  },
  async put(key, body, options) { store.set(key, { body, uploaded: new Date(), httpMetadata: options.httpMetadata }); },
  async list({ prefix }) { return { objects: [...store].filter(([key]) => key.startsWith(prefix)).map(([key, { uploaded }]) => ({ key, uploaded })) }; },
  async delete(keys) { for (const key of keys) store.delete(key); },
};

// Unused pictures go after a day; used and recent ones stay
const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
store.set(CLOSET_IMAGE_PREFIX + imageA, { uploaded: old });
store.set(CLOSET_IMAGE_PREFIX + imageB, { uploaded: old });
store.set(CLOSET_IMAGE_PREFIX + 'recent', { uploaded: new Date() });
store.set('resume/resume.pdf', { uploaded: old });
await removeUnusedImages(bucket, closet);
assert.deepEqual([...store.keys()], [CLOSET_IMAGE_PREFIX + imageA, CLOSET_IMAGE_PREFIX + 'recent', 'resume/resume.pdf']);
store.clear();

// API: private, same-origin, stored in R2
const env = { RESUMES: bucket, ADMIN_PASSWORD: 'test-password', ADMIN_SESSION_SECRET: 'test-only-session-secret' };
const call = (route, method = 'GET', body, cookie, origin = 'https://portfolio.test') => admin({
  env,
  request: new Request('https://portfolio.test/api/admin/' + route, {
    method,
    headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: body instanceof ArrayBuffer ? body : JSON.stringify(body) }),
  }),
});
for (const [route, method, body] of [['closet'], ['closet', 'POST', closet], ['closet/images', 'POST', webp], [`closet/images/${imageA}`]]) {
  assert.equal((await call(route, method, body)).status, 401, `${method || 'GET'} ${route} needs a session`);
}
const login = await call('login', 'POST', { email: 'jsatimov@uwaterloo.ca', password: 'test-password' });
const cookie = login.headers.get('set-cookie').split(';')[0];
assert.deepEqual(await (await call('closet', 'GET', undefined, cookie)).json(), { closet: null });
assert.equal((await call('closet', 'POST', closet, cookie, 'https://other.test')).status, 403);
assert.equal((await call('closet/images', 'POST', webp, cookie, 'https://other.test')).status, 403);
assert.equal((await call('closet', 'POST', { items: 'x' }, cookie)).status, 400);
assert.equal((await call('closet/images', 'POST', bytes('<svg onload=x>'), cookie)).status, 415);
assert.equal((await call('closet/images', 'POST', new ArrayBuffer(MAX_IMAGE_BYTES + 1), cookie)).status, 413);
assert.equal(store.size, 0, 'nothing rejected was stored');

const { image } = await (await call('closet/images', 'POST', webp, cookie)).json();
const picture = await call(`closet/images/${image}`, 'GET', undefined, cookie);
assert.equal(picture.headers.get('content-type'), 'image/webp');
assert.match(picture.headers.get('cache-control'), /^private/);
assert.deepEqual(await picture.arrayBuffer(), webp);
assert.equal((await call('closet/images/..%2F..%2Fresume', 'GET', undefined, cookie)).status, 404);
assert.equal((await call(`closet/images/${imageB}`, 'GET', undefined, cookie)).status, 404);

const mine = { items: [{ ...closet.items[0], image }], wants: closet.wants, notes: closet.notes };
assert.equal((await call('closet', 'POST', mine, cookie)).status, 200);
assert.deepEqual((await (await call('closet', 'GET', undefined, cookie)).json()).closet, { version: 1, ...mine });
// A page from before notes existed doesn't wipe them, and clearing them all does
const saved = async () => (await (await call('closet', 'GET', undefined, cookie)).json()).closet;
await call('closet', 'POST', { items: mine.items, wants: [] }, cookie);
assert.deepEqual(await saved(), { version: 1, ...mine, wants: [] });
await call('closet', 'POST', { ...mine, notes: {} }, cookie);
assert.deepEqual((await saved()).notes, {});
assert.ok(store.has(CLOSET_KEY) && store.has(CLOSET_IMAGE_PREFIX + image));

// The home screen app stays inside /closet/, and its icons are there at the size they say.
const app = JSON.parse(await readFile('closet/app.webmanifest', 'utf8'));
assert.deepEqual([app.start_url, app.scope, app.display], ['/closet/', '/closet/', 'standalone']);
const page = await readFile('closet/index.html', 'utf8');
const touchIcon = page.match(/rel="apple-touch-icon" href="([^"]+)"/)[1];
for (const { src, sizes } of [...app.icons, { src: touchIcon, sizes: '180x180' }]) {
  const png = await readFile(`.${src.split('?')[0]}`);
  assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
}

console.log('closet tests passed');
