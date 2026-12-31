import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const load = (path) => import(pathToFileURL(`${process.cwd()}/closet/${path}`));
const { KINDS, kindIcon, kindOf } = await load('kinds.mjs');
const { averageColour, colourName, distance, read } = await load('colour.mjs');
const { SLOTS, explain, makeOutfit, scoreOutfit, verdict, wearable } = await load('outfits.mjs');

// Types
assert.equal(new Set(KINDS.map(({ id }) => id)).size, KINDS.length);
for (const { id, slot } of KINDS) {
  assert.match(id, /^[a-z]{1,20}$/, 'the server accepts it');
  assert.ok(slot === null || SLOTS.includes(slot));
  assert.match(kindIcon(id), /<path d="M/);
}
assert.equal(kindOf('nonsense'), null);

// A picture's colour. paint(x, y) returns a hex for each pixel of a 100×100 image.
const average = (paint, size = 100) => {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const hex = paint(x, y);
    pixels.set([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255), (y * size + x) * 4);
  }
  return averageColour(pixels, size, size);
};
const near = (actual, expected, limit = 3) => assert.ok(distance(read(actual), read(expected)) < limit, `${actual} should be close to ${expected}`);
near(average((x, y) => (x > 15 && x < 85 && y > 10 && y < 90 ? '#c23434' : '#ffffff')), '#c23434');
// Trousers: the white gap between the legs is background, not clothes
near(average((x, y) => (y > 5 && y < 95 && ((x > 20 && x < 42) || (x > 58 && x < 80) || (y < 25 && x > 20 && x < 80)) ? '#232f52' : '#ffffff')), '#232f52');
// A white shirt with a small print stays nearly white
const print = average((x, y) => (x > 42 && x < 58 && y > 42 && y < 58 ? '#1c1c1e' : x > 15 && x < 85 && y > 10 && y < 90 ? '#fbfbfb' : '#ffffff'));
assert.ok(read(print).l > 85, print);
// An off-white shirt is told apart from a white background
near(average((x, y) => (x > 15 && x < 85 && y > 10 && y < 90 ? '#ece2cc' : '#ffffff')), '#ece2cc');
// A photo with no plain background uses the whole middle
near(average((x, y) => (x > 20 && x < 80 && y > 20 && y < 80 ? '#3f8a55' : (x * 7 + y * 13) % 3 ? '#6a4730' : '#e8c24a')), '#3f8a55');

for (const [hex, name] of [['#111113', 'black'], ['#ffffff', 'white'], ['#25365f', 'navy'], ['#6d6f3c', 'olive'], ['#c93a37', 'red'], ['#9a9da1', 'grey']]) assert.equal(colourName(hex), name);

// Scores follow the rules
const C = { white: '#f4f4f2', black: '#1d1d1f', grey: '#8f9296', lightgrey: '#c9cbce', navy: '#232f52', denim: '#4c6f9c', beige: '#d2bd9a', brown: '#6a4730', red: '#c23434', green: '#2f9a50', yellow: '#e8c24a', blue: '#2f62b5', burgundy: '#6d2232' };
const wear = (top, bottom, shoes, kinds = {}) => ({
  outer: null,
  top: { id: 't', kind: kinds.top || 'tshirt', color: C[top] },
  bottom: { id: 'b', kind: kinds.bottom || 'pants', color: C[bottom] },
  shoes: shoes ? { id: 's', kind: kinds.shoes || 'sneakers', color: C[shoes] } : null,
});
const score = (...args) => scoreOutfit(wear(...args));
const better = (one, two) => assert.ok(score(...one) > score(...two), `${one} (${score(...one)}) should beat ${two} (${score(...two)})`);
better(['white', 'denim', 'white'], ['navy', 'black', 'black']); // contrast beats a near miss
better(['navy', 'lightgrey', 'white'], ['navy', 'black', 'white']);
better(['burgundy', 'grey', 'white'], ['red', 'green', 'white']); // one colour beats two that clash
better(['red', 'black', 'white'], ['red', 'red', 'red']); // moderate beats all one colour
better(['red', 'black', 'white'], ['red', 'green', 'yellow']); // and beats all different
better(['black', 'black', 'white'], ['black', 'black', 'black']);
better(['white', 'black', 'black', { shoes: 'dressshoes', top: 'shirt' }], ['white', 'black', 'black', { shoes: 'dressshoes', top: 'hoodie' }]);
for (const top of Object.keys(C)) for (const bottom of Object.keys(C)) {
  const value = score(top, bottom, null);
  assert.ok(Number.isInteger(value) && value >= 0 && value <= 100);
  assert.ok(explain(wear(top, bottom, null)).length > 10);
}
assert.equal(verdict(score('burgundy', 'grey', 'white')), 'Great match');
assert.equal(verdict(score('red', 'green', 'white')), 'Weak match');
assert.match(explain(wear('burgundy', 'grey', 'white')), /burgundy t-shirt is the one real colour/);
assert.match(explain(wear('red', 'green', 'white')), /opposites/);

