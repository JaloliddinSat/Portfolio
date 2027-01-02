import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const load = (path) => import(pathToFileURL(`${process.cwd()}/closet/${path}`));
const { KINDS, grouped, kindIcon, kindOf } = await load('kinds.mjs');
const { clothesColour, colourName, distance, read, readPicture } = await load('colour.mjs');
const { SEASONS, SLOTS, STYLES, explain, gaps, hasStyle, keyOf, makeOutfit, overshadows, rankOutfits, scoreOutfit, seasonNow, seasonsOf, topsWith, verdict, wearable } = await load('outfits.mjs');

// Types
assert.equal(new Set(KINDS.map(({ id }) => id)).size, KINDS.length);
for (const { id, slot } of KINDS) {
  assert.match(id, /^[a-z]{1,20}$/, 'the server accepts it');
  assert.ok(slot === null || SLOTS.includes(slot));
  assert.match(kindIcon(id), /<path d="M/);
}
assert.equal(kindOf('nonsense'), null);

// The list is in general sections, same types together, otherwise in the order given
const list = [['a', 'boots'], ['b', 'hoodie'], ['c', 'tshirt'], ['d', null], ['e', 'coat'], ['f', 'tshirt'], ['g', 'belt'], ['h', 'shorts'], ['i', 'nonsense'], ['j', 'blazer']].map(([id, kind]) => ({ id, kind }));
assert.deepEqual(grouped(list).map(({ label, entries }) => `${label}: ${entries.map(({ id }) => id).join('')}`),
  ['Tops: cfb', 'Jackets: je', 'Bottoms: h', 'Shoes: a', 'Extras: g', 'No type yet: di']);
assert.deepEqual(grouped([]), []);
for (const { id } of KINDS) assert.notEqual(grouped([{ id, kind: id }])[0].label, 'No type yet', id);

// A picture's colour. paint(x, y) returns a hex for each pixel of a 100×100 image.
const painted = (paint, size = 100) => {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const hex = paint(x, y);
    pixels.set([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255), (y * size + x) * 4);
  }
  return [pixels, size, size];
};
const average = (...picture) => clothesColour(readPicture(...painted(...picture)));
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

// Most of the piece decides, so a stripe doesn't mix in, and nor does the blur at its edge
near(average((x, y) => (x > 20 && x < 80 && y > 10 && y < 90 ? (y > 40 && y < 55 ? '#ece2cc' : '#234a38') : '#ffffff')), '#234a38', 0.5);
near(average((x) => (x < 60 ? '#ffffff' : x === 60 ? '#91979f' : '#232f52')), '#232f52', 0.5);
// A belt fills little of the picture, and is still what counts
near(average((x, y) => (x > 5 && x < 95 && y > 46 && y < 54 ? '#6a4730' : '#ffffff')), '#6a4730', 0.5);

