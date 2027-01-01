// The crop box. Its position and size are fractions of the picture, so they stay
// right at any size on screen.
export const WHOLE = { x: 0, y: 0, width: 1, height: 1 };
export const isWhole = ({ width, height }) => width > 0.995 && height > 0.995;

const within = (value, low, high) => Math.min(high, Math.max(low, value));

// Which way one side of the box moves: -1 for its start, 1 for its end, 0 for neither.
const edgeAt = (value, start, size, reach) => {
  const inside = Math.min(reach, size / 3); // leaves a middle to move a small box by
  if (value > start - reach && value < start + inside) return -1;
  if (value < start + size + reach && value > start + size - inside) return 1;
  return 0;
};

/**
 * What a press at `point` takes hold of: a corner, a side, or the whole box
 * (neither side). Null is outside the box. `reach` is how near counts as on an edge.
 */
export const gripAt = (box, point, reach) => {
  const isNear = (axis, size) => point[axis] > box[axis] - reach[axis] && point[axis] < box[axis] + box[size] + reach[axis];
  if (!isNear("x", "width") || !isNear("y", "height")) return null;
  return { x: edgeAt(point.x, box.x, box.width, reach.x), y: edgeAt(point.y, box.y, box.height, reach.y) };
};

/** The box after dragging that grip by `by`, kept inside the picture and no smaller than `least`. */
export const dragBox = (box, grip, by, least) => {
  const along = (start, size, side, move, min) => {
    if (side < 0) { const moved = within(start + move, 0, start + size - min); return [moved, start + size - moved]; }
    if (side > 0) return [start, within(size + move, min, 1 - start)];
    return [start, size];
  };
  if (!grip.x && !grip.y) return { ...box, x: within(box.x + by.x, 0, 1 - box.width), y: within(box.y + by.y, 0, 1 - box.height) };
  const [x, width] = along(box.x, box.width, grip.x, by.x, Math.min(least.x, box.width));
  const [y, height] = along(box.y, box.height, grip.y, by.y, Math.min(least.y, box.height));
  return { x, y, width, height };
};
