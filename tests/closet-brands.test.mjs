import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { BRANDS, brandKey, brandsFor, findBrand, logoSize } = await import(pathToFileURL(`${process.cwd()}/closet/brands.mjs`));

assert.equal(new Set(BRANDS.map(({ key }) => key)).size, BRANDS.length);
for (const [typed, label] of [['h&m', 'H&M'], ['HM', 'H&M'], [' uniqlo ', 'Uniqlo'], ["levi's", 'Levi’s'], ['Levis', 'Levi’s'], ['north face', 'The North Face'], ['stussy', 'Stüssy'], ["Arc'teryx", 'Arc’teryx']]) assert.equal(findBrand(typed)?.label, label, typed);
for (const unknown of ['', null, '&', 'Thrift shop', 'H']) assert.equal(findBrand(unknown), null, String(unknown));
assert.equal(brandKey('Theory'), 'theory');

// Every logo exists, is its stated shape, and is only a drawing
const files = readdirSync('assets/brands');
assert.deepEqual(files.sort(), BRANDS.filter(({ ratio }) => ratio).map(({ key }) => `${key}.svg`).sort());
for (const { key, ratio } of BRANDS.filter((brand) => brand.ratio)) {
  const svg = readFileSync(`assets/brands/${key}.svg`, 'utf8');
  const [, , width, height] = svg.match(/^<svg [^>]*viewBox="([^"]+)"/)[1].split(' ').map(Number);
  assert.ok(Math.abs(width / height / ratio - 1) < 0.02, `${key} is ${width / height}, listed as ${ratio}`);
  assert.doesNotMatch(svg, /<script|<image|<foreignObject|\son\w+=|@import|href="(?!#)|url\((?!#)/i, key);
  const size = logoSize(ratio);
  assert.ok(size.width <= 88.1 && size.height <= 17 && size.height >= 6, `${key} ${JSON.stringify(size)}`);
}

// The row: brands in use first, most used first, then narrowed by typing
const labels = (...args) => brandsFor(...args).map(({ label }) => label);
assert.deepEqual(labels(), BRANDS.map(({ label }) => label));
assert.deepEqual(labels(['Zara', 'Thrift shop', 'uniqlo', 'Uniqlo']).slice(0, 4), ['Uniqlo', 'Zara', 'Thrift shop', 'H&M']);
assert.equal(labels(['Zara', 'Thrift shop']).length, BRANDS.length + 1);
assert.deepEqual(labels(['Thrift shop'], 'thr'), ['Thrift shop']);
assert.deepEqual(labels([], 'uni'), ['Uniqlo']);
assert.deepEqual(labels([], 'nothing like this'), []);

console.log('closet brands tests passed');