// Another colour for the clothes: shading and prints stay, and so does the background
{
  const { recolour } = await load('recolour.mjs');
  const tee = (cloth, shadow, { back = '#ffffff', print = '#f6f6f4' } = {}) => painted((x, y) => (x < 20 || x > 79 || y < 10 || y > 89 ? back : x > 40 && x < 60 && y > 40 && y < 55 ? print : x < 35 ? shadow : cloth));
  const change = (pixels, to) => recolour(readPicture(pixels, 100, 100), pixels, to);
  const at = (pixels, x, y) => `#${[0, 1, 2].map((i) => pixels[(y * 100 + x) * 4 + i].toString(16).padStart(2, '0')).join('')}`;
  const outside = [[0, 0], [17, 50], [82, 50], [50, 95]];
  for (const [cloth, shadow] of [['#1c1c1e', '#101012'], ['#c23434', '#8f2424'], ['#4c6f9c', '#3a5678']]) for (const to of ['#d2bd9a', '#232f52', '#f6f6f4', '#1c1c1e', '#6a6c40']) {
    const [pixels] = tee(cloth, shadow);
    const before = Uint8ClampedArray.from(pixels);
    const out = change(pixels, to);
    assert.deepEqual(pixels, before, 'the picture itself stays as it was');
    near(at(out, 65, 70), to, 8);
    assert.ok(read(at(out, 27, 70)).l < read(at(out, 65, 70)).l, `${cloth} to ${to}: the shadow is still darker`);
    assert.equal(at(out, 50, 47), '#f6f6f4', `${cloth} to ${to}: the print stays`);
    for (const [x, y] of outside) near(at(out, x, y), '#ffffff', 0.5);
  }
  // Right up to the outline, and no further
  const [plain] = tee('#1c1c1e', '#1c1c1e');
  const beige = change(plain, '#d2bd9a');
  near(at(beige, 78, 70), '#d2bd9a', 6);
  near(at(beige, 81, 70), '#ffffff', 2);
  // Light clothes on a light background, with the grain and ragged edge of a saved picture
  let seed = 5;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const [cloth, back] of [['#f4f3ef', '#ffffff'], ['#f2f0ea', '#e6e6e8'], ['#dcdcd8', '#ffffff']]) {
    const [pale] = painted((x, y) => (x < 20 || x > 79 || y < 10 || y > 89 ? back : cloth));
    for (let y = 0; y < 100; y += 1) for (const side of [18, 19, 20, 21]) if (random() < 0.3) pale.set([1, 3, 5].map((i) => parseInt((random() < 0.5 ? cloth : back).slice(i, i + 2), 16)), (y * 100 + side) * 4);
    for (let i = 0; i < pale.length; i += 1) if (i % 4 < 3) pale[i] += Math.round((random() - 0.5) * 2);
    const navy = change(pale, '#232f52');
    near(at(navy, 50, 50), '#232f52', 6);
    near(at(navy, 5, 50), back, 1.5);
    // How much of each row is navy is nearly the same down the whole side
    const [dark, light] = [read('#232f52').l, read(back).l];
    const sides = Array.from({ length: 60 }, (_, row) => { let sum = 0; for (let x = 10; x < 40; x += 1) sum += (light - read(at(navy, x, row + 20)).l) / (light - dark); return sum; });
    const steps = sides.slice(1).map((side, row) => Math.abs(side - sides[row]));
    assert.ok(Math.max(...steps) < 0.6, `${cloth} on ${back}: a smooth side, ${Math.max(...steps).toFixed(2)}`);
  }
  // Black is as dark as black cloth: no lighter where it's lit, and nearly nothing in a fold
  for (const [cloth, fold, seam] of [['#dcdcd8', '#9a9a97', '#4a4a48'], ['#c23434', '#6d1a1a', '#3a0c0c'], ['#4c6f9c', '#2a3f5a', '#141f2e']]) {
    const [pixels] = painted((x, y) => (x < 20 || x > 79 || y < 10 || y > 89 ? '#ffffff' : x > 60 && x < 64 ? seam : x < 40 ? fold : cloth));
    const black = change(pixels, '#1c1c1e');
    const [lit, folded, sewn] = [50, 30, 62].map((x) => read(at(black, x, 50)).l);
    assert.ok(Math.abs(lit - read('#1c1c1e').l) < 1.5, `${cloth}: lit ${lit}`);
    assert.ok(folded < lit - 2 && sewn < 3.5 && sewn <= folded, `${cloth}: lit ${lit}, fold ${folded}, seam ${sewn}`);
  }
  // White clothes lit until they're as white as the background, up to their very outline. That's
  // no hole, but the gap between two legs is
  {
    const [lit] = painted((x, y) => (x < 20 || x > 79 || y < 10 || y > 89 ? '#ffffff' : x > 46 && x < 54 && y > 55 ? '#ffffff' : x > 62 && x < 66 && y < 60 ? '#ffffff' : '#ecebe6'));
    const navy = change(lit, '#232f52');
    for (const y of [20, 35, 50]) assert.ok(read(at(navy, 64, y)).l < 35, `no hole at ${y}: ${at(navy, 64, y)}`);
    for (const y of [70, 80, 95]) near(at(navy, 50, y), '#ffffff', 2);
  }
  // Two colours: most of it changes, and the other stays
  const [both] = painted((x, y) => (x < 20 || x > 79 || y < 10 || y > 89 ? '#ffffff' : y < 65 ? '#c23434' : '#232f52'));
  const half = change(both, '#6a6c40');
  near(at(half, 50, 30), '#6a6c40', 4);
  assert.equal(at(half, 50, 75), '#232f52');
  // Nothing plain to leave out: only what looks like the clothes
  const [busy] = painted((x, y) => (x > 20 && x < 80 && y > 20 && y < 80 ? '#3f8a55' : (x * 7 + y * 13) % 3 ? '#e8c24a' : '#f6f6f4'));
  const photo = change(busy, '#232f52');
  near(at(photo, 50, 50), '#232f52', 4);
  assert.equal(at(photo, 3, 3), at(busy, 3, 3));
}

