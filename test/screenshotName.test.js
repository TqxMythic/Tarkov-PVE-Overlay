// Checks screenshot filename parsing (position + facing). Run with: npm test
const assert = require("assert");
const { parseScreenshotName, quaternionToYaw } = require("../dist/main/screenshotWatcher.js");

const f = parseScreenshotName("2026-11-28[14-30]_123.45, 2.10, -56.78_0.0, 0.70711, 0.0, 0.70711_12.34 (0).png");
assert.ok(f, "should parse the documented example");
assert.deepEqual([f.x, f.y, f.z], [123.45, 2.1, -56.78]);
assert.ok(Math.abs(f.yaw - 90) < 0.01, `yaw ${f.yaw}`);

const g = parseScreenshotName("2026-11-28[09-05]_-12.30, 0.55, 301.99_0.0, -0.38268, 0.0, 0.92388_7.01 (1).png");
assert.ok(g && Math.abs(g.yaw + 45) < 0.01, `yaw ${g && g.yaw}`);

assert.equal(parseScreenshotName("2026-11-28[14-30]_1 (0).png"), null, "no position → ignored");
assert.equal(parseScreenshotName("holiday photo.png"), null);
assert.ok(Math.abs(quaternionToYaw(0, 0, 0, 1)) < 1e-9);
console.log("screenshot names: all assertions passed");
