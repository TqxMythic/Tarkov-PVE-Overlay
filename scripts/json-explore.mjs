// Temporary: map out json.tarkov.dev's files so the overlay can move off the GraphQL API.
const base = "https://json.tarkov.dev";
const get = async (f) => { const r = await fetch(`${base}/pve/${f}`); console.log(`GET ${f} ${r.status} enc=${r.headers.get("content-encoding")} cache=${r.headers.get("cache-control")}`); return r.json(); };
const out = (label, v, n = 4000) => console.log(`${label}: ${JSON.stringify(v).slice(0, n)}`);

const items = await get("items");
console.log("items.data keys:", Object.keys(items.data), "translations:", JSON.stringify(items.translations));
const I = items.data.items;
const byShort = (s) => Object.values(I).find((i) => i.normalizedName === s);
out("GPU", byShort("graphics-card"));
out("M855A1", byShort("556x45mm-m855a1"));
out("Salewa", byShort("salewa-first-aid-kit"), 6000);
out("roubles", byShort("roubles"), 1500);
for (const k of Object.keys(items.data)) if (k !== "items") out(`items.data.${k}`, items.data[k], 600);
const en = await get("items_en");
out("items_en sample", Object.fromEntries(Object.entries(en.data).slice(0, 4)));

const tasks = await get("tasks");
console.log("tasks.data keys:", Object.keys(tasks.data), "translations:", JSON.stringify(tasks.translations));
const T = Object.values(tasks.data.tasks);
out("task fields union", [...new Set(T.flatMap((t) => Object.keys(t)))]);
out("objective types", [...new Set(T.flatMap((t) => t.objectives.map((o) => o.type)))]);
out("objective fields union", [...new Set(T.flatMap((t) => t.objectives.flatMap((o) => Object.keys(o))))]);
const find = (pred) => T.find(pred);
out("task Debut-ish", find((t) => t.objectives.some((o) => o.type === "shoot")), 3000);
out("task with giveItem", find((t) => t.objectives.some((o) => o.type === "giveItem")), 2500);
out("task with possibleLocations", find((t) => t.objectives.some((o) => o.possibleLocations?.length)), 3000);
out("task with requiredKeys", find((t) => t.objectives.some((o) => o.requiredKeys?.length)), 3000);
out("task with map", find((t) => t.map), 800);
out("questItems sample", Object.values(tasks.data.questItems ?? {})[0], 600);
const ten = await get("tasks_en");
out("tasks_en sample", Object.fromEntries(Object.entries(ten.data).slice(0, 8)));

const hideout = await get("hideout");
const H = Object.values(hideout.data);
out("hideout with trader/skill reqs", H.find((h) => h.levels.some((l) => l.traderRequirements?.length && l.skillRequirements?.length)) ?? H[1], 3000);
out("hideout crafts on station?", Object.keys(H[0]));

const maps = await get("maps");
console.log("maps.data keys:", Object.keys(maps.data));
const customs = Object.values(maps.data.maps).find((m) => m.normalizedName === "customs");
out("customs keys", Object.keys(customs));
out("customs extracts[0..1]", customs.extracts?.slice(0, 2), 1500);
const tr = await get("traders");
out("trader keys", Object.keys(Object.values(tr.data)[0]));
