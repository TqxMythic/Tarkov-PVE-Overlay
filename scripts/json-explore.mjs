// Temporary: map out json.tarkov.dev's files so the overlay can move off the GraphQL API.
const base = "https://json.tarkov.dev";
const show = (v, depth = 0) => {
  if (Array.isArray(v)) return `[${v.length}] ${v.length ? show(v[0], depth + 1) : ""}`;
  if (v && typeof v === "object") {
    if (depth > 3) return "{…}";
    return "{ " + Object.entries(v).slice(0, 40).map(([k, x]) => `${k}: ${show(x, depth + 1)}`).join(", ") + " }";
  }
  return JSON.stringify(v)?.slice(0, 60);
};
for (const path of ["", "/pve", "/regular"]) {
  const r = await fetch(base + path + "/");
  console.log(`INDEX ${path}/ HTTP ${r.status} ${(await r.text()).slice(0, 1500).replace(/\s+/g, " ")}`);
}
const files = ["items", "items_en", "tasks", "tasks_en", "hideout", "hideout_en", "crafts", "barters", "maps", "maps_en", "traders", "traders_en", "itemCategories", "handbook", "status", "prices", "itemPrices", "ammo", "questItems", "questItems_en", "lootContainers", "summary"];
for (const f of files) {
  const r = await fetch(`${base}/pve/${f}`);
  const text = await r.text();
  console.log(`\nFILE pve/${f} HTTP ${r.status} ${text.length} bytes ${r.headers.get("content-type")}`);
  if (!r.ok) { console.log("  " + text.slice(0, 200)); continue; }
  let j; try { j = JSON.parse(text); } catch { console.log("  not json: " + text.slice(0, 200)); continue; }
  if (Array.isArray(j)) console.log("  array " + show(j));
  else for (const [k, v] of Object.entries(j)) {
    if (Array.isArray(v)) {
      console.log(`  ${k}: [${v.length}]`);
      // print two full samples, and for tasks a sample with zones/possibleLocations
      for (const s of v.slice(0, 1)) console.log("    sample: " + JSON.stringify(s).slice(0, 2500));
      if (f === "tasks") {
        const z = v.find((t) => JSON.stringify(t).includes("possibleLocations"));
        if (z) console.log("    withLocations: " + JSON.stringify(z).slice(0, 3000));
        const k2 = v.find((t) => JSON.stringify(t).includes("requiredKeys\":[["));
        if (k2) console.log("    withKeys: " + JSON.stringify(k2).slice(0, 2500));
      }
      if (f === "items") {
        const a = v.find((t) => t?.properties?.propertiesType === "ItemPropertiesAmmo");
        if (a) console.log("    ammo: " + JSON.stringify(a).slice(0, 3000));
        const g = v.find((t) => t?.id === "5c0e874186f7745dc7616606" || t?.shortName === "GPU");
        if (g) console.log("    gpu: " + JSON.stringify(g).slice(0, 3000));
      }
    } else if (v && typeof v === "object") {
      const ks = Object.keys(v);
      console.log(`  ${k}: {${ks.length} keys} first: ${ks.slice(0, 3).join(", ")} → ${JSON.stringify(v[ks[0]]).slice(0, 1500)}`);
    } else console.log(`  ${k}: ${JSON.stringify(v).slice(0, 200)}`);
  }
}
