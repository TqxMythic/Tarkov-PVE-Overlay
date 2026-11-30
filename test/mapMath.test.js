// Map maths: game position → map → pixels, panning limits and zooming around the cursor.
// Run with: npm test
const assert = require("assert");
const { project, mapBox, arrowDeg, panOffset, zoomAround } = require("../dist/renderer/mapMath.js");

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);
const customs = { transform: [0.239, 168.65, 0.239, 136.35], coordinateRotation: 180, bounds: [[698, -307], [-372, 237]] };
const factory = { transform: [1.629, 119.9, 1.629, 139.3], coordinateRotation: 90, bounds: [[77, -64.5], [-65.5, 67.4]] };

// Rotation 180 flips both axes before the transform.
{
  const [x, y] = project(customs, 0, 0);
  near(x, 168.65, "origin x"); near(y, 136.35, "origin y");
  const [x2, y2] = project(customs, 100, 50);
  near(x2, 0.239 * -100 + 168.65, "x"); near(y2, -0.239 * -50 + 136.35, "y");
}
// Rotation 90 swaps the axes.
{
  const [x, y] = project(factory, 10, 0);
  near(x, 119.9, "x after 90°");
  near(y, -1.629 * 10 + 139.3, "y after 90°");
}
// The map box covers every corner of the bounds, and each corner lands on its edge.
for (const cfg of [customs, factory]) {
  const b = mapBox(cfg);
  assert.ok(b.w > 0 && b.h > 0);
  for (const x of [cfg.bounds[0][0], cfg.bounds[1][0]]) for (const z of [cfg.bounds[0][1], cfg.bounds[1][1]]) {
    const [px, py] = project(cfg, x, z);
    assert.ok(px >= b.minX - 1e-9 && px <= b.minX + b.w + 1e-9 && py >= b.minY - 1e-9 && py <= b.minY + b.h + 1e-9, "corner inside box");
  }
}
// The arrow gets tarkov.dev's extra half turn on 90°/270° maps only.
assert.equal(arrowDeg(customs, 10), 190);
assert.equal(arrowDeg(factory, 10), 280);

// Panning: centred when it can be, never past the map's edges.
assert.deepEqual(panOffset(400, 300, 1600, 1200, 800, 600), [-600, -450]);
assert.deepEqual(panOffset(400, 300, 1600, 1200, 0, 0), [0, 0], "top-left corner");
assert.deepEqual(panOffset(400, 300, 1600, 1200, 1600, 1200), [-1200, -900], "bottom-right corner");

// Zooming with the wheel keeps the map point under the cursor in place.
{
  const view = { tx: -100, ty: -50, k0: 2, zoom: 1.5, W: 400, H: 300, minX: 10, minY: 20 };
  const mx = 120, my = 80;
  const before = [view.minX + (mx - view.tx) / (view.k0 * view.zoom), view.minY + (my - view.ty) / (view.k0 * view.zoom)];
  const z = zoomAround(view, mx, my, true);
  near(z.zoom, 1.875, "zoom step");
  const k2 = view.k0 * z.zoom;
  // With the new centre in the middle of the viewport, the cursor shows the same map point.
  const tx = view.W / 2 - (z.center[0] - view.minX) * k2;
  const ty = view.H / 2 - (z.center[1] - view.minY) * k2;
  near(view.minX + (mx - tx) / k2, before[0], "same x under cursor");
  near(view.minY + (my - ty) / k2, before[1], "same y under cursor");
  assert.equal(zoomAround({ ...view, zoom: 6 }, mx, my, true).zoom, 6, "6× at most");
  assert.equal(zoomAround({ ...view, zoom: 1 }, mx, my, false).zoom, 1, "1× at least");
}

console.log("map maths: all assertions passed");
