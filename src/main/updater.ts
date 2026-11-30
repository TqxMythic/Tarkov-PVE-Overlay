// Keeps everyone on the latest release from GitHub. The installed version downloads updates in the
// background and installs them when you quit; the portable .exe can't replace itself, so it tells
// you a new version is out and links to the download.
import { app, Notification, shell } from "electron";
import { net } from "electron";
import type { UpdateCheck } from "../shared/types";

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
let checkInstalled: (() => Promise<string | null>) | null = null;

export const updateState = () => state;
let promptHandled = false;
/** The app shows its own update pop-up, so skip the Windows notification. */
export const handleUpdatePrompt = () => (promptHandled = true);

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
  // The overlay asks with its own "Restart now / Later" pop-up, held back until you're out of a raid.
  if (promptHandled) return;
  if (Notification.isSupported()) {
    const n = new Notification({ title: "Tarkov PVE Overlay", body });
    if (click) n.on("click", click);
    n.show();
  }
}

/** The newest release's version on GitHub (portable check). Throws if GitHub can't be reached. */
async function latestRelease(): Promise<string | null> {
  const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const tag = String(((await res.json()) as { tag_name?: string }).tag_name ?? "");
  return tag ? tag.replace(/^v/, "") : null;
}

async function checkPortable() {
  try {
    const v = await latestRelease();
    if (v && isNewer(v, app.getVersion())) set({ status: "available", version: v }, `Version ${v} is out. Click to download it.`, openDownload);
  } catch (err) {
    console.warn("Update check:", err);
  }
}

/**
 * The Settings "Check for updates" button. When an update is already waiting, the same button
 * installs it (installed version) or opens the download page (portable).
 */
export async function checkNow(): Promise<UpdateCheck> {
  const current = app.getVersion();
  if (!app.isPackaged) return { status: "dev", version: null, message: `Running from source (${current}); updates only apply to the .exe.` };
  if (state.status === "ready" && installNow) {
    installNow();
    return { status: "ready", version: state.version, message: `Restarting to install ${state.version}…` };
  }
  try {
    if (process.env.PORTABLE_EXECUTABLE_FILE) {
      if (state.status === "available") {
        openDownload();
        return { status: "available", version: state.version, message: `Version ${state.version} is out. The download page is open in your browser.` };
      }
      const v = await latestRelease();
      if (v && isNewer(v, current)) {
        set({ status: "available", version: v }, `Version ${v} is out. Click to download it.`, openDownload);
        return { status: "available", version: v, message: `Version ${v} is out (you have ${current}). The portable .exe can't update itself.` };
      }
      return { status: "latest", version: current, message: `You're on the latest version (${current}).` };
    }
    const v = checkInstalled ? await checkInstalled() : null;
    if (v && isNewer(v, current)) return { status: "downloading", version: v, message: `Downloading ${v}… You'll get a notice when it's ready to install.` };
    return { status: "latest", version: current, message: `You're on the latest version (${current}).` };
  } catch (err) {
    return { status: "error", version: null, message: `Couldn't check: ${err instanceof Error ? err.message : String(err)}` };
  }
}

function startInstalled() {
  // Loaded only in the installed app; electron-updater reads app-update.yml from the install folder.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { autoUpdater } = require("electron-updater") as typeof import("electron-updater");
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.on("update-downloaded", (info) => {
    installNow = () => autoUpdater.quitAndInstall(true, true);
    set({ status: "ready", version: info.version }, `Version ${info.version} is ready. It installs the next time the overlay closes, or restart it from the tray.`);
  });
  autoUpdater.on("error", (err) => console.warn("Auto update:", err?.message ?? err));
  const check = () => autoUpdater.checkForUpdates().catch((err) => console.warn("Update check:", err?.message ?? err));
  checkInstalled = async () => (await autoUpdater.checkForUpdates())?.updateInfo?.version ?? null;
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
