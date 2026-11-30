// Settings window. Plain browser script; talks to the main process only via window.settingsApi.
// Wrapped in a block so its names don't clash with the overlay's renderer script.
{
  const api = window.settingsApi;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const statusEl = $("status");
  let current: AppSettings;
  let statusTimer: number | undefined;

  const setStatus = (text: string, kind: "ok" | "err" | "" = "") => {
    statusEl.textContent = text;
    statusEl.className = kind;
    window.clearTimeout(statusTimer);
    if (kind === "ok") statusTimer = window.setTimeout(() => (statusEl.textContent = ""), 1800);
  };

  async function save(patch: unknown) {
    const res = await api.save(patch);
    current = res.settings;
    if (res.errors.length) setStatus(res.errors.join(" "), "err");
    else setStatus("Saved", "ok");
    fill();
  }

  // Sliders save while dragging, lightly throttled.
  const timers = new Map<string, number>();
  function saveSoon(key: string, patch: unknown) {
    window.clearTimeout(timers.get(key));
    timers.set(key, window.setTimeout(() => void save(patch), 120));
  }

  // ---- Controls -----------------------------------------------------------------------------
  type Range = { id: string; get: (s: AppSettings) => number; patch: (v: number) => unknown; show: (v: number) => string; toInput?: (v: number) => number; fromInput?: (v: number) => number };
  const ranges: Range[] = [
    { id: "panelOpacity", get: (s) => s.panelOpacity, toInput: (v) => Math.round(v * 100), fromInput: (v) => v / 100, patch: (v) => ({ panelOpacity: v }), show: (v) => `${Math.round(v * 100)}%` },
    { id: "uiScale", get: (s) => s.uiScale, toInput: (v) => Math.round(v * 100), fromInput: (v) => v / 100, patch: (v) => ({ uiScale: v }), show: (v) => `${Math.round(v * 100)}%` },
    { id: "miniSize", get: (s) => s.minimap.size, patch: (v) => ({ minimap: { size: v } }), show: (v) => `${v}` },
    { id: "radius", get: (s) => s.minimap.radiusMeters, patch: (v) => ({ minimap: { radiusMeters: v } }), show: (v) => `${v} m` },
    { id: "fullSize", get: (s) => s.minimap.fullSize, patch: (v) => ({ minimap: { fullSize: v } }), show: (v) => `${v}` },
    { id: "alertVolume", get: (s) => s.alerts.volume, toInput: (v) => Math.round(v * 100), fromInput: (v) => v / 100, patch: (v) => ({ alerts: { volume: v } }), show: (v) => `${Math.round(v * 100)}%` },
    { id: "scavMin", get: (s) => s.alerts.scavCooldownMin, patch: (v) => ({ alerts: { scavCooldownMin: v } }), show: (v) => (v ? `${v} min` : "Base") },
  ];
  for (const r of ranges) {
    const input = $<HTMLInputElement>(r.id);
    input.addEventListener("input", () => {
      const v = r.fromInput ? r.fromInput(Number(input.value)) : Number(input.value);
      (input.nextElementSibling as HTMLOutputElement).value = r.show(v);
      saveSoon(r.id, r.patch(v));
    });
  }

  type Toggle = { id: string; get: (s: AppSettings) => boolean; patch: (v: boolean) => unknown };
  const toggles: Toggle[] = [
    { id: "showClock", get: (s) => s.show.clock, patch: (v) => ({ show: { clock: v } }) },
    { id: "showBanner", get: (s) => s.show.banner, patch: (v) => ({ show: { banner: v } }) },
    { id: "betweenAuto", get: (s) => s.show.betweenAuto, patch: (v) => ({ show: { betweenAuto: v } }) },
    { id: "questMarkers", get: (s) => s.minimap.questMarkers, patch: (v) => ({ minimap: { questMarkers: v } }) },
    { id: "bossMarkers", get: (s) => s.minimap.bossMarkers, patch: (v) => ({ minimap: { bossMarkers: v } }) },
    { id: "mineMarkers", get: (s) => s.minimap.mineMarkers, patch: (v) => ({ minimap: { mineMarkers: v } }) },
    { id: "sniperMarkers", get: (s) => s.minimap.sniperMarkers, patch: (v) => ({ minimap: { sniperMarkers: v } }) },
    { id: "keyMarkers", get: (s) => s.minimap.keyMarkers, patch: (v) => ({ minimap: { keyMarkers: v } }) },
    { id: "backupOn", get: (s) => s.backup.enabled, patch: (v) => ({ backup: { enabled: v } }) },
    { id: "trail", get: (s) => s.minimap.trail, patch: (v) => ({ minimap: { trail: v } }) },
    { id: "alertMatch", get: (s) => s.alerts.matchFound, patch: (v) => ({ alerts: { matchFound: v } }) },
    { id: "alertStart", get: (s) => s.alerts.raidStarting, patch: (v) => ({ alerts: { raidStarting: v } }) },
    { id: "alertScav", get: (s) => s.alerts.scavReady, patch: (v) => ({ alerts: { scavReady: v } }) },
    { id: "alertFailed", get: (s) => s.alerts.failedQuest, patch: (v) => ({ alerts: { failedQuest: v } }) },
    { id: "lootSafe", get: (s) => s.minimap.loot.safe, patch: (v) => ({ minimap: { loot: { safe: v } } }) },
    { id: "lootPc", get: (s) => s.minimap.loot.pc, patch: (v) => ({ minimap: { loot: { pc: v } } }) },
    { id: "lootStash", get: (s) => s.minimap.loot.stash, patch: (v) => ({ minimap: { loot: { stash: v } } }) },
    { id: "lootMed", get: (s) => s.minimap.loot.med, patch: (v) => ({ minimap: { loot: { med: v } } }) },
    { id: "lootWeapon", get: (s) => s.minimap.loot.weapon, patch: (v) => ({ minimap: { loot: { weapon: v } } }) },
    { id: "holdToPeek", get: (s) => s.minimap.holdToPeek, patch: (v) => ({ minimap: { holdToPeek: v } }) },
    { id: "showTracker", get: (s) => s.show.tracker, patch: (v) => ({ show: { tracker: v } }) },
    { id: "showTraders", get: (s) => s.show.traders, patch: (v) => ({ show: { traders: v } }) },
    { id: "showGoons", get: (s) => s.show.goons, patch: (v) => ({ show: { goons: v } }) },
    { id: "showFleaFee", get: (s) => s.show.fleaFee, patch: (v) => ({ show: { fleaFee: v } }) },
    { id: "showScavTimer", get: (s) => s.show.scavTimer, patch: (v) => ({ show: { scavTimer: v } }) },
    { id: "showPatchNotice", get: (s) => s.show.patchNotice, patch: (v) => ({ show: { patchNotice: v } }) },
    { id: "onlyThisMap", get: (s) => s.tracker.onlyThisMap, patch: (v) => ({ tracker: { onlyThisMap: v } }) },
    { id: "autoTrack", get: (s) => s.tracker.autoTrack, patch: (v) => ({ tracker: { autoTrack: v } }) },
    { id: "startWithWindows", get: (s) => s.startWithWindows, patch: (v) => ({ startWithWindows: v }) },
    { id: "recycle", get: (s) => s.screenshots.recycleAfterRead, patch: (v) => ({ screenshots: { recycleAfterRead: v } }) },
  ];
  for (const t of toggles) {
    const input = $<HTMLInputElement>(t.id);
    input.addEventListener("change", () => void save(t.patch(input.checked)));
  }

  type Seg = { id: string; get: (s: AppSettings) => string; patch: (v: string) => unknown };
  const segs: Seg[] = [
    { id: "shape", get: (s) => s.minimap.shape, patch: (v) => ({ minimap: { shape: v } }) },
    { id: "startMode", get: (s) => s.minimap.startMode, patch: (v) => ({ minimap: { startMode: v } }) },
    { id: "gameMode", get: (s) => s.gameMode, patch: (v) => ({ gameMode: v }) },
  ];
  for (const g of segs) {
    $(g.id).addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-v]");
      if (b?.dataset.v) void save(g.patch(b.dataset.v));
    });
  }

  // Quest spot colour: preset swatches plus a free colour picker.
  const qcBox = $("questColor");
  const qcPick = $<HTMLInputElement>("questColorPick");
  qcBox.querySelectorAll<HTMLButtonElement>("button[data-c]").forEach((b) => (b.style.background = b.dataset.c!));
  qcBox.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-c]");
    if (b?.dataset.c) void save({ minimap: { questColor: b.dataset.c } });
  });
  qcPick.addEventListener("input", () => saveSoon("questColor", { minimap: { questColor: qcPick.value } }));

  // "What's new": every version's changes in a pop-up.
  const wn = $<HTMLDialogElement>("whatsNew");
  $("whatsNewBtn").addEventListener("click", async () => {
    const mine = await api.version().catch(() => "");
    $("wnList").innerHTML = CHANGELOG.map(
      (v) =>
        `<article><h3>${escH(v.version)}${v.version === mine ? ' <span class="you">your version</span>' : ""}<small>${escH(v.date)}</small></h3>` +
        `<ul>${v.changes.map((c) => `<li>${escH(c)}</li>`).join("")}</ul></article>`,
    ).join("");
    wn.showModal();
  });
  $("wnClose").addEventListener("click", () => wn.close());
  wn.addEventListener("click", (e) => e.target === wn && wn.close());

  // ---- Send feedback --------------------------------------------------------------------------
  const fb = $<HTMLDialogElement>("feedback");
  const fbType = $("fbType");
  const fbMsg = $<HTMLTextAreaElement>("fbMsg");
  const fbName = $<HTMLInputElement>("fbName");
  const fbStatus = $("fbStatus");
  const fbSend = $<HTMLButtonElement>("fbSend");
  let fbKind: "bug" | "idea" | "data" | null = null;
  const fbSetStatus = (t: string, kind: "ok" | "err" | "" = "") => {
    fbStatus.textContent = t;
    fbStatus.className = kind;
  };
  const fbAbout = $<HTMLInputElement>("fbAbout");
  const fbSetKind = (k: typeof fbKind) => {
    fbKind = k;
    fbAbout.hidden = $("fbAboutLabel").hidden = k !== "data";
    fbType.querySelectorAll<HTMLButtonElement>("button[data-v]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === k)));
  };
  const fbSetShot = (name: string | null) => {
    $("fbShotName").textContent = name ?? "None attached";
    $("fbClearShot").hidden = !name;
  };
  function openFeedbackForm() {
    try {
      fbName.value = localStorage.getItem("fbName") ?? fbName.value;
    } catch {
      /* storage off */
    }
    fbSetStatus("");
    if (!fb.open) fb.showModal();
    fbMsg.focus();
  }
  $("feedbackBtn").addEventListener("click", openFeedbackForm);
  api.onOpenFeedback(openFeedbackForm);
  $("fbClose").addEventListener("click", () => fb.close());
  fbType.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-v]");
    if (b?.dataset.v) fbSetKind(b.dataset.v as typeof fbKind);
  });
  $("fbPick").addEventListener("click", async () => {
    const r = await api.feedbackPickShot();
    if (!r) return;
    if ("error" in r) fbSetStatus(r.error, "err");
    else (fbSetShot(r.name), fbSetStatus(""));
  });
  $("fbPaste").addEventListener("click", async () => {
    const r = await api.feedbackPasteShot();
    if ("error" in r) fbSetStatus(r.error, "err");
    else (fbSetShot(r.name), fbSetStatus(""));
  });
  $("fbClearShot").addEventListener("click", () => (api.feedbackClearShot(), fbSetShot(null)));
  $("fbForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!fbKind) return fbSetStatus("Pick Bug, Idea or Wrong data.", "err");
    if (fbMsg.value.trim().length < 5) return fbSetStatus("Write a little more about it.", "err");
    fbSend.disabled = true;
    fbSetStatus("Sending…");
    try {
      localStorage.setItem("fbName", fbName.value.trim());
    } catch {
      /* storage off */
    }
    const r = await api
      .feedbackSend({ type: fbKind, message: fbMsg.value, name: fbName.value, about: fbKind === "data" ? fbAbout.value : "", diagnostics: $<HTMLInputElement>("fbDiag").checked })
      .catch(() => ({ ok: false as const, error: "Couldn't send. Try again." }));
    fbSend.disabled = false;
    if (r.ok) {
      fbMsg.value = "";
      fbAbout.value = "";
      fbSetKind(null);
      fbSetShot(null);
      fbSetStatus("Sent. Thanks!", "ok");
    } else fbSetStatus(r.error, "err");
  });

  const displaySel = $<HTMLSelectElement>("display");
  displaySel.addEventListener("change", () => void save({ display: Number(displaySel.value) }));

  const texts: { id: string; get: (s: AppSettings) => string | null; patch: (v: string | null) => unknown }[] = [
    { id: "eftLogsPath", get: (s) => s.eftLogsPath, patch: (v) => ({ eftLogsPath: v }) },
    { id: "shotFolder", get: (s) => s.screenshots.folder, patch: (v) => ({ screenshots: { folder: v } }) },
    { id: "squadName", get: (s) => s.squad.name || null, patch: (v) => ({ squad: { name: v ?? "" } }) },
    { id: "squadCode", get: (s) => s.squad.code, patch: (v) => ({ squad: { code: v } }) },
    { id: "backupCode", get: (s) => s.backup.code, patch: (v) => ({ backup: { code: v } }) },
  ];
  for (const t of texts) {
    const input = $<HTMLInputElement>(t.id);
    const commit = () => {
      const v = input.value.trim() || null;
      if (v !== t.get(current)) void save(t.patch(v));
    };
    input.addEventListener("change", commit);
    input.addEventListener("keydown", (e) => e.key === "Enter" && commit());
  }

  document.querySelectorAll<HTMLButtonElement>("[data-open]").forEach((b) =>
    b.addEventListener("click", () => api.openFolder(b.dataset.open as "settings" | "screenshots" | "logs")),
  );

  $("reset").addEventListener("click", async () => {
    const d = await api.defaults();
    await save(d);
    setStatus("Everything is back to the defaults.", "ok");
  });

  // ---- Hotkey recorder ----------------------------------------------------------------------
  let recording: HTMLButtonElement | null = null;

  function stopRecording() {
    if (!recording) return;
    recording.classList.remove("recording");
    recording = null;
    api.pauseHotkeys(false);
    fill();
  }

  document.querySelectorAll<HTMLButtonElement>(".hotkey").forEach((b) =>
    b.addEventListener("click", () => {
      if (recording === b) return stopRecording();
      stopRecording();
      recording = b;
      b.classList.add("recording");
      b.textContent = "Press a key…";
      // Global hotkeys would swallow the key we're trying to record.
      api.pauseHotkeys(true);
    }),
  );

  window.addEventListener("blur", stopRecording);

  document.addEventListener("keydown", (e) => {
    if (!recording) return;
    e.preventDefault();
    if (e.key === "Escape") return stopRecording();
    const accel = toAccelerator(e);
    if (!accel) return; // only a modifier so far
    const k = recording.dataset.k as string;
    recording.classList.remove("recording");
    recording = null;
    void save({ hotkeys: { [k]: accel } }).then(() => api.pauseHotkeys(false));
  });

  const CODE_KEYS: Record<string, string> = {
    Space: "Space", Tab: "Tab", Enter: "Enter", Backspace: "Backspace", Insert: "Insert", Delete: "Delete",
    Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
    ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
    Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
    Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
    NumpadAdd: "numadd", NumpadSubtract: "numsub", NumpadMultiply: "nummult", NumpadDivide: "numdiv", NumpadDecimal: "numdec",
  };

  /** KeyboardEvent → Electron accelerator ("Ctrl+Shift+K", "F6", "num5"). Null for a lone modifier. */
  function toAccelerator(e: KeyboardEvent): string | null {
    let key: string | null = null;
    const c = e.code;
    let m: RegExpMatchArray | null;
    if ((m = c.match(/^Key([A-Z])$/))) key = m[1];
    else if ((m = c.match(/^Digit(\d)$/))) key = m[1];
    else if ((m = c.match(/^F(\d{1,2})$/))) key = `F${m[1]}`;
    else if ((m = c.match(/^Numpad(\d)$/))) key = `num${m[1]}`;
    else key = CODE_KEYS[c] ?? null;
    if (!key) return null;
    const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
    return [...mods, key].join("+");
  }

  // ---- Fill controls from settings ----------------------------------------------------------
  function fill() {
    const s = current;
    for (const r of ranges) {
      const input = $<HTMLInputElement>(r.id);
      const v = r.get(s);
      if (document.activeElement !== input) input.value = String(r.toInput ? r.toInput(v) : v);
      (input.nextElementSibling as HTMLOutputElement).value = r.show(v);
    }
    for (const t of toggles) $<HTMLInputElement>(t.id).checked = t.get(s);
    for (const g of segs) {
      const v = g.get(s);
      $(g.id).querySelectorAll<HTMLButtonElement>("button[data-v]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === v)));
    }
    for (const t of texts) {
      const input = $<HTMLInputElement>(t.id);
      if (document.activeElement !== input) input.value = t.get(s) ?? "";
    }
    displaySel.value = String(s.display);
    if (document.activeElement !== qcPick) qcPick.value = s.minimap.questColor;
    qcBox.querySelectorAll<HTMLButtonElement>("button[data-c]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.c === s.minimap.questColor)));
    document.querySelectorAll<HTMLButtonElement>(".hotkey").forEach((b) => {
      if (b !== recording) b.textContent = s.hotkeys[b.dataset.k as keyof AppSettings["hotkeys"]];
    });
  }

  // ---- Hideout levels (kept per PVE/PVP profile, not in settings.json) -------------------------
  const stationsEl = $("stations");
  const escH = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  async function loadHideout() {
    const h = await api.hideout();
    $("hideoutHint").textContent =
      `Set each station's level for your ${h.mode === "pve" ? "PVE" : "PVP"} profile. Best crafts then only show what you can run, and the between-raid panels list what to build next.`;
    if (!h.stations.length) {
      stationsEl.innerHTML = `<div class="hint">${h.error ? `Couldn't load stations from tarkov.dev: ${escH(h.error)}` : "No stations yet."}</div>`;
      return;
    }
    stationsEl.innerHTML = h.stations
      .map((st) => {
        const opts = Array.from({ length: st.maxLevel + 1 }, (_, n) =>
          `<option value="${n}"${n === st.level ? " selected" : ""}>${n === 0 ? "Not built" : `Level ${n}`}${n === st.maxLevel && n ? " (max)" : ""}</option>`,
        ).join("");
        return `<label class="row"><span>${escH(st.name)}</span><span class="ctl"><select data-station="${escH(st.id)}">${opts}</select></span></label>`;
      })
      .join("");
  }
  stationsEl.addEventListener("change", async (e) => {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-station]");
    if (!sel?.dataset.station) return;
    await api.setHideoutLevel(sel.dataset.station, Number(sel.value));
    setStatus("Saved", "ok");
  });
  void loadHideout();
  const updBtn = $<HTMLButtonElement>("checkUpdates");
  void api.version().then((v) => ($("updNote").textContent = `You have version ${v}`));
  updBtn.addEventListener("click", async () => {
    updBtn.disabled = true;
    updBtn.textContent = "Checking…";
    const r = await api.checkUpdates().catch((err) => ({ status: "error", version: null, message: String(err) }) as UpdateCheck);
    $("updNote").textContent = r.message;
    updBtn.disabled = false;
    updBtn.textContent = r.status === "ready" ? "Restart to update" : r.status === "available" ? "Open download page" : "Check for updates";
    updBtn.dataset.next = r.status;
  });
  void api.isPackaged().then((packaged) => {
    if (!packaged) $("startNote").textContent = "Works in the .exe from npm run dist, not when running from source";
  });

  // ---- Alerts, squad, credits ------------------------------------------------------
  $("testSound").addEventListener("click", () => api.testSound());

  async function squadRefresh() {
    const el = $("squadStatus");
    if (!current?.squad.code) {
      el.textContent = "Not in a squad";
      return;
    }
    el.textContent = "Checking…";
    const v = await api.squadStatus().catch(() => null);
    el.textContent = !v
      ? "Couldn't check the squad"
      : v.error
        ? v.error
        : v.members.length
          ? `With ${v.members.map((m) => m.name).join(", ")}`
          : "Nobody else has joined yet";
  }
  $("squadNew").addEventListener("click", async () => {
    if (current.squad.code && !confirm("Make a new squad code? You'll leave your current squad.")) return;
    await save({ squad: { code: await api.newSquadCode() } });
    void squadRefresh();
  });
  $("squadCopy").addEventListener("click", async () => {
    if (!current.squad.code) return setStatus("No squad code yet. Press New code, or paste a friend's.", "err");
    await navigator.clipboard.writeText(current.squad.code).catch(() => undefined);
    setStatus("Squad code copied", "ok");
  });
  $("squadLeave").addEventListener("click", async () => {
    await save({ squad: { code: null } });
    void squadRefresh();
  });
  async function backupRefresh() {
    $("backupStatus").textContent = "Backing up…";
    const r = await api.backupStatus().catch(() => ({ ok: false, message: "Couldn't back up right now." }));
    $("backupStatus").textContent = r.message;
  }
  $("backupNow").addEventListener("click", () => void backupRefresh());
  $("backupCopy").addEventListener("click", async () => {
    if (!current.backup.code) return;
    await navigator.clipboard.writeText(current.backup.code).catch(() => undefined);
    setStatus("Backup code copied", "ok");
  });
  $("backupCode").addEventListener("change", () => window.setTimeout(() => void backupRefresh().then(() => loadHideout()), 300));
  $("squadCode").addEventListener("change", () => window.setTimeout(() => void squadRefresh(), 300));


  // Credit and help links open in your browser (only known sites).
  document.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href^='https://']");
    if (!a) return;
    e.preventDefault();
    api.openLink(a.href);
  });

  Promise.all([api.get(), api.displays()]).then(([s, displays]) => {
    displaySel.innerHTML = displays.map((d) => `<option value="${d.index}">${d.label}</option>`).join("");
    current = s;
    fill();
    void squadRefresh();
  });
}
