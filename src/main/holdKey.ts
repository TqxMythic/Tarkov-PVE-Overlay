// Tap or hold for the map key. Electron's global hotkeys only report a key going down, so while the
// key is down we ask Windows whether it's still held (user32 GetAsyncKeyState, the call push-to-talk
// apps use). That reads one key's up/down state: no keyboard hook, nothing sent to the game.

type IsDown = () => boolean;

/** Calls tap() for a short press, or holdStart() once it's held past holdMs and holdEnd() on release. */
export class TapOrHold {
  private timer: NodeJS.Timeout | null = null;
  private t0 = 0;
  private held = false;

  constructor(
    private isDown: IsDown,
    private on: { tap(): void; holdStart(): void; holdEnd(): void },
    private holdMs = 250,
    private pollMs = 25,
    private now: () => number = Date.now,
  ) {}

  /** The hotkey fired. Repeats while the key is held are ignored. */
  press() {
    if (this.timer) return;
    this.t0 = this.now();
    this.held = false;
    this.timer = setInterval(() => this.poll(), this.pollMs);
  }

  poll() {
    if (!this.timer) return;
    const dt = this.now() - this.t0;
    // Released, or a safety stop if the key state somehow reads as stuck down.
    if (!this.isDown() || dt > 10 * 60_000) {
      this.stop();
      if (this.held) this.on.holdEnd();
      else this.on.tap();
      return;
    }
    if (!this.held && dt >= this.holdMs) {
      this.held = true;
      this.on.holdStart();
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

let getAsyncKeyState: ((vk: number) => number) | null | undefined;

/** Reads whether a key is down right now, or null where that isn't available (not Windows). */
export function keyStateReader(): ((vk: number) => boolean) | null {
  if (process.platform !== "win32") return null;
  if (getAsyncKeyState === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const koffi = require("koffi");
      const user32 = koffi.load("user32.dll");
      getAsyncKeyState = user32.func("short __stdcall GetAsyncKeyState(int vKey)");
    } catch (err) {
      console.warn("Hold-to-peek unavailable, the map key will only cycle:", err);
      getAsyncKeyState = null;
    }
  }
  const fn = getAsyncKeyState;
  return fn ? (vk) => (fn(vk) & 0x8000) !== 0 : null;
}

const NAMED_VK: Record<string, number> = {
  space: 0x20, tab: 0x09, enter: 0x0d, return: 0x0d, backspace: 0x08, insert: 0x2d, delete: 0x2e,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  "`": 0xc0, "-": 0xbd, "=": 0xbb, "[": 0xdb, "]": 0xdd, "\\": 0xdc, ";": 0xba, "'": 0xde, ",": 0xbc, ".": 0xbe, "/": 0xbf,
  numadd: 0x6b, numsub: 0x6d, nummult: 0x6a, numdiv: 0x6f, numdec: 0x6e,
};

/** Windows virtual-key code of an accelerator's main key ("Ctrl+F6" → F6's code), or null. */
export function acceleratorToVk(accel: string): number | null {
  const key = accel.split("+").pop()?.trim() ?? "";
  let m: RegExpMatchArray | null;
  if ((m = key.match(/^F(\d{1,2})$/i)) && +m[1] >= 1 && +m[1] <= 24) return 0x6f + Number(m[1]);
  if (/^[A-Z0-9]$/i.test(key)) return key.toUpperCase().charCodeAt(0);
  if ((m = key.match(/^num(\d)$/i))) return 0x60 + Number(m[1]);
  return NAMED_VK[key.toLowerCase()] ?? null;
}
