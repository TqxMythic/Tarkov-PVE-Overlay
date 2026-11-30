// Bundled offline fallback for access keys (the real list is in Supabase: see supabase/README.md). Codes are stored as salted hashes in
// access-codes.json, which is bundled into the .exe. Rebuild (npm run dist) after a change.
//
//   npm run code -- add <label> [code]   add a code (a random one if you leave it out) and print it
//   npm run code -- remove <label>       revoke it: anyone who used it is asked again in the next version
//   npm run code -- list                 show the labels (codes can't be shown, only their hashes are kept)
import { createHash, randomInt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FILE = "access-codes.json";
const SALT = "tarkov-pve-overlay:access:v1:"; // must match src/main/access.ts
const normalize = (c) => c.toUpperCase().replace(/[\s-]+/g, "");
const hash = (c) => createHash("sha256").update(SALT + normalize(c)).digest("hex");
const load = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { codes: [] });
const save = (d) => writeFileSync(FILE, JSON.stringify(d, null, 2) + "\n");

// No 0/O or 1/I so codes are easy to read out.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randomCode = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")).join("-");

const [cmd, label, given] = process.argv.slice(2);
const data = load();
if (cmd === "add" && label) {
  if (data.codes.some((c) => c.label === label)) {
    console.error(`A code labelled "${label}" already exists. Remove it first or pick another label.`);
    process.exit(1);
  }
  const code = given ?? randomCode();
  if (normalize(code).length < 4) {
    console.error("Use at least 4 letters or digits.");
    process.exit(1);
  }
  data.codes.push({ label, hash: hash(code), added: new Date().toISOString().slice(0, 10) });
  save(data);
  console.log(`Added "${label}". The code is:\n\n    ${code}\n\nSave it somewhere: only its hash is stored. Run npm run dist to build a version that accepts it.`);
} else if (cmd === "remove" && label) {
  const before = data.codes.length;
  data.codes = data.codes.filter((c) => c.label !== label);
  save(data);
  console.log(before === data.codes.length ? `No code labelled "${label}".` : `Removed "${label}". Rebuild with npm run dist and share the new version.`);
} else if (cmd === "list") {
  if (!data.codes.length) console.log("No codes: the app opens without asking.");
  for (const c of data.codes) console.log(`${c.label}  (added ${c.added ?? "?"})`);
} else {
  console.log("Usage:\n  npm run code -- add <label> [code]\n  npm run code -- remove <label>\n  npm run code -- list");
}
