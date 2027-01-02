import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const load = (path) => import(`${pathToFileURL(`${process.cwd()}/closet/${path}`)}?v=28`);
const { colourCalled, colourName, hueHex, read } = await load('colour.mjs');
const { KINDS, kindOf } = await load('kinds.mjs');
const { GREAT, LOUD, SEASONS, SLOTS, STYLES, explain, gaps, keyOf, loudness, makeOutfit, overshadows, rankOutfits, recipeOf, scoreOutfit, topsWith, wearable } = await load('outfits.mjs');
const { WHEEL, bestColours, bestSwap, optionsFor, outfitsWith, placeOnWheel, typesToCompare, worthAdding } = await load('advice.mjs');

let made = 0;
const piece = (kind, colour, styles = [], seasons = null) => ({ id: `p${made += 1}`, name: `My ${colour} ${kind}`, kind, color: colourCalled(colour), styles, seasons });
const wear = (...pieces) => ({ outer: null, mid: null, top: null, bottom: null, shoes: null, ...Object.fromEntries(pieces.map((one) => [kindOf(one.kind).slot, one])) });
const finish = (work) => { let turn; do turn = work.next(); while (!turn.done); return turn.value; };
const random = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// Each colour theory goes by its name
const recipe = (...pieces) => recipeOf(wear(...pieces)).id;
const [jeans, white] = [piece('jeans', 'denim blue'), piece('sneakers', 'white')];
assert.equal(recipe(piece('tshirt', 'black'), jeans, white), 'neutral');
assert.equal(recipe(piece('tshirt', 'burgundy'), jeans, white), 'accent');
assert.equal(recipe(piece('tshirt', 'black'), jeans, piece('sneakers', 'red')), 'accent', 'shoes count');
assert.equal(recipe(piece('sweater', 'black'), piece('tshirt', 'red'), jeans, white), 'hint', 'an overshadowed shirt only peeks out');
assert.equal(recipe(piece('blazer', 'black'), piece('tshirt', 'red'), jeans, white), 'accent', 'one under a blazer shows');
assert.equal(recipe(piece('sweater', 'beige'), piece('tshirt', 'white'), piece('pants', 'brown'), white), 'tonal');
assert.equal(recipe(piece('tshirt', 'red'), piece('pants', 'burgundy'), white), 'tonal');
assert.equal(recipe(piece('tshirt', 'red'), piece('pants', 'yellow'), white), 'neighbours');
assert.equal(recipe(piece('tshirt', 'orange'), piece('pants', 'blue'), white), 'opposites');
assert.equal(recipe(piece('tshirt', 'orange'), piece('pants', 'green'), white), 'mixed');
// What follows the name talks about the same two colours
assert.match(explain(wear(piece('tshirt', 'red'), piece('pants', 'orange'), piece('sneakers', 'blue'))), /^(Red|Orange|Blue) and (red|orange|blue) sit across/);
assert.match(explain(wear(piece('tshirt', 'burgundy'), jeans, white)), /^The burgundy t-shirt is the one real colour\./);

