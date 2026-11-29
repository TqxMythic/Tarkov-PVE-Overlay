// Keeps everyone on the latest release from GitHub. The installed version downloads updates in the
// background and installs them when you quit; the portable .exe can't replace itself, so it tells
// you a new version is out and links to the download.
import { app, Notification, shell } from "electron";
import { net } from "electron";

const REPO = "TqxMythic/Tarkov-PVE-Overlay";
const RELEASES = `https://github.com/${REPO}/releases/latest`;
const EVERY = 6 * 3600_000;

export interface UpdateState {
  /** "ready": downloaded, installs on quit. "available": portable, download it yourself. */
  status: "none" | "available" | "ready";
  version: string | null;
}

let state: UpdateState = { status: "none", version: null };
let onChange: (s: UpdateState) => void = () => undefined;
let installNow: (() => void) | null = null;

export const updateState = () => state;

/** Newer if any of major.minor.patch is higher. */
export function isNewer(latest: string, current: string): boolean {
  const p = (v: string) => v.replace(/^v/, "").split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
  const [a, b] = [p(latest), p(current)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

function set(next: UpdateState, body: string, click?: () => void) {
  if (state.status === next.status && state.version === next.version) return;
  state = next;
  onChange(state);
  if (Notification.isSupported()) {
    const n = new Notification({ title: "Tarkov PVE Overlay", body });
    if (click) n.on("click", click);
    n.show();
  }
}

async function checkPortable() {
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) return;
    const tag = String(((await res.json()) as { tag_name?: string }).tag_name ?? "");
    if (tag && isNewer(tag, app.getVersion())) {
      const v = tag.replace(/^v/, "");
      set({ status: "available", version: v }, `Version ${v} is out. Click to download it.`, openDownload);
    }
  } catch (err) {
    console.warn("Update check:", err);
  }
}

function startInstalled() {
  // Loaded only in the installed app; electron-updater reads app-update.yml from the install folder.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { autoUpdater } = require("electron-updater") as typeof import("electron-updater");
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-downloaded", (info) => {
    installNow = () => autoUpdater.quitAndInstall(true, true);
    set({ status: "ready", version: info.version }, `Version ${info.version} is ready. It installs the next time the overlay closes, or restart it from the tray.`);
  });
  autoUpdater.on("error", (err) => console.warn("Auto update:", err?.message ?? err));
  const check = () => autoUpdater.checkForUpdates().catch((err) => console.warn("Update check:", err?.message ?? err));
  setTimeout(check, 15_000);
  setInterval(check, EVERY);
}

export const openDownload = () => shell.openExternal(RELEASES);
export const restartToUpdate = () => installNow?.();

/** Starts checking for updates (built app only). `changed` runs when an update shows up. */
export function startUpdates(changed: (s: UpdateState) => void) {
  onChange = changed;
  if (!app.isPackaged) return;
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    setTimeout(checkPortable, 15_000);
    setInterval(checkPortable, EVERY);
  } else startInstalled();
}