// A shop's grey background becomes white, and the clothes on it keep their light
{
  const { whiten } = await load('recolour.mjs');
  const at = (pixels, x, y) => `#${[0, 1, 2].map((i) => pixels[(y * 100 + x) * 4 + i].toString(16).padStart(2, '0')).join('')}`;
  const isCloth = (x, y) => x >= 20 && x <= 79 && y >= 10 && y <= 89;
  for (const cloth of ['#f3f0e6', '#e2e0d6', '#d2bd9a', '#1c1c1e', '#c23434']) {
    const [pixels] = painted((x, y) => (isCloth(x, y) ? cloth : '#e7e6e9'));
    const out = whiten(readPicture(pixels, 100, 100), pixels);
    for (const [x, y] of [[50, 50], [25, 15], [74, 84]]) assert.equal(at(out, x, y), cloth, 'the cloth as it was');
    for (const [x, y] of [[2, 2], [50, 4], [95, 50]]) assert.equal(at(out, x, y), '#ffffff');
  }
  // The shop's logo in a corner isn't clothes
  const [branded] = painted((x, y) => (isCloth(x, y) ? '#efebdf' : x > 3 && x < 14 && y > 3 && y < 8 && x % 3 ? '#1a1a1a' : '#e7e6e9'));
  const white = whiten(readPicture(branded, 100, 100), branded);
  const { recolour } = await load('recolour.mjs');
  const red = recolour(readPicture(white, 100, 100), white, '#c23434');
  near(at(red, 50, 50), '#c23434', 4);
  for (const x of [4, 5, 6, 10]) assert.equal(at(red, x, 5), at(white, x, 5));
  // A soft shadow under dark shoes fades out into the white without a step
  const grey = (x) => Math.round(231 - 60 * Math.max(0, 1 - (x - 50) / 30)).toString(16);
  const [shadow] = painted((x, y) => (y < 40 || y > 60 || x < 20 || x > 80 ? '#e7e7e7' : x < 50 ? '#1c1c1e' : `#${grey(x).repeat(3)}`));
  const shoes = whiten(readPicture(shadow, 100, 100), shadow);
  const row = Array.from({ length: 34 }, (_, i) => read(at(shoes, 54 + i, 50)).l);
  assert.ok(row.every((l, i) => !i || (l >= row[i - 1] - 0.3 && l - row[i - 1] < 4)), row.map((l) => l.toFixed(0)).join(' '));
}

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
assert.match(explain(wear('red', 'green', 'white')), /across from each other on the colour wheel/);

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

// Styles
assert.deepEqual(STYLES.map(({ label }) => label), ['Casual', 'Business casual', 'Business formal']);
for (const { id } of STYLES) assert.match(id, /^[a-z]{1,20}$/, 'the server accepts it');
assert.ok(hasStyle({ styles: ['casual', 'formal'] }, 'formal') && hasStyle({}, null) && !hasStyle({}, 'casual'));