// Picking
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const piece = (id, kind, color) => ({ id, name: id, kind, color: C[color] || null });
const items = [
  piece('white tee', 'tshirt', 'white'), piece('red tee', 'tshirt', 'red'), piece('navy hoodie', 'hoodie', 'navy'),
  piece('jeans', 'jeans', 'denim'), piece('green pants', 'pants', 'green'), piece('black pants', 'pants', 'black'),
  piece('white sneakers', 'sneakers', 'white'), piece('brown boots', 'boots', 'brown'), piece('parka', 'coat', 'black'),
  piece('cap', 'hat', 'red'), piece('no colour', 'pants', ''), { id: 'no type', name: 'no type', kind: null, color: C.red },
];
assert.deepEqual(SLOTS.map((slot) => wearable(items)[slot].length), [1, 3, 3, 2]);
assert.equal(makeOutfit(items.filter(({ kind }) => kind !== 'tshirt' && kind !== 'hoodie')), null);

const first = Array.from({ length: 60 }, () => makeOutfit(items, { random }));
assert.ok(new Set(first.map(({ pieces }) => pieces.top.id)).size > 1, 'the top varies');
assert.ok(first.every(({ pieces }) => pieces.outer === null && pieces.shoes));
assert.ok(first.every(({ pieces }) => !(pieces.top.id === 'red tee' && pieces.bottom.id === 'green pants')), 'never offers the clash first');
assert.ok(first.every((outfit) => outfit.score >= 75), 'first picks match well');

const seen = new Set();
let last = '';
for (let i = 0; i < 80; i += 1) {
  const { pieces } = makeOutfit(items, { seen, random });
  const key = SLOTS.map((slot) => pieces[slot]?.id).join();
  assert.notEqual(key, last, 'a new outfit is always different');
  last = key;
}
for (let i = 0; i < 20; i += 1) {
  const { pieces } = makeOutfit(items, { kept: { bottom: 'green pants' }, layer: true, seen, random });
  assert.equal(pieces.bottom.id, 'green pants');
  assert.equal(pieces.outer.id, 'parka');
}
// One possible outfit, no shoes: it keeps working
const only = [items[0], items[3]];
const again = new Set();
for (let i = 0; i < 3; i += 1) assert.equal(makeOutfit(only, { seen: again, random }).pieces.bottom.id, 'jeans');

// A big closet stays quick
const many = Array.from({ length: 400 }, (_, i) => piece(`p${i}`, ['tshirt', 'jeans', 'sneakers', 'coat'][i % 4], Object.keys(C)[(i * 5) % 13]));
const start = performance.now();
makeOutfit(many, { random });
assert.ok(performance.now() - start < 1500);

// Every file must ask for the same version, or browsers mix old and new
const versions = ['index.html', 'closet.js', 'outfits.mjs'].flatMap((file) =>
  [...readFileSync(`closet/${file}`, 'utf8').matchAll(/(?:\/closet|\.)\/[\w-]+\.(?:css|js|mjs)(\?v=\d+)?/g)].map((match) => match[1]));
assert.equal(new Set(versions).size, 1, `versions: ${versions}`);
assert.ok(versions[0]);

console.log('closet outfits tests passed');
