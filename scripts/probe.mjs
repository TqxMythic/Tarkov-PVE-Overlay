// Temporary: prints the shape of tarkov.dev JSON files (removed before merge).
const get = async (path) => { const r = await fetch(`https://json.tarkov.dev/${path}`); return { status: r.status, body: r.ok ? await r.text() : "" }; };
const cat = await get("endpoints"); console.log("endpoints", cat.status, cat.body.slice(0, 4000));
const t = JSON.parse((await get("pve/traders")).body).data; const tl = Array.isArray(t) ? t : Object.values(t);
console.log("trader keys", Object.keys(tl[0])); console.log("trader sample", JSON.stringify(tl[0]).slice(0, 1500));
const items = JSON.parse((await get("pve/items")).body).data; const il = Object.values(items.items ?? items);
console.log("items top keys", Object.keys(items)); console.log("item keys", Object.keys(il[0])); console.log("item sample", JSON.stringify(il.find(i=>i.id==="57347ca924597744596b4e71") ?? il[0]).slice(0, 2500));
for (const f of ["goonReports","goons","fleaMarket","status","playerLevels","questItems","archive","bosses","handbook","lootContainers","traders","maps"]) { const r = await get(`pve/${f}`); console.log("file", f, r.status, r.body.length, r.body.slice(0, 600)); }
const maps = JSON.parse((await get("pve/maps")).body).data; console.log("maps top keys", Object.keys(maps)); const ml = Object.values(maps.maps); const cu = ml.find(m=>m.normalizedName==="customs") ?? ml[0]; console.log("map keys", Object.keys(cu)); console.log("extract sample", JSON.stringify(cu.extracts?.slice(0,3)).slice(0,1500)); console.log("transits", JSON.stringify(cu.transits?.slice(0,1))); console.log("bosses", JSON.stringify(cu.bosses?.slice(0,1)).slice(0,1500));
const fm = await get("pve/fleaMarket"); console.log("flea", fm.status, fm.body.slice(0, 1500));