// Business formal: a suit with a light shirt and dark shoes
const hexOf = (color) => C[color] || color;
const suit = (blazer, shirt, pants, shoes, coat) => ({
  outer: coat ? { kind: 'coat', color: hexOf(coat) } : null, mid: { kind: 'blazer', color: hexOf(blazer) }, top: { kind: 'shirt', color: hexOf(shirt) },
  bottom: { kind: 'pants', color: hexOf(pants) }, shoes: { kind: 'dressshoes', color: hexOf(shoes) },
});
const [charcoal, lightblue, darkbrown] = ['#3a3c41', '#b9d0ea', '#3b2a20'];
const formal = (...args) => scoreOutfit(suit(...args), 'formal');
for (const good of [['navy', 'white', 'navy', 'black'], ['navy', lightblue, '#262f4d', darkbrown], [charcoal, 'white', charcoal, 'black', 'black'], ['black', 'white', 'black', 'black']]) {
  assert.equal(verdict(formal(...good)), 'Great match', `${good}: ${formal(...good)}`);
  assert.match(explain(suit(...good), 'formal'), /match, like a suit/);
}
const classic = formal('navy', 'white', 'navy', 'black');
for (const worse of [['navy', 'white', 'beige', 'brown'], ['navy', 'black', 'navy', 'black'], ['beige', 'white', 'beige', 'brown'], ['red', 'white', 'red', 'black'], ['navy', 'white', 'black', 'black']]) {
  assert.ok(formal(...worse) < classic - 8, `${worse}: ${formal(...worse)}`);
}
assert.ok(formal('black', 'white', 'black', 'black') > formal('black', 'white', 'black', darkbrown), 'no brown shoes with a black suit');
assert.match(explain(suit('navy', 'white', 'beige', 'brown'), 'formal'), /isn’t quite a suit/);
assert.match(explain(suit('navy', 'black', 'navy', 'black'), 'formal'), /much lighter shirt/);
// The shirt under a blazer shows, unlike one under a sweater
const sweaterOver = (pieces) => ({ ...pieces, mid: { ...pieces.mid, kind: 'sweater' } });
assert.ok(scoreOutfit(suit('grey', 'red', 'green', 'white')) < scoreOutfit(sweaterOver(suit('grey', 'red', 'green', 'white'))));
assert.match(explain({ ...suit('navy', 'white', 'grey', 'black'), bottom: { kind: 'sweatpants', color: C.grey } }), /A blazer looks odd with sweatpants/);

// Strong colours cost more the dressier the style, and nothing changes without one
const bright = { ...wear('red', 'black', 'blue'), outer: { kind: 'jacket', color: C.yellow } };
const [casual, any, business] = ['casual', null, 'business'].map((style) => scoreOutfit(bright, style));
assert.ok(casual > any && any > business, `${[casual, any, business]}`);
assert.equal(scoreOutfit(wear('white', 'navy', 'white'), 'business'), score('white', 'navy', 'white'));

