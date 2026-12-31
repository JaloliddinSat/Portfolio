import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const load = (path) => import(pathToFileURL(`${process.cwd()}/closet/${path}`));
const { KINDS, grouped, kindIcon, kindOf } = await load('kinds.mjs');
const { averageColour, colourName, distance, read } = await load('colour.mjs');
const { SEASONS, SLOTS, explain, gaps, makeOutfit, scoreOutfit, seasonNow, verdict, wearable } = await load('outfits.mjs');

// Types
assert.equal(new Set(KINDS.map(({ id }) => id)).size, KINDS.length);
for (const { id, slot } of KINDS) {
  assert.match(id, /^[a-z]{1,20}$/, 'the server accepts it');
  assert.ok(slot === null || SLOTS.includes(slot));
  assert.match(kindIcon(id), /<path d="M/);
}
assert.equal(kindOf('nonsense'), null);

// The list is in general sections, same types together, otherwise in the order given
const list = [['a', 'boots'], ['b', 'hoodie'], ['c', 'tshirt'], ['d', null], ['e', 'coat'], ['f', 'tshirt'], ['g', 'belt'], ['h', 'shorts'], ['i', 'nonsense']].map(([id, kind]) => ({ id, kind }));
assert.deepEqual(grouped(list).map(({ label, entries }) => `${label}: ${entries.map(({ id }) => id).join('')}`),
  ['Tops: cfb', 'Jackets: e', 'Bottoms: h', 'Shoes: a', 'Extras: g', 'No type yet: di']);
assert.deepEqual(grouped([]), []);
for (const { id } of KINDS) assert.notEqual(grouped([{ id, kind: id }])[0].label, 'No type yet', id);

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

// A shirt under a hoodie barely shows, so it matters less than one worn alone
const layered = (top, mid, bottom, shoes, outer) => ({ ...wear(top, bottom, shoes), mid: mid && { id: 'm', kind: 'hoodie', color: C[mid] }, outer: outer ? { id: 'o', kind: 'jacket', color: C[outer] } : null });
assert.ok(scoreOutfit(layered('red', 'grey', 'green', 'white')) > score('red', 'green', 'white'));
assert.ok(scoreOutfit(layered('white', 'grey', 'black', 'white', 'navy')) > scoreOutfit(layered('white', 'red', 'black', 'white', 'green')));
assert.match(explain(layered('red', 'grey', 'black', 'white')), /hint of red from the t-shirt underneath/);
assert.match(explain(layered('white', 'lightgrey', 'black', 'white')), /hoodie is lighter than the pants/);
assert.match(explain({ ...layered('white', 'lightgrey', 'black'), shoes: { id: 's', kind: 'dressshoes', color: C.black } }), /odd with a hoodie/);

// Seasons
assert.deepEqual(['2026-12-31', '2027-02-10', '2027-03-01', '2027-05-31', '2027-06-01', '2027-08-31', '2027-09-01', '2027-11-30'].map((day) => seasonNow(new Date(`${day}T12:00`))),
  ['winter', 'winter', 'spring', 'spring', 'summer', 'summer', 'fall', 'fall']);
for (const { kinds, stacks } of SEASONS) {
  for (const kind of kinds) assert.ok(kindOf(kind)?.slot, kind);
  for (const slot of stacks.flat()) assert.ok(kinds.some((kind) => kindOf(kind).slot === slot));
}

// Picking
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const piece = (id, kind, color) => ({ id, name: id, kind, color: C[color] || null });
const items = [
  piece('white tee', 'tshirt', 'white'), piece('red tee', 'tshirt', 'red'), piece('grey long sleeve', 'longsleeve', 'grey'),
  piece('navy hoodie', 'hoodie', 'navy'), piece('burgundy sweater', 'sweater', 'burgundy'),
  piece('jeans', 'jeans', 'denim'), piece('green pants', 'pants', 'green'), piece('black pants', 'pants', 'black'), piece('beige shorts', 'shorts', 'beige'),
  piece('white sneakers', 'sneakers', 'white'), piece('brown boots', 'boots', 'brown'), piece('sandals', 'sandals', 'brown'),
  piece('parka', 'coat', 'black'), piece('denim jacket', 'jacket', 'denim'),
  piece('cap', 'hat', 'red'), piece('no colour', 'pants', ''), { id: 'no type', name: 'no type', kind: null, color: C.red },
];
const without = (...kinds) => items.filter(({ kind }) => !kinds.includes(kind));
const layersOf = ({ pieces }) => ['outer', 'mid', 'top'].filter((slot) => pieces[slot]).join('+');
const many = (closet, options, count = 60) => Array.from({ length: count }, () => makeOutfit(closet, { random, ...options }));
const kindsIn = (outfits) => new Set(outfits.flatMap(({ pieces }) => Object.values(pieces).filter(Boolean).map(({ kind }) => kind)));

const expected = { winter: ['outer+mid+top'], spring: ['mid+top', 'outer+top'], summer: ['top'], fall: ['mid+top', 'outer+mid+top'] };
for (const { id: season, kinds } of SEASONS) {
  const outfits = many(items, { season });
  assert.deepEqual([...new Set(outfits.map(layersOf))].sort(), expected[season], season);
  assert.ok([...kindsIn(outfits)].every((kind) => kinds.includes(kind)), season);
  assert.ok(outfits.every(({ pieces }) => pieces.bottom && pieces.shoes), season);
  assert.ok(outfits.every((outfit) => outfit.score >= 68), `${season}: first picks match well`);
  assert.ok(new Set(outfits.map(({ pieces }) => (pieces.mid || pieces.top).id)).size > 1, `${season}: it varies`);
  assert.ok(outfits.every((outfit) => outfit.score === scoreOutfit(outfit.pieces)));
  assert.deepEqual(gaps(items, season), { must: [], nice: [] }, season);

  const seen = new Set();
  let last = '';
  for (let i = 0; i < 120; i += 1) {
    const { pieces } = makeOutfit(items, { season, seen, random });
    const key = SLOTS.map((slot) => pieces[slot]?.id).join();
    assert.notEqual(key, last, `${season}: a new outfit is always different`);
    last = key;
  }
}
// Winter leans towards the coat over the denim jacket, summer towards shorts
const share = (season, kind) => { const all = many(items, { season }, 200); return all.filter(({ pieces }) => Object.values(pieces).some((item) => item?.kind === kind)).length / all.length; };
assert.ok(share('winter', 'coat') > share('winter', 'jacket'));
assert.ok(share('winter', 'boots') > 0.2);
assert.ok(share('summer', 'shorts') > 0.25);
const spring = kindsIn(many(items, { season: 'spring' }));
assert.ok(!spring.has('coat') && !spring.has('shorts'));
const summer = kindsIn(many(items, { season: 'summer' }));
assert.ok(summer.has('shorts') && !summer.has('boots') && !summer.has('longsleeve'));
const summerSeen = new Set();
assert.ok(many(items, { season: 'summer', seen: summerSeen }, 20).every(({ pieces }) => !pieces.mid && !pieces.outer));

// Kept pieces stay, and decide the layering where the season gives a choice
for (const [season, kept, layers] of [
  ['winter', { bottom: 'green pants' }, 'outer+mid+top'], ['spring', { outer: 'denim jacket' }, 'outer+top'],
  ['spring', { mid: 'navy hoodie' }, 'mid+top'], ['fall', { outer: 'parka', top: 'red tee' }, 'outer+mid+top'],
]) for (const outfit of many(items, { season, kept, seen: new Set() }, 20)) {
  assert.equal(layersOf(outfit), layers);
  for (const [slot, id] of Object.entries(kept)) assert.equal(outfit.pieces[slot].id, id);
}
// A kept coat has no place in summer
assert.equal(makeOutfit(items, { season: 'summer', kept: { outer: 'parka' }, random }).pieces.outer, null);

// Missing layers: wear what there is, and say what would complete it
const check = (closet, season, layers, must, nice) => {
  assert.deepEqual(gaps(closet, season), { must, nice });
  if (must.length) assert.equal(makeOutfit(closet, { season, random }), null);
  else assert.deepEqual([...new Set(many(closet, { season }, 20).map(layersOf))].sort(), layers);
};
check(without('hoodie', 'sweater'), 'winter', ['outer+top'], [], ['a sweater or hoodie']);
check(without('coat', 'jacket'), 'winter', ['mid+top'], [], ['a jacket or coat']);
check(without('coat', 'jacket'), 'fall', ['mid+top'], [], []);
check(without('hoodie', 'sweater'), 'fall', ['outer+top'], [], ['a sweater or hoodie']);
check(without('hoodie', 'sweater'), 'spring', ['outer+top'], [], []);
check(without('hoodie', 'sweater', 'jacket'), 'spring', ['top'], [], ['a sweater, hoodie or jacket']);
check(without('tshirt', 'longsleeve'), 'winter', ['outer+mid'], [], ['a shirt to go underneath']);
check(without('tshirt'), 'summer', [], ['a T-shirt, shirt or polo'], []);
check(without('jeans', 'pants'), 'winter', [], ['pants or jeans'], []);
check([], 'winter', [], ['a shirt', 'pants or jeans'], ['a jacket or coat', 'a sweater or hoodie', 'shoes']);
assert.equal(makeOutfit(without('sneakers', 'boots', 'sandals'), { season: 'fall', random }).pieces.shoes, null);

// One possible outfit, no shoes: it keeps working
const again = new Set();
for (let i = 0; i < 3; i += 1) assert.equal(makeOutfit([items[0], items[5]], { season: 'winter', seen: again, random }).pieces.bottom.id, 'jeans');

// A full closet of clashing colours, the slowest case, stays quick
const loud = ['#c23434', '#2f9a50', '#e8c24a', '#2f62b5', '#b0309a'];
const full = Array.from({ length: 500 }, (_, i) => ({ id: `p${i}`, name: 'x', kind: ['tshirt', 'hoodie', 'jeans', 'sneakers', 'coat'][i % 5], color: `${loud[(i * 7) % 5].slice(0, 5)}${(i % 90) + 10}` }));
const start = performance.now();
for (const { id: season } of SEASONS) makeOutfit(full, { season, random });
const each = (performance.now() - start) / 4;
assert.ok(each < 700, `${each} ms`);

// Every file must ask for the same version, or browsers mix old and new
const versions = ['index.html', 'closet.js', 'outfits.mjs'].flatMap((file) =>
  [...readFileSync(`closet/${file}`, 'utf8').matchAll(/(?:\/closet|\.)\/[\w-]+\.(?:css|js|mjs)(\?v=\d+)?/g)].map((match) => match[1]));
assert.equal(new Set(versions).size, 1, `versions: ${versions}`);
assert.ok(versions[0]);

console.log('closet outfits tests passed');