// On the wheel, neutrals are in the middle, strong colours near the edge, and nothing overlaps
for (let seed = 1; seed < 400; seed += 1) {
  const next = random(seed);
  const any = (kind) => ({ kind, color: `#${[0, 0, 0].map(() => Math.floor(next() * 256).toString(16).padStart(2, '0')).join('')}` });
  const greys = seed % 5 === 0;
  const pieces = wear(any('coat'), any(seed % 2 ? 'sweater' : 'blazer'), any('tshirt'), any('pants'), any('boots'));
  if (greys) for (const slot of SLOTS) pieces[slot].color = '#808080';
  const dots = placeOnWheel(pieces);
  assert.deepEqual(dots.map(({ slot }) => slot), SLOTS);
  for (const one of dots) {
    const far = Math.hypot(one.x, one.y);
    assert.ok(Number.isFinite(far) && far + one.size < 0.87, 'inside the ring');
    if (loudness(pieces[one.slot].color) <= LOUD) assert.ok(far + one.size <= WHEEL.inner + 1e-9, 'a neutral stays in the middle');
    else assert.ok(far >= WHEEL.from - 1e-9, 'a strong colour stays out of it');
    for (const two of dots) if (one !== two) assert.ok(Math.hypot(one.x - two.x, one.y - two.y) > (one.size + two.size) * 0.9, `${seed}: ${one.slot} and ${two.slot}`);
  }
  assert.equal(dots.find(({ slot }) => slot === 'top').size, overshadows(pieces.mid) ? WHEEL.hint : WHEEL.dot);
}
// Red at the top, then yellow on the right and blue on the left, as people know it
const spot = (colour) => placeOnWheel({ top: piece('tshirt', colour) })[0];
assert.ok(spot('red').y < -0.5 && spot('yellow').x > 0.4 && spot('blue').x < -0.3);
assert.match(hueHex(40), /^#[0-9a-f]{6}$/);
assert.ok(Math.abs(read(hueHex(40)).h - 40) < 3);

// A closet with a bit of everything
const all = ['casual', 'business'];
const dressy = ['business', 'formal'];
const closet = [
  piece('tshirt', 'white', all), piece('tshirt', 'burgundy', ['casual']), piece('shirt', 'light blue', dressy), piece('shirt', 'white', dressy),
  piece('hoodie', 'grey', ['casual']), piece('sweater', 'olive', all), piece('blazer', 'navy', dressy), piece('jeans', 'denim blue', ['casual']),
  piece('pants', 'beige', all), piece('pants', 'navy', dressy), piece('shorts', 'black', ['casual']), piece('sneakers', 'white', all), piece('boots', 'brown', all), piece('dressshoes', 'black', dressy),
  piece('coat', 'black', [...all, 'formal']), piece('jacket', 'olive', ['casual']),
];

// A swap changes one piece, for a better outfit that can really be worn
let swaps = 0;
for (const season of SEASONS.map(({ id }) => id)) for (const style of [null, ...STYLES.map(({ id }) => id)]) {
  const seen = new Set();
  for (let turn = 0; turn < 12; turn += 1) {
    const { pieces } = makeOutfit(closet, { season, style, seen, random: random(turn + 7) });
    seen.add(keyOf(pieces));
    const swap = bestSwap(closet, pieces, { season, style });
    if (!swap) continue;
    swaps += 1;
    assert.deepEqual(SLOTS.filter((slot) => swap.pieces[slot] !== pieces[slot]), [swap.slot]);
    assert.equal(swap.pieces[swap.slot], swap.item);
    assert.equal(swap.score, scoreOutfit(swap.pieces, style));
    assert.equal(swap.gain, swap.score - scoreOutfit(pieces, style));
    assert.ok(swap.gain >= 3);
    const choices = wearable(closet, season, style);
    for (const slot of SLOTS) if (swap.pieces[slot]) assert.ok((slot === 'top' ? topsWith(choices, swap.pieces.mid) : choices[slot]).includes(swap.pieces[slot]));
    // What's kept is never the one to go
    const kept = { [swap.slot]: pieces[swap.slot].id };
    assert.notEqual(bestSwap(closet, pieces, { season, style, kept })?.slot, swap.slot);
  }
  // Nothing beats the best outfit
  const [best] = rankOutfits(closet, { season, style });
  assert.equal(bestSwap(closet, best.pieces, { season, style }), null, `${season} ${style}`);
}
assert.ok(swaps > 20);

// Pressing a piece offers everything owned for its place
for (const season of SEASONS.map(({ id }) => id)) for (const style of [null, ...STYLES.map(({ id }) => id)]) for (let turn = 0; turn < 4; turn += 1) {
  const { pieces } = makeOutfit(closet, { season, style, random: random(turn + 3) });
  const choices = wearable(closet, season, style);
  for (const slot of SLOTS.filter((one) => pieces[one])) {
    const { fits, others } = optionsFor(closet, pieces, slot, { season, style });
    assert.equal(fits.length + others.length, closet.filter(({ kind }) => kindOf(kind).slot === slot).length, 'nothing is left out');
    assert.equal(fits[0].item, pieces[slot], 'what is worn comes first');
    assert.deepEqual(fits[0].pieces, pieces);
    assert.ok(fits.slice(2).every(({ score }, index) => score <= fits[index + 1].score), 'then the highest');
    for (const fit of fits) {
      assert.equal(fit.score, scoreOutfit(fit.pieces, style));
      assert.equal(fit.pieces[slot], fit.item);
      // Only a shirt that can't stay under another layer changes along with it
      assert.ok(SLOTS.filter((one) => fit.pieces[one] !== pieces[one]).every((one) => one === slot || (slot === 'mid' && one === 'top')));
      for (const one of SLOTS) if (fit.pieces[one]) assert.ok((one === 'top' ? topsWith(choices, fit.pieces.mid) : choices[one]).includes(fit.pieces[one]), `${season} ${style}: ${fit.pieces[one].name}`);
    }
    const swap = bestSwap(closet, pieces, { season, style });
    if (swap?.slot === slot) assert.equal(fits[1].score, swap.score, 'the suggested swap is the best of them');
  }
}
{
  const [sweater, blazer, red, dressy, pants] = [piece('sweater', 'grey', ['business']), piece('blazer', 'navy', ['business']), piece('tshirt', 'red', ['casual']), piece('shirt', 'white', ['business']), piece('pants', 'navy', ['business'])];
  const [slides, runners, loafers, plain] = [piece('sandals', 'black', ['business']), piece('sneakers', 'white', ['casual']), piece('dressshoes', 'black', ['business']), piece('sneakers', 'black')];
  const mine = [sweater, blazer, red, dressy, pants, slides, runners, loafers, plain, { ...piece('boots', 'brown', ['business']), color: null }];
  const now = wear(sweater, red, pants, loafers);
  const context = { season: 'winter', style: 'business' };
  assert.equal(optionsFor(mine, now, 'mid', context).fits[1].pieces.top, dressy, 'a casual t-shirt can hide under a sweater but not under a blazer');
  assert.equal(optionsFor(mine.filter((one) => one !== dressy), now, 'mid', context).fits[1].pieces.top, null);
  assert.deepEqual(optionsFor(mine, now, 'shoes', context).others.map(({ why }) => why), ['season', 'style', 'untagged', 'colour']);
}

// How many outfits a piece opens up is how many great ones the ranking has with it
for (const season of SEASONS.map(({ id }) => id)) for (const added of [piece('sneakers', 'black'), piece('sweater', 'cream'), piece('pants', 'grey'), piece('tshirt', 'navy'), piece('coat', 'tan'), piece('blazer', 'grey')]) {
  const { slot } = kindOf(added.kind);
  const { count } = outfitsWith(closet, added, { season });
  const listed = rankOutfits([...closet, added], { season, kept: { [slot]: added.id }, limit: 5000 })
    .filter(({ pieces, score }) => score >= GREAT && pieces[slot] === added && !(slot === 'top' && overshadows(pieces.mid)));
  assert.equal(count, listed.length, `${season}: ${added.name}`);
}
assert.equal(outfitsWith(closet, piece('hat', 'black'), { season: 'winter' }).count, 0);
assert.equal(outfitsWith(closet, piece('sandals', 'brown'), { season: 'winter' }).count, 0);

// What's worth adding: the Missing list and a few ideas, the most useful first
const wants = [piece('sneakers', 'black', all), piece('coat', 'tan', all), piece('sweater', 'cream', all), piece('tshirt', 'red', ['casual']), piece('hat', 'black'), { ...piece('pants', 'grey'), color: null }, piece('jeans', 'light blue', ['casual'])];
for (const season of SEASONS.map(({ id }) => id)) for (const style of [null, ...STYLES.map(({ id }) => id)]) {
  const rows = finish(worthAdding(closet, wants, { season, style }));
  assert.ok(rows.length <= 6);
  assert.ok(rows.every(({ count }, index) => count > 0 && (!index || count <= rows[index - 1].count)));
  assert.ok(rows.filter(({ want }) => want).every(({ want }) => wants.includes(want) && want.color && (!style || want.styles.includes(style))));
  const ideas = rows.filter(({ idea }) => idea).map(({ idea }) => idea);
  assert.equal(new Set(ideas.map(({ kind }) => kindOf(kind).slot)).size, ideas.length, 'each for another part of the outfit');
  // Summer and Business formal can have so little to choose from that one comes back
  if (style !== 'formal' && season !== 'summer') assert.equal(new Set(ideas.map(({ color }) => color)).size, ideas.length, `and another colour: ${season} ${style} ${ideas.map(({ name }) => name)}`);
  for (const { name, kind, color } of ideas) {
    assert.equal(name.toLowerCase(), `${colourName(color)} ${kindOf(kind).label.toLowerCase()}`);
    assert.ok(name[0] === name[0].toUpperCase());
    assert.ok(![...closet, ...wants].some((one) => one.kind === kind && one.color === color && (!style || one.styles.includes(style))), `${name} isn’t there yet`);
  }
  if (season === 'summer') assert.ok(!ideas.some(({ kind }) => ['sweater', 'coat', 'jacket'].includes(kind)));
  if (style === 'formal') assert.ok(ideas.every(({ kind }) => ['coat', 'blazer', 'shirt', 'pants', 'dressshoes'].includes(kind)));
}
// An idea that went on the Missing list takes the place of others like it
{
  const [{ idea }] = finish(worthAdding(closet, [], { season: 'fall' }));
  const { slot } = kindOf(idea.kind);
  const rows = finish(worthAdding(closet, [{ ...idea, styles: [], seasons: null }], { season: 'fall' }));
  assert.equal(rows[0].want?.name, idea.name);
  assert.ok(!rows.some((row) => row.idea && kindOf(row.idea.kind).slot === slot));
}
// The other half of a suit is offered in the same cloth
const halfSuit = [piece('blazer', 'dark grey', dressy), piece('shirt', 'white', dressy), piece('pants', 'beige', dressy), piece('dressshoes', 'black', dressy)];
assert.deepEqual(finish(worthAdding(halfSuit, [], { season: 'spring', style: 'formal' })).find(({ idea }) => idea.kind === 'pants')?.idea.color, colourCalled('dark grey'));
// Too little to make an outfit with, so nothing to count
assert.deepEqual(finish(worthAdding([piece('hat', 'black')], [], { season: 'winter' })), []);

// The colours of one type, by how many different great outfits each makes over the year
for (const style of [null, ...STYLES.map(({ id }) => id)]) for (const kind of typesToCompare(style)) {
  const rows = finish(bestColours(closet, [], kind, style));
  assert.ok(rows.length > 1, `${kind} has colours to choose between`);
  assert.equal(new Set(rows.map(({ color }) => color)).size, rows.length);
  rows.forEach((row, index) => {
    assert.ok(!index || rows[index - 1].count >= row.count, 'the most first');
    const added = { id: 'idea', kind, color: row.color, styles: style ? [style] : [], seasons: null };
    const each = SEASONS.map(({ id: season }) => outfitsWith(closet, added, { season, style }).count);
    assert.ok(row.count <= each.reduce((sum, count) => sum + count, 0) && row.count >= Math.max(...each), 'an outfit for two seasons counts once');
    assert.equal(Boolean(row.best), row.count > 0);
    if (row.best) assert.deepEqual([row.best[kindOf(kind).slot].id, row.best[kindOf(kind).slot].color], ['idea', row.color]);
  });
}
assert.equal(typesToCompare()[0], 'pants');
assert.deepEqual(typesToCompare('formal'), ['pants', 'shirt', 'blazer', 'coat', 'dressshoes']);
// With only dark clothes, dark pants make nothing great and light ones do
{
  const dark = [piece('hoodie', 'black'), piece('sweater', 'dark grey'), piece('tshirt', 'black'), piece('sneakers', 'black')];
  const rows = finish(bestColours(dark, [], 'pants'));
  const count = (colour) => rows.find(({ name }) => name === colour).count;
  assert.ok(count('beige') > 0 && count('grey') > 0);
  assert.equal(count('black') + count('navy') + count('brown'), 0);
}
// It says what's owned or wanted already in about that colour
{
  const wanted = piece('pants', 'olive');
  const rows = finish(bestColours([...closet, piece('jeans', 'black')], [wanted], 'pants'));
  const row = (colour) => rows.find(({ name }) => name === colour);
  assert.equal(row('beige').like.kind, 'pants');
  assert.equal(row('black').like.kind, 'jeans');
  assert.equal(row('olive').want, wanted);
  assert.equal(row('grey').like || row('grey').want, null);
  // On the Missing list too, jeans take up a colour of pants, and the same type goes first
  const jeans = piece('jeans', 'grey');
  const wants = finish(bestColours(closet, [jeans, piece('shorts', 'navy'), piece('jeans', 'olive'), wanted], 'pants'));
  assert.equal(wants.find(({ name }) => name === 'grey').want, jeans);
  assert.equal(wants.find(({ name }) => name === 'olive').want, wanted);
  assert.equal(wants.find(({ name }) => name === 'navy').want, null);
  // Outfits are made of both lists
  const counts = (rows) => rows.map(({ name, count }) => `${name} ${count}`);
  const dressed = ['business'];
  const own = [piece('shirt', 'white', dressed), piece('dressshoes', 'brown', dressed)];
  const toBuy = [piece('pants', 'navy', dressed), piece('pants', 'grey', dressed)];
  const sweaters = (...lists) => finish(bestColours(...lists, 'sweater', 'business'));
  assert.ok(sweaters(own, []).every(({ count }) => count === 0));
  const both = sweaters(own, toBuy);
  assert.ok(both[0].count > 0 && toBuy.includes(both[0].best.bottom));
  assert.deepEqual(counts(both), counts(sweaters([...own, ...toBuy], [])));
}
// Two pairs of pants that do equally well both show, the ones on the Missing list too
{
  const dressed = ['business'];
  const own = [piece('shirt', 'white', dressed), piece('boots', 'tan', dressed), piece('sneakers', 'white', dressed), piece('jeans', 'navy', dressed)];
  const pants = [piece('pants', 'black', dressed), piece('pants', 'dark brown', dressed)];
  const cream = finish(bestColours(own, pants, 'sweater', 'business')).find(({ name }) => name === 'cream');
  assert.ok(pants.every((pair) => cream.partners.includes(pair)), 'neither hides the other');
  assert.equal(cream.partners[0], cream.best.bottom);
  assert.equal(new Set(cream.partners).size, cream.partners.length);
  // and pants show the tops
  const tops = [piece('sweater', 'cream', dressed), piece('sweater', 'light grey', dressed)];
  const navy = finish(bestColours([...own, ...tops], [], 'pants', 'business')).find(({ name }) => name === 'black');
  assert.ok(tops.every((top) => navy.partners.includes(top)));
  for (const { count, partners } of finish(bestColours(own, pants, 'sweater', 'business'))) assert.equal(count > 0, partners.length > 0);
}
// The other half of a suit is offered in the same cloth here too
assert.equal(finish(bestColours(halfSuit, [], 'pants', 'formal'))[0].color, colourCalled('dark grey'));
// Nothing to match with
assert.ok(finish(bestColours([piece('hat', 'black')], [], 'pants')).every(({ count, best }) => count === 0 && best === null));

console.log('closet advice tests passed');