// Outfits only use pieces of the style, with its layers
const tagged = (id, kind, color, ...styles) => ({ id, name: id, kind, color: hexOf(color), styles });
const wardrobe = [
  tagged('white tee', 'tshirt', 'white', 'casual', 'business'), tagged('red tee', 'tshirt', 'red', 'casual'), tagged('graphic hoodie', 'hoodie', 'green', 'casual'),
  tagged('jeans', 'jeans', 'denim', 'casual'), tagged('shorts', 'shorts', 'beige', 'casual'), tagged('sneakers', 'sneakers', 'white', 'casual', 'business'), tagged('denim jacket', 'jacket', 'denim', 'casual'),
  tagged('white shirt', 'shirt', 'white', 'business', 'formal'), tagged('blue shirt', 'shirt', lightblue, 'business', 'formal'), tagged('grey sweater', 'sweater', 'grey', 'business', 'formal'),
  tagged('navy blazer', 'blazer', 'navy', 'business', 'formal'), tagged('grey blazer', 'blazer', charcoal, 'business', 'formal'),
  tagged('navy pants', 'pants', '#262f4d', 'business', 'formal'), tagged('grey pants', 'pants', charcoal, 'formal'), tagged('chinos', 'pants', 'beige', 'business'),
  tagged('oxfords', 'dressshoes', 'black', 'formal'), tagged('brogues', 'dressshoes', 'brown', 'business', 'formal'), tagged('overcoat', 'coat', 'black', 'business', 'formal'),
  piece('untagged', 'shirt', 'white'),
];
const layers = {
  casual: expected, business: { ...expected, spring: ['mid+top'] }, // its only layer for spring is a sweater or blazer
  formal: { winter: ['outer+mid+top'], spring: ['mid+top'], summer: ['mid+top'], fall: ['mid+top', 'outer+mid+top'] },
};
for (const { id: style } of STYLES) for (const { id: season } of SEASONS) {
  const outfits = many(wardrobe, { season, style, seen: new Set() }, 40);
  const where = `${style} ${season}`;
  assert.ok(outfits.every(({ pieces }) => Object.values(pieces).filter((item) => item && !(item === pieces.top && overshadows(pieces.mid))).every((item) => item.styles?.includes(style))), where);
  assert.deepEqual([...new Set(outfits.map(layersOf))].sort(), layers[style][season], where);
  assert.ok(outfits.every((outfit) => outfit.score === scoreOutfit(outfit.pieces, style)), where);
  assert.deepEqual(gaps(wardrobe, season, style).must, [], where);
  const first = many(wardrobe, { season, style }, 40);
  assert.ok(first.every((outfit) => outfit.score >= 65), `${where}: ${Math.min(...first.map((outfit) => outfit.score))}`);
  if (style !== 'formal') continue;
  assert.ok(outfits.every(({ pieces }) => pieces.mid.kind === 'blazer'), where);
  assert.ok(first.every(({ pieces }) => pieces.mid.id.split(' ')[0] === pieces.bottom.id.split(' ')[0]), `${where}: suits come first`);
}
// Any style uses everything, tagged or not
assert.ok(wearable(wardrobe, 'winter').top.some(({ id }) => id === 'untagged'));
assert.deepEqual(wearable(items, 'winter', 'casual').top, []);

// What a style is missing
const only = (...ids) => wardrobe.filter(({ id }) => ids.includes(id));
assert.deepEqual(gaps([], 'summer', 'formal'), { must: ['a blazer', 'a shirt', 'pants'], nice: ['dress shoes'] });
assert.deepEqual(gaps(only('navy blazer', 'white shirt', 'navy pants'), 'winter', 'formal'), { must: [], nice: ['a coat', 'dress shoes'] });
assert.equal(layersOf(makeOutfit(only('navy blazer', 'white shirt', 'navy pants'), { season: 'winter', style: 'formal', random })), 'mid+top');
assert.deepEqual(gaps(only('grey sweater', 'white shirt', 'navy pants'), 'spring', 'formal').must, ['a blazer']);
assert.deepEqual(gaps([], 'summer', 'business').must, ['a shirt or polo', 'pants']);
assert.deepEqual(gaps(only('white shirt', 'chinos'), 'fall', 'business').nice, ['a sweater or blazer', 'shoes']);

// Seasons start from the type, and what's picked by hand replaces them
const usual = { coat: ['winter', 'fall'], shorts: ['summer'], tshirt: ['winter', 'spring', 'summer', 'fall'], hoodie: ['winter', 'spring', 'fall'], hat: [] };
for (const [kind, seasons] of Object.entries(usual)) assert.deepEqual(seasonsOf({ kind, seasons: null }), seasons, kind);
assert.deepEqual(seasonsOf({ kind: null }), []);
for (const { id, slot } of KINDS) assert.equal(seasonsOf({ kind: id }).length > 0, slot !== null, id);
assert.deepEqual(seasonsOf({ kind: 'coat', seasons: [] }), []);
for (const { id } of SEASONS) assert.match(id, /^[a-z]{1,20}$/, 'the server accepts it');

