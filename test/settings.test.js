// Settings validation: a hand-edited or broken settings file never breaks the overlay.
// Run with: npm test
const assert = require("assert");
const Module = require("module");
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === "electron" ? { app: { getPath: () => require("os").tmpdir() } } : realLoad.call(this, request, ...rest);
};
const { normalize, DEFAULT_SETTINGS } = require("../dist/main/settings.js");

// Garbage in: defaults out.
for (const junk of [null, undefined, 42, "text", [], { hotkeys: "F5", minimap: [1, 2] }]) assert.deepEqual(normalize(junk), DEFAULT_SETTINGS);

// Numbers are clamped and strings converted; out-of-range choices fall back.
const s = normalize({ panelOpacity: 5, uiScale: "0.1", display: 3.6, gameMode: "arena", minimap: { radiusMeters: 9999, size: "abc", shape: "triangle", startMode: "full", questColor: "#ABCDEF" } });
assert.equal(s.panelOpacity, 1);
assert.equal(s.uiScale, 0.7);
assert.equal(s.display, 4);
assert.equal(s.gameMode, DEFAULT_SETTINGS.gameMode);
assert.equal(s.minimap.radiusMeters, 400);
assert.equal(s.minimap.size, DEFAULT_SETTINGS.minimap.size);
assert.equal(s.minimap.shape, DEFAULT_SETTINGS.minimap.shape);
assert.equal(s.minimap.startMode, DEFAULT_SETTINGS.minimap.startMode, "the full map can't be the start mode");
assert.equal(s.minimap.questColor, "#abcdef");
assert.equal(normalize({ minimap: { questColor: "red; background:url(x)" } }).minimap.questColor, DEFAULT_SETTINGS.minimap.questColor);

// Hotkeys: trimmed and length-capped; empty keeps the old key.
const h = normalize({ hotkeys: { priceCheck: "  Ctrl+P  ", minimap: "", ammo: "x".repeat(200) } });
assert.equal(h.hotkeys.priceCheck, "Ctrl+P");
assert.equal(h.hotkeys.minimap, DEFAULT_SETTINGS.hotkeys.minimap);
assert.equal(h.hotkeys.ammo.length, 60);

// Folders: "" or null means "find it", anything else is kept (trimmed).
assert.equal(normalize({ eftLogsPath: "" }).eftLogsPath, null);
assert.equal(normalize({ eftLogsPath: "  D:\\Games\\EFT  " }).eftLogsPath, "D:\\Games\\EFT");

// Unknown keys are dropped, and a patch is applied on top of the current settings.
assert.equal("evil" in normalize({ evil: 1 }), false);
const base = normalize({ uiScale: 1.2 });
assert.equal(normalize({ panelOpacity: 0.5 }, base).uiScale, 1.2);

console.log("settings validation: all assertions passed");
