import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { WHOLE, dragBox, gripAt, isWhole } = await import(pathToFileURL(`${process.cwd()}/closet/crop.mjs`));

assert.ok(isWhole(WHOLE) && !isWhole({ ...WHOLE, width: 0.9 }));

// What a press takes hold of
const reach = { x: 0.05, y: 0.05 };
const box = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
for (const [x, y, grip] of [
  [0.5, 0.5, { x: 0, y: 0 }], [0.2, 0.2, { x: -1, y: -1 }], [0.82, 0.78, { x: 1, y: 1 }], [0.17, 0.5, { x: -1, y: 0 }], [0.5, 0.8, { x: 0, y: 1 }],
  [0.1, 0.5, null], [0.5, 0.9, null],
]) assert.deepEqual(gripAt(box, { x, y }, reach), grip, `${x},${y}`);
assert.deepEqual(gripAt({ x: 0.4, y: 0.4, width: 0.06, height: 0.06 }, { x: 0.43, y: 0.43 }, reach), { x: 0, y: 0 }, 'a small box can still be moved');
assert.deepEqual(gripAt(WHOLE, { x: -0.03, y: 1.03 }, reach), { x: -1, y: 1 }, 'just outside the picture counts');

// Dragging
const least = { x: 0.1, y: 0.1 };
const near = (actual, expected) => { for (const key of Object.keys(WHOLE)) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-9, `${key}: ${actual[key]} should be ${expected[key]}`); };
near(dragBox(box, { x: 0, y: 0 }, { x: 0.1, y: -0.05 }, least), { ...box, x: 0.3, y: 0.15 });
near(dragBox(box, { x: 0, y: 0 }, { x: 5, y: -5 }, least), { ...box, x: 0.4, y: 0 });
near(dragBox(box, { x: -1, y: -1 }, { x: 0.1, y: -0.1 }, least), { x: 0.3, y: 0.1, width: 0.5, height: 0.7 });
near(dragBox(box, { x: 1, y: 0 }, { x: 0.1, y: 0.4 }, least), { ...box, width: 0.7 });
near(dragBox(box, { x: -1, y: 1 }, { x: 5, y: -5 }, least), { x: 0.7, y: 0.2, width: 0.1, height: 0.1 });
near(dragBox(box, { x: 1, y: -1 }, { x: 5, y: -5 }, least), { x: 0.2, y: 0, width: 0.8, height: 0.8 });
// On a small picture the least size may be more than the box; it never grows by itself
near(dragBox({ ...box, width: 0.05 }, { x: 1, y: 0 }, { x: -0.02, y: 0 }, least), { ...box, width: 0.05 });
// Whatever is dragged, the box stays inside the picture
for (let i = 0, now = WHOLE, seed = 3; i < 2000; i += 1) {
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  now = dragBox(now, { x: Math.floor(next() * 3) - 1, y: Math.floor(next() * 3) - 1 }, { x: next() * 2 - 1, y: next() * 2 - 1 }, least);
  assert.ok(now.x >= 0 && now.y >= 0 && now.width >= 0.1 - 1e-9 && now.height >= 0.1 - 1e-9 && now.x + now.width <= 1 + 1e-9 && now.y + now.height <= 1 + 1e-9, JSON.stringify(now));
}

console.log('closet crop tests passed');