const worn = (id, seasons) => items.map((item) => (item.id === id ? { ...item, seasons } : item));
const shareOf = (closet, season, id, options = {}) => { const all = many(closet, { season, ...options }, 200); return all.filter(({ pieces }) => Object.values(pieces).some((item) => item?.id === id)).length / all.length; };
for (const [id, seasons] of [['navy hoodie', ['spring']], ['parka', ['fall']], ['white tee', ['summer']], ['jeans', []]]) for (const { id: season } of SEASONS) {
  const inSight = many(worn(id, seasons), { season }, 200).some(({ pieces }) => SLOTS.some((slot) => pieces[slot]?.id === id && !(slot === 'top' && overshadows(pieces.mid))));
  assert.ok(seasons.includes(season) || !inSight, `${id} is not for ${season}`);
}
// It beats the type both ways: long sleeves in summer, shorts and a coat in spring
for (const [id, season] of [['grey long sleeve', 'summer'], ['beige shorts', 'spring'], ['parka', 'spring']]) assert.ok(shareOf(worn(id, [season]), season, id) > 0, `${id} in ${season}`);
// A hoodie or jacket picked for summer is worn then, but most days stay a shirt alone
for (const id of ['navy hoodie', 'denim jacket']) {
  const often = shareOf(worn(id, ['summer']), 'summer', id);
  assert.ok(often > 0.05 && often < 0.5, `${id}: ${often}`);
}
for (const outfit of many(worn('denim jacket', ['summer']), { season: 'summer', kept: { outer: 'denim jacket' } }, 30)) assert.equal(layersOf(outfit) + outfit.pieces.top.kind, 'outer+toptshirt');
for (const outfit of many(worn('navy hoodie', ['summer']), { season: 'summer', kept: { mid: 'navy hoodie' } }, 30)) assert.equal(layersOf(outfit), 'mid+top');
// A closet with no winter coat left says so
assert.deepEqual(gaps(worn('parka', []).filter(({ kind }) => kind !== 'jacket'), 'winter').nice, ['a jacket or coat']);
assert.deepEqual(gaps(items.map((item) => (kindOf(item.kind)?.slot === 'bottom' ? { ...item, seasons: ['summer'] } : item)), 'winter').must, ['pants or jeans']);

// Business formal wears a blazer in summer until seasons are picked for it
const suits = (seasons) => wardrobe.map((item) => (item.id === 'navy blazer' ? { ...item, seasons } : item));
assert.ok(shareOf(suits(['summer']), 'summer', 'grey blazer', { style: 'formal' }) === 0, 'the one picked for summer comes first');
assert.ok(shareOf(suits(['winter']), 'summer', 'navy blazer', { style: 'formal' }) === 0 && shareOf(suits(['winter']), 'summer', 'grey blazer', { style: 'formal' }) === 1);
assert.deepEqual(gaps(suits(['winter']).filter(({ id }) => id !== 'grey blazer'), 'summer', 'formal').must, ['a blazer']);
assert.equal(shareOf(wardrobe, 'summer', 'navy blazer', { style: 'business' }), 0);
assert.ok(shareOf(suits(['summer']), 'summer', 'navy blazer', { style: 'business' }) > 0);

