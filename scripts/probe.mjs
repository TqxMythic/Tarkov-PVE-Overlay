// Temporary: prints the shape of tarkov.dev JSON files (removed before merge).
const get = async (path) => { const r = await fetch(`https://json.tarkov.dev/${path}`); return r.ok ? (await r.json()).data : null; };
const items = await get("pve/items"); console.log("fleaMarket", JSON.stringify(items.fleaMarket).slice(0, 3000)); console.log("settings", JSON.stringify(items.settings).slice(0, 800)); console.log("ammo-ish basePrice sample", items.items["5c0d5e4486f77478390952fe"]?.basePrice);
const maps = await get("pve/maps"); console.log("goonReports", JSON.stringify(maps.goonReports).slice(0, 1500)); 
const mr = await get("regular/maps"); console.log("goonReports regular", JSON.stringify(mr.goonReports).slice(0, 1000));
const st = await (await fetch("https://json.tarkov.dev/status")).text(); console.log("status", st.slice(0, 800));
const ph = await (await fetch("https://json.tarkov.dev/pve/prices/57347ca924597744596b4e71")).text(); console.log("price history", ph.length, ph.slice(0, 500));
