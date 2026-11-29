// Copies HTML and CSS next to the compiled JS.
import { cpSync, mkdirSync } from "node:fs";
for (const [dir, files] of [["renderer", ["index.html", "styles.css"]], ["settings", ["settings.html", "settings.css"]], ["unlock", ["unlock.html", "unlock.css"]]]) {
  mkdirSync(`dist/${dir}`, { recursive: true });
  for (const f of files) cpSync(`src/${dir}/${f}`, `dist/${dir}/${f}`);
}