// A sweater or hoodie overshadows the shirt under it: any style and season will do. Blazers and jackets don't.
assert.deepEqual(['sweater', 'hoodie', 'blazer', 'jacket', 'coat', 'tshirt'].filter((kind) => overshadows({ kind })), ['sweater', 'hoodie']);
assert.ok(!overshadows(null));
const layer = (id, kind, color, styles, seasons = null) => ({ ...tagged(id, kind, color, ...styles), seasons });
const [tee, sweater, blazer, jacket, pants] = [
  layer('tee', 'tshirt', 'red', ['casual'], ['summer']), layer('sweater', 'sweater', 'grey', ['business']), layer('blazer', 'blazer', 'navy', ['business']),
  layer('jacket', 'jacket', 'black', ['business']), layer('pants', 'pants', 'black', ['business']),
];
const looks = (closet, season, options = {}) => [...new Set(many(closet, { season, style: 'business', ...options }, 30).map(({ pieces }) => SLOTS.map((slot) => pieces[slot]?.id).filter(Boolean).join('+')))].sort();
assert.deepEqual(looks([tee, sweater, pants], 'winter'), ['sweater+tee+pants']);
assert.deepEqual(gaps([tee, sweater, pants], 'winter', 'business').nice, ['a jacket or coat', 'shoes']);
assert.deepEqual(looks([tee, sweater, jacket, pants], 'winter'), ['jacket+sweater+tee+pants']);
// Not under a jacket alone, which comes off, nor under a blazer
assert.deepEqual(looks([tee, sweater, jacket, pants], 'spring'), ['sweater+tee+pants']);
assert.deepEqual(gaps([tee, jacket, pants], 'spring', 'business').must, ['a shirt']);
assert.deepEqual(looks([tee, blazer, pants], 'spring'), ['blazer+pants']);
assert.ok(gaps([tee, blazer, pants], 'spring', 'business').nice.includes('a shirt to go underneath'));
assert.deepEqual(looks([tee, sweater, blazer, pants], 'spring'), ['sweater+tee+pants'], 'a full outfit beats a blazer with no shirt');
// Nor on its own in summer, unless a sweater was picked for it
assert.deepEqual(gaps([tee, sweater, pants], 'summer', 'business').must, ['a shirt or polo']);
assert.deepEqual(looks([tee, { ...sweater, seasons: ['summer'] }, pants], 'summer'), ['sweater+tee+pants']);
// Any style: only the season is overlooked. A shirt with every season taken off stays out.
const notWinter = { ...tee, seasons: ['summer'] };
assert.deepEqual(looks([notWinter, sweater, pants], 'winter', { style: null }), ['sweater+tee+pants']);
assert.deepEqual(looks([{ ...tee, seasons: [] }, sweater, pants], 'winter', { style: null }), ['sweater+pants']);
// Keeping an overshadowed shirt keeps something over it, except a blazer that is kept too
const proper = layer('proper', 'shirt', 'white', ['business']);
for (const [kept, expectedLooks] of [
  [{ top: 'tee' }, ['sweater+tee+pants']], [{ top: 'tee', mid: 'blazer' }, ['blazer+proper+pants']],
]) assert.deepEqual(looks([tee, proper, sweater, blazer, jacket, pants], 'spring', { kept }), expectedLooks);

