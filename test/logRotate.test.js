// The game starts a new numbered log file (backend_001.log) when one grows large. The watcher must
// pick it up without a restart, or a raid that ends there (extract, death, MIA) never ends. npm test
const { LogWatcher } = require('../dist/main/logWatcher.js');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tpo-logs-'));
const folder = path.join(root, 'log_2026.11.30_20-00-00_1.0.0');
fs.mkdirSync(folder);
const ts = (ms) => {
  const d = new Date(ms);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}.${p(d.getUTCMilliseconds(), 3)} +00:00`;
};
const now = Date.now();
const app = (ms, m) => `${ts(ms)}|1.0.0|Info|application|${m}\n`;
const be = (ms, url) => `${ts(ms)}|1.0.0|Info|backend|---> Request HTTPS, id [7]: URL: https://prod.escapefromtarkov.com${url}, crc: .\n`;
fs.writeFileSync(path.join(folder, 'log_2026 application_000.log'), app(now - 40 * 60e3, 'Session mode: Pve') + app(now - 39 * 60e3, 'GameStarting') + app(now - 38 * 60e3, 'GameStarted'));
fs.writeFileSync(path.join(folder, 'log_2026 backend_000.log'), be(now - 39 * 60e3, '/client/match/local/start'));

(async () => {
  const w = new LogWatcher(root, 50);
  await w.start();
  assert.equal(w.state.phase, 'in-raid');
  // The backend log rolls over mid-raid; the raid result lands in the new file.
  await new Promise((r) => setTimeout(r, 120));
  fs.writeFileSync(path.join(folder, 'log_2026 backend_001.log'), be(now - 1000, '/client/match/local/end'));
  for (let i = 0; i < 40 && w.state.phase !== 'ended'; i++) await new Promise((r) => setTimeout(r, 50));
  w.stop();
  assert.equal(w.state.phase, 'ended', 'raid end in a rolled-over backend log is seen');
  fs.rmSync(root, { recursive: true, force: true });
  console.log('logRotate: all assertions passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
