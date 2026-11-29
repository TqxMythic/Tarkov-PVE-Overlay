// Map key tap vs hold. Run with: npm test
const assert = require("assert");
const { TapOrHold, acceleratorToVk } = require("../dist/main/holdKey.js");

assert.equal(acceleratorToVk("F6"), 0x75);
assert.equal(acceleratorToVk("Ctrl+Shift+M"), 0x4d);
assert.equal(acceleratorToVk("num5"), 0x65);
assert.equal(acceleratorToVk("Alt+`"), 0xc0);
assert.equal(acceleratorToVk("MediaPlayPause"), null);

let t = 0, down = true;
const log = [];
const ctl = new TapOrHold(() => down, { tap: () => log.push("tap"), holdStart: () => log.push("hold"), holdEnd: () => log.push("end") }, 250, 1e9, () => t);
// quick tap
ctl.press(); t = 100; ctl.poll(); down = false; ctl.poll();
assert.deepEqual(log, ["tap"]);
// hold, with the hotkey repeating while held
down = true; t = 1000; ctl.press(); t = 1100; ctl.press(); ctl.poll(); t = 1300; ctl.poll(); t = 2000; ctl.poll();
assert.deepEqual(log, ["tap", "hold"], "hold starts once, repeats ignored");
down = false; ctl.poll();
assert.deepEqual(log, ["tap", "hold", "end"]);
ctl.poll();
assert.equal(log.length, 3, "nothing after release");
ctl.stop();
console.log("map key tap/hold: all assertions passed");