// The ranking is the true highest scores: the same as scoring every outfit there is
const scoreAll = (closet, season, style) => {
  const choices = wearable(closet, season, style);
  const best = new Map(); // outfits that only differ in a hidden shirt count once
  for (const stack of new Set(expected[season])) {
    const from = (slot) => (stack.includes(slot) ? choices[slot] : [null]);
    for (const mid of from('mid')) for (const top of topsWith(choices, mid)) for (const bottom of choices.bottom) for (const shoes of choices.shoes) for (const outer of from('outer')) {
      const pieces = { outer, mid, top, bottom, shoes };
      const key = keyOf(overshadows(mid) ? { ...pieces, top: null } : pieces);
      best.set(key, Math.max(best.get(key) || 0, scoreOutfit(pieces, style)));
    }
  }
  return [...best.values()].sort((a, b) => b - a);
};
for (const [closet, style] of [[items, null], [wardrobe, null], [wardrobe, 'casual']]) for (const { id: season } of SEASONS) for (const limit of [5, 12, 40]) {
  const list = rankOutfits(closet, { season, style, limit });
  const where = `${style} ${season} ${limit}`;
  assert.deepEqual(list.map(({ score }) => score), scoreAll(closet, season, style).slice(0, limit), where);
  assert.ok(list.every(({ pieces, score }) => score === scoreOutfit(pieces, style)), where);
  assert.equal(new Set(list.map(({ pieces }) => keyOf(pieces))).size, list.length, where);
  // Showing more only adds to the end
  assert.deepEqual(rankOutfits(closet, { season, style, limit: limit + 7 }).slice(0, limit).map(({ pieces }) => keyOf(pieces)), list.map(({ pieces }) => keyOf(pieces)), where);
}
// No random outfit beats the first in the list
for (const { id: style } of STYLES) for (const { id: season } of SEASONS) {
  const [{ score: highest }] = rankOutfits(wardrobe, { season, style });
  assert.ok(many(wardrobe, { season, style }, 30).every((outfit) => outfit.score <= highest), `${style} ${season}`);
}
// Kept pieces are in every outfit of the list
for (const [season, kept] of [['winter', { bottom: 'green pants' }], ['spring', { mid: 'navy hoodie' }], ['spring', { outer: 'denim jacket', shoes: 'brown boots' }], ['fall', { top: 'red tee' }]]) {
  const list = rankOutfits(items, { season, kept });
  assert.ok(list.length > 1);
  for (const { pieces } of list) for (const [slot, id] of Object.entries(kept)) assert.equal(pieces[slot]?.id, id, `${season}: ${id}`);
}
assert.ok(rankOutfits([tee, proper, sweater, blazer, pants], { season: 'spring', style: 'business', kept: { top: 'tee' } }).every(({ pieces }) => pieces.mid.id === 'sweater'));
// Equal scores take turns with the pieces, hidden shirts included
const plain = [...['a', 'b', 'c'].map((id) => piece(id, 'tshirt', 'white')), piece('hoodie', 'hoodie', 'grey'), ...['d', 'e', 'f'].map((id) => piece(id, 'jeans', 'denim'))];
assert.equal(new Set(rankOutfits(plain, { season: 'spring', limit: 3 }).flatMap(({ pieces }) => [pieces.top.id, pieces.bottom.id])).size, 6);
// Fewer outfits than asked for, or none
assert.equal(rankOutfits([items[0], items[5]], { season: 'winter' }).length, 1);
assert.deepEqual(rankOutfits([], { season: 'winter' }), []);

// A full closet of clashing colours, the slowest case, stays quick
const loud = ['#c23434', '#2f9a50', '#e8c24a', '#2f62b5', '#b0309a'];
const full = Array.from({ length: 500 }, (_, i) => ({ id: `p${i}`, name: 'x', kind: ['tshirt', 'hoodie', 'jeans', 'sneakers', 'coat'][i % 5], color: `${loud[(i * 7) % 5].slice(0, 5)}${(i % 90) + 10}` }));
const dressy = Array.from({ length: 500 }, (_, i) => ({ id: `d${i}`, name: 'x', kind: ['shirt', 'blazer', 'pants', 'dressshoes', 'coat'][i % 5], color: `${loud[(i * 7) % 5].slice(0, 5)}${(i % 90) + 10}`, styles: ['formal'] }));
for (const [closet, style] of [[full, null], [dressy, 'formal']]) {
  const start = performance.now();
  for (const { id: season } of SEASONS) { makeOutfit(closet, { season, style, random }); rankOutfits(closet, { season, style }); }
  const each = (performance.now() - start) / 8;
  assert.ok(each < 700, `${style}: ${each} ms`);
}

// Every file must ask for the same version, or browsers mix old and new
const versions = ['index.html', 'closet.js', 'outfits.mjs'].flatMap((file) =>
  [...readFileSync(`closet/${file}`, 'utf8').matchAll(/(?:\/closet|\.)\/[\w-]+\.(?:css|js|mjs)(\?v=\d+)?/g)].map((match) => match[1]));
assert.equal(new Set(versions).size, 1, `versions: ${versions}`);
assert.ok(versions[0]);

console.log('closet outfits tests passed');
