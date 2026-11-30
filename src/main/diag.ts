// Diagnostics for the Send feedback form: a small ring buffer of recent console output plus a summary of
// the overlay's state. The home folder is replaced with ~ so Windows user names aren't sent.
import { app } from "electron";
import { homedir, release } from "node:os";

const MAX_LINES = 300;
const lines: string[] = [];

export function captureConsole(): void {
  for (const level of ["log", "warn", "error"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      try {
        const text = args.map((a) => (a instanceof Error ? a.stack ?? a.message : typeof a === "string" ? a : safeJson(a))).join(" ");
        lines.push(`${new Date().toISOString()} ${level.toUpperCase()} ${text.slice(0, 2000)}`);
        if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
      } catch {
        /* never let logging break the app */
      }
      orig(...args);
    };
  }
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function redact(text: string): string {
  const home = homedir();
  if (!home) return text;
  const variants = [home, home.replace(/\\/g, "/"), home.replace(/\\/g, "\\\\")];
  let out = text;
  for (const v of variants) out = out.split(v).join("~");
  return out;
}

/** Plain-text report: versions, settings, raid state, recent console lines. */
export function diagnostics(parts: { settings: unknown; raid: unknown; update?: unknown }): string {
  const install = !app.isPackaged ? "from source" : process.env.PORTABLE_EXECUTABLE_FILE ? "portable .exe" : "installed";
  const head = [
    `Tarkov PVE Overlay ${app.getVersion()} (${install}) · update: ${safeJson(parts.update ?? null)}`,
    `Windows ${release()} · ${process.arch} · Electron ${process.versions.electron}`,
    `Sent ${new Date().toISOString()}`,
  ];
  return redact(
    [
      ...head,
      "",
      "== Raid state ==",
      JSON.stringify(parts.raid, null, 2),
      "",
      "== Settings ==",
      JSON.stringify(parts.settings, null, 2),
      "",
      `== Recent overlay messages (${lines.length}) ==`,
      ...lines,
    ].join("\n"),
  );
}
